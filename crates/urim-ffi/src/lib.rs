use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::sync::{Mutex, OnceLock};
use urim_search::{books_catalog_json, search_error_json, BridgeState};

/// Opaque, thread-safe search engine handle for multi-instance / concurrent C-FFI hosts.
pub struct UrimEngine {
    state: Mutex<BridgeState>,
}

static GLOBAL_STATE: OnceLock<Mutex<BridgeState>> = OnceLock::new();

fn global_lock() -> &'static Mutex<BridgeState> {
    GLOBAL_STATE.get_or_init(|| Mutex::new(BridgeState::new()))
}

unsafe fn cstr_to_str<'a>(ptr: *const c_char) -> Result<&'a str, &'static str> {
    if ptr.is_null() {
        return Ok("");
    }
    unsafe { CStr::from_ptr(ptr) }
        .to_str()
        .map_err(|_| "Input string is not valid UTF-8")
}

fn string_to_cptr(s: String) -> *mut c_char {
    let clean = if s.as_bytes().contains(&0) {
        s.replace('\0', "")
    } else {
        s
    };
    CString::new(clean)
        .unwrap_or_else(|_| CString::new("").unwrap())
        .into_raw()
}

fn json_err(msg: &str) -> String {
    format!(r#"{{"ok":false,"error":"{}"}}"#, msg.replace('"', "\\\""))
}

fn with_mutex<F>(lock: &Mutex<BridgeState>, is_search: bool, f: F) -> String
where
    F: FnOnce(&mut BridgeState) -> String,
{
    match lock.lock() {
        Ok(mut st) => f(&mut st),
        Err(_) => {
            if is_search {
                search_error_json("State lock poisoned")
            } else {
                json_err("State lock poisoned")
            }
        }
    }
}

/// Frees any UTF-8 JSON string returned by `urim_*` functions.
///
/// # Safety
/// `ptr` must be null or a pointer previously returned by this library and not yet freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_free_string(ptr: *mut c_char) {
    if ptr.is_null() {
        return;
    }
    unsafe {
        let _ = CString::from_raw(ptr);
    }
}

/// Allocates a new independent `UrimEngine` handle (free with `urim_engine_free`).
#[unsafe(no_mangle)]
pub extern "C" fn urim_engine_new() -> *mut UrimEngine {
    Box::into_raw(Box::new(UrimEngine {
        state: Mutex::new(BridgeState::new()),
    }))
}

/// Frees an `UrimEngine` handle created by `urim_engine_new`.
///
/// # Safety
/// `engine` must be null or a valid pointer from `urim_engine_new` not currently in use on another thread.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_engine_free(engine: *mut UrimEngine) {
    if engine.is_null() {
        return;
    }
    unsafe {
        drop(Box::from_raw(engine));
    }
}

/// Loads a self-contained UTF-8 `URIM1` bundle into `engine`.
///
/// # Safety
/// `engine` must be a valid pointer from `urim_engine_new`; `bundle_utf8` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_engine_load_bundle(
    engine: *mut UrimEngine,
    bundle_utf8: *const c_char,
) -> *mut c_char {
    if engine.is_null() {
        return string_to_cptr(json_err("Null engine handle"));
    }
    let raw = match unsafe { cstr_to_str(bundle_utf8) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(json_err(e)),
    };
    let eng = unsafe { &*engine };
    string_to_cptr(with_mutex(&eng.state, false, |st| st.load_bundle_json(raw)))
}

/// Loads a canonical TSV corpus into `engine`.
///
/// # Safety
/// `engine` must be a valid pointer from `urim_engine_new`; `tsv_utf8` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_engine_load_corpus(
    engine: *mut UrimEngine,
    tsv_utf8: *const c_char,
) -> *mut c_char {
    if engine.is_null() {
        return string_to_cptr(json_err("Null engine handle"));
    }
    let raw = match unsafe { cstr_to_str(tsv_utf8) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(json_err(e)),
    };
    let eng = unsafe { &*engine };
    string_to_cptr(with_mutex(&eng.state, false, |st| st.load_corpus_tsv(raw)))
}

/// Loads a `SearchPackV3` JSON payload into `engine`.
///
/// # Safety
/// `engine` must be a valid pointer from `urim_engine_new`; `pack_json` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_engine_load_pack(
    engine: *mut UrimEngine,
    pack_json: *const c_char,
) -> *mut c_char {
    if engine.is_null() {
        return string_to_cptr(json_err("Null engine handle"));
    }
    let raw = match unsafe { cstr_to_str(pack_json) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(json_err(e)),
    };
    let eng = unsafe { &*engine };
    string_to_cptr(with_mutex(&eng.state, false, |st| st.load_pack_json(raw)))
}

/// Executes a deterministic Scripture search against `engine`.
///
/// # Safety
/// `engine` must be a valid pointer from `urim_engine_new`; `input_json` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_engine_search(
    engine: *mut UrimEngine,
    input_json: *const c_char,
) -> *mut c_char {
    if engine.is_null() {
        return string_to_cptr(search_error_json("Null engine handle"));
    }
    let raw = match unsafe { cstr_to_str(input_json) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(search_error_json(e)),
    };
    let eng = unsafe { &*engine };
    string_to_cptr(with_mutex(&eng.state, true, |st| st.search_json(raw)))
}

/// Executes a glass-box search explanation against `engine`.
///
/// # Safety
/// `engine` must be a valid pointer from `urim_engine_new`; `input_json` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_engine_explain(
    engine: *mut UrimEngine,
    input_json: *const c_char,
) -> *mut c_char {
    if engine.is_null() {
        return string_to_cptr(json_err("Null engine handle"));
    }
    let raw = match unsafe { cstr_to_str(input_json) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(json_err(e)),
    };
    let eng = unsafe { &*engine };
    string_to_cptr(with_mutex(&eng.state, false, |st| st.explain_json(raw)))
}

/// Returns status and metadata JSON for `engine`.
///
/// # Safety
/// `engine` must be a valid pointer from `urim_engine_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_engine_info(engine: *mut UrimEngine) -> *mut c_char {
    if engine.is_null() {
        return string_to_cptr(json_err("Null engine handle"));
    }
    let eng = unsafe { &*engine };
    string_to_cptr(with_mutex(&eng.state, false, |st| st.info_json()))
}

// ---------------------------------------------------------------------------
// Legacy Process-Singleton Convenience Functions (Prefer `urim_engine_*` Handles)
// ---------------------------------------------------------------------------

/// # Safety
/// `bundle_utf8` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_load_bundle(bundle_utf8: *const c_char) -> *mut c_char {
    let raw = match unsafe { cstr_to_str(bundle_utf8) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(json_err(e)),
    };
    string_to_cptr(with_mutex(global_lock(), false, |st| st.load_bundle_json(raw)))
}

/// # Safety
/// `tsv_utf8` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_load_corpus(tsv_utf8: *const c_char) -> *mut c_char {
    let raw = match unsafe { cstr_to_str(tsv_utf8) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(json_err(e)),
    };
    string_to_cptr(with_mutex(global_lock(), false, |st| st.load_corpus_tsv(raw)))
}

/// # Safety
/// `pack_json` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_load_pack(pack_json: *const c_char) -> *mut c_char {
    let raw = match unsafe { cstr_to_str(pack_json) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(json_err(e)),
    };
    string_to_cptr(with_mutex(global_lock(), false, |st| st.load_pack_json(raw)))
}

/// # Safety
/// `input_json` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_search(input_json: *const c_char) -> *mut c_char {
    let raw = match unsafe { cstr_to_str(input_json) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(search_error_json(e)),
    };
    string_to_cptr(with_mutex(global_lock(), true, |st| st.search_json(raw)))
}

/// # Safety
/// `input_json` must be null or NUL-terminated UTF-8.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_explain(input_json: *const c_char) -> *mut c_char {
    let raw = match unsafe { cstr_to_str(input_json) } {
        Ok(s) => s,
        Err(e) => return string_to_cptr(json_err(e)),
    };
    string_to_cptr(with_mutex(global_lock(), false, |st| st.explain_json(raw)))
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_info() -> *mut c_char {
    string_to_cptr(with_mutex(global_lock(), false, |st| st.info_json()))
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_books() -> *mut c_char {
    string_to_cptr(books_catalog_json())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn take_cstr(ptr: *mut c_char) -> String {
        assert!(!ptr.is_null());
        let s = unsafe { CStr::from_ptr(ptr) }.to_str().unwrap().to_string();
        unsafe { urim_free_string(ptr) };
        s
    }

    #[test]
    fn opaque_handles_isolate_independent_instances() {
        let e1 = urim_engine_new();
        let e2 = urim_engine_new();
        assert!(!e1.is_null() && !e2.is_null());

        let tsv1 = CString::new("JHN.3.16\tFor God so loved the world that He gave His one and only Son.\n").unwrap();
        let tsv2 = CString::new("PSA.23.1\tThe LORD is my shepherd; I shall not want.\n").unwrap();

        let l1 = take_cstr(unsafe { urim_engine_load_corpus(e1, tsv1.as_ptr()) });
        let l2 = take_cstr(unsafe { urim_engine_load_corpus(e2, tsv2.as_ptr()) });
        assert!(l1.contains("\"verseCount\":1") && l2.contains("\"verseCount\":1"));

        let q1 = CString::new(r#"{"query":"loved the world","limit":3}"#).unwrap();
        let q2 = CString::new(r#"{"query":"shepherd","limit":3}"#).unwrap();
        let r1 = take_cstr(unsafe { urim_engine_search(e1, q1.as_ptr()) });
        let r2 = take_cstr(unsafe { urim_engine_search(e2, q2.as_ptr()) });
        assert!(r1.contains("\"JHN.3.16\"") && !r1.contains("\"PSA.23.1\""));
        assert!(r2.contains("\"PSA.23.1\"") && !r2.contains("\"JHN.3.16\""));

        // Invalid UTF-8 returns structured error rather than empty success
        let bad_utf8: [c_char; 3] = [-1, -2, 0];
        let err = take_cstr(unsafe { urim_engine_search(e1, bad_utf8.as_ptr()) });
        assert!(err.contains("\"ok\":false") && err.contains("UTF-8"));

        unsafe {
            urim_engine_free(e1);
            urim_engine_free(e2);
        }
    }

    #[test]
    fn legacy_singleton_books_and_corpus_roundtrip() {
        let books = take_cstr(urim_books());
        assert!(books.contains("\"GEN\"") && books.contains("\"REV\""));

        let tsv = CString::new("JHN.3.16\tFor God so loved the world that He gave His one and only Son.\n").unwrap();
        let loaded = take_cstr(unsafe { urim_load_corpus(tsv.as_ptr()) });
        assert!(loaded.contains("\"verseCount\":1"));

        let q = CString::new(r#"{"query":"god loved the world","limit":3}"#).unwrap();
        let res = take_cstr(unsafe { urim_search(q.as_ptr()) });
        assert!(res.contains("\"JHN.3.16\""));
    }
}
