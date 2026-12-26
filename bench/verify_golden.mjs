#!/usr/bin/env bun
/**
 * Verifies 100% deterministic parity against `bench/golden-vectors.json` (56 canonical
 * queries) and measures cold/warm WASM query latency (`p50` / `p95`).
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createSearch } from "../packages/js/index.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const golden = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/golden-vectors.json"), "utf8"));
const vectors = golden.cases || golden.vectors || golden;

const tLoad0 = performance.now();
const urim = await createSearch();
const loadMs = performance.now() - tLoad0;

// Warm JIT/WASM once
urim.query("love your enemies", { limit: 5 });

const times = [];
let matchedTop1 = 0;
let matchedTop5 = 0;
const diffs = [];

for (const v of vectors) {
  const t0 = performance.now();
  const res = urim.query(v.query, {
    limit: v.limit ?? 10,
    translation: v.activeTranslation ?? v.translation ?? "BSB",
    ignoreBookHint: Boolean(v.ignoreBookHint),
  });
  times.push(performance.now() - t0);

  const gotRefs = res.results.map((r) => r.ref);
  const expRefs = v.top5 || v.topRefs || v.expectedRefs || [];
  if (expRefs.length > 0 && gotRefs[0] === expRefs[0]) matchedTop1++;
  const top5Ok = expRefs.slice(0, 5).every((r, idx) => gotRefs[idx] === r);
  const hintOk =
    (v.bareBook === undefined || res.bareBook === v.bareBook) &&
    (v.chapterHint === undefined || res.chapterHint === v.chapterHint) &&
    (v.bookHint === undefined || JSON.stringify(res.bookHint) === JSON.stringify(v.bookHint)) &&
    (v.snapped === undefined || JSON.stringify(res.snapped) === JSON.stringify(v.snapped));
  if (top5Ok && hintOk) matchedTop5++;
  else diffs.push({ query: v.query, exp: expRefs.slice(0, 5), got: gotRefs.slice(0, 5), hintOk });
}

times.sort((a, b) => a - b);
const p50 = times[Math.floor(times.length * 0.5)];
const p95 = times[Math.floor(times.length * 0.95)];

assert.equal(
  diffs.length,
  0,
  `Golden parity drift on ${diffs.length}/${vectors.length} vectors: ${JSON.stringify(diffs.slice(0, 3))}`
);

console.log(
  `Golden parity PASS: ${matchedTop5}/${vectors.length} exact top-5 (${matchedTop1}/${vectors.length} top-1), ` +
    `WASM load=${loadMs.toFixed(0)}ms, p50=${p50.toFixed(3)}ms, p95=${p95.toFixed(3)}ms`
);
