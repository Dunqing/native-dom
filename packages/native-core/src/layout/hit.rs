//! Hit testing (`elementFromPoint`, `elementsFromPoint`): boxes in reverse painting
//! order, as CSS 2.1 Appendix E orders them within stacking contexts, clipped by their
//! overflow-clipping ancestors, skipping boxes with `visibility` other than `visible`
//! or `pointer-events: none`.

use style::computed_values::pointer_events::T as PointerEvents;
use style::computed_values::visibility::T as Visibility;
use style::properties::ComputedValues;
use style::values::generics::position::GenericZIndex;
use stylo_taffy::CopyStyleGetters as _;
use taffy::{Point, Rect};

use super::{Kind, LayoutEngine, NONE};
use crate::NodeId;

fn is_positioned(style: &ComputedValues) -> bool {
    !matches!(
        style.clone_position(),
        style::computed_values::position::T::Static
    )
}

/// The z-index of a box painted as a layer, or `None` when it paints in normal flow.
fn layer(style: &ComputedValues, parent_is_flex_or_grid: bool) -> Option<i32> {
    let z = match style.get_position().z_index {
        GenericZIndex::Integer(z) => Some(z),
        GenericZIndex::Auto => None,
    };
    let creates_context = style.get_effects().opacity < 1.0
        || !style.get_box().transform.0.is_empty()
        || (z.is_some() && (is_positioned(style) || parent_is_flex_or_grid));
    if creates_context || is_positioned(style) {
        Some(z.unwrap_or(0))
    } else {
        None
    }
}

impl LayoutEngine {
    /// Spans of the inline formatting context rooted at `root`, in tree order.
    fn spans_of(&self, root: u32, out: &mut Vec<u32>) {
        if self.boxes[root as usize].inline.is_none() {
            return;
        }
        for (index, b) in self.boxes.iter().enumerate().skip(root as usize + 1) {
            if b.kind == Kind::Span && b.inline_root == root {
                out.push(index as u32);
            }
        }
    }

    fn paint_context(&self, root: u32, out: &mut Vec<u32>) {
        out.push(root);
        self.spans_of(root, out);
        let mut normal = Vec::new();
        let mut layered: Vec<(i32, usize, u32)> = Vec::new();
        self.collect_flow(root, &mut normal, &mut layered);
        layered.sort_by_key(|(z, seq, _)| (*z, *seq));
        for &(z, _, b) in &layered {
            if z < 0 {
                self.paint_context(b, out);
            }
        }
        out.extend(normal);
        for &(z, _, b) in &layered {
            if z >= 0 {
                self.paint_context(b, out);
            }
        }
    }

    fn collect_flow(&self, b: u32, normal: &mut Vec<u32>, layered: &mut Vec<(i32, usize, u32)>) {
        use style::values::specified::box_::DisplayInside;
        let display = self.boxes[b as usize].style.clone_display().inside();
        let flex_or_grid = matches!(display, DisplayInside::Flex | DisplayInside::Grid);
        for &child in &self.boxes[b as usize].children {
            let style = &self.boxes[child as usize].style;
            if let Some(z) = layer(style, flex_or_grid) {
                let seq = layered.len();
                layered.push((z, seq, child));
            } else {
                normal.push(child);
                self.spans_of(child, normal);
                self.collect_flow(child, normal, layered);
            }
        }
    }

    fn painting_order(&self) -> std::cell::Ref<'_, Vec<u32>> {
        if self.paint_order.borrow().is_none() {
            let mut out = Vec::with_capacity(self.boxes.len());
            if !self.boxes.is_empty() {
                self.paint_context(0, &mut out);
            }
            self.paint_order.replace(Some(out));
        }
        std::cell::Ref::map(self.paint_order.borrow(), |o| o.as_ref().unwrap())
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
        // Boxes in fixed subtrees stay put when the document scrolls.
        let p = if self.in_fixed_subtree(index) {
            point
        } else {
            Point {
                x: point.x + window_scroll.0,
                y: point.y + window_scroll.1,
            }
        };
        let clip = &self.clips[if b.kind == Kind::Span {
            b.inline_root as usize
        } else {
            index as usize
        }];
        if !contains(clip, p) {
            return false;
        }
        if b.kind == Kind::Span {
            let Some(node) = b.node else { return false };
            return self
                .fragments(node)
                .is_some_and(|rects| rects.iter().any(|r| contains(r, p)));
        }
        let origin = self.origins[index as usize];
        let rect = self.transforms[index as usize].bounds(Rect {
            left: origin.x,
            top: origin.y,
            right: origin.x + b.layout.size.width,
            bottom: origin.y + b.layout.size.height,
        });
        contains(&rect, p)
    }

    /// The elements whose boxes are under the client point `(x, y)`, topmost first
    /// (only the first when `all` is false). `window_scroll` is the document's scroll
    /// offset. Elements `skip` returns true for (inert ones) are passed over, as if
    /// they had `pointer-events: none`.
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
        for &index in order.iter().rev() {
            if !self.hits(index, point, window_scroll) {
                continue;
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

fn contains(r: &Rect<f32>, p: Point<f32>) -> bool {
    p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom
}
