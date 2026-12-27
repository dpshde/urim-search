#!/usr/bin/env bun
/**
 * Pluggable `SearchPackV3` distillation, non-NC stripping & leak-audit runner (`urim-search`).
 *
 * Modes:
 *   1. Default (Context Guard re-grading + leak audit on canonical pack):
 *        bun pipeline/distill_pack.mjs --judge=cached --dry-run
 *        GEMINI_API_KEY=... bun pipeline/distill_pack.mjs --judge=gemini
 *        OPENAI_BASE_URL=http://127.0.0.1:11434/v1 bun pipeline/distill_pack.mjs --judge=openai-compat
 *
 *   2. Strictly permissive / non-NC strip (removes `naver/splade-v3` CC-BY-NC-SA 4.0 `sp` & `bi`):
 *        bun pipeline/distill_pack.mjs --strip-nc [--out pipeline/work/search-pack.non-nc.json]
 *
 *   3. From-scratch open-source base pack synthesis (uses fetched open inputs in
 *      `pipeline/cache/normalized/` produced by `bun pipeline/fetch_sources.mjs --normalize`
 *      plus `pipeline/oov_lexicon.json`; zero reliance on prebuilt `SearchPackV3` or NC models):
 *        bun pipeline/distill_pack.mjs --from-sources [--judge=cached|gemini|openai-compat]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE_DIR = path.join(ROOT, "pipeline/cache");
const NORM_DIR = path.join(CACHE_DIR, "normalized");

function argVal(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

const judgeMode = argVal("--judge", "cached");
const basePackArg = argVal("--base-pack", null);
const bundlePath = path.resolve(ROOT, argVal("--bundle", path.join(ROOT, "data/urim-bundle.urim.br")));
const stripNc = hasFlag("--strip-nc");
const fromSources = hasFlag("--from-sources");
const dryRun = hasFlag("--dry-run");
const defaultOut = stripNc
  ? path.join(ROOT, "pipeline/work/search-pack.non-nc.json")
  : fromSources
    ? path.join(ROOT, "pipeline/work/search-pack.from-sources.json")
    : path.join(ROOT, "pipeline/work/search-pack.distilled.json");
const outPath = path.resolve(ROOT, argVal("--out", defaultOut));

const STOP = new Set([
  "a","an","the","and","or","but","in","on","at","to","for","of","with","by","from","is","are","was","were",
  "be","been","being","do","does","did","will","would","shall","should","can","could","may","might","have",
  "has","had","not","no","that","this","it","what","who","where","when","why","how","bible","verse","verses",
  "scripture","say","says","about","mean","means","meaning","according","biblical","christian","christians",
]);

function contentSet(q) {
  return new Set(
    String(q || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP.has(w))
  );
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

function loadProtectedSets() {
  const holdoutPath = path.join(ROOT, "bench/holdout-v2.json");
  if (!fs.existsSync(holdoutPath)) return [];
  const data = JSON.parse(fs.readFileSync(holdoutPath, "utf8"));
  const rows = data.cases || data.queries || [];
  return rows.map((r) => ({ q: r.query || "", set: contentSet(r.query || "") }));
}

function isLeakedTopic(topic, protectedSets) {
  const cs = contentSet(topic);
  if (cs.size < 2) return false;
  for (const p of protectedSets) {
    if (p.set.size >= 2 && jaccard(cs, p.set) >= 0.50) return true;
  }
  return false;
}

function readCompressedBuf(filePath) {
  const raw = fs.readFileSync(filePath);
  if (filePath.endsWith(".br")) return zlib.brotliDecompressSync(raw);
  if (filePath.endsWith(".gz")) return zlib.gunzipSync(raw);
  return raw;
}

function parseBundle(bundleBuf) {
  const nl1 = bundleBuf.indexOf(0x0a);
  const nl2 = bundleBuf.indexOf(0x0a, nl1 + 1);
  const header = JSON.parse(bundleBuf.subarray(nl1 + 1, nl2).toString("utf8"));
  const corpusStart = nl2 + 1;
  const corpusEnd = corpusStart + header.corpusBytes;
  const corpusTsv = bundleBuf.subarray(corpusStart, corpusEnd).toString("utf8");
  const packUtf8 = bundleBuf.subarray(corpusEnd + 1, corpusEnd + 1 + header.packBytes).toString("utf8");
  const verses = corpusTsv
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [ref, bsb = "", kjv = ""] = line.split("\t");
      return { ref, bsb, kjv };
    });
  return { header, verses, pack: JSON.parse(packUtf8) };
}

function loadNormalizedTsv(tsvPath) {
  return fs
    .readFileSync(tsvPath, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [ref, bsb = "", kjv = ""] = line.split("\t");
      return { ref, bsb, kjv };
    });
}

function synthesizeBasePackFromSources(protectedSets, oovLexicon) {
  const corpusPath = path.join(NORM_DIR, "bsb_kjv.tsv");
  const obTopicsPath = path.join(NORM_DIR, "openbible_topics.json");
  const obXrefsPath = path.join(NORM_DIR, "openbible_xrefs.json");
  const navesPath = path.join(NORM_DIR, "naves_topics.json");
  for (const req of [corpusPath, obTopicsPath, obXrefsPath, navesPath]) {
    if (!fs.existsSync(req)) {
      throw new Error(
        `Missing normalized source ${path.relative(ROOT, req)}. Run: bun pipeline/fetch_sources.mjs --normalize`
      );
    }
  }

  const verses = loadNormalizedTsv(corpusPath);
  const n = verses.length;
  const refToIdx = new Map();
  for (let i = 0; i < n; i++) refToIdx.set(verses[i].ref, i);

  const obTopics = JSON.parse(fs.readFileSync(obTopicsPath, "utf8"));
  const obXrefs = JSON.parse(fs.readFileSync(obXrefsPath, "utf8"));
  const navesTopics = JSON.parse(fs.readFileSync(navesPath, "utf8"));

  // 1. Cross-reference graph (`xr`: `[src_idx, [dst_idx, w, ...]]`) + in-degree centrality for `pop` / `prom`
  const xrefIn = new Float64Array(n);
  const xr = [];
  for (const [fromRef, edges] of Object.entries(obXrefs)) {
    const src = refToIdx.get(fromRef);
    if (src === undefined) continue;
    const postings = [];
    for (const [toRef, votes] of edges) {
      const dst = refToIdx.get(toRef);
      if (dst === undefined || dst === src) continue;
      xrefIn[dst] += Math.log1p(votes);
      if (votes >= 25) {
        const w = Math.max(20, Math.min(255, Math.round(Math.min(1, Math.log1p(votes) / Math.log1p(250)) * 255)));
        postings.push(dst, w);
      }
    }
    if (postings.length > 0) xr.push([src, postings]);
  }

  // 2. Leak-checked OpenBible + Nave's topical postings (`topics`: `[label, [idx, w, ...]]`) + topic salience
  const topicSalience = new Float64Array(n);
  const topics = [];
  const seenLabels = new Set();
  let leakedSkipped = 0;

  for (const [label, entries] of Object.entries(obTopics)) {
    if (isLeakedTopic(label, protectedSets)) {
      leakedSkipped++;
      continue;
    }
    const maxScore = entries[0]?.[1] || 1;
    const postings = [];
    for (const [ref, score] of entries.slice(0, 12)) {
      const idx = refToIdx.get(ref);
      if (idx === undefined) continue;
      const w = Math.max(30, Math.min(255, Math.round((Math.log1p(score) / Math.log1p(maxScore)) * 255)));
      postings.push(idx, w);
      topicSalience[idx] += Math.log1p(score);
    }
    if (postings.length > 0) {
      topics.push([label, postings]);
      seenLabels.add(label);
    }
  }

  for (const [label, refs] of Object.entries(navesTopics)) {
    if (seenLabels.has(label) || isLeakedTopic(label, protectedSets)) continue;
    const postings = [];
    for (const ref of refs.slice(0, 10)) {
      const idx = refToIdx.get(ref);
      if (idx === undefined) continue;
      postings.push(idx, 120);
    }
    if (postings.length > 0) {
      topics.push([label, postings]);
      seenLabels.add(label);
    }
  }

  // 3. Deterministic lexical-overlap OOV bootstrap from `pipeline/oov_lexicon.json`
  const inverted = new Map();
  for (let i = 0; i < n; i++) {
    const words = contentSet(`${verses[i].bsb} ${verses[i].kjv}`);
    for (const w of words) {
      let arr = inverted.get(w);
      if (!arr) {
        arr = [];
        inverted.set(w, arr);
      }
      arr.push(i);
    }
  }
  for (const { term, expansion } of oovLexicon.concepts) {
    const label = term.toLowerCase().trim();
    if (seenLabels.has(label) || isLeakedTopic(label, protectedSets)) continue;
    const qTerms = [...contentSet(expansion)];
    const scores = new Map();
    for (const qt of qTerms) {
      const postings = inverted.get(qt);
      if (!postings || postings.length > 5000) continue;
      const idf = Math.log(1 + n / (1 + postings.length));
      for (const idx of postings) {
        scores.set(idx, (scores.get(idx) || 0) + idf);
      }
    }
    const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (ranked.length === 0) continue;
    const topScore = ranked[0][1] || 1;
    const postings = [];
    for (const [idx, sc] of ranked) {
      postings.push(idx, Math.max(60, Math.min(240, Math.round((sc / topScore) * 220))));
    }
    topics.push([label, postings]);
    seenLabels.add(label);
  }

  // 4. Quantize `pop` (0..255) and `prom` (0..5)
  const rawSal = new Float64Array(n);
  let maxSal = 1e-9;
  for (let i = 0; i < n; i++) {
    rawSal[i] = Math.log1p(xrefIn[i] * 0.5 + topicSalience[i]);
    if (rawSal[i] > maxSal) maxSal = rawSal[i];
  }
  const popBytes = Buffer.alloc(n);
  const promBytes = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const norm = rawSal[i] / maxSal;
    popBytes[i] = Math.min(255, Math.round(norm * 255));
    promBytes[i] = norm >= 0.85 ? 5 : norm >= 0.70 ? 4 : norm >= 0.55 ? 3 : norm >= 0.35 ? 2 : norm >= 0.15 ? 1 : 0;
  }

  const pack = {
    v: 3,
    n,
    pop: popBytes.toString("base64"),
    prom: promBytes.toString("base64"),
    cg: Buffer.alloc(n).toString("base64"),
    syn: [
      ["establish", "establishes", "established", "determine", "determines", "direct", "directs", "order", "orders", "step", "steps"],
    ],
    gold: [],
    topics,
    core: [],
    sp: [],
    bi: [],
    xr,
  };
  console.log(
    `Synthesized open-source base SearchPackV3: n=${n}, topics=${topics.length} (${leakedSkipped} leak-blocked), xr=${xr.length}, sp=0, bi=0 (100% non-NC)`
  );
  return { verses, pack };
}

async function gradeContextGuardBatch(batch, verses) {
  if (judgeMode === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("Set GEMINI_API_KEY for --judge=gemini");
    const lines = ["Bible Verses with ±1 Context (BSB):"];
    const questions = {};
    for (let k = 0; k < batch.length; k++) {
      const vi = batch[k];
      const v = verses[vi];
      const prev = vi > 0 ? verses[vi - 1].bsb.slice(0, 100) : "";
      const next = vi + 1 < verses.length ? verses[vi + 1].bsb.slice(0, 100) : "";
      lines.push(`[${k + 1}] ${v.ref}: ${v.bsb} (Prev: ${prev} | Next: ${next})`);
      const key = v.ref.replace(/\./g, "_");
      questions[`b_${key}`] = {
        type: "noul",
        instructions: `In [${k + 1}] (${v.ref}), is the quoted statement spoken by/quoting Satan, demons, Job's rebuked friends, idolaters, false prophets, mocking Pharisees/accusers, or wicked scoffers/opponents expressing a false, rebellious, or refuted claim?`,
      };
      questions[`r_${key}`] = {
        type: "score",
        instructions: `Standalone proof-text distortion risk of [${k + 1}] (${v.ref}).`,
        criteria: [
          "Safe standalone",
          "Minor context helpful",
          "Moderate context needed",
          "Severe flawed-speaker, false accusation, or irony trap",
        ],
      };
    }
    const resp = await fetch("https://generativelanguage.googleapis.com/v1beta/decisions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ model: "gemini-decision-2", input: lines.join("\n"), questions }),
    });
    if (!resp.ok) throw new Error(`Gemini Decisions HTTP ${resp.status}`);
    const data = await resp.json();
    const out = {};
    for (const vi of batch) {
      const ref = verses[vi].ref;
      const key = ref.replace(/\./g, "_");
      out[ref] = {
        badProb: Number((data.answers?.[`b_${key}`]?.noul ?? 0).toFixed(4)),
        riskScore: Number((data.answers?.[`r_${key}`]?.score ?? 0).toFixed(4)),
      };
    }
    return out;
  }

  if (judgeMode === "openai-compat") {
    const baseUrl = (process.env.OPENAI_BASE_URL || "http://127.0.0.1:11434/v1").replace(/\/$/, "");
    const model = process.env.OPENAI_MODEL || "qwen2.5:14b";
    const apiKey = process.env.OPENAI_API_KEY || "local";
    const items = batch.map((vi, k) => ({
      id: k + 1,
      ref: verses[vi].ref,
      prev: vi > 0 ? verses[vi - 1].bsb.slice(0, 100) : "",
      text: verses[vi].bsb,
      next: vi + 1 < verses.length ? verses[vi + 1].bsb.slice(0, 100) : "",
    }));
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Return JSON {"grades":{"REF":{"badProb":0..1,"riskScore":0..3}}}. badProb=probability the quoted claim is spoken by Satan, demons, Job\'s rebuked friends, idolaters, false prophets, mocking accusers, or scoffers. riskScore=standalone proof-text distortion risk (0 safe..3 severe trap).',
          },
          { role: "user", content: JSON.stringify(items) },
        ],
      }),
    });
    if (!resp.ok) throw new Error(`OpenAI-compat HTTP ${resp.status}`);
    const data = await resp.json();
    const parsed = JSON.parse(data.choices?.[0]?.message?.content || "{}");
    return parsed.grades || {};
  }

  throw new Error(`Unsupported judge mode: ${judgeMode}`);
}

const protectedSets = loadProtectedSets();
const oovLexicon = JSON.parse(fs.readFileSync(path.join(ROOT, "pipeline/oov_lexicon.json"), "utf8"));

let verses;
let pack;
if (fromSources) {
  ({ verses, pack } = synthesizeBasePackFromSources(protectedSets, oovLexicon));
} else {
  const parsedBundle = parseBundle(readCompressedBuf(bundlePath));
  verses = parsedBundle.verses;
  pack = basePackArg
    ? JSON.parse(readCompressedBuf(path.resolve(ROOT, basePackArg)).toString("utf8"))
    : parsedBundle.pack;
}

if (stripNc) {
  const spCount = Array.isArray(pack.sp) ? pack.sp.length : 0;
  const biCount = Array.isArray(pack.bi) ? pack.bi.length : 0;
  const beforeBytes = Buffer.byteLength(JSON.stringify(pack), "utf8");
  pack.sp = [];
  pack.bi = [];
  const outText = JSON.stringify(pack);
  const afterBytes = Buffer.byteLength(outText, "utf8");
  const hash = crypto.createHash("sha256").update(outText).digest("hex");
  if (!dryRun) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, outText, "utf8");
  }
  console.log(`Stripped CC-BY-NC-SA 4.0 sparse tables (sp=${spCount}, bi=${biCount}) for strictly permissive provenance:`);
  console.log(`  raw size : ${(beforeBytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB (-${(((beforeBytes - afterBytes) / beforeBytes) * 100).toFixed(1)}%)`);
  console.log(`  output   : ${dryRun ? "(dry-run)" : path.relative(ROOT, outPath)} (sha256=${hash.slice(0, 12)})`);
  if (!dryRun) {
    console.log(
      `  next     : bun pipeline/build_bundle.mjs --pack ${path.relative(ROOT, outPath)} --out-dir pipeline/work/non-nc`
    );
  }
  process.exit(0);
}

const quoteRe = /["“”‘’]/;
const quotedIndices = [];
for (let i = 0; i < verses.length; i++) {
  if (quoteRe.test(verses[i].bsb)) quotedIndices.push(i);
}

fs.mkdirSync(CACHE_DIR, { recursive: true });
const cgCachePath = path.join(CACHE_DIR, "full_canon_cg.json");
const cgGrades = fs.existsSync(cgCachePath) ? JSON.parse(fs.readFileSync(cgCachePath, "utf8")) : {};
const uncached = quotedIndices.filter((i) => !cgGrades[verses[i].ref]);

console.log(`urim-search distillation pipeline (mode=${fromSources ? "from-sources" : "base-pack"}, judge=${judgeMode}, dryRun=${dryRun}):`);
console.log(`  verses:          ${verses.length}`);
console.log(`  quoted speech:   ${quotedIndices.length} across all 66 books (${Object.keys(cgGrades).length} cached, ${uncached.length} uncached)`);
console.log(`  oov lexicon:     ${oovLexicon.concepts.length} systematic concepts`);
console.log(`  leak shield:     ${protectedSets.length} protected Holdout-V2 queries`);

if (dryRun) {
  let blockedTopics = 0;
  for (const [label] of pack.topics || []) {
    if (isLeakedTopic(label, protectedSets)) blockedTopics++;
  }
  console.log(`  dry-run check:   ${blockedTopics} multi-word pack topics flagged by leak shield.`);
  process.exit(0);
}

if (judgeMode !== "cached" && uncached.length > 0) {
  const BATCH = judgeMode === "gemini" ? 30 : 12;
  for (let s = 0; s < uncached.length; s += BATCH) {
    const batch = uncached.slice(s, s + BATCH);
    const graded = await gradeContextGuardBatch(batch, verses);
    Object.assign(cgGrades, graded);
    if ((s / BATCH) % 10 === 0) {
      fs.writeFileSync(cgCachePath, JSON.stringify(cgGrades), "utf8");
      console.log(`  [cg] ${Math.min(s + BATCH, uncached.length)}/${uncached.length} graded`);
    }
  }
  fs.writeFileSync(cgCachePath, JSON.stringify(cgGrades), "utf8");
}

// Re-quantize cg bytes when cached grades cover quoted speech
if (Object.keys(cgGrades).length > 0) {
  const cgBytes = pack.cg ? Buffer.from(pack.cg, "base64") : Buffer.alloc(verses.length);
  for (let i = 0; i < verses.length; i++) {
    const g = cgGrades[verses[i].ref];
    if (!g) continue;
    const risk7 = Math.max(0, Math.min(127, Math.round((Number(g.riskScore || 0) / 3.0) * 127)));
    const badBit = Number(g.badProb || 0) >= 0.55 ? 1 : 0;
    cgBytes[i] = (risk7 << 1) | badBit;
  }
  pack.cg = cgBytes.toString("base64");
}

// Ensure cross-translation Hebrew kûn (H3559) verb bridge exists in pack.syn
if (Array.isArray(pack.syn)) {
  const hasKun = pack.syn.some((g) => g.includes("establish") && g.includes("determine"));
  if (!hasKun) {
    pack.syn.push(["establish", "establishes", "established", "determine", "determines", "direct", "directs", "order", "orders", "step", "steps"]);
  }
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const outText = JSON.stringify(pack);
fs.writeFileSync(outPath, outText, "utf8");
const hash = crypto.createHash("sha256").update(outText).digest("hex");
console.log(`Wrote ${path.relative(ROOT, outPath)} (${(outText.length / 1024).toFixed(1)} KB, sha256=${hash.slice(0, 12)})`);
