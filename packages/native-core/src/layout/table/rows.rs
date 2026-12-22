//! Row heights with `rowspan`, ported from Chromium's `table_layout_utils.cc`
//! (`ComputeSectionMinimumRowBlockSizes`, `DistributeExcessBlockSizeToRows`): each row is
//! as tall as its single-row cells and its own `height`, then each cell spanning rows of
//! its row group grows the rows it spans to fit it. Sizes are in 1/64 px layout units.

use super::columns::{div, mul_div, positive, raw};

/// A row's height constraint (Chromium's `TableTypes::Row`).
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Row {
    pub height: f32,
    /// A fixed `height` on the row or one of its single-row cells.
    pub constrained: bool,
    /// A percentage `height` on the row or one of its single-row cells, which the
    /// distribution can't resolve, so the row counts as unconstrained.
    pub percent: bool,
    /// A cell spanning several rows starts in this row.
    pub rowspan_start: bool,
}

/// A cell spanning `rows` rows from row `start` that needs `height` (Chromium's
/// `TableTypes::RowspanCell`).
#[derive(Clone, Copy, Debug)]
pub(super) struct RowspanCell {
    pub start: usize,
    pub rows: usize,
    pub height: f32,
}

/// Grows the rows of a row group to fit its spanning cells, `spacing` apart. Chromium
/// sorts them first: cells spanning the same rows tallest first, a cell inside another's
/// rows before it, then by first row.
pub(super) fn distribute_rowspans(cells: &mut [RowspanCell], spacing: f32, rows: &mut [Row]) {
    let encloses = |outer: &RowspanCell, inner: &RowspanCell| {
        inner.start >= outer.start && inner.start + inner.rows <= outer.start + outer.rows
    };
    // A stable insertion sort with Chromium's comparator, which isn't a strict weak
    // ordering for overlapping cells, so the order follows `std::stable_sort`'s merges
    // only for well-ordered inputs; tables rarely have more than a few spanning cells.
    let less = |a: &RowspanCell, b: &RowspanCell| {
        if a.start == b.start && a.rows == b.rows {
            return a.height > b.height;
        }
        if encloses(b, a) {
            return true;
        }
        if encloses(a, b) {
            return false;
        }
        a.start < b.start
    };
    for i in 1..cells.len() {
        let mut j = i;
        while j > 0 && less(&cells[j], &cells[j - 1]) {
            cells.swap(j, j - 1);
            j -= 1;
        }
    }
    for cell in cells.iter() {
        distribute(cell.start, cell.rows, cell.height, spacing, rows);
    }
}

/// Chromium's `DistributeExcessBlockSizeToRows` for a rowspan distribution, where
/// percentage heights don't resolve.
fn distribute(start: usize, count: usize, desired: f32, spacing: f32, rows: &mut [Row]) {
    if count == 0 {
        return;
    }
    let end = start + count;
    let mut originating = Vec::new();
    let mut unconstrained_non_empty = Vec::new();
    let mut empty = Vec::new();
    let mut non_empty = Vec::new();
    let mut total = 0.0;
    let mut unconstrained_non_empty_total = 0.0;
    for (index, row) in rows.iter().enumerate().take(end).skip(start) {
        total += row.height;
        if index != start && row.rowspan_start {
            originating.push(index);
        }
        let constrained = row.constrained && !row.percent;
        if raw(row.height) == 0 {
            empty.push(index);
        } else {
            non_empty.push(index);
            if !constrained {
                unconstrained_non_empty.push(index);
                unconstrained_non_empty_total += row.height;
            }
        }
    }
    let mut distributable = desired - spacing * (count - 1) as f32 - total;
    if !positive(distributable) {
        return;
    }
    distributable = super::columns::lu(distributable);
    // Rows where another spanning cell starts share the space equally.
    if !originating.is_empty() {
        let mut remaining = distributable;
        for &index in &originating {
            let delta = div(distributable, originating.len());
            rows[index].height += delta;
            remaining -= delta;
        }
        let last = &mut rows[*originating.last().unwrap()];
        last.height = (last.height + remaining).max(0.0);
        return;
    }
    // Unconstrained rows with a height grow in proportion to it.
    if !unconstrained_non_empty.is_empty() {
        grow_proportionally(
            &unconstrained_non_empty,
            distributable,
            unconstrained_non_empty_total,
            rows,
        );
        return;
    }
    // When every row is empty, the last one takes it all.
    if empty.len() == count {
        rows[end - 1].height += distributable;
        return;
    }
    // Otherwise every row with a height grows in proportion to it.
    if !non_empty.is_empty() {
        grow_proportionally(&non_empty, distributable, total, rows);
    }
}

fn grow_proportionally(indices: &[usize], distributable: f32, total: f32, rows: &mut [Row]) {
    let mut remaining = distributable;
    for &index in indices {
        let delta = mul_div(distributable, rows[index].height, total);
        rows[index].height += delta;
        remaining -= delta;
    }
    rows[*indices.last().unwrap()].height += remaining;
}
