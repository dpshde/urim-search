mod mcp;

use std::env;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process;
use std::time::Instant;
use urim_search::{Engine, SearchOptions, VERSION};

static EMBEDDED_BUNDLE_BR: &[u8] = include_bytes!("../../../data/urim-bundle.urim.br");

fn usage() -> &'static str {
    "urim — offline, portable, deterministic Scripture search engine\n\
     \n\
     USAGE:\n\
       urim <query> [options]\n\
       urim query <query> [options]\n\
       urim explain <query> [options]   Inspect tokens, hints, snaps, confidence & Context Guard\n\
       urim info [options]              Show loaded bundle, verse count & pack alignment\n\
       urim bench [--runs N] [options]  Measure sub-millisecond cold/hot query latency\n\
       urim mcp [options]               Run offline JSON-RPC 2.0 stdio MCP server for AI agents\n\
     \n\
     OPTIONS:\n\
       -n, --limit <N>        Maximum hits to return (default: 5, max: 50)\n\
       -t, --translation <T>  Active translation: BSB (default) or KJV\n\
       --no-book-hint         Disable book/chapter filter extraction\n\
       --bundle <PATH>        Path to external urim-bundle.urim[.br|.gz] (default: built-in embedded bundle or $URIM_BUNDLE)\n\
       --json                 Emit machine-readable JSON\n\
       -V, --version          Print version\n\
       -h, --help             Print this help\n"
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
            for up in [dir, dir.parent().unwrap_or(dir), dir.parent().and_then(Path::parent).unwrap_or(dir)] {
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
        print!("{}", usage());
        return;
    }

    let mut limit: usize = 5;
    let mut translation = "BSB".to_string();
    let mut ignore_book_hint = false;
    let mut bundle_path: Option<PathBuf> = None;
    let mut as_json = false;
    let mut runs: usize = 200;
    let mut positional: Vec<String> = Vec::new();

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "-h" | "--help" => {
                print!("{}", usage());
                return;
            }
            "-V" | "--version" => {
                println!("urim {VERSION}");
                return;
            }
            "--json" => as_json = true,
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
                }
            }
            other => positional.push(other.to_string()),
        }
        i += 1;
    }

    let (cmd, query) = match positional.first().map(String::as_str) {
        Some("query") => ("query", positional[1..].join(" ")),
        Some("explain") => ("explain", positional[1..].join(" ")),
        Some("info") => ("info", String::new()),
        Some("bench") => ("bench", String::new()),
        Some("mcp") => ("mcp", String::new()),
        Some(_) => ("query", positional.join(" ")),
        None => {
            print!("{}", usage());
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
        translation,
        limit,
        ignore_book_hint,
    };

    match cmd {
        "info" => {
            let info = engine.info();
            if as_json {
                println!("{}", info.to_json());
            } else {
                println!("urim-search v{}", info.version);
                println!("  bundle:        {bundle_label}");
                println!("  verses:        {}", info.verse_count);
                println!("  pack:          v{} (aligned: {}, context_guard: {})", info.pack_version, info.pack_loaded, info.has_context_guard);
                println!("  vocab/postings: {} terms / {} postings", info.vocab_size, info.posting_count);
                println!("  translations:  {}", info.translations.join(", "));
                if let Some(sha) = info.pack_sha256 {
                    println!("  pack_sha256:   {sha}");
                }
                println!("  load_time:     {load_ms:.1} ms");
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
                println!(
                    "Query: \"{}\"  [{:.2} ms | confidence {:.2} | {} results]",
                    query,
                    q_ms,
                    res.confidence,
                    res.results.len()
                );
                if let Some(bh) = &res.book_hint {
                    println!("  hint: books={:?} chapter={:?}", bh, res.chapter_hint);
                }
                if !res.snapped.is_empty() {
                    println!("  typo-snap: {}", res.snapped.join(", "));
                }
                for (idx, h) in res.results.iter().enumerate() {
                    println!("  {}. {:<10} ({:>6.2})  {}", idx + 1, h.canonical_ref, h.score, h.text);
                }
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
                println!("=== Urim Explain ({q_ms:.2} ms) ===");
                println!("  query:       \"{}\"", exp.query);
                println!("  normalized:  \"{}\"", exp.normalized);
                println!(
                    "  mode:        evaluative_question={} | bare_book={} | confidence={:.3} ({})",
                    exp.evaluative_question, exp.bare_book, exp.confidence, exp.confidence_band
                );
                if exp.book_hint.is_some() || exp.chapter_hint.is_some() || exp.verse_hint.is_some() {
                    println!(
                        "  ref_hint:    books={:?} ch={:?} v={:?}..{:?}",
                        exp.book_hint, exp.chapter_hint, exp.verse_hint, exp.verse_end_hint
                    );
                }
                if !exp.snapped.is_empty() {
                    println!("  typo_snaps:  {}", exp.snapped.join(", "));
                }
                println!("  tokens:");
                for t in &exp.token_traces {
                    let syns = if t.synonyms.is_empty() {
                        "-".to_string()
                    } else {
                        t.synonyms.join(", ")
                    };
                    println!(
                        "    - {:<14} stem={:<12} corpus={} pack={} syn=[{}]",
                        t.raw, t.stem, t.in_corpus_vocab, t.in_pack_index, syns
                    );
                }
                println!("  results:");
                for (idx, h) in exp.results.iter().enumerate() {
                    let cg_flag = if h.cg_bad_speaker {
                        format!("BAD_SPEAKER(risk={:.2})", h.cg_trap_risk)
                    } else if h.cg_trap_risk >= 0.45 {
                        format!("RISK({:.2})", h.cg_trap_risk)
                    } else {
                        "clean".to_string()
                    };
                    println!(
                        "    {}. {:<10} score={:<7.2} pop={:<3} prior={:.2} cg={}",
                        idx + 1,
                        h.canonical_ref,
                        h.score,
                        h.pop,
                        h.doc_prior,
                        cg_flag
                    );
                    println!(
                        "       match: bsb={:?} kjv={:?} pack={:?}",
                        h.matched_in_bsb, h.matched_in_kjv, h.matched_in_pack_only
                    );
                    println!("       \"{}\"", h.text);
                }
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
