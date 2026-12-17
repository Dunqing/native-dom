//! A simplified automatic table layout (CSS 2.1 §17.5.2.2): column widths from the cells'
//! min- and max-content widths, `colspan`, separated borders with `border-spacing`, and
//! rows as tall as their tallest cell, captions above or below the grid ([`Captions`]).
//! `rowspan`, collapsed borders and `table-layout: fixed` are approximated or ignored. A
//! table without rows holds its other children in one anonymous cell ([`anonymous_cell`]).

use style::computed_values::border_collapse::T as BorderCollapse;
use style::values::computed::table::CaptionSide;
use style::values::specified::box_::Display;
use taffy::{
    compute_block_layout, AvailableSpace, BoxSizing, CoreStyle as _, Layout, LayoutInput,
    LayoutOutput, LayoutPartialTree as _, MaybeResolve as _, NodeId, Point, RequestedAxis,
    ResolveOrZero as _, RunMode, Size, SizingMode,
};

use stylo_taffy::CopyStyleGetters as _;

use super::tree::{resolve_calc, LayoutPass};

struct Row {
    row: u32,
    group: Option<u32>,
    cells: Vec<(u32, usize, usize)>,
}

fn node(index: u32) -> NodeId {
    NodeId::from(index as usize)
}

pub(crate) fn compute(
    pass: &mut LayoutPass<'_>,
    table: NodeId,
    inputs: LayoutInput,
) -> LayoutOutput {
    // Table structure: rows directly in the table or in row groups, cells in rows.
    let mut rows: Vec<Row> = Vec::new();
    let mut groups: Vec<u32> = Vec::new();
    let children = pass.lbox(table).children.clone();
    let push_row = |pass: &LayoutPass<'_>, row: u32, group: Option<u32>, rows: &mut Vec<Row>| {
        let mut col = 0;
        let mut cells = Vec::new();
        for &cell in &pass.lbox(node(row)).children {
            let span = pass.lbox(node(cell)).col_span().max(1) as usize;
            cells.push((cell, col, span));
            col += span;
        }
        rows.push(Row { row, group, cells });
    };
    for &child in &children {
        let display = pass.lbox(node(child)).style.clone_display();
        if display == Display::TableRow {
            push_row(pass, child, None, &mut rows);
        } else if matches!(
            display,
            Display::TableRowGroup | Display::TableHeaderGroup | Display::TableFooterGroup
        ) {
            groups.push(child);
            for row in pass.lbox(node(child)).children.clone() {
                push_row(pass, row, Some(child), &mut rows);
            }
        }
    }
    let captions = Captions::of(pass, &children);
    if rows.is_empty() && groups.is_empty() && has_anonymous_cell(pass, &children) {
        return anonymous_cell(pass, table, inputs, &captions);
    }
    let columns = rows
        .iter()
        .flat_map(|r| r.cells.iter().map(|(_, c, s)| c + s))
        .max()
        .unwrap_or(0);

    let style = pass.style(table);
    let parent = inputs.parent_size;
    let padding = style.padding().resolve_or_zero(parent.width, resolve_calc);
    let border = style.border().resolve_or_zero(parent.width, resolve_calc);
    let pb = padding + border;
    let content_box = style.box_sizing() == BoxSizing::ContentBox;
    let specified_width = style
        .size()
        .width
        .maybe_resolve(parent.width, resolve_calc)
        .map(|w| {
            if content_box {
                w
            } else {
                w - pb.horizontal_axis_sum()
            }
        });
    let specified_height = style
        .size()
        .height
        .maybe_resolve(parent.height, resolve_calc)
        .map(|h| {
            if content_box {
                h
            } else {
                h - pb.vertical_axis_sum()
            }
        });
    let table_style = pass.lbox(table).style.clone();
    let (spacing_x, spacing_y) =
        if table_style.get_inherited_table().border_collapse == BorderCollapse::Collapse {
            (0.0, 0.0)
        } else {
            let spacing = &table_style.get_inherited_table().border_spacing.0;
            (spacing.width.px(), spacing.height.px())
        };

    // Column min- and max-content widths from single-column cells, then spanning cells.
    let measure = |pass: &mut LayoutPass<'_>, cell: u32, space: AvailableSpace| {
        pass.compute_child_layout(
            node(cell),
            LayoutInput {
                known_dimensions: Size::NONE,
                known_dimensions_are_definite: Size {
                    width: true,
                    height: true,
                },
                parent_size: Size::NONE,
                available_space: Size {
                    width: space,
                    height: AvailableSpace::MaxContent,
                },
                sizing_mode: SizingMode::InherentSize,
                axis: RequestedAxis::Horizontal,
                run_mode: RunMode::ComputeSize,
                vertical_margins_are_collapsible: taffy::Line::FALSE,
            },
        )
        .size
        .width
    };
    let mut min = vec![0.0f32; columns];
    let mut max = vec![0.0f32; columns];
    let mut spanning = Vec::new();
    for row in &rows {
        for &(cell, col, span) in &row.cells {
            let cmin = measure(pass, cell, AvailableSpace::MinContent);
            let cmax = measure(pass, cell, AvailableSpace::MaxContent).max(cmin);
            if span == 1 {
                min[col] = min[col].max(cmin);
                max[col] = max[col].max(cmax);
            } else {
                spanning.push((col, span, cmin, cmax));
            }
        }
    }
    for (col, span, cmin, cmax) in spanning {
        let gaps = spacing_x * (span - 1) as f32;
        let have_min: f32 = min[col..col + span].iter().sum::<f32>() + gaps;
        let have_max: f32 = max[col..col + span].iter().sum::<f32>() + gaps;
        for c in col..col + span {
            min[c] += (cmin - have_min).max(0.0) / span as f32;
            max[c] += (cmax - have_max).max(0.0) / span as f32;
        }
    }
    let spacing_total = spacing_x * (columns + 1) as f32;
    let sum_min: f32 = min.iter().sum();
    let sum_max: f32 = max.iter().sum();
    let available = match inputs.known_dimensions.width {
        Some(w) => Some(w - pb.horizontal_axis_sum()),
        None => match inputs.available_space.width {
            AvailableSpace::Definite(w) => Some(w - pb.horizontal_axis_sum()),
            AvailableSpace::MinContent => Some(0.0),
            AvailableSpace::MaxContent => None,
        },
    };
    let columns_width = match (
        specified_width.or(inputs
            .known_dimensions
            .width
            .map(|w| w - pb.horizontal_axis_sum())),
        available,
    ) {
        (Some(w), _) => (w - spacing_total).max(sum_min),
        (None, Some(a)) => (a - spacing_total).min(sum_max).max(sum_min),
        (None, None) => sum_max,
    };
    let grid_spacing = if columns > 0 { spacing_total } else { 0.0 };
    // A table is at least as wide as its captions' min-content widths.
    let columns_width = columns_width
        .max(captions.min_width(pass, inputs) - pb.horizontal_axis_sum() - grid_spacing);
    let widths: Vec<f32> = if columns_width >= sum_max {
        // Extra space goes to the columns in proportion to their max-content widths.
        let extra = columns_width - sum_max;
        max.iter()
            .map(|m| {
                if sum_max > 0.0 {
                    m + extra * m / sum_max
                } else {
                    columns_width / columns.max(1) as f32
                }
            })
            .collect()
    } else {
        let room = columns_width - sum_min;
        let flexible = sum_max - sum_min;
        min.iter()
            .zip(&max)
            .map(|(lo, hi)| {
                if flexible > 0.0 {
                    lo + room * (hi - lo) / flexible
                } else {
                    *lo
                }
            })
            .collect()
    };
    let mut col_x = vec![0.0f32; columns + 1];
    for c in 0..columns {
        col_x[c + 1] = col_x[c] + widths[c] + spacing_x;
    }
    let content_width = columns_width + grid_spacing;
    let outer_width = inputs
        .known_dimensions
        .width
        .unwrap_or(content_width + pb.horizontal_axis_sum());

    if inputs.run_mode == RunMode::ComputeSize && inputs.axis == RequestedAxis::Horizontal {
        return LayoutOutput::from_outer_size(Size {
            width: outer_width,
            height: 0.0,
        });
    }

    // Row heights.
    let cell_width = |col: usize, span: usize| col_x[col + span] - col_x[col] - spacing_x;
    let cell_inputs = |width: f32, height: Option<f32>, run_mode: RunMode| LayoutInput {
        known_dimensions: Size {
            width: Some(width),
            height,
        },
        known_dimensions_are_definite: Size {
            width: true,
            height: true,
        },
        parent_size: Size {
            width: Some(columns_width),
            height: None,
        },
        available_space: Size {
            width: AvailableSpace::Definite(width),
            height: AvailableSpace::MaxContent,
        },
        sizing_mode: SizingMode::InherentSize,
        axis: RequestedAxis::Both,
        run_mode,
        vertical_margins_are_collapsible: taffy::Line::FALSE,
    };
    let mut heights = Vec::with_capacity(rows.len());
    for row in &rows {
        let row_style = pass.style(node(row.row));
        let mut height = row_style
            .size()
            .height
            .maybe_resolve(None, resolve_calc)
            .unwrap_or(0.0);
        for &(cell, col, span) in &row.cells {
            height = height.max(cell_height(pass, node(cell), |known, mode| {
                cell_inputs(cell_width(col, span), known, mode)
            }));
        }
        heights.push(height);
    }
    let rows_height: f32 = heights.iter().sum::<f32>()
        + spacing_y * (rows.len() + 1) as f32 * (!rows.is_empty() as u8 as f32);
    let inner_height = specified_height.unwrap_or(0.0).max(rows_height);
    let (top, bottom) = captions.heights(pass, outer_width);
    let size = Size {
        width: outer_width,
        height: inputs
            .known_dimensions
            .height
            .unwrap_or(top + inner_height + pb.vertical_axis_sum() + bottom),
    };

    if inputs.run_mode == RunMode::PerformLayout {
        let origin = Point {
            x: pb.left + spacing_x,
            y: top + pb.top + spacing_y,
        };
        let row_width = (content_width - 2.0 * spacing_x).max(0.0);
        let mut y = 0.0;
        // Row groups span their rows.
        let mut group_extent: Vec<(u32, f32, f32)> = Vec::new();
        for (row, height) in rows.iter().zip(&heights) {
            for &(cell, col, span) in &row.cells {
                let out = pass.compute_child_layout(
                    node(cell),
                    cell_inputs(cell_width(col, span), Some(*height), RunMode::PerformLayout),
                );
                let style = pass.style(node(cell));
                let padding = style
                    .padding()
                    .resolve_or_zero(Some(columns_width), resolve_calc);
                let border = style
                    .border()
                    .resolve_or_zero(Some(columns_width), resolve_calc);
                let b = pass.lbox_mut(node(cell));
                b.layout = Layout {
                    location: Point {
                        x: col_x[col],
                        y: 0.0,
                    },
                    size: out.size,
                    scrollable_overflow_rect: out.scrollable_overflow_rect,
                    padding,
                    border,
                    ..Layout::new()
                };
            }
            let group_y = match row.group {
                Some(g) => {
                    if let Some(extent) = group_extent.iter_mut().find(|e| e.0 == g) {
                        extent.2 = y + height;
                        extent.1
                    } else {
                        group_extent.push((g, y, y + height));
                        y
                    }
                }
                None => 0.0,
            };
            let b = pass.lbox_mut(node(row.row));
            b.layout = Layout {
                location: Point {
                    x: if row.group.is_some() { 0.0 } else { origin.x },
                    y: if row.group.is_some() {
                        y - group_y
                    } else {
                        origin.y + y
                    },
                },
                size: Size {
                    width: row_width,
                    height: *height,
                },
                ..Layout::new()
            };
            y += height + spacing_y;
        }
        for (group, top, bottom) in group_extent {
            let b = pass.lbox_mut(node(group));
            b.layout = Layout {
                location: Point {
                    x: origin.x,
                    y: origin.y + top,
                },
                size: Size {
                    width: row_width,
                    height: bottom - top,
                },
                ..Layout::new()
            };
        }
        // Empty row groups.
        for g in groups {
            if pass.lbox(node(g)).layout.size == Size::ZERO {
                pass.lbox_mut(node(g)).layout.location = origin;
            }
        }
        captions.place(pass, outer_width, size.height - bottom);
    }

    LayoutOutput::from_outer_size(Size {
        width: size.width.max(pb.horizontal_axis_sum()),
        height: size.height.max(pb.vertical_axis_sum()),
    })
}

/// Whether table children `children`, none of them a row or row group, would sit in an
/// anonymous cell: an in-flow child that isn't a cell, caption or column, with no cell or
/// column among them. Cells without a row keep their old layout (see
/// `docs/design/layout-precision.md`).
fn has_anonymous_cell(pass: &LayoutPass<'_>, children: &[u32]) -> bool {
    let mut any = false;
    for &child in children {
        let b = pass.lbox(node(child));
        match b.style.clone_display() {
            Display::TableCell | Display::TableColumn | Display::TableColumnGroup => return false,
            Display::TableCaption => {}
            _ => any |= !b.out_of_flow,
        }
    }
    any
}

/// A table without rows: CSS 2.1 §17.2.1 wraps its in-flow children in an anonymous row
/// and cell, so the table lays out as a block container as wide as an automatic table of
/// one column (CKEditor 5's `<figure class="table">` is `display: table` around a
/// `<table>`; Chromium 158 gives the figure the inner table's size, native-dom gave 0×0).
/// The anonymous row and cell get no boxes, and `border-spacing` around the cell is
/// ignored. Captions sit above and below the cell, as in [`compute`].
fn anonymous_cell(
    pass: &mut LayoutPass<'_>,
    table: NodeId,
    inputs: LayoutInput,
    captions: &Captions,
) -> LayoutOutput {
    let style = pass.style(table);
    let parent = inputs.parent_size;
    let pb = style.padding().resolve_or_zero(parent.width, resolve_calc)
        + style.border().resolve_or_zero(parent.width, resolve_calc);
    let content_box = style.box_sizing() == BoxSizing::ContentBox;
    let specified_width = style
        .size()
        .width
        .maybe_resolve(parent.width, resolve_calc)
        .map(|w| {
            if content_box {
                w
            } else {
                w - pb.horizontal_axis_sum()
            }
        });
    // The cell's min- and max-content widths: its in-flow children's, with their margins.
    let (mut min, mut max) = (0.0f32, 0.0f32);
    let cell_children: Vec<u32> = pass
        .lbox(table)
        .children
        .iter()
        .copied()
        .filter(|child| !captions.contains(*child))
        .collect();
    for &child in &cell_children {
        if pass.lbox(node(child)).out_of_flow {
            continue;
        }
        let margin = pass
            .style(node(child))
            .margin()
            .resolve_or_zero(None, resolve_calc)
            .horizontal_axis_sum();
        let mut measure = |space: AvailableSpace| {
            pass.compute_child_layout(
                node(child),
                LayoutInput {
                    known_dimensions: Size::NONE,
                    parent_size: Size::NONE,
                    available_space: Size {
                        width: space,
                        height: AvailableSpace::MaxContent,
                    },
                    axis: RequestedAxis::Horizontal,
                    run_mode: RunMode::ComputeSize,
                    ..inputs
                },
            )
            .size
            .width
        };
        let cmin = measure(AvailableSpace::MinContent);
        let cmax = measure(AvailableSpace::MaxContent).max(cmin);
        min = min.max(cmin + margin);
        max = max.max(cmax + margin);
    }
    let available = match inputs.available_space.width {
        AvailableSpace::Definite(w) => Some(w - pb.horizontal_axis_sum()),
        AvailableSpace::MinContent => Some(0.0),
        AvailableSpace::MaxContent => None,
    };
    let known = inputs
        .known_dimensions
        .width
        .map(|w| w - pb.horizontal_axis_sum());
    let content_width = match (specified_width.or(known), available) {
        (Some(w), _) => w.max(min),
        (None, Some(a)) => a.min(max).max(min),
        (None, None) => max,
    };
    let content_width =
        content_width.max(captions.min_width(pass, inputs) - pb.horizontal_axis_sum());
    let width = inputs
        .known_dimensions
        .width
        .unwrap_or(content_width + pb.horizontal_axis_sum());
    if inputs.run_mode == RunMode::ComputeSize && inputs.axis == RequestedAxis::Horizontal {
        return LayoutOutput::from_outer_size(Size { width, height: 0.0 });
    }
    let (top, bottom) = captions.heights(pass, width);
    // The cell is a block formatting context root: no margin collapses through the table.
    // Block layout sees the cell's children only; the captions are placed below.
    let all = std::mem::replace(&mut pass.lbox_mut(table).children, cell_children);
    let out = compute_block_layout(
        pass,
        table,
        LayoutInput {
            known_dimensions: Size {
                width: Some(width),
                height: inputs.known_dimensions.height.map(|h| h - top - bottom),
            },
            available_space: Size {
                width: AvailableSpace::Definite(width),
                height: inputs.available_space.height,
            },
            vertical_margins_are_collapsible: taffy::Line::FALSE,
            ..inputs
        },
        None,
    );
    let cell_children = std::mem::replace(&mut pass.lbox_mut(table).children, all);
    if captions.is_empty() {
        return out;
    }
    if inputs.run_mode == RunMode::PerformLayout {
        if top > 0.0 {
            for child in cell_children {
                pass.lbox_mut(node(child)).layout.location.y += top;
            }
        }
        captions.place(pass, width, top + out.size.height);
    }
    LayoutOutput::from_outer_size(Size {
        width: out.size.width,
        height: top + out.size.height + bottom,
    })
}

/// A table's in-flow captions (CSS 2.2 §17.4): block boxes as wide as the table, those with
/// `caption-side: top` above the grid and its borders in document order, the others below
/// it. A table is at least as wide as its captions' min-content widths, as in Chromium 158.
/// Margins between captions don't collapse.
struct Captions {
    top: Vec<u32>,
    bottom: Vec<u32>,
}

impl Captions {
    fn of(pass: &LayoutPass<'_>, children: &[u32]) -> Self {
        let mut captions = Captions {
            top: Vec::new(),
            bottom: Vec::new(),
        };
        for &child in children {
            let b = pass.lbox(node(child));
            if b.out_of_flow || b.style.clone_display() != Display::TableCaption {
                continue;
            }
            match b.style.get_inherited_table().caption_side {
                CaptionSide::Top => captions.top.push(child),
                CaptionSide::Bottom => captions.bottom.push(child),
            }
        }
        captions
    }

    fn is_empty(&self) -> bool {
        self.top.is_empty() && self.bottom.is_empty()
    }

    fn contains(&self, child: u32) -> bool {
        self.top.contains(&child) || self.bottom.contains(&child)
    }

    fn all(&self) -> impl Iterator<Item = u32> + '_ {
        self.top.iter().chain(&self.bottom).copied()
    }

    fn margins(pass: &LayoutPass<'_>, caption: u32, width: f32) -> taffy::Rect<f32> {
        pass.style(node(caption))
            .margin()
            .resolve_or_zero(Some(width), resolve_calc)
    }

    /// The widest caption's min-content width with its margins.
    fn min_width(&self, pass: &mut LayoutPass<'_>, inputs: LayoutInput) -> f32 {
        let mut min = 0.0f32;
        for caption in self.all() {
            let margin = Self::margins(pass, caption, 0.0).horizontal_axis_sum();
            let width = pass
                .compute_child_layout(
                    node(caption),
                    LayoutInput {
                        known_dimensions: Size::NONE,
                        parent_size: Size::NONE,
                        available_space: Size {
                            width: AvailableSpace::MinContent,
                            height: AvailableSpace::MaxContent,
                        },
                        axis: RequestedAxis::Horizontal,
                        run_mode: RunMode::ComputeSize,
                        vertical_margins_are_collapsible: taffy::Line::FALSE,
                        ..inputs
                    },
                )
                .size
                .width;
            min = min.max(width + margin);
        }
        min
    }

    fn inputs(width: f32, run_mode: RunMode) -> LayoutInput {
        LayoutInput {
            known_dimensions: Size {
                width: Some(width),
                height: None,
            },
            known_dimensions_are_definite: Size {
                width: true,
                height: true,
            },
            parent_size: Size {
                width: Some(width),
                height: None,
            },
            available_space: Size {
                width: AvailableSpace::Definite(width),
                height: AvailableSpace::MaxContent,
            },
            sizing_mode: SizingMode::InherentSize,
            axis: RequestedAxis::Both,
            run_mode,
            vertical_margins_are_collapsible: taffy::Line::FALSE,
        }
    }

    // The outer height of `captions` stacked in a table `width` wide.
    fn height(pass: &mut LayoutPass<'_>, captions: &[u32], width: f32) -> f32 {
        let mut height = 0.0;
        for &caption in captions {
            let margin = Self::margins(pass, caption, width);
            let inner = (width - margin.horizontal_axis_sum()).max(0.0);
            height += margin.vertical_axis_sum()
                + pass
                    .compute_child_layout(node(caption), Self::inputs(inner, RunMode::ComputeSize))
                    .size
                    .height;
        }
        height
    }

    /// The heights of the captions above and below the grid in a table `width` wide.
    fn heights(&self, pass: &mut LayoutPass<'_>, width: f32) -> (f32, f32) {
        (
            Self::height(pass, &self.top, width),
            Self::height(pass, &self.bottom, width),
        )
    }

    /// Lays out the captions of a table `width` wide: the top ones from its top, the bottom
    /// ones from `bottom_y`.
    fn place(&self, pass: &mut LayoutPass<'_>, width: f32, bottom_y: f32) {
        for (captions, start) in [(&self.top, 0.0), (&self.bottom, bottom_y)] {
            let mut y = start;
            for &caption in captions {
                let margin = Self::margins(pass, caption, width);
                let inner = (width - margin.horizontal_axis_sum()).max(0.0);
                let out = pass.compute_child_layout(
                    node(caption),
                    Self::inputs(inner, RunMode::PerformLayout),
                );
                let style = pass.style(node(caption));
                let padding = style.padding().resolve_or_zero(Some(width), resolve_calc);
                let border = style.border().resolve_or_zero(Some(width), resolve_calc);
                pass.lbox_mut(node(caption)).layout = Layout {
                    location: Point {
                        x: margin.left,
                        y: y + margin.top,
                    },
                    size: out.size,
                    scrollable_overflow_rect: out.scrollable_overflow_rect,
                    padding,
                    border,
                    margin,
                    ..Layout::new()
                };
                y += margin.vertical_axis_sum() + out.size.height;
            }
        }
    }
}

/// The height a cell asks of its row. Chromium takes a cell's `height` as its border-box
/// height whatever its box-sizing, and never below the height of its content.
fn cell_height(
    pass: &mut LayoutPass<'_>,
    cell: NodeId,
    inputs: impl Fn(Option<f32>, RunMode) -> LayoutInput,
) -> f32 {
    use taffy::{CoreStyle as _, ResolveOrZero as _};
    let style = pass.style(cell);
    let specified = style.size().height.maybe_resolve(None, resolve_calc);
    let Some(specified) = specified else {
        return pass
            .compute_child_layout(cell, inputs(None, RunMode::ComputeSize))
            .size
            .height;
    };
    let border_bottom = style.border().bottom.resolve_or_zero(None, resolve_calc);
    // Laid out at no height, the cell's scrollable overflow is its content and padding.
    let probe = pass.compute_child_layout(cell, inputs(Some(0.0), RunMode::PerformLayout));
    let content = probe
        .size
        .height
        .max(probe.scrollable_overflow_rect.bottom() + border_bottom);
    specified.max(content)
}
