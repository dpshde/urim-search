"""Zero-dependency native Python bindings for `urim-search`.

Loads `liburim_ffi` via Python's stdlib `ctypes` (isolated per-instance opaque
`UrimEngine*` handles) and decompresses the bundled pre-aligned
`urim-bundle.urim.gz` via stdlib `gzip` (zero external Python deps).
"""

from __future__ import annotations

import ctypes
import gzip
import json
import os
import platform
from pathlib import Path
from typing import Any, Optional, TypedDict, Union

__all__ = [
    "UrimSearch",
    "SearchHit",
    "SearchResponse",
    "EngineInfo",
    "create_search",
]


class SearchHit(TypedDict):
    idx: int
    ref: str
    book: str
    chapter: int
    verse: int
    text: str
    score: float
    pop: int


class SearchResponse(TypedDict):
    ok: bool
    packLoaded: bool
    bareBook: bool
    bookHint: Optional[list[str]]
    chapterHint: Optional[int]
    snapped: list[str]
    confidence: float
    results: list[SearchHit]


class EngineInfo(TypedDict):
    ok: bool
    version: str
    verseCount: int
    packLoaded: bool
    packVersion: int
    hasContextGuard: bool
    vocabSize: int
    postingCount: int
    bundleVersion: Optional[str]
    packSha256: Optional[str]
    translations: list[str]


def _lib_filename() -> str:
    sysname = platform.system()
    if sysname == "Darwin":
        return "liburim_ffi.dylib"
    if sysname == "Windows":
        return "urim_ffi.dll"
    return "liburim_ffi.so"


def _find_library(explicit: Optional[Union[str, Path]] = None) -> Path:
    if explicit:
        p = Path(explicit)
        if p.is_file():
            return p
        raise FileNotFoundError(f"urim_ffi library not found at {p}")
    env_p = os.environ.get("URIM_FFI_LIB")
    if env_p and Path(env_p).is_file():
        return Path(env_p)
    fname = _lib_filename()
    pkg_dir = Path(__file__).resolve().parent
    candidates = [
        pkg_dir / fname,
        pkg_dir.parent.parent.parent / "target" / "release" / fname,
        pkg_dir.parent.parent.parent / "target" / "debug" / fname,
    ]
    for c in candidates:
        if c.is_file():
            return c
    raise FileNotFoundError(
        f"Could not find {fname}. Build with `cargo build --release -p urim-ffi` or set URIM_FFI_LIB."
    )


def _find_bundle(explicit: Optional[Union[str, Path]] = None) -> Path:
    if explicit:
        p = Path(explicit)
        if p.is_file():
            return p
        raise FileNotFoundError(f"URIM bundle not found at {p}")
    env_p = os.environ.get("URIM_BUNDLE")
    if env_p and Path(env_p).is_file():
        return Path(env_p)
    pkg_dir = Path(__file__).resolve().parent
    root = pkg_dir.parent.parent.parent
    candidates = [
        pkg_dir / "urim-bundle.urim.gz",
        root / "data" / "urim-bundle.urim.gz",
        root / "data" / "urim-bundle.urim",
    ]
    for c in candidates:
        if c.is_file():
            return c
    raise FileNotFoundError(
        "Could not locate urim-bundle.urim.gz. Pass bundle_path=... or set URIM_BUNDLE."
    )


def _read_bundle_utf8(path: Path) -> str:
    raw = path.read_bytes()
    if raw.startswith(b"URIM1\n") or raw.startswith(b"URIM1\r\n"):
        return raw.decode("utf-8")
    if len(raw) >= 2 and raw[0] == 0x1F and raw[1] == 0x8B:
        return gzip.decompress(raw).decode("utf-8")
    raise ValueError(
        f"Unsupported compression in {path} (expected raw URIM1 or .urim.gz for zero-dep Python stdlib)."
    )


class UrimSearch:
    """Offline, zero-ML Scripture search engine backed by an isolated `UrimEngine*` handle."""

    def __init__(
        self,
        bundle_path: Optional[Union[str, Path]] = None,
        *,
        lib_path: Optional[Union[str, Path]] = None,
        autoload: bool = True,
    ) -> None:
        self._lib = ctypes.CDLL(str(_find_library(lib_path)))
        self._handle: Optional[int] = None

        self._lib.urim_free_string.argtypes = [ctypes.c_void_p]
        self._lib.urim_free_string.restype = None

        self._lib.urim_engine_new.argtypes = []
        self._lib.urim_engine_new.restype = ctypes.c_void_p

        self._lib.urim_engine_free.argtypes = [ctypes.c_void_p]
        self._lib.urim_engine_free.restype = None

        for fn in (
            "urim_engine_load_bundle",
            "urim_engine_load_corpus",
            "urim_engine_load_pack",
            "urim_engine_search",
            "urim_engine_explain",
        ):
            f = getattr(self._lib, fn)
            f.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
            f.restype = ctypes.c_void_p

        self._lib.urim_engine_info.argtypes = [ctypes.c_void_p]
        self._lib.urim_engine_info.restype = ctypes.c_void_p

        self._lib.urim_books.argtypes = []
        self._lib.urim_books.restype = ctypes.c_void_p

        handle = self._lib.urim_engine_new()
        if not handle:
            raise RuntimeError("urim_engine_new returned NULL")
        self._handle = handle

        if autoload:
            try:
                bpath = _find_bundle(bundle_path)
                self.load_bundle_text(_read_bundle_utf8(bpath))
            except Exception:
                self.close()
                raise

    def close(self) -> None:
        """Releases the underlying native `UrimEngine*` handle."""
        handle = self._handle
        if handle:
            self._handle = None
            self._lib.urim_engine_free(handle)

    def __enter__(self) -> UrimSearch:
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()

    def __del__(self) -> None:
        try:
            self.close()
        except Exception:
            pass

    def _require_handle(self) -> int:
        if not self._handle:
            raise RuntimeError("UrimSearch handle has been closed")
        return self._handle

    def _consume_cstr(self, name: str, ptr: int) -> Any:
        if not ptr:
            raise RuntimeError(f"{name} returned NULL")
        try:
            raw = ctypes.cast(ptr, ctypes.c_char_p).value
            return json.loads((raw or b"{}").decode("utf-8"))
        finally:
            self._lib.urim_free_string(ptr)

    def _call_handle0(self, name: str) -> Any:
        ptr = getattr(self._lib, name)(self._require_handle())
        return self._consume_cstr(name, ptr)

    def _call_handle1(self, name: str, payload: str) -> Any:
        ptr = getattr(self._lib, name)(self._require_handle(), payload.encode("utf-8"))
        return self._consume_cstr(name, ptr)

    def load_bundle_text(self, bundle_utf8: str) -> EngineInfo:
        res = self._call_handle1("urim_engine_load_bundle", bundle_utf8)
        if not res.get("ok"):
            raise RuntimeError(res.get("error", "Failed to load URIM bundle"))
        return res

    def load_corpus_tsv(self, tsv: str) -> dict[str, Any]:
        res = self._call_handle1("urim_engine_load_corpus", tsv)
        if not res.get("ok"):
            raise RuntimeError(res.get("error", "Failed to load corpus"))
        return res

    def load_pack_json(self, pack_json: str) -> dict[str, Any]:
        res = self._call_handle1("urim_engine_load_pack", pack_json)
        if not res.get("ok"):
            raise RuntimeError(res.get("error", "Failed to load pack"))
        return res

    def search(
        self,
        query: str,
        *,
        limit: int = 10,
        translation: str = "BSB",
        ignore_book_hint: bool = False,
    ) -> SearchResponse:
        req = json.dumps(
            {
                "query": query,
                "limit": limit,
                "translation": translation,
                "ignoreBookHint": ignore_book_hint,
            }
        )
        return self._call_handle1("urim_engine_search", req)

    query = search

    def explain(
        self,
        query: str,
        *,
        limit: int = 5,
        translation: str = "BSB",
        ignore_book_hint: bool = False,
    ) -> dict[str, Any]:
        req = json.dumps(
            {
                "query": query,
                "limit": limit,
                "translation": translation,
                "ignoreBookHint": ignore_book_hint,
            }
        )
        return self._call_handle1("urim_engine_explain", req)

    def info(self) -> EngineInfo:
        return self._call_handle0("urim_engine_info")

    def books(self) -> list[dict[str, Any]]:
        ptr = self._lib.urim_books()
        return self._consume_cstr("urim_books", ptr)


def create_search(
    bundle_path: Optional[Union[str, Path]] = None,
    *,
    lib_path: Optional[Union[str, Path]] = None,
) -> UrimSearch:
    """Convenience constructor returning a ready-to-query offline `UrimSearch` instance."""
    return UrimSearch(bundle_path=bundle_path, lib_path=lib_path, autoload=True)
