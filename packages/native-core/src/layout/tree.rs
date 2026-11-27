//! Taffy's tree traits over the box tree.

use style::properties::ComputedValues;
use style::values::computed::length_percentage::CalcLengthPercentage;
use style::values::computed::CSSPixelLength;
use style::Atom;
#[allow(unused_imports)]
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
    calc.resolve(CSSPixelLength::new(basis)).px()
}

pub(crate) struct LayoutPass<'a> {
    pub engine: &'a mut LayoutEngine,
}

pub(crate) type BoxStyle<'a> = TaffyStyloStyle<&'a ComputedValues>;

impl LayoutPass<'_> {
    #[inline]
    pub(crate) fn style(&self, node: NodeId) -> BoxStyle<'_> {
        let b = &self.engine.boxes[usize::from(node)];
        TaffyStyloStyle::new(&*b.style, b.flags)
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
            compute_oof_layout(self, node, &mut output);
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
        if b.replaced.is_some() {
            return super::replaced::compute(self, node, inputs);
        }
        if b.inline.is_some() {
            return super::inline::compute(self, node, inputs, block_ctx);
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
            Display::Flex => compute_flexbox_layout(self, node, inputs),
            Display::Grid => compute_grid_layout(self, node, inputs),
            Display::FlowRoot => compute_block_layout(self, node, inputs, None),
            Display::None => LayoutOutput::HIDDEN,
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

fn establishes_bfc(style: &ComputedValues) -> bool {
    use style::computed_values::overflow_x::T as Overflow;
    use style::values::specified::box_::DisplayOutside;
    let display = style.clone_display();
    display.outside() == DisplayOutside::Inline
        || !matches!(style.clone_overflow_x(), Overflow::Visible | Overflow::Clip)
        || !matches!(style.clone_overflow_y(), Overflow::Visible | Overflow::Clip)
        || style.clone_float() != style::computed_values::float::T::None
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
        self.lbox_mut(node).layout = *layout;
    }

    fn compute_child_layout(&mut self, node: NodeId, inputs: LayoutInput) -> LayoutOutput {
        let inputs = block_axis_min_content_as_max(inputs);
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
        let hoisted = std::mem::take(&mut self.lbox_mut(node).hoisted);
        let cb = usize::from(node) as u32;
        for h in &hoisted {
            let b = &mut self.engine.boxes[*h as usize];
            if b.containing_block == cb {
                b.containing_block = NONE;
            }
        }
        let mut hoisted = hoisted;
        hoisted.clear();
        self.lbox_mut(node).hoisted = hoisted;
    }

    fn add_hoisted_children(&mut self, node: NodeId, hoisted: &[NodeId]) {
        let cb = usize::from(node) as u32;
        for &h in hoisted {
            self.engine.boxes[usize::from(h)].containing_block = cb;
        }
        self.lbox_mut(node)
            .hoisted
            .extend(hoisted.iter().map(|&h| usize::from(h) as u32));
    }

    fn get_detailed_layout_info(&self, node: NodeId) -> &DetailedLayoutInfo<Atom> {
        &self.lbox(node).detailed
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
        let inputs = block_axis_min_content_as_max(inputs);
        compute_cached_layout(self, node, inputs, |tree, node, inputs| {
            tree.compute_internal(node, inputs, block_ctx)
        })
    }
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
        = BoxStyle<'a>
    where
        Self: 'a;

    fn get_flexbox_container_style(&self, node: NodeId) -> Self::FlexboxContainerStyle<'_> {
        self.style(node)
    }

    fn get_flexbox_child_style(&self, child: NodeId) -> Self::FlexboxItemStyle<'_> {
        self.style(child)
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
        self.lbox_mut(node).detailed = DetailedLayoutInfo::Grid(Box::new(info));
    }
}
