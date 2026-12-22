//! `NativeDocument`, its document accessors, node metadata, live ranges, node iterators and tree traversal.

use napi::bindgen_prelude::Result;
use napi::Env;
use napi_derive::napi;

use crate::document::{BoundaryPoint, DocumentStore, IteratorPointer};
use crate::layout;
use crate::napi_helpers::{
    decode_node_id, encode_node_id, to_napi_error, JsString, NodeIdBuffer, StrArg, StrRet,
};
use crate::node::NodeKind;
use crate::parser::parse_html_document_cached;
use crate::stylo;

/// What an insertion updates: the non-empty `id` values, the non-empty `name` values the
/// window exposes and the `form` elements of the inserted subtrees, each in tree order,
/// whether they have an iframe, and the elements with HTML insertion steps in
/// shadow-including tree order (see `InsertedNodes`).
#[napi(object)]
pub struct InsertedNodes {
    pub names: Vec<String>,
    pub name_values: Vec<String>,
    pub form_ids: Vec<i64>,
    pub has_frames: bool,
    pub step_element_ids: Vec<i64>,
}

impl From<crate::document::InsertedNodes> for InsertedNodes {
    fn from(inserted: crate::document::InsertedNodes) -> Self {
        Self {
            names: inserted.names,
            name_values: inserted.name_values,
            form_ids: inserted.forms.into_iter().map(encode_node_id).collect(),
            has_frames: inserted.has_frames,
            step_element_ids: inserted
                .step_elements
                .into_iter()
                .map(encode_node_id)
                .collect(),
        }
    }
}

/// The window's named objects for one name: the first frame with that name, whose
/// window the property returns, and otherwise the matching elements in tree order.
#[napi(object)]
pub struct WindowNamedObjects {
    pub frame_id: Option<i64>,
    pub element_ids: Vec<i64>,
}

#[napi(custom_finalize)]
pub struct NativeDocument {
    pub(super) store: DocumentStore,
    /// The bytes of native memory this document has reported to V8 as external memory
    /// (`report_external_memory`).
    pub(super) external_memory: i64,
    pub(super) stylo: Option<Box<stylo::StyleEngine>>,
    /// CSSOM sheets queued by `stylo_queue_sheet` for the next `stylo_apply_*` call.
    pub(super) stylo_queued_sheets: Vec<stylo::SheetHandle>,
    /// The document timeline's time in seconds (`stylo_set_animation_time`), which a
    /// style engine created later starts from.
    pub(super) stylo_time: f64,
    /// The `stylo_time` values with the milliseconds each came from, so a time
    /// native-core reports back in milliseconds is the runtime's own.
    pub(super) stylo_times_ms: super::style::TimelineTimes,
    pub(super) layout: Option<Box<layout::LayoutEngine>>,
    /// The values `layout_box_into` writes, shared with the runtime as one `Float64Array`
    /// (`layout_geometry_buffer`), so a geometry read allocates nothing on either side.
    pub(super) geometry: std::rc::Rc<super::layout::GeometryBuffer>,
    /// The style version layout last laid out with and the store's
    /// `rendered_style_changes` then (`layout_flush`).
    pub(super) layout_style_version: Option<(f64, u64)>,
    /// Whether the document's window closed (`free_after_close`): the store then frees
    /// removed trees as soon as the runtime releases them, not at the next node-creating call.
    pub(super) window_closed: bool,
}

#[napi]
impl NativeDocument {
    #[napi(constructor)]
    pub fn new() -> Self {
        Self::from_store(DocumentStore::new())
    }

    #[napi]
    pub fn document_node(&self) -> i64 {
        encode_node_id(self.store.document_node())
    }

    #[napi]
    pub fn document_element(&self) -> i64 {
        encode_node_id(self.store.document_element())
    }

    #[napi]
    pub fn document_type(&self) -> Option<i64> {
        self.store.document_type().map(encode_node_id)
    }

    #[napi]
    pub fn head(&self) -> i64 {
        encode_node_id(self.store.head())
    }

    #[napi]
    pub fn body(&self) -> i64 {
        encode_node_id(self.store.body())
    }

    /// The root of the tree `node_id` is in (the DOM Standard's root, not the
    /// shadow-including one), found in one call instead of a parentNode walk.
    #[napi]
    pub fn root_node(&self, node_id: i64) -> Result<i64> {
        self.store
            .root_node(decode_node_id(node_id)?)
            .map(encode_node_id)
            .map_err(to_napi_error)
    }

    #[napi(ts_return_type = "string")]
    pub fn node_name(&self, node_id: i64) -> Result<StrRet> {
        let (name, uppercase) = self
            .store
            .node_name_parts(decode_node_id(node_id)?)
            .map_err(to_napi_error)?;
        Ok(StrRet::new(name, uppercase))
    }

    /// Returns the node name and writes `[nodeType, namespaceCode]` into `out`, with
    /// `elementNamespaceCode`'s codes (4 for a node that isn't an element).
    #[napi(ts_return_type = "string")]
    pub fn read_node_metadata(
        &self,
        node_id: i64,
        #[napi(ts_arg_type = "Float64Array")] mut out: NodeIdBuffer,
    ) -> Result<StrRet> {
        let id = decode_node_id(node_id)?;
        let node = self.store.node(id).map_err(to_napi_error)?;
        let namespace = match &node.kind {
            NodeKind::Element(element) => element.namespace.code(),
            _ => 4,
        };
        let slots = out.slots(0, 2)?;
        slots[0] = f64::from(self.store.node_type(id).map_err(to_napi_error)?);
        slots[1] = f64::from(namespace);
        let (name, uppercase) = self.store.node_name_parts(id).map_err(to_napi_error)?;
        Ok(StrRet::new(name, uppercase))
    }

    #[napi]
    pub fn node_type(&self, node_id: i64) -> Result<i32> {
        self.store
            .node_type(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi(ts_return_type = "string | null")]
    pub fn node_value(&self, node_id: i64) -> Result<Option<JsString>> {
        Ok(self
            .store
            .node_value(decode_node_id(node_id)?)
            .map_err(to_napi_error)?
            .map(JsString))
    }

    #[napi]
    pub fn set_node_value(
        &mut self,
        node_id: i64,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> Result<()> {
        self.store
            .set_node_value(decode_node_id(node_id)?, value)
            .map_err(to_napi_error)
    }

    /// Sets character data replacing `count` UTF-16 code units at `offset` with
    /// `added` code units, moving live range boundary points as replace data does.
    #[napi]
    pub fn replace_node_data(
        &mut self,
        node_id: i64,
        #[napi(ts_arg_type = "string")] value: StrArg,
        offset: u32,
        count: u32,
        added: u32,
    ) -> Result<()> {
        self.store
            .replace_node_data(decode_node_id(node_id)?, value, offset, count, added)
            .map_err(to_napi_error)
    }

    /// Registers a live range and returns its handle.
    #[napi]
    pub fn create_live_range(
        &mut self,
        start_node: i64,
        start_offset: u32,
        end_node: i64,
        end_offset: u32,
    ) -> Result<u32> {
        let start = BoundaryPoint {
            node: decode_node_id(start_node)?,
            offset: start_offset,
        };
        let end = BoundaryPoint {
            node: decode_node_id(end_node)?,
            offset: end_offset,
        };
        Ok(self.store.create_live_range(start, end))
    }

    #[napi]
    pub fn set_live_range(
        &mut self,
        handle: u32,
        start_node: i64,
        start_offset: u32,
        end_node: i64,
        end_offset: u32,
    ) -> Result<()> {
        let start = BoundaryPoint {
            node: decode_node_id(start_node)?,
            offset: start_offset,
        };
        let end = BoundaryPoint {
            node: decode_node_id(end_node)?,
            offset: end_offset,
        };
        self.store
            .set_live_range(handle, start, end)
            .map_err(to_napi_error)
    }

    /// The live range's boundary points as `[startNode, startOffset, endNode, endOffset]`.
    #[napi]
    pub fn live_range(&self, handle: u32) -> Result<Vec<i64>> {
        let [start, end] = self.store.live_range(handle).map_err(to_napi_error)?;
        Ok(vec![
            encode_node_id(start.node),
            start.offset as i64,
            encode_node_id(end.node),
            end.offset as i64,
        ])
    }

    #[napi]
    pub fn release_live_range(&mut self, handle: u32) {
        self.store.release_live_range(handle);
    }

    /// Handles of the live ranges with a boundary point in `root`'s subtree.
    #[napi]
    pub fn live_ranges_in_subtree(&self, root: i64) -> Result<Vec<u32>> {
        Ok(self.store.live_ranges_in_subtree(decode_node_id(root)?))
    }

    /// Registers a NodeIterator rooted at `root`, with its reference at root and the pointer before it.
    #[napi]
    pub fn create_node_iterator(&mut self, root: i64) -> Result<u32> {
        Ok(self.store.create_node_iterator(decode_node_id(root)?))
    }

    /// The iterator's reference (`which` 0) or traversal candidate (1), as `[node, pointerBefore]`.
    #[napi]
    pub fn node_iterator_pointer(&mut self, handle: u32, which: u32) -> Result<Vec<i64>> {
        let pointer = self
            .store
            .node_iterator_pointer(handle, which as usize)
            .map_err(to_napi_error)?;
        Ok(vec![encode_node_id(pointer.node), pointer.before as i64])
    }

    #[napi]
    pub fn set_node_iterator_pointer(
        &mut self,
        handle: u32,
        which: u32,
        node: i64,
        before: bool,
    ) -> Result<()> {
        let pointer = IteratorPointer {
            node: decode_node_id(node)?,
            before,
        };
        self.store
            .set_node_iterator_pointer(handle, which as usize, pointer)
            .map_err(to_napi_error)
    }

    /// One traverse step to the next node `what_to_show` shows; see `DocumentStore::node_iterator_step`.
    #[napi]
    pub fn node_iterator_step(
        &mut self,
        handle: u32,
        next: bool,
        what_to_show: u32,
        from_candidate: bool,
        accept: bool,
    ) -> Result<Option<i64>> {
        Ok(self
            .store
            .node_iterator_step(handle, next, what_to_show, from_candidate, accept)
            .map_err(to_napi_error)?
            .map(encode_node_id))
    }

    #[napi]
    pub fn accept_node_iterator_candidate(&mut self, handle: u32) -> Result<()> {
        self.store
            .accept_node_iterator_candidate(handle)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn release_node_iterator(&mut self, handle: u32) {
        self.store.release_node_iterator(handle);
    }

    /// The live range steps of splitting `node` at `offset`, once `new_node` is inserted after it.
    #[napi]
    pub fn split_text_ranges(&mut self, node: i64, new_node: i64, offset: u32) -> Result<()> {
        self.store
            .ranges_split_text(decode_node_id(node)?, decode_node_id(new_node)?, offset);
        Ok(())
    }

    /// The live range steps of normalize for `current`, merged into `node` whose data was `length` long.
    #[napi]
    pub fn merge_text_ranges(&mut self, node: i64, current: i64, length: u32) -> Result<()> {
        self.store
            .ranges_merge_text(decode_node_id(node)?, decode_node_id(current)?, length);
        Ok(())
    }

    #[napi]
    pub fn parent_node(&self, node_id: i64) -> Result<Option<i64>> {
        Ok(self
            .store
            .node(decode_node_id(node_id)?)
            .map_err(to_napi_error)?
            .parent
            .map(encode_node_id))
    }

    #[napi]
    pub fn first_child(&self, node_id: i64) -> Result<Option<i64>> {
        Ok(self
            .store
            .node(decode_node_id(node_id)?)
            .map_err(to_napi_error)?
            .first_child
            .map(encode_node_id))
    }

    #[napi]
    pub fn last_child(&self, node_id: i64) -> Result<Option<i64>> {
        Ok(self
            .store
            .node(decode_node_id(node_id)?)
            .map_err(to_napi_error)?
            .last_child
            .map(encode_node_id))
    }

    #[napi]
    pub fn next_sibling(&self, node_id: i64) -> Result<Option<i64>> {
        Ok(self
            .store
            .node(decode_node_id(node_id)?)
            .map_err(to_napi_error)?
            .next_sibling
            .map(encode_node_id))
    }

    #[napi]
    pub fn previous_sibling(&self, node_id: i64) -> Result<Option<i64>> {
        Ok(self
            .store
            .node(decode_node_id(node_id)?)
            .map_err(to_napi_error)?
            .previous_sibling
            .map(encode_node_id))
    }

    /// Mirror chunk `chunk` of the tree links (see `document/link_mirror.rs`) as a
    /// `Uint32Array` over the store's memory, or `null` where the runtime doesn't allow
    /// external buffers, so the runtime keeps asking per read. Each chunk is handed out once
    /// per document; the runtime keeps the array.
    #[napi]
    pub fn link_chunk<'env>(
        &mut self,
        env: &'env napi::Env,
        chunk: u32,
    ) -> Result<Option<napi::bindgen_prelude::Uint32ArraySlice<'env>>> {
        external_chunk(env, self.store.link_chunk(chunk as usize))
    }

    /// The runtime's held marks for nodes `chunk * 256 ..`, one bit per node, as a
    /// `Uint32Array` over the store's memory (`document/lifetime.rs`), or `null` where the
    /// runtime doesn't allow external buffers.
    #[napi]
    pub fn held_chunk<'env>(
        &mut self,
        env: &'env napi::Env,
        chunk: u32,
    ) -> Result<Option<napi::bindgen_prelude::Uint32ArraySlice<'env>>> {
        external_chunk(env, self.store.held_chunk(chunk as usize))
    }

    /// Document-wide status words (`STATUS_*`) as a `Uint32Array` over the store's memory,
    /// or `null` where the runtime doesn't allow external buffers.
    #[napi]
    pub fn status_chunk<'env>(
        &mut self,
        env: &'env napi::Env,
    ) -> Result<Option<napi::bindgen_prelude::Uint32ArraySlice<'env>>> {
        external_chunk(env, self.store.status_chunk())
    }

    #[napi]
    pub fn is_connected(&self, node_id: i64) -> Result<bool> {
        self.store
            .is_connected(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn contains(&self, ancestor_id: i64, node_id: i64) -> Result<bool> {
        self.store
            .contains(decode_node_id(ancestor_id)?, decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn host_including_contains(&self, ancestor_id: i64, node_id: i64) -> Result<bool> {
        self.store
            .host_including_contains(decode_node_id(ancestor_id)?, decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn compare_document_position(&self, node_id: i64, other_id: i64) -> Result<i32> {
        self.store
            .compare_document_position(decode_node_id(node_id)?, decode_node_id(other_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn document_order_ids(&self, root_id: i64) -> Result<Vec<i64>> {
        self.store
            .document_order(decode_node_id(root_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn ancestor_path_ids(&self, node_id: i64) -> Result<Vec<i64>> {
        self.store
            .ancestor_path(decode_node_id(node_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn document_order_ids_by_filter(
        &self,
        root_id: i64,
        what_to_show: u32,
    ) -> Result<Vec<i64>> {
        self.store
            .document_order_by_filter(decode_node_id(root_id)?, what_to_show)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn custom_element_candidate_ids(&self, root_id: i64) -> Result<Vec<i64>> {
        self.store
            .custom_element_candidates(decode_node_id(root_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn custom_element_candidate_ids_named(
        &self,
        root_id: i64,
        name: String,
    ) -> Result<Vec<i64>> {
        self.store
            .custom_element_candidates_named(decode_node_id(root_id)?, &name)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn has_custom_element_candidate(&self, root_id: i64) -> Result<bool> {
        self.store
            .has_custom_element_candidate(decode_node_id(root_id)?)
            .map_err(to_napi_error)
    }

    /// The window's named objects for `name`; `includeNameAttributes` is false when
    /// no element whose `name` the window exposes has had this one.
    #[napi]
    pub fn window_named_objects(
        &self,
        #[napi(ts_arg_type = "string")] name: StrArg,
        include_name_attributes: bool,
    ) -> Result<WindowNamedObjects> {
        let objects = self
            .store
            .window_named_objects(&name, include_name_attributes)
            .map_err(to_napi_error)?;
        Ok(WindowNamedObjects {
            frame_id: objects.frame.map(encode_node_id),
            element_ids: objects.elements.into_iter().map(encode_node_id).collect(),
        })
    }

    /// Starts recording window names that may lose their last element, for
    /// `takeLostWindowNames` (see `document/window_names.rs`).
    #[napi]
    pub fn watch_window_names(&mut self) {
        self.store.watch_window_names();
    }

    /// A one-word `Uint32Array` over the store's memory whose word is 1 while names that
    /// may be lost are recorded, or `null` where the runtime doesn't allow external
    /// buffers (the runtime then calls `takeLostWindowNames` after every mutation).
    #[napi]
    pub fn removed_window_names_flag<'env>(
        &mut self,
        env: &'env napi::Env,
    ) -> Result<Option<napi::bindgen_prelude::Uint32ArraySlice<'env>>> {
        external_chunk(env, self.store.removed_window_names_flag())
    }

    /// The ids and exposed names that no element in the document tree has any more and
    /// that one had since the last call, each once, or null when there are none.
    #[napi]
    pub fn take_lost_window_names(&mut self) -> Result<Option<Vec<String>>> {
        let names = self.store.take_lost_window_names().map_err(to_napi_error)?;
        Ok((!names.is_empty()).then(|| names.into_iter().map(String::from).collect()))
    }

    /// What inserting the children of `parentId` from `firstId` through `lastId` updates
    /// (see `InsertedNodes`; null for either end means the first or the last child), with
    /// no ids or names when `parentId` is in a shadow tree, or null when there is nothing to
    /// update or `parentId` is not connected: an insertion asks both in one call.
    #[napi]
    pub fn connected_inserted_nodes(
        &self,
        parent_id: i64,
        first_id: Option<i64>,
        last_id: Option<i64>,
    ) -> Result<Option<InsertedNodes>> {
        let parent = decode_node_id(parent_id)?;
        let first = first_id.map(decode_node_id).transpose()?;
        let last = last_id.map(decode_node_id).transpose()?;
        // A childless node without names or insertion steps, the usual insertion, answers
        // without the walk up from the parent that tells whether it is connected. A larger
        // subtree is walked only when it is connected.
        let single_childless = match first {
            Some(root) if first == last => self
                .store
                .node(root)
                .map_err(to_napi_error)?
                .first_child
                .is_none(),
            _ => false,
        };
        let mut inserted = None;
        if single_childless {
            inserted = self
                .store
                .inserted_nodes(parent, first, last)
                .map_err(to_napi_error)?;
            if inserted.is_none() {
                return Ok(None);
            }
        }
        // Only the document tree's ids and names are the window's; a shadow tree's elements
        // still take their insertion steps.
        let root = self.store.root_node(parent).map_err(to_napi_error)?;
        let in_document_tree = root == self.store.document_node();
        // From the root, the walk up through shadow hosts doesn't repeat the one to it.
        if !in_document_tree && !self.store.is_connected(root).map_err(to_napi_error)? {
            return Ok(None);
        }
        if !single_childless {
            inserted = self
                .store
                .inserted_nodes(parent, first, last)
                .map_err(to_napi_error)?;
        }
        if !in_document_tree {
            if let Some(found) = &mut inserted {
                found.names.clear();
                found.name_values.clear();
                if found.is_empty() {
                    inserted = None;
                }
            }
        }
        Ok(inserted.map(InsertedNodes::from))
    }

    #[napi]
    pub fn first_element_child(&self, node_id: i64) -> Result<Option<i64>> {
        self.store
            .first_element_child(decode_node_id(node_id)?)
            .map(|node| node.map(encode_node_id))
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn last_element_child(&self, node_id: i64) -> Result<Option<i64>> {
        self.store
            .last_element_child(decode_node_id(node_id)?)
            .map(|node| node.map(encode_node_id))
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn next_element_sibling(&self, node_id: i64) -> Result<Option<i64>> {
        self.store
            .next_element_sibling(decode_node_id(node_id)?)
            .map(|node| node.map(encode_node_id))
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn previous_element_sibling(&self, node_id: i64) -> Result<Option<i64>> {
        self.store
            .previous_element_sibling(decode_node_id(node_id)?)
            .map(|node| node.map(encode_node_id))
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn child_element_count(&self, node_id: i64) -> Result<u32> {
        self.store
            .child_element_count(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn child_nodes(&self, node_id: i64) -> Result<Vec<i64>> {
        self.store
            .children(decode_node_id(node_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn element_children(&self, node_id: i64) -> Result<Vec<i64>> {
        let mut elements = Vec::new();
        let parent = self.store.node(decode_node_id(node_id)?);
        let mut current = parent.map_err(to_napi_error)?.first_child;
        while let Some(id) = current {
            let node = self.store.node(id).map_err(to_napi_error)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                elements.push(encode_node_id(id));
            }
            current = node.next_sibling;
        }
        Ok(elements)
    }
}

#[napi]
/// `scripting` is the document's scripting flag (default true): false for a document
/// without a browsing context, such as `DOMParser`'s.
pub fn parse_html_document_native(
    env: Env,
    html: String,
    scripting: Option<bool>,
) -> Result<NativeDocument> {
    let mut document = NativeDocument::from_store(
        parse_html_document_cached(&html, scripting.unwrap_or(true)).map_err(to_napi_error)?,
    );
    document.report_external_memory(&env);
    Ok(document)
}

impl NativeDocument {
    fn from_store(store: DocumentStore) -> Self {
        Self {
            store,
            external_memory: 0,
            stylo: None,
            stylo_queued_sheets: Vec::new(),
            stylo_time: 0.0,
            stylo_times_ms: Default::default(),
            layout: None,
            geometry: Default::default(),
            layout_style_version: None,
            window_closed: false,
        }
    }
}

impl Default for NativeDocument {
    fn default() -> Self {
        Self::new()
    }
}

/// `chunk` as a `Uint32Array` over its memory, or `None` where the runtime doesn't allow
/// external buffers.
fn external_chunk(
    env: &napi::Env,
    chunk: std::sync::Arc<crate::document::LinkChunk>,
) -> Result<Option<napi::bindgen_prelude::Uint32ArraySlice<'_>>> {
    use std::{cell::Cell, rc::Rc};
    let (data, len) = (chunk.as_ptr(), chunk.len());
    let copied = Rc::new(Cell::new(false));
    let hint = (chunk, copied.clone());
    // SAFETY: `data` points to `len` u32s owned by the chunk, which the hint keeps alive
    // until the array is collected; chunks never move.
    let array = unsafe {
        napi::bindgen_prelude::Uint32ArraySlice::from_external(env, data, len, hint, |_, hint| {
            hint.1.set(true);
            drop(hint.0);
        })
    }?;
    // Without external buffers napi-rs copies the data and finalizes at once; a copy
    // would go stale.
    Ok(if copied.get() { None } else { Some(array) })
}
