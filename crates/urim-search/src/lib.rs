//! # `urim-search`
//!
//! Zero-dependency, zero-ML, sub-millisecond offline Scripture search engine.
//!
//! - **`#![forbid(unsafe_code)]`** pure Rust core with zero external crate dependencies
//! - **Sub-millisecond search (`< 0.5 ms` p50 in WASM, `~0.16 ms` native)**
//! - **Full-canon Context Guard** suppressing misquoted / flawed-speaker proof-text traps across all 66 books
//! - **Dual-translation BSB + KJV indexing**, OpenBible topic denoising, offline SPLADE++ sparse expansion,
//!   ±3 pericope context diffusion, QPP-NQC abstention confidence, and glass-box `explain()` traces
//!
//! ## Quick Start (Self-Contained `URIM1` Bundle)
//!
//! Download and decompress `urim-bundle.urim.gz` (or `.urim.br`) from
//! <https://github.com/dpshde/urim-search/releases>, or pass a canonical
//! `REF\tBSB[\tKJV]` TSV to [`Engine::from_corpus_and_pack`].
//!
//! ```no_run
//! use urim_search::{Engine, SearchOptions};
//!
//! let bundle_utf8 = std::fs::read_to_string("urim-bundle.urim")?;
//! let mut engine = Engine::from_bundle_str(&bundle_utf8)?;
//! let res = engine.search("is it a sin to play the lottery", &SearchOptions::default());
//! for hit in &res.results[..5.min(res.results.len())] {
//!     println!("{} ({:.2}): {}", hit.canonical_ref, hit.score, hit.text);
//! }
//! # Ok::<(), Box<dyn std::error::Error>>(())
//! ```

#![forbid(unsafe_code)]

pub mod canon;
pub mod corpus;
pub mod engine;
pub mod explain;
pub mod json;

pub use canon::{books_catalog_json, lookup_book, BookMeta, BOOKS};
pub use corpus::{
    parse_urim_bundle, CorpusIndex, CorpusVerse, UrimBundleHeader, UrimBundleSlices,
    URIM_BUNDLE_MAGIC,
};
pub use engine::{
    content_tokens, damerau_distance, extract_book_hint, is_stopword, normalize_text,
    parse_flat_search_pack_json, parse_search_pack_json, raw_tokens, search_error_json, stem,
    BookHintResult, FlatSearchPack, ScriptureSearchEngine, ScriptureSearchHit,
    ScriptureSearchResponse, SearchPack, SearchScratch,
};
pub use explain::{explain_search, HitExplanation, SearchExplanation, TokenTrace};

use json::{parse_json, push_json_escaped, push_json_str_array, push_json_usize, JsonVal};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone)]
pub struct SearchOptions {
    pub translation: String,
    pub limit: usize,
    pub ignore_book_hint: bool,
}

impl Default for SearchOptions {
    fn default() -> Self {
        Self {
            translation: "BSB".to_string(),
            limit: 10,
            ignore_book_hint: false,
        }
    }
}

#[derive(Debug, Clone)]
pub struct EngineInfo {
    pub version: &'static str,
    pub verse_count: usize,
    pub pack_loaded: bool,
    pub pack_version: usize,
    pub has_context_guard: bool,
    pub vocab_size: usize,
    pub posting_count: usize,
    pub bundle_version: Option<String>,
    pub pack_sha256: Option<String>,
    pub translations: Vec<String>,
}

impl EngineInfo {
    pub fn to_json(&self) -> String {
        let mut out = String::with_capacity(256);
        out.push_str("{\"ok\":true,\"version\":");
        push_json_escaped(&mut out, self.version);
        out.push_str(",\"verseCount\":");
        push_json_usize(&mut out, self.verse_count);
        out.push_str(",\"packLoaded\":");
        out.push_str(if self.pack_loaded { "true" } else { "false" });
        out.push_str(",\"packVersion\":");
        push_json_usize(&mut out, self.pack_version);
        out.push_str(",\"hasContextGuard\":");
        out.push_str(if self.has_context_guard { "true" } else { "false" });
        out.push_str(",\"vocabSize\":");
        push_json_usize(&mut out, self.vocab_size);
        out.push_str(",\"postingCount\":");
        push_json_usize(&mut out, self.posting_count);
        out.push_str(",\"bundleVersion\":");
        match &self.bundle_version {
            Some(v) => push_json_escaped(&mut out, v),
            None => out.push_str("null"),
        }
        out.push_str(",\"packSha256\":");
        match &self.pack_sha256 {
            Some(h) => push_json_escaped(&mut out, h),
            None => out.push_str("null"),
        }
        out.push_str(",\"translations\":");
        push_json_str_array(&mut out, &self.translations);
        out.push('}');
        out
    }
}

/// Ergonomic high-level Scripture search engine owning its corpus, compiled index, and reusable scratchpad.
pub struct Engine {
    corpus: CorpusIndex,
    inner: ScriptureSearchEngine,
    scratch: SearchScratch,
    pack_version: usize,
    bundle_version: Option<String>,
    pack_sha256: Option<String>,
    translations: Vec<String>,
}

/// Parsed components of a `URIM1` bundle before index construction.
/// Splitting parsing from indexing allows WASM/FFI bridges to release the raw
/// UTF-8 input buffer before `ScriptureSearchEngine` allocates its build arenas.
pub struct ParsedBundle {
    header: UrimBundleHeader,
    corpus: CorpusIndex,
    pack: FlatSearchPack,
}

/// Parses a plain-UTF-8 `URIM1` bundle into validated corpus + pack structures.
pub fn parse_bundle_parts(raw: &str) -> Result<ParsedBundle, String> {
    let (header, slices) = parse_urim_bundle(raw)?;
    let corpus = CorpusIndex::from_tsv(slices.corpus_tsv);
    if header.verse_count > 0 && corpus.len() != header.verse_count {
        return Err(format!(
            "URIM bundle verse count mismatch: header claims {}, parsed {}",
            header.verse_count,
            corpus.len()
        ));
    }
    let pack = parse_flat_search_pack_json(slices.pack_json)?;
    if pack.n != corpus.len() {
        return Err(format!(
            "URIM bundle pack alignment mismatch: pack.n={} != corpus.len={}",
            pack.n,
            corpus.len()
        ));
    }
    Ok(ParsedBundle {
        header,
        corpus,
        pack,
    })
}

impl Engine {
    /// Builds an engine from pre-parsed `URIM1` bundle parts (consuming `pack` early).
    pub fn from_parsed_bundle(parts: ParsedBundle) -> Self {
        let ParsedBundle {
            header,
            corpus,
            pack,
        } = parts;
        let pack_version = pack.v as usize;
        let inner = ScriptureSearchEngine::build_from_flat_owned(&corpus.verses, Some(pack));
        let scratch = SearchScratch::new(inner.doc_count(), inner.label_count());
        Self {
            corpus,
            inner,
            scratch,
            pack_version,
            bundle_version: Some(header.version),
            pack_sha256: if header.pack_sha256.is_empty() {
                None
            } else {
                Some(header.pack_sha256)
            },
            translations: header.translations,
        }
    }

    /// Builds an engine from a self-contained UTF-8 `URIM1` bundle (`corpus TSV + SearchPackV3`).
    pub fn from_bundle_str(raw: &str) -> Result<Self, String> {
        Ok(Self::from_parsed_bundle(parse_bundle_parts(raw)?))
    }

    /// Builds an engine from a canonical TSV corpus (`REF\tBSB[\tKJV]`) and optional `SearchPackV3` JSON.
    pub fn from_corpus_and_pack(corpus_tsv: &str, pack_json: Option<&str>) -> Result<Self, String> {
        let corpus = CorpusIndex::from_tsv(corpus_tsv);
        if corpus.is_empty() {
            return Err("Corpus TSV contains zero verses".to_string());
        }
        let pack = match pack_json.map(str::trim).filter(|s| !s.is_empty()) {
            Some(raw) => Some(parse_flat_search_pack_json(raw)?),
            None => None,
        };
        let pack_version = pack.as_ref().map(|p| p.v as usize).unwrap_or(0);
        let inner = ScriptureSearchEngine::build_from_flat_owned(&corpus.verses, pack);
        let scratch = SearchScratch::new(inner.doc_count(), inner.label_count());
        let mut translations = vec!["BSB".to_string()];
        if corpus
            .verses
            .iter()
            .any(|v| v.translations.iter().any(|(tr, _)| tr.eq_ignore_ascii_case("KJV")))
        {
            translations.push("KJV".to_string());
        }
        Ok(Self {
            corpus,
            inner,
            scratch,
            pack_version,
            bundle_version: None,
            pack_sha256: None,
            translations,
        })
    }

    pub fn search(&mut self, query: &str, opts: &SearchOptions) -> ScriptureSearchResponse {
        self.inner.search(
            &self.corpus.verses,
            query,
            &opts.translation,
            opts.limit.clamp(1, 50),
            opts.ignore_book_hint,
            &mut self.scratch,
        )
    }

    pub fn explain(&mut self, query: &str, opts: &SearchOptions) -> SearchExplanation {
        let (_, explanation) = explain_search(
            &self.inner,
            &self.corpus.verses,
            query,
            &opts.translation,
            opts.limit.clamp(1, 50),
            opts.ignore_book_hint,
            &mut self.scratch,
        );
        explanation
    }

    pub fn info(&self) -> EngineInfo {
        EngineInfo {
            version: VERSION,
            verse_count: self.corpus.len(),
            pack_loaded: self.inner.is_pack_aligned(),
            pack_version: self.pack_version,
            has_context_guard: self.inner.has_context_guard_flag(),
            vocab_size: self.inner.vocab_count(),
            posting_count: self.inner.posting_count(),
            bundle_version: self.bundle_version.clone(),
            pack_sha256: self.pack_sha256.clone(),
            translations: self.translations.clone(),
        }
    }

    pub fn verses(&self) -> &[CorpusVerse] {
        &self.corpus.verses
    }

    pub(crate) fn into_corpus(self) -> CorpusIndex {
        self.corpus
    }
}

/// Shared stateful bridge used by `urim-wasm` and `urim-ffi` so ABI JSON handling stays single-source.
#[derive(Default)]
pub struct BridgeState {
    corpus: Option<CorpusIndex>,
    pack: Option<FlatSearchPack>,
    engine: Option<Engine>,
}

impl BridgeState {
    pub const fn new() -> Self {
        Self {
            corpus: None,
            pack: None,
            engine: None,
        }
    }

    pub fn load_bundle_json(&mut self, raw: &str) -> String {
        self.corpus = None;
        self.pack = None;
        self.engine = None;
        match Engine::from_bundle_str(raw) {
            Ok(eng) => {
                let info = eng.info().to_json();
                self.engine = Some(eng);
                info
            }
            Err(err) => json_err(&err),
        }
    }

    pub fn load_parsed_bundle_json(&mut self, parts: ParsedBundle) -> String {
        self.corpus = None;
        self.pack = None;
        self.engine = None;
        let eng = Engine::from_parsed_bundle(parts);
        let info = eng.info().to_json();
        self.engine = Some(eng);
        info
    }

    pub fn load_corpus_tsv(&mut self, raw: &str) -> String {
        let corpus = CorpusIndex::from_tsv(raw);
        let count = corpus.len();
        self.corpus = Some(corpus);
        self.engine = None;
        let mut out = String::with_capacity(48);
        out.push_str("{\"ok\":true,\"verseCount\":");
        push_json_usize(&mut out, count);
        out.push('}');
        out
    }

    pub fn load_pack_json(&mut self, raw: &str) -> String {
        if raw.trim().is_empty() {
            self.pack = None;
            if let Some(eng) = self.engine.take() {
                if self.corpus.is_none() {
                    self.corpus = Some(eng.into_corpus());
                }
            }
            return r#"{"ok":true,"v":0,"n":0}"#.to_string();
        }
        match parse_flat_search_pack_json(raw) {
            Ok(pack) => {
                let v = pack.v as usize;
                let n = pack.n;
                self.pack = Some(pack);
                if let Some(eng) = self.engine.take() {
                    if self.corpus.is_none() {
                        self.corpus = Some(eng.into_corpus());
                    }
                }
                let mut out = String::with_capacity(48);
                out.push_str("{\"ok\":true,\"v\":");
                push_json_usize(&mut out, v);
                out.push_str(",\"n\":");
                push_json_usize(&mut out, n);
                out.push('}');
                out
            }
            Err(err) => json_err(&err),
        }
    }

    fn ensure_engine(&mut self) -> Result<&mut Engine, String> {
        if self.engine.is_none() {
            let Some(corpus) = self.corpus.take() else {
                return Err(
                    "No bundle or corpus loaded (call loadBundle or loadCorpus first)".into(),
                );
            };
            let pack_version = self.pack.as_ref().map(|p| p.v as usize).unwrap_or(0);
            let inner = ScriptureSearchEngine::build_from_flat(&corpus.verses, self.pack.as_ref());
            let scratch = SearchScratch::new(inner.doc_count(), inner.label_count());
            let mut translations = vec!["BSB".to_string()];
            if corpus
                .verses
                .iter()
                .any(|v| v.translations.iter().any(|(tr, _)| tr.eq_ignore_ascii_case("KJV")))
            {
                translations.push("KJV".to_string());
            }
            self.engine = Some(Engine {
                corpus,
                inner,
                scratch,
                pack_version,
                bundle_version: None,
                pack_sha256: None,
                translations,
            });
        }
        Ok(self.engine.as_mut().expect("engine initialized above"))
    }

    pub fn search_json(&mut self, req_json: &str) -> String {
        let Ok((query, opts)) = parse_search_request(req_json) else {
            return search_error_json("Invalid search input JSON");
        };
        match self.ensure_engine() {
            Ok(eng) => eng.search(&query, &opts).to_json(),
            Err(err) => search_error_json(&err),
        }
    }

    pub fn explain_json(&mut self, req_json: &str) -> String {
        let Ok((query, opts)) = parse_search_request(req_json) else {
            return json_err("Invalid explain input JSON");
        };
        match self.ensure_engine() {
            Ok(eng) => eng.explain(&query, &opts).to_json(),
            Err(err) => json_err(&err),
        }
    }

    pub fn info_json(&mut self) -> String {
        if let Some(eng) = self.engine.as_ref() {
            return eng.info().to_json();
        }
        let mut out = String::with_capacity(128);
        out.push_str("{\"ok\":true,\"version\":");
        push_json_escaped(&mut out, VERSION);
        out.push_str(",\"verseCount\":");
        push_json_usize(&mut out, self.corpus.as_ref().map(CorpusIndex::len).unwrap_or(0));
        out.push_str(",\"packLoaded\":");
        out.push_str(if self.pack.is_some() { "true" } else { "false" });
        out.push_str(",\"packVersion\":");
        push_json_usize(&mut out, self.pack.as_ref().map(|p| p.v as usize).unwrap_or(0));
        out.push_str(",\"hasContextGuard\":false,\"vocabSize\":0,\"postingCount\":0,\"bundleVersion\":null,\"packSha256\":null,\"translations\":[]}");
        out
    }
}

fn parse_search_request(raw: &str) -> Result<(String, SearchOptions), String> {
    let val = parse_json(raw)?;
    let query = val
        .get("query")
        .and_then(JsonVal::as_str)
        .unwrap_or("")
        .to_string();
    let translation = val
        .get("translation")
        .or_else(|| val.get("activeTranslation"))
        .and_then(JsonVal::as_str)
        .unwrap_or("BSB")
        .to_string();
    let limit = val
        .get("limit")
        .and_then(JsonVal::as_i64)
        .unwrap_or(10)
        .clamp(1, 50) as usize;
    let ignore_book_hint = val
        .get("ignoreBookHint")
        .and_then(JsonVal::as_bool)
        .unwrap_or(false);
    Ok((
        query,
        SearchOptions {
            translation,
            limit,
            ignore_book_hint,
        },
    ))
}

fn json_err(msg: &str) -> String {
    let mut out = String::with_capacity(msg.len() + 32);
    out.push_str("{\"ok\":false,\"error\":");
    push_json_escaped(&mut out, msg);
    out.push('}');
    out
}

#[cfg(test)]
mod integration_tests {
    use super::*;

    #[test]
    fn bundle_roundtrip_and_explain_trace() {
        let tsv = "GEN.3.6\tWhen the woman saw that the tree was good for food.\tAnd when the woman saw that the tree was good for food.\n\
                   JOB.1.8\tHave you considered My servant Job? He is blameless and upright, innocent of evil.\n\
                   JOB.4.7\tConsider now, I plead: Who, being innocent, has ever perished?\n";
        let pack = r#"{"v":3,"n":3,"pop":"eNLT","cg":"AADT","topics":[["innocent",[1,180]]]}"#;
        let bundle = format!(
            "URIM1\n{{\"format\":\"urim-bundle-v1\",\"version\":\"0.1.0\",\"packVersion\":3,\"verseCount\":3,\"translations\":[\"BSB\",\"KJV\"],\"corpusBytes\":{},\"packBytes\":{},\"packSha256\":\"test\"}}\n{}\n{}",
            tsv.len(),
            pack.len(),
            tsv,
            pack
        );
        let mut engine = Engine::from_bundle_str(&bundle).expect("valid URIM1 bundle");
        let info = engine.info();
        assert_eq!(info.verse_count, 3);
        assert!(info.pack_loaded);
        assert!(info.has_context_guard);

        let exp = engine.explain("Can an innocent upright servant ever perish?", &SearchOptions::default());
        assert!(exp.evaluative_question);
        assert_eq!(exp.results[0].canonical_ref, "JOB.1.8");
        assert!(exp.to_json().contains("\"contextGuard\""));
        // "perish" is in the global index (JOB.4.7) but NOT in JOB.1.8 — must not be falsely attributed to JOB.1.8!
        assert!(
            !exp.results[0].matched_in_pack_only.iter().any(|t| t == "perish"),
            "JOB.1.8 should not claim pack match on 'perish': {:?}",
            exp.results[0].matched_in_pack_only
        );
    }

    #[test]
    fn bridge_state_preserves_corpus_across_reload_pack() {
        let mut st = BridgeState::new();
        let tsv = "GEN.1.1\tIn the beginning God created the heavens and the earth.\n\
                   JHN.3.16\tFor God so loved the world that He gave His one and only Son.\n";
        assert!(st.load_corpus_tsv(tsv).contains("\"verseCount\":2"));
        let first = st.search_json(r#"{"query":"created heavens","limit":2}"#);
        assert!(first.contains("\"GEN.1.1\""), "first search failed: {first}");

        // Loading a pack after searching must keep the previously loaded corpus intact
        let pack = r#"{"v":3,"n":2,"pop":"eNA=","topics":[["salvation",[1,220]]]}"#;
        assert!(st.load_pack_json(pack).contains("\"n\":2"));
        let second = st.search_json(r#"{"query":"salvation","limit":2}"#);
        assert!(second.contains("\"ok\":true"), "second search failed: {second}");
        assert!(second.contains("\"JHN.3.16\""), "expected pack topic hit: {second}");
    }

    #[test]
    fn urim_bundle_parser_rejects_malformed_inputs() {
        assert!(parse_urim_bundle("NOTURIM\n{}\n").is_err());
        assert!(parse_urim_bundle("URIM1\nnot-json\n").is_err());
        assert!(parse_urim_bundle("URIM1\n{\"format\":\"urim-bundle-v1\",\"corpusBytes\":999,\"packBytes\":2}\nGEN.1.1\tHi\n{}").is_err());
    }
}
