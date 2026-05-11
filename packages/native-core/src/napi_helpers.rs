use crate::NodeId;
use napi::bindgen_prelude::{Error as NapiError, Result, Status};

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
