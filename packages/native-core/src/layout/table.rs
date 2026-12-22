//! A simplified table layout: column widths as Chromium computes them ([`columns`]), from
//! `<col>` and `<colgroup>` widths, the cells' widths and min- and max-content widths, and
//! `colspan`, for automatic and fixed `table-layout`; separated borders with
//! `border-spacing`, rows as tall as their tallest cell, and captions above or below the
//! grid ([`Captions`]). `rowspan` and collapsed borders are approximated. A table without
//! rows holds its other children in one anonymous cell ([`anonymous_cell`]).

use style::computed_values::border_collapse::T as BorderCollapse;
use style::computed_values::direction::T as Direction;
use style::computed_values::table_layout::T as TableLayout;
use style::values::computed::table::CaptionSide;
use style::values::generics::length::GenericSize;
use style::values::specified::box_::Display;
use taffy::{
    AvailableSpace, BoxSizing, CoreStyle as _, Layout, LayoutContainingBlock as _, LayoutInput,
    LayoutOutput, LayoutPartialTree as _, MaybeMath as _, MaybeResolve as _, NodeId, OofCandidates,
    OofPositioningArea, Point, RequestedAxis, ResolveOrZero as _, RunMode, ScrollableOverflow,
    Size, SizingMode,
};

use stylo_taffy::CopyStyleGetters as _;

use super::tree::{resolve_calc, LayoutPass};

mod columns;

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
    // Sections in table order: the first `<thead>`, the bodies and rows, then the first
    // `<tfoot>` (Chromium's section order).
    let first = |display| {
        children
            .iter()
            .copied()
            .find(|&c| pass.lbox(node(c)).style.clone_display() == display)
    };
    let (header, footer) = (
        first(Display::TableHeaderGroup),
        first(Display::TableFooterGroup),
    );
    let sections = header
        .into_iter()
        .chain(
            children
                .iter()
                .copied()
                .filter(|&c| Some(c) != header && Some(c) != footer),
        )
        .chain(footer);
    for child in sections {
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
    if rows.is_empty() && groups.is_empty() && has_anonymous_cell(&children, |c| pass.lbox(node(c)))
    {
        return anonymous_cell(pass, table, inputs, &captions);
    }

    let table_style = pass.lbox(table).style.clone();
    let style = pass.style(table);
    let parent = inputs.parent_size;
    let padding = style.padding().resolve_or_zero(parent.width, resolve_calc);
    let border = style.border().resolve_or_zero(parent.width, resolve_calc);
    let pb = padding + border;
    let content_box = style.box_sizing() == BoxSizing::ContentBox;
    let [specified_width, min_width, max_width] = content_widths(&style, pb, parent.width);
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
    let (spacing_x, spacing_y) =
        if table_style.get_inherited_table().border_collapse == BorderCollapse::Collapse {
            (0.0, 0.0)
        } else {
            let spacing = &table_style.get_inherited_table().border_spacing.0;
            (spacing.width.px(), spacing.height.px())
        };
    // `table-layout: fixed` applies to a table with a width (Chromium's
    // `IsFixedTableLayout`).
    let fixed_table = table_style.get_table().table_layout == TableLayout::Fixed
        && !matches!(
            table_style.get_position().width,
            GenericSize::Auto | GenericSize::MaxContent
        );
    let percentage_width = matches!(
        &table_style.get_position().width,
        GenericSize::LengthPercentage(lp) if lp.0.has_percentage()
    );

    // Column constraints from <col> and <colgroup>, then from the cells: an automatic
    // table measures every cell, a fixed one the first row's.
    let mut column_boxes = Vec::new();
    let mut constraints = column_elements(pass, &children, fixed_table, &mut column_boxes);
    let mut cells: Vec<Option<columns::Cell>> = Vec::new();
    let mut colspans = Vec::new();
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
                // The cell's content widths: its own `width` makes it constrained instead.
                sizing_mode: SizingMode::ContentSize,
                axis: RequestedAxis::Horizontal,
                run_mode: RunMode::ComputeSize,
                vertical_margins_are_collapsible: taffy::Line::FALSE,
            },
        )
        .size
        .width
    };
    for (r, row) in rows.iter().enumerate() {
        for &(cell, col, span) in &row.cells {
            let count = if fixed_table { col + span } else { col + 1 };
            if cells.len() < count {
                cells.resize(count, None);
            }
            if fixed_table && r > 0 {
                continue;
            }
            let cell_style = pass.style(node(cell));
            let border_padding = (cell_style.padding().resolve_or_zero(None, resolve_calc)
                + cell_style.border().resolve_or_zero(None, resolve_calc))
            .horizontal_axis_sum();
            let style = pass.lbox(node(cell)).style.clone();
            let constraint = columns::Cell::of(&style, border_padding, fixed_table, || {
                let min = columns::lu(measure(pass, cell, AvailableSpace::MinContent));
                let max = columns::lu(measure(pass, cell, AvailableSpace::MaxContent));
                (min, max.max(min))
            });
            if span == 1 {
                match &mut cells[col] {
                    Some(c) => c.encompass(&constraint),
                    c => *c = Some(constraint),
                }
            } else {
                colspans.push(columns::Colspan {
                    cell: constraint,
                    start: col,
                    span,
                });
            }
        }
    }
    columns::apply_cells(
        &cells,
        &mut colspans,
        spacing_x,
        fixed_table,
        &mut constraints,
    );
    drop(cells);
    let columns = constraints.len();
    let distributed = constraints.iter().filter(|c| !c.mergeable).count();
    let (grid_min, mut grid_max) = columns::grid_min_max(
        &constraints,
        fixed_table,
        percentages_allowed(pass, table, inputs),
    );

    // A fixed table whose percentage width doesn't resolve yet is as wide as its container
    // lets it be (Chromium's `TableLayoutAlgorithm::ComputeMinMaxSizes`).
    if fixed_table && percentage_width && specified_width.is_none() {
        grid_max = columns::TABLE_MAX_INLINE_SIZE;
    }
    // A table without columns has no border spacing (Chromium's
    // `ComputeUndistributableTableInlineSpace`).
    let spacing_total = if columns > 0 {
        spacing_x * (distributed + 1) as f32
    } else {
        0.0
    };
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
        WidthKeyword::of(pass, table, inputs),
    ) {
        (Some(w), _, _) => (w - spacing_total).max(grid_min),
        (None, _, Some(WidthKeyword::MinContent)) => grid_min,
        (None, _, Some(WidthKeyword::MaxContent)) => grid_max,
        (None, Some(a), Some(WidthKeyword::Stretch)) => (a - spacing_total).max(grid_min),
        (None, Some(a), _) => (a - spacing_total).min(grid_max).max(grid_min),
        (None, None, _) => grid_max,
    };
    // `min-width` and `max-width` clamp the table's width, which stays at least as wide as
    // its columns' minimum (Chromium's `ComputeUsedInlineSizeForTableFragment`).
    let columns_width = ((columns_width + spacing_total).maybe_clamp(min_width, max_width)
        - spacing_total)
        .max(grid_min);
    // A table is at least as wide as its captions' min-content widths.
    let columns_width = columns_width
        .max(captions.min_width(pass, inputs) - pb.horizontal_axis_sum() - spacing_total);
    let widths = if columns == 0 {
        Vec::new()
    } else if fixed_table {
        columns::distribute_fixed(columns::lu(columns_width), &constraints)
    } else {
        columns::distribute_auto(columns::lu(columns_width), &constraints, true)
    };
    // Column edges from the start of the first column; a merged column without width
    // takes no spacing (Chromium's `ComputeLocationsFromColumns`).
    let mut col_x = Vec::with_capacity(columns);
    let mut first = true;
    let mut x = 0.0;
    for (column, width) in constraints.iter().zip(&widths) {
        if !(column.mergeable && *width == 0.0) {
            if !first {
                x += spacing_x;
            }
            first = false;
        }
        col_x.push(x);
        x += width;
    }
    // A cell spanning past the last column ends there.
    let cell_x = |col: usize| col_x.get(col).copied().unwrap_or(x);
    let cell_width = |col: usize, span: usize| {
        let last = (col + span).min(columns).max(col + 1) - 1;
        (col_x.get(last).map_or(x, |l| l + widths[last]) - cell_x(col)).max(0.0)
    };
    let content_width = if columns > 0 {
        x + 2.0 * spacing_x
    } else {
        columns_width
    };
    // A table is never narrower than its columns' minimum, even in a width its container
    // imposes (Chromium's `ComputeUsedInlineSizeForTableFragment`).
    let outer_width = inputs
        .known_dimensions
        .width
        .map_or(content_width + pb.horizontal_axis_sum(), |w| {
            w.max(content_width + pb.horizontal_axis_sum())
        });

    if inputs.run_mode == RunMode::ComputeSize && inputs.axis == RequestedAxis::Horizontal {
        return LayoutOutput::from_outer_size(Size {
            width: outer_width,
            height: 0.0,
        });
    }

    // Row heights.
    let cell_inputs = |width: f32, height: Option<f32>, run_mode: RunMode| LayoutInput {
        known_dimensions: Size {
            width: Some(width),
            height,
        },
        known_dimensions_are_definite: Size {
            width: true,
            height: true,
        },
        // Cells resolve percentage padding against the table's content width, border
        // spacing included.
        parent_size: Size {
            width: Some(content_width),
            height: None,
        },
        available_space: Size {
            width: AvailableSpace::Definite(width),
            height: AvailableSpace::MaxContent,
        },
        // The table gives a cell its size: its own `min-width`, `max-width`,
        // `min-height` and `max-height` don't apply (`height` is read by `cell_height`).
        sizing_mode: SizingMode::ContentSize,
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

    // Absolutely positioned boxes in the cells and captions whose containing block is the
    // table or an ancestor, from the table's border box.
    let mut oof_candidates = OofCandidates::new();
    // The scrollable overflow of those that rows and row groups contain, from the table's
    // padding box.
    let mut claimed_overflow = None;
    if inputs.run_mode == RunMode::PerformLayout {
        let origin = Point {
            x: pb.left + spacing_x,
            y: top + pb.top + spacing_y,
        };
        let row_width = (content_width - 2.0 * spacing_x).max(0.0);
        let rtl = table_style.get_inherited_box().direction == Direction::Rtl;
        let mut y = 0.0;
        // Row groups span their rows.
        let mut group_extent: Vec<(u32, f32, f32)> = Vec::new();
        // Candidates from each row group's rows, from the group's border box.
        let mut group_candidates: Vec<(u32, OofCandidates)> = Vec::new();
        for (row, height) in rows.iter().zip(&heights) {
            let mut row_candidates = OofCandidates::new();
            for &(cell, col, span) in &row.cells {
                let width = cell_width(col, span);
                let mut out = pass.compute_child_layout(
                    node(cell),
                    cell_inputs(width, Some(*height), RunMode::PerformLayout),
                );
                // Columns run from the right in a right-to-left table.
                let x = if rtl {
                    row_width - cell_x(col) - width
                } else {
                    cell_x(col)
                };
                out.oof_candidates.translate(Point { x, y: 0.0 });
                row_candidates.append(&mut out.oof_candidates);
                let style = pass.style(node(cell));
                // The basis the cell's layout used (`cell_inputs`).
                let padding = style
                    .padding()
                    .resolve_or_zero(Some(content_width), resolve_calc);
                let border = style
                    .border()
                    .resolve_or_zero(Some(content_width), resolve_calc);
                let b = pass.lbox_mut(node(cell));
                b.layout = Layout {
                    location: Point { x, y: 0.0 },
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
            let location = Point {
                x: if row.group.is_some() { 0.0 } else { origin.x },
                y: if row.group.is_some() {
                    y - group_y
                } else {
                    origin.y + y
                },
            };
            let size = Size {
                width: row_width,
                height: *height,
            };
            pass.lbox_mut(node(row.row)).layout = Layout {
                location,
                size,
                ..Layout::new()
            };
            let at = Point {
                x: origin.x - border.left,
                y: origin.y + y - border.top,
            };
            let mut unclaimed = claim_oof(
                pass,
                node(row.row),
                row_candidates,
                size,
                (at, &mut claimed_overflow),
            );
            unclaimed.translate(location);
            match row.group {
                Some(g) => match group_candidates.iter_mut().find(|e| e.0 == g) {
                    Some(e) => e.1.append(&mut unclaimed),
                    None => group_candidates.push((g, unclaimed)),
                },
                None => oof_candidates.append(&mut unclaimed),
            }
            y += height + spacing_y;
        }
        for (group, top, bottom) in group_extent {
            let location = Point {
                x: origin.x,
                y: origin.y + top,
            };
            let size = Size {
                width: row_width,
                height: bottom - top,
            };
            pass.lbox_mut(node(group)).layout = Layout {
                location,
                size,
                ..Layout::new()
            };
            if let Some(i) = group_candidates.iter().position(|e| e.0 == group) {
                let candidates = group_candidates.swap_remove(i).1;
                let at = Point {
                    x: location.x - border.left,
                    y: location.y - border.top,
                };
                let mut unclaimed = claim_oof(
                    pass,
                    node(group),
                    candidates,
                    size,
                    (at, &mut claimed_overflow),
                );
                unclaimed.translate(location);
                oof_candidates.append(&mut unclaimed);
            }
        }
        // Empty row groups.
        for g in groups {
            if pass.lbox(node(g)).layout.size == Size::ZERO {
                pass.lbox_mut(node(g)).layout.location = origin;
            }
        }
        // A column or column group covers its columns from the first row's top to the
        // last row's bottom.
        let grid_height = (y - spacing_y).max(0.0);
        let mut placed = Vec::with_capacity(column_boxes.len());
        for column in &column_boxes {
            let start = column.start.min(columns);
            let end = (column.start + column.span).min(columns);
            let (x, width) = if end > start {
                let x = cell_x(start);
                (x, cell_x(end - 1) + widths[end - 1] - x)
            } else {
                (cell_x(start), 0.0)
            };
            let x = origin.x + if rtl { row_width - x - width } else { x };
            placed.push(Point { x, y: origin.y });
            let parent = column.group.map_or(Point::ZERO, |g| placed[g]);
            pass.lbox_mut(node(column.element)).layout = Layout {
                location: Point {
                    x: x - parent.x,
                    y: origin.y - parent.y,
                },
                size: Size {
                    width,
                    height: if rows.is_empty() { 0.0 } else { grid_height },
                },
                ..Layout::new()
            };
        }
        captions.place(pass, outer_width, size.height - bottom, &mut oof_candidates);
    }

    let size = Size {
        width: size.width.max(pb.horizontal_axis_sum()),
        height: size.height.max(pb.vertical_axis_sum()),
    };
    let overflow = claimed_overflow.map_or(ScrollableOverflow::ZERO, |rect| {
        ScrollableOverflow::new(taffy::Rect::ZERO.union(rect), Point { x: false, y: false })
    });
    with_oof(
        LayoutOutput::from_sizes(size, overflow),
        inputs,
        border,
        oof_candidates,
    )
}

/// Lays out the absolutely positioned boxes from the cells of a row or row group `size`
/// big that it is the containing block of, as Chromium does for a positioned row, and
/// returns the others. Rows and row groups have no layout pass of their own, so this
/// replaces `compute_oof_layout` for them; the scrollable overflow of the boxes it lays out
/// joins `overflow`, moved by `at`.
fn claim_oof(
    pass: &mut LayoutPass<'_>,
    part: NodeId,
    candidates: OofCandidates,
    size: Size<f32>,
    (at, overflow): (Point<f32>, &mut Option<taffy::Rect<f32>>),
) -> OofCandidates {
    pass.clear_hoisted_children(part);
    if candidates.is_empty() {
        return candidates;
    }
    let style = pass.style(part);
    let (claims, direction) = (style.is_containing_block(), style.direction());
    if !claims.absolute && !claims.fixed {
        return candidates;
    }
    let result = taffy::compute_oof_layout_for_area(
        pass,
        part,
        candidates.as_slice(),
        OofPositioningArea {
            size,
            offset: Point::ZERO,
        },
        direction,
        claims,
    );
    if !result.hoisted.is_empty() {
        let r = result.scrollable_overflow_rect;
        let r = taffy::Rect {
            left: r.left + at.x,
            right: r.right + at.x,
            top: r.top + at.y,
            bottom: r.bottom + at.y,
        };
        *overflow = Some(overflow.map_or(r, |o: taffy::Rect<f32>| o.union(r)));
    }
    pass.add_hoisted_children(part, &result.hoisted);
    result.unclaimed
}

/// A table's output with the absolutely positioned boxes from its cells and captions, which
/// a positioned table lays out in its padding box (`compute_oof_layout` after this).
fn with_oof(
    mut output: LayoutOutput,
    inputs: LayoutInput,
    border: taffy::Rect<f32>,
    mut candidates: OofCandidates,
) -> LayoutOutput {
    if inputs.run_mode == RunMode::PerformLayout {
        // In document order, which box indices follow, as their containing block's
        // hoisted list keeps them: captions, `<thead>` and `<tfoot>` are visited out of it.
        candidates
            .as_mut_slice()
            .sort_by_key(|c| usize::from(c.node));
        output.oof_candidates = candidates;
        output.oof_positioning_area = Some(OofPositioningArea {
            size: Size {
                width: (output.size.width - border.horizontal_axis_sum()).max(0.0),
                height: (output.size.height - border.vertical_axis_sum()).max(0.0),
            },
            offset: Point {
                x: border.left,
                y: border.top,
            },
        });
    }
    output
}

/// The column constraints of the table's `<col>` and `<colgroup>` children, a column for
/// each one a `span` covers (Chromium's `ColumnConstraintsBuilder`). A `<col>` without a
/// width takes its column group's; a column group without `<col>`s gives its own.
fn column_elements(
    pass: &LayoutPass<'_>,
    children: &[u32],
    fixed_table: bool,
    elements: &mut Vec<ColumnElement>,
) -> Vec<columns::Column> {
    let mut out = Vec::new();
    let display = |child: u32| pass.lbox(node(child)).style.clone_display();
    let span = |child: u32| pass.lbox(node(child)).col_span().max(1) as usize;
    for &child in children {
        match display(child) {
            Display::TableColumn => {
                let column = columns::Column::of(&pass.lbox(node(child)).style, None, fixed_table);
                elements.push(ColumnElement {
                    element: child,
                    group: None,
                    start: out.len(),
                    span: span(child),
                });
                out.extend(std::iter::repeat_n(column, span(child)));
            }
            Display::TableColumnGroup => {
                let group = columns::Column::of(&pass.lbox(node(child)).style, None, fixed_table);
                let default = if fixed_table { None } else { group.max };
                let start = out.len();
                let index = elements.len();
                elements.push(ColumnElement {
                    element: child,
                    group: None,
                    start,
                    span: 0,
                });
                for &col in &pass.lbox(node(child)).children {
                    if display(col) == Display::TableColumn {
                        let column =
                            columns::Column::of(&pass.lbox(node(col)).style, default, fixed_table);
                        elements.push(ColumnElement {
                            element: col,
                            group: Some(index),
                            start: out.len(),
                            span: span(col),
                        });
                        out.extend(std::iter::repeat_n(column, span(col)));
                    }
                }
                if out.len() == start {
                    out.extend(std::iter::repeat_n(group, span(child)));
                }
                elements[index].span = out.len() - start;
            }
            _ => {}
        }
    }
    out
}

/// A `<col>` or `<colgroup>` box and the columns it covers; a `<col>` in a group has the
/// group's index in the list.
struct ColumnElement {
    element: u32,
    group: Option<usize>,
    start: usize,
    span: usize,
}

/// Whether percentage columns widen the table's maximum width (Chromium's
/// `TableNode::AllowColumnPercentages`): not for `width: max-content`, and when measuring
/// the table's intrinsic width, not inside a table cell (anonymous ones too), flex or grid
/// container.
fn percentages_allowed(pass: &LayoutPass<'_>, table: NodeId, inputs: LayoutInput) -> bool {
    if matches!(
        pass.lbox(table).style.get_position().width,
        GenericSize::MaxContent
    ) {
        return false;
    }
    let measuring = inputs.known_dimensions.width.is_none()
        && !matches!(inputs.available_space.width, AvailableSpace::Definite(_));
    if !measuring {
        return true;
    }
    let mut child = table;
    let mut parent = pass.lbox(table).parent;
    while parent != super::NONE {
        let b = pass.lbox(node(parent));
        let display = b.style.clone_display();
        if matches!(
            display,
            Display::TableCell
                | Display::Flex
                | Display::InlineFlex
                | Display::Grid
                | Display::InlineGrid
        ) {
            return false;
        }
        // Other than a caption, a child of a table part sits in an anonymous cell, as
        // CKEditor 5's `<table>` does in its `display: table` figure.
        if matches!(
            display,
            Display::Table
                | Display::InlineTable
                | Display::TableRowGroup
                | Display::TableHeaderGroup
                | Display::TableFooterGroup
                | Display::TableRow
        ) && pass.lbox(child).style.clone_display() != Display::TableCaption
        {
            return false;
        }
        child = node(parent);
        parent = b.parent;
    }
    true
}

/// A table's `width`, `min-width` and `max-width` as content-box widths, where they resolve
/// to lengths.
fn content_widths(
    style: &super::tree::BoxStyle<'_>,
    pb: taffy::Rect<f32>,
    parent: Option<f32>,
) -> [Option<f32>; 3] {
    let content_box = style.box_sizing() == BoxSizing::ContentBox;
    [
        style.size().width,
        style.min_size().width.into(),
        style.max_size().width.into(),
    ]
    .map(|w| {
        w.maybe_resolve(parent, resolve_calc).map(|w| {
            if content_box {
                w
            } else {
                w - pb.horizontal_axis_sum()
            }
        })
    })
}

/// A table's `width` that sizes it other than as `auto` without resolving to a length
/// (Chromium's `ComputeUsedInlineSizeForTableFragment` from the table's min- and
/// max-content widths): `min-content` and `max-content` take those widths, `stretch` the
/// available width less the margins. `fit-content` is `auto`'s shrink-to-fit width.
#[derive(Clone, Copy, PartialEq)]
enum WidthKeyword {
    MinContent,
    MaxContent,
    Stretch,
}

impl WidthKeyword {
    /// The keyword that sizes the table `node` in a layout with `inputs`: none when its
    /// own size doesn't apply (the content size a flex item's automatic minimum reads),
    /// and no `stretch` when measuring its intrinsic contribution, where it is `auto`.
    fn of(pass: &LayoutPass<'_>, node: NodeId, inputs: LayoutInput) -> Option<Self> {
        if inputs.sizing_mode == SizingMode::ContentSize {
            return None;
        }
        match pass.lbox(node).style.get_position().width {
            GenericSize::MinContent => Some(Self::MinContent),
            GenericSize::MaxContent => Some(Self::MaxContent),
            GenericSize::Stretch | GenericSize::WebkitFillAvailable
                if !(inputs.run_mode == RunMode::ComputeSize
                    && inputs.axis == RequestedAxis::Horizontal) =>
            {
                Some(Self::Stretch)
            }
            _ => None,
        }
    }
}

/// The inputs for laying out `node`, a table whose children are inline content (in an
/// anonymous cell) and whose `width` is a [`WidthKeyword`], with that width known. Its
/// inline layout would size it as `auto`. Other inputs are returned unchanged.
pub(crate) fn inline_content_inputs(
    pass: &mut LayoutPass<'_>,
    node: NodeId,
    inputs: LayoutInput,
) -> LayoutInput {
    if inputs.known_dimensions.width.is_some()
        || pass.lbox(node).style.clone_display().inside()
            != style::values::specified::box_::DisplayInside::Table
    {
        return inputs;
    }
    let Some(keyword) = WidthKeyword::of(pass, node, inputs) else {
        return inputs;
    };
    let mut measure = |space: AvailableSpace| {
        super::inline::compute(
            pass,
            node,
            LayoutInput {
                known_dimensions: Size::NONE,
                available_space: Size {
                    width: space,
                    height: AvailableSpace::MaxContent,
                },
                sizing_mode: SizingMode::ContentSize,
                axis: RequestedAxis::Horizontal,
                run_mode: RunMode::ComputeSize,
                ..inputs
            },
        )
        .size
        .width
    };
    let min = measure(AvailableSpace::MinContent);
    let width = match (keyword, inputs.available_space.width) {
        (WidthKeyword::MinContent, _) => min,
        (WidthKeyword::MaxContent, _) => measure(AvailableSpace::MaxContent).max(min),
        (WidthKeyword::Stretch, AvailableSpace::Definite(available)) => available.max(min),
        (WidthKeyword::Stretch, _) => return inputs,
    };
    // Clamped by `min-width` and `max-width`, which a known width skips in inline layout.
    let style = pass.style(node);
    let parent = inputs.parent_size.width;
    let pb = style.padding().resolve_or_zero(parent, resolve_calc)
        + style.border().resolve_or_zero(parent, resolve_calc);
    let [_, min_width, max_width] = content_widths(&style, pb, parent);
    let border_box = |w: Option<f32>| w.map(|w| w + pb.horizontal_axis_sum());
    let width = width
        .maybe_clamp(border_box(min_width), border_box(max_width))
        .max(min);
    LayoutInput {
        known_dimensions: Size {
            width: Some(width),
            ..inputs.known_dimensions
        },
        ..inputs
    }
}

/// Whether a table whose children are `children` holds them in an anonymous cell: no row
/// or row group, and an in-flow child that isn't a cell, caption or column, with no cell or
/// column among them. Cells without a row keep their old layout (see
/// `docs/design/layout-precision.md`). [`super::reuse::float_hazard`] reads it too: the
/// cell's children lay out in a block formatting context of their own.
pub(super) fn has_anonymous_cell<'a>(
    children: &[u32],
    lbox: impl Fn(u32) -> &'a super::LBox,
) -> bool {
    let mut any = false;
    for &child in children {
        let b = lbox(child);
        match b.style.clone_display() {
            Display::TableRow
            | Display::TableRowGroup
            | Display::TableHeaderGroup
            | Display::TableFooterGroup
            | Display::TableCell
            | Display::TableColumn
            | Display::TableColumnGroup => return false,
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
    let border = style.border().resolve_or_zero(parent.width, resolve_calc);
    let pb = style.padding().resolve_or_zero(parent.width, resolve_calc) + border;
    let [specified_width, min_width, max_width] = content_widths(&style, pb, parent.width);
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
    let content_width = match (
        specified_width.or(known),
        available,
        WidthKeyword::of(pass, table, inputs),
    ) {
        (Some(w), _, _) => w.max(min),
        (None, _, Some(WidthKeyword::MinContent)) => min,
        (None, _, Some(WidthKeyword::MaxContent)) => max,
        (None, Some(a), Some(WidthKeyword::Stretch)) => a.max(min),
        (None, Some(a), _) => a.min(max).max(min),
        (None, None, _) => max,
    };
    let content_width = content_width.maybe_clamp(min_width, max_width).max(min);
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
    let mut out = super::tree::block_layout(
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
    let mut oof_candidates = OofCandidates::new();
    if inputs.run_mode == RunMode::PerformLayout {
        if top > 0.0 {
            for child in cell_children {
                pass.lbox_mut(node(child)).layout.location.y += top;
            }
        }
        out.oof_candidates.translate(Point { x: 0.0, y: top });
        oof_candidates.append(&mut out.oof_candidates);
        captions.place(pass, width, top + out.size.height, &mut oof_candidates);
    }
    let size = Size {
        width: out.size.width,
        height: top + out.size.height + bottom,
    };
    with_oof(
        LayoutOutput::from_outer_size(size),
        inputs,
        border,
        oof_candidates,
    )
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
    fn place(
        &self,
        pass: &mut LayoutPass<'_>,
        width: f32,
        bottom_y: f32,
        oof_candidates: &mut OofCandidates,
    ) {
        for (captions, start) in [(&self.top, 0.0), (&self.bottom, bottom_y)] {
            let mut y = start;
            for &caption in captions {
                let margin = Self::margins(pass, caption, width);
                let inner = (width - margin.horizontal_axis_sum()).max(0.0);
                let mut out = pass.compute_child_layout(
                    node(caption),
                    Self::inputs(inner, RunMode::PerformLayout),
                );
                out.oof_candidates.translate(Point {
                    x: margin.left,
                    y: y + margin.top,
                });
                oof_candidates.append(&mut out.oof_candidates);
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
    // A content-box `height` excludes the cell's padding and borders, except in quirks
    // mode, where Chromium counts them in.
    let quirks_mode = pass.engine.quirks_mode;
    // Percentage padding resolves against the table's width, as in the cell's layout.
    let basis = inputs(None, RunMode::ComputeSize).parent_size.width;
    let specified = style
        .size()
        .height
        .maybe_resolve(None, resolve_calc)
        .map(|h| {
            if style.box_sizing() == BoxSizing::ContentBox && !quirks_mode {
                h + (style.padding().resolve_or_zero(basis, resolve_calc)
                    + style.border().resolve_or_zero(None, resolve_calc))
                .vertical_axis_sum()
            } else {
                h
            }
        });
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
