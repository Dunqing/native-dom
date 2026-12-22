//! The collapsing border model (`border-collapse: collapse`), ported from Chromium's
//! `TableBorders`: every edge between two cells, and around the grid, takes the widest
//! border of the cells, rows, row groups, columns, column groups and table along it
//! (`hidden` wins, then the wider border, then the stronger style, then the earlier box in
//! that order). Each cell lays out with half of each of its edges as its border, and the
//! table with half of the grid's outer edges and no padding, so the table's border box ends
//! half an outer border outside its edge cells.
//!
//! Computed after each build for the tables it built ([`apply`]), as each cell's and the
//! table's [`super::super::Rare::collapsed_border`] and a layout style with those borders.

use std::collections::HashMap;

use style::computed_values::border_collapse::T as BorderCollapse;
use style::computed_values::direction::T as Direction;
use style::computed_values::table_layout::T as TableLayout;
use style::properties::ComputedValues;
use style::servo_arc::Arc;
use style::values::computed::BorderStyle;
use style::values::generics::length::GenericSize;
use style::values::specified::box_::{Display, DisplayInside};

use super::columns::{from_raw, lu, raw, Column};
use super::{has_anonymous_cell, Grid};
use crate::layout::LBox;
use crate::stylo::StyleEngine;

/// An edge's border: its width and its style's rank in Chromium's `EBorderStyle` order
/// (`hidden` 1, then `inset`, `groove`, `outset`, `ridge`, `dotted`, `dashed`, `solid`,
/// `double`); 0 when no box set it.
#[derive(Clone, Copy, Default)]
struct Edge {
    width: f32,
    style: u8,
}

const HIDDEN: u8 = 1;

/// A box's border on one physical side, as an [`Edge`] would take it.
fn side(style: BorderStyle, width: style::values::computed::BorderSideWidth) -> Edge {
    // Chromium's `ComputedStyle::CollapsedBorderStyle` draws `inset` as `ridge` and
    // `outset` as `groove`.
    let rank = match style {
        BorderStyle::None => 0,
        BorderStyle::Hidden => HIDDEN,
        BorderStyle::Groove | BorderStyle::Outset => 3,
        BorderStyle::Ridge | BorderStyle::Inset => 5,
        BorderStyle::Dotted => 6,
        BorderStyle::Dashed => 7,
        BorderStyle::Solid => 8,
        BorderStyle::Double => 9,
    };
    Edge {
        width: lu(width.0.to_f32_px()),
        style: rank,
    }
}

/// The physical `[top, right, bottom, left]` borders of `style`.
fn borders(style: &ComputedValues) -> [Edge; 4] {
    let b = style.get_border();
    [
        side(b.border_top_style, b.border_top_width.clone()),
        side(b.border_right_style, b.border_right_width.clone()),
        side(b.border_bottom_style, b.border_bottom_width.clone()),
        side(b.border_left_style, b.border_left_width.clone()),
    ]
}

/// Chromium's `TableBorders` edges: per row line, for each column line the vertical edge at
/// its start (even index) and the horizontal edge on top of its column (odd index). Like
/// Chromium, the grid only grows to the rows and columns of the boxes with borders, and
/// [`Edges::half_borders`] reads past a row's last edge into the next row's first ones the
/// way Chromium's `GetCellBorders` does (an edge table whose last column has no borders
/// takes the next row's start edge as its end border).
#[derive(Default)]
struct Edges {
    edges: Vec<Slot>,
    per_row: usize,
    /// Chromium's `last_column_index_`: the table's column count.
    columns: usize,
    rtl: bool,
}

#[derive(Clone, Copy, Default)]
struct Slot {
    edge: Edge,
    /// Inside a spanning cell: no box fills it (`EdgeSide::kDoNotFill`).
    do_not_fill: bool,
}

impl Edges {
    fn ensure_column(&mut self, column: usize) {
        let desired = (column + 2) * 2;
        if desired <= self.per_row {
            return;
        }
        let rows = self.edges.len().checked_div(self.per_row).unwrap_or(1);
        let mut edges = vec![Slot::default(); rows * desired];
        for row in 0..rows {
            for i in 0..self.per_row {
                edges[row * desired + i] = self.edges[row * self.per_row + i];
            }
        }
        self.edges = edges;
        self.per_row = desired;
    }

    fn ensure_row(&mut self, row: usize) {
        let desired = (row + 2) * self.per_row;
        if desired > self.edges.len() {
            self.edges.resize(desired, Slot::default());
        }
    }

    /// Chromium's `IsSourceMoreSpecificThanEdge`, applied.
    fn merge(&mut self, index: usize, source: Edge) {
        let Some(slot) = self.edges.get_mut(index) else {
            return;
        };
        let edge = slot.edge;
        let wins = !slot.do_not_fill
            && (edge.style == 0
                || source.style == HIDDEN
                || (edge.style != HIDDEN
                    && (raw(source.width) > raw(edge.width)
                        || (raw(source.width) == raw(edge.width) && source.style > edge.style))));
        if wins {
            slot.edge = source;
        }
    }

    /// Chromium's `MergeBorders` for a box with `style` covering `rows` rows and `cols`
    /// columns from (`row`, `col`); a cell's `rows` are already clamped to its row group.
    fn merge_box(
        &mut self,
        row: usize,
        col: usize,
        rows: usize,
        cols: usize,
        style: &ComputedValues,
        cell: bool,
    ) {
        let cols = cols.min(self.columns.saturating_sub(col));
        if rows == 0 || cols == 0 {
            return;
        }
        let [top, right, bottom, left] = borders(style);
        let (start, end) = if self.rtl {
            (right, left)
        } else {
            (left, right)
        };
        let spans = cell && (rows > 1 || cols > 1);
        if spans {
            self.ensure_column(col + cols - 1);
            self.ensure_row(row + rows - 1);
        } else {
            let none = |e: Edge| e.style == 0;
            if none(start) && none(end) && none(top) && none(bottom) {
                return;
            }
            self.ensure_column(if none(end) && none(top) && none(bottom) {
                col
            } else {
                col + cols - 1
            });
            self.ensure_row(if none(start) && none(end) && none(bottom) {
                row
            } else {
                row + rows - 1
            });
        }
        let per_row = self.per_row;
        if top.style != 0 {
            for c in col..col + cols {
                self.merge(per_row * row + c * 2 + 1, top);
            }
        }
        if bottom.style != 0 {
            for c in col..col + cols {
                self.merge(per_row * (row + rows) + c * 2 + 1, bottom);
            }
        }
        if start.style != 0 {
            for r in row..row + rows {
                self.merge(per_row * r + col * 2, start);
            }
        }
        if end.style != 0 {
            for r in row..row + rows {
                self.merge(per_row * r + (col + cols) * 2, end);
            }
        }
        if spans {
            // Chromium's `MarkInnerBordersAsDoNotFill`.
            for r in row..row + rows {
                for c in col + 1..col + cols {
                    self.mark_do_not_fill(r * per_row + c * 2);
                }
            }
            for r in row + 1..row + rows {
                for c in col..col + cols {
                    self.mark_do_not_fill(r * per_row + c * 2 + 1);
                }
            }
        }
    }

    fn mark_do_not_fill(&mut self, index: usize) {
        if let Some(slot) = self.edges.get_mut(index).filter(|s| s.edge.style == 0) {
            slot.do_not_fill = true;
        }
    }

    /// The width of an edge that paints (Chromium's `CanPaint`), else 0.
    fn width(&self, index: usize) -> f32 {
        match self.edges.get(index) {
            Some(slot) if slot.edge.style > HIDDEN && !slot.do_not_fill => slot.edge.width,
            _ => 0.0,
        }
    }

    /// Chromium's `GetCellBorders`: half of the widest edge along each side of the cells
    /// (`row`, `col`) to (`row + rows`, `col + cols`), as physical `[top, right, bottom,
    /// left]` widths.
    fn half_borders(&self, row: usize, col: usize, rows: usize, cols: usize) -> [f32; 4] {
        let per_row = self.per_row;
        if per_row == 0 || col * 2 >= per_row || row >= self.edges.len() / per_row {
            return [0.0; 4];
        }
        let (mut top, mut bottom, mut start, mut end) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
        let first_start = row * per_row + col * 2;
        let first_end = first_start + cols * 2;
        for i in 0..rows {
            let start_index = first_start + i * per_row;
            start = start.max(self.width(start_index));
            if start_index >= self.edges.len() {
                break;
            }
            end = end.max(self.width(first_end + i * per_row));
        }
        for i in 0..cols {
            let column = col * 2 + 1 + i * 2;
            if column >= per_row {
                break;
            }
            let start_index = row * per_row + column;
            top = top.max(self.width(start_index));
            bottom = bottom.max(self.width(start_index + rows * per_row));
        }
        // `LayoutUnit / 2`, truncated.
        let half = |w: f32| from_raw(raw(w) / 2);
        let (left, right) = if self.rtl { (end, start) } else { (start, end) };
        [half(top), half(right), half(bottom), half(left)]
    }
}

/// Whether box `b`, a child of a table row, takes part in the collapsing border model as a
/// cell. Chromium wraps any other child, and a replaced element whatever its display, in an
/// anonymous cell without borders, so it keeps its own borders.
fn is_cell(b: &LBox) -> bool {
    b.style.get_box().display == Display::TableCell && b.replaced().is_none()
}

/// Sets the collapsed borders of the cells of each table in the collapsing border model
/// among the built tables `tables`, and of the table. A built box starts without collapsed
/// borders or an alignment shift, but a moved cell keeps those of the table it was in,
/// which may have stopped collapsing or being a table: with `moved_state` (the previous
/// tree had either and this build moved boxes from it), the cells outside a collapsing
/// table lose their borders and those outside any table their shift. Returns the boxes
/// whose borders or shift changed, of which a moved one must not keep its layout
/// ([`super::super::reuse::carry_over`]), and whether a box of the tree still has either.
pub(crate) fn apply(
    boxes: &mut [LBox],
    styles: &StyleEngine,
    tables: &[u32],
    moved_state: bool,
) -> (Vec<u32>, bool) {
    let mut changed = Vec::new();
    let mut derived: HashMap<(usize, [u32; 4], bool), Arc<ComputedValues>> = HashMap::new();
    let mut any = false;
    if moved_state {
        // One pass over the tree, only after a tree that had collapsed borders or aligned
        // cells: most pages have neither, and their builds skip it.
        for i in 0..boxes.len() {
            let (border, shift) = (boxes[i].collapsed_border().is_some(), boxes[i].cell_shift());
            if !border && shift == 0.0 {
                continue;
            }
            let table = table_of(boxes, i);
            let keep_border = border
                && (is_table(&boxes[i])
                    || (is_cell(&boxes[i]) && table.is_some_and(|t| collapses(&boxes[t]))));
            let keep_shift = shift != 0.0 && table.is_some();
            any |= keep_border || keep_shift;
            if keep_border == border && keep_shift == (shift != 0.0) {
                continue;
            }
            let rare = boxes[i].rare_mut();
            if !keep_border {
                // Only the collapsed borders gave a cell's box a layout style: a replaced
                // box, which has its own, never gets them (`is_cell`).
                rare.collapsed_border = None;
                rare.layout_style = None;
            }
            if !keep_shift {
                rare.cell_shift = 0.0;
            }
            changed.push(i as u32);
        }
    }
    for &table in tables {
        if !collapses(&boxes[table as usize]) {
            continue;
        }
        any = true;
        let children = boxes[table as usize].children.clone();
        let grid = Grid::of(boxes, table, &children);
        let table_style = boxes[table as usize].style.clone();
        let fixed = table_style.get_table().table_layout == TableLayout::Fixed
            && !matches!(
                table_style.get_position().width,
                GenericSize::Auto | GenericSize::MaxContent
            );
        // The column count (Chromium's `ComputeMaximumNonMergeableColumnCount` and
        // `ComputeMaxColumn`): column elements up to the last non-mergeable one, and the
        // cells' columns.
        let columns = column_elements(boxes, &children, fixed);
        let mut cols = columns
            .iter()
            .filter(|c| !c.mergeable)
            .map(|c| c.start + c.span)
            .max()
            .unwrap_or(0);
        for row in &grid.rows {
            for cell in &row.cells {
                cols = cols.max(if fixed {
                    cell.col + cell.span
                } else {
                    cell.col + 1
                });
            }
        }
        let rows = grid.rows.len();
        if rows == 0 {
            // Without rows the table has no edges, so no border and no padding, unless its
            // content sits in an anonymous row and cell (`super::anonymous_cell`), whose one
            // cell takes the other half of each edge. That cell has no box, so the table
            // lays out with both halves.
            let anonymous = boxes[table as usize].inline.is_some()
                || (grid.groups.is_empty()
                    && has_anonymous_cell(&children, |c| &boxes[c as usize]));
            let mut border = [0.0; 4];
            if anonymous {
                let mut edges = Edges {
                    columns: 1,
                    rtl: false,
                    ..Edges::default()
                };
                edges.merge_box(0, 0, 1, 1, &table_style, false);
                border = edges.half_borders(0, 0, 1, 1).map(|w| from_raw(raw(w) * 2));
            }
            set(
                boxes,
                styles,
                &mut derived,
                &mut changed,
                table,
                Some(border),
                true,
            );
            continue;
        }
        let mut edges = Edges {
            columns: cols,
            rtl: table_style.get_inherited_box().direction == Direction::Rtl,
            ..Edges::default()
        };
        // Cells, rows, row groups, columns, column groups and the table, in that order.
        for (r, row) in grid.rows.iter().enumerate() {
            for cell in row
                .cells
                .iter()
                .filter(|c| is_cell(&boxes[c.cell as usize]))
            {
                let style = boxes[cell.cell as usize].style.clone();
                edges.merge_box(r, cell.col, cell.rows, cell.span, &style, true);
            }
        }
        for (r, row) in grid.rows.iter().enumerate() {
            let style = boxes[row.row as usize].style.clone();
            edges.merge_box(r, 0, 1, cols, &style, false);
        }
        for (i, &start) in grid.sections.iter().enumerate() {
            let end = grid.sections.get(i + 1).copied().unwrap_or(rows);
            if let Some(group) = grid
                .rows
                .get(start)
                .and_then(|r| r.group)
                .filter(|_| end > start)
            {
                let style = boxes[group as usize].style.clone();
                edges.merge_box(start, 0, end - start, cols, &style, false);
            }
        }
        for group in [false, true] {
            for c in columns
                .iter()
                .filter(|c| c.group == group && c.start < cols)
            {
                let style = boxes[c.element as usize].style.clone();
                if group {
                    edges.merge_box(0, c.start, rows, c.span, &style, false);
                } else {
                    for col in c.start..(c.start + c.span).min(cols) {
                        edges.merge_box(0, col, rows, 1, &style, false);
                    }
                }
            }
        }
        edges.merge_box(0, 0, rows, cols, &table_style, false);

        for (r, row) in grid.rows.iter().enumerate() {
            for cell in &row.cells {
                if !is_cell(&boxes[cell.cell as usize]) {
                    // A moved box may have been a cell. A table keeps the border its own
                    // pass gives it, which a build that keeps its layout doesn't rerun.
                    if is_table(&boxes[cell.cell as usize]) {
                        continue;
                    }
                    set(
                        boxes,
                        styles,
                        &mut derived,
                        &mut changed,
                        cell.cell,
                        None,
                        false,
                    );
                    continue;
                }
                let half = edges.half_borders(r, cell.col, cell.rows, cell.span);
                set(
                    boxes,
                    styles,
                    &mut derived,
                    &mut changed,
                    cell.cell,
                    Some(half),
                    false,
                );
            }
        }
        let half = edges.half_borders(0, 0, rows, cols);
        set(
            boxes,
            styles,
            &mut derived,
            &mut changed,
            table,
            Some(half),
            true,
        );
    }
    (changed, any)
}

fn is_table(b: &LBox) -> bool {
    b.style.get_box().display.inside() == DisplayInside::Table
}

fn collapses(b: &LBox) -> bool {
    b.style.get_inherited_table().border_collapse == BorderCollapse::Collapse
}

/// Whether a table's child with display `display` is a row group, each of whose children
/// is a row of the table whatever its display ([`super::Grid::of`]).
pub(super) fn is_row_group(display: Display) -> bool {
    matches!(
        display,
        Display::TableRowGroup | Display::TableHeaderGroup | Display::TableFooterGroup
    )
}

/// The table whose grid places box `child` as a cell ([`super::Grid::of`]): the one rule for
/// which boxes take part in a table's collapsed borders (with [`apply`]'s
/// `is_cell`) and alignment, which the table's layout (through its grid),
/// [`apply`], [`super::cell_shift`] and `reuse::carry_over` all follow, so that an
/// incremental layout keeps what a full one gives. Its parent is a row: a `table-row`
/// child of the table, or any child of one of the table's row groups. `None` when it isn't
/// in a row of a table (it was moved out of one, or its row or the table stopped being
/// one).
pub(in crate::layout) fn table_of(boxes: &[LBox], child: usize) -> Option<usize> {
    let parent = |i: usize| {
        let p = boxes[i].parent as usize;
        (p < boxes.len()).then_some(p)
    };
    let display = |i: usize| boxes[i].style.get_box().display;
    let row = parent(child)?;
    let mut table = parent(row)?;
    if is_row_group(display(table)) {
        table = parent(table)?;
    } else if display(row) != Display::TableRow {
        return None;
    }
    (is_table(&boxes[table]) && boxes[table].replaced().is_none()).then_some(table)
}

/// A `<col>` or `<colgroup>` box of a table.
struct ColumnElement {
    element: u32,
    start: usize,
    span: usize,
    group: bool,
    /// Whether its columns are mergeable (Chromium's `is_mergeable`); true for a group with
    /// `<col>`s, whose columns are theirs.
    mergeable: bool,
}

/// The `<col>` and `<colgroup>` boxes among a table's children `children`, as Chromium's
/// `VisitLayoutTableColumn` visits them: a column group's `<col>`s give its columns, else
/// its own span does.
fn column_elements(boxes: &[LBox], children: &[u32], fixed: bool) -> Vec<ColumnElement> {
    let mut out = Vec::new();
    let mut col = 0;
    let span = |b: u32| boxes[b as usize].col_span().max(1) as usize;
    let display = |b: u32| boxes[b as usize].style.get_box().display;
    for &child in children {
        match display(child) {
            Display::TableColumn => {
                let mergeable = Column::of(&boxes[child as usize].style, None, fixed).mergeable;
                out.push(ColumnElement {
                    element: child,
                    start: col,
                    span: span(child),
                    group: false,
                    mergeable,
                });
                col += span(child);
            }
            Display::TableColumnGroup => {
                let start = col;
                let group = Column::of(&boxes[child as usize].style, None, fixed);
                let default = if fixed { None } else { group.max };
                let mut has_cols = false;
                for &c in &boxes[child as usize].children {
                    if display(c) == Display::TableColumn {
                        let column = Column::of(&boxes[c as usize].style, default, fixed);
                        out.push(ColumnElement {
                            element: c,
                            start: col,
                            span: span(c),
                            group: false,
                            mergeable: column.mergeable,
                        });
                        col += span(c);
                        has_cols = true;
                    }
                }
                if !has_cols {
                    col += span(child);
                }
                out.push(ColumnElement {
                    element: child,
                    start,
                    span: col - start,
                    group: true,
                    // Its `<col>`s count for themselves.
                    mergeable: has_cols || group.mergeable,
                });
            }
            _ => {}
        }
    }
    out
}

/// Gives box `index` the collapsed borders `half` (`None` outside the collapsing model) and
/// a layout style with them, without padding for a table.
fn set(
    boxes: &mut [LBox],
    styles: &StyleEngine,
    derived: &mut HashMap<(usize, [u32; 4], bool), Arc<ComputedValues>>,
    changed: &mut Vec<u32>,
    index: u32,
    half: Option<[f32; 4]>,
    table: bool,
) {
    let b = &mut boxes[index as usize];
    if b.collapsed_border() == half {
        return;
    }
    let layout_style = half.map(|half| {
        let key = (
            &*b.style as *const ComputedValues as usize,
            half.map(f32::to_bits),
            table,
        );
        derived
            .entry(key)
            .or_insert_with(|| styles.with_collapsed_borders(&b.style, half, table))
            .clone()
    });
    let rare = b.rare_mut();
    rare.collapsed_border = half;
    rare.layout_style = layout_style;
    changed.push(index);
}
