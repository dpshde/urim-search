#!/usr/bin/env bun
/**
 * Builds self-contained pre-aligned `UrimBundleV1` artifacts (`data/urim-bundle.urim.br`
 * and `data/urim-bundle.urim.gz`) plus `data/checksums.sha256` from:
 *   1. Canonical verbatim BSB (CC0) + KJV (PD) corpus (`REF\tBSB\tKJV`)
 *   2. Canonical `SearchPackV3` (`data/search-pack.json.br` or `--pack <path>`)
 *
 * Guarantees exact 1:1 verse-count & reference alignment (`verseCount === pack.n`)
 * so downstream consumers never hit silent index-shift bugs.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(ROOT, "data");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function argVal(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

const packInputPath = argVal("--pack", path.join(DATA_DIR, "search-pack.json.br"));
const corpusInputPath = argVal("--corpus", null);
const version = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/js/package.json"), "utf8")).version;

if (!fs.existsSync(packInputPath)) {
  console.error(`Missing search pack input: ${packInputPath}`);
  process.exit(1);
}

const packBytesRaw = fs.readFileSync(packInputPath);
const packUtf8 = packInputPath.endsWith(".br")
  ? zlib.brotliDecompressSync(packBytesRaw).toString("utf8")
  : packInputPath.endsWith(".gz")
    ? zlib.gunzipSync(packBytesRaw).toString("utf8")
    : packBytesRaw.toString("utf8");

const packObj = JSON.parse(packUtf8);
if (packObj.v !== 3 || !Number.isInteger(packObj.n) || packObj.n < 1) {
  throw new Error(`Invalid SearchPackV3: v=${packObj.v}, n=${packObj.n}`);
}

let tsvLines = [];
if (corpusInputPath && fs.existsSync(corpusInputPath)) {
  const raw = fs.readFileSync(corpusInputPath, "utf8");
  if (corpusInputPath.endsWith(".json")) {
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : parsed.verses;
    const clean = (s) => String(s ?? "").replace(/[\t\r\n]+/g, " ");
    for (const r of rows) {
      if (Array.isArray(r)) {
        tsvLines.push(`${clean(r[0])}\t${clean(r[1])}\t${clean(r[2])}`);
      } else if (r && r.ref) {
        tsvLines.push(`${clean(r.ref)}\t${clean(r.bsb ?? r.text ?? "")}\t${clean(r.kjv ?? "")}`);
      }
    }
  } else {
    tsvLines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  }
} else {
  throw new Error("Pass --corpus <path-to-corpus.json-or-tsv> to build a fresh UrimBundleV1.");
}

if (tsvLines.length !== packObj.n) {
  throw new Error(
    `Alignment mismatch: corpus has ${tsvLines.length} verses but SearchPackV3 expects n=${packObj.n}`
  );
}

const corpusTsv = tsvLines.join("\n");
const packCanonical = packUtf8.trim();
const corpusBuf = Buffer.from(corpusTsv, "utf8");
const packBuf = Buffer.from(packCanonical, "utf8");
const packHash = sha256(packBuf);

const headerObj = {
  format: "urim-bundle-v1",
  version,
  packVersion: packObj.v,
  verseCount: tsvLines.length,
  translations: ["BSB", "KJV"],
  corpusBytes: corpusBuf.length,
  packBytes: packBuf.length,
  packSha256: packHash,
};

const bundleBuf = Buffer.concat([
  Buffer.from("URIM1\n", "utf8"),
  Buffer.from(JSON.stringify(headerObj) + "\n", "utf8"),
  corpusBuf,
  Buffer.from("\n", "utf8"),
  packBuf,
]);

fs.mkdirSync(DATA_DIR, { recursive: true });

const packBr = zlib.brotliCompressSync(packBuf, {
  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
});
const bundleBr = zlib.brotliCompressSync(bundleBuf, {
  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
});
const bundleGz = zlib.gzipSync(bundleBuf, { level: 9 });

fs.writeFileSync(path.join(DATA_DIR, "search-pack.json.br"), packBr);
fs.writeFileSync(path.join(DATA_DIR, "urim-bundle.urim.br"), bundleBr);
fs.writeFileSync(path.join(DATA_DIR, "urim-bundle.urim.gz"), bundleGz);

const checksums = [
  `${sha256(packBr)}  search-pack.json.br`,
  `${sha256(bundleBr)}  urim-bundle.urim.br`,
  `${sha256(bundleGz)}  urim-bundle.urim.gz`,
  `# raw search-pack.json sha256: ${packHash} (${packBuf.length} bytes)`,
  `# raw urim-bundle.urim sha256: ${sha256(bundleBuf)} (${bundleBuf.length} bytes, ${tsvLines.length} verses)`,
].join("\n") + "\n";
fs.writeFileSync(path.join(DATA_DIR, "checksums.sha256"), checksums, "utf8");

console.log(`Built UrimBundleV1 v${version} (${tsvLines.length} verses, pack.v=${packObj.v}):`);
console.log(`  data/search-pack.json.br : ${(packBr.length / 1024).toFixed(1)} KB (raw ${(packBuf.length / 1024).toFixed(1)} KB, sha256=${packHash.slice(0, 12)})`);
console.log(`  data/urim-bundle.urim.br : ${(bundleBr.length / 1024).toFixed(1)} KB (raw ${(bundleBuf.length / 1024).toFixed(1)} KB)`);
console.log(`  data/urim-bundle.urim.gz : ${(bundleGz.length / 1024).toFixed(1)} KB`);
