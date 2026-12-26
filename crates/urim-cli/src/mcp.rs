use std::io::{self, BufRead, Write};
use urim_search::json::{parse_json, push_json_escaped, JsonVal};
use urim_search::{books_catalog_json, Engine, SearchOptions, VERSION};

const PROTOCOL_VERSION: &str = "2024-11-05";

fn write_response(out: &mut impl Write, payload: &str) -> io::Result<()> {
    out.write_all(payload.as_bytes())?;
    out.write_all(b"\n")?;
    out.flush()
}

fn id_to_json(id: Option<&JsonVal>) -> String {
    match id {
        Some(JsonVal::Num(n)) => {
            if n.fract() == 0.0 {
                format!("{}", *n as i64)
            } else {
                format!("{n}")
            }
        }
        Some(JsonVal::Str(s)) => {
            let mut out = String::with_capacity(s.len() + 2);
            push_json_escaped(&mut out, s);
            out
        }
        _ => "null".to_string(),
    }
}

fn jsonrpc_ok(id_json: &str, result_json: &str) -> String {
    format!("{{\"jsonrpc\":\"2.0\",\"id\":{id_json},\"result\":{result_json}}}")
}

fn jsonrpc_err(id_json: &str, code: i32, msg: &str) -> String {
    let mut esc = String::with_capacity(msg.len() + 2);
    push_json_escaped(&mut esc, msg);
    format!("{{\"jsonrpc\":\"2.0\",\"id\":{id_json},\"error\":{{\"code\":{code},\"message\":{esc}}}}}")
}

fn tool_text_result(text: &str, is_error: bool) -> String {
    let mut esc = String::with_capacity(text.len() + 16);
    push_json_escaped(&mut esc, text);
    if is_error {
        format!("{{\"content\":[{{\"type\":\"text\",\"text\":{esc}}}],\"isError\":true}}")
    } else {
        format!("{{\"content\":[{{\"type\":\"text\",\"text\":{esc}}}]}}")
    }
}

fn tools_list_json() -> &'static str {
    concat!(
        "{\"tools\":[",
        "{\"name\":\"urim_search\",\"description\":\"Run deterministic, zero-ML offline Scripture search across 31,086 BSB/KJV verses with full-canon Context Guard trap suppression and QPP-NQC confidence.\",",
        "\"inputSchema\":{\"type\":\"object\",\"properties\":{\"query\":{\"type\":\"string\",\"description\":\"Natural language question, verse fragment, topic, or book-scoped query\"},\"limit\":{\"type\":\"integer\",\"minimum\":1,\"maximum\":50,\"default\":5},\"translation\":{\"type\":\"string\",\"enum\":[\"BSB\",\"KJV\"],\"default\":\"BSB\"},\"ignoreBookHint\":{\"type\":\"boolean\",\"default\":false}},\"required\":[\"query\"]}},",
        "{\"name\":\"urim_explain\",\"description\":\"Return a glass-box trace of query normalization, inline ref/book hints, typo snaps, synonym/OOV expansions, QPP-NQC confidence, and per-hit Context Guard trap flags.\",",
        "\"inputSchema\":{\"type\":\"object\",\"properties\":{\"query\":{\"type\":\"string\"},\"limit\":{\"type\":\"integer\",\"minimum\":1,\"maximum\":50,\"default\":5},\"translation\":{\"type\":\"string\",\"enum\":[\"BSB\",\"KJV\"],\"default\":\"BSB\"},\"ignoreBookHint\":{\"type\":\"boolean\",\"default\":false}},\"required\":[\"query\"]}},",
        "{\"name\":\"urim_info\",\"description\":\"Return loaded urim-search version, verse count, pack version, Context Guard status, vocabulary size, and pack SHA-256.\",\"inputSchema\":{\"type\":\"object\",\"properties\":{}}},",
        "{\"name\":\"urim_books\",\"description\":\"Return the canonical 85-book USFM catalog with abbreviations, aliases, testament, section, and chapter counts.\",\"inputSchema\":{\"type\":\"object\",\"properties\":{}}}",
        "]}"
    )
}

fn resources_list_json() -> &'static str {
    concat!(
        "{\"resources\":[",
        "{\"uri\":\"urim://info\",\"name\":\"Engine Info\",\"description\":\"Loaded urim-search bundle and SearchPackV3 metadata\",\"mimeType\":\"application/json\"},",
        "{\"uri\":\"urim://books\",\"name\":\"Canonical Books Catalog\",\"description\":\"85-book USFM canonical metadata & aliases\",\"mimeType\":\"application/json\"}",
        "]}"
    )
}

fn parse_opts(args: Option<&JsonVal>, default_limit: usize) -> (String, SearchOptions) {
    let query = args
        .and_then(|a| a.get("query"))
        .and_then(JsonVal::as_str)
        .unwrap_or("")
        .to_string();
    let translation = args
        .and_then(|a| a.get("translation"))
        .and_then(JsonVal::as_str)
        .unwrap_or("BSB")
        .to_uppercase();
    let limit = args
        .and_then(|a| a.get("limit"))
        .and_then(JsonVal::as_i64)
        .unwrap_or(default_limit as i64)
        .clamp(1, 50) as usize;
    let ignore_book_hint = args
        .and_then(|a| a.get("ignoreBookHint"))
        .and_then(JsonVal::as_bool)
        .unwrap_or(false);
    (
        query,
        SearchOptions {
            translation,
            limit,
            ignore_book_hint,
        },
    )
}

pub fn serve_stdio_mcp(engine: &mut Engine) -> io::Result<()> {
    let stdin = io::stdin();
    let mut stdout = io::stdout().lock();

    for line_res in stdin.lock().lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(req) = parse_json(trimmed) else {
            write_response(&mut stdout, &jsonrpc_err("null", -32700, "Parse error"))?;
            continue;
        };
        let id_val = req.get("id");
        let id_json = id_to_json(id_val);
        let method = req.get("method").and_then(JsonVal::as_str).unwrap_or("");
        let params = req.get("params");

        // JSON-RPC notifications have no id and expect no reply
        if id_val.is_none() {
            continue;
        }

        let response = match method {
            "initialize" => {
                let mut ver_esc = String::new();
                push_json_escaped(&mut ver_esc, VERSION);
                let result = format!(
                    "{{\"protocolVersion\":\"{PROTOCOL_VERSION}\",\"capabilities\":{{\"tools\":{{}},\"resources\":{{}}}},\"serverInfo\":{{\"name\":\"urim-search\",\"version\":{ver_esc}}}}}"
                );
                jsonrpc_ok(&id_json, &result)
            }
            "ping" => jsonrpc_ok(&id_json, "{}"),
            "tools/list" => jsonrpc_ok(&id_json, tools_list_json()),
            "tools/call" => {
                let name = params
                    .and_then(|p| p.get("name"))
                    .and_then(JsonVal::as_str)
                    .unwrap_or("");
                let args = params.and_then(|p| p.get("arguments"));
                match name {
                    "urim_search" => {
                        let (q, opts) = parse_opts(args, 5);
                        if q.trim().is_empty() {
                            jsonrpc_ok(&id_json, &tool_text_result("query must be non-empty", true))
                        } else {
                            let json = engine.search(&q, &opts).to_json();
                            jsonrpc_ok(&id_json, &tool_text_result(&json, false))
                        }
                    }
                    "urim_explain" => {
                        let (q, opts) = parse_opts(args, 5);
                        if q.trim().is_empty() {
                            jsonrpc_ok(&id_json, &tool_text_result("query must be non-empty", true))
                        } else {
                            let json = engine.explain(&q, &opts).to_json();
                            jsonrpc_ok(&id_json, &tool_text_result(&json, false))
                        }
                    }
                    "urim_info" => {
                        let json = engine.info().to_json();
                        jsonrpc_ok(&id_json, &tool_text_result(&json, false))
                    }
                    "urim_books" => {
                        let json = books_catalog_json();
                        jsonrpc_ok(&id_json, &tool_text_result(&json, false))
                    }
                    other => jsonrpc_err(&id_json, -32602, &format!("Unknown tool: {other}")),
                }
            }
            "resources/list" => jsonrpc_ok(&id_json, resources_list_json()),
            "resources/read" => {
                let uri = params
                    .and_then(|p| p.get("uri"))
                    .and_then(JsonVal::as_str)
                    .unwrap_or("");
                match uri {
                    "urim://info" => {
                        let mut text_esc = String::new();
                        push_json_escaped(&mut text_esc, &engine.info().to_json());
                        let res = format!("{{\"contents\":[{{\"uri\":\"urim://info\",\"mimeType\":\"application/json\",\"text\":{text_esc}}}]}}");
                        jsonrpc_ok(&id_json, &res)
                    }
                    "urim://books" => {
                        let mut text_esc = String::new();
                        push_json_escaped(&mut text_esc, &books_catalog_json());
                        let res = format!("{{\"contents\":[{{\"uri\":\"urim://books\",\"mimeType\":\"application/json\",\"text\":{text_esc}}}]}}");
                        jsonrpc_ok(&id_json, &res)
                    }
                    other => jsonrpc_err(&id_json, -32602, &format!("Unknown resource: {other}")),
                }
            }
            other => jsonrpc_err(&id_json, -32601, &format!("Method not found: {other}")),
        };

        write_response(&mut stdout, &response)?;
    }

    Ok(())
}
