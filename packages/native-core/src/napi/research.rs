//! Research only: free functions taking the document as an `External`.

use napi::bindgen_prelude::{External, Result};
use napi_derive::napi;

use crate::napi_helpers::{JsStr, StrArg};

use super::document::NativeDocument;

pub struct DocPtr(*mut NativeDocument);

#[napi(ts_return_type = "unknown")]
pub fn research_document_handle(doc: &mut NativeDocument) -> External<DocPtr> {
    External::new(DocPtr(doc as *mut NativeDocument))
}

#[napi(ts_return_type = "string | null")]
pub fn research_get_attribute(
    handle: &External<DocPtr>,
    element_id: i64,
    #[napi(ts_arg_type = "string")] name: StrArg,
) -> Result<Option<JsStr<'static>>> {
    let ptr = handle.0;
    unsafe { (*ptr).get_attribute(element_id, name) }
}

#[napi]
pub fn research_contains(handle: &External<DocPtr>, ancestor_id: i64, node_id: i64) -> Result<bool> {
    unsafe { (*handle.0).contains(ancestor_id, node_id) }
}

#[napi]
pub fn research_noop(handle: &External<DocPtr>) -> i32 {
    let _ = handle;
    0
}

#[napi]
impl NativeDocument {
    #[napi]
    pub fn research_noop_method(&self) -> i32 {
        0
    }
}
