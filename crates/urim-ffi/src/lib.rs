use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::sync::{Mutex, OnceLock};
use urim_search::{books_catalog_json, search_error_json, BridgeState};

static STATE: OnceLock<Mutex<BridgeState>> = OnceLock::new();

fn state_lock() -> &'static Mutex<BridgeState> {
    STATE.get_or_init(|| Mutex::new(BridgeState::new()))
}

fn cstr_to_str<'a>(ptr: *const c_char) -> &'a str {
    if ptr.is_null() {
        return "";
    }
    unsafe { CStr::from_ptr(ptr) }.to_str().unwrap_or("")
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

#[unsafe(no_mangle)]
pub extern "C" fn urim_free_string(ptr: *mut c_char) {
    if ptr.is_null() {
        return;
    }
    unsafe {
        let _ = CString::from_raw(ptr);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_load_bundle(bundle_utf8: *const c_char) -> *mut c_char {
    let raw = cstr_to_str(bundle_utf8);
    let out = match state_lock().lock() {
        Ok(mut st) => st.load_bundle_json(raw),
        Err(_) => r#"{"ok":false,"error":"State lock poisoned"}"#.to_string(),
    };
    string_to_cptr(out)
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_load_corpus(tsv_utf8: *const c_char) -> *mut c_char {
    let raw = cstr_to_str(tsv_utf8);
    let out = match state_lock().lock() {
        Ok(mut st) => st.load_corpus_tsv(raw),
        Err(_) => r#"{"ok":false,"error":"State lock poisoned"}"#.to_string(),
    };
    string_to_cptr(out)
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_load_pack(pack_json: *const c_char) -> *mut c_char {
    let raw = cstr_to_str(pack_json);
    let out = match state_lock().lock() {
        Ok(mut st) => st.load_pack_json(raw),
        Err(_) => r#"{"ok":false,"error":"State lock poisoned"}"#.to_string(),
    };
    string_to_cptr(out)
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_search(input_json: *const c_char) -> *mut c_char {
    let raw = cstr_to_str(input_json);
    let out = match state_lock().lock() {
        Ok(mut st) => st.search_json(raw),
        Err(_) => search_error_json("State lock poisoned"),
    };
    string_to_cptr(out)
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_explain(input_json: *const c_char) -> *mut c_char {
    let raw = cstr_to_str(input_json);
    let out = match state_lock().lock() {
        Ok(mut st) => st.explain_json(raw),
        Err(_) => r#"{"ok":false,"error":"State lock poisoned"}"#.to_string(),
    };
    string_to_cptr(out)
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_info() -> *mut c_char {
    let out = match state_lock().lock() {
        Ok(mut st) => st.info_json(),
        Err(_) => r#"{"ok":false,"error":"State lock poisoned"}"#.to_string(),
    };
    string_to_cptr(out)
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_books() -> *mut c_char {
    string_to_cptr(books_catalog_json())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ffi_books_and_corpus_roundtrip() {
        let ptr = urim_books();
        assert!(!ptr.is_null());
        let books = unsafe { CStr::from_ptr(ptr) }.to_str().unwrap().to_string();
        urim_free_string(ptr);
        assert!(books.contains("\"GEN\"") && books.contains("\"REV\""));

        let tsv = CString::new("JHN.3.16\tFor God so loved the world that He gave His one and only Son.\n").unwrap();
        let lptr = urim_load_corpus(tsv.as_ptr());
        let loaded = unsafe { CStr::from_ptr(lptr) }.to_str().unwrap().to_string();
        urim_free_string(lptr);
        assert!(loaded.contains("\"verseCount\":1"));

        let q = CString::new(r#"{"query":"god loved the world","limit":3}"#).unwrap();
        let sptr = urim_search(q.as_ptr());
        let res = unsafe { CStr::from_ptr(sptr) }.to_str().unwrap().to_string();
        urim_free_string(sptr);
        assert!(res.contains("\"JHN.3.16\""));
    }
}
