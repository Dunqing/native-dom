//! Range geometry (`Range.getClientRects()`) and caret hit testing
//! (`document.caretPositionFromPoint()`, `caretRangeFromPoint()`). Like [`super::caret`],
//! a query rebuilds the atoms of the inline formatting context it reads and breaks them
//! into lines again; the lines' vertical positions come from the last layout
//! ([`super::inline::InlineContent::lines`]).
//!
//! Text rects follow Chromium's text fragments: one rect per line for the characters of a
//! text node on it, as tall as the font's ascent and descent around the baseline. A space
//! that hangs at a line's end belongs to no rect. A forced break in preserved text is a
//! zero-width rect of its own.

use style::computed_values::float::T as Float;
use style::computed_values::text_align::T as TextAlign;
use style::computed_values::visibility::T as Visibility;
use style::values::specified::box_::DisplayInside;
use stylo_taffy::CopyStyleGetters as _;
use taffy::{Point, Rect};

use super::caret::{is_atomic_inline, place, prefix_advance, Context, Hit};
use super::inline::{self, AtomKind};
use super::text::{ceil_unit, line_height, FontMetrics};
use super::{Kind, LayoutEngine, NONE};
use crate::stylo::StyleEngine;
use crate::{DocumentStore, NodeId, NodeKind};

/// The atoms of one text node on one line, as Chromium makes one text fragment of them:
/// the UTF-16 range they cover (collapsed spaces between them included) and their atoms.
struct Item {
    start: u32,
    end: u32,
    atoms: Vec<usize>,
    /// A forced break in preserved text: zero-width, an item of its own.
    is_break: bool,
}

impl LayoutEngine {
    /// The rects of text node `node`'s characters from UTF-16 offset `start` to `end`, a
    /// caret's zero-width rect when they are equal, relative to the initial containing
    /// block, and whether the text is in a fixed subtree (the document's scroll doesn't move
    /// it). `None` when the text is on no laid-out line.
    pub fn text_rects(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        node: NodeId,
        start: u32,
        end: u32,
    ) -> Option<(Vec<Rect<f32>>, bool)> {
        let Ok(NodeKind::Text(text)) = store.node(node).map(|d| &d.kind) else {
            return None;
        };
        let length = text.encode_utf16().count() as u32;
        for root in self.candidate_roots(store, node, start) {
            let Some(context) = self.context(store, styles, root) else {
                continue;
            };
            let items = context.items(node, length);
            if items.is_empty() {
                continue;
            }
            // Chromium takes the fragments the range overlaps; when it overlaps none (it is
            // collapsed, or only touches their edges), the text fragments it touches, as
            // zero-width rects. A forced break counts only where the range covers it.
            let mut rects = Vec::new();
            for inclusive in [false, true] {
                for item in &items {
                    let (from, to) = (item.start.max(start), item.end.min(end));
                    if from > to || (from == to && (!inclusive || item.is_break)) {
                        continue;
                    }
                    let item_left = context.x_of(item.atoms[0]);
                    let (left, right) = if item.is_break {
                        (item_left, item_left)
                    } else {
                        // Chromium snaps the left down and the right up to a layout unit
                        // (`FragmentItem::LineLeftAndRightForOffsets`); offsets at one
                        // rendered position (a caret, or collapsed spaces alone) are a caret,
                        // snapped down.
                        let start = context.advance_to(text, &item.atoms, from);
                        let end = context.advance_to(text, &item.atoms, to);
                        let left = item_left + (start * 64.0).floor() / 64.0;
                        if end == start {
                            (left, left)
                        } else {
                            (left, item_left + ceil_unit(end))
                        }
                    };
                    if let Some(rect) = self.atom_rect(&context, item.atoms[0], left, right) {
                        rects.push(rect);
                    }
                }
                if !rects.is_empty() {
                    break;
                }
            }
            return Some((rects, self.in_fixed_subtree(root)));
        }
        None
    }

    /// The rect from `left` to `right` (relative to the initial containing block) on the
    /// line of atom `k`, as tall as the atom's text, through the root's transform.
    fn atom_rect(&self, context: &Context, k: usize, left: f32, right: f32) -> Option<Rect<f32>> {
        let root = context.root;
        let line = *self.boxes[root as usize]
            .inline
            .as_ref()?
            .lines
            .get(context.line_of(k))?;
        let root_box = &self.boxes[root as usize];
        let style = match &context.sources[k] {
            Some(source) => source.style.clone(),
            None => root_box.style.clone(),
        };
        let (ascent, descent) = inline::text_extent(&style);
        let (shift, offset) = self.span_position(context, k);
        let origin = self.origins[root as usize];
        let baseline = origin.y + line.baseline + shift + offset.y;
        Some(self.transform(root).bounds(Rect {
            left: left + offset.x,
            right: right.max(left) + offset.x,
            top: baseline - ascent,
            bottom: baseline + descent,
        }))
    }

    /// The baseline shift and relative offset that the spans around atom `k` give it, as
    /// [`inline::compute`] places their fragments.
    fn span_position(&self, context: &Context, k: usize) -> (f32, Point<f32>) {
        let mut stack: Vec<u32> = Vec::new();
        for atom in &context.atoms[..k] {
            match atom.kind {
                AtomKind::SpanStart => stack.push(atom.target),
                AtomKind::SpanEnd => {
                    if let Some(pos) = stack.iter().rposition(|&s| s == atom.target) {
                        stack.remove(pos);
                    }
                }
                _ => {}
            }
        }
        let Some(&innermost) = stack.last() else {
            return (0.0, Point::ZERO);
        };
        let root = &self.boxes[context.root as usize];
        let parent = match stack.len() {
            1 => &root.style,
            n => &self.boxes[stack[n - 2] as usize].style,
        };
        let shift = inline::span_shift(&self.boxes[innermost as usize].style, parent);
        let layout = &root.layout;
        let width = (layout.size.width
            - layout.padding.left
            - layout.padding.right
            - layout.border.left
            - layout.border.right)
            .max(0.0);
        let mut offset = Point::ZERO;
        for &span in &stack {
            let own = inline::span_offset(&self.boxes[span as usize], width);
            offset.x += own.x;
            offset.y += own.y;
        }
        (shift, offset)
    }

    /// The caret position under the client point `(x, y)`, as Chromium's
    /// `PositionForPoint` finds it in the topmost box there, with the element hit.
    /// `window_scroll` is the document's scroll offset; `skip` passes over inert elements,
    /// as hit testing does. In `design_mode` every element is editable.
    pub fn caret_from_point(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        (x, y): (f32, f32),
        window_scroll: (f32, f32),
        design_mode: bool,
        skip: impl Fn(NodeId) -> bool,
    ) -> Option<((NodeId, u32), NodeId)> {
        // A point under no box is over the root element, as the viewport is.
        let hit = match self.hit_test(x, y, window_scroll, false, skip).first() {
            Some(&hit) => hit,
            None => self.boxes.first()?.node?,
        };
        let b = self.box_of(hit)?;
        let point = self.document_point(b, Point { x, y }, window_scroll);
        let position = self.position_in_box(store, styles, b, point, design_mode)?;
        Some((position, hit))
    }

    /// The caret position for document point `point` in box `b`.
    fn position_in_box(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        b: u32,
        point: Point<f32>,
        design_mode: bool,
    ) -> Option<(NodeId, u32)> {
        // A point in an inline box is in its formatting context's lines.
        let b = match self.boxes[b as usize].kind {
            Kind::Span => self.boxes[b as usize].inline_root,
            _ => b,
        };
        // Boxes are positioned before their transforms.
        let local = self.transform(b).invert().map_or(point, |t| t.apply(point));
        if self.boxes[b as usize].inline.is_some() {
            if let Some(position) =
                self.position_in_lines(store, styles, b, local, point, design_mode)
            {
                return Some(position);
            }
        }
        let lbox = &self.boxes[b as usize];
        let candidates: Vec<u32> = lbox
            .children
            .iter()
            .copied()
            .filter(|&c| {
                let child = &self.boxes[c as usize];
                // Chromium's IsChildHitTestCandidate: in flow, not floated, visible and
                // with a height.
                !child.out_of_flow
                    && child.kind != Kind::Span
                    && child.style.get_box().float == Float::None
                    && child.style.get_inherited_box().visibility == Visibility::Visible
                    && child.layout.size.height > 0.0
                    // Columns have geometry but no fragment in Chromium.
                    && !matches!(
                        child.style.clone_display(),
                        style::values::specified::box_::Display::TableColumn
                            | style::values::specified::box_::Display::TableColumnGroup
                    )
            })
            .collect();
        if lbox.inline.is_none() && !candidates.is_empty() {
            let inside = lbox.style.clone_display().inside();
            let child = if matches!(
                inside,
                DisplayInside::Flex | DisplayInside::Grid | DisplayInside::Table
            ) {
                // Chromium's PositionForPointByClosestChild: the child nearest the point.
                candidates
                    .iter()
                    .copied()
                    .min_by(|&p, &q| self.distance(p, local).total_cmp(&self.distance(q, local)))
            } else {
                // A block flow (PositionForPointInBlockFlowDirection): the first child that
                // ends below the point, else the last.
                candidates
                    .iter()
                    .copied()
                    .find(|&c| {
                        self.origins[c as usize].y + self.boxes[c as usize].layout.size.height
                            > local.y
                    })
                    .or(candidates.last().copied())
            };
            if let Some(child) = child {
                // Chromium's PositionForPointRespectingEditingBoundaries: a child whose
                // editability differs from its parent's gives the position before or after
                // it, by the half of it the point is in.
                let parent = self.element_above(b);
                let child_node = self.boxes[child as usize].node;
                if let (Some(parent), Some(child_node)) = (parent, child_node) {
                    let is_root = store.node(parent).ok().and_then(|d| d.parent)
                        == Some(store.document_node());
                    if !is_root
                        && !design_mode
                        && is_editable(store, parent) != is_editable(store, child_node)
                    {
                        if let Some((parent, index)) = place(store, child_node) {
                            let origin = self.origins[child as usize];
                            let width = self.boxes[child as usize].layout.size.width;
                            let after = local.x - origin.x >= width / 2.0;
                            return Some((parent, index + after as u32));
                        }
                    }
                }
                return self.position_in_box(store, styles, child, point, design_mode);
            }
        }
        let node = self.boxes[b as usize].node?;
        if self.is_leaf(b) {
            return Some(self.beside_replaced(store, b, node, local, None));
        }
        Some((node, 0))
    }

    /// Whether box `b` is a replaced box, or an atomic inline without content to place a
    /// caret in: positions go beside it. (An image input's stretched alt fallback lays out
    /// without `IS_REPLACED`, but is still a leaf.)
    fn is_leaf(&self, b: u32) -> bool {
        let lbox = &self.boxes[b as usize];
        lbox.replaced().is_some()
            || (is_atomic_inline(&self.boxes, b)
                && lbox.inline.is_none()
                && lbox.children.is_empty())
    }

    /// Chromium's `LayoutReplaced::PositionForPoint`: before the box for a point above it
    /// (or above `extent`, its line's top and bottom), left of it or over its left half,
    /// else after it.
    fn beside_replaced(
        &self,
        store: &DocumentStore,
        b: u32,
        node: NodeId,
        local: Point<f32>,
        extent: Option<(f32, f32)>,
    ) -> (NodeId, u32) {
        let origin = self.origins[b as usize];
        let size = self.boxes[b as usize].layout.size;
        let Some((parent, index)) = place(store, node) else {
            return (node, 0);
        };
        let (top, bottom) = extent.unwrap_or((origin.y, origin.y + size.height));
        let before = if local.y < top {
            true
        } else if local.y >= bottom || local.x >= origin.x + size.width {
            false
        } else {
            local.x <= origin.x + size.width / 2.0
        };
        (parent, if before { index } else { index + 1 })
    }

    /// The caret position for `local` (in `root`'s untransformed space) in the lines of
    /// inline formatting context `root`. Above the first line it is that line's start and
    /// below the last that line's end, as Chromium on Linux and macOS places it
    /// (`ShouldMoveCaretToHorizontalBoundaryWhenPastTopOrBottom`). `None` without lines.
    fn position_in_lines(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        root: u32,
        local: Point<f32>,
        point: Point<f32>,
        design_mode: bool,
    ) -> Option<(NodeId, u32)> {
        let context = self.context(store, styles, root)?;
        let count = context.placed.lines.len();
        let lines = &self.boxes[root as usize].inline.as_ref()?.lines;
        if count == 0 || lines.len() != count {
            return None;
        }
        let top = self.origins[root as usize].y;
        let (line, x) = if local.y < top + lines[0].top {
            (0, None)
        } else if local.y >= top + lines[count - 1].bottom {
            (count - 1, None)
        } else {
            // Hitting a line's bottom edge is the next line, as in Chromium.
            let line = lines
                .iter()
                .position(|l| local.y < top + l.bottom)
                .unwrap_or(count - 1);
            (line, Some(local.x))
        };
        let x = x.unwrap_or_else(|| {
            let (first, last) = context.placed.lines[line];
            if line == 0 && local.y < top + lines[0].top {
                (first..last)
                    .map(|k| context.x_of(k))
                    .fold(f32::INFINITY, f32::min)
                    .min(context.left)
                    - 1.0
            } else {
                (first..last)
                    .map(|k| context.end_x_of(k))
                    .fold(context.left, f32::max)
                    + 1.0
            }
        });
        match context.point_at(store, line, x)? {
            Hit::Point(node, offset) => Some((node, offset)),
            // Over an atomic inline: a position in it, or beside it for a replaced box.
            Hit::Atomic(atomic, before) => {
                if atomic == NONE {
                    return Some(before);
                }
                let atomic_box = &self.boxes[atomic as usize];
                if let (Some(node), true) = (atomic_box.node, self.is_leaf(atomic)) {
                    // A replaced box on a line is above or below the point by its line
                    // (`LayoutReplaced::PositionForPoint` reads the root inline box).
                    let line = lines[line];
                    let extent = (top + line.top, top + line.bottom);
                    return Some(self.beside_replaced(store, atomic, node, local, Some(extent)));
                }
                self.position_in_box(store, styles, atomic, point, design_mode)
                    .or(Some(before))
            }
        }
    }

    /// The element of box `b` or of its nearest ancestor box with one.
    fn element_above(&self, mut b: u32) -> Option<NodeId> {
        while b != NONE {
            if let Some(node) = self.boxes[b as usize].node {
                return Some(node);
            }
            b = self.boxes[b as usize].parent;
        }
        None
    }

    /// The distance from `point` to box `b`'s border box, untransformed.
    fn distance(&self, b: u32, point: Point<f32>) -> f32 {
        let origin = self.origins[b as usize];
        let size = self.boxes[b as usize].layout.size;
        let dx = (origin.x - point.x)
            .max(point.x - origin.x - size.width)
            .max(0.0);
        let dy = (origin.y - point.y)
            .max(point.y - origin.y - size.height)
            .max(0.0);
        dx * dx + dy * dy
    }

    /// For `caretPositionFromPoint()` over a text control: the UTF-16 offset in `text` (the
    /// text the control shows) nearest the client point (`x`, `y`), moved by the control's
    /// scroll offset, measured in its font from where its `text-align` puts the line. A
    /// textarea's lines are `text`'s hard lines, one line height each (no soft wraps).
    pub fn control_offset(
        &self,
        id: NodeId,
        text: &str,
        (x, y): (f32, f32),
        window_scroll: (f32, f32),
        multiline: bool,
    ) -> Option<u32> {
        let control = self.control(id, multiline)?;
        let b = self.box_of(id)?;
        let point = self.document_point(b, Point { x, y }, window_scroll);
        let local = self.transform(b).invert().map_or(point, |t| t.apply(point));
        let wanted = if multiline {
            ((local.y - control.top) / control.line_height)
                .floor()
                .max(0.0) as usize
        } else {
            0
        };
        let (offset, line) = control.line(text, wanted);
        let target = local.x - control.left - control.shift(line);
        // The nearest character boundary; halfway between two, the earlier.
        let (mut best, mut best_distance) = (0u32, target.abs());
        let mut units = 0u32;
        for (index, c) in line.char_indices() {
            units += c.len_utf16() as u32;
            let advance = control.font.advance_of(&line[..index + c.len_utf8()]);
            let distance = (advance - target).abs();
            if distance < best_distance {
                (best, best_distance) = (units, distance);
            }
        }
        Some(offset + best)
    }

    /// For `CaretPosition.getClientRect()` in a text control: the zero-width rect of the
    /// caret at UTF-16 offset `offset` in `text`, in the control's unscrolled content,
    /// relative to the initial containing block, and whether the control is in a fixed
    /// subtree. A line is as tall as the font's ascent and
    /// descent, centred in a text input's content box (Chromium 158).
    pub fn control_caret(
        &self,
        id: NodeId,
        text: &str,
        offset: u32,
        multiline: bool,
    ) -> Option<(Rect<f32>, bool)> {
        let control = self.control(id, multiline)?;
        let (mut start, mut index) = (0u32, 0usize);
        let mut line = text;
        if multiline {
            for (i, l) in text.split('\n').enumerate() {
                let length = l.encode_utf16().count() as u32;
                (index, line) = (i, l);
                if offset <= start + length {
                    break;
                }
                start += length + 1;
            }
        }
        let prefix = &line[..super::caret::byte_index(line, offset.saturating_sub(start))];
        let advance = control.font.advance_of(prefix);
        let x = control.left + control.shift(line) + (advance * 64.0).floor() / 64.0;
        let (ascent, descent) = inline::text_extent(&self.boxes[self.box_of(id)? as usize].style);
        let height = ascent + descent;
        let top = if multiline {
            let leading = ((control.line_height - height) / 2.0).floor();
            control.top + index as f32 * control.line_height + leading
        } else {
            control.top + ((control.height - height) / 2.0 * 64.0).floor() / 64.0
        };
        let b = self.box_of(id)?;
        let rect = self.transform(b).bounds(Rect {
            left: x,
            right: x,
            top,
            bottom: top + height,
        });
        Some((rect, self.in_fixed_subtree(b)))
    }

    /// The content box and font of text control `id`.
    fn control(&self, id: NodeId, multiline: bool) -> Option<Control> {
        let b = self.box_of(id)?;
        let lbox = &self.boxes[b as usize];
        let origin = self.origins[b as usize];
        let layout = &lbox.layout;
        let font = FontMetrics::from_style(&lbox.style);
        let line_height = line_height(&lbox.style, &font).max(1.0);
        let align = lbox.style.get_inherited_text().text_align;
        Some(Control {
            left: origin.x + layout.border.left + layout.padding.left,
            top: origin.y + layout.border.top + layout.padding.top,
            width: (layout.size.width
                - layout.border.left
                - layout.border.right
                - layout.padding.left
                - layout.padding.right)
                .max(0.0),
            height: (layout.size.height
                - layout.border.top
                - layout.border.bottom
                - layout.padding.top
                - layout.padding.bottom)
                .max(0.0),
            line_height,
            align: match align {
                TextAlign::Right | TextAlign::End | TextAlign::MozRight => 1.0,
                TextAlign::Center | TextAlign::MozCenter => 0.5,
                _ => 0.0,
            },
            font,
            multiline,
        })
    }
}

/// A text control's content box, font and alignment, for caret queries.
struct Control {
    left: f32,
    top: f32,
    width: f32,
    height: f32,
    line_height: f32,
    /// The share of the free space before a line: 0 (start), 0.5 (center) or 1 (end).
    align: f32,
    font: FontMetrics,
    multiline: bool,
}

impl Control {
    /// Line `wanted` of `text` (the last one when there are fewer), with the UTF-16 offset
    /// it starts at.
    fn line<'a>(&self, text: &'a str, wanted: usize) -> (u32, &'a str) {
        if !self.multiline {
            return (0, text);
        }
        let mut offset = 0u32;
        let mut last = (0, text);
        for (index, line) in text.split('\n').enumerate() {
            last = (offset, line);
            if index == wanted {
                break;
            }
            offset += line.encode_utf16().count() as u32 + 1;
        }
        last
    }

    /// Where `text-align` moves `line` from the content box's left: none when it overflows.
    fn shift(&self, line: &str) -> f32 {
        (self.width - self.font.advance_of(line)).max(0.0) * self.align
    }
}

impl Context {
    /// The items of text node `node` (`length` UTF-16 units long): one per line for its
    /// words and spaces, one per forced break, leaving out spaces that hang at a line's
    /// start or end. An item's range reaches over the collapsed spaces around it, which
    /// map to its edges, as Chromium's offset mapping places them.
    fn items(&self, node: NodeId, length: u32) -> Vec<Item> {
        let mut items: Vec<Item> = Vec::new();
        let mut last_line = usize::MAX;
        // The end of the node's previous atom, hanging or not: where an item may start.
        let mut previous_end = 0;
        for k in 0..self.atoms.len() {
            let Some(source) = self.sources[k].as_ref().filter(|s| s.node == node) else {
                continue;
            };
            let line = self.line_of(k);
            // A space hanging at the end of the last line is collapsed away in Chromium, as
            // if it were not there; one at a soft wrap ends its line's item.
            if self.placed.hanging[k] && line + 1 == self.placed.lines.len() {
                continue;
            }
            if let Some(item) = items.last_mut() {
                if item.end == u32::MAX {
                    // The open item reaches this atom's start.
                    item.end = source.start;
                }
            }
            let is_break = self.atoms[k].kind == AtomKind::Break;
            if self.placed.hanging[k] {
                previous_end = source.end;
                continue;
            }
            match items.last_mut() {
                Some(item) if !is_break && !item.is_break && line == last_line => {
                    item.end = u32::MAX;
                    item.atoms.push(k);
                }
                _ => items.push(Item {
                    start: if is_break { source.start } else { previous_end },
                    end: if is_break { source.end } else { u32::MAX },
                    atoms: vec![k],
                    is_break,
                }),
            }
            previous_end = source.end;
            last_line = line;
        }
        if let Some(item) = items.last_mut() {
            if item.end == u32::MAX {
                item.end = length;
            }
        }
        items
    }

    /// The advance from the start of one item's `atoms` to UTF-16 offset `offset`; an
    /// offset in a collapsed space before an atom is at that atom's start.
    fn advance_to(&self, text: &str, atoms: &[usize], offset: u32) -> f32 {
        let mut advance = 0.0;
        for &k in atoms {
            let source = self.sources[k].as_ref().unwrap();
            if offset <= source.start {
                break;
            }
            if offset < source.end {
                advance += prefix_advance(text, source, offset);
                break;
            }
            advance += self.atoms[k].width;
        }
        advance
    }
}

/// Whether `node` is editable by its own or its nearest HTML ancestor's `contenteditable`
/// attribute, as HTMLElement's `isContentEditable` reads it (not `designMode`, which the
/// runtime keeps).
pub(super) fn is_editable(store: &DocumentStore, node: NodeId) -> bool {
    let mut current = Some(node);
    while let Some(id) = current {
        let Ok(data) = store.node(id) else {
            return false;
        };
        let NodeKind::Element(element) = &data.kind else {
            current = data.parent;
            continue;
        };
        if element.namespace != crate::ElementNamespace::Html {
            return false;
        }
        if let Some(value) = store.attribute(id, "contenteditable").ok().flatten() {
            match value.to_ascii_lowercase().as_str() {
                "" | "true" | "plaintext-only" => return true,
                "false" => return false,
                _ => {}
            }
        }
        current = data.parent;
    }
    false
}
