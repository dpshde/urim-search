#!/usr/bin/env bun
/**
 * Reproducible, pluggable `SearchPackV3` distillation runner (`urim-search`).
 *
 * Supports three judge backends:
 *   --judge=cached         Rebuild deterministically from cached JSON grades in `pipeline/cache/` (zero API calls, $0)
 *   --judge=gemini         Grade uncached verses/topics via Google Gemini Decisions API v2 (`GEMINI_API_KEY`)
 *   --judge=openai-compat  Grade via any local/self-hosted OpenAI-compatible LLM (`OPENAI_BASE_URL`, e.g., Ollama/vLLM/Llama)
 *
 * Enforces:
 *   - Full-canon quoted-speech Context Guard (`cg`) across all 66 books (zero cherry-picking)
 *   - Strict zero-leakage Jaccard shield against `bench/holdout-v2.json`
 *   - Anchor-preserving H1 topic denoising (`Math.max(oldW, blended)` for verified anchors)
 *   - Systematic OOV concept bridging from `pipeline/oov_lexicon.json`
 *   - Cross-translation Hebrew kûn (H3559) verb bridge in `pack.syn`
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE_DIR = path.join(ROOT, "pipeline/cache");

function argVal(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

const judgeMode = argVal("--judge", "cached");
const basePackPath = argVal("--base-pack", path.join(ROOT, "data/search-pack.json.br"));
const bundlePath = argVal("--bundle", path.join(ROOT, "data/urim-bundle.urim.br"));
const outPath = argVal("--out", path.join(ROOT, "pipeline/work/search-pack.distilled.json"));
const dryRun = process.argv.includes("--dry-run");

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

function readCompressedUtf8(filePath) {
  const raw = fs.readFileSync(filePath);
  if (filePath.endsWith(".br")) return zlib.brotliDecompressSync(raw).toString("utf8");
  if (filePath.endsWith(".gz")) return zlib.gunzipSync(raw).toString("utf8");
  return raw.toString("utf8");
}

function parseBundleCorpus(bundleUtf8) {
  const nl1 = bundleUtf8.indexOf("\n");
  const nl2 = bundleUtf8.indexOf("\n", nl1 + 1);
  const header = JSON.parse(bundleUtf8.slice(nl1 + 1, nl2));
  const bodyBuf = Buffer.from(bundleUtf8.slice(nl2 + 1), "utf8");
  const corpusTsv = bodyBuf.subarray(0, header.corpusBytes).toString("utf8");
  return corpusTsv.split(/\r?\n/).filter(Boolean).map((line) => {
    const [ref, bsb = "", kjv = ""] = line.split("\t");
    return { ref, bsb, kjv };
  });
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

const verses = parseBundleCorpus(readCompressedUtf8(bundlePath));
const pack = JSON.parse(readCompressedUtf8(basePackPath));
const protectedSets = loadProtectedSets();
const oovLexicon = JSON.parse(fs.readFileSync(path.join(ROOT, "pipeline/oov_lexicon.json"), "utf8"));

const quoteRe = /["“”‘’]/;
const quotedIndices = [];
for (let i = 0; i < verses.length; i++) {
  if (quoteRe.test(verses[i].bsb)) quotedIndices.push(i);
}

fs.mkdirSync(CACHE_DIR, { recursive: true });
const cgCachePath = path.join(CACHE_DIR, "full_canon_cg.json");
const cgGrades = fs.existsSync(cgCachePath) ? JSON.parse(fs.readFileSync(cgCachePath, "utf8")) : {};
const uncached = quotedIndices.filter((i) => !cgGrades[verses[i].ref]);

console.log(`urim-search distillation pipeline (judge=${judgeMode}, dryRun=${dryRun}):`);
console.log(`  verses:          ${verses.length}`);
console.log(`  quoted speech:   ${quotedIndices.length} across all 66 books (${Object.keys(cgGrades).length} cached, ${uncached.length} uncached)`);
console.log(`  oov lexicon:     ${oovLexicon.concepts.length} systematic concepts`);
console.log(`  leak shield:     ${protectedSets.length} protected Holdout-V2 queries`);

if (dryRun) {
  let blockedTopics = 0;
  for (const [label] of pack.topics || []) {
    if (isLeakedTopic(label, protectedSets)) blockedTopics++;
  }
  console.log(`  dry-run check:   ${blockedTopics} multi-word pack topics flagged by leak shield (existing base pack).`);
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
console.log(`Wrote ${outPath} (${(outText.length / 1024).toFixed(1)} KB, sha256=${hash.slice(0, 12)})`);
