//! Column widths for automatic and fixed table layout, ported from Chromium's
//! `table_layout_utils.cc` and `table_layout_algorithm_types.cc` (css-tables-3 §3.9 "width
//! distribution"). Columns take constraints from `<col>` and `<colgroup>` widths and from
//! their cells: a fixed width makes a column constrained, a percentage gives it a percent,
//! and spanning cells spread theirs over the columns they span. Sizes are in Chromium's
//! 1/64 px layout units, truncated where Chromium builds a `LayoutUnit` from a float.

use style::computed_values::box_sizing::T as BoxSizing;
use style::properties::ComputedValues;
use style::values::computed::length_percentage::Unpacked;
use style::values::computed::LengthPercentage;
use style::values::generics::length::{GenericMaxSize, GenericSize};

/// The widest a table gets (Chromium's `TableTypes::kTableMaxInlineSize`).
pub(super) const TABLE_MAX_INLINE_SIZE: f32 = 1_000_000.0;

/// Truncates to a 1/64 px layout unit, as `LayoutUnit(float)` does, allowing 0.05 unit of
/// float error as `layout_units` in `tree.rs` does.
pub(super) fn lu(v: f32) -> f32 {
    (v * 64.0 + 0.05f32.copysign(v)).trunc() / 64.0
}

pub(super) fn raw(v: f32) -> i64 {
    (v * 64.0).round() as i64
}

pub(super) fn from_raw(v: i64) -> f32 {
    v as f32 / 64.0
}

/// Whether `v` is at least one layout unit, as a `LayoutUnit` sum above 0 is.
pub(super) fn positive(v: f32) -> bool {
    raw(v) > 0
}

/// `LayoutUnit::MulDiv`: `a * b / c` in whole layout units, truncated.
pub(super) fn mul_div(a: f32, b: f32, c: f32) -> f32 {
    // Callers check `positive(c)`; this only guards against a division by zero.
    let c = raw(c).max(1);
    from_raw(((raw(a) as i128 * raw(b) as i128) / c as i128) as i64)
}

/// `LayoutUnit / unsigned`: truncated.
pub(super) fn div(a: f32, n: usize) -> f32 {
    from_raw(raw(a) / n as i64)
}

/// A column's constraints (Chromium's `TableTypes::Column`).
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Column {
    pub min: Option<f32>,
    pub max: Option<f32>,
    pub percent: Option<f32>,
    percent_border_padding: f32,
    pub constrained: bool,
    /// A column without a width that no single-column cell starts in: it gets no space
    /// and no border spacing.
    pub mergeable: bool,
    fixed_table: bool,
}

/// A cell's constraints, or several single-column cells' merged (Chromium's
/// `TableTypes::CellInlineConstraint`).
#[derive(Clone, Copy, Debug)]
pub(super) struct Cell {
    min: f32,
    max: f32,
    percent: Option<f32>,
    percent_border_padding: f32,
    constrained: bool,
}

pub(super) struct Colspan {
    pub cell: Cell,
    pub start: usize,
    pub span: usize,
}

/// A box's `width`, `min-width`, `max-width` and percentage `width` as border-box layout
/// units, as Chromium's `InlineSizesFromStyle` reads them; calc() counts as auto.
struct InlineSizes {
    size: Option<f32>,
    min: Option<f32>,
    max: Option<f32>,
    percent: Option<f32>,
}

impl InlineSizes {
    fn of(style: &ComputedValues, border_padding: f32) -> Self {
        let position = style.get_position();
        let content_box = position.box_sizing == BoxSizing::ContentBox;
        let fixed = |lp: &LengthPercentage| {
            lp.to_length().map(|l| {
                let v = lu(l.px());
                if content_box {
                    v + border_padding
                } else {
                    v.max(border_padding)
                }
            })
        };
        let percent = |lp: &LengthPercentage| match lp.unpack() {
            Unpacked::Percentage(p) => Some(p.0 * 100.0),
            _ => None,
        };
        let (size, percent_size) = match &position.width {
            GenericSize::LengthPercentage(lp) => (fixed(&lp.0), percent(&lp.0)),
            _ => (None, None),
        };
        let min = match &position.min_width {
            GenericSize::LengthPercentage(lp) => fixed(&lp.0),
            _ => None,
        };
        let (mut max, max_percent) = match &position.max_width {
            GenericMaxSize::LengthPercentage(lp) => (fixed(&lp.0), percent(&lp.0)),
            _ => (None, None),
        };
        if let (Some(min), Some(m)) = (min, max) {
            max = Some(m.max(min));
        }
        let percent = match (percent_size, max_percent) {
            (Some(p), Some(m)) => Some(p.min(m)),
            (p, _) => p,
        };
        InlineSizes {
            size,
            min,
            max,
            percent,
        }
    }
}

impl Column {
    fn default_for(fixed_table: bool) -> Self {
        Column {
            mergeable: !fixed_table,
            fixed_table,
            ..Column::default()
        }
    }

    /// A `<col>` or `<colgroup>` (Chromium's `TableTypes::CreateColumn`); `default` is the
    /// enclosing column group's width.
    pub(super) fn of(style: &ComputedValues, default: Option<f32>, fixed_table: bool) -> Self {
        let sizes = InlineSizes::of(style, 0.0);
        let mut size = sizes.size.or(default);
        if let (Some(min), Some(s)) = (sizes.min, size) {
            size = Some(s.max(min));
        }
        let percent = sizes.percent.filter(|p| *p != 0.0);
        let mergeable = !fixed_table && size.unwrap_or(0.0) == 0.0 && percent.unwrap_or(0.0) == 0.0;
        Column {
            min: Some(sizes.min.unwrap_or(0.0)),
            max: size,
            percent,
            percent_border_padding: 0.0,
            constrained: size.is_some(),
            mergeable,
            fixed_table,
        }
    }

    fn min(&self) -> f32 {
        self.min.unwrap_or(0.0)
    }

    fn max(&self) -> f32 {
        self.max.unwrap_or(0.0)
    }

    fn resolve_percent(&self, basis: f32) -> f32 {
        self.min()
            .max(lu(self.percent.unwrap_or(0.0) * basis / 100.0) + self.percent_border_padding)
    }

    fn is_fixed(&self) -> bool {
        self.constrained && self.percent.is_none() && self.max.is_some()
    }

    fn encompass(&mut self, cell: Option<&Cell>) {
        let Some(cell) = cell else {
            return;
        };
        // Constrained columns in fixed tables take precedence over cells.
        if self.constrained && self.fixed_table {
            return;
        }
        if !self.fixed_table {
            self.mergeable = false;
        }
        if let Some(min) = self.min {
            self.min = Some(min.max(cell.min));
            self.max = Some(if self.constrained {
                if cell.constrained {
                    self.max().max(cell.max)
                } else {
                    self.max().max(cell.min)
                }
            } else {
                self.max().max(cell.max)
            });
        } else {
            self.min = Some(cell.min);
            self.max = Some(cell.max);
        }
        if let (Some(min), Some(max)) = (self.min, self.max) {
            self.max = Some(min.max(max));
        }
        if cell.percent > self.percent {
            self.percent = cell.percent;
            self.percent_border_padding = cell.percent_border_padding;
        }
        self.constrained |= cell.constrained;
    }
}

/// What a cell's inline constraint ([`Cell::of`]) reads from its style, read before its
/// content is measured, so that the table's layout needn't keep the style.
pub(super) struct CellStyle {
    sizes: InlineSizes,
    content_box: bool,
}

impl CellStyle {
    /// For a cell with `style` and border plus padding `border_padding`.
    pub(super) fn of(style: &ComputedValues, border_padding: f32) -> Self {
        CellStyle {
            sizes: InlineSizes::of(style, border_padding),
            content_box: style.get_position().box_sizing == BoxSizing::ContentBox,
        }
    }
}

impl Cell {
    /// A cell with style `style` ([`CellStyle::of`]) and border plus padding
    /// `border_padding` (Chromium's `CreateCellInlineConstraint`); `content` gives its min-
    /// and max-content widths and runs only when needed.
    pub(super) fn of(
        style: &CellStyle,
        border_padding: f32,
        fixed_table: bool,
        content: impl FnOnce() -> (f32, f32),
    ) -> Self {
        let sizes = &style.sizes;
        let mut content = Some(content);
        let mut measured = None;
        let mut measure = || *measured.get_or_insert_with(|| (content.take().unwrap())());
        let mut min = if fixed_table {
            0.0
        } else {
            measure().0.max(sizes.min.unwrap_or(0.0))
        };
        let mut content_max = sizes.size.unwrap_or_else(|| measure().1);
        if let Some(max) = sizes.max {
            content_max = content_max.min(max);
            min = min.min(max);
        }
        let percent_border_padding = if fixed_table && sizes.percent.is_some() && style.content_box
        {
            border_padding
        } else {
            0.0
        };
        Cell {
            min,
            max: min.max(content_max),
            percent: sizes.percent,
            percent_border_padding,
            constrained: sizes.size.is_some(),
        }
    }

    pub(super) fn encompass(&mut self, other: &Cell) {
        self.min = self.min.max(other.min);
        self.max = if self.constrained == other.constrained {
            self.max.max(other.max)
        } else if self.constrained {
            self.max.max(other.min)
        } else {
            self.min.max(other.max)
        };
        self.constrained |= other.constrained;
        if other.percent > self.percent {
            self.percent = other.percent;
            self.percent_border_padding = other.percent_border_padding;
        }
    }
}

/// Merges the cells' constraints into the column elements' (Chromium's
/// `ApplyCellConstraintsToColumnConstraints`): adds columns for cells past the last column
/// element, drops trailing column elements that are mergeable, and clamps the percentages.
pub(super) fn apply_cells(
    cells: &[Option<Cell>],
    colspans: &mut [Colspan],
    spacing: f32,
    fixed_table: bool,
    columns: &mut Vec<Column>,
) {
    if columns.len() < cells.len() {
        columns.resize(cells.len(), Column::default_for(fixed_table));
    } else {
        let mut keep = columns.len();
        while keep > cells.len() && columns[keep - 1].mergeable {
            keep -= 1;
        }
        columns.truncate(keep);
    }
    // A spanning cell needs one column that isn't merged.
    for colspan in colspans.iter() {
        if let Some(column) = columns.get_mut(colspan.start) {
            column.mergeable = false;
        }
    }
    for (column, cell) in columns.iter_mut().zip(cells) {
        column.encompass(cell.as_ref());
    }
    colspans.sort_by_key(|c| (c.span, c.start));
    for colspan in colspans.iter() {
        if fixed_table {
            colspan_fixed(colspan, spacing, columns);
        } else {
            colspan_auto(colspan, spacing, columns);
        }
    }
    // Percentages add up to 100% at most: an automatic table cuts the columns past it,
    // a fixed one scales them all.
    let mut total = 0.0;
    for column in columns.iter_mut() {
        if let Some(percent) = column.percent.as_mut() {
            if !fixed_table && *percent + total > 100.0 {
                *percent = 100.0 - total;
            }
            total += *percent;
        }
        column.min = Some(column.min());
        column.max = Some(column.max());
    }
    if fixed_table && total > 100.0 {
        for column in columns.iter_mut() {
            if let Some(percent) = column.percent.as_mut() {
                *percent = *percent * 100.0 / total;
            }
        }
    }
}

/// The spacing between the spanned columns that aren't merged, and how many there are.
fn inner_spacing(columns: &[Column], spacing: f32) -> (f32, usize) {
    let count = columns.iter().filter(|c| !c.mergeable).count();
    (spacing * count.saturating_sub(1) as f32, count)
}

fn colspan_fixed(colspan: &Colspan, spacing: f32, columns: &mut [Column]) {
    let end = (colspan.start + colspan.span).min(columns.len());
    let Some(span) = columns.get_mut(colspan.start..end) else {
        return;
    };
    let (inner, count) = inner_spacing(span, spacing);
    if count == 0 {
        return;
    }
    let cell = &colspan.cell;
    // A spanning cell gives its minimum only when it is constrained.
    let min = if cell.constrained {
        (cell.min - inner).max(0.0)
    } else {
        0.0
    };
    let max = (cell.max - inner).max(0.0);
    let (mut min_left, mut max_left) = (min, max);
    let new_min = lu(min / count as f32);
    let new_max = lu(max / count as f32);
    let percent = cell.percent.map(|p| p / count as f32);
    let mut last = None;
    for (i, column) in span.iter_mut().enumerate() {
        if column.mergeable {
            continue;
        }
        last = Some(i);
        min_left -= new_min;
        max_left -= new_max;
        if column.min.is_none() {
            column.constrained |= cell.constrained;
            column.min = Some(new_min);
        }
        if column.max.is_none() {
            column.constrained |= cell.constrained;
            column.max = Some(new_max);
        }
        // Percentages only go to automatic columns.
        if column.percent.is_none() && !column.constrained {
            column.percent = percent;
        }
    }
    if let Some(last) = last {
        span[last].min = Some(span[last].min() + min_left);
        span[last].max = Some(span[last].max() + max_left);
    }
}

fn colspan_auto(colspan: &Colspan, spacing: f32, columns: &mut [Column]) {
    let end = (colspan.start + colspan.span).min(columns.len());
    let Some(span) = columns.get_mut(colspan.start..end) else {
        return;
    };
    let (inner, _) = inner_spacing(span, spacing);
    let cell = &colspan.cell;
    let min = (cell.min - inner).max(0.0);
    let max = (cell.max - inner).max(0.0);
    for column in span.iter_mut() {
        column.min = Some(column.min());
        column.max = Some(column.max());
    }
    if let Some(cell_percent) = cell.percent {
        let mut percent = 0.0;
        let (mut all, mut with_percent, mut without_percent) = (0, 0, 0);
        let mut without_percent_max = 0.0;
        for column in span.iter().filter(|c| !c.mergeable) {
            all += 1;
            if let Some(p) = column.percent {
                with_percent += 1;
                percent += p;
            } else {
                without_percent += 1;
                without_percent_max += column.max();
            }
        }
        let surplus = cell_percent - percent;
        if surplus > 0.0 && all > with_percent {
            // The surplus goes to the columns without a percentage, in proportion to
            // their max-content widths, or evenly.
            for column in span.iter_mut() {
                if column.percent.is_some() || column.mergeable {
                    continue;
                }
                column.percent = Some(if without_percent_max != 0.0 {
                    surplus * column.max() / without_percent_max
                } else {
                    surplus / without_percent as f32
                });
            }
        }
    }
    let sizes = distribute_auto(min, span, true);
    for (column, size) in span.iter_mut().zip(&sizes) {
        column.min = Some(column.min().max(*size));
    }
    let sizes = distribute_auto(max, span, cell.constrained);
    for (column, size) in span.iter_mut().zip(&sizes) {
        column.max = Some(column.min().max(column.max()).max(*size));
    }
}

/// The table's minimum and maximum widths from its columns, without borders, padding and
/// spacing (Chromium's `ComputeGridInlineMinMax`). Percentage columns widen the maximum
/// so that each gets its share, when `percentages` allows it.
pub(super) fn grid_min_max(columns: &[Column], fixed_table: bool, percentages: bool) -> (f32, f32) {
    let (mut min, mut max) = (0.0f32, 0.0f32);
    let mut percent_estimate = 0.0f32;
    let mut non_percent_max = 0.0f32;
    let mut percent_sum = 0.0f32;
    for column in columns {
        min += if fixed_table && column.is_fixed() {
            column.max()
        } else {
            column.min()
        };
        match column.percent {
            Some(p) if p > 0.0 => {
                if column.max() > 0.0 {
                    percent_estimate = percent_estimate.max(lu(
                        100.0 / p * (column.max() - column.percent_border_padding)
                    ));
                }
            }
            _ => non_percent_max += column.max(),
        }
        max += column.max();
        percent_sum += column.percent.unwrap_or(0.0);
    }
    let percent_sum = percent_sum.min(100.0);
    if percent_sum > 0.0 && percentages {
        let from_percent = if non_percent_max == 0.0 {
            0.0
        } else if percent_sum == 100.0 {
            TABLE_MAX_INLINE_SIZE
        } else {
            lu((100.0 / (100.0 - percent_sum)) * non_percent_max)
        };
        max = max.max(from_percent).max(percent_estimate);
    }
    (min, max.max(min))
}

/// Distributes `target` over automatic-layout columns (Chromium's
/// `DistributeInlineSizeToComputedInlineSizeAuto`): the first of the min-content,
/// percentage, specified and max-content guesses that reaches `target` is interpolated
/// from the one before; above the max-content guess, automatic columns grow first, then
/// fixed ones (when `constrained_target`), then percentage ones. Merged columns get 0.
pub(super) fn distribute_auto(
    target: f32,
    columns: &[Column],
    constrained_target: bool,
) -> Vec<f32> {
    const MIN: usize = 0;
    const PERCENT: usize = 1;
    const SPECIFIED: usize = 2;
    const MAX: usize = 3;
    let (mut percent_count, mut fixed_count, mut auto_count) = (0, 0, 0);
    let mut guess = [0.0f32; 4];
    let mut increase = [0.0f32; 4];
    let mut total_percent = 0.0f32;
    let (mut auto_max, mut fixed_max) = (0.0f32, 0.0f32);
    for column in columns.iter().filter(|c| !c.mergeable) {
        let (min, max) = (column.min(), column.max());
        if let Some(p) = column.percent {
            percent_count += 1;
            total_percent += p;
            let size = column.resolve_percent(target);
            guess[MIN] += min;
            guess[PERCENT] += size;
            guess[SPECIFIED] += size;
            guess[MAX] += size;
            increase[PERCENT] += size - min;
        } else if column.constrained {
            fixed_count += 1;
            fixed_max += max;
            guess[MIN] += min;
            guess[PERCENT] += min;
            guess[SPECIFIED] += max;
            guess[MAX] += max;
            increase[SPECIFIED] += max - min;
        } else {
            auto_count += 1;
            auto_max += max;
            guess[MIN] += min;
            guess[PERCENT] += min;
            guess[SPECIFIED] += min;
            guess[MAX] += max;
            increase[MAX] += max - min;
        }
    }
    let mut sizes = vec![0.0f32; columns.len()];
    let target = target.max(guess[MIN]);
    let start = guess.iter().position(|g| *g >= target).unwrap_or(4);
    match start {
        MIN => {
            for (size, column) in sizes.iter_mut().zip(columns) {
                if !column.mergeable {
                    *size = column.min();
                }
            }
        }
        PERCENT => {
            let distributable = target - guess[MIN];
            let mut deficit = distributable;
            let mut last = None;
            for (i, column) in columns.iter().enumerate() {
                if column.mergeable {
                    continue;
                }
                if column.percent.is_some() {
                    last = Some(i);
                    let column_increase = column.resolve_percent(target) - column.min();
                    let delta = if positive(increase[PERCENT]) {
                        mul_div(distributable, column_increase, increase[PERCENT])
                    } else {
                        div(distributable, percent_count)
                    };
                    deficit -= delta;
                    sizes[i] = column.min() + delta;
                } else {
                    sizes[i] = column.min();
                }
            }
            if let Some(last) = last {
                sizes[last] += deficit;
            }
        }
        SPECIFIED => {
            let distributable = target - guess[PERCENT];
            let mut deficit = distributable;
            let mut last = None;
            for (i, column) in columns.iter().enumerate() {
                if column.mergeable {
                    continue;
                }
                if column.percent.is_some() {
                    sizes[i] = column.resolve_percent(target);
                } else if column.constrained {
                    last = Some(i);
                    let delta = if positive(increase[SPECIFIED]) {
                        mul_div(
                            distributable,
                            column.max() - column.min(),
                            increase[SPECIFIED],
                        )
                    } else {
                        div(distributable, fixed_count)
                    };
                    deficit -= delta;
                    sizes[i] = column.min() + delta;
                } else {
                    sizes[i] = column.min();
                }
            }
            if let Some(last) = last {
                sizes[last] += deficit;
            }
        }
        MAX => {
            let distributable = target - guess[SPECIFIED];
            // An exact match is usually an automatic table at its max-content width:
            // every column gets its maximum, without rounding errors that would wrap text.
            let exact = target == guess[MAX];
            let mut deficit = if exact { 0.0 } else { distributable };
            let mut last = None;
            for (i, column) in columns.iter().enumerate() {
                if column.mergeable {
                    continue;
                }
                if column.percent.is_some() {
                    sizes[i] = column.resolve_percent(target);
                } else if column.constrained || exact {
                    sizes[i] = column.max();
                } else {
                    last = Some(i);
                    let delta = if positive(increase[MAX]) {
                        mul_div(distributable, column.max() - column.min(), increase[MAX])
                    } else {
                        div(distributable, auto_count)
                    };
                    deficit -= delta;
                    sizes[i] = column.min() + delta;
                }
            }
            if let Some(last) = last {
                sizes[last] += deficit;
            }
        }
        _ => {
            let distributable = target - guess[MAX];
            let mut deficit = distributable;
            let mut last = None;
            if auto_count > 0 {
                for (i, column) in columns.iter().enumerate() {
                    if column.mergeable {
                        continue;
                    }
                    if column.percent.is_some() {
                        sizes[i] = column.resolve_percent(target);
                    } else if column.constrained {
                        sizes[i] = column.max();
                    } else {
                        last = Some(i);
                        let delta = if positive(auto_max) {
                            mul_div(distributable, column.max(), auto_max)
                        } else {
                            div(distributable, auto_count)
                        };
                        deficit -= delta;
                        sizes[i] = column.max() + delta;
                    }
                }
            } else if fixed_count > 0 && constrained_target {
                for (i, column) in columns.iter().enumerate() {
                    if column.mergeable {
                        continue;
                    }
                    if column.percent.is_some() {
                        sizes[i] = column.resolve_percent(target);
                    } else {
                        last = Some(i);
                        let delta = if positive(fixed_max) {
                            mul_div(distributable, column.max(), fixed_max)
                        } else {
                            div(distributable, fixed_count)
                        };
                        deficit -= delta;
                        sizes[i] = column.max() + delta;
                    }
                }
            } else if percent_count > 0 {
                // Only percentage columns: they grow in proportion to their percentages.
                for (i, column) in columns.iter().enumerate() {
                    let Some(p) = column.percent.filter(|_| !column.mergeable) else {
                        continue;
                    };
                    last = Some(i);
                    let delta = if total_percent != 0.0 {
                        lu(distributable * p / total_percent)
                    } else {
                        div(distributable, percent_count)
                    };
                    deficit -= delta;
                    sizes[i] = column.resolve_percent(target) + delta;
                }
            }
            if let Some(last) = last {
                sizes[last] += deficit;
            }
        }
    }
    sizes
}

/// Distributes `target` over fixed-layout columns (Chromium's
/// `SynchronizeAssignableTableInlineSizeAndColumnsFixed`): fixed columns first, scaled
/// down to fit or up when there is no automatic column, then percentage columns, then
/// the rest evenly over the automatic ones. Columns of width 0 count as automatic.
pub(super) fn distribute_fixed(target: f32, columns: &[Column]) -> Vec<f32> {
    let treat_as_fixed = |c: &Column| c.is_fixed() && c.max() != 0.0;
    let zero_constrained = |c: &Column| c.constrained && c.max() == 0.0;
    let (mut percent_count, mut fixed_count, mut auto_count, mut zero_count) = (0, 0, 0, 0);
    let (mut total_percent, mut total_fixed) = (0.0f32, 0.0f32);
    for column in columns {
        if column.percent.is_some() {
            percent_count += 1;
            total_percent += column.resolve_percent(target);
        } else if treat_as_fixed(column) {
            fixed_count += 1;
            total_fixed += column.max();
        } else if zero_constrained(column) {
            zero_count += 1;
        } else {
            auto_count += 1;
        }
    }
    let mut sizes = vec![0.0f32; columns.len()];
    let mut assigned = 0.0f32;
    let mut last = None;
    if fixed_count > 0 {
        let target_fixed = (target - total_percent).max(0.0);
        let scale_up = total_fixed < target_fixed && auto_count == 0;
        let scale_down = total_fixed > target;
        let mut scale = 1.0f32;
        let mut scale_available = true;
        if scale_up || scale_down {
            if total_fixed != 0.0 {
                scale = target_fixed / total_fixed;
            } else {
                scale_available = false;
            }
        }
        for (i, column) in columns.iter().enumerate() {
            if !treat_as_fixed(column) {
                continue;
            }
            last = Some(i);
            sizes[i] = if scale_available {
                lu(scale * column.max())
            } else {
                lu(target / fixed_count as f32)
            };
            assigned += sizes[i];
        }
    }
    if assigned >= target {
        return sizes;
    }
    if percent_count > 0 {
        let room = target - assigned;
        let scale_up = total_percent < room && auto_count == 0;
        let scale_down = total_percent > room;
        let mut scale = 1.0f32;
        let mut scale_available = true;
        if scale_up || scale_down {
            if total_percent != 0.0 {
                scale = room / total_percent;
            } else {
                scale_available = false;
            }
        }
        for (i, column) in columns.iter().enumerate() {
            if column.percent.is_none() {
                continue;
            }
            last = Some(i);
            sizes[i] = if scale_available {
                lu(scale * column.resolve_percent(target))
            } else {
                lu(room / percent_count as f32)
            };
            assigned += sizes[i];
        }
    }
    let distributing = target - assigned;
    let zero_only = zero_count == columns.len();
    for (i, column) in columns.iter().enumerate() {
        if column.percent.is_some() || treat_as_fixed(column) {
            continue;
        }
        // Columns of width 0 grow only when all columns are.
        if zero_constrained(column) && !zero_only {
            continue;
        }
        last = Some(i);
        let count = if zero_only { zero_count } else { auto_count };
        sizes[i] = lu(distributing / count as f32);
        assigned += sizes[i];
    }
    if let Some(last) = last {
        sizes[last] += target - assigned;
    }
    sizes
}
