//! In-process sampling profiler for performance research. Built only with the
//! `native-profiler` cargo feature, which is off by default and never part of a
//! published binding.
//!
//! It samples the whole process with `setitimer(ITIMER_PROF)` and SIGPROF
//! (pprof-rs), so it needs no `perf_event` access. When the binding loads with
//! `NATIVE_DOM_NATIVE_PROF_DIR` set, it starts sampling at
//! `NATIVE_DOM_NATIVE_PROF_HZ` (default 997) and, when the process exits through
//! `exit()` (`process.exit` included), writes `<dir>/native-<pid>.folded`:
//! one line per distinct stack, root first, frames joined by `;`, then the
//! sample count. JavaScript frames have no unwind info, so a stack stops at the
//! first JIT frame: a sample taken in JavaScript is a single unresolved frame,
//! and one taken in Rust shows the native frames up to the napi entry point.
//!
//! Do not combine it with `--cpu-prof`: V8's profiler also uses SIGPROF.

use std::fmt::Write as _;
use std::sync::Mutex;

static GUARD: Mutex<Option<pprof::ProfilerGuard<'static>>> = Mutex::new(None);
static DIR: Mutex<Option<String>> = Mutex::new(None);

extern "C" {
    fn atexit(callback: extern "C" fn()) -> i32;
}

#[napi_derive::module_init]
fn start_from_env() {
    let Ok(dir) = std::env::var("NATIVE_DOM_NATIVE_PROF_DIR") else {
        return;
    };
    let hz = std::env::var("NATIVE_DOM_NATIVE_PROF_HZ")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(997);
    let guard = match pprof::ProfilerGuardBuilder::default()
        .frequency(hz)
        // Unwinding while one of these holds a lock it needs would deadlock.
        .blocklist(&["libc", "libgcc", "pthread", "vdso"])
        .build()
    {
        Ok(guard) => guard,
        Err(error) => {
            eprintln!("native-dom native profiler: {error}");
            return;
        }
    };
    *GUARD.lock().unwrap() = Some(guard);
    *DIR.lock().unwrap() = Some(dir);
    // SAFETY: registers a plain function; Node never unloads the addon.
    unsafe { atexit(write_at_exit) };
}

extern "C" fn write_at_exit() {
    let Some(guard) = GUARD.lock().ok().and_then(|mut guard| guard.take()) else {
        return;
    };
    let Some(dir) = DIR.lock().ok().and_then(|dir| dir.clone()) else {
        return;
    };
    let report = guard.report().build();
    // Dropping the guard stops the timer before symbols are resolved and written.
    drop(guard);
    let report = match report {
        Ok(report) => report,
        Err(error) => {
            eprintln!("native-dom native profiler: {error}");
            return;
        }
    };
    let mut out = String::new();
    for (frames, count) in &report.data {
        out.push_str(&frames.thread_name);
        // Frames are leaf first, and inlined symbols innermost first.
        for frame in frames.frames.iter().rev() {
            for symbol in frame.iter().rev() {
                out.push(';');
                out.push_str(&symbol.name().replace(';', ":"));
            }
        }
        let _ = writeln!(out, " {count}");
    }
    let path = format!("{dir}/native-{}.folded", std::process::id());
    if let Err(error) = std::fs::write(&path, out) {
        eprintln!("native-dom native profiler: {path}: {error}");
    }
}
