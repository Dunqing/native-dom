//! A fieldset's rendered legend (HTML's rendering section, "The fieldset and legend
//! elements", as Chromium lays it out): the legend shrink-wraps and sits in the fieldset's
//! block-start border, and the rest of the content starts below that border, or below the
//! legend when it is the taller.

use taffy::{
    compute_block_layout, AvailableSpace, LayoutInput, LayoutOutput, LayoutPartialTree as _,
    NodeId, RunMode, Size, SizingMode,
};

use super::tree::{resolve_calc, LayoutPass};

/// Lays out fieldset `node` as a block container, then moves its rendered legend into the
/// block-start border and the other in-flow boxes by as much as that frees or takes.
pub(crate) fn compute(
    pass: &mut LayoutPass<'_>,
    node: NodeId,
    inputs: LayoutInput,
) -> LayoutOutput {
    use taffy::{CoreStyle as _, MaybeResolve as _, ResolveOrZero as _};
    let mut output = compute_block_layout(pass, node, inputs, None);
    let Some(position) = pass
        .lbox(node)
        .children
        .iter()
        .position(|&c| pass.engine.boxes[c as usize].rendered_legend)
    else {
        return output;
    };
    let children = pass.lbox(node).children.clone();
    let legend = NodeId::from(children[position] as usize);
    let style = pass.style(node);
    let border = style
        .border()
        .resolve_or_zero(inputs.parent_size.width, resolve_calc);
    let padding = style
        .padding()
        .resolve_or_zero(inputs.parent_size.width, resolve_calc);
    let height_is_auto = inputs.known_dimensions.height.is_none()
        && style
            .size()
            .height
            .maybe_resolve(inputs.parent_size.height, resolve_calc)
            .is_none();
    let content_width =
        (output.size.width - border.left - border.right - padding.left - padding.right).max(0.0);
    let legend_style = pass.style(legend);
    let margin = legend_style
        .margin()
        .map(|m| m.resolve_or_zero(Some(content_width), resolve_calc));
    // Chromium's `ComputeLegendInlineOffset`: auto inline margins, else `justify-self`
    // (the `align` attribute's hint) place the legend in the content box.
    let margin_style = legend_style.margin();
    let (start_auto, end_auto) = (margin_style.left.is_auto(), margin_style.right.is_auto());
    let justify = pass.lbox(legend).style.get_position().justify_self.0;
    let rtl = !pass.lbox(node).style.writing_mode.is_bidi_ltr();
    let width_is_auto = legend_style
        .size()
        .width
        .maybe_resolve(Some(content_width), resolve_calc)
        .is_none();
    // The legend's width: its own, else its fit-content width in the content box.
    let available = (content_width - margin.left - margin.right).max(0.0);
    let legend_width = if width_is_auto {
        let max_content = pass.compute_child_layout(
            legend,
            LayoutInput {
                known_dimensions: Size::NONE,
                parent_size: Size {
                    width: Some(content_width),
                    height: None,
                },
                available_space: Size {
                    width: AvailableSpace::MaxContent,
                    height: AvailableSpace::MaxContent,
                },
                sizing_mode: SizingMode::InherentSize,
                run_mode: RunMode::ComputeSize,
                ..inputs
            },
        );
        Some(max_content.size.width.min(available))
    } else {
        None
    };
    let legend_inputs = LayoutInput {
        known_dimensions: Size {
            width: legend_width,
            height: None,
        },
        parent_size: Size {
            width: Some(content_width),
            height: None,
        },
        available_space: Size {
            width: AvailableSpace::Definite(available),
            height: AvailableSpace::MaxContent,
        },
        sizing_mode: SizingMode::InherentSize,
        run_mode: inputs.run_mode,
        ..inputs
    };
    let legend_output = pass.compute_child_layout(
        legend,
        LayoutInput {
            run_mode: RunMode::ComputeSize,
            ..legend_inputs
        },
    );
    // Chromium centres a legend shorter than the block-start border on it, else puts it
    // at the top; its block-start margin is ignored. The border, or the legend and its
    // block-end margin when they reach further, is where the padding box starts.
    let legend_offset = ((border.top - legend_output.size.height) / 2.0).max(0.0);
    let start = border
        .top
        .max(legend_offset + legend_output.size.height + margin.bottom);
    // Boxes before the legend move down by what the legend adds to the border; those after
    // it also move up by the legend's margin box, which no longer is in the flow.
    let legend_height = legend_output.size.height + margin.top + margin.bottom;
    let before = start - border.top;
    let after = before - legend_height;
    if height_is_auto {
        output.size.height =
            (output.size.height + after).max(start + padding.top + padding.bottom + border.bottom);
    }
    if inputs.run_mode != RunMode::PerformLayout {
        return output;
    }
    let mut layout = pass.lbox(legend).layout;
    if width_is_auto {
        let laid_out = pass.compute_child_layout(legend, legend_inputs);
        layout.size = laid_out.size;
    }
    let free = (content_width - layout.size.width - margin.left - margin.right).max(0.0);
    let inline_offset = margin.left
        + if start_auto && end_auto {
            free / 2.0
        } else if start_auto {
            free
        } else if end_auto {
            0.0
        } else {
            use style::values::specified::align::AlignFlags;
            match justify & !AlignFlags::FLAG_BITS {
                AlignFlags::CENTER => free / 2.0,
                AlignFlags::RIGHT => free,
                AlignFlags::LEFT => 0.0,
                AlignFlags::END | AlignFlags::FLEX_END | AlignFlags::SELF_END if !rtl => free,
                AlignFlags::START | AlignFlags::FLEX_START | AlignFlags::SELF_START if rtl => free,
                _ if rtl => free,
                _ => 0.0,
            }
        };
    layout.location.x = border.left + padding.left + inline_offset;
    layout.location.y = legend_offset;
    pass.set_unrounded_layout(legend, &layout);
    for (i, &child) in children.iter().enumerate() {
        let b = &pass.engine.boxes[child as usize];
        if i == position || b.out_of_flow {
            continue;
        }
        let shift = if i < position { before } else { after };
        if shift != 0.0 {
            pass.engine.boxes[child as usize].layout.location.y += shift;
        }
    }
    output
}
