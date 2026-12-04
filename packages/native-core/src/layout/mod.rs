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
mod clip_path;
mod fieldset;
mod hit;
mod inline;
mod replaced;
mod reuse;
mod table;
pub(crate) mod text;
mod transform;
mod tree;

#[cfg(test)]
mod tests;

use style::properties::ComputedValues;
use style::servo_arc::Arc;
use style::Atom;
#[allow(unused_imports)]
use stylo_taffy::CopyStyleGetters as _;
use stylo_taffy::StyleFlags;
use taffy::{AvailableSpace, DetailedLayoutInfo, Layout, Point, Rect, Size};

use crate::stylo::StyleEngine;
use crate::{DocumentStore, NodeId};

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

pub(crate) struct LBox {
    pub node: Option<NodeId>,
    pub kind: Kind,
    pub style: Arc<ComputedValues>,
    /// The style Taffy lays the box out with when it differs from `style`: an image's
    /// without the `aspect-ratio` its natural ratio overrides
    /// ([`crate::stylo::StyleEngine::without_aspect_ratio`]).
    pub layout_style: Option<Arc<ComputedValues>>,
    pub flags: StyleFlags,
    /// The box this box is a child of in the box tree.
    pub parent: u32,
    /// Children laid out by this box's algorithm: in-flow and out-of-flow boxes, and for an
    /// inline formatting context root, its atomic inline boxes.
    pub children: Vec<u32>,
    pub inline: Option<Box<InlineContent>>,
    pub replaced: Option<Replaced>,
    pub out_of_flow: bool,
    pub cache: cache::ExactCache,
    pub layout: Layout,
    pub hoisted: Vec<u32>,
    /// For a hoisted out-of-flow box, the containing block box it is positioned against.
    pub containing_block: u32,
    pub detailed: DetailedLayoutInfo<Atom>,
    /// For a span: its inline formatting context root, and its fragments' border boxes,
    /// relative to that root's border box.
    pub inline_root: u32,
    pub fragments: Vec<Rect<f32>>,
    /// For a table cell: its `colspan`.
    pub col_span: u16,
    /// For a text field or textarea: its value, laid out as its scrollable content.
    pub control_text: Option<Box<str>>,
    /// A text control's placeholder, which `field-sizing: content` sizes an empty one to.
    pub control_placeholder: Option<Box<str>>,
    /// An editing host (Chromium's `LayoutBlock::HasLineIfEmpty`): with no lines of its
    /// own it is still one line tall, so the caret has somewhere to go.
    pub line_if_empty: bool,
    /// A fieldset with a rendered legend among its children ([`fieldset`]).
    pub fieldset: bool,
    /// A fieldset's rendered legend: its first `<legend>` child, in flow.
    pub rendered_legend: bool,
    /// Whether the box is in a `position: fixed` subtree (itself or a box it is
    /// positioned in is fixed), so it stays put when the document scrolls. Set when boxes
    /// are placed; spans read their inline formatting context root's.
    pub fixed: bool,
}

impl LBox {
    fn new(node: Option<NodeId>, kind: Kind, style: Arc<ComputedValues>, parent: u32) -> Self {
        let out_of_flow = matches!(
            stylo_taffy::CopyStyleGetters::clone_position(&*style),
            style::computed_values::position::T::Absolute
                | style::computed_values::position::T::Fixed
        ) && kind != Kind::Span;
        Self {
            node,
            kind,
            style,
            layout_style: None,
            flags: StyleFlags::empty(),
            parent,
            children: Vec::new(),
            inline: None,
            replaced: None,
            out_of_flow,
            cache: cache::ExactCache::default(),
            layout: Layout::new(),
            hoisted: Vec::new(),
            containing_block: NONE,
            detailed: DetailedLayoutInfo::None,
            inline_root: NONE,
            fragments: Vec::new(),
            col_span: 1,
            control_text: None,
            control_placeholder: None,
            line_if_empty: false,
            fieldset: false,
            rendered_legend: false,
            fixed: false,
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
    /// The accumulated transform of each box (its own and its ancestors').
    transforms: Vec<Affine>,
    /// The clip rect that applies to each box, in the space of its transformed rect:
    /// the padding boxes of the scroll containers and `overflow: hidden|clip` boxes
    /// around it.
    clips: Vec<Rect<f32>>,
    /// Scroll offsets of scroll containers, set by the runtime.
    scroll: rustc_hash::FxHashMap<NodeId, (f32, f32)>,
    /// For scroll containers with transformed descendants: how far those descendants'
    /// transformed border boxes reach right and down from the padding box's origin,
    /// which Taffy's scrollable overflow leaves out (CSS Overflow 3 §2.2). Empty unless a
    /// box inside a scroll container has a transform.
    transform_overflow: rustc_hash::FxHashMap<u32, (f32, f32)>,
    /// The viewport's scroll offset (the document's, which the runtime keeps); sticky
    /// boxes whose scrollport is the viewport follow it.
    viewport_scroll: (f32, f32),
    origins_dirty: bool,
    /// The document's body element, whose `overflow` can propagate to the viewport.
    body: Option<NodeId>,
    /// Boxes in painting order and their `clip-path` owners, built on the first hit test
    /// after a layout.
    paint_order: std::cell::RefCell<Option<hit::PaintOrder>>,
    key: Option<LayoutKey>,
    /// Counts the layouts that could change any box's geometry: every one but those that
    /// found the whole box tree unchanged and the viewport the same.
    generation: u64,
    /// Whether to check each incremental layout against a full one (see [`reuse`]).
    verify: bool,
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
            transforms: Vec::new(),
            clips: Vec::new(),
            scroll: Default::default(),
            transform_overflow: Default::default(),
            viewport_scroll: (0.0, 0.0),
            origins_dirty: false,
            body: None,
            paint_order: Default::default(),
            key: None,
            generation: 0,
            verify: cfg!(debug_assertions)
                || std::env::var_os("NATIVE_DOM_LAYOUT_VERIFY").is_some_and(|v| v != "0"),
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
    pub fn update(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        style_version: f64,
        viewport: (u32, u32),
    ) {
        let key = LayoutKey {
            style_version,
            style_flushes: styles.stats.restyles,
            layout_version: store.layout_version(),
            viewport,
        };
        if self.key == Some(key) {
            if self.origins_dirty {
                self.compute_origins();
            }
            return;
        }
        let same_viewport = self.key.is_some_and(|k| k.viewport == viewport);
        self.key = Some(key);
        self.paint_order.replace(None);
        self.stats.layouts += 1;
        let start = std::time::Instant::now();
        self.body = Some(store.body());
        let mut old_boxes = std::mem::take(&mut self.boxes);
        let old_node_box = std::mem::take(&mut self.node_box);
        build::build(self, store, styles);
        // The viewport is the root's available space; a new one lays everything out again.
        let reuse = if same_viewport {
            reuse::carry_over(&mut self.boxes, &mut old_boxes, &old_node_box)
        } else {
            reuse::Reuse {
                root_clean: false,
                clean_boxes: 0,
                clean: Vec::new(),
            }
        };
        drop(old_boxes);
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
        if self.verify && reuse.clean_boxes > 0 {
            self.verify_full(store, styles, &reuse.clean);
        }
    }

    /// Lays the document out again from scratch and panics where the result differs from
    /// this (incremental) layout. The box trees are built the same way, so boxes compare
    /// index by index.
    fn verify_full(&self, store: &DocumentStore, styles: &StyleEngine, clean: &[bool]) {
        let mut full = LayoutEngine::new();
        full.verify = false;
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
            let fields = [
                ("node", a.node == b.node),
                ("layout", a.layout == b.layout),
                ("fragments", a.fragments == b.fragments),
                ("hoisted", a.hoisted == b.hoisted),
                ("containing block", a.containing_block == b.containing_block),
                ("detailed", a.detailed == b.detailed),
                ("origin", self.origins[i] == full.origins[i]),
                ("transform", self.transforms[i] == full.transforms[i]),
                ("clip", self.clips[i] == full.clips[i]),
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
                    a.hoisted,
                    self.origins[i],
                    b.layout,
                    b.fragments,
                    b.hoisted,
                    full.origins[i],
                );
            }
        }
        assert!(
            report.is_empty(),
            "incremental layout differs from a full one in\n{report}"
        );
    }

    fn compute_origins(&mut self) {
        let overflow = self.place_boxes();
        // A scroll offset clamps to the scroll range, which transformed descendants can
        // extend: place the boxes again if those reach elsewhere than the last placing knew.
        if overflow != self.transform_overflow {
            let again = !overflow.is_empty();
            self.transform_overflow = overflow;
            if again {
                self.transform_overflow = self.place_boxes();
            }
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
    /// nearest scroll container other than the viewport.
    fn note_transform_overflow(
        &self,
        index: u32,
        bounds: Rect<f32>,
        overflow: &mut rustc_hash::FxHashMap<u32, (f32, f32)>,
    ) {
        let mut a = self.containing_box(index);
        while a != NONE && a != 0 {
            let c = &self.boxes[a as usize];
            if is_scroll_container(&c.style) {
                let o = self.origins[a as usize];
                let right = bounds.right - (o.x + c.layout.border.left);
                let bottom = bounds.bottom - (o.y + c.layout.border.top);
                let entry = overflow.entry(a).or_insert((0.0, 0.0));
                entry.0 = entry.0.max(right);
                entry.1 = entry.1.max(bottom);
                return;
            }
            a = self.containing_box(a);
        }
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
        self.transforms.clear();
        self.transforms.resize(self.boxes.len(), Affine::IDENTITY);
        const UNCLIPPED: Rect<f32> = Rect {
            left: f32::NEG_INFINITY,
            right: f32::INFINITY,
            top: f32::NEG_INFINITY,
            bottom: f32::INFINITY,
        };
        self.clips.clear();
        self.clips.resize(self.boxes.len(), UNCLIPPED);
        self.origins_dirty = false;
        if self.boxes.is_empty() {
            return overflow;
        }
        // The root element's `overflow`, or the body's when the root's is `visible`,
        // applies to the viewport rather than clipping that box (CSS Overflow 3 §3.3).
        let root_propagates = !clips_overflow(&self.boxes[0].style);
        let body = self
            .body
            .filter(|&body| {
                self.box_of(body)
                    .is_some_and(|b| self.boxes[b as usize].parent == 0)
            })
            .and_then(|body| self.box_of(body));
        let mut stack = vec![(0u32, Point::ZERO, Affine::IDENTITY, UNCLIPPED, false)];
        while let Some((index, parent_origin, parent_transform, clip, parent_fixed)) = stack.pop() {
            let b = &mut self.boxes[index as usize];
            let fixed = parent_fixed
                || (b.out_of_flow
                    && stylo_taffy::CopyStyleGetters::clone_position(&*b.style)
                        == style::computed_values::position::T::Fixed);
            b.fixed = fixed;
            let b = &self.boxes[index as usize];
            let mut origin = Point {
                x: parent_origin.x + b.layout.location.x,
                y: parent_origin.y + b.layout.location.y,
            };
            if is_sticky(&b.style) {
                let shift = self.sticky_shift(index, origin, root_propagates, body);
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
            let transform = match transform::box_transform(&b.style, rect) {
                Some(own) => {
                    self.note_transform_overflow(index, own.bounds(rect), &mut overflow);
                    parent_transform.compose(&own)
                }
                None => parent_transform,
            };
            self.transforms[index as usize] = transform;
            self.clips[index as usize] = clip;
            // Descendants scroll with the box and are clipped to its padding box.
            let mut child_transform = transform;
            let mut child_clip = clip;
            let propagated = index == 0 || (root_propagates && Some(index) == body);
            if clips_overflow(&b.style) && !propagated {
                let padding_box = Rect {
                    left: rect.left + b.layout.border.left,
                    top: rect.top + b.layout.border.top,
                    right: rect.right - b.layout.border.right,
                    bottom: rect.bottom - b.layout.border.bottom,
                };
                let visible = transform.bounds(padding_box);
                // `overflow: clip` on one axis with `visible` on the other clips that axis
                // only (any other value makes both axes clip).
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
                    // Offsets stay within the scrollable overflow as it changes (Chromium
                    // clamps them after layout).
                    let range = self.scroll_range(index);
                    let (sx, sy) = clamp_scroll_offset(&b.layout, range, sx, sy);
                    child_transform =
                        transform.compose(&Affine([1.0, 0.0, 0.0, 1.0, -sx as f64, -sy as f64]));
                }
            }
            // Out-of-flow boxes are positioned against the containing block that hoisted
            // them (the root claims every box no nearer containing block claimed).
            for &child in b.children.iter().rev() {
                if !self.boxes[child as usize].out_of_flow {
                    stack.push((child, origin, child_transform, child_clip, fixed));
                }
            }
            for &hoisted in b.hoisted.iter().rev() {
                stack.push((hoisted, origin, child_transform, child_clip, fixed));
            }
        }
        overflow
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
    fn sticky_shift(
        &self,
        index: u32,
        origin: Point<f32>,
        root_propagates: bool,
        body: Option<u32>,
    ) -> Point<f32> {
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
            let propagated = root_propagates && Some(ancestor) == body;
            if !propagated && is_scroll_container(&a.style) {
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
        // does, as in Chromium.
        let parent = &self.boxes[b.parent as usize];
        let p = self.origins[b.parent as usize];
        let pl = &parent.layout;
        let m = b.layout.margin;
        let (extra_x, extra_y) = if ancestor == b.parent {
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
        if x == 0.0 && y == 0.0 {
            if self.scroll.remove(&id).is_some() {
                self.origins_dirty = true;
            }
        } else if self.scroll.insert(id, (x, y)) != Some((x, y)) {
            self.origins_dirty = true;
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

    /// The geometry of the principal box of `id`, or `None` when it generates no box.
    pub fn geometry(&self, id: NodeId) -> Option<BoxGeometry> {
        let index = self.box_of(id)?;
        let b = &self.boxes[index as usize];
        let fixed = self.in_fixed_subtree(index);
        if b.kind == Kind::Span {
            let root = b.inline_root as usize;
            let origin = self.origins[root];
            let bounds = union(&b.fragments)?;
            let border = resolve_rect(&b.style, Kind::Span, true);
            let padding = resolve_rect(&b.style, Kind::Span, false);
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
                transformed: self.transforms[root].bounds(rect),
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
            transformed: self.transforms[index as usize].bounds(Rect {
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
        let position = stylo_taffy::CopyStyleGetters::clone_position(&*b.style);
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
            let transform = self.transforms[b.inline_root as usize];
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
        let overflow = root.layout.scrollable_overflow_rect;
        let right = root.layout.location.x + root.layout.margin.right + overflow.right();
        let bottom = root.layout.location.y + root.layout.margin.bottom + overflow.bottom();
        (
            right.max(root.layout.size.width).max(width as f32),
            bottom
                .max(root.layout.location.y + root.layout.size.height + root.layout.margin.bottom)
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

fn is_sticky(style: &ComputedValues) -> bool {
    matches!(
        stylo_taffy::CopyStyleGetters::clone_position(style),
        style::computed_values::position::T::Sticky
    )
}

/// Whether a box with `style` is a scroll container: `overflow` other than `visible` or
/// `clip` on either axis.
fn is_scroll_container(style: &ComputedValues) -> bool {
    use style::computed_values::overflow_x::T as Overflow;
    use stylo_taffy::CopyStyleGetters as _;
    let scrolls = |o| matches!(o, Overflow::Hidden | Overflow::Auto | Overflow::Scroll);
    scrolls(style.clone_overflow_x()) || scrolls(style.clone_overflow_y())
}

/// Whether a box with `style` clips its descendants to its padding box.
fn clips_overflow(style: &ComputedValues) -> bool {
    use style::computed_values::overflow_x::T as Overflow;
    use stylo_taffy::CopyStyleGetters as _;
    !matches!(style.clone_overflow_x(), Overflow::Visible)
        || !matches!(style.clone_overflow_y(), Overflow::Visible)
}

fn union(rects: &[Rect<f32>]) -> Option<Rect<f32>> {
    let mut iter = rects.iter();
    let first = *iter.next()?;
    Some(iter.fold(first, |acc, r| Rect {
        left: acc.left.min(r.left),
        right: acc.right.max(r.right),
        top: acc.top.min(r.top),
        bottom: acc.bottom.max(r.bottom),
    }))
}

/// The border widths (`border`) or padding of a box whose percentages resolve to zero.
fn resolve_rect(style: &ComputedValues, _kind: Kind, border: bool) -> Rect<f32> {
    use taffy::{CoreStyle, ResolveOrZero};
    let s = stylo_taffy::TaffyStyloStyle::new(style, StyleFlags::empty());
    if border {
        s.border().resolve_or_zero(None, tree::resolve_calc)
    } else {
        s.padding().resolve_or_zero(None, tree::resolve_calc)
    }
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
