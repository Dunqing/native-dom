//! Layout reads: boxes, the shared geometry buffer, fragments, hit testing and scrolling.

use napi::bindgen_prelude::Result;
use napi_derive::napi;

use crate::layout;
use crate::napi_helpers::{decode_node_id, encode_node_id};

use super::document::NativeDocument;

/// The number of values in a layout box (see `NativeDocument::layout_box`).
pub(super) const GEOMETRY_LEN: usize = 27;

pub(super) type GeometryBuffer = [std::cell::Cell<f64>; GEOMETRY_LEN];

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
        g.zoom,
    ]
    .map(|v| v as f64)
}

#[napi]
impl NativeDocument {
    /// The principal box of `element_id` after laying the document out (lazily: only when
    /// the document, its styles or the viewport changed since the last layout), as
    /// `[x, y, width, height, border left, top, right, bottom, padding left, top, right,
    /// bottom, scrollWidth, scrollHeight, fixed, transformed left, top, right, bottom,
    /// scroll origin reversed x, y, margin left, top, right, bottom, inline, effective zoom]`,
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

    /// For `Selection.modify(..., "line")`: where the caret at (`node_id`, `offset`) is on
    /// its line, as `[x, 1 if it starts the line else 0]`, with x relative to the initial
    /// containing block. Empty when the caret is on no laid-out line; `null` when styles
    /// were never pushed. `downstream` places a caret before a space that hangs at a line's
    /// end at the next line's start (a range's start).
    #[napi]
    pub fn layout_caret_line(
        &mut self,
        node_id: i64,
        offset: u32,
        downstream: bool,
        version: f64,
    ) -> Result<Option<Vec<f64>>> {
        let id = decode_node_id(node_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let (Some(engine), Some(styles)) = (self.layout.as_mut(), self.stylo.as_ref()) else {
            return Ok(None);
        };
        Ok(Some(
            engine
                .caret_line(&self.store, styles, id, offset, downstream)
                .map(|c| vec![c.x as f64, if c.line_start { 1.0 } else { 0.0 }])
                .unwrap_or_default(),
        ))
    }

    /// For `Selection.modify(..., "line")`: the caret position nearest `x` (NaN: the
    /// caret's own x) on the line after (`forward`) or before the one with the caret at
    /// (`node_id`, `offset`), as `[node id, offset, x, 0, 0]`, or when there is no such line
    /// `[0, 0, x, node id, offset]` with the start (or end) of the caret's own line, or
    /// `[0, 0, x, 0, 0]`. Empty when the caret is on no laid-out line; `null` when styles were never
    /// pushed. Nothing is kept: the caret's inline formatting context is rebuilt and broken
    /// into lines again for each call.
    #[napi]
    pub fn layout_line_move(
        &mut self,
        node_id: i64,
        offset: u32,
        forward: bool,
        x: f64,
        downstream: bool,
        version: f64,
    ) -> Result<Option<Vec<f64>>> {
        let id = decode_node_id(node_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let (Some(engine), Some(styles)) = (self.layout.as_mut(), self.stylo.as_ref()) else {
            return Ok(None);
        };
        let x = (!x.is_nan()).then_some(x as f32);
        let moved = engine.line_move(&self.store, styles, id, offset, forward, x, downstream);
        let point = |p: Option<(crate::NodeId, u32)>| match p {
            Some((node, offset)) => [encode_node_id(node) as f64, offset as f64],
            None => [0.0, 0.0],
        };
        Ok(Some(match moved {
            Some((layout::LineMove::To(node, offset), x)) => {
                let [n, o] = point(Some((node, offset)));
                vec![n, o, x as f64, 0.0, 0.0]
            }
            Some((layout::LineMove::Edge(edge), x)) => {
                let [n, o] = point(edge);
                vec![0.0, 0.0, x as f64, n, o]
            }
            None => Vec::new(),
        }))
    }

    /// For `Range.getClientRects()`: the rects of text node `node_id`'s characters from
    /// UTF-16 offset `start` to `end` (a caret's zero-width rect when equal), as
    /// `[fixed, left, top, right, bottom, ...]` relative to the initial containing block,
    /// `fixed` 1 when the text is in a fixed subtree. Empty when the text is on no laid-out
    /// line; `null` when styles were never pushed. Nothing is kept: the text's inline
    /// formatting context is rebuilt and broken into lines again for each call.
    #[napi]
    pub fn layout_text_rects(
        &mut self,
        node_id: i64,
        start: u32,
        end: u32,
        version: f64,
    ) -> Result<Option<Vec<f64>>> {
        let id = decode_node_id(node_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let (Some(engine), Some(styles)) = (self.layout.as_mut(), self.stylo.as_ref()) else {
            return Ok(None);
        };
        Ok(Some(
            match engine.text_rects(&self.store, styles, id, start, end) {
                Some((rects, fixed)) => std::iter::once(if fixed { 1.0 } else { 0.0 })
                    .chain(
                        rects
                            .iter()
                            .flat_map(|r| [r.left, r.top, r.right, r.bottom])
                            .map(|v| v as f64),
                    )
                    .collect(),
                None => Vec::new(),
            },
        ))
    }

    /// For `caretPositionFromPoint()`: the caret position under the client point, as
    /// `[node id, offset, id of the element hit]`; `design_mode` makes every element
    /// editable. Empty when nothing is hit; `null` when
    /// styles were never pushed.
    #[napi]
    pub fn layout_caret_from_point(
        &mut self,
        x: f64,
        y: f64,
        scroll_x: f64,
        scroll_y: f64,
        design_mode: bool,
        version: f64,
    ) -> Option<Vec<f64>> {
        if !self.layout_flush(version) {
            return None;
        }
        let (Some(engine), Some(styles)) = (self.layout.as_mut(), self.stylo.as_ref()) else {
            return None;
        };
        let store = &self.store;
        Some(
            match engine.caret_from_point(
                store,
                styles,
                (x as f32, y as f32),
                (scroll_x as f32, scroll_y as f32),
                design_mode,
                |node| store.in_inert_subtree(node),
            ) {
                Some(((node, offset), hit)) => vec![
                    encode_node_id(node) as f64,
                    offset as f64,
                    encode_node_id(hit) as f64,
                ],
                None => Vec::new(),
            },
        )
    }

    /// For `caretPositionFromPoint()` over a text control: the UTF-16 offset in `text` (what
    /// the control shows) nearest the client point, already moved by the control's scroll
    /// offset; -1 when the control has no box, `null` when styles were never pushed.
    #[napi]
    #[allow(clippy::too_many_arguments)]
    pub fn layout_control_offset(
        &mut self,
        element_id: i64,
        text: String,
        x: f64,
        y: f64,
        scroll_x: f64,
        scroll_y: f64,
        multiline: bool,
        version: f64,
    ) -> Result<Option<f64>> {
        let id = decode_node_id(element_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let Some(engine) = self.layout.as_ref() else {
            return Ok(None);
        };
        Ok(Some(
            engine
                .control_offset(
                    id,
                    &text,
                    (x as f32, y as f32),
                    (scroll_x as f32, scroll_y as f32),
                    multiline,
                )
                .map_or(-1.0, |o| o as f64),
        ))
    }

    /// For `CaretPosition.getClientRect()` in a text control: the caret at UTF-16 offset
    /// `offset` in `text`, as `[fixed, left, top, right, bottom]` relative to the initial
    /// containing block, before the control's scroll offset. Empty when the control has no
    /// box; `null` when styles were never pushed.
    #[napi]
    pub fn layout_control_caret(
        &mut self,
        element_id: i64,
        text: String,
        offset: u32,
        multiline: bool,
        version: f64,
    ) -> Result<Option<Vec<f64>>> {
        let id = decode_node_id(element_id)?;
        if !self.layout_flush(version) {
            return Ok(None);
        }
        let Some(engine) = self.layout.as_ref() else {
            return Ok(None);
        };
        Ok(Some(
            match engine.control_caret(id, &text, offset, multiline) {
                Some((r, fixed)) => vec![
                    if fixed { 1.0 } else { 0.0 },
                    r.left as f64,
                    r.top as f64,
                    r.right as f64,
                    r.bottom as f64,
                ],
                None => Vec::new(),
            },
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

    /// `[layouts, build ms, layout ms, boxes reused, boxes in the trees, boxes moved]`.
    #[napi]
    pub fn layout_stats(&self) -> Vec<f64> {
        self.layout.as_ref().map_or_else(Vec::new, |e| {
            vec![
                e.stats.layouts as f64,
                e.stats.build_ns as f64 / 1e6,
                e.stats.layout_ns as f64 / 1e6,
                e.stats.reused_boxes as f64,
                e.stats.built_boxes as f64,
                e.stats.moved_boxes as f64,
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

    /// Lays the document out if needed and returns a fingerprint of the geometry hit testing
    /// reads (`LayoutEngine::hit_geometry`), in 53 bits so it survives as a JS number; null
    /// when the runtime never pushed style sheets.
    #[napi]
    pub fn layout_hit_geometry(&mut self, version: f64) -> Option<f64> {
        if !self.layout_flush(version) {
            return None;
        }
        Some((self.layout.as_ref().unwrap().hit_geometry() >> 11) as f64)
    }
}

impl NativeDocument {
    /// Flushes styles and layout; false when the runtime never pushed style sheets.
    pub(super) fn layout_flush(&mut self, version: f64) -> bool {
        self.flush_rendering(version, true)
    }

    pub(super) fn flush_rendering(&mut self, version: f64, layout_requested: bool) -> bool {
        let Some(styles) = self.stylo.as_mut() else {
            return false;
        };
        styles.flush(&mut self.store, version);
        let containers = styles.queried_container_count();
        if !layout_requested && containers == 0 {
            return true;
        }
        // The runtime's style version also advances for child-list changes in detached
        // trees, which change no rendered style: while the store logged no other change,
        // layout keeps the version it last laid out with.
        let rendered = self.store.rendered_style_changes();
        let version = match self.layout_style_version {
            Some((last, changes)) if changes == rendered => last,
            _ => {
                self.layout_style_version = Some((version, rendered));
                version
            }
        };
        let viewport = styles.viewport();
        let layout = self
            .layout
            .get_or_insert_with(|| Box::new(layout::LayoutEngine::new()));
        if layout.update(&self.store, styles, version, viewport) {
            // In a chain of nested containers each pass resolves at least one
            // level. Stop even if a cyclic layout never reaches a fixed point.
            for _ in 0..containers {
                if !styles.update_containers(&self.store, layout) {
                    break;
                }
                styles.flush(&mut self.store, version);
                layout.update(&self.store, styles, version, viewport);
            }
        }
        if containers != 0 {
            styles.finish_container_layout();
        }
        true
    }
}
