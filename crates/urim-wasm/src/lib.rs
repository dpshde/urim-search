use std::alloc::{alloc as std_alloc, dealloc as std_dealloc, Layout};
use std::cell::{Cell, RefCell};
use urim_search::{books_catalog_json, parse_bundle_parts, BridgeState};

thread_local! {
    static LAST_LEN: Cell<usize> = const { Cell::new(0) };
    static BRIDGE: RefCell<BridgeState> = const { RefCell::new(BridgeState::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let Ok(layout) = Layout::from_size_align(len, 1) else {
        return std::ptr::null_mut();
    };
    unsafe { std_alloc(layout) }
}

/// # Safety
/// `ptr` must have been allocated by `alloc(len)` or returned by a `urim_*` export with length `len`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    let Ok(layout) = Layout::from_size_align(len, 1) else {
        return;
    };
    unsafe { std_dealloc(ptr, layout) }
}

#[unsafe(no_mangle)]
pub extern "C" fn last_result_len() -> usize {
    LAST_LEN.with(Cell::get)
}

unsafe fn read_input(ptr: *const u8, len: usize) -> &'static str {
    if ptr.is_null() || len == 0 {
        return "";
    }
    let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
    std::str::from_utf8(slice).unwrap_or("")
}

fn write_output_owned(s: String) -> *mut u8 {
    let boxed: Box<[u8]> = s.into_bytes().into_boxed_slice();
    let len = boxed.len();
    LAST_LEN.with(|c| c.set(len));
    if len == 0 {
        return std::ptr::null_mut();
    }
    Box::into_raw(boxed) as *mut u8
}

/// # Safety
/// `ptr` must point to `len` readable UTF-8 bytes in WASM linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_load_bundle(ptr: *const u8, len: usize) -> *mut u8 {
    let raw = unsafe { read_input(ptr, len) };
    let out = BRIDGE.with(|b| b.borrow_mut().load_bundle_json(raw));
    write_output_owned(out)
}

/// Consuming bundle loader: parses `URIM1`, frees the caller's `alloc(len)` input buffer
/// BEFORE building the WAND index (reusing the freed input hole to cut WASM peak RAM).
///
/// # Safety
/// `ptr` must have been allocated via `alloc(len)` and must NOT be passed to `dealloc` by the caller.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_load_bundle_take(ptr: *mut u8, len: usize) -> *mut u8 {
    let parsed = {
        let raw = unsafe { read_input(ptr, len) };
        parse_bundle_parts(raw)
    };
    unsafe { dealloc(ptr, len) };
    let out = match parsed {
        Ok(parts) => BRIDGE.with(|b| b.borrow_mut().load_parsed_bundle_json(parts)),
        Err(err) => {
            let mut s = String::with_capacity(err.len() + 24);
            s.push_str("{\"ok\":false,\"error\":");
            urim_search::json::push_json_escaped(&mut s, &err);
            s.push('}');
            s
        }
    };
    write_output_owned(out)
}

/// # Safety
/// `ptr` must point to `len` readable UTF-8 bytes in WASM linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_load_corpus(ptr: *const u8, len: usize) -> *mut u8 {
    let raw = unsafe { read_input(ptr, len) };
    let out = BRIDGE.with(|b| b.borrow_mut().load_corpus_tsv(raw));
    write_output_owned(out)
}

/// # Safety
/// `ptr` must point to `len` readable UTF-8 bytes in WASM linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_load_pack(ptr: *const u8, len: usize) -> *mut u8 {
    let raw = unsafe { read_input(ptr, len) };
    let out = BRIDGE.with(|b| b.borrow_mut().load_pack_json(raw));
    write_output_owned(out)
}

/// # Safety
/// `ptr` must point to `len` readable UTF-8 bytes in WASM linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_search(ptr: *const u8, len: usize) -> *mut u8 {
    let raw = unsafe { read_input(ptr, len) };
    let out = BRIDGE.with(|b| b.borrow_mut().search_json(raw));
    write_output_owned(out)
}

/// # Safety
/// `ptr` must point to `len` readable UTF-8 bytes in WASM linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn urim_explain(ptr: *const u8, len: usize) -> *mut u8 {
    let raw = unsafe { read_input(ptr, len) };
    let out = BRIDGE.with(|b| b.borrow_mut().explain_json(raw));
    write_output_owned(out)
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_info(_ptr: *const u8, _len: usize) -> *mut u8 {
    let out = BRIDGE.with(|b| b.borrow_mut().info_json());
    write_output_owned(out)
}

#[unsafe(no_mangle)]
pub extern "C" fn urim_books(_ptr: *const u8, _len: usize) -> *mut u8 {
    write_output_owned(books_catalog_json())
}
