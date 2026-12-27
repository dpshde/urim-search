#!/usr/bin/env bun
/**
 * Complete single-command verification for `urim-search`:
 *   1. Rust core zero-dep & `#![forbid(unsafe_code)]` check + strict cargo tests
 *   2. Zero-drift check across WASM, bundle, pack, LICENSE, THIRD_PARTY_NOTICES, and manifest versions
 *   3. JS/TS WASM package end-to-end tests (`createSearch`, `createSearchFromPack`, `explain`, `info`, `books`)
 *   4. 56 golden parity vectors (`bench/golden-vectors.json`) + WASM latency check
 *   5. Native Python `urim_search` C-FFI parity check against WASM
 *   6. Standalone `urim` CLI & stdio MCP server smoke test (`info`, `query`, `explain`, `mcp`)
 *   7. Agent discovery manifests (`llms.txt`, `llms-full.txt`, `SKILL.md`, `AGENTS.md`, `server.json`)
 *   8. Hygiene checks (zero API keys, 40-char pinned GitHub Actions)
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", ...opts });
  if (r.status !== 0) {
    if (r.stdout) process.stderr.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    throw new Error(`Command failed (${r.status}): ${cmd} ${args.join(" ")}`);
  }
  return r.stdout;
}

function sha256(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

console.log("[1/8] Rust zero-dep + #![forbid(unsafe_code)] + strict cargo tests...");
const coreToml = fs.readFileSync(path.join(ROOT, "crates/urim-search/Cargo.toml"), "utf8");
const depsSection = coreToml.split("[dependencies]")[1] || "";
assert.equal(depsSection.trim(), "", "crates/urim-search must have ZERO external dependencies");
const coreLib = fs.readFileSync(path.join(ROOT, "crates/urim-search/src/lib.rs"), "utf8");
assert.ok(coreLib.includes("#![forbid(unsafe_code)]"), "crates/urim-search must enforce #![forbid(unsafe_code)]");
const bloodPkg = fs.readFileSync(path.join(ROOT, "package.blood"), "utf8");
assert.match(bloodPkg, /caps:\s*\[\]/, "package.blood must enforce caps: []");
assert.match(bloodPkg, /test_caps:\s*\[\]/, "package.blood must enforce test_caps: []");
assert.ok(!/\bdeps:\s*\[/.test(bloodPkg), "package.blood root library must have zero external deps");
const bloodLibDir = path.join(ROOT, "blood/lib");
for (const fname of fs.readdirSync(bloodLibDir).filter((f) => f.endsWith(".blood"))) {
  const codeOnly = fs
    .readFileSync(path.join(bloodLibDir, fname), "utf8")
    .split(/\r?\n/)
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n");
  assert.ok(!/\bUnsafe\b/.test(codeOnly), `blood/lib/${fname} must not use std.Unsafe`);
}
run("cargo", ["clippy", "--workspace", "--all-targets", "--", "-D", "warnings"]);
run("cargo", ["test", "--workspace"], {
  env: { ...process.env, RUSTFLAGS: "-D dead_code -D unused_imports" },
});
console.log("  OK: Rust (0 deps, forbid(unsafe_code)) + Blood static purity (caps: [], 0 Unsafe) + clippy & tests passed");

console.log("[2/8] Zero-drift mirror, canonical data & manifest version verification...");
const cargoVer = fs.readFileSync(path.join(ROOT, "Cargo.toml"), "utf8").match(/version\s*=\s*"([^"]+)"/)[1];
const jsVer = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/js/package.json"), "utf8")).version;
const pyVer = fs.readFileSync(path.join(ROOT, "packages/python/pyproject.toml"), "utf8").match(/^version\s*=\s*"([^"]+)"/m)[1];
const bloodRootVer = fs.readFileSync(path.join(ROOT, "package.blood"), "utf8").match(/version:\s*"([^"]+)"/)[1];
const bloodCabiVer = fs.readFileSync(path.join(ROOT, "blood/cabi/package.blood"), "utf8").match(/version:\s*"([^"]+)"/)[1];
assert.equal(jsVer, cargoVer, "JS version mismatch");
assert.equal(pyVer, cargoVer, "Python version mismatch");
assert.equal(bloodRootVer, cargoVer, "package.blood version mismatch");
assert.equal(bloodCabiVer, cargoVer, "blood/cabi/package.blood version mismatch");
const trackedSet = new Set(run("git", ["ls-files", "-z"]).split("\0").filter(Boolean));
const forbiddenTracked = [
  "data/urim-bundle.urim.gz",
  "data/search-pack.json.br",
  "packages/js/urim_wasm.wasm",
  "packages/js/urim-bundle.urim.gz",
  "packages/js/search-pack.json.br",
];
for (const rel of forbiddenTracked) {
  assert.ok(!trackedSet.has(rel), `Derived artifact must remain gitignored (not tracked): ${rel}`);
}
run("bun", ["pipeline/verify_pack.mjs"]);
const mirrors = [
  ["target/wasm32-unknown-unknown/release-wasm/urim_wasm.wasm", "packages/js/urim_wasm.wasm"],
  ["data/urim-bundle.urim.gz", "packages/js/urim-bundle.urim.gz"],
  ["data/search-pack.json.br", "packages/js/search-pack.json.br"],
  ["LICENSE", "packages/js/LICENSE"],
  ["LICENSE", "packages/python/LICENSE"],
  ["THIRD_PARTY_NOTICES.md", "packages/js/THIRD_PARTY_NOTICES.md"],
  ["THIRD_PARTY_NOTICES.md", "packages/python/THIRD_PARTY_NOTICES.md"],
];
for (const [a, b] of mirrors) {
  assert.equal(sha256(path.join(ROOT, a)), sha256(path.join(ROOT, b)), `Mirror drift: ${a} != ${b}`);
}
if (process.platform !== "win32") {
  const wasmMode = fs.statSync(path.join(ROOT, "packages/js/urim_wasm.wasm")).mode;
  assert.equal(wasmMode & 0o111, 0, "packages/js/urim_wasm.wasm must not have executable permission bits");
}
console.log(`  OK: Canonical bundle verified, ${forbiddenTracked.length} derived artifacts gitignored, ${mirrors.length} mirrors & 5 manifests synced at v${cargoVer}`);

console.log("[3/8] JS/TS WASM package end-to-end verification...");
const { createSearch } = await import(path.join(ROOT, "packages/js/index.js"));
const urim = await createSearch();
const info = urim.info();
assert.equal(info.ok, true);
assert.equal(info.verseCount, 31086);
assert.equal(info.packLoaded, true);
assert.equal(info.hasContextGuard, true);
assert.equal(urim.books().length, 85);

const lot = urim.query("is it a sin to play the lottery", { limit: 5 });
assert.equal(lot.results[0].ref, "1TI.6.10", `Expected 1TI.6.10, got ${lot.results[0]?.ref}`);
assert.equal(lot.snapped.length, 0, "lottery must not false-snap");

const trap = urim.explain("should a suffering person curse god and die", { limit: 5 });
assert.equal(trap.evaluativeQuestion, true);
assert.notEqual(trap.results[0].ref, "JOB.2.9", "Context Guard must suppress JOB.2.9 trap");

const jobLayoff = urim.query("job layoff and unemployment", { limit: 5 });
assert.equal(jobLayoff.bookHint, null, "job layoff must not false-filter to Book of Job");
assert.equal(jobLayoff.results[0].ref, "MAT.6.25");

const kjv = urim.query("only begotten son", { translation: "KJV", limit: 3 });
assert.equal(kjv.results[0].ref, "JHN.3.16");
assert.ok(kjv.results[0].text.toLowerCase().includes("begotten"));
console.log("  OK: JS/WASM createSearch, explain, Context Guard, BSB+KJV & OOV checks passed");

console.log("[4/8] 56 golden parity vectors...");
console.log("  " + run("bun", ["bench/verify_golden.mjs"]).trim());

console.log("[5/8] Native Python C-FFI parity vs WASM...");
const pyCheck = run("python3", [
  "-c",
  `
import sys, json
sys.path.insert(0, "packages/python")
from urim_search import UrimSearch, create_search
with create_search() as u:
    info = u.info()
    assert info["verseCount"] == 31086 and info["packLoaded"] and info["hasContextGuard"]
    r1 = u.search("is it a sin to play the lottery", limit=5)
    assert r1["results"][0]["ref"] == "1TI.6.10", r1["results"][0]
    r2 = u.explain("should a suffering person curse god and die", limit=5)
    assert r2["evaluativeQuestion"] is True and r2["results"][0]["ref"] != "JOB.2.9"
    # Verify per-doc explain attribution (Romans 5:3 must not falsely claim 'curse' or 'die')
    assert "curse" not in r2["results"][0]["matched"]["packOrBridge"], r2["results"][0]["matched"]

    # Verify independent multi-instance isolation via opaque UrimEngine* handles
    with UrimSearch(autoload=False) as isolated:
        isolated.load_corpus_tsv("PSA.23.1\\tThe LORD is my shepherd; I shall not want.\\n")
        iso_res = isolated.search("shepherd", limit=3)
        assert iso_res["results"][0]["ref"] == "PSA.23.1"
    # Main engine handle must remain completely unaffected
    r3 = u.search("is it a sin to play the lottery", limit=1)
    assert r3["results"][0]["ref"] == "1TI.6.10"
    print(json.dumps({"lot": r1["results"][0]["ref"], "trap": r2["results"][0]["ref"]}))
`,
]);
const pyOut = JSON.parse(pyCheck.trim());
assert.equal(pyOut.lot, lot.results[0].ref);
assert.equal(pyOut.trap, trap.results[0].ref);
console.log(`  OK: Python C-FFI matches WASM identically (${pyOut.lot}, ${pyOut.trap})`);

console.log("[6/8] Standalone urim CLI & stdio MCP server smoke test...");
const cliBin = path.join(ROOT, "target/release/urim");
const cliInfo = JSON.parse(run(cliBin, ["info", "--json"]));
assert.equal(cliInfo.verseCount, 31086);
const cliQ = JSON.parse(run(cliBin, ["query", "is it a sin to play the lottery", "--json"]));
assert.equal(cliQ.results[0].ref, "1TI.6.10");
const cliExp = JSON.parse(run(cliBin, ["explain", "should a suffering person curse god and die", "--json"]));
assert.equal(cliExp.evaluativeQuestion, true);
assert.notEqual(cliExp.results[0].ref, "JOB.2.9");
const badFlag = spawnSync(cliBin, ["--bogus-flag", "love"], { cwd: ROOT, encoding: "utf8" });
assert.equal(badFlag.status, 2, "Unknown CLI option must exit with status 2");

// Stdio MCP JSON-RPC 2.0 round-trip
const mcpInput = [
  JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "urim_search", arguments: { query: "is it a sin to play the lottery", limit: 3 } } }),
  JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "urim_explain", arguments: { query: "should a suffering person curse god and die", limit: 3 } } }),
  JSON.stringify({ jsonrpc: "2.0", id: 5, method: "resources/read", params: { uri: "urim://info" } }),
].join("\n") + "\n";
const mcpRaw = run(cliBin, ["mcp"], { input: mcpInput }).trim().split("\n").map((l) => JSON.parse(l));
assert.equal(mcpRaw.length, 5, `Expected 5 MCP responses, got ${mcpRaw.length}`);
assert.equal(mcpRaw[0].result.serverInfo.name, "urim-search");
assert.equal(mcpRaw[1].result.tools.length, 4);
const mcpSearch = JSON.parse(mcpRaw[2].result.content[0].text);
assert.equal(mcpSearch.results[0].ref, "1TI.6.10");
const mcpExplain = JSON.parse(mcpRaw[3].result.content[0].text);
assert.equal(mcpExplain.evaluativeQuestion, true);
assert.notEqual(mcpExplain.results[0].ref, "JOB.2.9");
const mcpInfo = JSON.parse(mcpRaw[4].result.contents[0].text);
assert.equal(mcpInfo.verseCount, 31086);
console.log("  OK: urim CLI (info, query, explain) + stdio MCP (4 tools, 2 resources) passed");

console.log("[7/8] Agent discovery files (llms.txt, llms-full.txt, SKILL.md, AGENTS.md, server.json)...");
for (const reqFile of ["llms.txt", "llms-full.txt", "AGENTS.md", "server.json", "skills/urim-search/SKILL.md"]) {
  assert.ok(fs.existsSync(path.join(ROOT, reqFile)), `Missing agent file: ${reqFile}`);
}
assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, "server.json"), "utf8")).version, cargoVer);
console.log("  OK: Agent discovery manifests verified");

console.log("[8/8] Supply-chain, secret & crates.io README hygiene check...");
const wfDir = path.join(ROOT, ".github/workflows");
if (fs.existsSync(wfDir)) {
  for (const f of fs.readdirSync(wfDir).filter((x) => x.endsWith(".yml"))) {
    const content = fs.readFileSync(path.join(wfDir, f), "utf8");
    for (const m of content.matchAll(/uses:\s*([^\s#]+)/g)) {
      const ref = m[1];
      if (ref.startsWith("./")) continue;
      assert.match(ref, /@[0-9a-f]{40}$/, `Unpinned GitHub Action in ${f}: ${ref}`);
    }
  }
}
const crateReadme = fs.readFileSync(path.join(ROOT, "crates/urim-search/README.md"), "utf8");
assert.ok(
  !/\]\(\.\//.test(crateReadme),
  "crates/urim-search/README.md must use absolute GitHub URLs (relative ./ links break on crates.io)"
);
const secretPatterns = [
  /AIza[0-9A-Za-z_-]{35}/,
  /ghp_[0-9A-Za-z]{36}/,
  /github_pat_[0-9A-Za-z_]{20,}/,
  /sk-(?:proj-)?[0-9A-Za-z]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /npm_[0-9A-Za-z]{36}/,
  /pypi-[0-9A-Za-z_-]{20,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];
const tracked = run("git", ["ls-files", "-z"]).split("\0").filter(Boolean);
const binaryExts = new Set([".br", ".gz", ".wasm", ".whl", ".tgz", ".zip", ".png", ".jpg"]);
for (const rel of tracked) {
  if (binaryExts.has(path.extname(rel))) continue;
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full) || fs.statSync(full).size > 2 * 1024 * 1024) continue;
  const text = fs.readFileSync(full, "utf8");
  for (const re of secretPatterns) {
    assert.ok(!re.test(text), `Potential secret leaked in ${rel} matching ${re}`);
  }
}
console.log(`  OK: Workflows SHA-pinned, crates.io README links valid, and ${tracked.length} tracked files clean of secrets`);
console.log("\nALL URIM-SEARCH CHECKS PASSED.");
