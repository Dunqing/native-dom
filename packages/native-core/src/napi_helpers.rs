use crate::NodeId;
use napi::bindgen_prelude::{
    Error as NapiError, FromNapiValue, Result, Status, ToNapiValue, TypeName, ValidateNapiValue,
};
use napi::{sys, ValueType};
use std::{marker::PhantomData, mem::MaybeUninit, ptr};

/// A JavaScript `Float64Array` that receives node ids during one synchronous call.
///
/// Invariants that make handing out `&mut [f64]` sound:
/// - The array is borrowed only for the native call that received it. Nothing
///   keeps the pointer afterwards, and no JavaScript runs during the call, so
///   no other code can read, write, resize, or detach the memory meanwhile.
/// - Arrays over a `SharedArrayBuffer` are rejected because another thread could
///   access them concurrently; detached buffers are rejected as well.
/// - The length is read on entry; resizable buffers cannot change it before the
///   call returns.
/// - Only `[offset, offset + capacity)` is written, after a bounds check.
pub struct NodeIdBuffer<'call> {
    data: *mut f64,
    len: usize,
    _call: PhantomData<&'call mut [f64]>,
}

impl NodeIdBuffer<'_> {
    /// The slots `[offset, offset + capacity)`, or an error when they are out of bounds.
    pub(crate) fn slots(&mut self, offset: u32, capacity: u32) -> Result<&mut [f64]> {
        let start = offset as usize;
        let len = capacity as usize;
        if start.checked_add(len).is_none_or(|end| end > self.len) {
            return Err(invalid_arg_error(
                "result range is outside the Float64Array",
            ));
        }
        if len == 0 {
            return Ok(&mut []);
        }
        // SAFETY: see the type invariants; the range was checked above and the
        // data pointer of a non-empty Float64Array is non-null and aligned.
        Ok(unsafe { std::slice::from_raw_parts_mut(self.data.add(start), len) })
    }
}

impl FromNapiValue for NodeIdBuffer<'_> {
    unsafe fn from_napi_value(env: sys::napi_env, value: sys::napi_value) -> Result<Self> {
        let mut kind = 0;
        let mut len = 0;
        let mut data = ptr::null_mut();
        let mut array_buffer = ptr::null_mut();
        let mut byte_offset = 0;
        // SAFETY: plain N-API calls on the arguments of the current call.
        let status = unsafe {
            sys::napi_get_typedarray_info(
                env,
                value,
                &mut kind,
                &mut len,
                &mut data,
                &mut array_buffer,
                &mut byte_offset,
            )
        };
        if status != sys::Status::napi_ok || kind != sys::TypedarrayType::float64_array {
            return Err(invalid_arg_error("expected a Float64Array"));
        }

        let mut is_array_buffer = false;
        let mut is_detached = false;
        // SAFETY: `array_buffer` was returned for `value` above.
        let status = unsafe {
            sys::napi_is_arraybuffer(env, array_buffer, &mut is_array_buffer)
                == sys::Status::napi_ok
                && sys::napi_is_detached_arraybuffer(env, array_buffer, &mut is_detached)
                    == sys::Status::napi_ok
        };
        if !status || !is_array_buffer {
            // `napi_is_arraybuffer` is false for a SharedArrayBuffer.
            return Err(invalid_arg_error(
                "result arrays must use a non-shared ArrayBuffer",
            ));
        }
        if is_detached || (len > 0 && data.is_null()) {
            return Err(invalid_arg_error("result array buffer is detached"));
        }
        Ok(Self {
            data: data.cast(),
            len,
            _call: PhantomData,
        })
    }
}

impl TypeName for NodeIdBuffer<'_> {
    fn type_name() -> &'static str {
        "Float64Array"
    }

    fn value_type() -> ValueType {
        ValueType::Object
    }
}

impl ValidateNapiValue for NodeIdBuffer<'_> {}

pub(crate) fn encode_node_id(id: NodeId) -> i64 {
    id.to_js_number() as i64
}

pub(crate) fn decode_node_id(value: i64) -> Result<NodeId> {
    if value < 0 {
        return Err(NapiError::new(
            Status::InvalidArg,
            "node id must be non-negative",
        ));
    }
    Ok(NodeId::from_js_number(value as u64))
}

pub(crate) fn to_napi_error(error: impl std::fmt::Display) -> NapiError {
    NapiError::new(Status::GenericFailure, error.to_string())
}

pub(crate) fn invalid_arg_error(message: impl Into<String>) -> NapiError {
    NapiError::new(Status::InvalidArg, message.into())
}

/// Bytes a [`StrArg`] holds without a heap allocation. Most attribute names and values,
/// tag names and CSS property names fit.
const STR_ARG_INLINE: usize = 256;

/// A JavaScript string argument copied into a stack buffer, or onto the heap when its UTF-8
/// form is longer than the buffer. `String` arguments always allocate (and read the string
/// twice: once for its length); this reads a short string with one N-API call and no
/// allocation. Lone surrogates become U+FFFD, as with `String`.
///
/// The buffer is left uninitialized: zeroing its 256 bytes on every argument cost 5-20 ns
/// per string argument (about 5% of a one-string call), and N-API writes the bytes read.
pub struct StrArg {
    inline: MaybeUninit<[u8; STR_ARG_INLINE]>,
    len: usize,
    heap: Option<String>,
}

impl StrArg {
    pub(crate) fn as_str(&self) -> &str {
        match &self.heap {
            Some(heap) => heap,
            // SAFETY: N-API wrote `len` bytes of UTF-8 into the start of `inline`.
            None => unsafe {
                std::str::from_utf8_unchecked(std::slice::from_raw_parts(
                    self.inline.as_ptr().cast::<u8>(),
                    self.len,
                ))
            },
        }
    }
}

impl std::ops::Deref for StrArg {
    type Target = str;

    fn deref(&self) -> &str {
        self.as_str()
    }
}

impl AsRef<str> for StrArg {
    fn as_ref(&self) -> &str {
        self.as_str()
    }
}

impl FromNapiValue for StrArg {
    unsafe fn from_napi_value(env: sys::napi_env, value: sys::napi_value) -> Result<Self> {
        let mut arg = Self {
            inline: MaybeUninit::uninit(),
            len: 0,
            heap: None,
        };
        let mut written = 0;
        // SAFETY: the buffer holds `STR_ARG_INLINE` bytes, including the terminating NUL
        // N-API writes.
        let status = unsafe {
            sys::napi_get_value_string_utf8(
                env,
                value,
                arg.inline.as_mut_ptr().cast(),
                STR_ARG_INLINE,
                &mut written,
            )
        };
        if status != sys::Status::napi_ok {
            return Err(invalid_arg_error("expected a string"));
        }
        // N-API stops before a character that doesn't fit, so with room for one more
        // character (4 bytes) left, the whole string was read.
        if written + 4 < STR_ARG_INLINE {
            arg.len = written;
            return Ok(arg);
        }
        // SAFETY: `value` was just read as a string.
        arg.heap = Some(unsafe { read_long_string(env, value) }?);
        Ok(arg)
    }
}

/// Reads a string too long for [`StrArg`]'s buffer with one copy. `String`'s conversion
/// asks for the UTF-8 length (a pass over the string), zeroes a buffer of that size and
/// copies; the UTF-16 length is known without a pass, and each UTF-16 unit takes at most
/// three UTF-8 bytes, so a buffer of that bound takes the whole string in one call.
///
/// # Safety
///
/// `env` and `value` must be the arguments of the current N-API call, `value` a string.
unsafe fn read_long_string(env: sys::napi_env, value: sys::napi_value) -> Result<String> {
    let mut units = 0;
    // SAFETY: a null buffer asks only for the length, in UTF-16 units.
    let status =
        unsafe { sys::napi_get_value_string_utf16(env, value, ptr::null_mut(), 0, &mut units) };
    if status != sys::Status::napi_ok {
        return Err(invalid_arg_error("expected a string"));
    }
    // Room for the terminating NUL N-API writes.
    let capacity = units * 3 + 1;
    let mut bytes = Vec::<u8>::with_capacity(capacity);
    let mut written = 0;
    // SAFETY: the buffer has `capacity` bytes of spare room, which N-API writes into.
    let status = unsafe {
        sys::napi_get_value_string_utf8(
            env,
            value,
            bytes.as_mut_ptr().cast(),
            capacity,
            &mut written,
        )
    };
    if status != sys::Status::napi_ok {
        return Err(invalid_arg_error("expected a string"));
    }
    debug_assert!(written < capacity);
    // SAFETY: N-API wrote `written` bytes of UTF-8 (lone surrogates as U+FFFD, three bytes
    // for one unit, within the bound) before the NUL.
    unsafe {
        bytes.set_len(written);
        Ok(String::from_utf8_unchecked(bytes))
    }
}

impl TypeName for StrArg {
    fn type_name() -> &'static str {
        "String"
    }

    fn value_type() -> ValueType {
        ValueType::String
    }
}

impl ValidateNapiValue for StrArg {}

/// Bytes a [`StrRet`] holds without a heap allocation.
const STR_RET_INLINE: usize = 64;

/// A string result built in a stack buffer, such as an uppercased tag name, returned to
/// JavaScript without a Rust heap allocation when it fits.
pub struct StrRet {
    inline: [u8; STR_RET_INLINE],
    len: usize,
    heap: Option<String>,
}

impl StrRet {
    /// `value`, uppercased in ASCII when `uppercase` is set (as `str::to_ascii_uppercase`),
    /// without allocating when it fits.
    pub(crate) fn new(value: &str, uppercase: bool) -> Self {
        let mut ret = Self {
            inline: [0; STR_RET_INLINE],
            len: value.len(),
            heap: None,
        };
        match ret.inline.get_mut(..value.len()) {
            Some(slot) => {
                slot.copy_from_slice(value.as_bytes());
                if uppercase {
                    slot.make_ascii_uppercase();
                }
            }
            None if uppercase => ret.heap = Some(value.to_ascii_uppercase()),
            None => ret.heap = Some(value.to_owned()),
        }
        ret
    }

    pub(crate) fn as_str(&self) -> &str {
        match &self.heap {
            Some(heap) => heap,
            // SAFETY: `inline[..len]` is a copy of a `str`, possibly ASCII-uppercased,
            // which leaves it UTF-8 because ASCII case mapping changes no other bytes.
            None => unsafe { std::str::from_utf8_unchecked(&self.inline[..self.len]) },
        }
    }
}

impl ToNapiValue for StrRet {
    unsafe fn to_napi_value(env: sys::napi_env, value: Self) -> Result<sys::napi_value> {
        // SAFETY: `env` is the current call's.
        unsafe { create_js_string(env, value.as_str()) }
    }
}

impl TypeName for StrRet {
    fn type_name() -> &'static str {
        "String"
    }

    fn value_type() -> ValueType {
        ValueType::String
    }
}

/// Makes a JavaScript string from `value`: with `napi_create_string_latin1` when it is ASCII,
/// which copies the bytes, and otherwise with `napi_create_string_utf8`, which decodes
/// them. ASCII text (names, most attribute values and serialized markup) then skips V8's
/// UTF-8 decoder, 9-19 ns less per string on Node 22, 24 and 26.
///
/// # Safety
///
/// `env` must be the environment of the current N-API call.
pub(crate) unsafe fn create_js_string(env: sys::napi_env, value: &str) -> Result<sys::napi_value> {
    let mut result = ptr::null_mut();
    // SAFETY: `value` is valid for `value.len()` bytes; an ASCII string is Latin-1 text
    // with the same characters.
    let status = unsafe {
        if value.is_ascii() {
            sys::napi_create_string_latin1(
                env,
                value.as_ptr().cast(),
                value.len() as isize,
                &mut result,
            )
        } else {
            sys::napi_create_string_utf8(
                env,
                value.as_ptr().cast(),
                value.len() as isize,
                &mut result,
            )
        }
    };
    if status != sys::Status::napi_ok {
        return Err(NapiError::new(
            Status::from(status),
            "failed to create a string",
        ));
    }
    Ok(result)
}

/// A borrowed string result made with [`create_js_string`]. Declare the method's
/// `ts_return_type`, which napi-rs can't derive from this type.
pub struct JsStr<'a>(pub &'a str);

impl ToNapiValue for JsStr<'_> {
    unsafe fn to_napi_value(env: sys::napi_env, value: Self) -> Result<sys::napi_value> {
        // SAFETY: `env` is the current call's.
        unsafe { create_js_string(env, value.0) }
    }
}

impl TypeName for JsStr<'_> {
    fn type_name() -> &'static str {
        "String"
    }

    fn value_type() -> ValueType {
        ValueType::String
    }
}

/// An owned string result made with [`create_js_string`]. Declare the method's
/// `ts_return_type`, which napi-rs can't derive from this type.
pub struct JsString(pub String);

impl ToNapiValue for JsString {
    unsafe fn to_napi_value(env: sys::napi_env, value: Self) -> Result<sys::napi_value> {
        // SAFETY: `env` is the current call's.
        unsafe { create_js_string(env, &value.0) }
    }
}

impl TypeName for JsString {
    fn type_name() -> &'static str {
        "String"
    }

    fn value_type() -> ValueType {
        ValueType::String
    }
}
