//! Measurement-only (t859): counts live Rust heap bytes over mimalloc. Never published.
use napi_derive::napi;
use std::alloc::{GlobalAlloc, Layout};
use std::sync::atomic::{AtomicI64, Ordering};

static LIVE: AtomicI64 = AtomicI64::new(0);
static PEAK: AtomicI64 = AtomicI64::new(0);

struct LiveBytes;

#[inline]
fn add(delta: i64) {
    let now = LIVE.fetch_add(delta, Ordering::Relaxed) + delta;
    if delta > 0 && now > PEAK.load(Ordering::Relaxed) {
        PEAK.store(now, Ordering::Relaxed);
    }
}

unsafe impl GlobalAlloc for LiveBytes {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let p = unsafe { mimalloc_safe::MiMalloc.alloc(layout) };
        if !p.is_null() { add(layout.size() as i64); }
        p
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        let p = unsafe { mimalloc_safe::MiMalloc.alloc_zeroed(layout) };
        if !p.is_null() { add(layout.size() as i64); }
        p
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        let p = unsafe { mimalloc_safe::MiMalloc.realloc(ptr, layout, new_size) };
        if !p.is_null() { add(new_size as i64 - layout.size() as i64); }
        p
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { mimalloc_safe::MiMalloc.dealloc(ptr, layout) };
        add(-(layout.size() as i64));
    }
}

#[global_allocator]
static ALLOCATOR: LiveBytes = LiveBytes;

/// [live, peak] Rust heap bytes requested and not freed (not counting mimalloc's own slack).
#[napi]
pub fn rust_live_bytes() -> Vec<f64> {
    vec![LIVE.load(Ordering::Relaxed) as f64, PEAK.load(Ordering::Relaxed) as f64]
}

/// mimalloc's committed bytes and RSS as it sees them ([current_commit, current_rss, peak_rss]).
#[napi]
pub fn mimalloc_process_info() -> Vec<f64> {
    unsafe extern "C" {
        fn mi_process_info(elapsed: *mut usize, user: *mut usize, sys: *mut usize, cur_rss: *mut usize,
            peak_rss: *mut usize, cur_commit: *mut usize, peak_commit: *mut usize, faults: *mut usize);
    }
    let (mut a, mut b, mut c, mut rss, mut prss, mut com, mut pcom, mut f) = (0, 0, 0, 0, 0, 0, 0, 0);
    unsafe { mi_process_info(&mut a, &mut b, &mut c, &mut rss, &mut prss, &mut com, &mut pcom, &mut f) };
    vec![com as f64, rss as f64, prss as f64, pcom as f64]
}
