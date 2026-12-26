#!/usr/bin/env bun
/**
 * Evaluates `urim-search` WASM (and optional external prediction JSON via `--preds <file>`)
 * on the sealed zero-human-touch `Holdout-V2` suite (`bench/holdout-v2.json`, 150 queries
 * across 6 independent pillars).
 */

import fs from "node:fs";
import path from "node:path";
import { createSearch } from "../packages/js/index.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const holdout = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/holdout-v2.json"), "utf8"));
const cases = holdout.cases;

const urim = await createSearch();
const byPillar = new Map();
let t1 = 0, t5 = 0, mrrSum = 0, trapTotal = 0, hardTrapHits = 0;

for (const c of cases) {
  const res = urim.query(c.query, { limit: 10 });
  const refs = res.results.map((r) => r.ref);
  const gold = new Set(c.expected || c.gold || []);
  const traps = new Set(c.trapRefs || c.traps || []);
  const pillar = c.category || c.pillar || "unknown";

  const hit1 = refs.length > 0 && gold.has(refs[0]) ? 1 : 0;
  const hit5 = refs.slice(0, 5).some((r) => gold.has(r)) ? 1 : 0;
  let rr = 0;
  for (let i = 0; i < Math.min(10, refs.length); i++) {
    if (gold.has(refs[i])) {
      rr = 1 / (i + 1);
      break;
    }
  }
  const isTrap1 = traps.size > 0 && refs.length > 0 && traps.has(refs[0]) ? 1 : 0;

  t1 += hit1;
  t5 += hit5;
  mrrSum += rr;
  if (traps.size > 0) {
    trapTotal++;
    hardTrapHits += isTrap1;
  }

  const p = byPillar.get(pillar) || { n: 0, t1: 0, t5: 0, mrr: 0, trapN: 0, trap1: 0 };
  p.n++;
  p.t1 += hit1;
  p.t5 += hit5;
  p.mrr += rr;
  if (traps.size > 0) {
    p.trapN++;
    p.trap1 += isTrap1;
  }
  byPillar.set(pillar, p);
}

const pct = (a, b) => (b > 0 ? ((a / b) * 100).toFixed(1) + "%" : "n/a");
console.log(`Holdout-V2 (N=${cases.length}) — urim-search WASM (human/objective ground truth):`);
console.log(
  `  Overall: Top-1=${pct(t1, cases.length)} | Top-5=${pct(t5, cases.length)} | MRR@10=${(mrrSum / cases.length).toFixed(3)} | HardTrap@1=${pct(hardTrapHits, trapTotal)} (${hardTrapHits}/${trapTotal})`
);
for (const [pillar, s] of byPillar.entries()) {
  const extra = s.trapN > 0 ? ` | HardTrap@1=${pct(s.trap1, s.trapN)}` : "";
  console.log(
    `  - ${pillar.padEnd(22)} (n=${String(s.n).padStart(2)}): Top-1=${pct(s.t1, s.n).padStart(5)} | Top-5=${pct(s.t5, s.n).padStart(5)} | MRR=${(s.mrr / s.n).toFixed(3)}${extra}`
  );
}
