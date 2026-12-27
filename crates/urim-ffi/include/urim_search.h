#ifndef URIM_SEARCH_H
#define URIM_SEARCH_H

#ifdef __cplusplus
extern "C" {
#endif

/**
 * Opaque, thread-safe Scripture search engine handle.
 * Prefer `urim_engine_*` over the legacy singleton helpers for multi-instance or concurrent hosts.
 */
typedef struct UrimEngine UrimEngine;

/**
 * Frees any UTF-8 JSON string returned by `urim_*` functions.
 */
void urim_free_string(char *ptr);

/**
 * Allocates a new independent `UrimEngine` handle (free with `urim_engine_free`).
 */
UrimEngine *urim_engine_new(void);

/**
 * Frees an `UrimEngine` handle created by `urim_engine_new`.
 */
void urim_engine_free(UrimEngine *engine);

/**
 * Loads a self-contained UTF-8 `URIM1` bundle (pre-aligned corpus + SearchPackV3) into `engine`.
 * Returns JSON: `{"ok":true,"version":"...","verseCount":31086,"packVersion":3,...}`.
 */
char *urim_engine_load_bundle(UrimEngine *engine, const char *bundle_utf8);

/**
 * Loads a canonical TSV corpus (`REF\tBSB[\tKJV]`) into `engine`.
 * Returns JSON: `{"ok":true,"verseCount":31086}`.
 */
char *urim_engine_load_corpus(UrimEngine *engine, const char *tsv_utf8);

/**
 * Loads a serialized `SearchPackV3` JSON payload into `engine`.
 * Returns JSON: `{"ok":true,"v":3,"n":31086}`.
 */
char *urim_engine_load_pack(UrimEngine *engine, const char *pack_json);

/**
 * Executes a deterministic Scripture search against `engine`.
 * Input JSON: `{"query":"...","translation":"BSB","limit":10,"ignoreBookHint":false}`.
 */
char *urim_engine_search(UrimEngine *engine, const char *input_json);

/**
 * Executes a glass-box search explanation against `engine`.
 */
char *urim_engine_explain(UrimEngine *engine, const char *input_json);

/**
 * Returns engine status, verse count, pack alignment, vocabulary size, and version for `engine`.
 */
char *urim_engine_info(UrimEngine *engine);

/**
 * Returns the canonical 85-book catalog JSON array (stateless).
 */
char *urim_books(void);

/* -------------------------------------------------------------------------
 * Legacy process-singleton helpers (kept for 0.1.x compatibility; prefer `urim_engine_*`)
 * ------------------------------------------------------------------------- */

char *urim_load_bundle(const char *bundle_utf8);
char *urim_load_corpus(const char *tsv_utf8);
char *urim_load_pack(const char *pack_json);
char *urim_search(const char *input_json);
char *urim_explain(const char *input_json);
char *urim_info(void);

#ifdef __cplusplus
}
#endif

#endif /* URIM_SEARCH_H */
