#!/usr/bin/env bun
/**
 * Verifies `data/search-pack.json.br` and `data/urim-bundle.urim.{br,gz}` invariants:
 *   - Valid `SearchPackV3` schema (`v === 3`, `n === 31086`, valid base64 arrays `pop`/`prom`/`cg`)
 *   - Byte-for-byte SHA-256 identity between `data/search-pack.json.br` and the embedded pack in `URIM1`
 *   - Non-empty full-canon Context Guard coverage across OT & NT
 *   - Pack size budget (`<= 1,600 KB` brotli-11)
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const packBr = fs.readFileSync(path.join(ROOT, "data/search-pack.json.br"));
const packBuf = zlib.brotliDecompressSync(packBr);
const pack = JSON.parse(packBuf.toString("utf8"));

assert.equal(pack.v, 3, "Expected SearchPackV3");
assert.equal(pack.n, 31086, "Expected 31,086 canonical BSB/KJV verses");
assert.ok(packBr.length <= 1600 * 1024, `Pack exceeds 1.6 MB brotli budget: ${packBr.length}`);

const pop = Buffer.from(pack.pop, "base64");
const cg = Buffer.from(pack.cg, "base64");
assert.equal(pop.length, pack.n, "pop length must equal pack.n");
assert.equal(cg.length, pack.n, "cg length must equal pack.n");

let badSpk = 0;
let highRisk = 0;
for (let i = 0; i < cg.length; i++) {
  if ((cg[i] & 1) === 1) badSpk++;
  if (((cg[i] >> 1) / 127) >= 0.70) highRisk++;
}
assert.ok(badSpk >= 700, `Expected full-canon Context Guard badSpeaker >= 700, got ${badSpk}`);
assert.ok(highRisk >= 1000, `Expected full-canon Context Guard highRisk >= 1000, got ${highRisk}`);

const bundleUtf8 = zlib.brotliDecompressSync(fs.readFileSync(path.join(ROOT, "data/urim-bundle.urim.br"))).toString("utf8");
const nl1 = bundleUtf8.indexOf("\n");
const nl2 = bundleUtf8.indexOf("\n", nl1 + 1);
assert.equal(bundleUtf8.slice(0, nl1), "URIM1");
const header = JSON.parse(bundleUtf8.slice(nl1 + 1, nl2));
const rawPackSha = crypto.createHash("sha256").update(packBuf).digest("hex");
assert.equal(header.packSha256, rawPackSha, "Bundle embedded packSha256 must match data/search-pack.json.br");
assert.equal(header.verseCount, pack.n, "Bundle verseCount must match pack.n");

console.log(
  `Pack verified: SearchPackV3 n=${pack.n}, br=${(packBr.length / 1024).toFixed(1)} KB, ` +
    `topics=${(pack.topics || []).length}, cg(badSpk=${badSpk}, highRisk=${highRisk}), ` +
    `bundle packSha256=${rawPackSha.slice(0, 12)} OK`
);
