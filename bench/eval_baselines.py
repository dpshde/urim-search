#!/usr/bin/env python3
"""
Reproducible un-handicapped baseline evaluator for `urim-search` Holdout-V2.

CRITICAL FAIRNESS RULE:
Every lexical and neural baseline indexes `"<Book Name> <Ch>:<V> — <BSB text>"`
headers alongside verse prose (matching the reference context available to human readers
and eliminating artificial prose-only handicaps).

Example usage:
  python3 bench/eval_baselines.py --models bm25
"""

from __future__ import annotations

import argparse
import gzip
import json
import math
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

BOOK_NAMES = {
    "GEN": "Genesis", "EXO": "Exodus", "LEV": "Leviticus", "NUM": "Numbers", "DEU": "Deuteronomy",
    "JOS": "Joshua", "JDG": "Judges", "RUT": "Ruth", "1SA": "1 Samuel", "2SA": "2 Samuel",
    "1KI": "1 Kings", "2KI": "2 Kings", "1CH": "1 Chronicles", "2CH": "2 Chronicles", "EZR": "Ezra",
    "NEH": "Nehemiah", "EST": "Esther", "JOB": "Job", "PSA": "Psalms", "PRO": "Proverbs",
    "ECC": "Ecclesiastes", "SNG": "Song of Solomon", "ISA": "Isaiah", "JER": "Jeremiah",
    "LAM": "Lamentations", "EZK": "Ezekiel", "DAN": "Daniel", "HOS": "Hosea", "JOL": "Joel",
    "AMO": "Amos", "OBA": "Obadiah", "JON": "Jonah", "MIC": "Micah", "NAM": "Nahum",
    "HAB": "Habakkuk", "ZEP": "Zephaniah", "HAG": "Haggai", "ZEC": "Zechariah", "MAL": "Malachi",
    "MAT": "Matthew", "MRK": "Mark", "LUK": "Luke", "JHN": "John", "ACT": "Acts",
    "ROM": "Romans", "1CO": "1 Corinthians", "2CO": "2 Corinthians", "GAL": "Galatians",
    "EPH": "Ephesians", "PHP": "Philippians", "COL": "Colossians", "1TH": "1 Thessalonians",
    "2TH": "2 Thessalonians", "1TI": "1 Timothy", "2TI": "2 Timothy", "TIT": "Titus",
    "PHM": "Philemon", "HEB": "Hebrews", "JAS": "James", "1PE": "1 Peter", "2PE": "2 Peter",
    "1JN": "1 John", "2JN": "2 John", "3JN": "3 John", "JUD": "Jude", "REV": "Revelation",
}


def ref_header(ref: str) -> str:
    parts = ref.split(".")
    if len(parts) == 3:
        return f"{BOOK_NAMES.get(parts[0], parts[0])} {parts[1]}:{parts[2]} — "
    return f"{ref} — "


def load_corpus_from_bundle() -> list[tuple[str, str, str]]:
    gz_path = ROOT / "data/urim-bundle.urim.gz"
    if gz_path.exists():
        raw = gzip.decompress(gz_path.read_bytes()).decode("utf-8")
    else:
        import brotli  # type: ignore[import-not-found]
        raw = brotli.decompress((ROOT / "data/urim-bundle.urim.br").read_bytes()).decode("utf-8")
    nl1 = raw.index("\n")
    nl2 = raw.index("\n", nl1 + 1)
    header = json.loads(raw[nl1 + 1 : nl2])
    body = raw[nl2 + 1 :].encode("utf-8")
    tsv = body[: header["corpusBytes"]].decode("utf-8")
    rows = []
    for line in tsv.splitlines():
        if not line:
            continue
        cols = line.split("\t")
        rows.append((cols[0], cols[1] if len(cols) > 1 else "", cols[2] if len(cols) > 2 else ""))
    return rows


def tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def eval_bm25_ref(verses: list[tuple[str, str, str]], cases: list[dict]) -> dict[str, list[str]]:
    docs = [tokenize(f"{ref_header(r)}{bsb} {kjv}") for r, bsb, kjv in verses]
    n = len(docs)
    avgdl = sum(len(d) for d in docs) / max(1, n)
    df: Counter[str] = Counter()
    postings: dict[str, list[tuple[int, int]]] = {}
    for i, d in enumerate(docs):
        tf = Counter(d)
        for tok, cnt in tf.items():
            df[tok] += 1
            postings.setdefault(tok, []).append((i, cnt))
    doc_len = [len(d) for d in docs]

    preds: dict[str, list[str]] = {}
    for c in cases:
        scores: dict[int, float] = {}
        for tok in tokenize(c["query"]):
            plist = postings.get(tok)
            if not plist:
                continue
            idf = math.log(1.0 + (n - df[tok] + 0.5) / (df[tok] + 0.5))
            for doc_id, tf in plist:
                denom = tf + 1.2 * (1.0 - 0.75 + 0.75 * doc_len[doc_id] / avgdl)
                scores[doc_id] = scores.get(doc_id, 0.0) + idf * (tf * 2.2) / denom
        ranked = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))[:10]
        preds[c["id"]] = [verses[i][0] for i, _ in ranked]
    return preds


def score_human(preds: dict[str, list[str]], cases: list[dict]) -> str:
    t1 = t5 = mrr = trap_n = trap_hit = 0
    for c in cases:
        refs = preds.get(c["id"], [])
        gold = set(c.get("expected") or c.get("gold") or [])
        traps = set(c.get("trapRefs") or c.get("traps") or [])
        if refs and refs[0] in gold:
            t1 += 1
        if any(r in gold for r in refs[:5]):
            t5 += 1
        for rank, r in enumerate(refs[:10], 1):
            if r in gold:
                mrr += 1.0 / rank
                break
        if traps:
            trap_n += 1
            if refs and refs[0] in traps:
                trap_hit += 1
    n = len(cases)
    return (
        f"Top-1={100*t1/n:.1f}% | Top-5={100*t5/n:.1f}% | MRR@10={mrr/n:.3f} | "
        f"HardTrap@1={100*trap_hit/max(1,trap_n):.1f}% ({trap_hit}/{trap_n})"
    )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default="bm25", help="Comma list: bm25")
    args = ap.parse_args()
    cases = json.loads((ROOT / "bench/holdout-v2.json").read_text("utf-8"))["cases"]
    verses = load_corpus_from_bundle()
    for m in [x.strip() for x in args.models.split(",") if x.strip()]:
        if m == "bm25":
            preds = eval_bm25_ref(verses, cases)
            print(f"bm25_ref_bsb_kjv (un-handicapped Book Ch:V headers): {score_human(preds, cases)}")
        else:
            print(f"Model '{m}' requires sentence-transformers / transformers; see docs/benchmarks.md for full GPU protocol.")


if __name__ == "__main__":
    main()
