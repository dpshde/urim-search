//! Corpus representation (`CorpusVerse`, `CorpusIndex`) and zero-copy `URIM1` bundle parser.
//!
//! `UrimBundleV1` (`*.urim`, distributed compressed as `.urim.br` / `.urim.gz`) eliminates all
//! manual corpus-alignment bugs for downstream consumers by bundling verbatim CC0 BSB + PD KJV
//! rows and `SearchPackV3` in one plain-UTF-8 length-framed payload:
//!
//! ```text
//! URIM1
//! {"format":"urim-bundle-v1","version":"0.1.0","packVersion":3,"verseCount":31086,"translations":["BSB","KJV"],"corpusBytes":N,"packBytes":M,"packSha256":"..."}
//! <exact N UTF-8 bytes of canonical REF\tBSB\tKJV TSV>
//! <exact M UTF-8 bytes of canonical SearchPackV3 JSON>
//! ```

use crate::json::{parse_json, JsonVal};

#[derive(Debug, Clone)]
pub struct CorpusVerse {
    pub ref_str: String,
    pub text: String,
    pub translations: Vec<(String, String)>,
    pub strongs: Vec<String>,
    pub entities: Vec<String>,
}

impl CorpusVerse {
    pub fn simple(ref_str: String, text: String) -> Self {
        Self {
            ref_str,
            text,
            translations: Vec::new(),
            strongs: Vec::new(),
            entities: Vec::new(),
        }
    }

    pub fn text_for(&self, tr: &str) -> &str {
        if tr.is_empty() || tr.eq_ignore_ascii_case("BSB") {
            return &self.text;
        }
        for (code, txt) in &self.translations {
            if code.eq_ignore_ascii_case(tr) && !txt.is_empty() {
                return txt.as_str();
            }
        }
        &self.text
    }

    pub fn explicit_text_for(&self, tr: &str) -> &str {
        if tr.eq_ignore_ascii_case("BSB") {
            return &self.text;
        }
        for (code, txt) in &self.translations {
            if code.eq_ignore_ascii_case(tr) {
                return txt.as_str();
            }
        }
        ""
    }
}

#[derive(Debug, Clone, Default)]
pub struct CorpusIndex {
    pub verses: Vec<CorpusVerse>,
}

impl CorpusIndex {
    /// Parses canonical 2-, 3-, or 5-column TSV:
    /// - `REF\tBSB`
    /// - `REF\tBSB\tKJV`
    /// - `REF\tBSB\tKJV\tSTRONGS\tENTITIES`
    pub fn from_tsv(raw: &str) -> Self {
        let mut verses = Vec::with_capacity(31_102);
        for line in raw.lines() {
            if line.is_empty() {
                continue;
            }
            let mut cols = line.split('\t');
            let Some(ref_str) = cols.next() else {
                continue;
            };
            let ref_trimmed = ref_str.trim();
            if ref_trimmed.is_empty() {
                continue;
            }
            let bsb = cols.next().unwrap_or("").to_string();
            let kjv = cols.next().unwrap_or("");
            let strongs_raw = cols.next().unwrap_or("");
            let entities_raw = cols.next().unwrap_or("");

            let translations = if kjv.is_empty() {
                Vec::new()
            } else {
                vec![("KJV".to_string(), kjv.to_string())]
            };
            let strongs = if strongs_raw.is_empty() {
                Vec::new()
            } else {
                strongs_raw
                    .split(',')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned)
                    .collect()
            };
            let entities = if entities_raw.is_empty() {
                Vec::new()
            } else {
                entities_raw
                    .split('|')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned)
                    .collect()
            };

            verses.push(CorpusVerse {
                ref_str: ref_trimmed.to_string(),
                text: bsb,
                translations,
                strongs,
                entities,
            });
        }
        Self { verses }
    }

    pub fn len(&self) -> usize {
        self.verses.len()
    }

    pub fn is_empty(&self) -> bool {
        self.verses.is_empty()
    }
}

#[derive(Debug, Clone)]
pub struct UrimBundleHeader {
    pub format: String,
    pub version: String,
    pub pack_version: usize,
    pub verse_count: usize,
    pub translations: Vec<String>,
    pub corpus_bytes: usize,
    pub pack_bytes: usize,
    pub pack_sha256: String,
}

#[derive(Debug, Clone, Copy)]
pub struct UrimBundleSlices<'a> {
    pub corpus_tsv: &'a str,
    pub pack_json: &'a str,
}

pub const URIM_BUNDLE_MAGIC: &str = "URIM1";

/// Parses a plain-UTF-8 `URIM1` self-contained bundle with zero intermediate copying.
pub fn parse_urim_bundle(raw: &str) -> Result<(UrimBundleHeader, UrimBundleSlices<'_>), String> {
    let bytes = raw.as_bytes();
    let nl1 = bytes
        .iter()
        .position(|&b| b == b'\n')
        .ok_or_else(|| "Invalid URIM bundle: missing magic header line".to_string())?;
    let magic = raw[..nl1].trim_end_matches('\r');
    if magic != URIM_BUNDLE_MAGIC {
        return Err(format!(
            "Invalid URIM bundle magic: expected '{URIM_BUNDLE_MAGIC}', got '{magic}'"
        ));
    }

    let rest1 = &raw[nl1 + 1..];
    let nl2 = rest1
        .as_bytes()
        .iter()
        .position(|&b| b == b'\n')
        .ok_or_else(|| "Invalid URIM bundle: missing JSON metadata line".to_string())?;
    let header_json = rest1[..nl2].trim_end_matches('\r');
    let meta = parse_json(header_json).map_err(|e| format!("Invalid URIM bundle header JSON: {e}"))?;

    let format = meta
        .get("format")
        .and_then(JsonVal::as_str)
        .unwrap_or("")
        .to_string();
    if format != "urim-bundle-v1" {
        return Err(format!(
            "Unsupported URIM bundle format '{format}' (expected 'urim-bundle-v1')"
        ));
    }
    let version = meta
        .get("version")
        .and_then(JsonVal::as_str)
        .unwrap_or("0.0.0")
        .to_string();
    let pack_version = meta
        .get("packVersion")
        .and_then(JsonVal::as_i64)
        .unwrap_or(0)
        .max(0) as usize;
    let verse_count = meta
        .get("verseCount")
        .and_then(JsonVal::as_i64)
        .unwrap_or(0)
        .max(0) as usize;
    let corpus_bytes = meta
        .get("corpusBytes")
        .and_then(JsonVal::as_i64)
        .ok_or_else(|| "URIM bundle header missing corpusBytes".to_string())?
        .max(0) as usize;
    let pack_bytes = meta
        .get("packBytes")
        .and_then(JsonVal::as_i64)
        .ok_or_else(|| "URIM bundle header missing packBytes".to_string())?
        .max(0) as usize;
    let pack_sha256 = meta
        .get("packSha256")
        .and_then(JsonVal::as_str)
        .unwrap_or("")
        .to_string();
    let translations = meta
        .get("translations")
        .and_then(JsonVal::as_arr)
        .map(|arr| {
            arr.iter()
                .filter_map(JsonVal::as_str)
                .map(ToOwned::to_owned)
                .collect()
        })
        .unwrap_or_else(|| vec!["BSB".to_string()]);

    let body_start = nl1 + 1 + nl2 + 1;
    let corpus_end = body_start
        .checked_add(corpus_bytes)
        .ok_or_else(|| "URIM bundle corpusBytes overflow".to_string())?;
    if corpus_end > raw.len() || !raw.is_char_boundary(corpus_end) {
        return Err(format!(
            "Truncated URIM bundle corpus section: expected {corpus_bytes} bytes"
        ));
    }
    let corpus_tsv = &raw[body_start..corpus_end];

    let mut pack_start = corpus_end;
    if raw.as_bytes().get(pack_start) == Some(&b'\r') {
        pack_start += 1;
    }
    if raw.as_bytes().get(pack_start) == Some(&b'\n') {
        pack_start += 1;
    }
    let pack_end = pack_start
        .checked_add(pack_bytes)
        .ok_or_else(|| "URIM bundle packBytes overflow".to_string())?;
    if pack_end > raw.len() || !raw.is_char_boundary(pack_end) {
        return Err(format!(
            "Truncated URIM bundle pack section: expected {pack_bytes} bytes"
        ));
    }
    let pack_json = &raw[pack_start..pack_end];

    Ok((
        UrimBundleHeader {
            format,
            version,
            pack_version,
            verse_count,
            translations,
            corpus_bytes,
            pack_bytes,
            pack_sha256,
        },
        UrimBundleSlices {
            corpus_tsv,
            pack_json,
        },
    ))
}
