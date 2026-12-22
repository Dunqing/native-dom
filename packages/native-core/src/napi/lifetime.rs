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
    pub(super) fn reclaim_detached(&mut self, env: &Env) -> usize {
        let freed = self.free_detached();
        self.report_external_memory(env);
        freed
    }

    /// Frees what `DocumentStore::reclaim_detached` can and returns how many nodes went.
    pub(super) fn free_detached(&mut self) -> usize {
        if !self.store.has_detached_roots() {
            return 0;
        }
        // Removed nodes wait for the flush that still reads their style entries, up to a
        // bound: churn under one parent (`el.textContent = n`) logs one change however
        // long it runs, so the log never overflows and nothing would be freed until a
        // style read. Past the bound the next flush restyles the document instead, which
        // needs no removed entries.
        if self
            .stylo
            .as_ref()
            .is_some_and(|engine| engine.needs_removed_entries(&self.store))
        {
            if self.store.detached_root_count() < MAX_ROOTS_KEPT_FOR_STYLE {
                return 0;
            }
            self.store.style_log.overflow();
        }
        let arena_len = self.store.arena_len();
        let freed_count = self.store.reclaim_detached();
        if freed_count == 0 {
            return 0;
        }
        let freed = self.store.take_freed_slots();
        if let Some(engine) = self.stylo.as_mut() {
            engine.forget_slots(&freed);
        }
        if let Some(engine) = self.layout.as_mut() {
            engine.forget_slots(&freed);
        }
        // The store gave back the end of its arena: most of the document was just freed
        // (emptied at the end of a test, say), so return that memory to the OS rather
        // than keep it for nodes that may never come.
        if self.store.arena_len() < arena_len {
            crate::release_freed_memory();
        }
        freed_count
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
        if self.stylo.is_some() {
            per_node += STYLED_NODE_EXTERNAL_BYTES;
        }
        // String bytes too: a removed `<pre>` with 100 KB of text costs 100 KB, which
        // the per-node average doesn't see.
        let estimate = self.store.live_slot_count() as i64 * per_node
            + self.store.free_slot_bytes() as i64
            + self.store.string_bytes() as i64;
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
/// docs/design/memory.md, "Reporting native memory to V8").
const NODE_EXTERNAL_BYTES: i64 = 280;

/// What style entries add per node once the document has a style engine (measured at
/// about 190 B per node of a styled component, text nodes included).
const STYLED_NODE_EXTERNAL_BYTES: i64 = 190;

/// Removed subtrees a pending `:has()` invalidation may keep from being freed before the
/// next style flush has to restyle the whole document instead (`free_detached`).
const MAX_ROOTS_KEPT_FOR_STYLE: usize = 4096;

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

    /// Whether the nodes' strings grew enough since the last `detachedWrapperTrees` that
    /// the runtime should sweep now (`DocumentStore::wrapper_sweep_due`).
    #[napi]
    pub fn wrapper_sweep_due(&mut self) -> bool {
        self.store.wrapper_sweep_due()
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
    pub fn release_wrappers(&mut self, env: Env, ids: napi::bindgen_prelude::Uint32Array) {
        self.store.release_wrappers(&ids);
        if self.window_closed {
            self.reclaim_detached(&env);
        }
    }

    /// Records the trees of nodes whose pins the runtime released, so they can be freed
    /// (`DocumentStore::release_pins`).
    #[napi]
    pub fn release_pins(&mut self, env: Env, ids: napi::bindgen_prelude::Uint32Array) {
        self.store.release_pins(&ids);
        if self.window_closed {
            self.reclaim_detached(&env);
        }
    }

    /// Called when the document's window closes. Removed trees are otherwise freed at the
    /// start of the next node-creating call (`reclaim_detached`), and a closed window's
    /// document rarely makes another node, so what its test file rendered and removed
    /// stayed in native memory for as long as anything kept the file's context. From now
    /// on `release_wrappers` and `release_pins` free what they release at once. Frees what
    /// nothing holds now and returns how many nodes went. The nodes script still reaches
    /// stay usable, as after any reclaim. On Mantine's Jest suite the closed documents a
    /// long-lived worker still held after a forced collection held 0.8-3.9 MB on 755ab2b
    /// and 0.2-0.8 MB with this (docs/design/performance.md, "Closing a window").
    #[napi]
    pub fn free_after_close(&mut self, env: Env) -> u32 {
        self.window_closed = true;
        self.reclaim_detached(&env) as u32
    }

    /// Frees removed subtrees nothing holds now, for tests and probes; returns how many
    /// nodes were freed. Node-creating calls do this on their own.
    #[napi]
    pub fn reclaim_removed_nodes(&mut self, env: Env) -> u32 {
        self.reclaim_detached(&env) as u32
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
        self.stylo = None;
        self.stylo_queued_sheets = Vec::new();
        self.layout = None;
    }
}
