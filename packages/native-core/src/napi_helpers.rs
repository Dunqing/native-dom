use crate::NodeId;
use napi::bindgen_prelude::{
    Error as NapiError, FromNapiValue, Result, Status, TypeName, ValidateNapiValue,
};
use napi::{sys, ValueType};
use std::{marker::PhantomData, ptr};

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
    ((id.generation() as i64) << 32) | id.index() as i64
}

pub(crate) fn decode_node_id(value: i64) -> Result<NodeId> {
    if value < 0 {
        return Err(NapiError::new(
            Status::InvalidArg,
            "node id must be non-negative",
        ));
    }
    let index = (value & 0xffff_ffff) as usize;
    let generation = ((value >> 32) & 0xffff_ffff) as u32;
    Ok(NodeId::from_parts(index, generation))
}

pub(crate) fn to_napi_error(error: impl std::fmt::Display) -> NapiError {
    NapiError::new(Status::GenericFailure, error.to_string())
}

pub(crate) fn invalid_arg_error(message: impl Into<String>) -> NapiError {
    NapiError::new(Status::InvalidArg, message.into())
}
