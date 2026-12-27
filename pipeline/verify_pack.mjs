#!/usr/bin/env bun
/**
 * Verifies the canonical committed `data/urim-bundle.urim.br` (plus derived
 * `data/search-pack.json.br` and `data/urim-bundle.urim.gz` when present):
 *   - Canonical SHA-256 identity against `data/checksums.sha256`
 *   - Valid `URIM1` framing & `SearchPackV3` schema (`v === 3`, `n === 31086`, `pop`/`cg`)
 *   - Non-empty full-canon Context Guard coverage across OT & NT
 *   - Byte-for-byte decompressed parity with derived `.urim.gz` and `search-pack.json.br`
 *   - Pack size budget (`<= 1,600 KB` brotli-11)
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const bundleBrPath = path.join(ROOT, "data/urim-bundle.urim.br");
const bundleGzPath = path.join(ROOT, "data/urim-bundle.urim.gz");
const packBrPath = path.join(ROOT, "data/search-pack.json.br");
const checksumsPath = path.join(ROOT, "data/checksums.sha256");

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

// 1. Canonical committed bundle integrity against data/checksums.sha256
const bundleBrBytes = fs.readFileSync(bundleBrPath);
const bundleBrSha = sha256(bundleBrBytes);
const rawBundleBuf = zlib.brotliDecompressSync(bundleBrBytes);
const rawBundleSha = sha256(rawBundleBuf);

const nl1 = rawBundleBuf.indexOf(0x0a);
const nl2 = rawBundleBuf.indexOf(0x0a, nl1 + 1);
assert.equal(rawBundleBuf.subarray(0, nl1).toString("utf8"), "URIM1");
const header = JSON.parse(rawBundleBuf.subarray(nl1 + 1, nl2).toString("utf8"));
assert.equal(header.format, "urim-bundle-v1", "Expected urim-bundle-v1 header");

const packStart = nl2 + 1 + header.corpusBytes + 1;
const embeddedPackBuf = rawBundleBuf.subarray(packStart, packStart + header.packBytes);
const rawPackSha = sha256(embeddedPackBuf);
assert.equal(header.packSha256, rawPackSha, "URIM1 header.packSha256 must match embedded pack bytes");

const checksumText = fs.readFileSync(checksumsPath, "utf8");
const canonicalLine = checksumText
  .split(/\r?\n/)
  .find((l) => /^\s*[0-9a-f]{64}\s+urim-bundle\.urim\.br$/.test(l));
assert.ok(canonicalLine, "data/checksums.sha256 must record urim-bundle.urim.br");
assert.equal(canonicalLine.trim().split(/\s+/)[0], bundleBrSha, "urim-bundle.urim.br SHA-256 drift");
assert.ok(checksumText.includes(rawPackSha), "data/checksums.sha256 must record raw search-pack.json SHA-256");
assert.ok(checksumText.includes(rawBundleSha), "data/checksums.sha256 must record raw urim-bundle.urim SHA-256");

// 2. Validate SearchPackV3 schema & Context Guard coverage
const pack = JSON.parse(embeddedPackBuf.toString("utf8"));
assert.equal(pack.v, 3, "Expected SearchPackV3");
assert.equal(pack.n, 31086, "Expected 31,086 canonical BSB/KJV verses");
assert.equal(header.verseCount, pack.n, "Bundle verseCount must match pack.n");

const pop = Buffer.from(pack.pop, "base64");
const cg = Buffer.from(pack.cg, "base64");
assert.equal(pop.length, pack.n, "pop length must equal pack.n");
assert.equal(cg.length, pack.n, "cg length must equal pack.n");

let badSpk = 0;
let highRisk = 0;
for (let i = 0; i < cg.length; i++) {
  if ((cg[i] & 1) === 1) badSpk++;
  if ((cg[i] >> 1) / 127 >= 0.7) highRisk++;
}
assert.ok(badSpk >= 700, `Expected full-canon Context Guard badSpeaker >= 700, got ${badSpk}`);
assert.ok(highRisk >= 1000, `Expected full-canon Context Guard highRisk >= 1000, got ${highRisk}`);

// 3. When derived gitignored artifacts exist, verify exact byte-for-byte payload parity
const derivedNotes = [];
if (fs.existsSync(packBrPath)) {
  const packBr = fs.readFileSync(packBrPath);
  assert.ok(packBr.length <= 1600 * 1024, `Pack exceeds 1.6 MB brotli budget: ${packBr.length}`);
  const derivedPackRaw = zlib.brotliDecompressSync(packBr);
  assert.equal(sha256(derivedPackRaw), rawPackSha, "Derived search-pack.json.br raw SHA-256 mismatch");
  derivedNotes.push(`pack.br=${(packBr.length / 1024).toFixed(1)} KB`);
}
if (fs.existsSync(bundleGzPath)) {
  const bundleGz = fs.readFileSync(bundleGzPath);
  const derivedBundleRaw = zlib.gunzipSync(bundleGz);
  assert.equal(sha256(derivedBundleRaw), rawBundleSha, "Derived urim-bundle.urim.gz raw SHA-256 mismatch");
  derivedNotes.push(`bundle.gz=${(bundleGz.length / 1024).toFixed(1)} KB`);
}

console.log(
  `Pack verified: SearchPackV3 n=${pack.n}, bundle.br=${(bundleBrBytes.length / 1024).toFixed(1)} KB` +
    (derivedNotes.length ? ` (${derivedNotes.join(", ")})` : " (derived artifacts not built yet)") +
    `, topics=${(pack.topics || []).length}, cg(badSpk=${badSpk}, highRisk=${highRisk}), packSha256=${rawPackSha.slice(0, 12)} OK`
);
