//! Glass-box query explanation (`explain()`) for public transparency and debugging.
//!
//! Runs strictly on top of the frozen deterministic `ScriptureSearchEngine::search()` output
//! without modifying any ranking weights or hot-path performance.

use crate::corpus::CorpusVerse;
use crate::engine::{
    content_tokens, is_stopword, normalize_text, raw_tokens, stem, ScriptureSearchEngine,
    ScriptureSearchResponse, SearchScratch,
};
use crate::json::{push_json_escaped, push_json_str_array, push_json_usize};

#[derive(Debug, Clone)]
pub struct TokenTrace {
    pub raw: String,
    pub stem: String,
    pub in_corpus_vocab: bool,
    pub in_pack_index: bool,
    pub synonyms: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct HitExplanation {
    pub idx: usize,
    pub canonical_ref: String,
    pub book: String,
    pub chapter: u16,
    pub verse: u16,
    pub text: String,
    pub score: f64,
    pub pop: u8,
    pub prominence_tier: u8,
    pub doc_prior: f64,
    pub cg_bad_speaker: bool,
    pub cg_trap_risk: f64,
    pub matched_in_bsb: Vec<String>,
    pub matched_in_kjv: Vec<String>,
    pub matched_in_pack_only: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct SearchExplanation {
    pub query: String,
    pub normalized: String,
    pub raw_tokens: Vec<String>,
    pub content_tokens: Vec<String>,
    pub evaluative_question: bool,
    pub bare_book: bool,
    pub book_hint: Option<Vec<String>>,
    pub chapter_hint: Option<u16>,
    pub verse_hint: Option<u16>,
    pub verse_end_hint: Option<u16>,
    pub snapped: Vec<String>,
    pub confidence: f64,
    pub confidence_band: &'static str,
    pub token_traces: Vec<TokenTrace>,
    pub results: Vec<HitExplanation>,
}

pub fn confidence_band(conf: f64) -> &'static str {
    if conf >= 5.0 {
        "high"
    } else if conf >= 2.2 {
        "medium"
    } else {
        "low"
    }
}

pub fn explain_search(
    engine: &ScriptureSearchEngine,
    verses: &[CorpusVerse],
    query: &str,
    active_tr: &str,
    limit: usize,
    ignore_book_hint: bool,
    scratch: &mut SearchScratch,
) -> (ScriptureSearchResponse, SearchExplanation) {
    let resp = engine.search(verses, query, active_tr, limit, ignore_book_hint, scratch);
    let normalized = normalize_text(query);
    let r_toks = raw_tokens(query);
    let c_toks = content_tokens(query, true);
    let hint = engine.explain_book_hint(query, ignore_book_hint);
    let eval_q = engine.explain_eval_question(query);

    let mut seen_toks = std::collections::HashSet::new();
    let mut token_traces = Vec::new();
    for tok in &r_toks {
        if tok.len() < 2 || (is_stopword(tok) && !matches!(tok.as_str(), "god" | "lord" | "jesus" | "christ" | "spirit")) {
            continue;
        }
        if !seen_toks.insert(tok.clone()) {
            continue;
        }
        let st = stem(tok);
        let in_vocab = engine.is_in_vocab(tok) || engine.is_in_vocab(&st);
        let in_pack = engine.has_unified_term(tok) || engine.has_unified_term(&st);
        let mut syns = engine.has_synonym_for(tok);
        if syns.is_empty() && st != *tok {
            syns = engine.has_synonym_for(&st);
        }
        syns.truncate(8);
        token_traces.push(TokenTrace {
            raw: tok.clone(),
            stem: st,
            in_corpus_vocab: in_vocab,
            in_pack_index: in_pack,
            synonyms: syns,
        });
    }

    let mut results = Vec::with_capacity(resp.results.len());
    for hit in &resp.results {
        let (_, risk, bad_spk) = engine.cg_info(hit.idx);
        let (pop, prom, prior) = engine.explain_doc_meta(hit.idx);
        let norm_bsb = engine.explain_norm_text(hit.idx);
        let norm_q = engine.explain_norm_q(hit.idx);
        let kjv_norm = engine
            .corpus_index_of(hit.idx)
            .and_then(|ci| verses.get(ci))
            .map(|v| {
                let k = v.explicit_text_for("KJV");
                if k.is_empty() {
                    String::new()
                } else {
                    format!(" {} ", normalize_text(k))
                }
            })
            .unwrap_or_default();

        let mut matched_bsb = Vec::new();
        let mut matched_kjv = Vec::new();
        let mut matched_pack = Vec::new();
        for tr in &token_traces {
            let pat_raw = format!(" {} ", tr.raw);
            let pat_st = format!(" {}", tr.stem);
            let in_bsb = norm_bsb.contains(&pat_raw)
                || (tr.stem.len() >= 3 && norm_bsb.contains(&pat_st));
            let in_kjv = !kjv_norm.is_empty()
                && (kjv_norm.contains(&pat_raw)
                    || (tr.stem.len() >= 3 && kjv_norm.contains(&pat_st)));
            let in_q = !norm_q.is_empty()
                && (norm_q.contains(&pat_raw) || (tr.stem.len() >= 3 && norm_q.contains(&pat_st)));
            let in_doc_pack = engine.doc_has_term(hit.idx, &tr.raw)
                || (tr.stem != tr.raw && engine.doc_has_term(hit.idx, &tr.stem))
                || tr.synonyms.iter().any(|syn| engine.doc_has_term(hit.idx, syn));
            if in_bsb {
                matched_bsb.push(tr.raw.clone());
            } else if in_kjv {
                matched_kjv.push(tr.raw.clone());
            } else if in_q || in_doc_pack {
                matched_pack.push(tr.raw.clone());
            }
        }

        results.push(HitExplanation {
            idx: hit.idx,
            canonical_ref: hit.canonical_ref.clone(),
            book: hit.book.clone(),
            chapter: hit.chapter,
            verse: hit.verse,
            text: hit.text.clone(),
            score: hit.score,
            pop,
            prominence_tier: prom,
            doc_prior: prior as f64,
            cg_bad_speaker: bad_spk,
            cg_trap_risk: risk as f64,
            matched_in_bsb: matched_bsb,
            matched_in_kjv: matched_kjv,
            matched_in_pack_only: matched_pack,
        });
    }

    let explanation = SearchExplanation {
        query: query.to_string(),
        normalized,
        raw_tokens: r_toks,
        content_tokens: c_toks,
        evaluative_question: eval_q,
        bare_book: resp.bare_book,
        book_hint: resp.book_hint.clone(),
        chapter_hint: hint.chapter_hint,
        verse_hint: hint.verse_hint,
        verse_end_hint: hint.verse_end_hint,
        snapped: resp.snapped.clone(),
        confidence: resp.confidence,
        confidence_band: confidence_band(resp.confidence),
        token_traces,
        results,
    };
    (resp, explanation)
}

impl SearchExplanation {
    pub fn to_json(&self) -> String {
        let mut out = String::with_capacity(self.results.len() * 260 + 512);
        out.push_str("{\"ok\":true,\"query\":");
        push_json_escaped(&mut out, &self.query);
        out.push_str(",\"normalized\":");
        push_json_escaped(&mut out, &self.normalized);
        out.push_str(",\"rawTokens\":");
        push_json_str_array(&mut out, &self.raw_tokens);
        out.push_str(",\"contentTokens\":");
        push_json_str_array(&mut out, &self.content_tokens);
        out.push_str(",\"evaluativeQuestion\":");
        out.push_str(if self.evaluative_question { "true" } else { "false" });
        out.push_str(",\"bareBook\":");
        out.push_str(if self.bare_book { "true" } else { "false" });
        out.push_str(",\"bookHint\":");
        match &self.book_hint {
            Some(b) => push_json_str_array(&mut out, b),
            None => out.push_str("null"),
        }
        out.push_str(",\"chapterHint\":");
        match self.chapter_hint {
            Some(c) => push_json_usize(&mut out, c as usize),
            None => out.push_str("null"),
        }
        out.push_str(",\"verseHint\":");
        match self.verse_hint {
            Some(v) => push_json_usize(&mut out, v as usize),
            None => out.push_str("null"),
        }
        out.push_str(",\"verseEndHint\":");
        match self.verse_end_hint {
            Some(v) => push_json_usize(&mut out, v as usize),
            None => out.push_str("null"),
        }
        out.push_str(",\"snapped\":");
        push_json_str_array(&mut out, &self.snapped);
        out.push_str(",\"confidence\":");
        let conf = if self.confidence.is_finite() {
            (self.confidence * 1000.0).round() / 1000.0
        } else {
            0.0
        };
        out.push_str(&format!("{conf:.3}"));
        out.push_str(",\"confidenceBand\":");
        push_json_escaped(&mut out, self.confidence_band);

        out.push_str(",\"tokens\":[");
        for (i, t) in self.token_traces.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str("{\"raw\":");
            push_json_escaped(&mut out, &t.raw);
            out.push_str(",\"stem\":");
            push_json_escaped(&mut out, &t.stem);
            out.push_str(",\"inCorpusVocab\":");
            out.push_str(if t.in_corpus_vocab { "true" } else { "false" });
            out.push_str(",\"inPackIndex\":");
            out.push_str(if t.in_pack_index { "true" } else { "false" });
            out.push_str(",\"synonyms\":");
            push_json_str_array(&mut out, &t.synonyms);
            out.push('}');
        }
        out.push_str("],\"results\":[");
        for (i, r) in self.results.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str("{\"idx\":");
            push_json_usize(&mut out, r.idx);
            out.push_str(",\"ref\":");
            push_json_escaped(&mut out, &r.canonical_ref);
            out.push_str(",\"book\":");
            push_json_escaped(&mut out, &r.book);
            out.push_str(",\"chapter\":");
            push_json_usize(&mut out, r.chapter as usize);
            out.push_str(",\"verse\":");
            push_json_usize(&mut out, r.verse as usize);
            out.push_str(",\"text\":");
            push_json_escaped(&mut out, &r.text);
            out.push_str(",\"score\":");
            out.push_str(&format!("{:.3}", (r.score * 1000.0).round() / 1000.0));
            out.push_str(",\"pop\":");
            push_json_usize(&mut out, r.pop as usize);
            out.push_str(",\"prominenceTier\":");
            push_json_usize(&mut out, r.prominence_tier as usize);
            out.push_str(",\"docPrior\":");
            out.push_str(&format!("{:.3}", (r.doc_prior * 1000.0).round() / 1000.0));
            out.push_str(",\"contextGuard\":{\"badSpeaker\":");
            out.push_str(if r.cg_bad_speaker { "true" } else { "false" });
            out.push_str(",\"trapRisk\":");
            out.push_str(&format!("{:.3}", (r.cg_trap_risk * 1000.0).round() / 1000.0));
            out.push_str("},\"matched\":{\"bsb\":");
            push_json_str_array(&mut out, &r.matched_in_bsb);
            out.push_str(",\"kjv\":");
            push_json_str_array(&mut out, &r.matched_in_kjv);
            out.push_str(",\"packOrBridge\":");
            push_json_str_array(&mut out, &r.matched_in_pack_only);
            out.push_str("}}");
        }
        out.push_str("]}");
        out
    }
}
