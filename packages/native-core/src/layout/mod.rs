//! Lazy box layout with Taffy over Stylo's computed styles.
//!
//! Geometry reads call [`LayoutEngine::update`], which rebuilds the box tree and lays it
//! out only when the document, its styles or the viewport changed since the last layout.
//! The box tree follows CSS 2's box generation closely enough for component tests:
//! block, flex and grid containers are laid out by Taffy; runs of inline content are
//! laid out by [`inline`] with the approximate font model in [`text`]; absolutely and
//! fixed positioned boxes are placed against their containing block by Taffy's
//! out-of-flow pass. The Taffy integration follows Blitz's (`blitz-dom` layout module,
//! MIT OR Apache-2.0).

mod build;
mod cache;
mod caret;
mod clip_path;
mod fieldset;
mod hit;
mod inline;
mod replaced;
mod reuse;
mod table;
pub(crate) mod text;
mod text_geometry;
mod transform;
mod tree;

#[cfg(test)]
mod tests;

use style::properties::ComputedValues;
use style::servo_arc::Arc;
use style::Atom;
use stylo_taffy::CopyStyleGetters as _;
use stylo_taffy::StyleFlags;
use taffy::{AvailableSpace, DetailedLayoutInfo, Layout, Point, Rect, Size};

use crate::stylo::StyleEngine;
use crate::{DocumentStore, NodeId};

pub use self::caret::LineMove;
use self::inline::InlineContent;
use self::replaced::Replaced;
use self::transform::Affine;

const NONE: u32 = u32::MAX;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    /// An element's principal box, laid out by a Taffy algorithm (or [`inline`]).
    Element,
    /// An anonymous block box wrapping a run of inline content.
    Anonymous,
    /// A non-atomic inline box: laid out as fragments by its inline formatting context.
    Span,
}

/// A box's part in a fieldset's layout with a rendered legend ([`fieldset`]).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum FieldsetRole {
    None,
    /// A fieldset with a rendered legend among its children.
    Fieldset,
    /// A fieldset's rendered legend: its first `<legend>` child, in flow.
    RenderedLegend,
}

pub(crate) struct LBox {
    pub node: Option<NodeId>,
    pub kind: Kind,
    pub style: Arc<ComputedValues>,
    pub flags: StyleFlags,
    /// The box this box is a child of in the box tree.
    pub parent: u32,
    /// Children laid out by this box's algorithm: in-flow and out-of-flow boxes, and for an
    /// inline formatting context root, its atomic inline boxes.
    pub children: Vec<u32>,
    pub inline: Option<Box<InlineContent>>,
    pub out_of_flow: bool,
    pub cache: cache::ExactCache,
    pub layout: Layout,
    /// For a hoisted out-of-flow box, the containing block box it is positioned against.
    pub containing_block: u32,
    /// For a span: its inline formatting context root, and its fragments' border boxes,
    /// relative to that root's border box.
    pub inline_root: u32,
    pub fragments: Vec<Rect<f32>>,
    /// The fields few boxes use, allocated for the first one set.
    pub rare: Option<Box<Rare>>,
    /// An editing host (Chromium's `LayoutBlock::HasLineIfEmpty`): with no lines of its
    /// own it is still one line tall, so the caret has somewhere to go.
    pub line_if_empty: bool,
    /// A fieldset with a rendered legend among its children ([`fieldset`]), or that
    /// rendered legend. One field for the two, which no box is both, keeps `LBox` within
    /// its size budget (`box_sizes`).
    pub fieldset: FieldsetRole,
    /// Whether the box is in a `position: fixed` subtree (itself or a box it is
    /// positioned in is fixed), so it stays put when the document scrolls. Set when boxes
    /// are placed; spans read their inline formatting context root's.
    pub fixed: bool,
    /// Whether this is an element's principal box, which the build adds with its
    /// subtree's boxes as one run. The next build moves the run when nothing in the
    /// element's flat subtree changed ([`build`]).
    pub principal: bool,
    /// Whether the box is replaced or its parent's block layout may read its `min-width`
    /// from [`tree::item_min_width`]: the boxes [`tree::block_item_flags`] looks at. Set
    /// from the style when the box is built; a moved box keeps it, as its style is the same.
    pub block_item_candidate: bool,
}

/// The fields of an [`LBox`] that few boxes use, behind one pointer: a box without them
/// stays about 100 B smaller.
pub(crate) struct Rare {
    /// The style Taffy lays the box out with when it differs from `style`: an image's
    /// without the `aspect-ratio` its natural ratio overrides
    /// ([`crate::stylo::StyleEngine::without_aspect_ratio`]).
    pub layout_style: Option<Arc<ComputedValues>>,
    pub replaced: Option<Replaced>,
    /// The out-of-flow boxes this box is the containing block of.
    pub hoisted: Vec<u32>,
    pub detailed: DetailedLayoutInfo<Atom>,
    /// For a table cell: its `colspan`; for a `<col>` or `<colgroup>`: its `span`. When not 1.
    pub col_span: Option<u16>,
    /// For a table cell: its `rowspan` when not 1, `u16::MAX` for 0 (the rest of its row
    /// group).
    pub row_span: Option<u16>,
    /// For a table cell: how far its table moved its content down to align it
    /// (`vertical-align`), which the cell's last full layout applied
    /// ([`tree::shift_cell_content`], `inline::compute`).
    pub cell_shift: f32,
    /// For a table cell or table in the collapsing border model: the borders it lays out
    /// with, `[top, right, bottom, left]` (`table::collapse`).
    pub collapsed_border: Option<[f32; 4]>,
    /// For a text field or textarea: its value, laid out as its scrollable content.
    pub control_text: Option<Box<str>>,
    /// A text control's placeholder, which `field-sizing: content` sizes an empty one to.
    pub control_placeholder: Option<Box<str>>,
    /// For a child of a block container: the `min-width` its parent's block layout reads,
    /// in the box's `box-sizing` box, when it replaces the styled one
    /// ([`tree::item_min_width`]). Set before each block layout of the parent.
    pub item_min_width: Option<f32>,
    /// A table's box (`display: table` or `inline-table`), which Taffy's grid and absolute
    /// layout must not make narrower than its columns (`tree::set_unrounded_layout`). Set
    /// when the box is built, so that the layout of other boxes doesn't read their style:
    /// they test that they have no rare fields ([`LBox::is_table`]).
    pub table: bool,
}

impl Default for Rare {
    fn default() -> Self {
        Self {
            layout_style: None,
            replaced: None,
            hoisted: Vec::new(),
            detailed: DetailedLayoutInfo::None,
            col_span: None,
            row_span: None,
            cell_shift: 0.0,
            collapsed_border: None,
            control_text: None,
            control_placeholder: None,
            item_min_width: None,
            table: false,
        }
    }
}

static NO_DETAILED: DetailedLayoutInfo<Atom> = DetailedLayoutInfo::None;

impl LBox {
    pub(crate) fn rare_mut(&mut self) -> &mut Rare {
        self.rare.get_or_insert_with(Default::default)
    }

    pub(crate) fn layout_style(&self) -> &ComputedValues {
        self.rare
            .as_ref()
            .and_then(|r| r.layout_style.as_deref())
            .unwrap_or(&self.style)
    }

    pub(crate) fn replaced(&self) -> Option<Replaced> {
        self.rare.as_ref().and_then(|r| r.replaced)
    }

    pub(crate) fn hoisted(&self) -> &[u32] {
        self.rare.as_ref().map_or(&[], |r| &r.hoisted)
    }

    pub(crate) fn detailed(&self) -> &DetailedLayoutInfo<Atom> {
        self.rare.as_ref().map_or(&NO_DETAILED, |r| &r.detailed)
    }

    pub(crate) fn col_span(&self) -> u16 {
        self.rare.as_ref().and_then(|r| r.col_span).unwrap_or(1)
    }

    /// A cell's `rowspan`: 1 when absent, `u16::MAX` for 0.
    pub(crate) fn row_span(&self) -> u16 {
        self.rare.as_ref().and_then(|r| r.row_span).unwrap_or(1)
    }

    pub(crate) fn collapsed_border(&self) -> Option<[f32; 4]> {
        self.rare.as_ref().and_then(|r| r.collapsed_border)
    }

    /// Whether the box is a table's ([`Rare::table`]).
    #[inline]
    pub(crate) fn is_table(&self) -> bool {
        self.rare.as_ref().is_some_and(|r| r.table)
    }

    pub(crate) fn cell_shift(&self) -> f32 {
        self.rare.as_ref().map_or(0.0, |r| r.cell_shift)
    }

    pub(crate) fn control_text(&self) -> Option<&str> {
        self.rare.as_ref().and_then(|r| r.control_text.as_deref())
    }

    pub(crate) fn control_placeholder(&self) -> Option<&str> {
        self.rare
            .as_ref()
            .and_then(|r| r.control_placeholder.as_deref())
    }

    fn new(node: Option<NodeId>, kind: Kind, style: Arc<ComputedValues>, parent: u32) -> Self {
        let out_of_flow = style.clone_position().is_absolutely_positioned() && kind != Kind::Span;
        let table = style.get_box().display.inside()
            == style::values::specified::box_::DisplayInside::Table;
        Self {
            node,
            kind,
            style,
            flags: StyleFlags::empty(),
            parent,
            children: Vec::new(),
            inline: None,
            out_of_flow,
            cache: cache::ExactCache::default(),
            layout: Layout::new(),
            containing_block: NONE,
            inline_root: NONE,
            fragments: Vec::new(),
            rare: table.then(|| {
                Box::new(Rare {
                    table,
                    ..Rare::default()
                })
            }),
            line_if_empty: false,
            fieldset: FieldsetRole::None,
            fixed: false,
            principal: false,
            block_item_candidate: false,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
struct LayoutKey {
    style_version: f64,
    /// Stylo's count of flushes that could restyle, including after sheet changes.
    style_flushes: u64,
    /// The store's changes layout reads directly (`DocumentStore::layout_version`).
    layout_version: u64,
    viewport: (u32, u32),
}

/// The geometry of an element's principal box.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BoxGeometry {
    /// The border box, relative to the initial containing block.
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub border: Rect<f32>,
    pub padding: Rect<f32>,
    /// The scrollable overflow size (`scrollWidth`/`scrollHeight`).
    pub scroll_width: f32,
    pub scroll_height: f32,
    /// Whether the scroll origin is at the right (bottom) edge, as in `direction: rtl` or
    /// `flex-direction: row-reverse`: the scroll offset then runs from minus the overflow to 0.
    pub scroll_reversed_x: bool,
    pub scroll_reversed_y: bool,
    pub position_fixed: bool,
    /// The border box with transforms applied (its bounding box).
    pub transformed: Rect<f32>,
    /// The used margins; zero for inline boxes.
    pub margin: Rect<f32>,
    /// Whether this is an inline box (a span of line fragments), whose used width,
    /// height and margins getComputedStyle does not report.
    pub inline: bool,
    /// The box's effective `zoom` (the product of its and its ancestors' `zoom`). The
    /// geometry above is in zoomed px; Chromium's CSSOM getters divide by this.
    pub zoom: f32,
}

pub struct LayoutEngine {
    boxes: Vec<LBox>,
    /// Box index by node slot; checked against the box's node id.
    node_box: Vec<u32>,
    /// Border-box origin of each box relative to the initial containing block.
    origins: Vec<Point<f32>>,
    /// The placing state of each box, an index into `states`: most boxes share their
    /// parent's, so a box costs 4 bytes here rather than a transform and a clip.
    placed: Vec<u32>,
    /// Placing states: an accumulated transform (a box's own and its ancestors') and the
    /// clip rect that applies to a box, in the space of its transformed rect (the padding
    /// boxes of the scroll containers and `overflow: hidden|clip` boxes around it).
    states: Vec<(Affine, Rect<f32>)>,
    /// How many states the last full placing left.
    placed_states: usize,
    /// Scroll offsets of scroll containers, set by the runtime.
    scroll: rustc_hash::FxHashMap<NodeId, (f32, f32)>,
    /// For scroll containers with transformed descendants: how far those descendants'
    /// transformed border boxes reach right and down from the padding box's origin,
    /// which Taffy's scrollable overflow leaves out (CSS Overflow 3 §2.2). Empty unless a
    /// box inside a scroll container has a transform.
    transform_overflow: rustc_hash::FxHashMap<u32, (f32, f32)>,
    /// How far transformed boxes that no scroll container clips reach (right, bottom), in
    /// document coordinates: they extend the document's scrollable overflow.
    viewport_transform_overflow: (f32, f32),
    /// The viewport's scroll offset (the document's, which the runtime keeps); sticky
    /// boxes whose scrollport is the viewport follow it.
    viewport_scroll: (f32, f32),
    /// Whether every box must be placed again before geometry is read.
    origins_dirty: bool,
    /// Scroll containers whose offset changed since the last placing: only their
    /// descendants need placing again ([`LayoutEngine::place_scrolled`]).
    scrolled: Vec<NodeId>,
    /// The document's body element, whose `overflow` can propagate to the viewport.
    body: Option<NodeId>,
    /// Whether the document is in quirks mode, where a table cell's `height` includes its
    /// padding and borders whatever its `box-sizing`.
    quirks_mode: bool,
    /// Whether a ratio-only replaced box ([`replaced::is_ratio_only`]) was ever built: only
    /// then do row flex containers look for ratio-only items among their children
    /// (`tree.rs`). It stays set, as a moved box isn't built again.
    ratio_only_built: bool,
    /// Boxes in painting order and their `clip-path` owners, built on the first hit test
    /// after a layout.
    paint_order: std::cell::RefCell<Option<hit::PaintOrder>>,
    key: Option<LayoutKey>,
    /// Counts the layouts that could change any box's geometry: every one but those that
    /// found the whole box tree unchanged and the viewport the same.
    generation: u64,
    /// Whether to check each incremental layout against a full one (see [`reuse`]).
    verify: bool,
    /// Whether this engine takes the style engine's record of changes (all but the one
    /// [`LayoutEngine::verify_full`] builds from scratch).
    takes_changes: bool,
    /// The changes the style flushes recorded since the last layout.
    changes: crate::stylo::LayoutChanges,
    /// Per node slot, the layout `epoch` at which the node or a node in its flat subtree
    /// last changed: the build keeps the boxes of elements not marked in this one.
    changed: Vec<u32>,
    epoch: u32,
    /// Which boxes of the current tree lay out in a block formatting context with floats
    /// ([`reuse::float_hazard`]), kept for the next layout's comparison.
    float_hazard: Vec<bool>,
    /// Per box of the current tree, how its parent's block layout reads its style
    /// ([`tree::block_item_flags`]); a buffer kept between layouts.
    block_item_flags: Vec<u8>,
    /// The tables the last build built (not moved). [`table::collapse::apply`] gives the
    /// cells of those in the collapsing border model their collapsed borders, and takes
    /// them from the moved cells of the others.
    built_tables: Vec<u32>,
    /// Whether a box of the tree may have collapsed table borders or a cell alignment
    /// shift, which a later build may move out of their table ([`table::collapse::apply`]).
    /// Set after a build from the boxes `apply` and [`reuse::carry_over`] left with either,
    /// and by a layout that aligns a cell (`table::align_cell`).
    table_state: bool,
    /// Per box of the previous tree, one past the last box of its subtree (a buffer kept
    /// between layouts).
    run_ends: Vec<u32>,
    pub stats: LayoutStats,
}

#[derive(Default, Clone, Copy, Debug)]
pub struct LayoutStats {
    pub layouts: u64,
    pub build_ns: u64,
    pub layout_ns: u64,
    /// Boxes that kept their previous layout and Taffy cache, and all boxes built.
    pub reused_boxes: u64,
    pub built_boxes: u64,
    /// Boxes the build moved from the previous tree instead of building them.
    pub moved_boxes: u64,
}

impl Default for LayoutEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl LayoutEngine {
    /// Forgets the boxes of nodes the store freed, whose slots new nodes may take.
    pub fn forget_slots(&mut self, slots: &[u32]) {
        for &slot in slots {
            if let Some(entry) = self.node_box.get_mut(slot as usize) {
                *entry = NONE;
            }
        }
    }

    pub fn new() -> Self {
        Self {
            boxes: Vec::new(),
            node_box: Vec::new(),
            origins: Vec::new(),
            placed: Vec::new(),
            states: Vec::new(),
            placed_states: 0,
            scroll: Default::default(),
            transform_overflow: Default::default(),
            viewport_transform_overflow: (0.0, 0.0),
            viewport_scroll: (0.0, 0.0),
            origins_dirty: false,
            scrolled: Vec::new(),
            body: None,
            quirks_mode: false,
            ratio_only_built: false,
            paint_order: Default::default(),
            key: None,
            generation: 0,
            verify: cfg!(debug_assertions)
                || std::env::var_os("NATIVE_DOM_LAYOUT_VERIFY").is_some_and(|v| v != "0"),
            takes_changes: true,
            changes: Default::default(),
            changed: Vec::new(),
            epoch: 0,
            float_hazard: Vec::new(),
            block_item_flags: Vec::new(),
            built_tables: Vec::new(),
            table_state: false,
            run_ends: Vec::new(),
            stats: LayoutStats::default(),
        }
    }

    /// The layout generation: unchanged while layouts keep every box's geometry, so a
    /// caller that read geometry at one generation can skip reading it again.
    pub fn generation(&self) -> u64 {
        self.generation
    }

    /// Lays the document out again if the store, the styles (`style_version`, which the
    /// caller already flushed `styles` with) or the viewport changed since the last layout.
    /// Returns whether the box tree was rebuilt.
    pub fn update(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        style_version: f64,
        viewport: (u32, u32),
    ) -> bool {
        let key = LayoutKey {
            style_version,
            style_flushes: styles.stats.restyles,
            layout_version: store.layout_version(),
            viewport,
        };
        if self.key == Some(key) {
            if self.origins_dirty {
                self.compute_origins();
            } else if !self.scrolled.is_empty() {
                self.place_scrolled();
            }
            return false;
        }
        let same_viewport = self.key.is_some_and(|k| k.viewport == viewport);
        self.key = Some(key);
        // Taken only by a build: a change recorded before a layout that kept the tree
        // (the same key) is built at the next one.
        if self.takes_changes {
            styles.take_layout_changes(&mut self.changes);
        }
        self.paint_order.replace(None);
        self.stats.layouts += 1;
        let start = std::time::Instant::now();
        self.body = Some(store.body());
        self.quirks_mode = store.quirks_mode;
        // The new tree is usually about as large as the old one.
        let (box_count, slot_count) = (self.boxes.len(), self.node_box.len());
        // The viewport is the root's available space; a new one lays everything out again.
        // Without a complete record of changes, everything is built again.
        let moves = same_viewport && self.takes_changes && !self.changes.all;
        let mut run_ends = std::mem::take(&mut self.run_ends);
        if moves {
            self.mark_changes(store, styles);
            run_ends.clear();
            run_ends.extend((1..=self.boxes.len()).map(|i| i as u32));
            // Every box of a subtree has its parent in the subtree (an inline box's is its
            // formatting context root), and parents come first.
            for i in (1..self.boxes.len()).rev() {
                let parent = self.boxes[i].parent as usize;
                run_ends[parent] = run_ends[parent].max(run_ends[i]);
            }
        }
        let old_boxes = std::mem::replace(&mut self.boxes, Vec::with_capacity(box_count));
        let old_node_box = std::mem::replace(&mut self.node_box, Vec::with_capacity(slot_count));
        // In place: `Option<LBox>` is the size of `LBox`, so this reuses the allocation.
        let mut old_boxes: Vec<Option<LBox>> = old_boxes.into_iter().map(Some).collect();
        let moved = build::build(
            self,
            store,
            styles,
            moves.then_some(build::OldTree {
                boxes: &mut old_boxes,
                node_box: &old_node_box,
                run_ends: &run_ends,
            }),
        );
        self.run_ends = run_ends;
        let old_table_state = self.table_state;
        let (restyled, table_state) = table::collapse::apply(
            &mut self.boxes,
            styles,
            &self.built_tables,
            moves && old_table_state,
        );
        self.table_state = table_state;
        let new_hazard = reuse::float_hazard(&self.boxes);
        let reuse = if same_viewport {
            reuse::carry_over(
                &mut self.boxes,
                &mut old_boxes,
                &old_node_box,
                &moved,
                (&restyled, old_table_state),
                &self.float_hazard,
                &new_hazard,
            )
        } else {
            reuse::Reuse::default()
        };
        // The clean boxes kept the shifts their cached layouts have.
        self.table_state |= reuse.cell_shifts;
        self.float_hazard = new_hazard;
        tree::block_item_flags(&self.boxes, &self.float_hazard, &mut self.block_item_flags);
        drop(old_boxes);
        self.stats.moved_boxes += moved.count as u64;
        if !reuse.root_clean {
            self.generation += 1;
        }
        self.stats.reused_boxes += reuse.clean_boxes as u64;
        self.stats.built_boxes += self.boxes.len() as u64;
        let built = std::time::Instant::now();
        self.stats.build_ns += (built - start).as_nanos() as u64;
        if !self.boxes.is_empty() {
            let mut pass = tree::LayoutPass {
                engine: self,
                span_hoisted: Vec::new(),
                flex_rows: Vec::new(),
            };
            taffy::compute_root_layout(
                &mut pass,
                taffy::NodeId::from(0usize),
                Size {
                    width: AvailableSpace::Definite(viewport.0 as f32),
                    height: AvailableSpace::Definite(viewport.1 as f32),
                },
            );
        }
        self.compute_origins();
        self.stats.layout_ns += built.elapsed().as_nanos() as u64;
        if self.verify && (reuse.clean_boxes > 0 || moved.count > 0) {
            self.verify_full(store, styles, &reuse.clean);
        }
        true
    }

    /// Marks the nodes the recorded changes name, with their flat-tree ancestors, in a
    /// new epoch of `changed`: what the build must not move.
    fn mark_changes(&mut self, store: &DocumentStore, styles: &StyleEngine) {
        self.epoch = self.epoch.wrapping_add(1);
        if self.epoch == 0 {
            self.changed.fill(0);
            self.epoch = 1;
        }
        let changes = std::mem::take(&mut self.changes);
        for &id in &changes.nodes {
            self.mark_ancestors(store, styles, id);
        }
        let mut stack = Vec::new();
        for &id in &changes.subtrees {
            self.mark_ancestors(store, styles, id);
            stack.push(id);
            while let Some(node) = stack.pop() {
                self.mark(node);
                styles.flat_children(store, node, &mut stack);
            }
        }
        self.changes = changes;
    }

    /// Marks `id` and its flat-tree ancestors, up to the first one already marked, whose
    /// ancestors are then marked too.
    fn mark_ancestors(&mut self, store: &DocumentStore, styles: &StyleEngine, id: NodeId) {
        let mut current = Some(id);
        while let Some(node) = current {
            if !self.mark(node) {
                break;
            }
            current = styles.flat_tree_parent(store, node);
        }
    }

    /// Marks `node` in this epoch; false when it already was.
    fn mark(&mut self, node: NodeId) -> bool {
        let slot = node.index();
        if self.changed.len() <= slot {
            self.changed.resize(slot + 1, 0);
        }
        let marked = self.changed[slot] == self.epoch;
        self.changed[slot] = self.epoch;
        !marked
    }

    /// Whether `node` or a node in its flat subtree changed since the last layout.
    fn has_changed(&self, node: NodeId) -> bool {
        self.changed.get(node.index()) == Some(&self.epoch)
    }

    /// Lays the document out again from scratch and panics where the result differs from
    /// this (incremental) layout. The box trees are built the same way, so boxes compare
    /// index by index.
    fn verify_full(&self, store: &DocumentStore, styles: &StyleEngine, clean: &[bool]) {
        let mut full = LayoutEngine::new();
        full.verify = false;
        full.takes_changes = false;
        full.scroll = self.scroll.clone();
        full.viewport_scroll = self.viewport_scroll;
        let key = self.key.expect("laid out");
        full.update(store, styles, key.style_version, key.viewport);
        assert_eq!(
            full.boxes.len(),
            self.boxes.len(),
            "incremental layout: box count"
        );
        let mut report = String::new();
        for (i, (a, b)) in self.boxes.iter().zip(&full.boxes).enumerate() {
            if let Some(field) = reuse::box_difference(&self.boxes, &full.boxes, i) {
                use std::fmt::Write as _;
                let _ = writeln!(
                    report,
                    "the box tree's {field} at box {i} ({:?} {:?}):\n  incremental parent {} children {:?}\n  full        parent {} children {:?}",
                    a.kind, a.node, a.parent, a.children, b.parent, b.children,
                );
                continue;
            }
            let fields = [
                ("node", a.node == b.node),
                ("layout", a.layout == b.layout),
                ("fragments", a.fragments == b.fragments),
                ("hoisted", a.hoisted() == b.hoisted()),
                ("containing block", a.containing_block == b.containing_block),
                ("detailed", a.detailed() == b.detailed()),
                ("origin", self.origins[i] == full.origins[i]),
                (
                    "transform",
                    self.transform(i as u32) == full.transform(i as u32),
                ),
                ("clip", self.clip(i as u32) == full.clip(i as u32)),
            ];
            if let Some((field, _)) = fields.iter().find(|(_, same)| !same) {
                use std::fmt::Write as _;
                let _ = writeln!(
                    report,
                    "the {field} of box {i} ({:?} {:?} {:?}, parent {}, children {:?}, reused {}):\n  incremental {:?} {:?} {:?} {:?}\n  full        {:?} {:?} {:?} {:?}",
                    a.kind,
                    a.node,
                    a.node.and_then(|n| match &store.node(n).ok()?.kind {
                        crate::NodeKind::Element(e) => Some((e.local_name.clone(), e.attributes.get("style").map(str::to_owned), e.attributes.get("class").map(str::to_owned))),
                        _ => None,
                    }),
                    a.parent,
                    a.children.iter().map(|&c| (c, clean.get(c as usize).copied().unwrap_or(false))).collect::<Vec<_>>(),
                    clean.get(i).copied().unwrap_or(false),
                    a.layout,
                    a.fragments,
                    a.hoisted(),
                    self.origins[i],
                    b.layout,
                    b.fragments,
                    b.hoisted(),
                    full.origins[i],
                );
            }
        }
        assert!(
            report.is_empty(),
            "incremental layout differs from a full one in\n{report}"
        );
    }

    /// The accumulated transform of placed box `index`.
    fn transform(&self, index: u32) -> &Affine {
        &self.states[self.placed[index as usize] as usize].0
    }

    /// The clip rect that applies to placed box `index`.
    fn clip(&self, index: u32) -> &Rect<f32> {
        &self.states[self.placed[index as usize] as usize].1
    }

    /// The index of a placing state, adding it unless it is `current`'s.
    fn state(&mut self, current: u32, transform: Affine, clip: Rect<f32>) -> u32 {
        if self.states[current as usize] == (transform, clip) {
            return current;
        }
        self.states.push((transform, clip));
        (self.states.len() - 1) as u32
    }

    fn compute_origins(&mut self) {
        let overflow = self.place_boxes();
        // A scroll offset clamps to the scroll range, which transformed descendants can
        // extend: place the boxes again if those reach elsewhere than the last placing knew.
        // The first placing clamped with the old extents, also when the new ones are empty.
        if overflow != self.transform_overflow {
            self.transform_overflow = overflow;
            self.transform_overflow = self.place_boxes();
        }
    }

    /// The scroll range of box `index`: how far its content reaches past its scrollport,
    /// including transformed descendants.
    fn scroll_range(&self, index: u32) -> (f32, f32) {
        let layout = &self.boxes[index as usize].layout;
        let (mut x, mut y) = (layout.scroll_width(), layout.scroll_height());
        if let Some(&(right, bottom)) = self.transform_overflow.get(&index) {
            let client_width = layout.size.width - layout.border.left - layout.border.right;
            let client_height = layout.size.height - layout.border.top - layout.border.bottom;
            x = x.max(right - client_width);
            y = y.max(bottom - client_height);
        }
        (x, y)
    }

    /// Records a transformed box's bounds (`bounds`, unscrolled) in the overflow of its
    /// nearest scroll container, or in `viewport` when none clips it (a box in a fixed
    /// subtree stays out of the document's overflow). An `overflow: clip` box on the way
    /// drops the axes it clips: its own box already counts in the overflow beyond it.
    /// Like untransformed overflow, this ignores `overflow-clip-margin`.
    /// `propagated` is the body when its `overflow` applies to the viewport.
    fn note_transform_overflow(
        &self,
        index: u32,
        bounds: Rect<f32>,
        propagated: Option<u32>,
        overflow: &mut rustc_hash::FxHashMap<u32, (f32, f32)>,
        viewport: &mut (f32, f32),
    ) {
        let (mut right, mut bottom) = (bounds.right, bounds.bottom);
        let mut a = self.containing_box(index);
        while a != NONE && a != 0 {
            let c = &self.boxes[a as usize];
            if Some(a) != propagated {
                if is_scroll_container(&c.style) {
                    let o = self.origins[a as usize];
                    let entry = overflow.entry(a).or_insert((0.0, 0.0));
                    entry.0 = entry.0.max(right - (o.x + c.layout.border.left));
                    entry.1 = entry.1.max(bottom - (o.y + c.layout.border.top));
                    return;
                }
                let (clip_x, clip_y) = clip_axes(&c.style);
                if clip_x {
                    right = f32::NEG_INFINITY;
                }
                if clip_y {
                    bottom = f32::NEG_INFINITY;
                }
                if right == f32::NEG_INFINITY && bottom == f32::NEG_INFINITY {
                    return;
                }
            }
            a = self.containing_box(a);
        }
        if !self.boxes[index as usize].fixed {
            viewport.0 = viewport.0.max(right);
            viewport.1 = viewport.1.max(bottom);
        }
    }

    /// The body box when the root element's `overflow` is `visible`, so the body's applies
    /// to the viewport rather than clipping it (CSS Overflow 3 §3.3).
    fn propagated_body(&self) -> Option<u32> {
        if self.boxes.is_empty() || clips_overflow(&self.boxes[0].style) {
            return None;
        }
        let body = self.box_of(self.body?)?;
        (self.boxes[body as usize].parent == 0).then_some(body)
    }

    /// The box that box `index` is positioned in: its containing block when hoisted, its
    /// inline formatting context root for a span, else its parent.
    fn containing_box(&self, index: u32) -> u32 {
        let b = &self.boxes[index as usize];
        if b.out_of_flow && b.containing_block != NONE {
            b.containing_block
        } else if b.kind == Kind::Span {
            b.inline_root
        } else {
            b.parent
        }
    }

    /// Places every box (origins, transforms and clips), clamping scroll offsets with the
    /// transformed overflow the last placing found, and returns the overflow it finds.
    fn place_boxes(&mut self) -> rustc_hash::FxHashMap<u32, (f32, f32)> {
        let mut overflow = rustc_hash::FxHashMap::default();
        self.origins.clear();
        self.origins.resize(self.boxes.len(), Point::ZERO);
        self.placed.clear();
        self.placed.resize(self.boxes.len(), 0);
        self.states.clear();
        self.states.push((Affine::IDENTITY, UNCLIPPED));
        self.origins_dirty = false;
        self.scrolled.clear();
        if self.boxes.is_empty() {
            return overflow;
        }
        let mut viewport_overflow = (0.0f32, 0.0f32);
        let stack = vec![(0u32, Point::ZERO, 0, false)];
        self.place_from(stack, &mut overflow, &mut viewport_overflow, None);
        self.placed_states = self.states.len();
        self.viewport_transform_overflow = viewport_overflow;
        overflow
    }

    /// Places the boxes below the scroll containers whose offsets changed since the last
    /// placing: only their descendants move. Places every box again when that changes
    /// the transformed overflow the scroll ranges were clamped with.
    fn place_scrolled(&mut self) {
        // Placing a subtree again adds the states it changes; once those outnumber the
        // boxes, a full placing starts the table afresh.
        if self.states.len() > self.placed_states + self.boxes.len() + 64 {
            self.compute_origins();
            return;
        }
        let scrolled = std::mem::take(&mut self.scrolled);
        let propagated = self.propagated_body();
        let mut visited = Vec::new();
        for id in scrolled {
            let Some(index) = self.box_of(id) else {
                continue;
            };
            let b = &self.boxes[index as usize];
            if index == 0 || Some(index) == propagated || !clips_overflow(&b.style) {
                // Its offset moves nothing.
                continue;
            }
            let origin = self.origins[index as usize];
            let fixed = b.fixed;
            let state = self.child_state(index, propagated);
            let b = &self.boxes[index as usize];
            let mut stack = Vec::with_capacity(b.children.len() + b.hoisted().len());
            self.push_children(index, origin, state, fixed, &mut stack);
            let mut overflow = rustc_hash::FxHashMap::default();
            let mut viewport = (0.0f32, 0.0f32);
            visited.clear();
            visited.push(index);
            self.place_from(stack, &mut overflow, &mut viewport, Some(&mut visited));
            let same = viewport == (0.0, 0.0)
                && visited
                    .iter()
                    .all(|v| overflow.get(v) == self.transform_overflow.get(v));
            if !same {
                self.compute_origins();
                return;
            }
        }
    }

    /// Places the boxes on `stack` and their descendants: each entry is a box with its
    /// containing box's origin, the transform and clip that box gives its children, and
    /// whether that box is in a fixed subtree. Records transformed overflow in `overflow`
    /// and `viewport`, and the boxes placed in `visited`.
    fn place_from(
        &mut self,
        mut stack: Vec<PlaceEntry>,
        overflow: &mut rustc_hash::FxHashMap<u32, (f32, f32)>,
        viewport_overflow: &mut (f32, f32),
        mut visited: Option<&mut Vec<u32>>,
    ) {
        // The root element's `overflow`, or the body's when the root's is `visible`,
        // applies to the viewport rather than clipping that box (CSS Overflow 3 §3.3).
        let propagated = self.propagated_body();
        while let Some((index, parent_origin, parent_state, parent_fixed)) = stack.pop() {
            if let Some(visited) = visited.as_deref_mut() {
                visited.push(index);
            }
            let b = &mut self.boxes[index as usize];
            let fixed = parent_fixed
                || (b.out_of_flow
                    && b.style.clone_position() == style::computed_values::position::T::Fixed);
            b.fixed = fixed;
            let b = &self.boxes[index as usize];
            let mut origin = Point {
                x: parent_origin.x + b.layout.location.x,
                y: parent_origin.y + b.layout.location.y,
            };
            if is_sticky(&b.style) {
                let shift = self.sticky_shift(index, origin, propagated);
                origin.x += shift.x;
                origin.y += shift.y;
            }
            self.origins[index as usize] = origin;
            let rect = Rect {
                left: origin.x,
                top: origin.y,
                right: origin.x + b.layout.size.width,
                bottom: origin.y + b.layout.size.height,
            };
            let state = match transform::box_transform(&b.style, rect) {
                Some(own) => {
                    self.note_transform_overflow(
                        index,
                        own.bounds(rect),
                        propagated,
                        overflow,
                        viewport_overflow,
                    );
                    let (parent_transform, clip) = self.states[parent_state as usize];
                    self.state(parent_state, parent_transform.compose(&own), clip)
                }
                None => parent_state,
            };
            self.placed[index as usize] = state;
            let child_state = self.child_state(index, propagated);
            self.push_children(index, origin, child_state, fixed, &mut stack);
        }
    }

    /// Pushes box `index`'s children for placing in `origin`: its in-flow children, then
    /// the out-of-flow boxes it hoisted, which are positioned against it (the root claims
    /// every box no nearer containing block claimed).
    fn push_children(
        &self,
        index: u32,
        origin: Point<f32>,
        state: u32,
        fixed: bool,
        stack: &mut Vec<PlaceEntry>,
    ) {
        let b = &self.boxes[index as usize];
        for &child in b.children.iter().rev() {
            if !self.boxes[child as usize].out_of_flow {
                stack.push((child, origin, state, fixed));
            }
        }
        for &hoisted in b.hoisted().iter().rev() {
            stack.push((hoisted, origin, state, fixed));
        }
    }

    /// The transform and clip placed box `index` gives its descendants: they scroll with
    /// it and are clipped to its padding box, unless its `overflow` applies to the
    /// viewport (`propagated` is [`Self::propagated_body`]).
    fn child_state(&mut self, index: u32, propagated: Option<u32>) -> u32 {
        let b = &self.boxes[index as usize];
        let state = self.placed[index as usize];
        let (transform, clip) = self.states[state as usize];
        if !clips_overflow(&b.style) || index == 0 || Some(index) == propagated {
            return state;
        }
        let origin = self.origins[index as usize];
        let mut child_transform = transform;
        let mut child_clip = clip;
        let padding_box = Rect {
            left: origin.x + b.layout.border.left,
            top: origin.y + b.layout.border.top,
            right: origin.x + b.layout.size.width - b.layout.border.right,
            bottom: origin.y + b.layout.size.height - b.layout.border.bottom,
        };
        let visible = transform.bounds(padding_box);
        // `overflow: clip` on one axis with `visible` on the other clips that axis only
        // (any other value makes both axes clip).
        use style::computed_values::overflow_x::T as Overflow;
        if b.style.clone_overflow_x() != Overflow::Visible {
            child_clip.left = clip.left.max(visible.left);
            child_clip.right = clip.right.min(visible.right);
        }
        if b.style.clone_overflow_y() != Overflow::Visible {
            child_clip.top = clip.top.max(visible.top);
            child_clip.bottom = clip.bottom.min(visible.bottom);
        }
        if let Some(&(sx, sy)) = b.node.and_then(|n| self.scroll.get(&n)) {
            // Offsets stay within the scrollable overflow as it changes (Chromium clamps
            // them after layout).
            let range = self.scroll_range(index);
            let (sx, sy) = clamp_scroll_offset(&b.layout, range, sx, sy);
            child_transform = transform.compose(&Affine::translate(-sx as f64, -sy as f64));
        }
        self.state(state, child_transform, child_clip)
    }

    /// Records the viewport's scroll offset, which sticky boxes against it follow.
    pub fn set_viewport_scroll(&mut self, x: f32, y: f32) {
        if self.viewport_scroll != (x, y) {
            self.viewport_scroll = (x, y);
            self.origins_dirty = true;
        }
    }

    /// The offset of the sticky box at `index` from its in-flow position at `origin` (CSS
    /// Positioned Layout 3 §3.4): it moves to keep its `top`, `right`, `bottom` and `left`
    /// insets inside its nearest scrollport (the viewport when no ancestor scrolls), but
    /// never outside its containing block's content box. Origins are unscrolled, so the
    /// scrollport is offset by its scroll position instead.
    fn sticky_shift(&self, index: u32, origin: Point<f32>, propagated: Option<u32>) -> Point<f32> {
        use taffy::{CoreStyle as _, MaybeResolve as _};
        let b = &self.boxes[index as usize];
        if b.parent == NONE {
            // The root element has no containing block box to stick within.
            return Point::ZERO;
        }
        // The nearest ancestor scroll container, or the viewport.
        let mut scrollport = None;
        let mut ancestor = b.parent;
        while ancestor != NONE && ancestor != 0 {
            let a = &self.boxes[ancestor as usize];
            if Some(ancestor) != propagated && is_scroll_container(&a.style) {
                let o = self.origins[ancestor as usize];
                let (sx, sy) = a
                    .node
                    .and_then(|n| self.scroll.get(&n))
                    .map(|&(x, y)| {
                        clamp_scroll_offset(&a.layout, self.scroll_range(ancestor), x, y)
                    })
                    .unwrap_or((0.0, 0.0));
                let l = &a.layout;
                scrollport = Some(Rect {
                    left: o.x + l.border.left + sx,
                    top: o.y + l.border.top + sy,
                    right: o.x + l.size.width - l.border.right + sx,
                    bottom: o.y + l.size.height - l.border.bottom + sy,
                });
                break;
            }
            ancestor = a.parent;
        }
        let scrollport = scrollport.unwrap_or_else(|| {
            let (width, height) = self.key.map_or((0, 0), |k| k.viewport);
            let (sx, sy) = self.viewport_scroll;
            Rect {
                left: sx,
                top: sy,
                right: sx + width as f32,
                bottom: sy + height as f32,
            }
        });
        let style = tree::BoxStyle::new(&*b.style, b.flags);
        let inset = style.inset();
        let width = scrollport.right - scrollport.left;
        let height = scrollport.bottom - scrollport.top;
        let top = inset.top.maybe_resolve(Some(height), tree::resolve_calc);
        let bottom = inset.bottom.maybe_resolve(Some(height), tree::resolve_calc);
        let left = inset.left.maybe_resolve(Some(width), tree::resolve_calc);
        let right = inset.right.maybe_resolve(Some(width), tree::resolve_calc);
        // The containing block's content box limits the movement, less the box's margins.
        // When the containing block is the scroll container, its whole scrollable content
        // does, as in Chromium. A table cell, row or row group sticks within its table.
        let mut cb = b.parent;
        if is_table_part(&b.style) {
            while cb != NONE && is_table_part(&self.boxes[cb as usize].style) {
                cb = self.boxes[cb as usize].parent;
            }
            if cb == NONE {
                cb = b.parent;
            }
        }
        let parent = &self.boxes[cb as usize];
        let p = self.origins[cb as usize];
        let pl = &parent.layout;
        let m = b.layout.margin;
        let (extra_x, extra_y) = if ancestor == cb {
            (pl.scroll_width(), pl.scroll_height())
        } else {
            (0.0, 0.0)
        };
        let limit = Rect {
            left: p.x + pl.border.left + pl.padding.left + m.left,
            top: p.y + pl.border.top + pl.padding.top + m.top,
            right: p.x + pl.size.width - pl.border.right - pl.padding.right - m.right + extra_x,
            bottom: p.y + pl.size.height - pl.border.bottom - pl.padding.bottom - m.bottom
                + extra_y,
        };
        let axis = |start: f32,
                    size: f32,
                    view_start: f32,
                    view_end: f32,
                    inset_start: Option<f32>,
                    inset_end: Option<f32>,
                    limit_start: f32,
                    limit_end: f32| {
            let mut shift = 0.0f32;
            if let Some(inset) = inset_end {
                let over = start + size - (view_end - inset);
                if over > 0.0 {
                    shift = -over.min((start - limit_start).max(0.0));
                }
            }
            if let Some(inset) = inset_start {
                let under = view_start + inset - start;
                if under > 0.0 {
                    shift = under.min((limit_end - (start + size)).max(0.0));
                }
            }
            shift
        };
        Point {
            x: axis(
                origin.x,
                b.layout.size.width,
                scrollport.left,
                scrollport.right,
                left,
                right,
                limit.left,
                limit.right,
            ),
            y: axis(
                origin.y,
                b.layout.size.height,
                scrollport.top,
                scrollport.bottom,
                top,
                bottom,
                limit.top,
                limit.bottom,
            ),
        }
    }

    /// Records the scroll offset of `id`; client rects and hit tests below it follow.
    pub fn set_scroll(&mut self, id: NodeId, x: f32, y: f32) {
        let changed = if x == 0.0 && y == 0.0 {
            self.scroll.remove(&id).is_some()
        } else {
            self.scroll.insert(id, (x, y)) != Some((x, y))
        };
        if changed && !self.origins_dirty && !self.scrolled.contains(&id) {
            self.scrolled.push(id);
        }
    }

    fn box_of(&self, id: NodeId) -> Option<u32> {
        let index = *self.node_box.get(id.index())?;
        if index == NONE {
            return None;
        }
        let b = self.boxes.get(index as usize)?;
        (b.node == Some(id)).then_some(index)
    }

    pub(crate) fn container_size(
        &self,
        id: NodeId,
    ) -> Option<euclid::default::Size2D<Option<app_units::Au>>> {
        use style::values::specified::box_::ContainerType;
        let b = &self.boxes[self.box_of(id)? as usize];
        let style = b.style.get_box();
        if b.kind == Kind::Span
            || !style.container_type.is_size_container_type()
            || !crate::stylo::supports_size_containment(style.get_display())
        {
            return None;
        }
        // A change on an ineligible axis cannot affect the resolved units.
        let both = style.container_type.intersects(ContainerType::SIZE);
        let horizontal = b.style.writing_mode.is_horizontal();
        let size = b.layout.content_box_size();
        Some(euclid::default::Size2D::new(
            (both || horizontal).then(|| app_units::Au::from_f32_px(size.width)),
            (both || !horizontal).then(|| app_units::Au::from_f32_px(size.height)),
        ))
    }

    /// The geometry of the principal box of `id`, or `None` when it generates no box.
    pub fn geometry(&self, id: NodeId) -> Option<BoxGeometry> {
        let index = self.box_of(id)?;
        let b = &self.boxes[index as usize];
        let fixed = self.in_fixed_subtree(index);
        if b.kind == Kind::Span {
            let root = b.inline_root as usize;
            let origin = self.origins[root];
            let bounds = union(&b.fragments)?;
            let (border, padding) = border_and_padding(&b.style);
            let rect = Rect {
                left: origin.x + bounds.left,
                top: origin.y + bounds.top,
                right: origin.x + bounds.right,
                bottom: origin.y + bounds.bottom,
            };
            return Some(BoxGeometry {
                x: rect.left,
                y: rect.top,
                width: bounds.right - bounds.left,
                height: bounds.bottom - bounds.top,
                border,
                padding,
                scroll_width: 0.0,
                scroll_height: 0.0,
                scroll_reversed_x: false,
                scroll_reversed_y: false,
                position_fixed: fixed,
                transformed: self.transform(root as u32).bounds(rect),
                margin: Rect::zero(),
                inline: true,
                zoom: b.style.effective_zoom.value(),
            });
        }
        let origin = self.origins[index as usize];
        let layout = &b.layout;
        let client_width = layout.size.width - layout.border.left - layout.border.right;
        let client_height = layout.size.height - layout.border.top - layout.border.bottom;
        let range = self.scroll_range(index);
        Some(BoxGeometry {
            x: origin.x,
            y: origin.y,
            width: layout.size.width,
            height: layout.size.height,
            border: layout.border,
            padding: layout.padding,
            scroll_width: client_width + range.0,
            scroll_height: client_height + range.1,
            scroll_reversed_x: layout.scrollable_overflow_rect.is_reversed().x,
            scroll_reversed_y: layout.scrollable_overflow_rect.is_reversed().y,
            position_fixed: fixed,
            transformed: self.transform(index).bounds(Rect {
                left: origin.x,
                top: origin.y,
                right: origin.x + layout.size.width,
                bottom: origin.y + layout.size.height,
            }),
            margin: layout.margin,
            inline: false,
            zoom: b.style.effective_zoom.value(),
        })
    }

    /// getComputedStyle's resolved `left`, `right`, `top` and `bottom` of a positioned box,
    /// as Chromium reports them (`ComputedStyleUtils::ValueForPositionOffset`): an inset
    /// that isn't `auto` resolves its percentages against the containing block, and an
    /// `auto` one reports where layout put the box: its margin edge's offset from the
    /// containing block's padding box when absolutely positioned, minus the opposite
    /// inset (or 0) when relatively positioned. A sticky box's `auto` stays `auto` (NaN).
    /// Like Chromium's `ZoomAdjustedPixelValue`, the values are in the box's own CSS px,
    /// divided by its effective `zoom`; a fixed length reports exactly what was specified.
    /// None for a static box or one without a principal box (the computed value applies).
    pub fn insets(&self, id: NodeId) -> Option<[f32; 4]> {
        use style::computed_values::position::T as Position;
        use taffy::MaybeResolve;
        let index = self.box_of(id)?;
        let b = &self.boxes[index as usize];
        let position = b.style.clone_position();
        if position == Position::Static {
            return None;
        }
        let inset = stylo_taffy::convert::inset_rect(&b.style);
        // Chromium resolves percentages and calc() to its 1/64 px layout units, truncating
        // (`ValueForLength`); a fixed length keeps its float value.
        let units = |px: f32| (px * 64.0).trunc() / 64.0;
        let exact = |value: taffy::LengthPercentageAuto, basis: f32| {
            value.maybe_resolve(Some(basis), tree::resolve_calc)
        };
        let resolve = |value: taffy::LengthPercentageAuto, basis: f32| {
            let px = exact(value, basis);
            if value.into_raw().tag() == taffy::CompactLength::LENGTH_TAG {
                px
            } else {
                px.map(units)
            }
        };
        let (width, height) = self.key.map_or((0, 0), |k| k.viewport);
        let viewport = (width as f32, height as f32);
        let padding_box = |cb: &LBox| {
            let l = &cb.layout;
            (
                l.size.width - l.border.left - l.border.right,
                l.size.height - l.border.top - l.border.bottom,
            )
        };
        let [left, right, top, bottom] = match position {
            Position::Absolute | Position::Fixed if b.kind != Kind::Span => {
                // The root claims out-of-flow boxes no nearer containing block claimed:
                // their containing block is the initial one, the viewport at the origin.
                let cb = (b.containing_block != NONE && b.containing_block != 0)
                    .then(|| &self.boxes[b.containing_block as usize]);
                let (cb_x, cb_y, (cb_w, cb_h)) = match cb {
                    Some(cb) => {
                        let o = self.origins[b.containing_block as usize];
                        (
                            o.x + cb.layout.border.left,
                            o.y + cb.layout.border.top,
                            padding_box(cb),
                        )
                    }
                    None => (0.0, 0.0, viewport),
                };
                let l = &b.layout;
                let o = self.origins[index as usize];
                let used_left = o.x - l.margin.left - cb_x;
                let used_top = o.y - l.margin.top - cb_y;
                [
                    resolve(inset.left, cb_w).unwrap_or(used_left),
                    resolve(inset.right, cb_w).unwrap_or(
                        cb_w - used_left - l.margin.left - l.size.width - l.margin.right,
                    ),
                    resolve(inset.top, cb_h).unwrap_or(used_top),
                    resolve(inset.bottom, cb_h).unwrap_or(
                        cb_h - used_top - l.margin.top - l.size.height - l.margin.bottom,
                    ),
                ]
            }
            Position::Sticky => {
                // Percentages resolve against the nearest scrollport (the viewport when
                // no ancestor scrolls).
                let mut scrollport = viewport;
                let mut a = b.parent;
                while a != NONE {
                    let ancestor = &self.boxes[a as usize];
                    if a != 0 && is_scroll_container(&ancestor.style) {
                        scrollport = padding_box(ancestor);
                        break;
                    }
                    a = ancestor.parent;
                }
                [
                    resolve(inset.left, scrollport.0).unwrap_or(f32::NAN),
                    resolve(inset.right, scrollport.0).unwrap_or(f32::NAN),
                    resolve(inset.top, scrollport.1).unwrap_or(f32::NAN),
                    resolve(inset.bottom, scrollport.1).unwrap_or(f32::NAN),
                ]
            }
            _ => {
                // Relative (and an out-of-flow span, which lays out as relative): against
                // the containing block's content box, its parent's.
                let (cb_w, cb_h) = if b.parent == NONE {
                    viewport
                } else {
                    let p = &self.boxes[b.parent as usize].layout;
                    let (w, h) = padding_box(&self.boxes[b.parent as usize]);
                    (
                        w - p.padding.left - p.padding.right,
                        h - p.padding.top - p.padding.bottom,
                    )
                };
                // An `auto` side reports the negated opposite one, which Chromium resolves
                // in floats (`FloatValueForLength`), without truncating to layout units.
                let pair = |start: taffy::LengthPercentageAuto,
                            end: taffy::LengthPercentageAuto,
                            basis: f32| {
                    match (resolve(start, basis), resolve(end, basis)) {
                        (None, None) => (0.0, 0.0),
                        (Some(s), None) => (s, -exact(start, basis).unwrap_or(s)),
                        (None, Some(e)) => (-exact(end, basis).unwrap_or(e), e),
                        (Some(s), Some(e)) => (s, e),
                    }
                };
                let (left, right) = pair(inset.left, inset.right, cb_w);
                let (top, bottom) = pair(inset.top, inset.bottom, cb_h);
                [left, right, top, bottom]
            }
        };
        // Layout runs in zoomed px; getComputedStyle reports the element's own CSS px.
        let zoom = b.style.effective_zoom.value();
        Some([left, right, top, bottom].map(|v| v / zoom))
    }

    /// The border boxes of the fragments of `id` (one per line for a span), relative to the
    /// initial containing block.
    pub fn fragments(&self, id: NodeId) -> Option<Vec<Rect<f32>>> {
        let index = self.box_of(id)?;
        let b = &self.boxes[index as usize];
        if b.kind == Kind::Span {
            let origin = self.origins[b.inline_root as usize];
            let transform = *self.transform(b.inline_root);
            return Some(
                b.fragments
                    .iter()
                    .map(|r| {
                        transform.bounds(Rect {
                            left: r.left + origin.x,
                            right: r.right + origin.x,
                            top: r.top + origin.y,
                            bottom: r.bottom + origin.y,
                        })
                    })
                    .collect(),
            );
        }
        Some(vec![self.geometry(id)?.transformed])
    }

    /// The size of the initial containing block's scrollable overflow (the document's
    /// `scrollWidth`/`scrollHeight`).
    pub fn document_scroll_size(&self) -> (f32, f32) {
        let Some(root) = self.boxes.first() else {
            return (0.0, 0.0);
        };
        let (width, height) = self.key.map_or((0, 0), |k| k.viewport);
        let origin = root.layout.location;
        let overflow = root.layout.scrollable_overflow_rect;
        let mut right = origin.x + root.layout.margin.right + overflow.right();
        let mut bottom = origin.y + root.layout.margin.bottom + overflow.bottom();
        // The overflow of a body whose `overflow` applies to the viewport, which Taffy laid
        // out as a scroll container.
        if let Some(body) = self.propagated_body() {
            let l = &self.boxes[body as usize].layout;
            let overflow = l.scrollable_overflow_rect;
            right = right.max(origin.x + l.location.x + l.border.left + overflow.right());
            bottom = bottom.max(origin.y + l.location.y + l.border.top + overflow.bottom());
        }
        // Absolutely positioned boxes the initial containing block contains (not fixed ones,
        // which the viewport does).
        for &h in root.hoisted() {
            let b = &self.boxes[h as usize];
            if b.style.clone_position() == style::computed_values::position::T::Fixed {
                continue;
            }
            let l = &b.layout;
            let (mut w, mut h) = (l.size.width, l.size.height);
            if !clips_overflow(&b.style) {
                w = w.max(l.border.left + l.scrollable_overflow_rect.right());
                h = h.max(l.border.top + l.scrollable_overflow_rect.bottom());
            }
            right = right.max(origin.x + l.location.x + w);
            bottom = bottom.max(origin.y + l.location.y + h);
        }
        // Transformed boxes no scroll container clips.
        right = right.max(self.viewport_transform_overflow.0);
        bottom = bottom.max(self.viewport_transform_overflow.1);
        (
            right.max(root.layout.size.width).max(width as f32),
            bottom
                .max(origin.y + root.layout.size.height + root.layout.margin.bottom)
                .max(height as f32),
        )
    }

    /// Whether box `index` is in a `position: fixed` subtree ([`LBox::fixed`]).
    fn in_fixed_subtree(&self, index: u32) -> bool {
        let b = &self.boxes[index as usize];
        if b.kind == Kind::Span {
            self.boxes[b.inline_root as usize].fixed
        } else {
            b.fixed
        }
    }
}

/// A box to place: its index, its containing box's origin, the placing state (transform
/// and clip) that box gives its children, and whether that box is in a fixed subtree.
type PlaceEntry = (u32, Point<f32>, u32, bool);

/// The clip of a box no ancestor clips.
const UNCLIPPED: Rect<f32> = Rect {
    left: f32::NEG_INFINITY,
    right: f32::INFINITY,
    top: f32::NEG_INFINITY,
    bottom: f32::INFINITY,
};

fn is_sticky(style: &ComputedValues) -> bool {
    matches!(
        style.clone_position(),
        style::computed_values::position::T::Sticky
    )
}

/// Whether a box with `style` is a table cell, row or row group, which sticks within its
/// table.
fn is_table_part(style: &ComputedValues) -> bool {
    use style::values::specified::box_::Display;
    matches!(
        style.clone_display(),
        Display::TableCell
            | Display::TableRow
            | Display::TableRowGroup
            | Display::TableHeaderGroup
            | Display::TableFooterGroup
    )
}

/// Whether a box with `style` is a scroll container: `overflow` other than `visible` or
/// `clip` on either axis.
pub(super) fn is_scroll_container(style: &ComputedValues) -> bool {
    use style::computed_values::overflow_x::T as Overflow;
    let scrolls = |o| matches!(o, Overflow::Hidden | Overflow::Auto | Overflow::Scroll);
    scrolls(style.clone_overflow_x()) || scrolls(style.clone_overflow_y())
}

/// The axes on which `overflow: clip` clips a box's descendants.
fn clip_axes(style: &ComputedValues) -> (bool, bool) {
    use style::computed_values::overflow_x::T as Overflow;
    (
        matches!(style.clone_overflow_x(), Overflow::Clip),
        matches!(style.clone_overflow_y(), Overflow::Clip),
    )
}

/// Whether a box with `style` clips its descendants to its padding box.
fn clips_overflow(style: &ComputedValues) -> bool {
    use style::computed_values::overflow_x::T as Overflow;
    !matches!(style.clone_overflow_x(), Overflow::Visible)
        || !matches!(style.clone_overflow_y(), Overflow::Visible)
}

fn union(rects: &[Rect<f32>]) -> Option<Rect<f32>> {
    rects.iter().copied().reduce(Rect::union)
}

/// The border widths and padding of a box, with percentages resolved to zero.
fn border_and_padding(style: &ComputedValues) -> (Rect<f32>, Rect<f32>) {
    use taffy::{CoreStyle, ResolveOrZero};
    let s = stylo_taffy::TaffyStyloStyle::new(style, StyleFlags::empty());
    (
        s.border().resolve_or_zero(None, tree::resolve_calc),
        s.padding().resolve_or_zero(None, tree::resolve_calc),
    )
}

/// Clamps a scroll offset to the box's scroll range: `[0, overflow]`, or `[-overflow, 0]` on
/// an axis whose scroll origin is at the end edge.
fn clamp_scroll_offset(layout: &taffy::Layout, range: (f32, f32), x: f32, y: f32) -> (f32, f32) {
    let reversed = layout.scrollable_overflow_rect.is_reversed();
    let clamp = |value: f32, max: f32, reversed: bool| {
        let max = max.max(0.0);
        if reversed {
            value.clamp(-max, 0.0)
        } else {
            value.clamp(0.0, max)
        }
    };
    (clamp(x, range.0, reversed.x), clamp(y, range.1, reversed.y))
}
