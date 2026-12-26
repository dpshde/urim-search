#ifndef URIM_SEARCH_H
#define URIM_SEARCH_H

#ifdef __cplusplus
extern "C" {
#endif

/**
 * Frees any UTF-8 JSON string returned by `urim_*` functions.
 */
void urim_free_string(char *ptr);

/**
 * Loads a self-contained UTF-8 `URIM1` bundle (pre-aligned corpus + SearchPackV3).
 * Returns JSON: `{"ok":true,"version":"...","verseCount":31086,"packVersion":3,...}`.
 */
char *urim_load_bundle(const char *bundle_utf8);

/**
 * Loads a canonical TSV corpus (`REF\tBSB[\tKJV]`) for custom/bring-your-own-corpus hosts.
 * Returns JSON: `{"ok":true,"verseCount":31086}`.
 */
char *urim_load_corpus(const char *tsv_utf8);

/**
 * Loads a serialized `SearchPackV3` JSON payload.
 * Returns JSON: `{"ok":true,"v":3,"n":31086}`.
 */
char *urim_load_pack(const char *pack_json);

/**
 * Executes a deterministic Scripture search.
 * Input JSON: `{"query":"...","translation":"BSB","limit":10,"ignoreBookHint":false}`.
 */
char *urim_search(const char *input_json);

/**
 * Executes a glass-box search explanation showing normalization, hints, typo snaps,
 * synonym/OOV expansions, QPP-NQC confidence, and Context Guard flags for each hit.
 */
char *urim_explain(const char *input_json);

/**
 * Returns engine status, verse count, pack alignment, vocabulary size, and version.
 */
char *urim_info(void);

/**
 * Returns the canonical 85-book catalog JSON array.
 */
char *urim_books(void);

#ifdef __cplusplus
}
#endif

#endif /* URIM_SEARCH_H */
