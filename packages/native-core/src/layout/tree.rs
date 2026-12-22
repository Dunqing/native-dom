//! Taffy's tree traits over the box tree.

use style::properties::ComputedValues;
use style::values::computed::length_percentage::CalcLengthPercentage;
use style::values::computed::CSSPixelLength;
use style::Atom;
use stylo_taffy::CopyStyleGetters as _;
use stylo_taffy::TaffyStyloStyle;
use taffy::{
    compute_block_layout, compute_cached_layout, compute_flexbox_layout, compute_grid_layout,
    compute_oof_layout, BlockContext, CalcHandle, DetailedLayoutInfo, Display, Layout,
    LayoutContainingBlock, LayoutInput, LayoutOutput, LayoutPartialTree, NodeId, RunMode,
    TraversePartialTree, TraverseTree,
};

use super::{Kind, LayoutEngine, NONE};

pub(crate) fn resolve_calc(calc: CalcHandle, basis: f32) -> f32 {
    // SAFETY: stylo_taffy stores pointers to the `CalcLengthPercentage` of a computed style
    // the box keeps alive.
    let calc = unsafe { &*(calc.ptr() as *const CalcLengthPercentage) };
    // Chromium resolves lengths to its 1/64 px layout units, truncating, so calc() widths
    // that add up to their container fit in it instead of overflowing by float error.
    let px = calc.resolve(CSSPixelLength::new(basis)).px();
    (px * 64.0).trunc() / 64.0
}

/// A layout in Chromium's 1/64 px layout units, which it computes geometry in: each
/// length and offset truncates to its units, as Chromium's `LayoutUnit(float)` does,
/// allowing for float error, so an edge that should be at 320 isn't at 320.0012 from
/// accumulated float error. Taffy still sums the unsnapped floats, so an offset after
/// several fractional sizes can differ from Chromium's sum of truncated ones by 1/64 px.
fn layout_units(layout: &Layout) -> Layout {
    let units = |v: f32| (v * 64.0 + 0.05f32.copysign(v)).trunc() / 64.0;
    let rect = |r: taffy::Rect<f32>| taffy::Rect {
        left: units(r.left),
        right: units(r.right),
        top: units(r.top),
        bottom: units(r.bottom),
    };
    Layout {
        location: taffy::Point {
            x: units(layout.location.x),
            y: units(layout.location.y),
        },
        size: taffy::Size {
            width: units(layout.size.width),
            height: units(layout.size.height),
        },
        border: rect(layout.border),
        padding: rect(layout.padding),
        margin: rect(layout.margin),
        ..*layout
    }
}

/// Moves the in-flow content of table cell `node` down by the shift its table aligns it
/// with (`table::align_cell`), as Chromium's `FinalizeTableCellLayout` moves a cell's
/// children: their boxes, the out-of-flow candidates' static positions and the baselines.
/// An inline formatting context root moves its lines itself (`inline::compute`).
fn shift_cell_content(pass: &mut LayoutPass<'_>, node: NodeId, output: &mut LayoutOutput) {
    let shift = super::table::cell_shift(pass, node);
    if shift == 0.0 || pass.lbox(node).inline.is_some() {
        return;
    }
    for i in 0..pass.lbox(node).children.len() {
        let child = pass.lbox(node).children[i] as usize;
        let b = &mut pass.engine.boxes[child];
        if !b.out_of_flow {
            b.layout.location.y += shift;
        }
    }
    output
        .oof_candidates
        .translate(taffy::Point { x: 0.0, y: shift });
    output.baselines.first = output.baselines.first.map(|b| b + shift);
    output.baselines.last = output.baselines.last.map(|b| b + shift);
    // The scrollable overflow already reaches the cell's bottom, which the moved content
    // stays above: the row has room for it below its baseline.
}

pub(crate) struct LayoutPass<'a> {
    pub engine: &'a mut LayoutEngine,
    /// The out-of-flow boxes the positioned spans of the inline formatting context just laid
    /// out claimed; they are hoisted to that context's root, which owns their geometry.
    pub span_hoisted: Vec<NodeId>,
    /// The row flex containers being laid out, innermost last.
    pub flex_rows: Vec<FlexRow>,
}

/// A row flex container being laid out.
#[derive(Clone, Copy)]
pub(crate) struct FlexRow {
    pub node: NodeId,
    /// Whether the row has a definite cross size its stretched items take
    /// ([`stretch_measure_without_definite_height`]).
    pub definite: bool,
    /// The row's known border-box width and its parent's width, which give its definite
    /// inner width, if any ([`LayoutPass::flex_row_inner_width`]).
    pub known_width: Option<f32>,
    pub parent_width: Option<f32>,
}

pub(crate) type BoxStyle<'a> = TaffyStyloStyle<&'a ComputedValues>;

impl LayoutPass<'_> {
    /// Whether flex container `node` has an in-flow ratio-only replaced item with an
    /// `auto` width ([`super::replaced::is_ratio_only`]).
    fn has_ratio_only_item(&self, node: NodeId) -> bool {
        self.lbox(node)
            .children
            .iter()
            .any(|&child| self.is_ratio_only_item(child))
    }

    fn clear_ratio_only_caches(&mut self, node: NodeId) {
        for i in 0..self.lbox(node).children.len() {
            let child = self.lbox(node).children[i];
            if self.is_ratio_only_item(child) {
                taffy::CacheTree::cache_clear(self, NodeId::from(child as usize));
            }
        }
    }

    fn is_ratio_only_item(&self, child: u32) -> bool {
        let b = &self.engine.boxes[child as usize];
        !b.out_of_flow
            && b.replaced().is_some_and(super::replaced::is_ratio_only)
            && taffy::CoreStyle::size(&self.style(NodeId::from(child as usize)))
                .width
                .is_auto()
    }

    /// The horizontal padding and borders of row flex container `node`, and its definite
    /// inner width, if any, from its known border-box width or else its `width`, clamped by
    /// `min-width` and `max-width`, as Taffy sizes the container.
    pub(crate) fn flex_row_inner_width(
        &self,
        node: NodeId,
        known_width: Option<f32>,
        parent: Option<f32>,
    ) -> (f32, Option<f32>) {
        use taffy::{CoreStyle as _, MaybeResolve as _, ResolveOrZero as _};
        let style = self.style(node);
        let pb = (style.padding().resolve_or_zero(parent, resolve_calc)
            + style.border().resolve_or_zero(parent, resolve_calc))
        .horizontal_axis_sum();
        let inner_width = known_width
            .or_else(|| {
                let border_box = |w: Option<f32>| {
                    w.map(|w| match style.box_sizing() {
                        taffy::BoxSizing::ContentBox => w + pb,
                        taffy::BoxSizing::BorderBox => w,
                    })
                };
                let width = border_box(style.size().width.maybe_resolve(parent, resolve_calc))?;
                let min = border_box(style.min_size().width.maybe_resolve(parent, resolve_calc));
                let max = border_box(style.max_size().width.maybe_resolve(parent, resolve_calc));
                Some(taffy::MaybeMath::maybe_max(
                    taffy::MaybeMath::maybe_min(width, max),
                    min,
                ))
            })
            .map(|w| (w - pb).max(0.0));
        (pb, inner_width)
    }

    #[inline]
    pub(crate) fn style(&self, node: NodeId) -> BoxStyle<'_> {
        let b = &self.engine.boxes[usize::from(node)];
        TaffyStyloStyle::new(b.layout_style(), b.flags)
    }

    #[inline]
    pub(crate) fn lbox(&self, node: NodeId) -> &super::LBox {
        &self.engine.boxes[usize::from(node)]
    }

    #[inline]
    pub(crate) fn lbox_mut(&mut self, node: NodeId) -> &mut super::LBox {
        &mut self.engine.boxes[usize::from(node)]
    }

    fn compute_internal(
        &mut self,
        node: NodeId,
        inputs: LayoutInput,
        block_ctx: Option<&mut BlockContext<'_>>,
    ) -> LayoutOutput {
        let mut output = self.dispatch(node, inputs, block_ctx);
        if inputs.run_mode == RunMode::PerformLayout {
            shift_cell_content(self, node, &mut output);
            end_margins_overflow(self, node, inputs, &mut output);
            let span_hoisted = std::mem::take(&mut self.span_hoisted);
            compute_oof_layout(self, node, &mut output);
            if !span_hoisted.is_empty() {
                self.add_hoisted_children(node, &span_hoisted);
            }
        }
        output
    }

    fn dispatch(
        &mut self,
        node: NodeId,
        inputs: LayoutInput,
        block_ctx: Option<&mut BlockContext<'_>>,
    ) -> LayoutOutput {
        let b = self.lbox(node);
        if b.kind == Kind::Span {
            return LayoutOutput::HIDDEN;
        }
        if b.replaced().is_some() {
            let has_children = !b.children.is_empty();
            let mut output = super::replaced::compute(self, node, inputs);
            // A list box select sizes as a replaced element, then lays its rows out as a
            // block container of that size ([`super::build`]).
            if has_children && inputs.run_mode == RunMode::PerformLayout {
                let rows = compute_block_layout(
                    self,
                    node,
                    LayoutInput {
                        known_dimensions: output.size.map(Some),
                        ..inputs
                    },
                    None,
                );
                output.scrollable_overflow_rect = rows.scrollable_overflow_rect;
            }
            return output;
        }
        if b.inline.is_some() {
            let inputs = super::table::inline_content_inputs(self, node, inputs);
            return super::inline::compute(self, node, inputs);
        }
        if self.lbox(node).style.clone_display().inside()
            == style::values::specified::box_::DisplayInside::Table
        {
            return super::table::compute(self, node, inputs);
        }
        let display = taffy::CoreStyle::box_generation_mode(&self.style(node));
        if display == taffy::BoxGenerationMode::None {
            return LayoutOutput::HIDDEN;
        }
        match stylo_taffy::convert::display(self.lbox(node).style.clone_display()) {
            Display::Flex => {
                use taffy::{CoreStyle as _, FlexboxContainerStyle as _, MaybeResolve as _};
                let style = self.style(node);
                let row = matches!(
                    style.flex_direction(),
                    taffy::FlexDirection::Row | taffy::FlexDirection::RowReverse
                );
                // CSS Flexbox 1 §9.8: only a single-line container with a definite cross
                // size gives its stretched items a definite one.
                let definite = style.flex_wrap() == taffy::FlexWrap::NoWrap
                    && (inputs.known_dimensions.height.is_some()
                        || style
                            .size()
                            .height
                            .maybe_resolve(inputs.parent_size.height, resolve_calc)
                            .is_some());
                // With no definite inner width, the padding and borders of a row container
                // with a ratio-only replaced item, laid out again below.
                let mut refill_pb = None;
                if row && self.engine.ratio_only_built && self.has_ratio_only_item(node) {
                    // A ratio-only item's flex basis is the row's inner width
                    // (`flex_basis_fill_width`), which its cache key doesn't hold: Taffy
                    // measures it with no parent width in the main axis. Its sizes from an
                    // earlier layout of the row, in this pass or a previous one, may have
                    // another inner width, so the row measures it afresh (t957). Rows look
                    // for such items only once one was built: scanning every row's children
                    // cost CodSpeed's "getBoundingClientRect after width change" 0.23%.
                    self.clear_ratio_only_caches(node);
                    // Only a ratio-only item reads the row's inner width: the second pass
                    // below, for a row whose width isn't known, and `flex_basis_fill_width`,
                    // which resolves it from `FlexRow` when asked. Deferring it, with the
                    // per-item work in `get_flexbox_child_style`, took CodSpeed's
                    // "getBoundingClientRect after width change" (250 flex rows) from 133.0M
                    // to 130.3M instructions on 305a1f1 (callgrind, t938).
                    if inputs.known_dimensions.width.is_none() {
                        let (pb, inner_width) =
                            self.flex_row_inner_width(node, None, inputs.parent_size.width);
                        if inner_width.is_none() {
                            refill_pb = Some(pb);
                        }
                    }
                }
                if row {
                    self.flex_rows.push(FlexRow {
                        node,
                        definite,
                        known_width: inputs.known_dimensions.width,
                        parent_width: inputs.parent_size.width,
                    });
                }
                let mut output = compute_flexbox_layout(self, node, inputs);
                let refill = refill_pb.filter(|&pb| {
                    output.size.width > pb
                        && !(inputs.run_mode == taffy::RunMode::ComputeSize
                            && inputs.axis == taffy::RequestedAxis::Horizontal)
                });
                if refill.is_some() {
                    // Chromium lays the items out again in the width the container took,
                    // where a ratio-only item's flex basis is the inner width, so it fills
                    // the container and shrinks with its siblings.
                    let width = output.size.width;
                    if let Some(row) = self.flex_rows.last_mut() {
                        row.known_width = Some(width);
                    }
                    // Their cached sizes were measured without the width.
                    self.clear_ratio_only_caches(node);
                    let known_dimensions = taffy::Size {
                        width: Some(width),
                        ..inputs.known_dimensions
                    };
                    output = compute_flexbox_layout(
                        self,
                        node,
                        LayoutInput {
                            known_dimensions,
                            ..inputs
                        },
                    );
                }
                if row {
                    self.flex_rows.pop();
                }
                output
            }
            Display::Grid => compute_grid_layout(self, node, inputs),
            Display::FlowRoot => compute_block_layout(self, node, inputs, None),
            Display::None => LayoutOutput::HIDDEN,
            Display::Block if self.lbox(node).fieldset => {
                super::fieldset::compute(self, node, inputs)
            }
            Display::Block => {
                // Block containers that establish a formatting context of their own do not
                // share floats or margins with their parent's.
                if establishes_bfc(&self.lbox(node).style) {
                    compute_block_layout(self, node, inputs, None)
                } else {
                    compute_block_layout(self, node, inputs, block_ctx)
                }
            }
        }
    }
}

/// A block scroll container's scrollable overflow also reaches its in-flow children's
/// end margins, then its end padding (CSS Overflow 3 §2.2, as Chromium has it). Taffy's
/// block layout counts only negative margins of block children; flex and grid count them.
fn end_margins_overflow(
    pass: &LayoutPass<'_>,
    node: NodeId,
    inputs: LayoutInput,
    output: &mut LayoutOutput,
) {
    use taffy::{CoreStyle as _, ResolveOrZero as _};
    let b = pass.lbox(node);
    if b.inline.is_some()
        || (b.replaced().is_some() && b.children.is_empty())
        || !super::is_scroll_container(&b.style)
        || !matches!(
            b.style.clone_display().inside(),
            style::values::specified::box_::DisplayInside::Flow
                | style::values::specified::box_::DisplayInside::FlowRoot
        )
    {
        return;
    }
    let overflow = output.scrollable_overflow_rect;
    let reversed = overflow.is_reversed();
    let style = pass.style(node);
    let padding = style
        .padding()
        .resolve_or_zero(inputs.parent_size.width, resolve_calc);
    let border = style
        .border()
        .resolve_or_zero(inputs.parent_size.width, resolve_calc);
    let (mut right, mut bottom) = (overflow.right(), overflow.bottom());
    for &child in &b.children {
        let c = &pass.engine.boxes[child as usize];
        if c.out_of_flow || c.style.clone_float().is_floating() {
            continue;
        }
        let l = &c.layout;
        if !reversed.x {
            right = right.max(
                l.location.x - border.left + l.size.width + l.margin.right.max(0.0) + padding.right,
            );
        }
        if !reversed.y {
            bottom = bottom.max(
                l.location.y - border.top
                    + l.size.height
                    + l.margin.bottom.max(0.0)
                    + padding.bottom,
            );
        }
    }
    if right != overflow.right() || bottom != overflow.bottom() {
        output.scrollable_overflow_rect = taffy::ScrollableOverflow::new(
            taffy::Rect {
                left: overflow.left(),
                top: overflow.top(),
                right,
                bottom,
            },
            reversed,
        );
    }
}

fn establishes_bfc(style: &ComputedValues) -> bool {
    use style::values::specified::box_::DisplayOutside;
    let display = style.clone_display();
    display.outside() == DisplayOutside::Inline
        || super::is_scroll_container(style)
        || style.clone_float().is_floating()
}

pub(crate) struct ChildIter<'a> {
    children: &'a [u32],
    index: usize,
}

impl Iterator for ChildIter<'_> {
    type Item = NodeId;
    fn next(&mut self) -> Option<NodeId> {
        let child = *self.children.get(self.index)?;
        self.index += 1;
        Some(NodeId::from(child as usize))
    }
}

impl TraversePartialTree for LayoutPass<'_> {
    type ChildIter<'a>
        = ChildIter<'a>
    where
        Self: 'a;

    fn child_ids(&self, node: NodeId) -> Self::ChildIter<'_> {
        let b = self.lbox(node);
        // Inline formatting context roots lay out their atomic inlines themselves.
        let children = if b.inline.is_some() {
            &[][..]
        } else {
            &b.children[..]
        };
        ChildIter { children, index: 0 }
    }

    fn child_count(&self, node: NodeId) -> usize {
        let b = self.lbox(node);
        if b.inline.is_some() {
            0
        } else {
            b.children.len()
        }
    }

    fn get_child_id(&self, node: NodeId, index: usize) -> NodeId {
        NodeId::from(self.lbox(node).children[index] as usize)
    }
}

impl TraverseTree for LayoutPass<'_> {}

impl LayoutPartialTree for LayoutPass<'_> {
    type CoreContainerStyle<'a>
        = BoxStyle<'a>
    where
        Self: 'a;
    type CustomIdent = Atom;

    fn get_core_container_style(&self, node: NodeId) -> Self::CoreContainerStyle<'_> {
        self.style(node)
    }

    fn resolve_calc_value(&self, calc: CalcHandle, basis: f32) -> f32 {
        resolve_calc(calc, basis)
    }

    fn set_unrounded_layout(&mut self, node: NodeId, layout: &Layout) {
        let mut layout = layout_units(layout);
        // A table is as wide as its layout made it, never narrower than its columns, where
        // Taffy's grid and absolute layout give a box the width they computed for it
        // (clamped by `max-width`), as Chromium.
        let b = self.lbox(node);
        if b.style.get_box().display.inside()
            == style::values::specified::box_::DisplayInside::Table
        {
            if let Some(size) = b.cache.layout_size() {
                layout.size.width = layout.size.width.max(size.width);
            }
        }
        self.lbox_mut(node).layout = layout;
    }

    fn compute_child_layout(&mut self, node: NodeId, inputs: LayoutInput) -> LayoutOutput {
        let inputs = stretch_measure_without_definite_height(self, node, inputs);
        let inputs = size_containment(self, node, block_axis_min_content_as_max(inputs));
        compute_cached_layout(self, node, inputs, |tree, node, inputs| {
            tree.compute_internal(node, inputs, None)
        })
    }
}

impl LayoutContainingBlock for LayoutPass<'_> {
    type OofItemStyle<'a>
        = BoxStyle<'a>
    where
        Self: 'a;

    fn get_oof_item_style(&self, node: NodeId) -> Self::OofItemStyle<'_> {
        self.style(node)
    }

    fn clear_hoisted_children(&mut self, node: NodeId) {
        let Some(rare) = self.lbox_mut(node).rare.as_mut() else {
            return;
        };
        let mut hoisted = std::mem::take(&mut rare.hoisted);
        let cb = usize::from(node) as u32;
        for h in &hoisted {
            let b = &mut self.engine.boxes[*h as usize];
            if b.containing_block == cb {
                b.containing_block = NONE;
            }
        }
        hoisted.clear();
        if let Some(rare) = self.lbox_mut(node).rare.as_mut() {
            rare.hoisted = hoisted;
        }
    }

    fn add_hoisted_children(&mut self, node: NodeId, hoisted: &[NodeId]) {
        let cb = usize::from(node) as u32;
        for &h in hoisted {
            self.engine.boxes[usize::from(h)].containing_block = cb;
        }
        if hoisted.is_empty() {
            return;
        }
        self.lbox_mut(node)
            .rare_mut()
            .hoisted
            .extend(hoisted.iter().map(|&h| usize::from(h) as u32));
    }

    fn get_detailed_layout_info(&self, node: NodeId) -> &DetailedLayoutInfo<Atom> {
        self.lbox(node).detailed()
    }
}

impl taffy::CacheTree for LayoutPass<'_> {
    fn cache_get(&self, node: NodeId, inputs: &LayoutInput) -> Option<LayoutOutput> {
        self.lbox(node).cache.get(inputs)
    }

    fn cache_store(&mut self, node: NodeId, inputs: &LayoutInput, output: LayoutOutput) {
        self.lbox_mut(node).cache.store(inputs, output);
    }

    fn cache_clear(&mut self, node: NodeId) {
        self.lbox_mut(node).cache.clear();
    }
}

impl taffy::LayoutBlockContainer for LayoutPass<'_> {
    type BlockContainerStyle<'a>
        = BoxStyle<'a>
    where
        Self: 'a;
    type BlockItemStyle<'a>
        = BoxStyle<'a>
    where
        Self: 'a;

    fn get_block_container_style(&self, node: NodeId) -> Self::BlockContainerStyle<'_> {
        self.style(node)
    }

    fn get_block_child_style(&self, child: NodeId) -> Self::BlockItemStyle<'_> {
        self.style(child)
    }

    fn compute_block_child_layout(
        &mut self,
        node: NodeId,
        inputs: LayoutInput,
        block_ctx: Option<&mut BlockContext<'_>>,
    ) -> LayoutOutput {
        let inputs = size_containment(self, node, block_axis_min_content_as_max(inputs));
        compute_cached_layout(self, node, inputs, |tree, node, inputs| {
            tree.compute_internal(node, inputs, block_ctx)
        })
    }
}

/// Taffy measures a stretched flex item's flex base size with the line's available cross
/// size as its known cross size, also when that size isn't definite (a multi-line
/// container, or one without a definite cross size: CSS Flexbox 1 §9.8). In a row the
/// item's height would then reach its width through an aspect ratio: a canvas in a flex
/// box in a wrapping row took the wrapping container's whole height and twice its width
/// (Vuetify's color picker). The item is measured with an indefinite height instead, as
/// Chromium does.
fn stretch_measure_without_definite_height(
    tree: &LayoutPass<'_>,
    node: NodeId,
    mut inputs: LayoutInput,
) -> LayoutInput {
    use taffy::{CoreStyle as _, FlexboxContainerStyle as _, FlexboxItemStyle as _};
    let (Some(height), None, taffy::AvailableSpace::Definite(available)) = (
        inputs.known_dimensions.height,
        inputs.known_dimensions.width,
        inputs.available_space.height,
    ) else {
        return inputs;
    };
    if inputs.run_mode != RunMode::ComputeSize || height != available {
        return inputs;
    }
    let b = tree.lbox(node);
    let Some(&FlexRow {
        node: parent,
        definite,
        ..
    }) = tree.flex_rows.last()
    else {
        return inputs;
    };
    if definite || b.out_of_flow || usize::from(parent) != b.parent as usize {
        return inputs;
    }
    let parent = tree.style(parent);
    let item = tree.style(node);
    let align = item.align_self().unwrap_or(parent.align_items());
    let margin = item.margin();
    if matches!(
        align.keyword,
        taffy::AlignItemsKeyword::Normal | taffy::AlignItemsKeyword::Stretch
    ) && item.size().height.is_auto()
        && !margin.top.is_auto()
        && !margin.bottom.is_auto()
    {
        inputs.known_dimensions.height = None;
    }
    inputs
}

/// Size containment (CSS Containment 2 §3.2): a box with `contain: inline-size` (or `size`)
/// sizes as if it had no content on the inline axis, so its min-, max- and fit-content
/// widths are its padding and border, and one with `contain: size` does the same on the
/// block axis. Parents pass the width they give a box as a known width, so an unknown width
/// here is always a content-based one. Its content is still laid out inside the size it
/// then gets.
fn size_containment(tree: &LayoutPass<'_>, node: NodeId, mut inputs: LayoutInput) -> LayoutInput {
    use style::values::specified::box_::{Contain, ContainerType};
    use taffy::{CoreStyle as _, MaybeResolve as _, ResolveOrZero as _};
    let computed = &tree.lbox(node).style;
    let box_style = computed.get_box();
    let mut contain = box_style.contain;
    // Servo does not fold container-type into effective containment. The
    // child dimensions may themselves depend on this box via cq units.
    if box_style.container_type.is_size_container_type()
        && crate::stylo::supports_size_containment(box_style.get_display())
    {
        use super::Replaced;
        let mut axes = if box_style.container_type.intersects(ContainerType::SIZE) {
            Contain::INLINE_SIZE | Contain::BLOCK_SIZE
        } else if computed.writing_mode.is_horizontal() {
            Contain::INLINE_SIZE
        } else {
            Contain::BLOCK_SIZE
        };
        // Chromium retains intrinsic control dimensions independent of content.
        match tree.lbox(node).replaced() {
            Some(
                Replaced::TextField { .. } | Replaced::TextArea { .. } | Replaced::Select { .. },
            ) => axes = Contain::empty(),
            Some(Replaced::Range | Replaced::File { .. }) => axes.remove(Contain::INLINE_SIZE),
            _ => {}
        }
        contain.insert(axes);
    }
    if !contain.intersects(Contain::INLINE_SIZE | Contain::BLOCK_SIZE) {
        return inputs;
    }
    let style = tree.style(node);
    let padding = style
        .padding()
        .resolve_or_zero(inputs.parent_size.width, resolve_calc);
    let border = style
        .border()
        .resolve_or_zero(inputs.parent_size.width, resolve_calc);
    let size = style.size();
    if contain.contains(Contain::INLINE_SIZE)
        && inputs.known_dimensions.width.is_none()
        // A percentage of the indefinite width of an intrinsic sizing pass counts as auto.
        && size
            .width
            .maybe_resolve(inputs.parent_size.width, resolve_calc)
            .is_none()
    {
        inputs.known_dimensions.width =
            Some(padding.left + padding.right + border.left + border.right);
    }
    if contain.contains(Contain::BLOCK_SIZE)
        && inputs.known_dimensions.height.is_none()
        && size
            .height
            .maybe_resolve(inputs.parent_size.height, resolve_calc)
            .is_none()
    {
        inputs.known_dimensions.height =
            Some(padding.top + padding.bottom + border.top + border.bottom);
    }
    inputs
}

/// A box's min-content block size is its max-content block size (CSS Sizing 3 §5.1),
/// so a min-content available height lays the box out as an indefinite one. Taffy
/// would otherwise break a column-wrap flex container into one column per item when a
/// grid sizes it into a `min-content` row, where Chromium keeps a single column.
fn block_axis_min_content_as_max(mut inputs: LayoutInput) -> LayoutInput {
    if inputs.available_space.height == taffy::AvailableSpace::MinContent {
        inputs.available_space.height = taffy::AvailableSpace::MaxContent;
    }
    inputs
}

impl taffy::LayoutFlexboxContainer for LayoutPass<'_> {
    type FlexboxContainerStyle<'a>
        = BoxStyle<'a>
    where
        Self: 'a;
    type FlexboxItemStyle<'a>
        = FlexItemStyle<'a>
    where
        Self: 'a;

    fn get_flexbox_container_style(&self, node: NodeId) -> Self::FlexboxContainerStyle<'_> {
        self.style(node)
    }

    #[inline]
    fn get_flexbox_child_style(&self, child: NodeId) -> Self::FlexboxItemStyle<'_> {
        let style = self.style(child);
        // Only a scroll container's automatic minimum is 0; an item that clips without
        // scrolling keeps its own overflow. Taffy asks for an item's style several times per
        // layout, so the parent's direction and the item's min size are read for scroll
        // containers alone, out of line, and this stays inlined (with the flex row's inner
        // width, measured in `compute_child_layout`, t938).
        let overflow = taffy::CoreStyle::overflow(&style);
        let content_min = if overflow.x.is_scroll_container() || overflow.y.is_scroll_container() {
            self.scroll_item_content_min(child)
        } else {
            None
        };
        FlexItemStyle { style, content_min }
    }
}

impl LayoutPass<'_> {
    /// For flex item `child`, a scroll container, whether its main min size is a content
    /// size ([`FlexItemStyle`]): `Some(row)` if so, where `row` is whether its container is a
    /// row.
    #[cold]
    #[inline(never)]
    fn scroll_item_content_min(&self, child: NodeId) -> Option<bool> {
        use taffy::FlexboxContainerStyle as _;
        let parent = self.lbox(child).parent;
        let row = parent != NONE
            && matches!(
                self.style(NodeId::from(parent as usize)).flex_direction(),
                taffy::FlexDirection::Row | taffy::FlexDirection::RowReverse
            );
        let position = self.lbox(child).layout_style().get_position();
        use style::values::generics::length::GenericSize as S;
        let content_min = if row {
            matches!(position.min_width, S::MinContent)
        } else {
            matches!(
                position.min_height,
                S::MinContent | S::MaxContent | S::FitContent
            )
        };
        content_min.then_some(row)
    }
}

/// A flex item's style as its flex container reads it. Taffy reads a `min-content` main
/// min size as `auto`, which a scroll container takes as 0 (CSS Flexbox 1 §4.5), and
/// takes a scroll container's flex basis as its contribution to the container's size, so
/// a `flex: 1 0 60px; min-height: min-content; overflow: auto` item and its container
/// stayed 60px tall (CKEditor's math form). Such an item reports a visible overflow, so
/// Taffy measures its min-content main size as its minimum and, in a column, its
/// contribution, as Chromium does. The flex algorithm reads an item's overflow only for
/// these and for its baseline, so in a row only the horizontal overflow changes; a
/// column's own baseline is no longer clamped to such a first item's height. The item's
/// own layout still scrolls. (A block size's min-, max- and fit-content sizes are one
/// size.)
pub(crate) struct FlexItemStyle<'a> {
    style: BoxStyle<'a>,
    /// For an item whose main min size is a content size: whether the main axis is
    /// horizontal.
    content_min: Option<bool>,
}

impl taffy::CoreStyle for FlexItemStyle<'_> {
    type CustomIdent = <BoxStyle<'static> as taffy::CoreStyle>::CustomIdent;
    fn box_generation_mode(&self) -> taffy::BoxGenerationMode {
        self.style.box_generation_mode()
    }
    fn is_block(&self) -> bool {
        self.style.is_block()
    }
    fn is_compressible_replaced(&self) -> bool {
        self.style.is_compressible_replaced()
    }
    fn is_replaced(&self) -> bool {
        self.style.is_replaced()
    }
    fn box_sizing(&self) -> taffy::BoxSizing {
        self.style.box_sizing()
    }
    fn direction(&self) -> taffy::Direction {
        self.style.direction()
    }
    fn overflow(&self) -> taffy::Point<taffy::Overflow> {
        let mut overflow = self.style.overflow();
        match self.content_min {
            // In a row Taffy reads `overflow.y` for the item's baseline too, so only the
            // main axis changes: the item's contribution stays its flex basis.
            Some(true) => overflow.x = taffy::Overflow::Visible,
            Some(false) => {
                overflow.x = taffy::Overflow::Visible;
                overflow.y = taffy::Overflow::Visible;
            }
            None => {}
        }
        overflow
    }
    fn scrollbar_width(&self) -> f32 {
        self.style.scrollbar_width()
    }
    fn position(&self) -> taffy::Position {
        self.style.position()
    }
    fn inset(&self) -> taffy::Rect<taffy::LengthPercentageAuto> {
        self.style.inset()
    }
    fn is_containing_block(&self) -> taffy::ContainingBlockClaims {
        self.style.is_containing_block()
    }
    fn size(&self) -> taffy::Size<taffy::Dimension> {
        self.style.size()
    }
    fn min_size(&self) -> taffy::Size<taffy::LengthPercentageAuto> {
        self.style.min_size()
    }
    fn max_size(&self) -> taffy::Size<taffy::LengthPercentageAuto> {
        self.style.max_size()
    }
    fn aspect_ratio(&self) -> Option<f32> {
        self.style.aspect_ratio()
    }
    fn margin(&self) -> taffy::Rect<taffy::LengthPercentageAuto> {
        self.style.margin()
    }
    fn padding(&self) -> taffy::Rect<taffy::LengthPercentage> {
        self.style.padding()
    }
    fn border(&self) -> taffy::Rect<taffy::LengthPercentage> {
        self.style.border()
    }
    fn contain(&self) -> taffy::Contain {
        // Taffy adds a visible item's overflow to its container's scrollable overflow.
        // Paint containment keeps a column item's content out of it, as its scrolling does.
        match self.content_min {
            Some(false) => self.style.contain() | taffy::Contain::PAINT,
            _ => self.style.contain(),
        }
    }
}

impl taffy::FlexboxItemStyle for FlexItemStyle<'_> {
    fn flex_basis(&self) -> taffy::Dimension {
        self.style.flex_basis()
    }
    fn flex_grow(&self) -> f32 {
        self.style.flex_grow()
    }
    fn flex_shrink(&self) -> f32 {
        self.style.flex_shrink()
    }
    fn align_self(&self) -> Option<taffy::AlignSelf> {
        taffy::FlexboxItemStyle::align_self(&self.style)
    }
}

impl taffy::LayoutGridContainer for LayoutPass<'_> {
    type GridContainerStyle<'a>
        = BoxStyle<'a>
    where
        Self: 'a;
    type GridItemStyle<'a>
        = BoxStyle<'a>
    where
        Self: 'a;

    fn get_grid_container_style(&self, node: NodeId) -> Self::GridContainerStyle<'_> {
        self.style(node)
    }

    fn get_grid_child_style(&self, child: NodeId) -> Self::GridItemStyle<'_> {
        self.style(child)
    }

    fn set_detailed_grid_info(&mut self, node: NodeId, info: taffy::DetailedGridInfo<Atom>) {
        self.lbox_mut(node).rare_mut().detailed = DetailedLayoutInfo::Grid(Box::new(info));
    }
}
