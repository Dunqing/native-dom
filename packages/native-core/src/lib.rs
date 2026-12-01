// Must match the target dependencies on `mimalloc-safe` in Cargo.toml. Tests and the
// `alloc-counter` build install their own counting allocators instead.
#[cfg(all(
    not(any(test, feature = "alloc-counter")),
    any(
        target_os = "macos",
        all(target_os = "linux", not(target_arch = "arm"))
    )
))]
#[global_allocator]
static ALLOC: mimalloc_safe::MiMalloc = mimalloc_safe::MiMalloc;

#[cfg(all(feature = "alloc-counter", not(test)))]
mod alloc_counter;
mod document;
#[cfg(feature = "layout")]
mod layout;
mod napi_helpers;
#[cfg(all(feature = "native-profiler", unix, not(test)))]
mod native_profiler;
mod node;
mod parser;
mod query;
mod serializer;
#[cfg(feature = "stylo")]
mod stylo;

use document::{BoundaryPoint, IteratorPointer};
use napi::bindgen_prelude::{Either, Result};
use napi::Env;
use napi_derive::napi;
use napi_helpers::{
    decode_node_id, encode_node_id, invalid_arg_error, to_napi_error, NodeIdBuffer, StrArg, StrRet,
};
use std::{cell::RefCell, collections::HashMap};

pub use document::{DocumentStore, StoreError};
pub use node::{
    AttributeList, DocumentTypeData, ElementData, ElementNamespace, NodeData, NodeId, NodeKind,
};
pub use parser::{
    create_html_fragment, insert_html_fragment, parse_html_document, parse_html_document_cached,
    parse_html_fragment, replace_with_html_fragment, set_html_fragment,
};
pub use query::{
    closest, closest_with_parsed, matches_selector, matches_selector_with_parsed,
    parse_selector_list, query_selector, query_selector_all, query_selector_all_into,
    query_selector_first, NodeIdSlot, ParsedSelector, SelectorError, SelectorHandle,
    SelectorRegistry,
};
pub use serializer::{serialize_children, serialize_node, text_content};

thread_local! {
    /// Selectors compiled by `compileSelector`. Each JavaScript thread has its own
    /// registry, and every document on that thread shares it.
    static COMPILED_SELECTORS: RefCell<SelectorRegistry> =
        const { RefCell::new(SelectorRegistry::new()) };
}

/// Registers the function constraint validation uses for the `pattern` attribute on this
/// thread: `(pattern, value)` returns 0 when `value` matches, 1 when it doesn't, and 2 when
/// the pattern doesn't compile. native-core has no ECMAScript regular expressions, so the
/// runtime evaluates patterns with V8's RegExp; native-core caches each answer.
#[napi(ts_args_type = "evaluator: (pattern: string, value: string) => number")]
pub fn set_pattern_evaluator(
    env: Env,
    evaluator: napi::bindgen_prelude::Function<
        napi::bindgen_prelude::FnArgs<(String, String)>,
        u32,
    >,
) -> Result<()> {
    #[cfg(feature = "stylo")]
    return stylo::forms::set_pattern_evaluator(env, evaluator);
    #[cfg(not(feature = "stylo"))]
    {
        let _ = (env, evaluator);
        Ok(())
    }
}

/// Compiles `selector` for the current thread and returns a handle for
/// `querySelectorCompiled`, `querySelectorAllInto`, `matchesSelectorCompiled`,
/// and `closestCompiled`. Throws for the selectors `querySelector` rejects.
/// The handle stays valid until `releaseSelector`.
#[napi]
pub fn compile_selector(selector: String) -> Result<i64> {
    COMPILED_SELECTORS
        .with(|registry| registry.borrow_mut().compile(&selector))
        .map(|handle| handle.to_raw() as i64)
        .map_err(to_napi_error)
}

/// The specificity of the most specific complex selector in `selector`, per
/// Selectors Level 4, packed as `ids << 20 | classes << 10 | types` so packed
/// values compare as specificities do. Unknown pseudo-classes and
/// pseudo-elements count as such. Returns -1 when `selector` does not parse.
#[napi]
pub fn selector_specificity(selector: String) -> i64 {
    query::selector_specificity(&selector).map_or(-1, i64::from)
}

/// `CSS.supports(conditionText)` and `CSS.supports(property, value)`, as Stylo's
/// `@supports` evaluates them.
#[cfg(feature = "stylo")]
#[napi]
pub fn stylo_supports(condition_or_property: String, value: Option<String>) -> bool {
    stylo::declarations::supports(&condition_or_property, value.as_deref())
}

/// Frees a compiled selector. Returns false when the handle was not live.
#[napi]
pub fn release_selector(handle: i64) -> bool {
    u64::try_from(handle).is_ok_and(|raw| {
        COMPILED_SELECTORS
            .with(|registry| registry.borrow_mut().release(SelectorHandle::from_raw(raw)))
    })
}

/// Runs `run` with a compiled selector, borrowed without allocating.
fn with_compiled_selector<T>(
    handle: i64,
    run: impl FnOnce(&ParsedSelector) -> std::result::Result<T, SelectorError>,
) -> Result<T> {
    COMPILED_SELECTORS.with(|registry| {
        let registry = registry.borrow();
        let parsed = u64::try_from(handle)
            .ok()
            .and_then(|raw| registry.get(SelectorHandle::from_raw(raw)))
            .ok_or_else(|| invalid_arg_error("unknown selector handle"))?;
        run(parsed).map_err(to_napi_error)
    })
}

/// Parallel arrays: `names[i]` is a `name` or `id` attribute of control `node_ids[i]`.
#[napi(object)]
pub struct FormControlNames {
    pub node_ids: Vec<i64>,
    pub names: Vec<String>,
}

/// The forms above an insertion point, nearest first, and the control names the inserted
/// subtrees add to them, as parallel `node_ids` and `names` arrays.
#[napi(object)]
pub struct InsertedFormControlNames {
    pub form_ids: Vec<i64>,
    pub node_ids: Vec<i64>,
    pub names: Vec<String>,
}

/// The non-empty `id` values, the non-empty `name` values the window exposes and the
/// `form` elements of a subtree, each in tree order.
#[napi(object)]
pub struct WindowNamedProperties {
    pub names: Vec<String>,
    pub name_values: Vec<String>,
    pub form_ids: Vec<i64>,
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
    store: DocumentStore,
    /// The bytes of native memory this document has reported to V8 as external memory
    /// (`report_external_memory`).
    external_memory: i64,
    selector_cache: RefCell<HashMap<String, query::ParsedSelector>>,
    #[cfg(feature = "stylo")]
    stylo: Option<Box<stylo::StyleEngine>>,
    /// CSSOM sheets queued by `stylo_queue_sheet` for the next `stylo_apply_*` call.
    #[cfg(feature = "stylo")]
    stylo_queued_sheets: Vec<stylo::SheetHandle>,
    #[cfg(feature = "layout")]
    layout: Option<Box<layout::LayoutEngine>>,
    /// The values `layout_box_into` writes, shared with the runtime as one `Float64Array`
    /// (`layout_geometry_buffer`), so a geometry read allocates nothing on either side.
    #[cfg(feature = "layout")]
    geometry: std::rc::Rc<GeometryBuffer>,
}

impl NativeDocument {
    /// Frees removed subtrees nothing holds (`document/lifetime.rs`), at the start of the
    /// calls that create nodes, so the new ones can take their slots. Between N-API calls
    /// no native algorithm is midway through moving a node.
    fn reclaim_detached(&mut self, env: &Env) {
        self.free_detached();
        self.report_external_memory(env);
    }

    fn free_detached(&mut self) {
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
    fn report_external_memory(&mut self, env: &Env) {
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

/// The number of values in a layout box (see `NativeDocument::layout_box`).
#[cfg(feature = "layout")]
const GEOMETRY_LEN: usize = 26;

#[cfg(feature = "layout")]
type GeometryBuffer = [std::cell::Cell<f64>; GEOMETRY_LEN];

#[cfg(feature = "layout")]
fn geometry_values(g: &layout::BoxGeometry) -> [f64; GEOMETRY_LEN] {
    let flag = |b: bool| if b { 1.0 } else { 0.0 };
    [
        g.x,
        g.y,
        g.width,
        g.height,
        g.border.left,
        g.border.top,
        g.border.right,
        g.border.bottom,
        g.padding.left,
        g.padding.top,
        g.padding.right,
        g.padding.bottom,
        g.scroll_width,
        g.scroll_height,
        flag(g.position_fixed),
        g.transformed.left,
        g.transformed.top,
        g.transformed.right,
        g.transformed.bottom,
        flag(g.scroll_reversed_x),
        flag(g.scroll_reversed_y),
        g.margin.left,
        g.margin.top,
        g.margin.right,
        g.margin.bottom,
        flag(g.inline),
    ]
    .map(|v| v as f64)
}

#[cfg(feature = "layout")]
#[napi]
impl NativeDocument {
    /// The principal box of `element_id` after laying the document out (lazily: only when
    /// the document, its styles or the viewport changed since the last layout), as
    /// `[x, y, width, height, border left, top, right, bottom, padding left, top, right,
    /// bottom, scrollWidth, scrollHeight, fixed, transformed left, top, right, bottom,
    /// scroll origin reversed x, y]`,
    /// with the border box relative to the initial containing block, and the bounding box
    /// of the border box once transforms apply. Empty when the element generates no box; `null` when
    /// styles were never pushed, so the runtime keeps its fallback.
    #[napi]
    pub fn layout_box(&mut self, element_id: i64, version: f64) -> Result<Option<Vec<f64>>> {
        let id = decode_node_id(element_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let engine = self.layout.as_ref().unwrap();
        Ok(Some(
            engine
                .geometry(id)
                .map(|g| geometry_values(&g).to_vec())
                .unwrap_or_default(),
        ))
    }

    /// getComputedStyle's resolved `[left, right, top, bottom]` of a positioned element
    /// (`LayoutEngine::insets`), NaN for `auto`. Empty for a static element or one that
    /// generates no box; `null` when styles were never pushed.
    #[napi]
    pub fn layout_insets(&mut self, element_id: i64, version: f64) -> Result<Option<Vec<f64>>> {
        let id = decode_node_id(element_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let engine = self.layout.as_ref().unwrap();
        Ok(Some(
            engine
                .insets(id)
                .map(|v| v.iter().map(|&x| x as f64).collect())
                .unwrap_or_default(),
        ))
    }

    /// `layout_box` without a result array: writes the values into the document's geometry
    /// buffer (`layout_geometry_buffer`) and returns 1, or returns 0 when the element
    /// generates no box and -1 when styles were never pushed.
    #[napi]
    pub fn layout_box_into(&mut self, element_id: i64, version: f64) -> Result<i32> {
        let id = decode_node_id(element_id)?;
        if !self.layout_flush(version) {
            return Ok(-1);
        }
        let Some(g) = self.layout.as_ref().unwrap().geometry(id) else {
            return Ok(0);
        };
        for (cell, value) in self.geometry.iter().zip(geometry_values(&g)) {
            cell.set(value);
        }
        Ok(1)
    }

    /// The buffer `layout_box_into` writes, as a `Float64Array` over the document's memory,
    /// or `null` where the runtime doesn't allow external buffers (the runtime then calls
    /// `layout_box`). The runtime asks once per document and keeps the array.
    #[napi]
    pub fn layout_geometry_buffer<'env>(
        &self,
        env: &'env napi::Env,
    ) -> Result<Option<napi::bindgen_prelude::Float64ArraySlice<'env>>> {
        use std::{cell::Cell, rc::Rc};
        let buffer = self.geometry.clone();
        // Cell<f64> has f64's layout.
        let data = buffer.as_ptr() as *mut f64;
        let copied = Rc::new(Cell::new(false));
        let hint = (buffer, copied.clone());
        // SAFETY: `data` points to GEOMETRY_LEN f64s owned by the buffer, which the hint
        // keeps alive until the array is collected; the buffer never moves.
        let array = unsafe {
            napi::bindgen_prelude::Float64ArraySlice::from_external(
                env,
                data,
                GEOMETRY_LEN,
                hint,
                |_, hint| {
                    hint.1.set(true);
                    drop(hint.0);
                },
            )
        }?;
        // Without external buffers napi-rs copies the data and finalizes at once; a copy
        // would go stale.
        Ok(if copied.get() { None } else { Some(array) })
    }

    /// The border boxes of the fragments of `element_id` (one per line box an inline
    /// element spans), as `[left, top, right, bottom, ...]`.
    #[napi]
    pub fn layout_fragments(&mut self, element_id: i64, version: f64) -> Result<Option<Vec<f64>>> {
        let id = decode_node_id(element_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let engine = self.layout.as_ref().unwrap();
        Ok(Some(
            engine
                .fragments(id)
                .unwrap_or_default()
                .iter()
                .flat_map(|r| [r.left, r.top, r.right, r.bottom])
                .map(|v| v as f64)
                .collect(),
        ))
    }

    /// The document's scrollable overflow size, `[scrollWidth, scrollHeight]`.
    #[napi]
    pub fn layout_document_size(&mut self, version: f64) -> Vec<f64> {
        if !self.layout_flush(version) {
            return Vec::new();
        }
        let (w, h) = self.layout.as_ref().unwrap().document_scroll_size();
        vec![w as f64, h as f64]
    }

    /// Measures `text` in the computed font of `element_id` (for SVG text), as
    /// `[advance width, ascent, normal line height]`; `null` without styles.
    #[napi]
    pub fn layout_text_metrics(
        &mut self,
        element_id: i64,
        text: String,
        version: f64,
    ) -> Result<Option<Vec<f64>>> {
        let id = decode_node_id(element_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let Some(style) = self
            .stylo
            .as_ref()
            .and_then(|styles| styles.computed_values(&self.store, id))
        else {
            return Ok(None);
        };
        let font = layout::text::FontMetrics::from_style(&style);
        Ok(Some(vec![
            font.measure(&text) as f64,
            font.ascent as f64,
            font.normal_line_height() as f64,
        ]))
    }

    /// The elements under the client point `(x, y)`, topmost first (only the topmost
    /// unless `all`), given the document's scroll offset.
    #[napi]
    pub fn layout_hit_test(
        &mut self,
        x: f64,
        y: f64,
        scroll_x: f64,
        scroll_y: f64,
        all: bool,
        version: f64,
    ) -> Option<Vec<i64>> {
        if !self.layout_flush(version) {
            return None;
        }
        let engine = self.layout.as_ref().unwrap();
        let store = &self.store;
        Some(
            engine
                .hit_test(
                    x as f32,
                    y as f32,
                    (scroll_x as f32, scroll_y as f32),
                    all,
                    |node| store.in_inert_subtree(node),
                )
                .into_iter()
                .map(encode_node_id)
                .collect(),
        )
    }

    /// Records the viewport's (the document's) scroll offset, which sticky boxes follow.
    #[napi]
    pub fn layout_set_viewport_scroll(&mut self, x: f64, y: f64) {
        self.layout
            .get_or_insert_with(|| Box::new(layout::LayoutEngine::new()))
            .set_viewport_scroll(x as f32, y as f32);
    }

    /// Records an element's scroll offset for client rects and hit testing.
    #[napi]
    pub fn layout_set_scroll(&mut self, element_id: i64, x: f64, y: f64) -> Result<()> {
        let id = decode_node_id(element_id)?;
        self.layout
            .get_or_insert_with(|| Box::new(layout::LayoutEngine::new()))
            .set_scroll(id, x as f32, y as f32);
        Ok(())
    }

    /// `[layouts, build ms, layout ms, boxes reused, boxes built]`.
    #[napi]
    pub fn layout_stats(&self) -> Vec<f64> {
        self.layout.as_ref().map_or_else(Vec::new, |e| {
            vec![
                e.stats.layouts as f64,
                e.stats.build_ns as f64 / 1e6,
                e.stats.layout_ns as f64 / 1e6,
                e.stats.reused_boxes as f64,
                e.stats.built_boxes as f64,
            ]
        })
    }

    /// Lays the document out if needed and returns the layout generation, which stays the
    /// same while no box's geometry can have changed; null when the runtime never pushed
    /// style sheets.
    #[napi]
    pub fn layout_generation(&mut self, version: f64) -> Option<f64> {
        if !self.layout_flush(version) {
            return None;
        }
        Some(self.layout.as_ref().unwrap().generation() as f64)
    }
}

#[cfg(feature = "layout")]
impl NativeDocument {
    /// Flushes styles and layout; false when the runtime never pushed style sheets.
    fn layout_flush(&mut self, version: f64) -> bool {
        let Some(styles) = self.stylo.as_mut() else {
            return false;
        };
        styles.flush(&mut self.store, version);
        let viewport = styles.viewport();
        self.layout
            .get_or_insert_with(|| Box::new(layout::LayoutEngine::new()))
            .update(&self.store, styles, version, viewport);
        true
    }
}

#[cfg(feature = "stylo")]
#[napi]
impl NativeDocument {
    /// Queues a CSSOM sheet for the next `stylo_apply_sheets` or
    /// `stylo_apply_shadow_sheets`.
    #[napi]
    pub fn stylo_queue_sheet(&mut self, sheet: &StyloStyleSheet) {
        self.stylo_queued_sheets
            .push(stylo::sheet_handle(&sheet.inner));
    }

    /// Makes the document's author stylesheets its first `keep` current ones followed by
    /// the queued sheets.
    #[napi]
    pub fn stylo_apply_sheets(&mut self, width: u32, height: u32, keep: u32) {
        let sheets = std::mem::take(&mut self.stylo_queued_sheets);
        self.stylo_engine(width, height)
            .set_author_stylesheets(sheets, keep as usize);
    }

    /// Makes the queued sheets the stylesheets of shadow root `root_id`.
    #[napi]
    pub fn stylo_apply_shadow_sheets(&mut self, root_id: i64) -> Result<()> {
        let root = decode_node_id(root_id)?;
        let sheets = std::mem::take(&mut self.stylo_queued_sheets);
        if let Some(engine) = self.stylo.as_mut() {
            engine.set_shadow_stylesheets(root, sheets);
        }
        Ok(())
    }

    /// Sets the document timeline's time, in milliseconds, that CSS animations and
    /// transitions run on. The next computed-style read or animation tick applies it.
    #[napi]
    pub fn stylo_set_animation_time(&mut self, time: f64) {
        if let Some(engine) = self.stylo.as_mut() {
            engine.set_time(time / 1000.0);
        }
    }

    /// Restyles for the current animation time and returns the CSS animation and
    /// transition events found since the last tick, as `[type, element id, animation
    /// name or property, elapsed seconds, pseudo-element, ...]`.
    #[napi]
    pub fn stylo_tick_animations(&mut self) -> Vec<String> {
        let Some(engine) = self.stylo.as_mut() else {
            return Vec::new();
        };
        engine.flush(&mut self.store, 0.0);
        let mut out = Vec::new();
        for event in engine.take_animation_events() {
            out.push(event.kind.event_type().to_owned());
            out.push(encode_node_id(event.target).to_string());
            out.push(event.name);
            // Stylo times are f32: print the f32 so 0.2 stays 0.2.
            out.push((event.elapsed as f32).to_string());
            out.push(
                event
                    .pseudo
                    .map(|pseudo| cssparser::ToCss::to_css_string(&pseudo))
                    .unwrap_or_default(),
            );
        }
        out
    }

    /// Registers Web Animations effect `id`: its easing, its composite operation, and
    /// its keyframes as `[computed offset, easing, composite, declarations, ...]`.
    /// Returns false when the easing does not parse.
    #[napi]
    pub fn stylo_set_web_effect(
        &mut self,
        id: u32,
        easing: String,
        composite: String,
        keyframes: Vec<String>,
    ) -> bool {
        let Some(engine) = self.stylo.as_mut() else {
            return false;
        };
        let keyframes = keyframes
            .chunks_exact(4)
            .map(|k| {
                (
                    k[0].parse().unwrap_or(0.0),
                    k[1].clone(),
                    k[2].clone(),
                    k[3].clone(),
                )
            })
            .collect();
        engine.set_web_effect(id, &easing, &composite, keyframes)
    }

    /// Sets the Web Animations effects in effect, in composite order, as `[element id,
    /// effect id, directed progress, before phase (0 or 1), ...]`, forgetting the
    /// registered effects not among them. Returns 0 when nothing changed, 1 when
    /// something did, and 2 when an effect is not registered (nothing changes then).
    #[napi]
    pub fn stylo_set_web_animations(&mut self, effects: Vec<f64>) -> Result<u32> {
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(0);
        };
        let mut active = Vec::with_capacity(effects.len() / 4);
        for e in effects.chunks_exact(4) {
            active.push(stylo::ActiveEffect {
                target: decode_node_id(e[0] as i64)?,
                effect: e[1] as u32,
                progress: e[2],
                before: e[3] != 0.0,
            });
        }
        Ok(engine.set_web_animations(active))
    }

    /// Whether CSS animations or transitions are running or waiting to start.
    #[napi]
    pub fn stylo_animating(&self) -> bool {
        self.stylo.as_ref().is_some_and(|engine| engine.animating())
    }

    /// Whether animation frames are needed to fire CSS animation or transition events.
    #[napi]
    pub fn stylo_needs_animation_ticks(&self) -> bool {
        self.stylo
            .as_ref()
            .is_some_and(|engine| engine.needs_ticks())
    }

    /// Whether a style change may start a CSS animation or transition.
    #[napi]
    pub fn stylo_may_animate(&self) -> bool {
        self.stylo
            .as_ref()
            .is_some_and(|engine| engine.may_animate())
    }

    /// Restyles for the current animation time and lists the CSS animations and
    /// transitions of connected elements, as `[kind ("animation" or "transition"),
    /// element id, pseudo-element, name or property, creation time, delay, duration,
    /// iterations ("Infinity" for infinite), direction, fill, state ("running",
    /// "paused" or "finished"), paused local time, ...]`, times in milliseconds. Their
    /// events wait for the next `styloTickAnimations()`.
    #[napi]
    pub fn stylo_css_animations(&mut self) -> Vec<String> {
        let Some(engine) = self.stylo.as_mut() else {
            return Vec::new();
        };
        engine.flush(&mut self.store, 0.0);
        let mut out = Vec::new();
        for item in engine.css_animations(&self.store) {
            let (state, paused) = match item.state {
                stylo::CssAnimationState::Running => ("running", 0.0),
                stylo::CssAnimationState::Paused(time) => ("paused", time),
                stylo::CssAnimationState::Finished => ("finished", 0.0),
            };
            out.push(
                if item.transition {
                    "transition"
                } else {
                    "animation"
                }
                .to_owned(),
            );
            out.push(encode_node_id(item.target).to_string());
            out.push(
                item.pseudo
                    .map(|pseudo| cssparser::ToCss::to_css_string(&pseudo))
                    .unwrap_or_default(),
            );
            out.push(item.name);
            out.push((item.created * 1000.0).to_string());
            // Stylo keeps delays and durations as f32: go through the f32's shortest
            // form, so 0.1 s reads 100 ms.
            for time in [item.delay, item.duration] {
                let seconds: f64 = (time as f32).to_string().parse().unwrap_or(time);
                out.push((seconds * 1000.0).to_string());
            }
            out.push(if item.iterations.is_infinite() {
                "Infinity".to_owned()
            } else {
                item.iterations.to_string()
            });
            out.push(item.direction);
            out.push(item.fill);
            out.push(state.to_owned());
            out.push((paused * 1000.0).to_string());
        }
        out
    }

    /// Finishes (`finish` true) or cancels a CSS animation of `element_id` (by name)
    /// or a transition (by property and creation time in milliseconds), as
    /// `Animation.finish()` and `cancel()` do. Returns false when there is none.
    #[napi]
    pub fn stylo_control_css_animation(
        &mut self,
        element_id: i64,
        pseudo: String,
        transition: bool,
        name: String,
        created: f64,
        finish: bool,
    ) -> Result<bool> {
        let target = decode_node_id(element_id)?;
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(false);
        };
        let pseudo = if pseudo.is_empty() {
            None
        } else {
            match stylo::pseudo_element(&pseudo) {
                Some(pseudo) => Some(pseudo),
                None => return Ok(false),
            }
        };
        let control = if finish {
            stylo::CssAnimationControl::Finish
        } else {
            stylo::CssAnimationControl::Cancel
        };
        Ok(engine.control_css_animation(
            &self.store,
            target,
            pseudo,
            transition.then_some(created / 1000.0),
            &name,
            control,
        ))
    }

    /// Spike: the computed value of `property` on `element_id`, computed by Stylo after
    /// syncing with the store unless `version` was synced already. `null` means the
    /// element is not in the styled document tree, so the runtime falls back.
    #[napi]
    pub fn stylo_computed_value(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] property: StrArg,
        version: f64,
        #[napi(ts_arg_type = "string | undefined | null")] pseudo: Option<StrArg>,
    ) -> Result<Option<String>> {
        let id = decode_node_id(element_id)?;
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(None);
        };
        engine.flush(&mut self.store, version);
        Ok(match pseudo.as_deref() {
            Some(pseudo) => engine.pseudo_value(&self.store, id, pseudo, &property),
            None => engine.value(&self.store, id, &property),
        })
    }

    /// getComputedStyle's `transform` with percentages resolved against a `width` by
    /// `height` layout box (see `StyleEngine::transform_value`). `null` as for
    /// [`Self::stylo_computed_value`].
    #[napi]
    pub fn stylo_transform(
        &mut self,
        element_id: i64,
        version: f64,
        width: f64,
        height: f64,
    ) -> Result<Option<String>> {
        let id = decode_node_id(element_id)?;
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(None);
        };
        engine.flush(&mut self.store, version);
        Ok(engine.transform_value(&self.store, id, width as f32, height as f32))
    }

    /// [`Self::stylo_computed_value`] for several properties in one call: `properties`
    /// is their names separated by spaces, and the values come back in that order,
    /// separated by NUL (which CSS input never keeps: parsing replaces it with U+FFFD).
    /// One string costs less to return than an array of them.
    #[napi]
    pub fn stylo_computed_values(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] properties: StrArg,
        version: f64,
        #[napi(ts_arg_type = "string | undefined | null")] pseudo: Option<StrArg>,
    ) -> Result<Option<String>> {
        let id = decode_node_id(element_id)?;
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(None);
        };
        engine.flush(&mut self.store, version);
        let mut values = String::new();
        for (index, property) in properties.split(' ').enumerate() {
            let value = match pseudo.as_deref() {
                Some(pseudo) => engine.pseudo_value(&self.store, id, pseudo, property),
                None => engine.value(&self.store, id, property),
            };
            let Some(value) = value else {
                return Ok(None);
            };
            if index > 0 {
                values.push('\0');
            }
            values.push_str(&value);
        }
        Ok(Some(values))
    }

    /// checkVisibility()'s style checks, walking the flat tree natively (see
    /// `StyleEngine::check_visibility`). `flags`: 1 checks display (no layout boxes), 2
    /// opacity, 4 visibility.
    #[napi]
    pub fn stylo_check_visibility(
        &mut self,
        element_id: i64,
        version: f64,
        flags: u32,
    ) -> Result<bool> {
        let id = decode_node_id(element_id)?;
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(true);
        };
        engine.flush(&mut self.store, version);
        Ok(engine.check_visibility(
            &self.store,
            id,
            flags & 1 != 0,
            flags & 2 != 0,
            flags & 4 != 0,
        ))
    }

    /// Spike: every longhand of `element_id` as `[name, value, ...]`.
    #[napi]
    pub fn stylo_computed_all(
        &mut self,
        element_id: i64,
        version: f64,
        pseudo: Option<String>,
    ) -> Result<Option<Vec<String>>> {
        let id = decode_node_id(element_id)?;
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(None);
        };
        engine.flush(&mut self.store, version);
        Ok(match pseudo.as_deref() {
            Some(pseudo) => engine.pseudo_all_values(&self.store, id, pseudo),
            None => engine.all_values(&self.store, id),
        })
    }

    /// Spike: `[flushes, sync ms, traversal ms]`.
    #[napi]
    pub fn stylo_stats(&self) -> Vec<f64> {
        self.stylo.as_ref().map_or_else(Vec::new, |e| {
            vec![
                e.stats.flushes as f64,
                e.stats.sync_ns as f64 / 1e6,
                e.stats.traverse_ns as f64 / 1e6,
            ]
        })
    }
}

/// A CSSOM stylesheet held as a Stylo stylesheet. Rules are addressed by index path; see
/// `stylo::sheets`.
#[cfg(feature = "stylo")]
#[napi]
pub struct StyloStyleSheet {
    inner: stylo::sheets::CssomSheet,
}

#[cfg(feature = "stylo")]
fn mutate_code(error: stylo::sheets::MutateError) -> i32 {
    match error {
        stylo::sheets::MutateError::Syntax => -1,
        stylo::sheets::MutateError::IndexSize => -2,
        stylo::sheets::MutateError::HierarchyRequest => -3,
        stylo::sheets::MutateError::InvalidState => -4,
    }
}

#[cfg(feature = "stylo")]
#[napi]
impl StyloStyleSheet {
    #[napi(constructor)]
    pub fn new(css: String) -> Self {
        Self {
            inner: stylo::sheets::CssomSheet::new(&css),
        }
    }

    #[napi]
    pub fn replace(&mut self, css: String) {
        self.inner.replace(&css);
    }

    /// `[href, mediaText, layerName, supportsText, "1" or "0"]` of the @import rule at
    /// `path` (the last says whether its supports condition holds), with null for a
    /// missing layer or supports condition; null when it is no @import rule.
    #[napi]
    pub fn import_info(&self, path: Vec<u32>) -> Option<Vec<Option<String>>> {
        let info = self.inner.import_info(&path)?;
        let applies = if info.applies { "1" } else { "0" }.to_owned();
        Some(vec![
            Some(info.href),
            Some(info.media),
            info.layer,
            info.supports,
            Some(applies),
        ])
    }

    #[napi]
    pub fn set_import_media(&mut self, path: Vec<u32>, text: String) -> bool {
        self.inner.set_import_media(&path, &text)
    }

    /// The sheet of the @import rule at `path`, which the importing sheet cascades.
    #[napi]
    pub fn import_sheet(&self, path: Vec<u32>) -> Option<StyloStyleSheet> {
        Some(StyloStyleSheet {
            inner: self.inner.import_sheet(&path)?,
        })
    }

    /// The number of rules under `path` (top-level rules for `[]`), or -1.
    #[napi]
    pub fn rule_count(&self, path: Vec<u32>) -> i32 {
        self.inner.rule_count(&path)
    }

    #[napi]
    pub fn rule_kind(&self, path: Vec<u32>) -> String {
        self.inner.rule_kind(&path).to_owned()
    }

    /// `[kind, prelude, child rule count]` for the rule at `path`, in one call.
    #[napi]
    pub fn rule_info(&self, path: Vec<u32>) -> Vec<String> {
        vec![
            self.inner.rule_kind(&path).to_owned(),
            self.inner.rule_prelude(&path),
            self.inner.rule_count(&path).to_string(),
        ]
    }

    #[napi]
    pub fn rule_css_text(&self, path: Vec<u32>) -> String {
        self.inner.rule_css_text(&path)
    }

    #[napi]
    pub fn rule_prelude(&self, path: Vec<u32>) -> String {
        self.inner.rule_prelude(&path)
    }

    #[napi]
    pub fn set_selector_text(&mut self, path: Vec<u32>, text: String) -> bool {
        self.inner.set_selector_text(&path, &text)
    }

    /// The inserted rule's index, or -1 (SyntaxError), -2 (IndexSizeError), -3
    /// (HierarchyRequestError) or -4 (InvalidStateError).
    #[napi]
    pub fn insert_rule(&mut self, path: Vec<u32>, index: u32, text: String) -> i32 {
        match self.inner.insert_rule(&path, index, &text) {
            Ok(index) => index as i32,
            Err(error) => mutate_code(error),
        }
    }

    /// 0, or an error code as for `insert_rule`.
    #[napi]
    pub fn delete_rule(&mut self, path: Vec<u32>, index: u32) -> i32 {
        match self.inner.delete_rule(&path, index) {
            Ok(()) => 0,
            Err(error) => mutate_code(error),
        }
    }

    #[napi]
    pub fn append_keyframe(&mut self, path: Vec<u32>, text: String) -> bool {
        self.inner.append_keyframe(&path, &text)
    }

    #[napi]
    pub fn find_keyframe(&self, path: Vec<u32>, key: String) -> i32 {
        self.inner.find_keyframe(&path, &key)
    }

    #[napi]
    pub fn delete_keyframe(&mut self, path: Vec<u32>, index: u32) -> bool {
        self.inner.delete_keyframe(&path, index)
    }

    /// The declarations of the style rule or keyframe at `path`, shared with the sheet.
    #[napi]
    pub fn rule_style(&self, path: Vec<u32>) -> Option<StyloDeclarations> {
        self.inner.rule_block(&path).map(|block| StyloDeclarations {
            inner: stylo::declarations::Declarations::shared(block, self.inner.state().clone()),
        })
    }
}

/// A CSSOM declaration block (an inline style or a style rule's declarations) parsed and
/// serialized by Stylo.
#[cfg(feature = "stylo")]
#[napi]
pub struct StyloDeclarations {
    inner: stylo::declarations::Declarations,
}

#[cfg(feature = "stylo")]
#[napi]
impl StyloDeclarations {
    #[napi(constructor)]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Self {
        Self {
            inner: stylo::declarations::Declarations::new(),
        }
    }

    #[napi]
    pub fn set_css_text(&mut self, css: String) {
        self.inner.set_css_text(&css);
    }

    #[napi]
    pub fn css_text(&self) -> String {
        self.inner.css_text()
    }

    #[napi]
    pub fn get_property_value(&self, name: String) -> String {
        self.inner.property_value(&name)
    }

    #[napi]
    pub fn get_property_priority(&self, name: String) -> String {
        self.inner.property_priority(&name).to_owned()
    }

    /// Sets a non-empty value: -1 when the property or value is invalid, 0 when nothing
    /// changed, 1 when the declarations changed.
    #[napi]
    pub fn set_property(&mut self, name: String, value: String, important: bool) -> i32 {
        match self.inner.set_property(&name, &value, important) {
            stylo::declarations::SetResult::Invalid => -1,
            stylo::declarations::SetResult::Unchanged => 0,
            stylo::declarations::SetResult::Changed => 1,
        }
    }

    #[napi]
    pub fn remove_property(&mut self, name: String) -> String {
        self.inner.remove_property(&name)
    }

    /// `set_property` and, when the declarations changed, their new `css_text`, in one
    /// call for an inline style write: null when the value is invalid or changed nothing.
    #[napi]
    pub fn set_property_css_text(
        &mut self,
        #[napi(ts_arg_type = "string")] name: StrArg,
        #[napi(ts_arg_type = "string")] value: StrArg,
        important: bool,
    ) -> Option<String> {
        match self.inner.set_property(&name, &value, important) {
            stylo::declarations::SetResult::Changed => Some(self.inner.css_text()),
            _ => None,
        }
    }

    /// `remove_property` in one call for an inline style: `[removed value]` when nothing
    /// was removed, else `[removed value, new css_text]`.
    #[napi]
    pub fn remove_property_css_text(
        &mut self,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> Vec<String> {
        let length = self.inner.length();
        let previous = self.inner.remove_property(&name);
        if self.inner.length() == length {
            vec![previous]
        } else {
            vec![previous, self.inner.css_text()]
        }
    }

    #[napi]
    pub fn length(&self) -> u32 {
        self.inner.length() as u32
    }

    #[napi]
    pub fn item(&self, index: u32) -> String {
        self.inner.item(index as usize)
    }
}

#[cfg(feature = "stylo")]
impl NativeDocument {
    fn stylo_engine(&mut self, width: u32, height: u32) -> &mut stylo::StyleEngine {
        if self
            .stylo
            .as_ref()
            .is_some_and(|e| e.viewport() != (width, height))
        {
            self.stylo = None;
        }
        let store = &self.store;
        self.stylo.get_or_insert_with(|| {
            let mut engine = Box::new(stylo::StyleEngine::new(width, height));
            engine.set_page_color_scheme(store, store.page_color_scheme_dark);
            engine
        })
    }
}

#[napi]
impl NativeDocument {
    #[napi(constructor)]
    pub fn new() -> Self {
        Self {
            store: DocumentStore::new(),
            external_memory: 0,
            selector_cache: RefCell::new(HashMap::new()),
            #[cfg(feature = "stylo")]
            stylo: None,
            #[cfg(feature = "stylo")]
            stylo_queued_sheets: Vec::new(),
            #[cfg(feature = "layout")]
            layout: None,
            #[cfg(feature = "layout")]
            geometry: Default::default(),
        }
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

    /// Returns the node name and writes `[nodeType, parentId]` into `out`.
    /// A parent id of -1 denotes a node without a parent.
    #[napi(ts_return_type = "string")]
    pub fn read_node_metadata(
        &self,
        node_id: i64,
        #[napi(ts_arg_type = "Float64Array")] mut out: NodeIdBuffer,
    ) -> Result<StrRet> {
        let id = decode_node_id(node_id)?;
        let node = self.store.node(id).map_err(to_napi_error)?;
        let parent = node.parent.map_or(-1.0, |p| encode_node_id(p) as f64);
        let slots = out.slots(0, 2)?;
        slots[0] = f64::from(self.store.node_type(id).map_err(to_napi_error)?);
        slots[1] = parent;
        let (name, uppercase) = self.store.node_name_parts(id).map_err(to_napi_error)?;
        Ok(StrRet::new(name, uppercase))
    }

    #[napi]
    pub fn node_type(&self, node_id: i64) -> Result<i32> {
        self.store
            .node_type(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn node_value(&self, node_id: i64) -> Result<Option<String>> {
        self.store
            .node_value(decode_node_id(node_id)?)
            .map_err(to_napi_error)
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
        use std::{cell::Cell, rc::Rc};
        let chunk = self.store.link_chunk(chunk as usize);
        let (data, len) = (chunk.as_ptr(), chunk.len());
        let copied = Rc::new(Cell::new(false));
        let hint = (chunk, copied.clone());
        // SAFETY: `data` points to `len` u32s owned by the chunk, which the hint keeps alive
        // until the array is collected; chunks never move.
        let array = unsafe {
            napi::bindgen_prelude::Uint32ArraySlice::from_external(
                env,
                data,
                len,
                hint,
                |_, hint| {
                    hint.1.set(true);
                    drop(hint.0);
                },
            )
        }?;
        // Without external buffers napi-rs copies the data and finalizes at once; a copy
        // would go stale.
        Ok(if copied.get() { None } else { Some(array) })
    }

    /// The runtime's held marks for nodes `chunk * 1024 ..`, one bit per node, as a
    /// `Uint32Array` over the store's memory (`document/lifetime.rs`), or `null` where the
    /// runtime doesn't allow external buffers.
    #[napi]
    pub fn held_chunk<'env>(
        &mut self,
        env: &'env napi::Env,
        chunk: u32,
    ) -> Result<Option<napi::bindgen_prelude::Uint32ArraySlice<'env>>> {
        use std::{cell::Cell, rc::Rc};
        let chunk = self.store.held_chunk(chunk as usize);
        let (data, len) = (chunk.as_ptr(), chunk.len());
        let copied = Rc::new(Cell::new(false));
        let hint = (chunk, copied.clone());
        // SAFETY: `data` points to `len` u32s owned by the chunk, which the hint keeps alive
        // until the array is collected; chunks never move.
        let array = unsafe {
            napi::bindgen_prelude::Uint32ArraySlice::from_external(
                env,
                data,
                len,
                hint,
                |_, hint| {
                    hint.1.set(true);
                    drop(hint.0);
                },
            )
        }?;
        // Without external buffers napi-rs copies the data and finalizes at once; a copy
        // would go stale.
        Ok(if copied.get() { None } else { Some(array) })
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
    pub fn has_custom_element_candidate(&self, root_id: i64) -> Result<bool> {
        self.store
            .has_custom_element_candidate(decode_node_id(root_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn window_named_properties(&self, root_id: i64) -> Result<Option<WindowNamedProperties>> {
        let properties = self
            .store
            .window_named_properties(decode_node_id(root_id)?)
            .map_err(to_napi_error)?;
        Ok(
            properties.map(|(names, name_values, forms)| WindowNamedProperties {
                names,
                name_values,
                form_ids: forms.into_iter().map(encode_node_id).collect(),
            }),
        )
    }

    /// The window's named objects for `name`; `includeNameAttributes` is false when
    /// no element whose `name` the window exposes has had this one.
    #[napi]
    pub fn window_named_objects(
        &self,
        name: String,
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

    /// `windowNamedProperties(rootId)` for a subtree just inserted under
    /// `parentId`, or null when `parentId` is not connected: an insertion asks
    /// both in one call.
    #[napi]
    pub fn connected_window_named_properties(
        &self,
        parent_id: i64,
        root_id: i64,
    ) -> Result<Option<WindowNamedProperties>> {
        if !self
            .store
            .is_connected(decode_node_id(parent_id)?)
            .map_err(to_napi_error)?
        {
            return Ok(None);
        }
        self.window_named_properties(root_id)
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
        self.store
            .children(decode_node_id(node_id)?)
            .map(|nodes| {
                nodes
                    .into_iter()
                    .filter(|id| {
                        matches!(
                            self.store.node(*id).map(|node| &node.kind),
                            Ok(NodeKind::Element(_))
                        )
                    })
                    .map(encode_node_id)
                    .collect()
            })
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn is_quirks_mode(&self) -> bool {
        self.store.quirks_mode
    }

    #[napi]
    pub fn set_quirks_mode(&mut self, quirks: bool) {
        self.store.quirks_mode = quirks;
    }

    /// Sets the document's pragma-set default language, which `:lang()` matches
    /// for elements without a `lang` attribute.
    #[napi]
    pub fn set_content_language(&mut self, language: String) {
        self.store.content_language = Some(language);
    }

    /// Sets the page's color scheme from the contents of the document's
    /// `<meta name=color-scheme>` elements in tree order (the first that parses
    /// applies), and returns whether it changed.
    #[napi]
    pub fn set_page_color_scheme(&mut self, contents: Vec<String>) -> bool {
        #[cfg(feature = "stylo")]
        {
            let dark = stylo::page_color_scheme_is_dark(&contents);
            if dark == self.store.page_color_scheme_dark {
                return false;
            }
            self.store.page_color_scheme_dark = dark;
            if let Some(engine) = self.stylo.as_mut() {
                engine.set_page_color_scheme(&self.store, dark);
            }
            true
        }
        #[cfg(not(feature = "stylo"))]
        {
            let _ = contents;
            false
        }
    }

    #[napi]
    pub fn set_html_document(&mut self, is_html: bool) {
        self.store.is_html_document = is_html;
    }

    #[napi]
    pub fn set_selector_form_state(
        &mut self,
        element_id: i64,
        no_selected_option: bool,
        checked: Option<bool>,
        selected: Option<bool>,
    ) -> Result<bool> {
        self.store
            .set_selector_form_state(
                decode_node_id(element_id)?,
                document::SelectorFormState {
                    checked,
                    selected,
                    no_selected_option,
                },
            )
            .map_err(to_napi_error)
    }

    /// Mirrors an element's runtime-only state for selector matching and validation:
    /// a form control's current value when dirty, and `flags`: 1 `indeterminate`,
    /// 2 a custom validity message, 4 the user edited the value, 8 a media element
    /// is playing.
    #[napi]
    pub fn set_control_state(
        &mut self,
        element_id: i64,
        value: Option<String>,
        flags: u32,
    ) -> Result<bool> {
        self.store
            .set_control_state(
                decode_node_id(element_id)?,
                document::ControlState {
                    value,
                    indeterminate: flags & 1 != 0,
                    custom_error: flags & 2 != 0,
                    edited: flags & 4 != 0,
                    playing: flags & 8 != 0,
                },
            )
            .map_err(to_napi_error)
    }

    /// An HTML form control's ValidityState as flags: 1 valueMissing, 2 typeMismatch,
    /// 8 tooLong, 16 tooShort, 32 rangeUnderflow, 64 rangeOverflow,
    /// 4 patternMismatch, 128 stepMismatch, 512 customError. The same check `:valid` and
    /// `:invalid` use.
    #[napi]
    pub fn validity_flags(&self, element_id: i64) -> Result<u32> {
        let id = decode_node_id(element_id)?;
        self.store.node(id).map_err(to_napi_error)?;
        #[cfg(feature = "stylo")]
        return Ok(stylo::forms::validity(&self.store, id));
        #[cfg(not(feature = "stylo"))]
        Ok(0)
    }

    /// Records the document fragment `root_id` as the shadow root of `host_id`.
    #[napi]
    pub fn attach_shadow_root(&mut self, host_id: i64, root_id: i64) -> Result<()> {
        let host = decode_node_id(host_id)?;
        let root = decode_node_id(root_id)?;
        self.store
            .attach_shadow_root(host, root)
            .map_err(to_napi_error)
    }

    /// Whether the focused element matches `:focus-visible`.
    #[napi]
    pub fn set_selector_focus_visible(&mut self, visible: bool) {
        self.store.set_selector_focus_visible(visible);
    }

    /// Sets or clears a dialog's "is modal" flag (`showModal()`, `close()`),
    /// which `:modal` matches.
    #[napi]
    pub fn set_dialog_modal(&mut self, node_id: i64, modal: bool) -> Result<()> {
        self.store.set_dialog_modal(decode_node_id(node_id)?, modal);
        Ok(())
    }

    /// Whether a dialog's "is modal" flag is set. Removing it from the
    /// document clears the flag; as Chromium, removing its open attribute
    /// doesn't.
    #[napi]
    pub fn is_dialog_modal(&self, node_id: i64) -> Result<bool> {
        Ok(self.store.is_modal(decode_node_id(node_id)?))
    }

    /// Sets or clears a popover's showing state (`showPopover()`,
    /// `hidePopover()`), which `:popover-open` matches.
    #[napi]
    pub fn set_popover_open(&mut self, node_id: i64, open: bool) -> Result<()> {
        self.store.set_popover_open(decode_node_id(node_id)?, open);
        Ok(())
    }

    /// Whether a popover is showing. Removing it from the document hides it,
    /// and the auto popovers above it.
    #[napi]
    pub fn is_popover_open(&self, node_id: i64) -> Result<bool> {
        Ok(self.store.is_popover_open(decode_node_id(node_id)?))
    }

    /// The top layer, bottom first, as node ids, each negated when the entry
    /// is a modal dialog (positive for a showing popover). Empty in a document
    /// that never showed either.
    #[napi]
    pub fn top_layer(&self) -> Vec<i64> {
        self.store
            .top_layer
            .iter()
            .map(|entry| {
                let id = encode_node_id(entry.id);
                if entry.modal {
                    -id
                } else {
                    id
                }
            })
            .collect()
    }

    /// The focused node and the shadow hosts through which focus is retargeted.
    #[napi]
    pub fn set_selector_focus(&mut self, ids: Vec<i64>) -> Result<()> {
        let focus = ids.into_iter().map(decode_node_id).collect::<Result<_>>()?;
        self.store.set_selector_focus(focus);
        Ok(())
    }

    /// Sets the is value of a customized built-in element, which serialization
    /// writes as an `is` attribute when the element has none.
    #[napi]
    pub fn set_is_value(&mut self, node_id: i64, value: String) -> Result<()> {
        let id = decode_node_id(node_id)?;
        self.store.set_is_value(id, value);
        Ok(())
    }

    /// Records a custom element name defined in this document's registry, and
    /// whether its definition is form-associated (`:disabled`/`:enabled` apply).
    /// Elements created with it afterwards match `:defined`.
    #[napi]
    pub fn define_custom_element(&mut self, name: String, form_associated: Option<bool>) {
        self.store
            .define_custom_element(name, form_associated.unwrap_or(false));
    }

    /// Records that the element's custom element constructor threw, so
    /// `:defined` does not match it. Returns whether that changed.
    #[napi]
    pub fn set_custom_element_failed(&mut self, node_id: i64) -> Result<bool> {
        let id = decode_node_id(node_id)?;
        Ok(self.store.set_custom_element_failed(id))
    }

    /// Whether the node is inside a template element's contents, where
    /// custom elements are never upgraded.
    #[napi]
    pub fn is_in_template_contents(&self, node_id: i64) -> Result<bool> {
        Ok(self.store.is_in_template_contents(decode_node_id(node_id)?))
    }

    /// Mirrors the element's custom states (`ElementInternals.states`),
    /// which `:state()` matches.
    #[napi]
    pub fn set_custom_states(&mut self, node_id: i64, states: Vec<String>) -> Result<()> {
        let id = decode_node_id(node_id)?;
        self.store.set_custom_states(id, states);
        Ok(())
    }

    /// Records that a custom element constructor ran for the element, so
    /// `:defined` matches it. Returns whether that changed.
    #[napi]
    pub fn set_custom_element_defined(&mut self, node_id: i64) -> Result<bool> {
        let id = decode_node_id(node_id)?;
        Ok(self.store.set_custom_element_defined(id))
    }

    /// The element `:target` matches, or null when the URL fragment indicates none.
    #[napi]
    pub fn set_selector_target(&mut self, id: Option<i64>) -> Result<()> {
        let target = id.map(decode_node_id).transpose()?;
        self.store.set_selector_target(target);
        Ok(())
    }

    #[napi]
    pub fn create_element(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] local_name: StrArg,
    ) -> i64 {
        self.reclaim_detached(&env);
        let id = self.store.create_element(local_name.as_str());
        self.store.note_created(id);
        encode_node_id(id)
    }

    /// The namespace of element `element_id` as a code: 0 HTML, 1 SVG, 2 MathML, 3 another
    /// namespace or none, 4 not an element.
    #[napi]
    pub fn element_namespace_code(&self, element_id: i64) -> Result<u32> {
        Ok(
            match self.store.element_namespace(decode_node_id(element_id)?) {
                Ok(ElementNamespace::Html) => 0,
                Ok(ElementNamespace::Svg) => 1,
                Ok(ElementNamespace::MathMl) => 2,
                Ok(ElementNamespace::Other) => 3,
                Err(_) => 4,
            },
        )
    }

    /// Sets the namespace of an element created by `createElementNS`. Elements are
    /// HTML by default; `null` or an empty string means no namespace.
    #[napi]
    pub fn set_element_namespace(
        &mut self,
        element_id: i64,
        namespace_uri: Option<String>,
    ) -> Result<()> {
        self.store
            .set_element_namespace(
                decode_node_id(element_id)?,
                ElementNamespace::from_uri(namespace_uri.as_deref()),
            )
            .map_err(to_napi_error)
    }

    /// `createElement` and `setElementNamespace` in one call, for `createElementNS`.
    #[napi(js_name = "createElementNS")]
    pub fn create_element_ns(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] qualified_name: StrArg,
        #[napi(ts_arg_type = "string | undefined | null")] namespace_uri: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let id = self.store.create_element(qualified_name.as_str());
        self.store.note_created(id);
        let namespace = ElementNamespace::from_uri(namespace_uri.as_deref());
        if namespace != ElementNamespace::Html {
            self.store
                .set_element_namespace(id, namespace)
                .map_err(to_napi_error)?;
        }
        Ok(encode_node_id(id))
    }

    #[napi]
    pub fn create_text_node(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> i64 {
        self.reclaim_detached(&env);
        let id = self.store.create_text(value.as_str());
        self.store.note_created(id);
        encode_node_id(id)
    }

    /// A text node that is a CDATA section, for XML documents.
    #[napi(js_name = "createCDATASection")]
    pub fn create_cdata_section(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> i64 {
        self.reclaim_detached(&env);
        let id = self.store.create_cdata_section(value.as_str());
        self.store.note_created(id);
        encode_node_id(id)
    }

    #[napi]
    pub fn create_comment(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> i64 {
        self.reclaim_detached(&env);
        let id = self.store.create_comment(value.as_str());
        self.store.note_created(id);
        encode_node_id(id)
    }

    #[napi]
    pub fn create_document_type(
        &mut self,
        env: Env,
        name: String,
        public_id: String,
        system_id: String,
    ) -> i64 {
        self.reclaim_detached(&env);
        let id = self.store.create_document_type(name, public_id, system_id);
        self.store.note_created(id);
        encode_node_id(id)
    }

    #[napi]
    pub fn create_document_fragment(&mut self, env: Env) -> i64 {
        self.reclaim_detached(&env);
        let id = self.store.create_document_fragment();
        self.store.note_created(id);
        encode_node_id(id)
    }

    #[napi]
    pub fn create_html_fragment(
        &mut self,
        env: Env,
        html: String,
        context_name: String,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let id =
            create_html_fragment(&mut self.store, &html, &context_name).map_err(to_napi_error)?;
        self.store.note_created(id);
        Ok(encode_node_id(id))
    }

    #[napi]
    pub fn document_type_name(&self, node_id: i64) -> Result<String> {
        self.store
            .document_type_name(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn document_type_public_id(&self, node_id: i64) -> Result<String> {
        self.store
            .document_type_public_id(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn document_type_system_id(&self, node_id: i64) -> Result<String> {
        self.store
            .document_type_system_id(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn template_content(&self, element_id: i64) -> Result<Option<i64>> {
        self.store
            .template_content(decode_node_id(element_id)?)
            .map(|id| id.map(encode_node_id))
            .map_err(to_napi_error)
    }

    /// Appends `child_id` and returns the radios the insertion unchecks, as
    /// `radios_unchecked_by_insertion` does, in the same call.
    #[napi]
    pub fn append_child(&mut self, parent_id: i64, child_id: i64) -> Result<Option<Vec<i64>>> {
        let (parent, child) = (decode_node_id(parent_id)?, decode_node_id(child_id)?);
        self.store
            .append_child(parent, child)
            .map_err(to_napi_error)?;
        Ok(self.radios_unchecked_by(parent, Some(child), Some(child)))
    }

    #[napi]
    pub fn append_children(
        &mut self,
        parent_id: i64,
        child_ids: Vec<i64>,
    ) -> Result<Either<bool, Vec<i64>>> {
        let children = child_ids
            .into_iter()
            .map(decode_node_id)
            .collect::<Result<Vec<_>>>()?;
        let parent = decode_node_id(parent_id)?;
        let moved = self
            .store
            .append_children(parent, &children)
            .map_err(to_napi_error)?;
        Ok(self.insertion_result(moved, parent, children.first(), children.last()))
    }

    #[napi]
    pub fn append_child_with_element_init(
        &mut self,
        env: Env,
        parent_id: i64,
        child_id: i64,
        attribute_names: Vec<String>,
        attribute_values: Vec<String>,
        #[napi(ts_arg_type = "string | undefined | null")] text_content: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        if attribute_names.len() != attribute_values.len() {
            return Err(invalid_arg_error(
                "attribute name/value arrays must have the same length",
            ));
        }
        let child = self
            .store
            .append_child_with_element_init(
                decode_node_id(parent_id)?,
                decode_node_id(child_id)?,
                attribute_names.into_iter().zip(attribute_values),
                text_content.as_deref(),
            )
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn append_child_with_text_init(
        &mut self,
        env: Env,
        parent_id: i64,
        child_id: i64,
        #[napi(ts_arg_type = "string | undefined | null")] text_content: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let child = self
            .store
            .append_child_with_text_init(
                decode_node_id(parent_id)?,
                decode_node_id(child_id)?,
                text_content.as_deref(),
            )
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn append_child_with_attribute_and_text_init(
        &mut self,
        env: Env,
        parent_id: i64,
        child_id: i64,
        #[napi(ts_arg_type = "string")] attribute_name: StrArg,
        #[napi(ts_arg_type = "string")] attribute_value: StrArg,
        #[napi(ts_arg_type = "string | undefined | null")] text_content: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let child = self
            .store
            .append_child_with_element_init(
                decode_node_id(parent_id)?,
                decode_node_id(child_id)?,
                [(attribute_name, attribute_value)],
                text_content.as_deref(),
            )
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn append_text_child(
        &mut self,
        env: Env,
        parent_id: i64,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let child = self
            .store
            .append_text_child(decode_node_id(parent_id)?, value.as_str())
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn append_document_fragment(
        &mut self,
        parent_id: i64,
        fragment_id: i64,
    ) -> Result<Either<bool, Vec<i64>>> {
        let (parent, fragment) = (decode_node_id(parent_id)?, decode_node_id(fragment_id)?);
        let (first, last) = self.child_range(fragment)?;
        let moved = self
            .store
            .append_document_fragment(parent, fragment)
            .map_err(to_napi_error)?;
        Ok(self.insertion_result(moved, parent, first.as_ref(), last.as_ref()))
    }

    #[napi]
    pub fn insert_document_fragment(
        &mut self,
        parent_id: i64,
        fragment_id: i64,
        reference_id: Option<i64>,
    ) -> Result<Either<bool, Vec<i64>>> {
        let (parent, fragment) = (decode_node_id(parent_id)?, decode_node_id(fragment_id)?);
        let (first, last) = self.child_range(fragment)?;
        let moved = self
            .store
            .insert_document_fragment(
                parent,
                fragment,
                reference_id.map(decode_node_id).transpose()?,
            )
            .map_err(to_napi_error)?;
        Ok(self.insertion_result(moved, parent, first.as_ref(), last.as_ref()))
    }

    #[napi]
    pub fn insert_before(
        &mut self,
        parent_id: i64,
        child_id: i64,
        reference_id: Option<i64>,
    ) -> Result<Option<Vec<i64>>> {
        let (parent, child) = (decode_node_id(parent_id)?, decode_node_id(child_id)?);
        self.store
            .insert_before(parent, child, reference_id.map(decode_node_id).transpose()?)
            .map_err(to_napi_error)?;
        Ok(self.radios_unchecked_by(parent, Some(child), Some(child)))
    }

    #[napi]
    pub fn remove_child(&mut self, parent_id: i64, child_id: i64) -> Result<i64> {
        let child = self
            .store
            .remove_child(decode_node_id(parent_id)?, decode_node_id(child_id)?)
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn replace_child(
        &mut self,
        parent_id: i64,
        new_child_id: i64,
        old_child_id: i64,
    ) -> Result<Option<Vec<i64>>> {
        let (parent, new_child) = (decode_node_id(parent_id)?, decode_node_id(new_child_id)?);
        self.store
            .replace_child(parent, new_child, decode_node_id(old_child_id)?)
            .map_err(to_napi_error)?;
        Ok(self.radios_unchecked_by(parent, Some(new_child), Some(new_child)))
    }

    #[napi]
    pub fn replace_children(
        &mut self,
        parent_id: i64,
        child_ids: Vec<i64>,
    ) -> Result<Either<bool, Vec<i64>>> {
        let children = child_ids
            .into_iter()
            .map(decode_node_id)
            .collect::<Result<Vec<_>>>()?;
        let parent = decode_node_id(parent_id)?;
        let moved = self
            .store
            .replace_children(parent, &children)
            .map_err(to_napi_error)?;
        Ok(self.insertion_result(moved, parent, children.first(), children.last()))
    }

    #[napi]
    pub fn clone_node(&mut self, env: Env, node_id: i64, deep: bool) -> Result<i64> {
        self.reclaim_detached(&env);
        let clone = self
            .store
            .clone_node(decode_node_id(node_id)?, deep)
            .map_err(to_napi_error)?;
        self.store.note_created(clone);
        Ok(encode_node_id(clone))
    }

    #[napi]
    pub fn clear_children(&mut self, node_id: i64) -> Result<()> {
        self.store
            .clear_children(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn set_inner_html(&mut self, env: Env, node_id: i64, html: String) -> Result<()> {
        self.reclaim_detached(&env);
        let node_id = decode_node_id(node_id)?;
        let context_name = match &self.store.node(node_id).map_err(to_napi_error)?.kind {
            NodeKind::Element(element) => element.local_name.clone(),
            NodeKind::Document => html5ever::local_name!("html"),
            NodeKind::DocumentFragment => html5ever::local_name!("div"),
            _ => return Err(to_napi_error(StoreError::InvalidParent(node_id))),
        };
        set_html_fragment(&mut self.store, node_id, &html, &context_name).map_err(to_napi_error)
    }

    #[napi]
    pub fn set_inner_html_with_context(
        &mut self,
        env: Env,
        node_id: i64,
        html: String,
        context_name: String,
    ) -> Result<()> {
        self.reclaim_detached(&env);
        let node_id = decode_node_id(node_id)?;
        match &self.store.node(node_id).map_err(to_napi_error)?.kind {
            NodeKind::Element(_) | NodeKind::Document | NodeKind::DocumentFragment => {}
            _ => return Err(to_napi_error(StoreError::InvalidParent(node_id))),
        }
        set_html_fragment(&mut self.store, node_id, &html, &context_name).map_err(to_napi_error)
    }

    #[napi]
    pub fn insert_html_fragment(
        &mut self,
        env: Env,
        parent_id: i64,
        reference_id: Option<i64>,
        html: String,
        context_name: String,
    ) -> Result<bool> {
        self.reclaim_detached(&env);
        insert_html_fragment(
            &mut self.store,
            decode_node_id(parent_id)?,
            reference_id.map(decode_node_id).transpose()?,
            &html,
            &context_name,
        )
        .map_err(to_napi_error)
    }

    #[napi]
    pub fn replace_with_html_fragment(
        &mut self,
        env: Env,
        node_id: i64,
        html: String,
        context_name: String,
    ) -> Result<bool> {
        self.reclaim_detached(&env);
        replace_with_html_fragment(
            &mut self.store,
            decode_node_id(node_id)?,
            &html,
            &context_name,
        )
        .map_err(to_napi_error)
    }

    #[napi]
    pub fn set_attribute(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> Result<()> {
        self.store
            .set_attribute(decode_node_id(element_id)?, name, value)
            .map_err(to_napi_error)
    }

    /// Whether any element may be checked; false means insertions uncheck no radio.
    #[napi]
    pub fn may_have_checked_elements(&self) -> bool {
        self.store.may_have_checked_elements()
    }

    /// The radios that inserting the children of `parent_id` from `first_id` to `last_id`
    /// unchecks (null: from its first child, to its last child), or null, allocating
    /// nothing, when no element may be checked or none is unchecked. The runtime clears
    /// their checkedness.
    #[napi]
    pub fn radios_unchecked_by_insertion(
        &self,
        parent_id: i64,
        first_id: Option<i64>,
        last_id: Option<i64>,
    ) -> Result<Option<Vec<i64>>> {
        if !self.store.may_have_checked_elements() {
            return Ok(None);
        }
        Ok(self.radios_unchecked_by(
            decode_node_id(parent_id)?,
            first_id.map(decode_node_id).transpose()?,
            last_id.map(decode_node_id).transpose()?,
        ))
    }

    #[napi]
    pub fn may_have_event_handler_attributes(&self) -> bool {
        self.store.may_have_event_handler_attributes()
    }

    #[napi]
    pub fn get_attribute(
        &self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> Result<Option<&str>> {
        self.store
            .attribute(decode_node_id(element_id)?, &name)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn attribute_names(&self, element_id: i64) -> Result<Vec<&str>> {
        Ok(self
            .store
            .attribute_name_strs(decode_node_id(element_id)?)
            .map_err(to_napi_error)?
            .collect())
    }

    #[napi]
    pub fn remove_attribute(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> Result<()> {
        self.store
            .remove_attribute(decode_node_id(element_id)?, name)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn set_text_content(
        &mut self,
        env: Env,
        node_id: i64,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> Result<()> {
        self.reclaim_detached(&env);
        self.store
            .set_text_content(decode_node_id(node_id)?, value)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn normalize_subtree(&mut self, node_id: i64) -> Result<bool> {
        self.store
            .normalize_subtree(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn serialize_node(&self, node_id: i64) -> Result<String> {
        serialize_node(&self.store, decode_node_id(node_id)?).map_err(to_napi_error)
    }

    #[napi]
    pub fn serialize_children(&self, node_id: i64) -> Result<String> {
        serialize_children(&self.store, decode_node_id(node_id)?).map_err(to_napi_error)
    }

    /// Changes whenever the node's child list or one of its child texts' data changes.
    #[napi]
    pub fn children_stamp(&mut self, node_id: i64) -> Result<f64> {
        let id = decode_node_id(node_id)?;
        self.store.node(id).map_err(to_napi_error)?;
        Ok(self.store.children_stamp(id) as f64)
    }

    #[napi]
    pub fn text_content(&self, node_id: i64) -> Result<String> {
        text_content(&self.store, decode_node_id(node_id)?).map_err(to_napi_error)
    }

    #[napi]
    pub fn elements_by_id(&self, id: String) -> Vec<i64> {
        self.store
            .elements_by_id(id)
            .into_iter()
            .map(encode_node_id)
            .collect()
    }

    #[napi]
    pub fn element_by_id(&self, root_id: i64, id: String) -> Result<Option<i64>> {
        self.store
            .element_by_id(decode_node_id(root_id)?, id)
            .map(|node| node.map(encode_node_id))
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn elements_by_class_name(&self, root_id: i64, class_names: String) -> Result<Vec<i64>> {
        self.store
            .elements_by_class_name(decode_node_id(root_id)?, class_names)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn elements_by_name(&self, root_id: i64, name: String) -> Result<Vec<i64>> {
        self.store
            .elements_by_name(decode_node_id(root_id)?, name)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn option_element_ids(&self, root_id: i64) -> Result<Vec<i64>> {
        self.store
            .option_element_ids(decode_node_id(root_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn form_control_ids(&self, form_id: i64) -> Result<Vec<i64>> {
        self.store
            .form_control_ids(decode_node_id(form_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn form_control_names(&self, form_id: i64) -> Result<FormControlNames> {
        let (node_ids, names) = self
            .store
            .form_control_names(decode_node_id(form_id)?)
            .map_err(to_napi_error)?
            .into_iter()
            .map(|(node, name)| (encode_node_id(node), name))
            .unzip();
        Ok(FormControlNames { node_ids, names })
    }

    #[napi]
    pub fn inserted_form_control_names(
        &self,
        parent_id: i64,
        root_ids: Vec<i64>,
    ) -> Result<Option<InsertedFormControlNames>> {
        let roots = root_ids
            .into_iter()
            .map(decode_node_id)
            .collect::<Result<Vec<_>>>()?;
        let Some((forms, controls)) = self
            .store
            .inserted_form_control_names(decode_node_id(parent_id)?, &roots)
            .map_err(to_napi_error)?
        else {
            return Ok(None);
        };
        let (node_ids, names) = controls
            .into_iter()
            .map(|(node, name)| (encode_node_id(node), name))
            .unzip();
        Ok(Some(InsertedFormControlNames {
            form_ids: forms.into_iter().map(encode_node_id).collect(),
            node_ids,
            names,
        }))
    }

    #[napi]
    pub fn label_control_id(&self, label_id: i64) -> Result<Option<i64>> {
        self.store
            .label_control_id(decode_node_id(label_id)?)
            .map(|node| node.map(encode_node_id))
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn label_ids_for_control(&self, control_id: i64) -> Result<Vec<i64>> {
        self.store
            .label_ids_for_control(decode_node_id(control_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn matches_selector(&self, element_id: i64, selector: String) -> Result<bool> {
        let element_id = decode_node_id(element_id)?;
        self.with_parsed_selector(selector, |parsed| {
            Ok(query::matches_selector_with_parsed(
                &self.store,
                element_id,
                parsed,
            ))
        })
    }

    #[napi]
    pub fn closest(&self, element_id: i64, selector: String) -> Result<Option<i64>> {
        let element_id = decode_node_id(element_id)?;
        self.with_parsed_selector(selector, |parsed| {
            query::closest_with_parsed(&self.store, element_id, parsed)
                .map(|node| node.map(encode_node_id))
        })
    }

    #[napi]
    pub fn query_selector(&self, root_id: i64, selector: String) -> Result<Option<i64>> {
        let root_id = decode_node_id(root_id)?;
        self.with_parsed_selector(selector, |parsed| {
            query::query_selector_first(&self.store, root_id, parsed)
                .map(|node| node.map(encode_node_id))
        })
    }

    #[napi]
    pub fn query_selector_all(&self, root_id: i64, selector: String) -> Result<Vec<i64>> {
        let root_id = decode_node_id(root_id)?;
        self.with_parsed_selector(selector, |parsed| {
            query::query_selector_all_with_parsed(&self.store, root_id, parsed)
                .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
        })
    }

    #[napi]
    pub fn query_selector_compiled(&self, root_id: i64, selector: i64) -> Result<Option<i64>> {
        let root_id = decode_node_id(root_id)?;
        with_compiled_selector(selector, |parsed| {
            query::query_selector_first(&self.store, root_id, parsed)
        })
        .map(|node| node.map(encode_node_id))
    }

    /// Writes the ids of the root's matching descendants, in tree order, to
    /// `out[offset..offset + capacity]` and returns the number of matches.
    ///
    /// A result larger than `capacity` leaves those slots unspecified; the caller
    /// must not publish them and calls again with at least that many slots.
    /// Nothing outside the range is written, and `out` is not retained.
    #[napi]
    pub fn query_selector_all_into(
        &self,
        root_id: i64,
        selector: i64,
        #[napi(ts_arg_type = "Float64Array")] mut out: NodeIdBuffer,
        offset: u32,
        capacity: u32,
    ) -> Result<u32> {
        let root_id = decode_node_id(root_id)?;
        let slots = out.slots(offset, capacity)?;
        let count = with_compiled_selector(selector, |parsed| {
            query::query_selector_all_into(&self.store, root_id, parsed, slots)
        })?;
        u32::try_from(count).map_err(|_| invalid_arg_error("too many query results"))
    }

    #[napi]
    pub fn matches_selector_compiled(&self, element_id: i64, selector: i64) -> Result<bool> {
        let element_id = decode_node_id(element_id)?;
        with_compiled_selector(selector, |parsed| {
            Ok(query::matches_selector_with_parsed(
                &self.store,
                element_id,
                parsed,
            ))
        })
    }

    #[napi]
    pub fn closest_compiled(&self, element_id: i64, selector: i64) -> Result<Option<i64>> {
        let element_id = decode_node_id(element_id)?;
        with_compiled_selector(selector, |parsed| {
            query::closest_with_parsed(&self.store, element_id, parsed)
        })
        .map(|node| node.map(encode_node_id))
    }

    fn with_parsed_selector<T>(
        &self,
        selector: String,
        run: impl FnOnce(&query::ParsedSelector) -> std::result::Result<T, SelectorError>,
    ) -> Result<T> {
        let mut cache = self.selector_cache.borrow_mut();
        if !cache.contains_key(&selector) {
            cache.insert(
                selector.clone(),
                query::parse_selector_list(&selector).map_err(to_napi_error)?,
            );
        }
        run(cache
            .get(&selector)
            .expect("selector cache entry should exist after insertion"))
        .map_err(to_napi_error)
    }
}

/// Sets the device's `prefers-reduced-motion` setting (true for `reduce`) for the
/// stylesheets parsed after it on this thread.
#[cfg(feature = "stylo")]
#[napi]
pub fn stylo_set_prefers_reduced_motion(reduce: bool) {
    stylo::set_prefers_reduced_motion(reduce);
}

#[napi]
pub fn parse_html_document_native(env: Env, html: String) -> Result<NativeDocument> {
    let mut document = NativeDocument {
        store: parse_html_document_cached(&html).map_err(to_napi_error)?,
        external_memory: 0,
        selector_cache: RefCell::new(HashMap::new()),
        #[cfg(feature = "stylo")]
        stylo: None,
        #[cfg(feature = "stylo")]
        stylo_queued_sheets: Vec::new(),
        #[cfg(feature = "layout")]
        layout: None,
        #[cfg(feature = "layout")]
        geometry: Default::default(),
    };
    document.report_external_memory(&env);
    Ok(document)
}

impl Default for NativeDocument {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod zero_alloc_tests;

impl NativeDocument {
    /// What the insertions that return whether they moved anything return: false when they
    /// didn't, else the radios inserting the children from `first` to `last` unchecks (see
    /// `radios_unchecked_by_insertion`), or true when none.
    fn insertion_result(
        &self,
        moved: bool,
        parent: NodeId,
        first: Option<&NodeId>,
        last: Option<&NodeId>,
    ) -> Either<bool, Vec<i64>> {
        let (Some(&first), Some(&last), true) = (first, last, moved) else {
            return Either::A(moved);
        };
        match self.radios_unchecked_by(parent, Some(first), Some(last)) {
            Some(ids) => Either::B(ids),
            None => Either::A(true),
        }
    }

    /// The first and last children of `parent`.
    fn child_range(&self, parent: NodeId) -> Result<(Option<NodeId>, Option<NodeId>)> {
        let node = self.store.node(parent).map_err(to_napi_error)?;
        Ok((node.first_child, node.last_child))
    }

    /// See `radios_unchecked_by_insertion`; null without a walk when no element may be checked.
    fn radios_unchecked_by(
        &self,
        parent: NodeId,
        first: Option<NodeId>,
        last: Option<NodeId>,
    ) -> Option<Vec<i64>> {
        if !self.store.may_have_checked_elements() {
            return None;
        }
        let ids = stylo::forms::radios_unchecked_by_insertion(&self.store, parent, first, last);
        (!ids.is_empty()).then(|| ids.into_iter().map(encode_node_id).collect())
    }
}
