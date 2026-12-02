//! Node freeing, wrapper and pin release, external memory reporting and finalization.

use napi::bindgen_prelude::Result;
use napi::Env;
use napi_derive::napi;

use crate::napi_helpers::decode_node_id;

use super::document::NativeDocument;

impl NativeDocument {
    /// Frees removed subtrees nothing holds (`document/lifetime.rs`), at the start of the
    /// calls that create nodes, so the new ones can take their slots. Between N-API calls
    /// no native algorithm is midway through moving a node.
    pub(super) fn reclaim_detached(&mut self, env: &Env) {
        self.free_detached();
        self.report_external_memory(env);
    }

    pub(super) fn free_detached(&mut self) {
        if !self.store.has_detached_roots() {
            return;
        }
        // Removed nodes wait for the flush that still reads their style entries.
        #[cfg(feature = "stylo")]
        if self
            .stylo
            .as_ref()
            .is_some_and(|engine| engine.needs_removed_entries(&self.store))
        {
            return;
        }
        if self.store.reclaim_detached() == 0 {
            return;
        }
        let freed = self.store.take_freed_slots();
        #[cfg(feature = "stylo")]
        if let Some(engine) = self.stylo.as_mut() {
            engine.forget_slots(&freed);
        }
        #[cfg(feature = "layout")]
        if let Some(engine) = self.layout.as_mut() {
            engine.forget_slots(&freed);
        }
    }

    /// Tells V8 how much native memory the document's nodes keep, so that a store
    /// growing with nodes brings garbage collections sooner and the wrappers of removed
    /// trees are collected (and their trees freed) before the process grows: V8 sees
    /// only the wrappers otherwise. Batched to steps of `EXTERNAL_MEMORY_STEP`, so the
    /// calls that create nodes make the N-API call only when the store has grown or
    /// shrunk by that much since the last report.
    pub(super) fn report_external_memory(&mut self, env: &Env) {
        #[allow(unused_mut)]
        let mut per_node = NODE_EXTERNAL_BYTES;
        #[cfg(feature = "stylo")]
        if self.stylo.is_some() {
            per_node += STYLED_NODE_EXTERNAL_BYTES;
        }
        let estimate = self.store.live_slot_count() as i64 * per_node;
        let delta = estimate - self.external_memory;
        if delta.abs() < EXTERNAL_MEMORY_STEP {
            return;
        }
        if env.adjust_external_memory(delta).is_ok() {
            self.external_memory = estimate;
        }
    }
}

/// The native memory a live node costs on average: its record and links, its index
/// entries, and its attributes and text (measured at 265-277 B: see
/// docs/design/node-lifetime.md, "Reporting native memory to V8").
const NODE_EXTERNAL_BYTES: i64 = 280;

/// What style entries add per node once the document has a style engine (measured at
/// about 190 B per node of a styled component, text nodes included).
#[cfg(feature = "stylo")]
const STYLED_NODE_EXTERNAL_BYTES: i64 = 190;

/// How far the store's estimate must move before it is reported again (256 KB, about
/// 870 nodes).
const EXTERNAL_MEMORY_STEP: i64 = 256 * 1024;

impl napi::bindgen_prelude::ObjectFinalize for NativeDocument {
    fn finalize(self, env: Env) -> Result<()> {
        if self.external_memory != 0 {
            env.adjust_external_memory(-self.external_memory)?;
        }
        Ok(())
    }
}

#[napi]
impl NativeDocument {
    /// Lets the store free removed nodes. The runtime calls it once it can mark the nodes
    /// it holds in the link mirror (`linkChunk`), which it does from then on.
    #[napi]
    pub fn enable_node_freeing(&mut self) {
        self.store.enable_node_freeing();
    }

    /// The detached trees whose wrappers the runtime may hold weakly
    /// (`DocumentStore::detached_wrapper_trees`): for each, a count and that many ids.
    #[napi]
    pub fn detached_wrapper_trees(&mut self) -> napi::bindgen_prelude::Uint32Array {
        napi::bindgen_prelude::Uint32Array::new(self.store.detached_wrapper_trees())
    }

    /// The wrapped nodes in `nodeId`'s detached tree, or `null` when it is connected
    /// (`DocumentStore::wrapped_nodes_in_tree`).
    #[napi]
    pub fn wrapped_nodes_in_tree(
        &self,
        node_id: i64,
    ) -> Result<Option<napi::bindgen_prelude::Uint32Array>> {
        Ok(self
            .store
            .wrapped_nodes_in_tree(decode_node_id(node_id)?)
            .map(napi::bindgen_prelude::Uint32Array::new))
    }

    /// Clears the wrapper marks of nodes whose wrappers were collected, so their trees
    /// can be freed (`DocumentStore::release_wrappers`).
    #[napi]
    pub fn release_wrappers(&mut self, ids: napi::bindgen_prelude::Uint32Array) {
        self.store.release_wrappers(&ids);
    }

    /// Records the trees of nodes whose pins the runtime released, so they can be freed
    /// (`DocumentStore::release_pins`).
    #[napi]
    pub fn release_pins(&mut self, ids: napi::bindgen_prelude::Uint32Array) {
        self.store.release_pins(&ids);
    }

    /// Frees removed subtrees nothing holds now, for tests and probes; returns how many
    /// nodes were freed. Node-creating calls do this on their own.
    #[napi]
    pub fn reclaim_removed_nodes(&mut self, env: Env) -> u32 {
        let before = self.store.slot_counts().1;
        self.reclaim_detached(&env);
        (self.store.slot_counts().1 - before) as u32
    }

    /// The bytes this document has reported to V8 as external memory, for tests and
    /// probes. Node's `process.memoryUsage().external` doesn't include them.
    #[napi]
    pub fn reported_external_memory(&self) -> f64 {
        self.external_memory as f64
    }

    /// Drops the document's style and layout engines when its window closes, so their
    /// memory goes now rather than when V8 finalizes the document. The nodes stay. Style
    /// and layout reads then answer as before styles were pushed; pushing sheets again
    /// starts a new engine.
    #[napi]
    pub fn dispose_rendering(&mut self) {
        #[cfg(feature = "stylo")]
        {
            self.stylo = None;
            self.stylo_queued_sheets = Vec::new();
        }
        #[cfg(feature = "layout")]
        {
            self.layout = None;
        }
    }
}
