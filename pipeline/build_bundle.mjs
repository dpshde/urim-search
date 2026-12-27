#!/usr/bin/env bun
/**
 * Canonical `UrimBundleV1` tool for `urim-search`:
 *
 *   1. Derive gitignored distribution encodings from the single committed canonical
 *      `data/urim-bundle.urim.br` (incremental; skips work when already up-to-date):
 *        bun pipeline/build_bundle.mjs --derive [--force]
 *
 *   2. Unpack canonical `data/urim-bundle.urim.br` to raw human-inspectable UTF-8
 *      (`corpus.tsv`, line-per-entry `search-pack.json`, `bundle-header.json`) inside
 *      gitignored `pipeline/work/`:
 *        bun pipeline/build_bundle.mjs --unpack [--out-dir pipeline/work]
 *
 *   3. Build / rebuild a pre-aligned `UrimBundleV1` (`urim-bundle.urim.br` + derived
 *      `urim-bundle.urim.gz` & `search-pack.json.br` + `checksums.sha256`).
 *      When `--corpus` or `--pack` is omitted, extracts the missing half losslessly
 *      from the existing canonical `data/urim-bundle.urim.br`:
 *        bun pipeline/build_bundle.mjs [--corpus <tsv|json>] [--pack <json|br|gz>] [--out-dir <dir>]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_DATA_DIR = path.join(ROOT, "data");
const DEFAULT_BUNDLE_BR = path.join(DEFAULT_DATA_DIR, "urim-bundle.urim.br");
const DEFAULT_WORK_DIR = path.join(ROOT, "pipeline/work");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function argVal(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function readRawBytes(filePath) {
  const raw = fs.readFileSync(filePath);
  if (filePath.endsWith(".br")) return zlib.brotliDecompressSync(raw);
  if (filePath.endsWith(".gz")) return zlib.gunzipSync(raw);
  return raw;
}

function parseUrimBundle(bundleBuf) {
  const nl1 = bundleBuf.indexOf(0x0a);
  if (nl1 < 0 || bundleBuf.subarray(0, nl1).toString("utf8").trim() !== "URIM1") {
    throw new Error("Invalid URIM1 bundle: missing URIM1 magic header");
  }
  const nl2 = bundleBuf.indexOf(0x0a, nl1 + 1);
  if (nl2 < 0) throw new Error("Invalid URIM1 bundle: missing JSON header line");
  const header = JSON.parse(bundleBuf.subarray(nl1 + 1, nl2).toString("utf8"));
  if (header.format !== "urim-bundle-v1") {
    throw new Error(`Unsupported URIM bundle format: ${header.format}`);
  }
  const bodyStart = nl2 + 1;
  const corpusEnd = bodyStart + header.corpusBytes;
  const corpusBuf = bundleBuf.subarray(bodyStart, corpusEnd);
  const packStart = corpusEnd + 1; // skip \n separator
  const packBuf = bundleBuf.subarray(packStart, packStart + header.packBytes);
  const actualPackSha = sha256(packBuf);
  if (header.packSha256 && actualPackSha !== header.packSha256) {
    throw new Error(`Bundle packSha256 mismatch: header=${header.packSha256}, actual=${actualPackSha}`);
  }
  return { header, corpusBuf, packBuf, packSha256: actualPackSha };
}

/**
 * Formats SearchPackV3 as readable, diff-friendly JSON (one array entry per line)
 * without blowing up file size by putting every integer posting on its own line.
 */
function formatReadablePackJson(packObj) {
  const keys = Object.keys(packObj);
  const parts = ["{"];
  for (let ki = 0; ki < keys.length; ki++) {
    const k = keys[ki];
    const v = packObj[k];
    const comma = ki + 1 < keys.length ? "," : "";
    if (Array.isArray(v) && v.length > 0 && Array.isArray(v[0])) {
      parts.push(`  ${JSON.stringify(k)}: [`);
      for (let i = 0; i < v.length; i++) {
        const rowComma = i + 1 < v.length ? "," : "";
        parts.push(`    ${JSON.stringify(v[i])}${rowComma}`);
      }
      parts.push(`  ]${comma}`);
    } else {
      parts.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)}${comma}`);
    }
  }
  parts.push("}\n");
  return parts.join("\n");
}

function runDerive() {
  const bundlePath = path.resolve(ROOT, argVal("--bundle", DEFAULT_BUNDLE_BR));
  const outDir = path.resolve(ROOT, argVal("--out-dir", path.dirname(bundlePath)));
  const force = hasFlag("--force");

  if (!fs.existsSync(bundlePath)) {
    throw new Error(`Missing canonical bundle: ${bundlePath}`);
  }

  const rawBundle = readRawBytes(bundlePath);
  const { header, packBuf, packSha256 } = parseUrimBundle(rawBundle);
  const rawBundleSha = sha256(rawBundle);

  fs.mkdirSync(outDir, { recursive: true });
  const gzPath = path.join(outDir, "urim-bundle.urim.gz");
  const packBrPath = path.join(outDir, "search-pack.json.br");

  let gzStatus = "up-to-date";
  let needGz = force || !fs.existsSync(gzPath);
  if (!needGz) {
    try {
      const existingRaw = zlib.gunzipSync(fs.readFileSync(gzPath));
      if (sha256(existingRaw) !== rawBundleSha) needGz = true;
    } catch {
      needGz = true;
    }
  }
  if (needGz) {
    const gzBuf = zlib.gzipSync(rawBundle, { level: 9 });
    fs.writeFileSync(gzPath, gzBuf);
    gzStatus = "derived";
  }

  let packStatus = "up-to-date";
  let needPack = force || !fs.existsSync(packBrPath);
  if (!needPack) {
    try {
      const existingPackRaw = zlib.brotliDecompressSync(fs.readFileSync(packBrPath));
      if (sha256(existingPackRaw) !== packSha256) needPack = true;
    } catch {
      needPack = true;
    }
  }
  if (needPack) {
    const packBrBuf = zlib.brotliCompressSync(packBuf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
    });
    fs.writeFileSync(packBrPath, packBrBuf);
    packStatus = "derived";
  }

  const gzSize = fs.statSync(gzPath).size;
  const packBrSize = fs.statSync(packBrPath).size;
  console.log(
    `Derived from ${path.relative(ROOT, bundlePath)} (${header.verseCount} verses, packSha256=${packSha256.slice(0, 12)}):`
  );
  console.log(`  ${path.relative(ROOT, gzPath)} : ${(gzSize / 1024).toFixed(1)} KB (${gzStatus})`);
  console.log(`  ${path.relative(ROOT, packBrPath)} : ${(packBrSize / 1024).toFixed(1)} KB (${packStatus})`);
}

function runUnpack() {
  const bundlePath = path.resolve(ROOT, argVal("--bundle", DEFAULT_BUNDLE_BR));
  const outDir = path.resolve(ROOT, argVal("--out-dir", DEFAULT_WORK_DIR));
  const rawPack = hasFlag("--raw-pack");

  if (!fs.existsSync(bundlePath)) {
    throw new Error(`Missing canonical bundle: ${bundlePath}`);
  }

  const rawBundle = readRawBytes(bundlePath);
  const { header, corpusBuf, packBuf, packSha256 } = parseUrimBundle(rawBundle);
  const packObj = JSON.parse(packBuf.toString("utf8"));

  fs.mkdirSync(outDir, { recursive: true });
  const headerOut = path.join(outDir, "bundle-header.json");
  const corpusOut = path.join(outDir, "corpus.tsv");
  const packOut = path.join(outDir, "search-pack.json");

  fs.writeFileSync(headerOut, JSON.stringify(header, null, 2) + "\n", "utf8");
  fs.writeFileSync(corpusOut, corpusBuf);
  if (rawPack) {
    fs.writeFileSync(packOut, packBuf);
  } else {
    fs.writeFileSync(packOut, formatReadablePackJson(packObj), "utf8");
  }

  console.log(`Unpacked ${path.relative(ROOT, bundlePath)} -> ${path.relative(ROOT, outDir)}/:`);
  console.log(`  bundle-header.json : ${header.verseCount} verses, pack.v=${header.packVersion}, packSha256=${packSha256.slice(0, 12)}`);
  console.log(`  corpus.tsv         : ${(corpusBuf.length / 1024).toFixed(1)} KB (plain UTF-8 REF\\tBSB\\tKJV)`);
  console.log(
    `  search-pack.json   : ${(fs.statSync(packOut).size / 1024).toFixed(1)} KB (${rawPack ? "canonical minified" : "line-per-entry readable"} UTF-8)`
  );
}

function runBuild() {
  const baseBundlePath = path.resolve(ROOT, argVal("--bundle", DEFAULT_BUNDLE_BR));
  const packInputArg = argVal("--pack", null);
  const corpusInputArg = argVal("--corpus", null);
  const outDir = path.resolve(ROOT, argVal("--out-dir", DEFAULT_DATA_DIR));
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/js/package.json"), "utf8")).version;

  let baseParsed = null;
  const loadBase = () => {
    if (!baseParsed) {
      if (!fs.existsSync(baseBundlePath)) {
        throw new Error(`Missing canonical base bundle: ${baseBundlePath}`);
      }
      baseParsed = parseUrimBundle(readRawBytes(baseBundlePath));
    }
    return baseParsed;
  };

  // 1. Resolve SearchPackV3 input (explicit --pack, else embedded pack from canonical bundle)
  let packUtf8;
  if (packInputArg) {
    const resolvedPack = path.resolve(ROOT, packInputArg);
    if (!fs.existsSync(resolvedPack)) {
      throw new Error(`Missing search pack input: ${resolvedPack}`);
    }
    packUtf8 = readRawBytes(resolvedPack).toString("utf8");
  } else {
    packUtf8 = loadBase().packBuf.toString("utf8");
  }

  const packObj = JSON.parse(packUtf8);
  if (packObj.v !== 3 || !Number.isInteger(packObj.n) || packObj.n < 1) {
    throw new Error(`Invalid SearchPackV3: v=${packObj.v}, n=${packObj.n}`);
  }
  // Canonical minified serialization (preserves exact bytes if already minified)
  const packCanonical = packInputArg ? JSON.stringify(packObj) : packUtf8.trim();

  // 2. Resolve corpus TSV input (explicit --corpus, else verbatim TSV from canonical bundle)
  let tsvLines = [];
  if (corpusInputArg) {
    const resolvedCorpus = path.resolve(ROOT, corpusInputArg);
    if (!fs.existsSync(resolvedCorpus)) {
      throw new Error(`Missing corpus input: ${resolvedCorpus}`);
    }
    const raw = fs.readFileSync(resolvedCorpus, "utf8");
    if (resolvedCorpus.endsWith(".json")) {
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
    tsvLines = loadBase()
      .corpusBuf.toString("utf8")
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
  }

  if (tsvLines.length !== packObj.n) {
    throw new Error(
      `Alignment mismatch: corpus has ${tsvLines.length} verses but SearchPackV3 expects n=${packObj.n}`
    );
  }

  const corpusTsv = tsvLines.join("\n");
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

  fs.mkdirSync(outDir, { recursive: true });

  const packBr = zlib.brotliCompressSync(packBuf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  });
  const bundleBr = zlib.brotliCompressSync(bundleBuf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  });
  const bundleGz = zlib.gzipSync(bundleBuf, { level: 9 });

  fs.writeFileSync(path.join(outDir, "urim-bundle.urim.br"), bundleBr);
  fs.writeFileSync(path.join(outDir, "urim-bundle.urim.gz"), bundleGz);
  fs.writeFileSync(path.join(outDir, "search-pack.json.br"), packBr);

  // Canonical checksums.sha256 tracks the sole committed file (`urim-bundle.urim.br`)
  // plus deterministic brotli-11 and raw UTF-8 digests (gzip-9 bytes vary slightly by zlib/OS).
  const checksums = [
    `${sha256(bundleBr)}  urim-bundle.urim.br`,
    `# derived search-pack.json.br (brotli-11) sha256: ${sha256(packBr)} (${packBr.length} bytes)`,
    `# raw search-pack.json sha256: ${packHash} (${packBuf.length} bytes)`,
    `# raw urim-bundle.urim sha256: ${sha256(bundleBuf)} (${bundleBuf.length} bytes, ${tsvLines.length} verses)`,
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(outDir, "checksums.sha256"), checksums, "utf8");

  const relOut = path.relative(ROOT, outDir) || ".";
  console.log(`Built UrimBundleV1 v${version} (${tsvLines.length} verses, pack.v=${packObj.v}) -> ${relOut}/:`);
  console.log(`  urim-bundle.urim.br : ${(bundleBr.length / 1024).toFixed(1)} KB (canonical; raw ${(bundleBuf.length / 1024).toFixed(1)} KB)`);
  console.log(`  urim-bundle.urim.gz : ${(bundleGz.length / 1024).toFixed(1)} KB (derived)`);
  console.log(`  search-pack.json.br : ${(packBr.length / 1024).toFixed(1)} KB (derived; raw ${(packBuf.length / 1024).toFixed(1)} KB, sha256=${packHash.slice(0, 12)})`);
}

if (hasFlag("--derive")) {
  runDerive();
} else if (hasFlag("--unpack")) {
  runUnpack();
} else {
  runBuild();
}
