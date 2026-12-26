# `urim-search` (Python)

Zero-dependency native Python bindings for `urim-search` (powered by the single-source Rust core via stdlib `ctypes` + pre-aligned BSB/KJV bundle).

## Install

```bash
pip install urim-search
```

## 3-Line Quick Start

```python
from urim_search import create_search

urim = create_search()
res = urim.search("is it a sin to play the lottery", limit=5)
for hit in res["results"]:
    print(f"{hit['ref']} ({hit['score']:.2f}): {hit['text']}")
```

## Glass-Box Explanation

```python
trace = urim.explain("should a suffering person curse god and die")
print(trace["evaluativeQuestion"], trace["confidenceBand"], trace["results"][0]["contextGuard"])
```

See the [main repository README](https://github.com/dpshde/urim-search#readme) for architecture, benchmarks, and pipeline reproduction docs.
