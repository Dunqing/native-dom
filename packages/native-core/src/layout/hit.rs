//! Hit testing (`elementFromPoint`, `elementsFromPoint`): boxes in reverse painting
//! order, as CSS 2.1 Appendix E orders them within stacking contexts, each hit inside
//! its border box (through its transform, with its `border-radius`), clipped by its
//! overflow-clipping ancestors and the `clip-path` of its ancestors and itself,
//! skipping boxes with `visibility` other than `visible` or `pointer-events: none`.
//! The text of an inline formatting context root that isn't in a span is hit with the
//! root's block box, in the block phase rather than the inline one.

use style::computed_values::pointer_events::T as PointerEvents;
use style::computed_values::visibility::T as Visibility;
use style::properties::ComputedValues;
use style::values::generics::position::GenericZIndex;
use stylo_taffy::CopyStyleGetters as _;
use taffy::{Point, Rect};

use super::clip_path::{self, inside_rect as contains};
use super::{Kind, LayoutEngine, NONE};
use crate::NodeId;

fn is_positioned(style: &ComputedValues) -> bool {
    !matches!(
        style.clone_position(),
        style::computed_values::position::T::Static
    )
}

/// Whether a box with `style` establishes a stacking context whatever its `z-index`,
/// as Chromium decides (`ComputedStyle::IsStackingContextWithoutContainment` and
/// containment): `opacity`, transforms and `perspective`, `clip-path` (CSS Masking 1
/// §3.1), masks, filters, `mix-blend-mode`, `isolation`, `position: fixed|sticky`,
/// layout or paint containment, and `will-change` naming one of those properties.
fn creates_context(style: &ComputedValues) -> bool {
    use style::computed_values::isolation::T as Isolation;
    use style::computed_values::mix_blend_mode::T as MixBlendMode;
    use style::computed_values::position::T as Position;
    use style::values::computed::{Contain, ContainerType};
    use style::values::specified::box_::WillChangeBits;
    let b = style.get_box();
    let effects = style.get_effects();
    // Chromium (`HasPropertyThatCreatesStackingContext`) counts `will-change` naming any
    // of these, `z-index`, `position` and `contain` included, whatever the box's position.
    let will_change = WillChangeBits::STACKING_CONTEXT_UNCONDITIONAL
        | WillChangeBits::TRANSFORM
        | WillChangeBits::OPACITY
        | WillChangeBits::PERSPECTIVE
        | WillChangeBits::Z_INDEX
        | WillChangeBits::CONTAIN
        | WillChangeBits::VIEW_TRANSITION_NAME;
    effects.opacity < 1.0
        || b.has_transform_or_perspective()
        || !matches!(
            b.offset_path,
            style::values::computed::motion::OffsetPath::None
        )
        || !matches!(
            style.get_svg().clip_path,
            style::values::computed::basic_shape::ClipPath::None
        )
        || style
            .get_svg()
            .mask_image
            .0
            .iter()
            .any(|image| !matches!(image, style::values::computed::image::Image::None))
        || !effects.filter.0.is_empty()
        || !effects.backdrop_filter.0.is_empty()
        || effects.mix_blend_mode != MixBlendMode::Normal
        || b.isolation == Isolation::Isolate
        || matches!(b.position, Position::Fixed | Position::Sticky)
        || b.contain.intersects(Contain::LAYOUT | Contain::PAINT)
        || b.container_type
            .intersects(ContainerType::SIZE | ContainerType::INLINE_SIZE)
        || b.will_change.bits.intersects(will_change)
}

/// How a box paints in its parent's stacking context (CSS 2.1 Appendix E).
#[derive(Clone, Copy)]
enum Paint {
    /// A stacking context, with its `z-index` (0 for `auto`).
    Context(i32),
    /// A positioned box with `z-index: auto` that creates no stacking context: painted
    /// with the z-index 0 layers as if it created one, but its positioned descendants
    /// and the stacking contexts among its descendants belong to the enclosing context.
    Positioned,
    /// A float: painted after the in-flow blocks, as if it created a stacking context
    /// in the same sense as a positioned box with `z-index: auto`.
    Float,
    /// In-flow content: a block, or an atomic inline in an inline formatting context
    /// (painted with the inline content, atomically, like a float).
    Flow,
}

fn paint_of(style: &ComputedValues, parent_is_flex_or_grid: bool) -> Paint {
    let positioned = is_positioned(style);
    let z = match style.get_position().z_index {
        // `z-index` applies to positioned boxes and to flex and grid items.
        GenericZIndex::Integer(z) if positioned || parent_is_flex_or_grid => Some(z),
        _ => None,
    };
    if z.is_some() || creates_context(style) {
        Paint::Context(z.unwrap_or(0))
    } else if positioned {
        Paint::Positioned
    } else if style.clone_float().is_floating() {
        Paint::Float
    } else {
        Paint::Flow
    }
}

/// The boxes in painting order, built lazily for hit testing.
pub(super) struct PaintOrder {
    order: Vec<u32>,
    /// For each box, the nearest box (itself or an ancestor) whose `clip-path` clips it,
    /// or `NONE`. Empty when no box has a `clip-path`, as in most documents.
    clip_owner: Vec<u32>,
}

/// A layer of a stacking context: a child context, or a positioned box with
/// `z-index: auto` whose painting order is `PaintBuild::positioned[start..end]`.
struct Layer {
    z: i32,
    /// Tree order, which breaks ties between equal z-indices.
    seq: u32,
    context: u32,
    start: u32,
    end: u32,
}

/// The content of a box painted atomically (a stacking context, a positioned box, a
/// float or an atomic inline), by phase: the box itself, then its in-flow block
/// descendants, its floats and its inline content (spans and atomic inlines), each in
/// tree order. Layers found inside go to the enclosing context.
#[derive(Default)]
struct Phases {
    blocks: Vec<u32>,
    floats: Vec<u32>,
    inlines: Vec<u32>,
}

impl Phases {
    fn emit(self, root: u32, out: &mut Vec<u32>) {
        out.push(root);
        out.extend(self.blocks);
        out.extend(self.floats);
        out.extend(self.inlines);
    }
}

/// Builds the painting order in one pass over the box tree: each box is visited once,
/// and an inline formatting context's spans come from its atoms.
struct PaintBuild<'a> {
    engine: &'a LayoutEngine,
    /// The painting order of every positioned box with `z-index: auto`, each a range.
    positioned: Vec<u32>,
}

impl PaintBuild<'_> {
    fn context(&mut self, root: u32, out: &mut Vec<u32>) {
        let mut layers = Vec::new();
        let mut phases = Phases::default();
        self.walk(root, &mut phases, &mut layers);
        layers.sort_by_key(|l| (l.z, l.seq));
        out.push(root);
        let split = layers.partition_point(|l| l.z < 0);
        self.layers(&layers[..split], out);
        out.extend(phases.blocks);
        out.extend(phases.floats);
        out.extend(phases.inlines);
        self.layers(&layers[split..], out);
    }

    fn layers(&mut self, layers: &[Layer], out: &mut Vec<u32>) {
        for layer in layers {
            if layer.context != NONE {
                self.context(layer.context, out);
            } else {
                out.extend_from_slice(&self.positioned[layer.start as usize..layer.end as usize]);
            }
        }
    }

    /// Collects the descendants of `b`, a box in `phases`'s atomic unit.
    fn walk(&mut self, b: u32, phases: &mut Phases, layers: &mut Vec<Layer>) {
        use super::inline::AtomKind;
        use style::values::specified::box_::DisplayInside;
        let engine = self.engine;
        let lbox = &engine.boxes[b as usize];
        if let Some(inline) = &lbox.inline {
            // An inline formatting context root: its children are its atomic inlines,
            // and its atoms hold its spans, `<br>`s and those children in tree order.
            debug_assert_eq!(
                inline
                    .atoms
                    .iter()
                    .filter(|a| a.kind == AtomKind::Atomic)
                    .count(),
                lbox.children.len()
            );
            for atom in &inline.atoms {
                match atom.kind {
                    AtomKind::SpanStart => phases.inlines.push(atom.target),
                    AtomKind::Break if atom.target != NONE => phases.inlines.push(atom.target),
                    AtomKind::Atomic => self.child(atom.target, false, true, phases, layers),
                    _ => {}
                }
            }
        } else {
            let display = lbox.style.clone_display().inside();
            let flex_or_grid = matches!(display, DisplayInside::Flex | DisplayInside::Grid);
            for &child in &lbox.children {
                self.child(child, flex_or_grid, false, phases, layers);
            }
        }
    }

    /// The phases of `b`, painted atomically.
    fn atomic(&mut self, b: u32, layers: &mut Vec<Layer>) -> Phases {
        let mut own = Phases::default();
        self.walk(b, &mut own, layers);
        own
    }

    fn child(
        &mut self,
        child: u32,
        parent_is_flex_or_grid: bool,
        inline: bool,
        phases: &mut Phases,
        layers: &mut Vec<Layer>,
    ) {
        let style = &self.engine.boxes[child as usize].style;
        // Columns and column groups paint nothing and are never hit, though they have
        // geometry (`layout/table.rs`).
        if matches!(
            style.clone_display(),
            style::values::specified::box_::Display::TableColumn
                | style::values::specified::box_::Display::TableColumnGroup
        ) {
            return;
        }
        match paint_of(style, parent_is_flex_or_grid) {
            Paint::Context(z) => layers.push(Layer {
                z,
                seq: layers.len() as u32,
                context: child,
                start: 0,
                end: 0,
            }),
            Paint::Positioned => {
                // Pushed before its descendants' layers, which follow it in tree order.
                let at = layers.len();
                layers.push(Layer {
                    z: 0,
                    seq: at as u32,
                    context: NONE,
                    start: 0,
                    end: 0,
                });
                let own = self.atomic(child, layers);
                let start = self.positioned.len() as u32;
                own.emit(child, &mut self.positioned);
                layers[at].start = start;
                layers[at].end = self.positioned.len() as u32;
            }
            Paint::Float => {
                let own = self.atomic(child, layers);
                own.emit(child, &mut phases.floats);
            }
            Paint::Flow if inline => {
                let own = self.atomic(child, layers);
                own.emit(child, &mut phases.inlines);
            }
            Paint::Flow => {
                phases.blocks.push(child);
                self.walk(child, phases, layers);
            }
        }
    }
}

impl LayoutEngine {
    fn painting_order(&self) -> std::cell::Ref<'_, PaintOrder> {
        if self.paint_order.borrow().is_none() {
            let mut order = Vec::with_capacity(self.boxes.len());
            if !self.boxes.is_empty() {
                PaintBuild {
                    engine: self,
                    positioned: Vec::new(),
                }
                .context(0, &mut order);
            }
            let clip_owner = self.clip_owners();
            self.paint_order
                .replace(Some(PaintOrder { order, clip_owner }));
        }
        std::cell::Ref::map(self.paint_order.borrow(), |o| o.as_ref().unwrap())
    }

    /// `PaintOrder::clip_owner`: empty unless some box has a `clip-path`.
    fn clip_owners(&self) -> Vec<u32> {
        const UNSET: u32 = NONE - 1;
        if !self.boxes.iter().any(|b| clip_path::clips(&b.style)) {
            return Vec::new();
        }
        let mut owner = vec![UNSET; self.boxes.len()];
        let mut chain = Vec::new();
        for start in 0..self.boxes.len() as u32 {
            // Walk up to a box whose owner is known, then fill in the chain below it.
            let mut index = start;
            let mut known = NONE;
            while index != NONE {
                if owner[index as usize] != UNSET {
                    known = owner[index as usize];
                    break;
                }
                chain.push(index);
                index = self.boxes[index as usize].parent;
            }
            for &index in chain.iter().rev() {
                if clip_path::clips(&self.boxes[index as usize].style) {
                    known = index;
                }
                owner[index as usize] = known;
            }
            chain.clear();
        }
        owner
    }

    /// The client point `point` in the document coordinates of box `index`: boxes in
    /// fixed subtrees stay put when the document scrolls.
    pub(super) fn document_point(
        &self,
        index: u32,
        point: Point<f32>,
        window_scroll: (f32, f32),
    ) -> Point<f32> {
        if self.in_fixed_subtree(index) {
            point
        } else {
            Point {
                x: point.x + window_scroll.0,
                y: point.y + window_scroll.1,
            }
        }
    }

    /// Whether the `clip-path`s of the boxes from `owner` up (each box's nearest
    /// clipped ancestor-or-self) all contain `point`.
    fn inside_clip_paths(
        &self,
        clip_owner: &[u32],
        mut owner: u32,
        point: Point<f32>,
        window_scroll: (f32, f32),
    ) -> bool {
        while owner != NONE {
            let b = &self.boxes[owner as usize];
            let p = self.document_point(owner, point, window_scroll);
            // Clip paths are defined in the box's own space, before its transform.
            let Some(inverse) = self.transform(owner).invert() else {
                return false;
            };
            let local = inverse.apply(p);
            let border_box = if b.kind == Kind::Span {
                // The span's fragments, in its root's untransformed space.
                let origin = self.origins[b.inline_root as usize];
                match super::union(&b.fragments) {
                    Some(r) => Rect {
                        left: r.left + origin.x,
                        top: r.top + origin.y,
                        right: r.right + origin.x,
                        bottom: r.bottom + origin.y,
                    },
                    None => return false,
                }
            } else {
                let origin = self.origins[owner as usize];
                Rect {
                    left: origin.x,
                    top: origin.y,
                    right: origin.x + b.layout.size.width,
                    bottom: origin.y + b.layout.size.height,
                }
            };
            if !clip_path::contains(&b.style, &b.layout, border_box, local) {
                return false;
            }
            owner = match b.parent {
                NONE => NONE,
                parent => clip_owner[parent as usize],
            };
        }
        true
    }

    /// The element of box `index`: anonymous boxes belong to their parent's element.
    fn element_of(&self, mut index: u32) -> Option<NodeId> {
        while index != NONE {
            let b = &self.boxes[index as usize];
            if let Some(node) = b.node {
                return Some(node);
            }
            index = b.parent;
        }
        None
    }

    fn hits(&self, index: u32, point: Point<f32>, window_scroll: (f32, f32)) -> bool {
        let b = &self.boxes[index as usize];
        let inherited = b.style.get_inherited_box();
        if inherited.visibility != Visibility::Visible
            || b.style.get_inherited_ui().pointer_events == PointerEvents::None
        {
            return false;
        }
        let p = self.document_point(index, point, window_scroll);
        let clip = self.clip(if b.kind == Kind::Span {
            b.inline_root
        } else {
            index
        });
        if !contains(clip, p) {
            return false;
        }
        if b.kind == Kind::Span {
            // Fragments are in the root's space, before its transform.
            let root = b.inline_root as usize;
            let Some(inverse) = self.transform(root as u32).invert() else {
                return false;
            };
            let local = inverse.apply(p);
            let origin = self.origins[root];
            let local = Point {
                x: local.x - origin.x,
                y: local.y - origin.y,
            };
            return b.node.is_some() && b.fragments.iter().any(|r| contains(r, local));
        }
        // The point in the box's own space, before its transform: a transformed box is
        // hit inside its quad, not its bounding box.
        let Some(inverse) = self.transform(index).invert() else {
            return false;
        };
        let local = inverse.apply(p);
        let origin = self.origins[index as usize];
        let rect = Rect {
            left: origin.x,
            top: origin.y,
            right: origin.x + b.layout.size.width,
            bottom: origin.y + b.layout.size.height,
        };
        contains(&rect, local) && clip_path::inside_border_radius(&b.style, &rect, local)
    }

    /// The elements whose boxes are under the client point `(x, y)`, topmost first
    /// (only the first when `all` is false). `window_scroll` is the document's scroll
    /// offset. Elements `skip` returns true for (inert ones) are passed over, as if
    /// they had `pointer-events: none`.
    /// A fingerprint of the geometry hit testing reads: each box's node, origin, size,
    /// transform, clip and inline fragments, but not `visibility` or `pointer-events`.
    /// Browser mode compares it between frames (Window's stationary pointer): Chromium 158
    /// hit-tests the resting mouse again after a change that moves or resizes a box or
    /// changes a transform, not after one that only changes `pointer-events`, `visibility`
    /// or color, which the layout generation doesn't tell apart. One pass over the boxes,
    /// run only while that mouse rests over a laid-out page and the frame changed styles.
    pub fn hit_geometry(&self) -> u64 {
        use std::hash::{Hash as _, Hasher as _};
        let mut hasher = rustc_hash::FxHasher::default();
        for (index, b) in self.boxes.iter().enumerate() {
            b.node.hash(&mut hasher);
            let origin = self.origins[index];
            let size = b.layout.size;
            for value in [origin.x, origin.y, size.width, size.height] {
                value.to_bits().hash(&mut hasher);
            }
            let (transform, clip) = &self.states[self.placed[index] as usize];
            for value in transform.0 {
                value.to_bits().hash(&mut hasher);
            }
            for rect in std::iter::once(clip).chain(&b.fragments) {
                for value in [rect.left, rect.right, rect.top, rect.bottom] {
                    value.to_bits().hash(&mut hasher);
                }
            }
        }
        hasher.finish()
    }

    pub fn hit_test(
        &self,
        x: f32,
        y: f32,
        window_scroll: (f32, f32),
        all: bool,
        skip: impl Fn(NodeId) -> bool,
    ) -> Vec<NodeId> {
        let order = self.painting_order();
        let point = Point { x, y };
        let mut out: Vec<NodeId> = Vec::new();
        for &index in order.order.iter().rev() {
            if !self.hits(index, point, window_scroll) {
                continue;
            }
            if let Some(&owner) = order.clip_owner.get(index as usize) {
                if !self.inside_clip_paths(&order.clip_owner, owner, point, window_scroll) {
                    continue;
                }
            }
            if let Some(node) = self.element_of(index) {
                if !out.contains(&node) && !skip(node) {
                    out.push(node);
                    if !all {
                        break;
                    }
                }
            }
        }
        out
    }
}
