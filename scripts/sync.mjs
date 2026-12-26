#!/usr/bin/env bun
/**
 * Single zero-drift sync script for `urim-search`:
 *   1. Builds release `urim-wasm`, `urim-ffi`, and `urim-cli`.
 *   2. Copies `urim_wasm.wasm`, `urim-bundle.urim.gz`, `search-pack.json.br`,
 *      `LICENSE`, and `THIRD_PARTY_NOTICES.md` into `packages/js` and `packages/python`.
 *   3. Verifies lockstep version alignment across Cargo.toml, packages/js/package.json,
 *      and packages/python/pyproject.toml.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function sha256File(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function copyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

const cargoToml = fs.readFileSync(path.join(ROOT, "Cargo.toml"), "utf8");
const verMatch = cargoToml.match(/\[workspace\.package\][\s\S]*?version\s*=\s*"([^"]+)"/);
if (!verMatch) throw new Error("Could not parse workspace version from Cargo.toml");
const version = verMatch[1];

// 1. Build native + WASM artifacts
run("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown", "-p", "urim-wasm"]);
run("cargo", ["build", "--release", "-p", "urim-ffi", "-p", "urim-cli"]);

// 2. Sync mirrors into packages/js and packages/python
const wasmSrc = path.join(ROOT, "target/wasm32-unknown-unknown/release/urim_wasm.wasm");
const bundleGz = path.join(ROOT, "data/urim-bundle.urim.gz");
const packBr = path.join(ROOT, "data/search-pack.json.br");

copyFile(wasmSrc, path.join(ROOT, "packages/js/urim_wasm.wasm"));
copyFile(bundleGz, path.join(ROOT, "packages/js/urim-bundle.urim.gz"));
copyFile(packBr, path.join(ROOT, "packages/js/search-pack.json.br"));
copyFile(path.join(ROOT, "LICENSE"), path.join(ROOT, "packages/js/LICENSE"));
copyFile(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), path.join(ROOT, "packages/js/THIRD_PARTY_NOTICES.md"));

copyFile(path.join(ROOT, "LICENSE"), path.join(ROOT, "packages/python/LICENSE"));
copyFile(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), path.join(ROOT, "packages/python/THIRD_PARTY_NOTICES.md"));

// 3. Assert lockstep version across all package manifests
const jsPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/js/package.json"), "utf8"));
const pyToml = fs.readFileSync(path.join(ROOT, "packages/python/pyproject.toml"), "utf8");
const pyVer = (pyToml.match(/^version\s*=\s*"([^"]+)"/m) || [])[1];
if (jsPkg.version !== version || pyVer !== version) {
  throw new Error(
    `Version drift: Cargo=${version}, packages/js=${jsPkg.version}, packages/python=${pyVer}`
  );
}

console.log(`Synced urim-search v${version}:`);
console.log(`  urim_wasm.wasm      : ${(fs.statSync(wasmSrc).size / 1024).toFixed(1)} KB (sha256=${sha256File(wasmSrc).slice(0, 12)})`);
console.log(`  urim-bundle.urim.gz : ${(fs.statSync(bundleGz).size / 1024).toFixed(1)} KB (sha256=${sha256File(bundleGz).slice(0, 12)})`);
console.log(`  search-pack.json.br : ${(fs.statSync(packBr).size / 1024).toFixed(1)} KB (sha256=${sha256File(packBr).slice(0, 12)})`);
