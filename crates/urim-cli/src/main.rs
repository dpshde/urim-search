#![forbid(unsafe_code)]

mod mcp;

use std::env;
use std::fmt::Write as _;
use std::fs;
use std::io::{self, IsTerminal, Read};
use std::path::{Path, PathBuf};
use std::process;
use std::time::Instant;
use urim_search::explain::confidence_band;
use urim_search::{lookup_book, Engine, EngineInfo, ScriptureSearchResponse, SearchExplanation, SearchOptions, VERSION};

static EMBEDDED_BUNDLE_BR: &[u8] = include_bytes!("../../../data/urim-bundle.urim.br");

const MAX_MEASURE: usize = 74;
const MIN_MEASURE: usize = 36;
const MARGIN: &str = "     ";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ColorMode {
    Auto,
    Always,
    Never,
}

#[derive(Debug, Clone, Copy)]
struct Style {
    color: bool,
    interactive: bool,
    measure: usize,
}

impl Style {
    fn detect(color_mode: ColorMode, plain: bool) -> Self {
        let is_tty = io::stdout().is_terminal();
        let no_color = env::var_os("NO_COLOR").is_some_and(|v| !v.is_empty());
        let force_color = env::var_os("CLICOLOR_FORCE").is_some_and(|v| !v.is_empty() && v != "0");
        let clicolor_off = env::var_os("CLICOLOR").is_some_and(|v| v == "0");

        let interactive = !plain && (is_tty || color_mode == ColorMode::Always || force_color);
        let color = if plain {
            false
        } else {
            match color_mode {
                ColorMode::Always => true,
                ColorMode::Never => false,
                ColorMode::Auto => (is_tty && !no_color && !clicolor_off) || (force_color && !no_color),
            }
        };
        let cols = env::var("COLUMNS")
            .ok()
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(80);
        let measure = cols.saturating_sub(MARGIN.len() + 2).clamp(MIN_MEASURE, MAX_MEASURE);
        Self { color, interactive, measure }
    }

    fn paint(&self, code: &'static str, text: &str) -> String {
        if !self.color || text.is_empty() {
            text.to_string()
        } else {
            format!("\x1b[{code}m{text}\x1b[0m")
        }
    }

    fn bold(&self, text: &str) -> String {
        self.paint("1", text)
    }

    fn dim(&self, text: &str) -> String {
        self.paint("2", text)
    }

    fn accent(&self, text: &str) -> String {
        self.paint("1;36", text)
    }

    fn warn(&self, text: &str) -> String {
        self.paint("33", text)
    }

    fn danger(&self, text: &str) -> String {
        self.paint("1;31", text)
    }
}

fn human_book_name(code: &str, singular_psalm: bool) -> String {
    if let Some(b) = lookup_book(code) {
        if singular_psalm && b.code == "PSA" {
            return "Psalm".to_string();
        }
        return b.name.to_string();
    }
    code.to_string()
}

fn human_ref(book: &str, chapter: u16, verse: u16, fallback: &str) -> String {
    if chapter == 0 || verse == 0 {
        return fallback.to_string();
    }
    format!("{} {}:{}", human_book_name(book, true), chapter, verse)
}

fn wrap_words(text: &str, max_width: usize) -> Vec<String> {
    let width = max_width.max(16);
    let mut lines = Vec::new();
    let mut current = String::new();
    let mut cur_len = 0usize;

    for word in text.split_whitespace() {
        let wlen = word.chars().count();
        if cur_len == 0 {
            current.push_str(word);
            cur_len = wlen;
        } else if cur_len + 1 + wlen <= width {
            current.push(' ');
            current.push_str(word);
            cur_len += 1 + wlen;
        } else {
            lines.push(std::mem::take(&mut current));
            current.push_str(word);
            cur_len = wlen;
        }
    }
    if !current.is_empty() {
        lines.push(current);
    }
    lines
}

fn format_snapped(snapped: &[String]) -> String {
    snapped
        .iter()
        .map(|s| s.replace("->", " → ").replace("  ", " "))
        .collect::<Vec<_>>()
        .join(", ")
}

fn format_hint(books: &[String], chapter: Option<u16>) -> String {
    let names = books
        .iter()
        .map(|b| human_book_name(b, chapter.is_some()))
        .collect::<Vec<_>>()
        .join(", ");
    match chapter {
        Some(ch) => format!("{names} {ch}"),
        None => names,
    }
}

fn format_query_output(
    res: &ScriptureSearchResponse,
    translation: &str,
    q_ms: f64,
    show_scores: bool,
    style: Style,
) -> String {
    let mut out = String::new();

    // Non-TTY / --plain: clean, unwrapped paragraphs built for piping, pasting, and scripts.
    if !style.interactive {
        for (idx, h) in res.results.iter().enumerate() {
            if idx > 0 {
                out.push('\n');
            }
            let cite = human_ref(&h.book, h.chapter, h.verse, &h.canonical_ref);
            if show_scores {
                let _ = writeln!(out, "{cite}  ({} · {:.2})", h.canonical_ref, h.score);
            } else {
                let _ = writeln!(out, "{cite}");
            }
            let _ = writeln!(out, "{}", h.text);
        }
        return out;
    }

    // Interactive TTY: calm typographic layout — Scripture dominates, metadata stays peripheral.
    out.push('\n');

    let mut had_notice = false;
    if let Some(bh) = &res.book_hint {
        let label = format!("Filtered to {}", format_hint(bh, res.chapter_hint));
        let _ = writeln!(out, "{MARGIN}{}", style.dim(&label));
        had_notice = true;
    }
    if !res.snapped.is_empty() {
        let label = format!("Corrected {}", format_snapped(&res.snapped));
        let _ = writeln!(out, "{MARGIN}{}", style.dim(&label));
        had_notice = true;
    }
    let band = confidence_band(res.confidence);
    let top_score = res.results.first().map_or(0.0, |h| h.score);
    if !res.results.is_empty() && band == "low" && top_score < 16.0 {
        let _ = writeln!(
            out,
            "{MARGIN}{}",
            style.warn("Low confidence — query may be outside Scripture; closest matches:")
        );
        had_notice = true;
    }
    if had_notice {
        out.push('\n');
    }

    if res.results.is_empty() {
        let _ = writeln!(out, "{MARGIN}{}", style.dim("No matching verses found."));
        out.push('\n');
    } else {
        for (idx, h) in res.results.iter().enumerate() {
            let rank = style.dim(&format!("{:>2}", idx + 1));
            let cite = style.accent(&human_ref(&h.book, h.chapter, h.verse, &h.canonical_ref));
            if show_scores {
                let meta = style.dim(&format!("{} · {:.2}", h.canonical_ref, h.score));
                let _ = writeln!(out, " {rank}  {cite}  {meta}");
            } else {
                let _ = writeln!(out, " {rank}  {cite}");
            }
            for line in wrap_words(&h.text, style.measure) {
                let _ = writeln!(out, "{MARGIN}{line}");
            }
            out.push('\n');
        }
    }

    let hit_word = if res.results.len() == 1 { "result" } else { "results" };
    let footer = if show_scores {
        format!(
            "{translation} · {} {hit_word} · {q_ms:.2} ms · confidence {:.2} ({band})",
            res.results.len(),
            res.confidence
        )
    } else {
        format!("{translation} · {} {hit_word} · {q_ms:.2} ms", res.results.len())
    };
    let _ = writeln!(out, "{MARGIN}{}", style.dim(&footer));
    out
}

fn format_info_output(info: &EngineInfo, bundle_label: &str, load_ms: f64, style: Style) -> String {
    let mut out = String::new();
    let title = format!("urim-search v{}", info.version);
    if style.interactive {
        out.push('\n');
        let _ = writeln!(out, "  {}", style.accent(&title));
        out.push('\n');
    } else {
        let _ = writeln!(out, "{title}");
    }

    let pack_str = format!(
        "v{} (aligned: {}, context_guard: {})",
        info.pack_version, info.pack_loaded, info.has_context_guard
    );
    let vocab_str = format!("{} terms / {} postings", info.vocab_size, info.posting_count);
    let tr_str = info.translations.join(", ");
    let load_str = format!("{load_ms:.1} ms");
    let verses_str = info.verse_count.to_string();

    let mut rows: Vec<(&str, String)> = vec![
        ("bundle", bundle_label.to_string()),
        ("verses", verses_str),
        ("pack", pack_str),
        ("index", vocab_str),
        ("translations", tr_str),
    ];
    if let Some(sha) = &info.pack_sha256 {
        rows.push(("pack_sha256", sha.clone()));
    }
    rows.push(("load_time", load_str));

    for (k, v) in rows {
        let label = format!("{k:<14}");
        let _ = writeln!(out, "  {} {v}", style.dim(&label));
    }
    out
}

fn format_explain_output(exp: &SearchExplanation, q_ms: f64, style: Style) -> String {
    let mut out = String::new();
    if style.interactive {
        out.push('\n');
    }
    let header = format!("Explain  \"{}\"  ({q_ms:.2} ms)", exp.query);
    let _ = writeln!(out, "  {}", style.accent(&header));
    let _ = writeln!(out, "  {} {}", style.dim("normalized  "), exp.normalized);
    let mode_val = format!(
        "confidence {:.2} ({}) · evaluative={} · bare_book={}",
        exp.confidence, exp.confidence_band, exp.evaluative_question, exp.bare_book
    );
    let _ = writeln!(out, "  {} {mode_val}", style.dim("signal      "));
    if exp.book_hint.is_some() || exp.chapter_hint.is_some() || exp.verse_hint.is_some() {
        let _ = writeln!(
            out,
            "  {} books={:?} ch={:?} v={:?}..{:?}",
            style.dim("ref_hint    "),
            exp.book_hint,
            exp.chapter_hint,
            exp.verse_hint,
            exp.verse_end_hint
        );
    }
    if !exp.snapped.is_empty() {
        let _ = writeln!(out, "  {} {}", style.dim("typo_snaps  "), format_snapped(&exp.snapped));
    }

    out.push('\n');
    let _ = writeln!(out, "  {}", style.bold("Tokens"));
    for t in &exp.token_traces {
        let syns = if t.synonyms.is_empty() {
            String::new()
        } else {
            format!("  syn=[{}]", t.synonyms.join(", "))
        };
        let flags = style.dim(&format!(
            "stem={:<12} corpus={} pack={}{syns}",
            t.stem, t.in_corpus_vocab, t.in_pack_index
        ));
        let _ = writeln!(out, "    {:<14} {flags}", t.raw);
    }

    out.push('\n');
    let _ = writeln!(out, "  {}", style.bold("Results"));
    for (idx, h) in exp.results.iter().enumerate() {
        let rank = style.dim(&format!("{:>2}", idx + 1));
        let cite = style.accent(&human_ref(&h.book, h.chapter, h.verse, &h.canonical_ref));
        let stats = style.dim(&format!(
            "{} · score={:.2} · pop={} · prior={:.2}",
            h.canonical_ref, h.score, h.pop, h.doc_prior
        ));
        let cg = if h.cg_bad_speaker {
            style.danger(&format!("BAD_SPEAKER({:.2})", h.cg_trap_risk))
        } else if h.cg_trap_risk >= 0.45 {
            style.warn(&format!("RISK({:.2})", h.cg_trap_risk))
        } else {
            style.dim("clean")
        };
        let _ = writeln!(out, " {rank}  {cite}  {stats} · {cg}");
        let mut match_parts = Vec::new();
        if !h.matched_in_bsb.is_empty() {
            match_parts.push(format!("bsb=[{}]", h.matched_in_bsb.join(", ")));
        }
        if !h.matched_in_kjv.is_empty() {
            match_parts.push(format!("kjv=[{}]", h.matched_in_kjv.join(", ")));
        }
        if !h.matched_in_pack_only.is_empty() {
            match_parts.push(format!("pack=[{}]", h.matched_in_pack_only.join(", ")));
        }
        if !match_parts.is_empty() {
            let _ = writeln!(out, "{MARGIN}{}", style.dim(&match_parts.join("  ")));
        }
        let lines = if style.interactive {
            wrap_words(&h.text, style.measure)
        } else {
            vec![h.text.clone()]
        };
        for line in lines {
            let _ = writeln!(out, "{MARGIN}{line}");
        }
        out.push('\n');
    }
    out
}

fn usage(style: Style) -> String {
    format!(
        "{} — offline, portable, deterministic Scripture search engine\n\
         \n\
         {}\n\
         \x20 urim <query> [options]\n\
         \x20 urim query <query> [options]\n\
         \x20 urim explain <query> [options]   Inspect tokens, hints, snaps, confidence & Context Guard\n\
         \x20 urim info [options]              Show loaded bundle, verse count & pack alignment\n\
         \x20 urim bench [--runs N] [options]  Measure sub-millisecond cold/hot query latency\n\
         \x20 urim mcp [options]               Run offline JSON-RPC 2.0 stdio MCP server for AI agents\n\
         \n\
         {}\n\
         \x20 -n, --limit <N>        Maximum hits to return (default: 5, max: 50)\n\
         \x20 -t, --translation <T>  Active translation: BSB (default) or KJV\n\
         \x20 -v, --scores           Show scores, USFM codes & confidence band\n\
         \x20 --plain                Unstyled, unwrapped plain output (auto when piped or NO_COLOR)\n\
         \x20 --color                Force ANSI styling even when stdout is piped\n\
         \x20 --no-book-hint         Disable book/chapter filter extraction\n\
         \x20 --bundle <PATH>        External urim-bundle.urim[.br|.gz] (default: embedded or $URIM_BUNDLE)\n\
         \x20 --json                 Emit machine-readable JSON\n\
         \x20 -V, --version          Print version\n\
         \x20 -h, --help             Print this help\n",
        style.accent("urim"),
        style.bold("USAGE:"),
        style.bold("OPTIONS:"),
    )
}

fn find_default_bundle() -> Option<PathBuf> {
    if let Ok(p) = env::var("URIM_BUNDLE") {
        let pb = PathBuf::from(p);
        if pb.is_file() {
            return Some(pb);
        }
    }
    let candidates = [
        "data/urim-bundle.urim.br",
        "data/urim-bundle.urim.gz",
        "data/urim-bundle.urim",
        "packages/js/urim-bundle.urim.gz",
    ];
    if let Ok(cwd) = env::current_dir() {
        for c in &candidates {
            let p = cwd.join(c);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            for up in [
                dir,
                dir.parent().unwrap_or(dir),
                dir.parent().and_then(Path::parent).unwrap_or(dir),
            ] {
                for c in &candidates {
                    let p = up.join(c);
                    if p.is_file() {
                        return Some(p);
                    }
                }
                let sibling = up.join("urim-bundle.urim.br");
                if sibling.is_file() {
                    return Some(sibling);
                }
            }
        }
    }
    None
}

fn decode_bundle_bytes(raw: &[u8], label: &str) -> Result<String, String> {
    if raw.starts_with(b"URIM1\n") || raw.starts_with(b"URIM1\r\n") {
        return String::from_utf8(raw.to_vec())
            .map_err(|e| format!("Invalid UTF-8 bundle ({label}): {e}"));
    }
    if raw.len() >= 2 && raw[0] == 0x1f && raw[1] == 0x8b {
        let mut dec = flate2::read::GzDecoder::new(raw);
        let mut out = Vec::with_capacity(raw.len() * 4);
        dec.read_to_end(&mut out)
            .map_err(|e| format!("Failed to gunzip {label}: {e}"))?;
        return String::from_utf8(out)
            .map_err(|e| format!("Invalid UTF-8 after gunzip ({label}): {e}"));
    }
    let mut dec = brotli_decompressor::Decompressor::new(raw, 32 * 1024);
    let mut out = Vec::with_capacity(raw.len() * 5);
    dec.read_to_end(&mut out)
        .map_err(|e| format!("Failed to brotli-decompress {label}: {e}"))?;
    String::from_utf8(out).map_err(|e| format!("Invalid UTF-8 after brotli decode ({label}): {e}"))
}

fn load_bundle_utf8(path: &Path) -> Result<String, String> {
    let raw = fs::read(path).map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    decode_bundle_bytes(&raw, &path.display().to_string())
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        let style = Style::detect(ColorMode::Auto, false);
        print!("{}", usage(style));
        return;
    }

    let mut limit: usize = 5;
    let mut translation = "BSB".to_string();
    let mut ignore_book_hint = false;
    let mut bundle_path: Option<PathBuf> = None;
    let mut as_json = false;
    let mut show_scores = false;
    let mut plain = false;
    let mut color_mode = ColorMode::Auto;
    let mut runs: usize = 200;
    let mut positional: Vec<String> = Vec::new();
    let mut show_help = false;

    let mut i = 0;
    let mut after_double_dash = false;
    while i < args.len() {
        if after_double_dash {
            positional.push(args[i].clone());
            i += 1;
            continue;
        }
        match args[i].as_str() {
            "--" => after_double_dash = true,
            "-h" | "--help" => show_help = true,
            "-V" | "--version" => {
                println!("urim {VERSION}");
                return;
            }
            "--json" => as_json = true,
            "-v" | "--scores" => show_scores = true,
            "--plain" => plain = true,
            "--color" => color_mode = ColorMode::Always,
            "--no-color" => color_mode = ColorMode::Never,
            "--no-book-hint" => ignore_book_hint = true,
            "-n" | "--limit" => {
                i += 1;
                if let Some(v) = args.get(i).and_then(|s| s.parse::<usize>().ok()) {
                    limit = v.clamp(1, 50);
                } else {
                    eprintln!("Error: --limit requires an integer 1..50");
                    process::exit(2);
                }
            }
            "-t" | "--translation" => {
                i += 1;
                if let Some(v) = args.get(i) {
                    translation = v.to_uppercase();
                } else {
                    eprintln!("Error: --translation requires BSB or KJV");
                    process::exit(2);
                }
            }
            "--bundle" => {
                i += 1;
                if let Some(v) = args.get(i) {
                    bundle_path = Some(PathBuf::from(v));
                } else {
                    eprintln!("Error: --bundle requires a file path");
                    process::exit(2);
                }
            }
            "--runs" => {
                i += 1;
                if let Some(v) = args.get(i).and_then(|s| s.parse::<usize>().ok()) {
                    runs = v.max(1);
                } else {
                    eprintln!("Error: --runs requires a positive integer");
                    process::exit(2);
                }
            }
            other if other.starts_with('-') && other.len() > 1 => {
                eprintln!("Error: unknown option '{other}' (pass '--' before queries starting with '-')");
                process::exit(2);
            }
            other => positional.push(other.to_string()),
        }
        i += 1;
    }

    let style = Style::detect(color_mode, plain);
    if show_help {
        print!("{}", usage(style));
        return;
    }

    let (cmd, query) = match positional.first().map(String::as_str) {
        Some("query") => ("query", positional[1..].join(" ")),
        Some("explain") => ("explain", positional[1..].join(" ")),
        Some("info") => ("info", String::new()),
        Some("bench") => ("bench", String::new()),
        Some("mcp") => ("mcp", String::new()),
        Some(_) => ("query", positional.join(" ")),
        None => {
            print!("{}", usage(style));
            return;
        }
    };

    let resolved_path = bundle_path.or_else(find_default_bundle);
    let bundle_label = resolved_path
        .as_ref()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|| "embedded (urim-bundle.urim.br)".to_string());

    let t_load = Instant::now();
    let bundle_utf8 = match &resolved_path {
        Some(bpath) => match load_bundle_utf8(bpath) {
            Ok(s) => s,
            Err(e) => {
                eprintln!("Error: {e}");
                process::exit(1);
            }
        },
        None => match decode_bundle_bytes(EMBEDDED_BUNDLE_BR, "embedded urim-bundle.urim.br") {
            Ok(s) => s,
            Err(e) => {
                eprintln!("Error: {e}");
                process::exit(1);
            }
        },
    };
    let mut engine = match Engine::from_bundle_str(&bundle_utf8) {
        Ok(e) => e,
        Err(e) => {
            eprintln!("Error: {e}");
            process::exit(1);
        }
    };
    let load_ms = t_load.elapsed().as_secs_f64() * 1000.0;

    let opts = SearchOptions {
        translation: translation.clone(),
        limit,
        ignore_book_hint,
    };

    match cmd {
        "info" => {
            let info = engine.info();
            if as_json {
                println!("{}", info.to_json());
            } else {
                print!("{}", format_info_output(&info, &bundle_label, load_ms, style));
            }
        }
        "query" => {
            if query.trim().is_empty() {
                eprintln!("Error: query cannot be empty");
                process::exit(2);
            }
            let t0 = Instant::now();
            let res = engine.search(&query, &opts);
            let q_ms = t0.elapsed().as_secs_f64() * 1000.0;
            if as_json {
                println!("{}", res.to_json());
            } else {
                print!("{}", format_query_output(&res, &translation, q_ms, show_scores, style));
            }
        }
        "explain" => {
            if query.trim().is_empty() {
                eprintln!("Error: explain requires a query");
                process::exit(2);
            }
            let t0 = Instant::now();
            let exp = engine.explain(&query, &opts);
            let q_ms = t0.elapsed().as_secs_f64() * 1000.0;
            if as_json {
                println!("{}", exp.to_json());
            } else {
                print!("{}", format_explain_output(&exp, q_ms, style));
            }
        }
        "bench" => {
            let sample = [
                "love your enemies",
                "is it a sin to play the lottery",
                "should a suffering person curse god and die",
                "job layoff and unemployment",
                "in romans nothing can separate us from god",
                "only begotten son",
                "shepard leads me beside still waters",
                "kubernetes terraform container",
            ];
            let mut times = Vec::with_capacity(runs);
            for r in 0..runs {
                let q = sample[r % sample.len()];
                let t0 = Instant::now();
                let _ = engine.search(q, &opts);
                times.push(t0.elapsed().as_secs_f64() * 1000.0);
            }
            times.sort_by(|a, b| a.total_cmp(b));
            let p50 = times[times.len() / 2];
            let p95 = times[(times.len() * 95) / 100];
            let p99 = times[(times.len() * 99) / 100];
            let mean: f64 = times.iter().sum::<f64>() / (times.len() as f64);
            println!(
                "urim bench ({runs} queries, cold bundle load {load_ms:.1} ms): mean={mean:.3} ms | p50={p50:.3} ms | p95={p95:.3} ms | p99={p99:.3} ms"
            );
        }
        "mcp" => {
            if let Err(e) = mcp::serve_stdio_mcp(&mut engine) {
                eprintln!("MCP server error: {e}");
                process::exit(1);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use urim_search::ScriptureSearchHit;

    fn sample_response(confidence: f64) -> ScriptureSearchResponse {
        ScriptureSearchResponse {
            results: vec![
                ScriptureSearchHit {
                    idx: 0,
                    canonical_ref: "1TI.6.10".to_string(),
                    book: "1TI".to_string(),
                    chapter: 6,
                    verse: 10,
                    text: "For the love of money is the root of all kinds of evil. By craving it, some have wandered away from the faith and pierced themselves with many sorrows.".to_string(),
                    score: 75.53,
                    pop: 42,
                },
                ScriptureSearchHit {
                    idx: 1,
                    canonical_ref: "PSA.23.1".to_string(),
                    book: "PSA".to_string(),
                    chapter: 23,
                    verse: 1,
                    text: "The LORD is my shepherd; I shall not want.".to_string(),
                    score: 40.0,
                    pop: 99,
                },
            ],
            book_hint: None,
            chapter_hint: None,
            snapped: Vec::new(),
            confidence,
            bare_book: false,
            pack_loaded: true,
        }
    }

    #[test]
    fn human_citations_use_canon_names_and_singular_psalm() {
        assert_eq!(human_ref("1TI", 6, 10, "1TI.6.10"), "1 Timothy 6:10");
        assert_eq!(human_ref("PSA", 23, 1, "PSA.23.1"), "Psalm 23:1");
        assert_eq!(human_ref("PRO", 13, 11, "PRO.13.11"), "Proverbs 13:11");
        assert_eq!(human_ref("SNG", 2, 1, "SNG.2.1"), "Song of Solomon 2:1");
        assert_eq!(human_ref("XXX", 0, 0, "XXX.0.0"), "XXX.0.0");
    }

    #[test]
    fn wrap_words_respects_measure_and_utf8_punctuation() {
        let text = "“I have seen a son of Jesse of Bethlehem who knows how to play the harp.”";
        let lines = wrap_words(text, 32);
        assert!(lines.len() >= 3);
        for line in &lines {
            assert!(line.chars().count() <= 32, "line exceeded measure: {line}");
        }
        assert_eq!(lines.join(" "), text);
    }

    #[test]
    fn plain_output_has_no_ansi_and_no_hard_wraps() {
        let res = sample_response(42.85);
        let style = Style { color: false, interactive: false, measure: 72 };
        let out = format_query_output(&res, "BSB", 0.29, false, style);
        assert!(!out.contains('\x1b'));
        assert!(out.contains("1 Timothy 6:10\nFor the love of money is the root of all kinds of evil. By craving it, some have wandered away from the faith and pierced themselves with many sorrows.\n"));
        assert!(!out.contains("75.53"));
        assert!(!out.contains("1TI.6.10"));
    }

    #[test]
    fn tty_output_hides_scores_by_default_and_shows_when_requested() {
        let res = sample_response(42.85);
        let style = Style { color: true, interactive: true, measure: 68 };

        let concise = format_query_output(&res, "BSB", 0.29, false, style);
        assert!(concise.contains("\x1b[1;36m1 Timothy 6:10\x1b[0m"));
        assert!(concise.contains("BSB · 2 results · 0.29 ms"));
        assert!(!concise.contains("75.53"));
        assert!(!concise.contains("1TI.6.10"));

        let verbose = format_query_output(&res, "BSB", 0.29, true, style);
        assert!(verbose.contains("1TI.6.10 · 75.53"));
        assert!(verbose.contains("confidence 42.85 (high)"));
    }

    #[test]
    fn low_confidence_surfaces_abstention_notice_only_for_weak_hits() {
        let mut weak = sample_response(0.94);
        weak.results[0].score = 10.08;
        let style = Style { color: false, interactive: true, measure: 72 };
        let out_weak = format_query_output(&weak, "BSB", 0.18, false, style);
        assert!(out_weak.contains("Low confidence"));

        let mut strong_cg = sample_response(2.16);
        strong_cg.results[0].score = 22.45;
        let out_strong = format_query_output(&strong_cg, "BSB", 0.21, false, style);
        assert!(!out_strong.contains("Low confidence"));
    }
}
