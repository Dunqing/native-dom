//! Caret movement by layout lines, for `Selection.modify(..., "line")`. Layout keeps no line
//! boxes and no map from atoms to the DOM, so a query rebuilds the atoms of the caret's
//! inline formatting context with each atom's source ([`build::inline_sources`]) and breaks
//! them into lines again ([`place_lines`]), keeping nothing afterwards.
//!
//! As in Chromium, the caret goes to the caret position nearest its x on the line after or
//! before its own, in the next or previous inline formatting context in document order once
//! its own has no such line. Positions inside an atomic inline (an image) go before it, as
//! Chromium's hit test places a point above a replaced box shorter than the line. Only
//! leaves as editable as the caret give positions (`docs/design/editing.md`).

use std::cell::Cell;

use super::build;
use super::inline::{place_lines, transform_text, Atom, AtomKind, PlacedLines, TextSource};
use super::text::FontMetrics;
use super::text_geometry::is_editable;
use super::{Kind, LayoutEngine, NONE};
use crate::stylo::StyleEngine;
use crate::{DocumentStore, NodeId, NodeKind};

/// Where a caret is on its line.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CaretLine {
    /// The caret's x, relative to the initial containing block.
    pub x: f32,
    /// Whether it is the first caret position on its line.
    pub line_start: bool,
}

/// Where a caret moves by a line.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineMove {
    /// To this DOM point.
    To(NodeId, u32),
    /// Nowhere: the caret is on the first (moving back) or last line. With the start (or
    /// end) of its line, where Chromium moves it, or `None` for the start (end) of the
    /// editing host: Chromium's move when the line before (after) the caret's in its block
    /// has no position as editable as the caret.
    Edge(Option<(NodeId, u32)>),
}

/// What [`Context::point_at`] finds.
pub(super) enum Hit {
    Point(NodeId, u32),
    /// An atomic inline box under the x, and the point before it.
    Atomic(u32, (NodeId, u32)),
}

/// An inline formatting context rebuilt for a query.
pub(super) struct Context {
    pub root: u32,
    pub atoms: Vec<Atom>,
    pub sources: Vec<Option<TextSource>>,
    /// The DOM node of each atom: its text node, or its box's element.
    pub nodes: Vec<Option<NodeId>>,
    pub placed: PlacedLines,
    /// The left of the root's content box, relative to the initial containing block.
    pub left: f32,
}

/// A caret located in a [`Context`].
struct Located {
    line: usize,
    x: f32,
    line_start: bool,
}

impl LayoutEngine {
    /// Where the caret at (`node`, `offset`) is on its line, or `None` when it is on no
    /// laid-out line. With `downstream`, a caret before a collapsible space that hangs at
    /// the end of a line is at the start of the next line, as Chromium canonicalizes a
    /// range's start.
    pub fn caret_line(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        node: NodeId,
        offset: u32,
        downstream: bool,
    ) -> Option<CaretLine> {
        let (_, located) = self.locate(store, styles, node, offset, downstream)?;
        Some(CaretLine {
            x: located.x,
            line_start: located.line_start,
        })
    }

    /// Where the caret at (`node`, `offset`) moves on the line after (`forward`) or before
    /// its own: the caret position there nearest to `x` (by default the caret's own x),
    /// with the x used. `None` when the caret is on no laid-out line.
    #[allow(clippy::too_many_arguments)]
    pub fn line_move(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        node: NodeId,
        offset: u32,
        forward: bool,
        x: Option<f32>,
        downstream: bool,
    ) -> Option<(LineMove, f32)> {
        let (mut context, located) = self.locate(store, styles, node, offset, downstream)?;
        let x = x.unwrap_or(located.x);
        // As in Chromium, an editable caret goes only to editable leaves (`Some(true)`); a
        // caret in non-editable content, or under designMode, which `is_editable` doesn't
        // read, goes to any leaf.
        let editable = (!store.design_mode() && is_editable(store, node)).then_some(true);
        // Its editing host, which the runtime clamps the move to: the search for a line
        // stops there rather than going on through the rest of the document.
        let host = editable.map(|_| editing_host(store, node));
        // Just past the end (or before the start) of the caret's line: a finite x, as
        // every candidate is infinitely far from an infinite one.
        let (first, last) = context.placed.lines[located.line];
        let far = if forward {
            (first..last)
                .map(|k| context.end_x_of(k))
                .fold(context.left, f32::max)
                + 1.0
        } else {
            (first..last)
                .map(|k| context.x_of(k))
                .fold(f32::INFINITY, f32::min)
                - 1.0
        };
        let far_point = |editable| match context.point_in(store, located.line, far, editable) {
            Some(Hit::Point(node, offset)) => Some((node, offset)),
            Some(Hit::Atomic(_, before)) => Some(before),
            None => None,
        };
        let edge = far_point(editable);
        // A line that ends (starts) with left-out content (a widget): Chromium goes to the
        // host's end (start), past the widget, rather than to the edge of the line's text.
        let edge = edge.filter(|_| editable.is_none() || far_point(None) == edge);
        let mut line = Some(located.line);
        // Past the caret's own context, lines without such a leaf are passed over, as
        // Chromium goes to the line of the next (previous) one.
        let mut pass_over = false;
        // Whether such a line holding content of another editability was passed over.
        let mut passed_over = false;
        loop {
            // The lines after (or before) `line` in this context, or all of them.
            let lines = context.placed.lines.len();
            let order: Vec<usize> = match (line, forward) {
                (Some(l), true) => (l + 1..lines).collect(),
                (Some(l), false) => (0..l).rev().collect(),
                (None, true) => (0..lines).collect(),
                (None, false) => (0..lines).rev().collect(),
            };
            for l in order {
                if let Some(point) =
                    self.point_on_line(store, styles, &context, l, x, forward, editable)
                {
                    return Some((LineMove::To(point.0, point.1), x));
                }
                // The next (previous) line of its own context has only leaves of another
                // editability (a contenteditable=false widget): Chromium finds no line and
                // goes to the end (start) of the editing host.
                if context.point_at(store, l, x).is_some() {
                    if !pass_over {
                        return Some((LineMove::Edge(None), x));
                    }
                    passed_over = true;
                }
            }
            pass_over = true;
            // Out of an atomic inline (an inline-block): the lines after (before) its own. Out
            // of an absolutely positioned box in inline content: from the line where it
            // would be, as Chromium continues with the content after it.
            if let Some((outer, atomic)) = self.atomic_around(context.root) {
                let Some(outer_context) = self.context(store, styles, outer) else {
                    break;
                };
                let k = (0..outer_context.atoms.len()).find(|&k| {
                    outer_context.atoms[k].kind == AtomKind::Atomic
                        && outer_context.atoms[k].target == atomic
                })?;
                let own = outer_context.line_of(k);
                line = if !self.boxes[atomic as usize].out_of_flow {
                    Some(own)
                } else if forward {
                    own.checked_sub(1)
                } else {
                    Some(own + 1)
                };
                context = outer_context;
                continue;
            }
            // Then the next (or previous) context in document order.
            match self.adjacent_context(store, styles, context.root, forward) {
                // Out of the editing host: it has no line with an editable leaf left.
                Some(next)
                    if host.is_some_and(|host| {
                        next.first_node()
                            .is_some_and(|n| !is_inclusive_descendant(store, n, host))
                    }) =>
                {
                    break
                }
                Some(next) => {
                    context = next;
                    line = None;
                }
                None => break,
            }
        }
        // Past lines with only left-out content (a block holding only a widget) up to the
        // host's last (first) line: Chromium finds no line and goes to the host's end (start).
        if passed_over {
            return Some((LineMove::Edge(None), x));
        }
        Some((LineMove::Edge(edge), x))
    }

    /// The caret position nearest `x` on line `line` of `context` in a leaf whose editability
    /// is `editable` (`None`: any); one over an atomic inline with lines of its own is on its
    /// first (`forward`) or last line.
    #[allow(clippy::too_many_arguments)]
    fn point_on_line(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        context: &Context,
        line: usize,
        x: f32,
        forward: bool,
        editable: Option<bool>,
    ) -> Option<(NodeId, u32)> {
        if editable.is_some() {
            // A left-out atomic inline under `x` (a contenteditable=false inline-block) with
            // an editable island: Chromium goes into the island.
            let (start, end) = context.placed.lines[line];
            for k in start..end {
                let atom = &context.atoms[k];
                if atom.kind != AtomKind::Atomic || context.placed.out_of_flow[k] {
                    continue;
                }
                let left = context.x_of(k);
                if x < left || x > left + context.placed.advances[k] {
                    continue;
                }
                let Some(node) = context.nodes[k] else {
                    continue;
                };
                if editable.is_some_and(|e| is_editable(store, node) != e) {
                    if let Some(point) =
                        self.point_in_atomic(store, styles, atom.target, x, forward, editable)
                    {
                        return Some(point);
                    }
                }
            }
        }
        match context.point_in(store, line, x, editable)? {
            Hit::Point(node, offset) => Some((node, offset)),
            Hit::Atomic(atomic, before) => Some(
                self.point_in_atomic(store, styles, atomic, x, forward, editable)
                    .unwrap_or(before),
            ),
        }
    }

    /// The caret position nearest `x` on the first (`forward`) or last line in atomic inline
    /// `atomic` with a leaf whose editability is `editable`.
    fn point_in_atomic(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        atomic: u32,
        x: f32,
        forward: bool,
        editable: Option<bool>,
    ) -> Option<(NodeId, u32)> {
        let inner = self.inner_contexts(atomic);
        let ordered: Vec<u32> = if forward {
            inner
        } else {
            inner.into_iter().rev().collect()
        };
        for root in ordered {
            let Some(inner) = self.context(store, styles, root) else {
                continue;
            };
            let lines = inner.placed.lines.len();
            let mut order: Vec<usize> = (0..lines).collect();
            if !forward {
                order.reverse();
            }
            for l in order {
                if let Some(point) =
                    self.point_on_line(store, styles, &inner, l, x, forward, editable)
                {
                    return Some(point);
                }
            }
        }
        None
    }

    /// The inline formatting context roots in atomic inline box `atomic` (itself, or boxes
    /// inside it), in document order, leaving out those inside atomic inlines within it.
    fn inner_contexts(&self, atomic: u32) -> Vec<u32> {
        let mut roots = Vec::new();
        if self.boxes[atomic as usize].inline.is_some() {
            roots.push(atomic);
        }
        for index in atomic + 1..self.boxes.len() as u32 {
            // Boxes are numbered in document order: a subtree is a contiguous range.
            let mut b = self.boxes[index as usize].parent;
            let mut inside = false;
            let mut nested = false;
            let mut child = index;
            while b != NONE {
                // A box in an inline formatting context in `atomic` is an atomic inline of
                // its own.
                if self.boxes[child as usize].kind == Kind::Element
                    && self.boxes[b as usize].inline.is_some()
                {
                    nested = true;
                }
                if b == atomic {
                    inside = true;
                    break;
                }
                child = b;
                b = self.boxes[b as usize].parent;
            }
            if !inside {
                break;
            }
            if !nested && self.boxes[index as usize].inline.is_some() {
                roots.push(index);
            }
        }
        roots
    }

    /// For a context root inside an atomic inline box: the context that box is in, and the
    /// box.
    fn atomic_around(&self, root: u32) -> Option<(u32, u32)> {
        let mut b = root;
        while b != NONE {
            let lbox = &self.boxes[b as usize];
            if is_atomic_inline(&self.boxes, b) {
                return Some((lbox.parent, b));
            }
            b = lbox.parent;
        }
        None
    }

    /// The inline formatting context with the caret at (`node`, `offset`), and where the
    /// caret is in it.
    fn locate(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        node: NodeId,
        offset: u32,
        downstream: bool,
    ) -> Option<(Context, Located)> {
        for root in self.candidate_roots(store, node, offset) {
            let Some(context) = self.context(store, styles, root) else {
                continue;
            };
            if let Some(located) = context.locate(store, node, offset, downstream) {
                return Some((context, located));
            }
        }
        None
    }

    /// The inline formatting context roots that can hold the point (`node`, `offset`): the
    /// one around the nearest element with a box, or the anonymous blocks of a block
    /// container.
    pub(super) fn candidate_roots(
        &self,
        store: &DocumentStore,
        node: NodeId,
        offset: u32,
    ) -> Vec<u32> {
        let data = store.node(node).ok();
        // The node the point is before (an element's child), or the text node it is in.
        let start = match data.map(|d| &d.kind) {
            Some(NodeKind::Element(_)) => nth_child(store, node, offset).unwrap_or(node),
            _ => node,
        };
        let mut current = Some(start);
        while let Some(id) = current {
            if let Some(b) = self.box_of(id) {
                let lbox = &self.boxes[b as usize];
                if lbox.kind == Kind::Span {
                    return vec![lbox.inline_root];
                }
                if lbox.inline.is_some() {
                    return vec![b];
                }
                let anonymous: Vec<u32> = lbox
                    .children
                    .iter()
                    .copied()
                    .filter(|&c| {
                        let child = &self.boxes[c as usize];
                        child.kind == Kind::Anonymous && child.inline.is_some()
                    })
                    .collect();
                if !anonymous.is_empty() {
                    return anonymous;
                }
                // An atomic inline: the context it is in.
                let parent = lbox.parent;
                if parent != NONE && self.boxes[parent as usize].inline.is_some() {
                    return vec![parent];
                }
                return Vec::new();
            }
            current = store.node(id).ok().and_then(|d| d.parent);
        }
        Vec::new()
    }

    pub(super) fn context(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        root: u32,
    ) -> Option<Context> {
        let (atoms, sources) = build::inline_sources(self, store, styles, root)?;
        let placed = place_lines(&self.boxes, root, &atoms);
        let nodes = atoms
            .iter()
            .zip(&sources)
            .map(|(atom, source)| match source {
                Some(source) => Some(source.node),
                None if atom.target == NONE => None,
                None => self.boxes.get(atom.target as usize).and_then(|b| b.node),
            })
            .collect();
        let layout = &self.boxes[root as usize].layout;
        let left = self.origins.get(root as usize)?.x + layout.border.left + layout.padding.left;
        Some(Context {
            root,
            atoms,
            sources,
            nodes,
            placed,
            left,
        })
    }

    /// The nearest inline formatting context after (or before) `root` in document order
    /// with a line, leaving out those inside atomic inlines and those around `root`.
    fn adjacent_context(
        &mut self,
        store: &DocumentStore,
        styles: &StyleEngine,
        root: u32,
        forward: bool,
    ) -> Option<Context> {
        let mut around = Vec::new();
        let mut b = self.boxes[root as usize].parent;
        while b != NONE {
            around.push(b);
            b = self.boxes[b as usize].parent;
        }
        let len = self.boxes.len() as u32;
        let mut next = root;
        loop {
            next = if forward {
                (next + 1 < len).then_some(next + 1)?
            } else {
                next.checked_sub(1)?
            };
            if self.boxes[next as usize].inline.is_none()
                || around.contains(&next)
                || self.in_atomic_inline(next)
            {
                continue;
            }
            if let Some(context) = self.context(store, styles, next) {
                if !context.placed.lines.is_empty() {
                    return Some(context);
                }
            }
        }
    }

    /// Whether box `index` is (or is inside) an atomic inline box.
    fn in_atomic_inline(&self, index: u32) -> bool {
        let mut b = index;
        while b != NONE {
            let lbox = &self.boxes[b as usize];
            if is_atomic_inline(&self.boxes, b) {
                return true;
            }
            b = lbox.parent;
        }
        false
    }
}

impl Context {
    pub(super) fn line_of(&self, atom: usize) -> usize {
        self.placed
            .lines
            .partition_point(|&(_, end)| end <= atom)
            .min(self.placed.lines.len().saturating_sub(1))
    }

    /// Whether atom `k` has no content atom before it on its line.
    fn starts_line(&self, k: usize) -> bool {
        let (start, _) = self.placed.lines[self.line_of(k)];
        (start..k).all(|j| {
            self.placed.hanging[j]
                || matches!(self.atoms[j].kind, AtomKind::SpanStart | AtomKind::SpanEnd)
                || (self.atoms[j].kind == AtomKind::Atomic && self.placed.out_of_flow[j])
        })
    }

    pub(super) fn x_of(&self, k: usize) -> f32 {
        self.left + self.placed.xs[k]
    }

    /// The x after atom `k`.
    pub(super) fn end_x_of(&self, k: usize) -> f32 {
        if self.placed.hanging[k] {
            self.x_of(k)
        } else {
            self.x_of(k) + self.placed.advances[k]
        }
    }

    fn locate(
        &self,
        store: &DocumentStore,
        node: NodeId,
        offset: u32,
        downstream: bool,
    ) -> Option<Located> {
        let at = |k: usize, x: f32, at_start: bool| Located {
            line: self.line_of(k),
            x,
            line_start: at_start && self.starts_line(k),
        };
        let data = store.node(node).ok()?;
        if let NodeKind::Text(text) = &data.kind {
            let mine = || {
                (0..self.atoms.len())
                    .filter(move |&k| self.sources[k].as_ref().is_some_and(|s| s.node == node))
            };
            for k in mine() {
                let source = self.sources[k].as_ref().unwrap();
                let inside = if self.atoms[k].kind == AtomKind::Break {
                    offset == source.start
                } else {
                    source.start <= offset && offset < source.end
                };
                if !inside {
                    continue;
                }
                let line = self.line_of(k);
                let hangs_at_end = self.placed.hanging[k] && !self.starts_line(k);
                if downstream && hangs_at_end && offset == source.start {
                    // A range's start before a trailing space is at the next line's start.
                    if line + 1 < self.placed.lines.len() {
                        let first = self.placed.lines[line + 1].0;
                        return Some(Located {
                            line: line + 1,
                            x: self.x_of(first),
                            line_start: true,
                        });
                    }
                }
                let x = if self.placed.hanging[k] {
                    self.x_of(k)
                } else {
                    self.x_of(k) + prefix_advance(text, source, offset)
                };
                return Some(at(k, x, offset == source.start));
            }
            if let Some(k) = mine().rfind(|&k| self.sources[k].as_ref().unwrap().end == offset) {
                return Some(at(k, self.end_x_of(k), false));
            }
            if let Some(k) = mine().find(|&k| self.sources[k].as_ref().unwrap().start > offset) {
                return Some(at(k, self.x_of(k), true));
            }
            let k = mine().next_back()?;
            return Some(at(k, self.end_x_of(k), false));
        }
        // A point in an element: before its child at `offset`, or at its end.
        let content = |k: usize| match self.atoms[k].kind {
            AtomKind::SpanStart | AtomKind::SpanEnd => false,
            AtomKind::Atomic => !self.placed.out_of_flow[k],
            _ => true,
        };
        let inside = |k: usize, ancestor: NodeId| {
            content(k) && self.nodes[k].is_some_and(|n| is_inclusive_descendant(store, n, ancestor))
        };
        let n = self.atoms.len();
        // A point in a `<br>` or atomic inline itself is before it.
        if let Some(k) = (0..n).find(|&k| {
            matches!(self.atoms[k].kind, AtomKind::Break | AtomKind::Atomic)
                && self.sources[k].is_none()
                && self.nodes[k] == Some(node)
        }) {
            return Some(at(k, self.x_of(k), true));
        }
        if let Some(child) = nth_child(store, node, offset) {
            if let Some(k) = (0..n).find(|&k| inside(k, child)) {
                return Some(at(k, self.x_of(k), true));
            }
        }
        let k = (0..n).rev().find(|&k| inside(k, node))?;
        let line = self.line_of(k);
        if self.atoms[k].kind == AtomKind::Break && line + 1 < self.placed.lines.len() {
            // After a forced break: the next line's start.
            let first = self.placed.lines[line + 1].0;
            return Some(Located {
                line: line + 1,
                x: self.x_of(first),
                line_start: true,
            });
        }
        Some(at(k, self.end_x_of(k), false))
    }

    /// The caret position on line `line` nearest to `x`: a text position before an element
    /// one at the same x, and the later of two text positions (as a hit test finds the box
    /// starting there). A point over an atomic inline is before it.
    pub(super) fn point_at(&self, store: &DocumentStore, line: usize, x: f32) -> Option<Hit> {
        self.point_in(store, line, x, None)
    }

    /// The node of the context's first atom with one: where its content starts in the DOM,
    /// whether or not its root box has a node (a `display: contents` parent has none).
    fn first_node(&self) -> Option<NodeId> {
        (0..self.atoms.len()).find_map(|k| {
            self.sources[k]
                .as_ref()
                .map(|source| source.node)
                .or(self.nodes[k])
        })
    }

    /// [`Self::point_at`] over the leaves (text, `<br>`s and atomic inlines) whose
    /// editability is `editable`, or over all of them with `None`. As in Chromium, a point
    /// halfway across left-out content goes after it.
    fn point_in(
        &self,
        store: &DocumentStore,
        line: usize,
        x: f32,
        editable: Option<bool>,
    ) -> Option<Hit> {
        const EPSILON: f32 = 0.01;
        let (start, end) = self.placed.lines[line];
        // Whether a leaf was left out since the best position.
        let left_out = Cell::new(false);
        // (distance, x, is text, node, offset)
        let mut best: Option<(f32, f32, bool, NodeId, u32)> = None;
        let mut consider = |cx: f32, text: bool, node: NodeId, offset: u32| {
            let distance = (cx - x).abs();
            let better = match best {
                None => true,
                Some((d, bx, t, ..)) => {
                    distance < d - EPSILON
                        || (distance <= d + EPSILON
                            // At one x, text before an element, and of two text positions
                            // the later unless the point is left of them (it is then in
                            // the earlier one's text); halfway between two, the earlier
                            // (Chromium), or the later across left-out content.
                            && ((text && !t)
                                || left_out.get()
                                || (text == t && (cx - bx).abs() <= EPSILON && x >= cx - EPSILON)))
                }
            };
            if better {
                best = Some((distance, cx, text, node, offset));
                left_out.set(false);
            }
        };
        let kept = |node: NodeId| {
            let kept = editable.is_none_or(|e| is_editable(store, node) == e);
            if !kept {
                left_out.set(true);
            }
            kept
        };
        for k in start..end {
            if self.placed.hanging[k] {
                continue;
            }
            match self.atoms[k].kind {
                AtomKind::Word | AtomKind::Space { .. } => {
                    let Some(source) = &self.sources[k] else {
                        continue;
                    };
                    let Ok(NodeKind::Text(text)) = store.node(source.node).map(|d| &d.kind) else {
                        continue;
                    };
                    if !kept(source.node) {
                        continue;
                    }
                    let left = self.x_of(k);
                    let mut offset = source.start;
                    consider(left, true, source.node, offset);
                    let from = byte_index(text, source.start);
                    for c in text[from..].chars() {
                        if offset >= source.end {
                            break;
                        }
                        offset += c.len_utf16() as u32;
                        let cx = left + prefix_advance(text, source, offset);
                        consider(cx, true, source.node, offset);
                    }
                }
                AtomKind::Break => {
                    if let Some(source) = &self.sources[k] {
                        if kept(source.node) {
                            consider(self.x_of(k), true, source.node, source.start);
                        }
                    } else if let Some(node) = self.nodes[k] {
                        if let Some((parent, index)) = place(store, node).filter(|_| kept(node)) {
                            consider(self.x_of(k), false, parent, index);
                        }
                    }
                }
                AtomKind::Atomic if !self.placed.out_of_flow[k] => {
                    let Some(node) = self.nodes[k] else {
                        continue;
                    };
                    let Some((parent, index)) = place(store, node) else {
                        continue;
                    };
                    if !kept(node) {
                        continue;
                    }
                    // Beside left-out text (a widget), the point beside the element.
                    let same = |&(node, _): &(NodeId, u32)| {
                        editable.is_none_or(|e| is_editable(store, node) == e)
                    };
                    let before = self.text_before(k).filter(same).unwrap_or((parent, index));
                    let (left, right) = (self.x_of(k), self.x_of(k) + self.placed.advances[k]);
                    // Chromium finds the box at its right edge too.
                    if x >= left && x <= right {
                        return Some(Hit::Atomic(self.atoms[k].target, before));
                    }
                    consider(left, before != (parent, index), before.0, before.1);
                    let after = self.text_after(k).filter(same);
                    let (node, offset) = after.unwrap_or((parent, index + 1));
                    consider(right, after.is_some(), node, offset);
                }
                _ => {}
            }
        }
        best.map(|(_, _, _, node, offset)| Hit::Point(node, offset))
    }

    /// The text position just before atom `k` on its line, if text comes right before it
    /// (past span edges): where Chromium places a caret before an atomic inline.
    fn text_before(&self, k: usize) -> Option<(NodeId, u32)> {
        let (start, _) = self.placed.lines[self.line_of(k)];
        let j = (start..k)
            .rev()
            .find(|&j| !matches!(self.atoms[j].kind, AtomKind::SpanStart | AtomKind::SpanEnd))?;
        let source = self.sources[j].as_ref()?;
        (!self.placed.hanging[j] && self.atoms[j].kind != AtomKind::Break)
            .then_some((source.node, source.end))
    }

    /// The text position just after atom `k` on its line, if text comes right after it.
    fn text_after(&self, k: usize) -> Option<(NodeId, u32)> {
        let (_, end) = self.placed.lines[self.line_of(k)];
        let j = (k + 1..end)
            .find(|&j| !matches!(self.atoms[j].kind, AtomKind::SpanStart | AtomKind::SpanEnd))?;
        let source = self.sources[j].as_ref()?;
        (!self.placed.hanging[j]).then_some((source.node, source.start))
    }
}

/// Whether box `index` is an element box in an inline formatting context: an atomic inline,
/// or an out-of-flow box whose place is there. Moving from line to line passes over both.
pub(super) fn is_atomic_inline(boxes: &[super::LBox], index: u32) -> bool {
    let b = &boxes[index as usize];
    b.kind == Kind::Element && b.parent != NONE && boxes[b.parent as usize].inline.is_some()
}

/// The parent of `node` and its index there: the point before it.
pub(super) fn place(store: &DocumentStore, node: NodeId) -> Option<(NodeId, u32)> {
    let parent = store.node(node).ok()?.parent?;
    Some((parent, child_index(store, node)))
}

/// The width of `source`'s text from its start to UTF-16 offset `offset`, as rendered.
pub(super) fn prefix_advance(text: &str, source: &TextSource, offset: u32) -> f32 {
    let (from, to) = (byte_index(text, source.start), byte_index(text, offset));
    if to <= from {
        return 0.0;
    }
    let rendered = transform_text(&source.style, &text[from..to]);
    FontMetrics::from_style(&source.style).advance_of(&rendered)
}

/// The byte index of UTF-16 offset `offset` in `text`, clamped to its length.
pub(super) fn byte_index(text: &str, offset: u32) -> usize {
    let mut units = 0u32;
    for (index, c) in text.char_indices() {
        if units >= offset {
            return index;
        }
        units += c.len_utf16() as u32;
    }
    text.len()
}

/// Child `n` of `parent`.
fn nth_child(store: &DocumentStore, parent: NodeId, n: u32) -> Option<NodeId> {
    let mut child = store.node(parent).ok()?.first_child;
    for _ in 0..n {
        child = store.node(child?).ok()?.next_sibling;
    }
    child
}

/// The index of `node` among its siblings.
fn child_index(store: &DocumentStore, node: NodeId) -> u32 {
    let mut index = 0;
    let mut sibling = store.node(node).ok().and_then(|d| d.previous_sibling);
    while let Some(s) = sibling {
        index += 1;
        sibling = store.node(s).ok().and_then(|d| d.previous_sibling);
    }
    index
}

/// The editing host of editable `node`: its highest inclusive ancestor that is editable.
fn editing_host(store: &DocumentStore, node: NodeId) -> NodeId {
    let mut host = node;
    let mut current = store.node(node).ok().and_then(|d| d.parent);
    while let Some(id) = current {
        if !is_editable(store, id) {
            break;
        }
        host = id;
        current = store.node(id).ok().and_then(|d| d.parent);
    }
    host
}

/// Whether `node` is `ancestor` or inside it.
fn is_inclusive_descendant(store: &DocumentStore, node: NodeId, ancestor: NodeId) -> bool {
    let mut current = Some(node);
    while let Some(id) = current {
        if id == ancestor {
            return true;
        }
        current = store.node(id).ok().and_then(|d| d.parent);
    }
    false
}
