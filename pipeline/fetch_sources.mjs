#!/usr/bin/env bun
/**
 * Upstream open-source data provenance fetcher & normalizer for `urim-search`.
 *
 * Keeps raw third-party dumps OUT of git by downloading them into gitignored
 * `pipeline/cache/raw/` with SHA-256 provenance recorded in
 * `pipeline/cache/manifest.sha256.json`.
 *
 * Usage:
 *   bun pipeline/fetch_sources.mjs                 # Fetch missing open sources into pipeline/cache/raw/
 *   bun pipeline/fetch_sources.mjs --normalize     # Fetch (if missing) + parse into pipeline/cache/normalized/
 *   bun pipeline/fetch_sources.mjs --source bsb    # Fetch a single source by id
 *   bun pipeline/fetch_sources.mjs --verify        # Offline SHA-256 verification of cached raw files
 *   bun pipeline/fetch_sources.mjs --list          # Print source provenance table (offline)
 *   bun pipeline/fetch_sources.mjs --force         # Re-download even if cached
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const SOURCES_PATH = path.join(ROOT, "pipeline/sources.json");
const CACHE_DIR = path.join(ROOT, "pipeline/cache");
const RAW_DIR = path.join(CACHE_DIR, "raw");
const NORM_DIR = path.join(CACHE_DIR, "normalized");
const MANIFEST_PATH = path.join(CACHE_DIR, "manifest.sha256.json");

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

// Canonical 66-book lookup covering USFM-3, BSB full names, OSIS, and CCEL Nave's abbreviations.
const BOOK_ALIASES = new Map([
  ["genesis", "GEN"], ["gen", "GEN"], ["ge", "GEN"],
  ["exodus", "EXO"], ["exod", "EXO"], ["exo", "EXO"], ["ex", "EXO"],
  ["leviticus", "LEV"], ["lev", "LEV"], ["le", "LEV"],
  ["numbers", "NUM"], ["num", "NUM"], ["nu", "NUM"],
  ["deuteronomy", "DEU"], ["deut", "DEU"], ["deu", "DEU"], ["de", "DEU"], ["dt", "DEU"],
  ["joshua", "JOS"], ["josh", "JOS"], ["jos", "JOS"],
  ["judges", "JDG"], ["judg", "JDG"], ["jdg", "JDG"],
  ["ruth", "RUT"], ["rut", "RUT"], ["ru", "RUT"],
  ["1 samuel", "1SA"], ["1sam", "1SA"], ["1sa", "1SA"], ["1 sam", "1SA"],
  ["2 samuel", "2SA"], ["2sam", "2SA"], ["2sa", "2SA"], ["2 sam", "2SA"],
  ["1 kings", "1KI"], ["1kgs", "1KI"], ["1ki", "1KI"], ["1 kgs", "1KI"],
  ["2 kings", "2KI"], ["2kgs", "2KI"], ["2ki", "2KI"], ["2 kgs", "2KI"],
  ["1 chronicles", "1CH"], ["1chr", "1CH"], ["1ch", "1CH"], ["1 chr", "1CH"],
  ["2 chronicles", "2CH"], ["2chr", "2CH"], ["2ch", "2CH"], ["2 chr", "2CH"],
  ["ezra", "EZR"], ["ezr", "EZR"],
  ["nehemiah", "NEH"], ["neh", "NEH"], ["ne", "NEH"],
  ["esther", "EST"], ["esth", "EST"], ["est", "EST"], ["es", "EST"],
  ["job", "JOB"],
  ["psalms", "PSA"], ["psalm", "PSA"], ["psa", "PSA"], ["ps", "PSA"],
  ["proverbs", "PRO"], ["prov", "PRO"], ["pro", "PRO"], ["pr", "PRO"],
  ["ecclesiastes", "ECC"], ["eccl", "ECC"], ["ecc", "ECC"], ["ec", "ECC"],
  ["song of solomon", "SNG"], ["song of songs", "SNG"], ["song", "SNG"], ["sng", "SNG"], ["so", "SNG"],
  ["isaiah", "ISA"], ["isa", "ISA"], ["is", "ISA"],
  ["jeremiah", "JER"], ["jer", "JER"], ["je", "JER"],
  ["lamentations", "LAM"], ["lam", "LAM"], ["la", "LAM"],
  ["ezekiel", "EZK"], ["ezek", "EZK"], ["ezk", "EZK"], ["eze", "EZK"],
  ["daniel", "DAN"], ["dan", "DAN"], ["da", "DAN"],
  ["hosea", "HOS"], ["hos", "HOS"], ["ho", "HOS"],
  ["joel", "JOL"], ["jol", "JOL"], ["joe", "JOL"],
  ["amos", "AMO"], ["amo", "AMO"], ["am", "AMO"],
  ["obadiah", "OBA"], ["obad", "OBA"], ["oba", "OBA"], ["ob", "OBA"],
  ["jonah", "JON"], ["jon", "JON"],
  ["micah", "MIC"], ["mic", "MIC"],
  ["nahum", "NAM"], ["nah", "NAM"], ["nam", "NAM"], ["na", "NAM"],
  ["habakkuk", "HAB"], ["hab", "HAB"],
  ["zephaniah", "ZEP"], ["zeph", "ZEP"], ["zep", "ZEP"],
  ["haggai", "HAG"], ["hag", "HAG"],
  ["zechariah", "ZEC"], ["zech", "ZEC"], ["zec", "ZEC"],
  ["malachi", "MAL"], ["mal", "MAL"],
  ["matthew", "MAT"], ["matt", "MAT"], ["mat", "MAT"], ["mt", "MAT"],
  ["mark", "MRK"], ["mrk", "MRK"], ["mk", "MRK"], ["mr", "MRK"],
  ["luke", "LUK"], ["luk", "LUK"], ["lu", "LUK"], ["lk", "LUK"],
  ["john", "JHN"], ["jhn", "JHN"], ["joh", "JHN"], ["jn", "JHN"],
  ["acts", "ACT"], ["act", "ACT"], ["ac", "ACT"],
  ["romans", "ROM"], ["rom", "ROM"], ["ro", "ROM"],
  ["1 corinthians", "1CO"], ["1cor", "1CO"], ["1co", "1CO"], ["1 cor", "1CO"],
  ["2 corinthians", "2CO"], ["2cor", "2CO"], ["2co", "2CO"], ["2 cor", "2CO"],
  ["galatians", "GAL"], ["gal", "GAL"], ["ga", "GAL"],
  ["ephesians", "EPH"], ["eph", "EPH"],
  ["philippians", "PHP"], ["phil", "PHP"], ["php", "PHP"],
  ["colossians", "COL"], ["col", "COL"],
  ["1 thessalonians", "1TH"], ["1thess", "1TH"], ["1th", "1TH"], ["1 thess", "1TH"],
  ["2 thessalonians", "2TH"], ["2thess", "2TH"], ["2th", "2TH"], ["2 thess", "2TH"],
  ["1 timothy", "1TI"], ["1tim", "1TI"], ["1ti", "1TI"], ["1 tim", "1TI"],
  ["2 timothy", "2TI"], ["2tim", "2TI"], ["2ti", "2TI"], ["2 tim", "2TI"],
  ["titus", "TIT"], ["tit", "TIT"],
  ["philemon", "PHM"], ["phlm", "PHM"], ["phm", "PHM"], ["phile", "PHM"],
  ["hebrews", "HEB"], ["heb", "HEB"],
  ["james", "JAS"], ["jas", "JAS"], ["jam", "JAS"],
  ["1 peter", "1PE"], ["1pet", "1PE"], ["1pe", "1PE"], ["1 pet", "1PE"],
  ["2 peter", "2PE"], ["2pet", "2PE"], ["2pe", "2PE"], ["2 pet", "2PE"],
  ["1 john", "1JN"], ["1john", "1JN"], ["1jn", "1JN"], ["1jo", "1JN"],
  ["2 john", "2JN"], ["2john", "2JN"], ["2jn", "2JN"], ["2jo", "2JN"],
  ["3 john", "3JN"], ["3john", "3JN"], ["3jn", "3JN"], ["3jo", "3JN"],
  ["jude", "JUD"], ["jud", "JUD"],
  ["revelation", "REV"], ["rev", "REV"], ["re", "REV"],
]);

// Project Gutenberg #10 (KJV) book headings in canonical 66-book order
const GUTENBERG_KJV_BOOK_HEADERS = [
  ["The First Book of Moses: Called Genesis", "GEN"],
  ["The Second Book of Moses: Called Exodus", "EXO"],
  ["The Third Book of Moses: Called Leviticus", "LEV"],
  ["The Fourth Book of Moses: Called Numbers", "NUM"],
  ["The Fifth Book of Moses: Called Deuteronomy", "DEU"],
  ["The Book of Joshua", "JOS"],
  ["The Book of Judges", "JDG"],
  ["The Book of Ruth", "RUT"],
  ["The First Book of Samuel", "1SA"],
  ["The Second Book of Samuel", "2SA"],
  ["The First Book of the Kings", "1KI"],
  ["The Second Book of the Kings", "2KI"],
  ["The First Book of the Chronicles", "1CH"],
  ["The Second Book of the Chronicles", "2CH"],
  ["Ezra", "EZR"],
  ["The Book of Nehemiah", "NEH"],
  ["The Book of Esther", "EST"],
  ["The Book of Job", "JOB"],
  ["The Book of Psalms", "PSA"],
  ["The Proverbs", "PRO"],
  ["Ecclesiastes", "ECC"],
  ["The Song of Solomon", "SNG"],
  ["The Book of the Prophet Isaiah", "ISA"],
  ["The Book of the Prophet Jeremiah", "JER"],
  ["The Lamentations of Jeremiah", "LAM"],
  ["The Book of the Prophet Ezekiel", "EZK"],
  ["The Book of Daniel", "DAN"],
  ["Hosea", "HOS"],
  ["Joel", "JOL"],
  ["Amos", "AMO"],
  ["Obadiah", "OBA"],
  ["Jonah", "JON"],
  ["Micah", "MIC"],
  ["Nahum", "NAM"],
  ["Habakkuk", "HAB"],
  ["Zephaniah", "ZEP"],
  ["Haggai", "HAG"],
  ["Zechariah", "ZEC"],
  ["Malachi", "MAL"],
  ["The Gospel According to Saint Matthew", "MAT"],
  ["The Gospel According to Saint Mark", "MRK"],
  ["The Gospel According to Saint Luke", "LUK"],
  ["The Gospel According to Saint John", "JHN"],
  ["The Acts of the Apostles", "ACT"],
  ["The Epistle of Paul the Apostle to the Romans", "ROM"],
  ["The First Epistle of Paul the Apostle to the Corinthians", "1CO"],
  ["The Second Epistle of Paul the Apostle to the Corinthians", "2CO"],
  ["The Epistle of Paul the Apostle to the Galatians", "GAL"],
  ["The Epistle of Paul the Apostle to the Ephesians", "EPH"],
  ["The Epistle of Paul the Apostle to the Philippians", "PHP"],
  ["The Epistle of Paul the Apostle to the Colossians", "COL"],
  ["The First Epistle of Paul the Apostle to the Thessalonians", "1TH"],
  ["The Second Epistle of Paul the Apostle to the Thessalonians", "2TH"],
  ["The First Epistle of Paul the Apostle to Timothy", "1TI"],
  ["The Second Epistle of Paul the Apostle to Timothy", "2TI"],
  ["The Epistle of Paul the Apostle to Titus", "TIT"],
  ["The Epistle of Paul the Apostle to Philemon", "PHM"],
  ["The Epistle of Paul the Apostle to the Hebrews", "HEB"],
  ["The General Epistle of James", "JAS"],
  ["The First Epistle General of Peter", "1PE"],
  ["The Second General Epistle of Peter", "2PE"],
  ["The First Epistle General of John", "1JN"],
  ["The Second Epistle General of John", "2JN"],
  ["The Third Epistle General of John", "3JN"],
  ["The General Epistle of Jude", "JUD"],
  ["The Revelation of Saint John the Divine", "REV"],
];

function lookupBookCode(raw) {
  return BOOK_ALIASES.get(raw.trim().toLowerCase().replace(/\.$/, "")) ?? null;
}

/**
 * Pure-stdlib ZIP reader (Central Directory -> inflateRawSync) supporting
 * STORED (0) and DEFLATE (8) entries with zero external dependencies.
 */
function readFirstZipFileUtf8(zipPath) {
  const buf = fs.readFileSync(zipPath);
  // Locate End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(`Invalid ZIP (missing EOCD): ${zipPath}`);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cdOffset) !== 0x02014b50) {
    throw new Error(`Invalid ZIP central directory: ${zipPath}`);
  }
  const method = buf.readUInt16LE(cdOffset + 10);
  const compSize = buf.readUInt32LE(cdOffset + 20);
  const localOff = buf.readUInt32LE(cdOffset + 42);
  if (buf.readUInt32LE(localOff) !== 0x04034b50) {
    throw new Error(`Invalid ZIP local header: ${zipPath}`);
  }
  const nameLen = buf.readUInt16LE(localOff + 26);
  const extraLen = buf.readUInt16LE(localOff + 28);
  const dataStart = localOff + 30 + nameLen + extraLen;
  const payload = buf.subarray(dataStart, dataStart + compSize);
  if (method === 0) return payload.toString("utf8");
  if (method === 8) return zlib.inflateRawSync(payload).toString("utf8");
  throw new Error(`Unsupported ZIP compression method ${method} in ${zipPath}`);
}

function normalizeOsisSingle(osis) {
  const m = /^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)$/.exec(osis.trim());
  if (!m) return null;
  const code = lookupBookCode(m[1]);
  if (!code) return null;
  return `${code}.${Number(m[2])}.${Number(m[3])}`;
}

function expandOsisRef(osisRange, refToIdx, idxToRef) {
  const parts = osisRange.trim().split("-");
  const startRef = normalizeOsisSingle(parts[0]);
  if (!startRef) return [];
  if (parts.length === 1) return refToIdx.has(startRef) ? [startRef] : [];
  const endRef = normalizeOsisSingle(parts[1]);
  if (!endRef) return refToIdx.has(startRef) ? [startRef] : [];
  const si = refToIdx.get(startRef);
  const ei = refToIdx.get(endRef);
  if (si === undefined || ei === undefined || ei < si || ei - si > 60) {
    return si !== undefined ? [startRef] : [];
  }
  const out = [];
  for (let i = si; i <= ei; i++) out.push(idxToRef[i]);
  return out;
}

function parseBsbTxt(rawText) {
  const lines = rawText.replace(/^\uFEFF/, "").split(/\r?\n/);
  const rows = [];
  for (const line of lines) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    const refPart = line.slice(0, tab).trim();
    const textPart = line.slice(tab + 1).trim();
    const m = /^([1-3]?\s*[A-Za-z ]+?)\s+(\d+):(\d+)$/.exec(refPart);
    if (!m || !textPart) continue;
    const code = lookupBookCode(m[1]);
    if (!code) continue;
    rows.push({ ref: `${code}.${Number(m[2])}.${Number(m[3])}`, text: textPart.replace(/[\t\r\n]+/g, " ") });
  }
  return rows;
}

function parseGutenbergKjv(rawText) {
  const map = new Map();
  const text = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const startMarker = text.indexOf("*** START OF THE PROJECT GUTENBERG EBOOK");
  const endMarker = text.indexOf("*** END OF THE PROJECT GUTENBERG EBOOK");
  const body = text.slice(startMarker >= 0 ? startMarker : 0, endMarker >= 0 ? endMarker : text.length);

  // Skip table of contents: locate the actual Genesis body right before 1:1
  const first11 = body.indexOf("\n1:1 In the beginning");
  if (first11 < 0) throw new Error("Could not locate Genesis 1:1 in Project Gutenberg KJV");
  const contentStart = body.lastIndexOf(GUTENBERG_KJV_BOOK_HEADERS[0][0], first11);
  const content = body.slice(Math.max(0, contentStart));

  // Walk the 66 book headers strictly in canonical order (immune to "Otherwise Called:" subtitles)
  const bookOffsets = [];
  let cursor = 0;
  for (const [title, code] of GUTENBERG_KJV_BOOK_HEADERS) {
    const needle = `\n${title}\n`;
    const pos = cursor === 0 && content.startsWith(`${title}\n`)
      ? 0
      : content.indexOf(needle, cursor);
    if (pos < 0) throw new Error(`Could not locate KJV book heading "${title}" (${code})`);
    const textStart = pos === 0 ? title.length : pos + needle.length;
    bookOffsets.push({ code, start: pos, textStart });
    cursor = textStart;
  }

  for (let bi = 0; bi < bookOffsets.length; bi++) {
    const { code, textStart } = bookOffsets[bi];
    const end = bi + 1 < bookOffsets.length ? bookOffsets[bi + 1].start : content.length;
    const section = content
      .slice(textStart, end)
      .replace(/The New Testament of the King James[^\n]*/g, "");
    const matches = [...section.matchAll(/(?:^|\s)(\d+):(\d+)\s+/g)];
    for (let mi = 0; mi < matches.length; mi++) {
      const m = matches[mi];
      const vStart = m.index + m[0].length;
      const vEnd = mi + 1 < matches.length ? matches[mi + 1].index : section.length;
      const verseText = section.slice(vStart, vEnd).replace(/\s+/g, " ").trim();
      if (verseText) {
        map.set(`${code}.${Number(m[1])}.${Number(m[2])}`, verseText);
      }
    }
  }
  return map;
}

function parseNavesTxt(rawText, refToIdx) {
  const topics = new Map();
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  let curHead = null;
  let block = [];

  const extractRefs = (text) => {
    const out = new Set();
    const re = /\b([1-3]?[A-Z][a-z]{1,4})\s+(\d+):(\d+)(?:\s*[-–]\s*(\d+))?/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const code = lookupBookCode(m[1]);
      if (!code) continue;
      const ch = Number(m[2]);
      const vStart = Number(m[3]);
      const vEnd = m[4] ? Math.min(vStart + 10, Number(m[4])) : vStart;
      for (let v = vStart; v <= vEnd; v++) {
        const ref = `${code}.${ch}.${v}`;
        if (refToIdx.has(ref)) out.add(ref);
      }
    }
    return [...out];
  };

  const flushHead = () => {
    if (!curHead || block.length === 0) return;
    const refs = extractRefs(block.join(" "));
    if (refs.length > 0) {
      const label = curHead.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
      if (label.length >= 2) {
        const existing = topics.get(label) || new Set();
        for (const r of refs) existing.add(r);
        topics.set(label, existing);
      }
    }
    block = [];
  };

  for (const line of lines) {
    const hm = /^   ([A-Z][A-Z0-9 ,'-]{1,48})$/.exec(line);
    if (hm && !hm[1].startsWith("NAVE")) {
      flushHead();
      curHead = hm[1].trim();
      continue;
    }
    if (curHead && line.startsWith("          ")) {
      block.push(line.trim());
    }
  }
  flushHead();

  const obj = {};
  for (const [k, set] of topics.entries()) {
    obj[k] = [...set];
  }
  return obj;
}

function loadSources() {
  return JSON.parse(fs.readFileSync(SOURCES_PATH, "utf8")).sources;
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) return { schema: "urim-source-cache-v1", files: {} };
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

async function fetchAll(sources, { onlyId, force }) {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const manifest = loadManifest();
  const targets = sources.filter((s) => s.downloadUrl && (!onlyId || s.id === onlyId));
  if (onlyId && targets.length === 0) {
    throw new Error(`No downloadable source found with id="${onlyId}"`);
  }

  for (const s of targets) {
    const dst = path.join(RAW_DIR, s.cacheFile);
    if (!force && fs.existsSync(dst) && fs.statSync(dst).size > 0) {
      const buf = fs.readFileSync(dst);
      const digest = sha256(buf);
      if (!manifest.files[s.id]) {
        manifest.files[s.id] = {
          id: s.id,
          license: s.license,
          downloadUrl: s.downloadUrl,
          cacheFile: s.cacheFile,
          bytes: buf.length,
          sha256: digest,
          mutable: Boolean(s.mutable),
          fetchedAt: new Date().toISOString(),
        };
      }
      console.log(`  [cached]  ${s.id.padEnd(18)} ${(buf.length / 1024).toFixed(1).padStart(8)} KB  sha256=${digest.slice(0, 12)}  (${s.license})`);
      continue;
    }

    process.stdout.write(`  [fetch]   ${s.id.padEnd(18)} ${s.downloadUrl} ... `);
    const resp = await fetch(s.downloadUrl, {
      headers: { "User-Agent": "urim-search-pipeline/0.1 (open provenance fetch)" },
      redirect: "follow",
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} fetching ${s.id} from ${s.downloadUrl}`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    const digest = sha256(buf);
    fs.writeFileSync(dst, buf);
    manifest.files[s.id] = {
      id: s.id,
      license: s.license,
      downloadUrl: s.downloadUrl,
      cacheFile: s.cacheFile,
      bytes: buf.length,
      sha256: digest,
      etag: resp.headers.get("etag") || undefined,
      lastModified: resp.headers.get("last-modified") || undefined,
      mutable: Boolean(s.mutable),
      fetchedAt: new Date().toISOString(),
    };
    console.log(`${(buf.length / 1024).toFixed(1)} KB  sha256=${digest.slice(0, 12)}`);
  }

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(`Wrote provenance manifest: ${path.relative(ROOT, MANIFEST_PATH)}`);
}

function verifyCache(sources) {
  const manifest = loadManifest();
  let ok = 0;
  let missing = 0;
  for (const s of sources.filter((x) => x.downloadUrl)) {
    const dst = path.join(RAW_DIR, s.cacheFile);
    const entry = manifest.files[s.id];
    if (!fs.existsSync(dst)) {
      console.error(`  [MISSING] ${s.id}: ${path.relative(ROOT, dst)}`);
      missing++;
      continue;
    }
    const buf = fs.readFileSync(dst);
    const actual = sha256(buf);
    if (!entry || entry.sha256 !== actual) {
      throw new Error(`SHA-256 mismatch for ${s.id}: manifest=${entry?.sha256 ?? "none"}, actual=${actual}`);
    }
    console.log(`  [OK]      ${s.id.padEnd(18)} ${(buf.length / 1024).toFixed(1).padStart(8)} KB  sha256=${actual.slice(0, 12)}`);
    ok++;
  }
  if (missing > 0) {
    throw new Error(`${missing} upstream source(s) missing from pipeline/cache/raw/. Run: mise run pipeline:fetch`);
  }
  console.log(`Verified ${ok}/${ok} cached upstream sources against ${path.relative(ROOT, MANIFEST_PATH)}.`);
}

function listSources(sources) {
  const manifest = loadManifest();
  console.log("Upstream sources (pipeline/sources.json -> gitignored pipeline/cache/raw/):");
  for (const s of sources) {
    const dst = s.cacheFile ? path.join(RAW_DIR, s.cacheFile) : null;
    const cached = dst && fs.existsSync(dst);
    const entry = manifest.files[s.id];
    const state = !s.downloadUrl
      ? "optional-offline"
      : cached
        ? `cached (${(fs.statSync(dst).size / 1024).toFixed(0)} KB, sha256=${(entry?.sha256 || sha256(fs.readFileSync(dst))).slice(0, 10)})`
        : "not-fetched";
    console.log(`  ${s.id.padEnd(18)} ${state.padEnd(36)} ${s.license}`);
  }
}

function normalizeCache() {
  fs.mkdirSync(NORM_DIR, { recursive: true });
  const bsbPath = path.join(RAW_DIR, "bsb.txt");
  const kjvPath = path.join(RAW_DIR, "kjv-pg10.txt");
  const topicsZip = path.join(RAW_DIR, "openbible-topic-scores.zip");
  const xrefsZip = path.join(RAW_DIR, "openbible-cross-references.zip");
  const navesPath = path.join(RAW_DIR, "naves-topical.txt");

  for (const req of [bsbPath, kjvPath, topicsZip, xrefsZip, navesPath]) {
    if (!fs.existsSync(req)) {
      throw new Error(`Missing cached raw source ${path.relative(ROOT, req)}. Run: bun pipeline/fetch_sources.mjs`);
    }
  }

  // 1. Align BSB (CC0) + KJV (PD) into canonical REF\tBSB\tKJV TSV
  const bsbRows = parseBsbTxt(fs.readFileSync(bsbPath, "utf8"));
  const kjvMap = parseGutenbergKjv(fs.readFileSync(kjvPath, "utf8"));
  const refToIdx = new Map();
  const idxToRef = [];
  const tsvLines = [];
  let kjvMatched = 0;
  for (let i = 0; i < bsbRows.length; i++) {
    const { ref, text } = bsbRows[i];
    const kjvText = kjvMap.get(ref) || "";
    if (kjvText) kjvMatched++;
    refToIdx.set(ref, i);
    idxToRef.push(ref);
    tsvLines.push(`${ref}\t${text}\t${kjvText}`);
  }
  const corpusOut = path.join(NORM_DIR, "bsb_kjv.tsv");
  fs.writeFileSync(corpusOut, tsvLines.join("\n") + "\n", "utf8");

  // 2. Normalize OpenBible Topics (CC-BY 4.0)
  const topicsRaw = readFirstZipFileUtf8(topicsZip);
  const topicsMap = new Map();
  for (const line of topicsRaw.split(/\r?\n/)) {
    if (!line || line.startsWith("Topic\t")) continue;
    const [topicRaw, osisRaw, scoreRaw] = line.split("\t");
    const score = Number(scoreRaw);
    if (!topicRaw || !osisRaw || !Number.isFinite(score) || score <= 0) continue;
    const topic = topicRaw.trim().toLowerCase();
    const refs = expandOsisRef(osisRaw, refToIdx, idxToRef);
    if (refs.length === 0) continue;
    let map = topicsMap.get(topic);
    if (!map) {
      map = new Map();
      topicsMap.set(topic, map);
    }
    for (const r of refs) {
      map.set(r, Math.max(map.get(r) || 0, score));
    }
  }
  const topicsObj = {};
  for (const [topic, map] of topicsMap.entries()) {
    topicsObj[topic] = [...map.entries()].sort((a, b) => b[1] - a[1]);
  }
  fs.writeFileSync(path.join(NORM_DIR, "openbible_topics.json"), JSON.stringify(topicsObj), "utf8");

  // 3. Normalize OpenBible Cross-References (CC-BY 4.0)
  const xrefsRaw = readFirstZipFileUtf8(xrefsZip);
  const xrefsMap = new Map();
  let xrefEdges = 0;
  for (const line of xrefsRaw.split(/\r?\n/)) {
    if (!line || line.startsWith("From Verse\t")) continue;
    const [fromOsis, toOsis, votesRaw] = line.split("\t");
    const votes = Number(votesRaw);
    if (!fromOsis || !toOsis || !Number.isFinite(votes) || votes <= 0) continue;
    const fromRef = normalizeOsisSingle(fromOsis);
    if (!fromRef || !refToIdx.has(fromRef)) continue;
    const toRefs = expandOsisRef(toOsis, refToIdx, idxToRef);
    if (toRefs.length === 0) continue;
    let list = xrefsMap.get(fromRef);
    if (!list) {
      list = [];
      xrefsMap.set(fromRef, list);
    }
    // Keep anchor verse of range so cross-reference density stays bounded
    list.push([toRefs[0], votes]);
    xrefEdges++;
  }
  const xrefsObj = {};
  for (const [ref, list] of xrefsMap.entries()) {
    xrefsObj[ref] = list.sort((a, b) => b[1] - a[1]).slice(0, 12);
  }
  fs.writeFileSync(path.join(NORM_DIR, "openbible_xrefs.json"), JSON.stringify(xrefsObj), "utf8");

  // 4. Normalize Nave's Topical Bible (1896, PD)
  const navesObj = parseNavesTxt(fs.readFileSync(navesPath, "utf8"), refToIdx);
  fs.writeFileSync(path.join(NORM_DIR, "naves_topics.json"), JSON.stringify(navesObj), "utf8");

  console.log(`Normalized open upstream sources -> ${path.relative(ROOT, NORM_DIR)}/:`);
  console.log(`  bsb_kjv.tsv          : ${bsbRows.length} BSB rows (${kjvMatched} KJV matched)`);
  console.log(`  openbible_topics.json: ${Object.keys(topicsObj).length} topics`);
  console.log(`  openbible_xrefs.json : ${Object.keys(xrefsObj).length} source verses (${xrefEdges} raw edges)`);
  console.log(`  naves_topics.json    : ${Object.keys(navesObj).length} classical headwords`);
}

const sources = loadSources();
if (hasFlag("--list")) {
  listSources(sources);
} else if (hasFlag("--verify")) {
  verifyCache(sources);
} else {
  await fetchAll(sources, { onlyId: argVal("--source", null), force: hasFlag("--force") });
  if (hasFlag("--normalize")) {
    normalizeCache();
  }
}
