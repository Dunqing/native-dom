//! GC hints to the calling thread's V8 isolate, as Chromium gives V8 when a frame's context
//! goes away, for @native-dom/vitest's realm mode (docs/design/realm-mode.md). Node exports V8's C++ API from its binary; the symbols are
//! looked up at run time, so a runtime without them (another engine, a changed signature)
//! gets `false` and nothing happens.

use napi::Env;
use napi_derive::napi;
#[cfg(unix)]
use std::ffi::c_char;
use std::ffi::c_void;
use std::sync::OnceLock;

#[cfg(unix)]
unsafe extern "C" {
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
}

#[cfg(all(unix, target_os = "macos"))]
const RTLD_DEFAULT: *mut c_void = -2isize as *mut c_void;
#[cfg(all(unix, not(target_os = "macos")))]
const RTLD_DEFAULT: *mut c_void = std::ptr::null_mut();

struct Api {
    get_current: Option<unsafe extern "C" fn() -> *mut c_void>,
    // v8::Isolate::MemoryPressureNotification(MemoryPressureLevel), an int-sized enum.
    memory_pressure: Option<unsafe extern "C" fn(*mut c_void, i32)>,
    // int v8::Isolate::ContextDisposedNotification(bool dependant_context).
    context_disposed: Option<unsafe extern "C" fn(*mut c_void, bool) -> i32>,
    // int v8::Isolate::ContextDisposedNotification(ContextDependants), an int-sized enum
    // class (kNoDependants 0, kSomeDependants 1): Node 24 has both, later V8 drops the bool one.
    context_disposed_enum: Option<unsafe extern "C" fn(*mut c_void, i32) -> i32>,
    // MaybeLocal<Context> v8::Object::GetCreationContext(Isolate*) (V8 12.x and later), or
    // the older GetCreationContext() (Node 22's V8 12.4 exports only this one). A Local or
    // MaybeLocal is one pointer, returned in a register.
    creation_context_isolate: Option<unsafe extern "C" fn(*mut c_void, *mut c_void) -> *mut c_void>,
    creation_context: Option<unsafe extern "C" fn(*mut c_void) -> *mut c_void>,
    // void v8::Context::Enter() / Exit().
    context_enter: Option<unsafe extern "C" fn(*mut c_void)>,
    context_exit: Option<unsafe extern "C" fn(*mut c_void)>,
}

// The names are Itanium C++ ABI manglings, which MSVC builds of Node (Windows) don't use, so
// there every lookup finds nothing and the hints do nothing.
#[cfg(unix)]
fn lookup(name: &[u8]) -> *mut c_void {
    // SAFETY: `name` is NUL-terminated; dlsym only reads it.
    unsafe { dlsym(RTLD_DEFAULT, name.as_ptr().cast()) }
}

#[cfg(not(unix))]
fn lookup(_name: &[u8]) -> *mut c_void {
    std::ptr::null_mut()
}

fn api() -> &'static Api {
    static API: OnceLock<Api> = OnceLock::new();
    API.get_or_init(|| {
        // SAFETY: each pointer is either null (None) or the named function, whose C++
        // signature the field type matches under the Itanium C++ ABI.
        unsafe {
            Api {
                get_current: std::mem::transmute::<
                    *mut c_void,
                    Option<unsafe extern "C" fn() -> *mut c_void>,
                >(lookup(b"_ZN2v87Isolate10GetCurrentEv\0")),
                memory_pressure: std::mem::transmute::<
                    *mut c_void,
                    Option<unsafe extern "C" fn(*mut c_void, i32)>,
                >(lookup(
                    b"_ZN2v87Isolate26MemoryPressureNotificationENS_19MemoryPressureLevelE\0",
                )),
                context_disposed: std::mem::transmute::<
                    *mut c_void,
                    Option<unsafe extern "C" fn(*mut c_void, bool) -> i32>,
                >(lookup(
                    b"_ZN2v87Isolate27ContextDisposedNotificationEb\0",
                )),
                context_disposed_enum: std::mem::transmute::<
                    *mut c_void,
                    Option<unsafe extern "C" fn(*mut c_void, i32) -> i32>,
                >(lookup(
                    b"_ZN2v87Isolate27ContextDisposedNotificationENS_17ContextDependantsE\0",
                )),
                creation_context_isolate: std::mem::transmute::<
                    *mut c_void,
                    Option<unsafe extern "C" fn(*mut c_void, *mut c_void) -> *mut c_void>,
                >(lookup(
                    b"_ZN2v86Object18GetCreationContextEPNS_7IsolateE\0",
                )),
                creation_context: std::mem::transmute::<
                    *mut c_void,
                    Option<unsafe extern "C" fn(*mut c_void) -> *mut c_void>,
                >(lookup(
                    b"_ZN2v86Object18GetCreationContextEv\0",
                )),
                context_enter: std::mem::transmute::<
                    *mut c_void,
                    Option<unsafe extern "C" fn(*mut c_void)>,
                >(lookup(b"_ZN2v87Context5EnterEv\0")),
                context_exit: std::mem::transmute::<
                    *mut c_void,
                    Option<unsafe extern "C" fn(*mut c_void)>,
                >(lookup(b"_ZN2v87Context4ExitEv\0")),
            }
        }
    })
}

fn report_external_memory(env: &Env, megabytes: u32) -> napi::Result<()> {
    let bytes = i64::from(megabytes) << 20;
    env.adjust_external_memory(bytes)?;
    env.adjust_external_memory(-bytes)?;
    Ok(())
}

/// Starts V8's regular incremental (concurrent) marking now, through the public N-API: an
/// external allocation large enough to pass V8's external-memory soft limit, reported and
/// taken back at once. Past that limit V8 starts incremental marking, without the
/// footprint-reducing compaction the memory-pressure hint asks for.
#[napi]
pub fn v8_start_marking(env: Env, megabytes: u32) -> napi::Result<()> {
    report_external_memory(&env, megabytes)
}

/// Runs a synchronous, footprint-reducing full GC now, through the public N-API: an external
/// allocation past V8's external-memory hard limit (the external memory low since the last GC
/// plus half the old generation's limit), reported and taken back at once. V8 then collects
/// all garbage, finished vm contexts included, before the call returns (V8 14.6
/// `Heap::HandleExternalMemoryInterrupt` and `Heap::external_memory_hard_limit`,
/// src/heap/heap.cc). The caller passes a report over half the heap limit. Measured in 6e686c6
/// (docs/design/realm-mode.md, "Effect of the hints").
#[napi]
pub fn v8_collect_garbage(env: Env, megabytes: u32) -> napi::Result<()> {
    report_external_memory(&env, megabytes)
}

/// Sends the calling thread's isolate moderate memory pressure: V8 starts an incremental,
/// concurrent marking that reduces the footprint, releasing the pages its page pool keeps.
/// Returns whether the isolate got it (false where V8's API isn't found).
#[napi]
pub fn v8_memory_pressure() -> bool {
    let api = api();
    let (Some(get_current), Some(memory_pressure)) = (api.get_current, api.memory_pressure) else {
        return false;
    };
    // SAFETY: called on a JS thread, which has an entered isolate.
    let isolate = unsafe { get_current() };
    if isolate.is_null() {
        return false;
    }
    // SAFETY: `isolate` is the calling thread's live isolate; the function matches its C++
    // signature (see `Api`). 1 is MemoryPressureLevel::kModerate.
    unsafe { memory_pressure(isolate, 1) };
    true
}

/// Tells V8 that the context `object` was created in (a finished vm context) has gone, as
/// Blink does when a frame is removed: `ContextDisposedNotification(dependant)` with that
/// context entered. V8 then empties the context's own retained-maps list, so optimized code's
/// maps no longer keep the context alive through mark-compacts and schedules its
/// context-disposal idle GC. `dependant: false` sends Blink's main-frame variant, which also
/// resets the old-generation allocation limit and wakes the memory reducer. Returns false when
/// the runtime lacks one of the V8 symbols.
#[napi]
pub fn v8_dispose_context(
    object: napi::bindgen_prelude::Object<'_>,
    dependant: Option<bool>,
) -> bool {
    use napi::JsValue;
    let dependant = dependant.unwrap_or(true);
    let api = api();
    let (Some(get_current), Some(enter), Some(exit)) =
        (api.get_current, api.context_enter, api.context_exit)
    else {
        return false;
    };
    if api.context_disposed.is_none() && api.context_disposed_enum.is_none() {
        return false;
    }
    // SAFETY: called on a JS thread, which has an entered isolate.
    let isolate = unsafe { get_current() };
    if isolate.is_null() {
        return false;
    }
    // Node-API's napi_value is a v8::Local<Value>: a pointer to a handle slot, which is also
    // what a Local<Object>'s `this` is. The callback's handle scope holds the new Local.
    let raw = object.raw().cast::<c_void>();
    // SAFETY: `raw` is a live object handle on this isolate; the functions match their C++
    // signatures (see `Api`); Enter and Exit are paired.
    unsafe {
        let context = match (api.creation_context_isolate, api.creation_context) {
            (Some(f), _) => f(raw, isolate),
            (None, Some(f)) => f(raw),
            (None, None) => return false,
        };
        if context.is_null() {
            return false;
        }
        enter(context);
        match (api.context_disposed, api.context_disposed_enum) {
            (Some(f), _) => {
                f(isolate, dependant);
            }
            (None, Some(f)) => {
                f(isolate, i32::from(dependant));
            }
            (None, None) => {}
        }
        exit(context);
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    // A test binary isn't Node: V8's symbols aren't found, which is the path a runtime without
    // them (Windows, a changed signature) takes. The hints then do nothing and say so.
    #[test]
    fn missing_v8_symbols_do_nothing() {
        let api = api();
        assert!(api.get_current.is_none());
        assert!(api.memory_pressure.is_none());
        assert!(!v8_memory_pressure());
    }
}
