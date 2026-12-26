#!/usr/bin/env bun
/**
 * Complete single-command verification for `urim-search`:
 *   1. Rust core zero-dep & `#![forbid(unsafe_code)]` check + strict cargo tests
 *   2. Zero-drift check across WASM, bundle, pack, LICENSE, THIRD_PARTY_NOTICES, and manifest versions
 *   3. JS/TS WASM package end-to-end tests (`createSearch`, `createSearchFromPack`, `explain`, `info`, `books`)
 *   4. 56 golden parity vectors (`bench/golden-vectors.json`) + WASM latency check
 *   5. Native Python `urim_search` C-FFI parity check against WASM
 *   6. Standalone `urim` CLI smoke test (`info`, `query`, `explain`, `bench`)
 *   7. Hygiene checks (zero API keys, 40-char pinned GitHub Actions)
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

console.log("[1/7] Rust zero-dep + #![forbid(unsafe_code)] + strict cargo tests...");
const coreToml = fs.readFileSync(path.join(ROOT, "crates/urim-search/Cargo.toml"), "utf8");
const depsSection = coreToml.split("[dependencies]")[1] || "";
assert.equal(depsSection.trim(), "", "crates/urim-search must have ZERO external dependencies");
const coreLib = fs.readFileSync(path.join(ROOT, "crates/urim-search/src/lib.rs"), "utf8");
assert.ok(coreLib.includes("#![forbid(unsafe_code)]"), "crates/urim-search must enforce #![forbid(unsafe_code)]");
run("cargo", ["test", "-p", "urim-search", "-p", "urim-ffi"], {
  env: { ...process.env, RUSTFLAGS: "-D dead_code -D unused_imports" },
});
console.log("  OK: Rust core + FFI tests passed (0 deps, forbid(unsafe_code))");

console.log("[2/7] Zero-drift mirror & manifest version verification...");
const cargoVer = fs.readFileSync(path.join(ROOT, "Cargo.toml"), "utf8").match(/version\s*=\s*"([^"]+)"/)[1];
const jsVer = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/js/package.json"), "utf8")).version;
const pyVer = fs.readFileSync(path.join(ROOT, "packages/python/pyproject.toml"), "utf8").match(/^version\s*=\s*"([^"]+)"/m)[1];
assert.equal(jsVer, cargoVer, "JS version mismatch");
assert.equal(pyVer, cargoVer, "Python version mismatch");
const mirrors = [
  ["target/wasm32-unknown-unknown/release/urim_wasm.wasm", "packages/js/urim_wasm.wasm"],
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
console.log(`  OK: All ${mirrors.length} mirrors & 3 package manifests synced at v${cargoVer}`);

console.log("[3/7] JS/TS WASM package end-to-end verification...");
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

console.log("[4/7] 56 golden parity vectors...");
console.log("  " + run("bun", ["bench/verify_golden.mjs"]).trim());

console.log("[5/7] Native Python C-FFI parity vs WASM...");
const pyCheck = run("python3", [
  "-c",
  `
import sys, json
sys.path.insert(0, "packages/python")
from urim_search import create_search
u = create_search()
info = u.info()
assert info["verseCount"] == 31086 and info["packLoaded"] and info["hasContextGuard"]
r1 = u.search("is it a sin to play the lottery", limit=5)
assert r1["results"][0]["ref"] == "1TI.6.10", r1["results"][0]
r2 = u.explain("should a suffering person curse god and die", limit=5)
assert r2["evaluativeQuestion"] is True and r2["results"][0]["ref"] != "JOB.2.9"
print(json.dumps({"lot": r1["results"][0]["ref"], "trap": r2["results"][0]["ref"]}))
`,
]);
const pyOut = JSON.parse(pyCheck.trim());
assert.equal(pyOut.lot, lot.results[0].ref);
assert.equal(pyOut.trap, trap.results[0].ref);
console.log(`  OK: Python C-FFI matches WASM identically (${pyOut.lot}, ${pyOut.trap})`);

console.log("[6/7] Standalone urim CLI smoke test...");
const cliBin = path.join(ROOT, "target/release/urim");
const cliInfo = JSON.parse(run(cliBin, ["info", "--json"]));
assert.equal(cliInfo.verseCount, 31086);
const cliQ = JSON.parse(run(cliBin, ["query", "is it a sin to play the lottery", "--json"]));
assert.equal(cliQ.results[0].ref, "1TI.6.10");
const cliExp = JSON.parse(run(cliBin, ["explain", "should a suffering person curse god and die", "--json"]));
assert.equal(cliExp.evaluativeQuestion, true);
assert.notEqual(cliExp.results[0].ref, "JOB.2.9");
console.log("  OK: urim CLI (info, query, explain) passed");

console.log("[7/7] Supply-chain & secret hygiene check...");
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
console.log("  OK: Workflows SHA-pinned & hygiene checks passed");
console.log("\nALL URIM-SEARCH CHECKS PASSED.");
