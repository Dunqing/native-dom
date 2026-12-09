//! Box tree construction from the document and its computed styles.

use style::properties::ComputedValues;
use style::servo_arc::Arc;
use style::values::specified::box_::{DisplayInside, DisplayOutside};
#[allow(unused_imports)]
use stylo_taffy::CopyStyleGetters as _;
use stylo_taffy::StyleFlags;

use super::inline::{Atom, ContentBuilder, TextSource};
use super::replaced;
use super::{Kind, LBox, LayoutEngine, NONE};
use crate::stylo::StyleEngine;
use crate::{DocumentStore, ElementNamespace, NodeId, NodeKind};

pub(super) fn build(engine: &mut LayoutEngine, store: &DocumentStore, styles: &StyleEngine) {
    engine.boxes.clear();
    engine.node_box.clear();
    let root = store.document_element();
    let Some(style) = styles.computed_values(store, root) else {
        return;
    };
    if style.clone_display().is_none() {
        return;
    }
    let mut builder = Builder {
        store,
        styles,
        engine,
        scratch: Default::default(),
        query: false,
    };
    builder.element_box(root, style, NONE);
}

/// The atoms of inline formatting context root `root` as [`build`] made them, rebuilt with
/// each atom's [`TextSource`], for caret queries. `None` when `root` is no such root, or
/// when the box tree no longer matches the document (the rebuilt atoms differ).
pub(super) fn inline_sources(
    engine: &mut LayoutEngine,
    store: &DocumentStore,
    styles: &StyleEngine,
    root: u32,
) -> Option<(Vec<Atom>, Vec<Option<TextSource>>)> {
    let expected = engine
        .boxes
        .get(root as usize)?
        .inline
        .as_ref()?
        .atoms
        .len();
    let mut builder = Builder {
        store,
        styles,
        engine,
        scratch: Default::default(),
        query: true,
    };
    let children = builder.run_of(root)?;
    let mut content = ContentBuilder::recording();
    let wrap = wraps(&builder.box_style(root));
    builder.inline_walk(root, &mut content, &children, wrap);
    let sources = content.sources.take()?;
    let atoms = content.finish().atoms;
    (atoms.len() == expected && sources.len() == expected).then_some((atoms, sources))
}

enum Child {
    /// A text node and the style of its parent in the flat tree, which it inherits.
    Text(NodeId, Arc<ComputedValues>),
    Element(NodeId, Arc<ComputedValues>),
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Level {
    Block,
    Inline,
    /// Absolutely or fixed positioned: placed in whichever run surrounds it.
    OutOfFlow,
}

struct Builder<'a> {
    store: &'a DocumentStore,
    styles: &'a StyleEngine,
    engine: &'a mut LayoutEngine,
    /// A spare buffer for [`Builder::collect`]'s flat-tree children, so each element
    /// doesn't grow a new one.
    scratch: std::cell::Cell<Vec<NodeId>>,
    /// Whether this rebuilds one inline formatting context's atoms for a query
    /// ([`inline_sources`]): boxes are looked up, not created.
    query: bool,
}

impl Builder<'_> {
    fn push_box(&mut self, b: LBox) -> u32 {
        let index = self.engine.boxes.len() as u32;
        if let Some(node) = b.node {
            let slot = node.index();
            if self.engine.node_box.len() <= slot {
                self.engine.node_box.resize(slot + 1, NONE);
            }
            self.engine.node_box[slot] = index;
        }
        self.engine.boxes.push(b);
        index
    }

    fn local_name(&self, id: NodeId) -> Option<(&str, ElementNamespace)> {
        match &self.store.node(id).ok()?.kind {
            NodeKind::Element(e) => Some((e.local_name.as_str(), e.namespace)),
            _ => None,
        }
    }

    fn attr(&self, id: NodeId, name: &str) -> Option<&str> {
        match &self.store.node(id).ok()?.kind {
            NodeKind::Element(e) => e.attributes.get(name),
            _ => None,
        }
    }

    fn replaced_kind(&self, id: NodeId, style: &ComputedValues) -> Option<replaced::Replaced> {
        let (local, ns) = self.local_name(id)?;
        match ns {
            ElementNamespace::Html => replaced::classify(self.store, id, local, style),
            // An `<svg>` in HTML content is a replaced element; any other foreign element
            // lays out as a box of its own.
            ElementNamespace::Svg if local == "svg" => {
                replaced::classify(self.store, id, "svg", style)
            }
            _ => None,
        }
    }

    /// The children of `id`, whose style is `style`, that generate boxes, with
    /// `display: contents` elements replaced by their children.
    fn collect(&self, id: NodeId, style: &Arc<ComputedValues>, out: &mut Vec<Child>) {
        // A `display: contents` child's own children take a buffer of their own.
        let mut children = self.scratch.take();
        self.styles.flat_children(self.store, id, &mut children);
        for &c in &children {
            let Ok(data) = self.store.node(c) else {
                continue;
            };
            match &data.kind {
                NodeKind::Text(text) if !text.is_empty() => {
                    out.push(Child::Text(c, style.clone()));
                }
                NodeKind::Element(_) => {
                    if let Some(child_style) = self.styles.computed_values(self.store, c) {
                        let display = child_style.clone_display();
                        if display.is_contents() {
                            self.collect(c, &child_style, out);
                        } else if !display.is_none() {
                            out.push(Child::Element(c, child_style));
                        }
                    }
                }
                _ => {}
            }
        }
        children.clear();
        // A nested call may have stored its buffer meanwhile: keep the larger one.
        let stored = self.scratch.take();
        self.scratch
            .set(if stored.capacity() > children.capacity() {
                stored
            } else {
                children
            });
    }

    fn children_of(&self, id: NodeId, style: &Arc<ComputedValues>) -> Vec<Child> {
        let mut out = Vec::new();
        self.collect(id, style, &mut out);
        out
    }

    fn level(&self, id: NodeId, style: &Arc<ComputedValues>) -> Level {
        if is_out_of_flow(style) {
            return Level::OutOfFlow;
        }
        let display = style.clone_display();
        if display.outside() != DisplayOutside::Inline {
            return Level::Block;
        }
        if self.is_span(id, style) && self.has_block_descendant(id, style) {
            // Block-in-inline: lay the inline out as a block (CSS splits it into anonymous
            // blocks around the block; the bounding box comes out close to this).
            return Level::Block;
        }
        Level::Inline
    }

    fn is_span(&self, id: NodeId, style: &ComputedValues) -> bool {
        let display = style.clone_display();
        display.outside() == DisplayOutside::Inline
            && display.inside() == DisplayInside::Flow
            && self.replaced_kind(id, style).is_none()
            && !matches!(
                self.local_name(id),
                Some(("button", ElementNamespace::Html))
            )
    }

    fn has_block_descendant(&self, id: NodeId, style: &Arc<ComputedValues>) -> bool {
        for child in self.children_of(id, style) {
            if let Child::Element(c, style) = child {
                if is_out_of_flow(&style)
                    || style.clone_float() != style::computed_values::float::T::None
                {
                    continue;
                }
                if style.clone_display().outside() != DisplayOutside::Inline {
                    return true;
                }
                if self.is_span(c, &style) && self.has_block_descendant(c, &style) {
                    return true;
                }
            }
        }
        false
    }

    fn element_box(&mut self, id: NodeId, style: Arc<ComputedValues>, parent: u32) -> u32 {
        let replaced = self.replaced_kind(id, &style);
        let is_button = matches!(
            self.local_name(id),
            Some(("button", ElementNamespace::Html))
        );
        let inside = style.clone_display().inside();
        let mut b = LBox::new(Some(id), Kind::Element, style, parent);
        if replaced.is_some() {
            b.flags |= StyleFlags::IS_REPLACED;
        }
        if is_button {
            b.flags |= StyleFlags::IS_BUTTON;
        }
        if let Some(r) = replaced {
            let layout_style = replaced::overrides_aspect_ratio(r, &b.style)
                .then(|| self.styles.without_aspect_ratio(&b.style));
            let rare = b.rare_mut();
            rare.replaced = replaced;
            rare.layout_style = layout_style;
            if matches!(
                r,
                replaced::Replaced::TextField { .. } | replaced::Replaced::TextArea { .. }
            ) {
                rare.control_text = Some(replaced::control_text(self.store, id).into());
                rare.control_placeholder = self.attr(id, "placeholder").map(Into::into);
            }
        }
        if inside == DisplayInside::TableCell {
            let col_span = self
                .attr(id, "colspan")
                .and_then(parse_non_negative_integer)
                .filter(|v| *v > 0)
                .unwrap_or(1)
                .min(1000) as u16;
            if col_span != 1 {
                b.rare_mut().col_span = Some(col_span);
            }
        }
        b.line_if_empty = replaced.is_none()
            && !is_button
            && matches!(inside, DisplayInside::Flow | DisplayInside::FlowRoot)
            && crate::stylo::forms::is_editing_host(self.store, id);
        let index = self.push_box(b);
        if let Some(replaced::Replaced::Select { rows, .. }) = replaced {
            if rows > 0.0 {
                self.list_box_children(index, id);
            }
        }
        if replaced.is_some() {
            return index;
        }
        match inside {
            DisplayInside::Flex | DisplayInside::Grid => self.item_children(index, id),
            _ => self.flow_children(index, id),
        }
        if inside == DisplayInside::Flow
            && matches!(
                self.local_name(id),
                Some(("fieldset", ElementNamespace::Html))
            )
        {
            self.mark_rendered_legend(index);
        }
        index
    }

    /// The rows of list box select `index` (`multiple` or a `size` above 1), which its
    /// replaced layout sizes and [`super::tree`] lays out as a block container: Chromium
    /// gives each option and optgroup a block box there, where a drop-down select's
    /// options have none. Other block-level children (an `<hr>`) are ordinary boxes;
    /// text and inline-level elements have none.
    fn list_box_children(&mut self, index: u32, id: NodeId) {
        for child in self.children_of(id, &self.box_style(index)) {
            let Child::Element(c, style) = child else {
                continue;
            };
            let b = match self.local_name(c) {
                Some(("option", ElementNamespace::Html)) => self.option_row(c, style, index),
                Some(("optgroup", ElementNamespace::Html)) => {
                    let group = self.push_box(LBox::new(Some(c), Kind::Element, style, index));
                    // The group's label: one row above its options, as tall as an option
                    // (Chromium's `-internal-optgroup-label` part).
                    let label_style = self.styles.list_box_label_style(&self.box_style(group));
                    let mut label = LBox::new(None, Kind::Anonymous, label_style, group);
                    label.inline = Some(Box::new(super::inline::InlineContent::default()));
                    label.line_if_empty = true;
                    let label = self.push_box(label);
                    self.engine.boxes[group as usize].children.push(label);
                    for option in self.children_of(c, &self.box_style(group)) {
                        if let Child::Element(o, style) = option {
                            if matches!(
                                self.local_name(o),
                                Some(("option", ElementNamespace::Html))
                            ) {
                                let row = self.option_row(o, style, group);
                                self.engine.boxes[group as usize].children.push(row);
                            }
                        }
                    }
                    group
                }
                _ if self.level(c, &style) != Level::Inline => self.element_box(c, style, index),
                _ => continue,
            };
            self.engine.boxes[index as usize].children.push(b);
        }
    }

    /// An option of a list box: a block one line tall. Chromium lays out the option's
    /// label in its shadow tree, so its child nodes have no boxes.
    fn option_row(&mut self, id: NodeId, style: Arc<ComputedValues>, parent: u32) -> u32 {
        let mut b = LBox::new(Some(id), Kind::Element, style, parent);
        b.inline = Some(Box::new(super::inline::InlineContent::default()));
        b.line_if_empty = true;
        self.push_box(b)
    }

    /// Marks fieldset box `index`'s rendered legend: its first child box that is a
    /// `<legend>` in flow, not floated.
    fn mark_rendered_legend(&mut self, index: u32) {
        let legend = self.engine.boxes[index as usize]
            .children
            .iter()
            .copied()
            .find(|&c| {
                let b = &self.engine.boxes[c as usize];
                !b.out_of_flow
                    && b.kind == Kind::Element
                    && b.style.clone_float() == style::computed_values::float::T::None
                    && b.node.is_some_and(|n| {
                        matches!(self.local_name(n), Some(("legend", ElementNamespace::Html)))
                    })
            });
        if let Some(legend) = legend {
            self.engine.boxes[legend as usize].rendered_legend = true;
            self.engine.boxes[index as usize].fieldset = true;
        }
    }

    fn box_style(&self, index: u32) -> Arc<ComputedValues> {
        self.engine.boxes[index as usize].style.clone()
    }

    /// Children of a block container: block-level boxes, with runs of inline-level content
    /// wrapped in anonymous blocks, or one inline formatting context when every child is
    /// inline-level.
    fn flow_children(&mut self, index: u32, id: NodeId) {
        let children = self.children_of(id, &self.box_style(index));
        let first_block = children.iter().position(|c| match c {
            Child::Text(..) => false,
            Child::Element(e, s) => self.level(*e, s) == Level::Block,
        });
        let Some(first_block) = first_block else {
            let content = self.inline_content(index, &children);
            self.engine.boxes[index as usize].inline = Some(Box::new(content));
            return;
        };
        let mut run: Vec<Child> = Vec::new();
        for (i, child) in children.into_iter().enumerate() {
            let level = match &child {
                Child::Text(..) => Level::Inline,
                // Not block-level, as the search above found: only out-of-flow or not.
                Child::Element(_, s) if i < first_block => {
                    if is_out_of_flow(s) {
                        Level::OutOfFlow
                    } else {
                        Level::Inline
                    }
                }
                Child::Element(..) if i == first_block => Level::Block,
                Child::Element(e, s) => self.level(*e, s),
            };
            match (level, child) {
                (Level::Block, Child::Element(e, s)) => {
                    self.flush_run(index, &mut run);
                    let b = self.element_box(e, s, index);
                    self.engine.boxes[index as usize].children.push(b);
                }
                (Level::OutOfFlow, Child::Element(e, s)) if run.is_empty() => {
                    let b = self.element_box(e, s, index);
                    self.engine.boxes[index as usize].children.push(b);
                }
                (_, child) => run.push(child),
            }
        }
        self.flush_run(index, &mut run);
    }

    /// Children of a flex or grid container: every element is an item; runs of text are
    /// wrapped in anonymous items.
    fn item_children(&mut self, index: u32, id: NodeId) {
        let children = self.children_of(id, &self.box_style(index));
        let mut run: Vec<Child> = Vec::new();
        for child in children {
            match child {
                Child::Text(..) => run.push(child),
                Child::Element(e, s) => {
                    self.flush_run(index, &mut run);
                    let b = self.element_box(e, s, index);
                    self.engine.boxes[index as usize].children.push(b);
                }
            }
        }
        self.flush_run(index, &mut run);
        // Items are laid out and painted in order-modified document order (css-flexbox
        // §5.4, css-grid §4.3): a stable sort by `order`, as Chromium's order iterator
        // walks them. Anonymous items have the initial `order` of 0.
        let boxes = &mut self.engine.boxes;
        let mut children = std::mem::take(&mut boxes[index as usize].children);
        if children
            .iter()
            .any(|&c| boxes[c as usize].style.get_position().order != 0)
        {
            children.sort_by_key(|&c| boxes[c as usize].style.get_position().order);
        }
        boxes[index as usize].children = children;
    }

    fn flush_run(&mut self, parent: u32, run: &mut Vec<Child>) {
        if run.is_empty() {
            return;
        }
        let parent_style = self.box_style(parent);
        if self.is_blank_run(&parent_style, run) {
            run.clear();
            return;
        }
        let style = self.styles.anonymous_box_style(&parent_style);
        let anon = self.push_box(LBox::new(None, Kind::Anonymous, style, parent));
        let children = std::mem::take(run);
        let content = self.inline_content(anon, &children);
        self.engine.boxes[anon as usize].inline = Some(Box::new(content));
        self.engine.boxes[parent as usize].children.push(anon);
    }

    /// Whether a run of inline content in a box with `parent_style` is only collapsible
    /// white space, which generates no anonymous box.
    fn is_blank_run(&self, parent_style: &ComputedValues, run: &[Child]) -> bool {
        let preserves = !matches!(
            parent_style.get_inherited_text().white_space_collapse,
            style::computed_values::white_space_collapse::T::Collapse
                | style::computed_values::white_space_collapse::T::PreserveBreaks
        );
        run.iter().all(|c| match c {
            Child::Text(t, _) => {
                !preserves
                    && matches!(&self.store.node(*t).map(|n| &n.kind), Ok(NodeKind::Text(text))
                        if text.chars().all(|c| matches!(c, ' ' | '\t' | '\n' | '\r' | '\u{c}')))
            }
            Child::Element(..) => false,
        })
    }

    /// The box of element `id` that [`build`] made, or `NONE`.
    fn built_box(&self, id: NodeId) -> u32 {
        self.engine.box_of(id).unwrap_or(NONE)
    }

    /// The children inline formatting context root `root` was built from: an element's
    /// children, or for an anonymous block, its run of its parent's children (runs are
    /// separated by the parent's other child boxes, and blank runs make no box).
    fn run_of(&self, root: u32) -> Option<Vec<Child>> {
        let b = &self.engine.boxes[root as usize];
        if b.kind == Kind::Element {
            return Some(self.children_of(b.node?, &b.style));
        }
        if b.kind != Kind::Anonymous {
            return None;
        }
        let parent = b.parent;
        let p = self.engine.boxes.get(parent as usize)?;
        let index = p
            .children
            .iter()
            .filter(|&&c| self.engine.boxes[c as usize].kind == Kind::Anonymous)
            .position(|&c| c == root)?;
        let parent_style = p.style.clone();
        let mut runs = 0;
        let mut run = Vec::new();
        let mut children = self.children_of(p.node?, &parent_style).into_iter();
        loop {
            let child = children.next();
            let ends_run = match &child {
                None => true,
                Some(Child::Text(..)) => false,
                Some(Child::Element(e, _)) => {
                    let own = self.built_box(*e);
                    own != NONE && self.engine.boxes[own as usize].parent == parent
                }
            };
            if !ends_run {
                run.push(child.unwrap());
                continue;
            }
            if !run.is_empty() && !self.is_blank_run(&parent_style, &run) {
                if runs == index {
                    return Some(run);
                }
                runs += 1;
            }
            run.clear();
            child.as_ref()?;
        }
    }

    fn inline_content(&mut self, root: u32, children: &[Child]) -> super::inline::InlineContent {
        let mut content = ContentBuilder::new();
        let wrap = wraps(&self.box_style(root));
        self.inline_walk(root, &mut content, children, wrap);
        content.finish()
    }

    /// Flattens `children` into `content`; `wrap` is whether their parent wraps lines.
    fn inline_walk(
        &mut self,
        root: u32,
        content: &mut ContentBuilder,
        children: &[Child],
        wrap: bool,
    ) {
        for child in children {
            match child {
                Child::Text(t, parent_style) => {
                    let Ok(node) = self.store.node(*t) else {
                        continue;
                    };
                    let NodeKind::Text(text) = &node.kind else {
                        continue;
                    };
                    content.push_text(*t, text, parent_style);
                }
                Child::Element(e, s) => {
                    if matches!(self.local_name(*e), Some(("br", ElementNamespace::Html))) {
                        let br = if self.query {
                            self.built_box(*e)
                        } else {
                            let mut b = LBox::new(Some(*e), Kind::Span, s.clone(), root);
                            b.inline_root = root;
                            self.push_box(b)
                        };
                        content.push_break(br);
                        continue;
                    }
                    if matches!(self.local_name(*e), Some(("wbr", ElementNamespace::Html))) {
                        // A break opportunity with no box. Chromium breaks there even under
                        // `white-space: nowrap` (`LayoutWordBreak`).
                        content.push_break_opportunity(true);
                        continue;
                    }
                    if !is_out_of_flow(s) && self.is_span(*e, s) {
                        let span = if self.query {
                            self.built_box(*e)
                        } else {
                            let mut b = LBox::new(Some(*e), Kind::Span, s.clone(), root);
                            b.inline_root = root;
                            self.push_box(b)
                        };
                        content.push_span_start(span);
                        let kids = self.children_of(*e, s);
                        self.inline_walk(root, content, &kids, wraps(s));
                        content.push_span_end(span);
                    } else {
                        let in_flow = !is_out_of_flow(s);
                        let b = if self.query {
                            self.built_box(*e)
                        } else {
                            let b = self.element_box(*e, s.clone(), root);
                            self.engine.boxes[root as usize].children.push(b);
                            b
                        };
                        content.push_atomic(b, in_flow, wrap);
                    }
                }
            }
        }
    }
}

/// HTML's rules for parsing non-negative integers: leading digits after whitespace and an
/// optional `+`, so `colspan="2abc"` is 2.
fn parse_non_negative_integer(value: &str) -> Option<u32> {
    let value = value.trim_start_matches(|c: char| c.is_ascii_whitespace());
    let value = value.strip_prefix('+').unwrap_or(value);
    let digits = value.bytes().take_while(u8::is_ascii_digit);
    let mut parsed = None;
    for digit in digits {
        let n: u32 = parsed.unwrap_or(0);
        parsed = Some(n.saturating_mul(10).saturating_add(u32::from(digit - b'0')));
    }
    parsed
}

fn wraps(style: &ComputedValues) -> bool {
    style.get_inherited_text().text_wrap_mode == style::values::computed::text::TextWrapMode::Wrap
}

fn is_out_of_flow(style: &ComputedValues) -> bool {
    matches!(
        stylo_taffy::CopyStyleGetters::clone_position(style),
        style::computed_values::position::T::Absolute | style::computed_values::position::T::Fixed
    )
}
