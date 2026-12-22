//! Incremental relayout: carrying Taffy's caches and layout results over from the previous
//! box tree to the boxes of the new one whose subtrees are unchanged.
//!
//! The build ([`super::build`]) builds the boxes of changed elements and moves the
//! others' boxes over from the previous tree, so box indices stay exactly those of a full
//! build. Each new box is matched to its predecessor: a moved box to itself, built element
//! boxes and inline boxes by their node, anonymous boxes by their position among their
//! parent's anonymous children. A box is *clean* when everything the build read for it is
//! unchanged (the same computed style, by pointer, and the same replaced content, column
//! and row span, control text and inline content; a moved box by construction), it has the same
//! parent, and all its children are clean. A clean box's subtree lays out exactly as before for the same inputs, so it
//! keeps its Taffy cache and the layout of its subtree from the previous pass; Taffy then
//! only lays out again the boxes on the paths from changed boxes to the root, and the clean
//! subtrees whose inputs changed. Debug builds and `NATIVE_DOM_LAYOUT_VERIFY` compare every
//! incremental layout against a full one ([`LayoutEngine::verify_full`]).
//!
//! Box indices in carried state follow the boxes: a box's hoisted boxes and containing
//! block, and the out-of-flow candidates in its cached outputs (Taffy's cached output of
//! a subtree root carries the indices of out-of-flow boxes whose containing block is
//! outside the subtree). Those are renumbered for the new tree.
//!
//! Floats cross a clean subtree's boundary inside Taffy, and boxes they touch are never
//! clean: a block box that lays out in its parent's block formatting context sees the
//! floats placed before it in that context, which Taffy's cache does not key on. When the
//! context has floats, in the old tree or the new one, its participating boxes are
//! excluded (the context's root can still be clean as a whole).

use style::servo_arc::Arc;
use style::values::specified::box_::{Display, DisplayInside};
use stylo_taffy::CopyStyleGetters as _;

use super::inline::InlineContent;
use super::{Kind, LBox, NONE};

/// The result of [`carry_over`]: whether the whole tree was unchanged.
#[derive(Default)]
pub(super) struct Reuse {
    pub root_clean: bool,
    pub clean_boxes: usize,
    /// Which boxes were clean, kept for [`super::LayoutEngine::verify_full`]'s report.
    pub clean: Vec<bool>,
    /// Whether a clean box kept a table cell's alignment shift
    /// ([`super::table::collapse::apply`] checks the shifts of the next build's moved cells).
    pub cell_shifts: bool,
}

/// The boxes the build moved from the previous tree ([`super::build::build`]).
#[derive(Default)]
pub(super) struct Moved {
    /// Per new box, the index of the old box it is, or `NONE` for a built box. Empty when
    /// nothing moved.
    pub from: Vec<u32>,
    /// The first box of each moved run, with the parent its old box had.
    pub roots: Vec<(u32, u32)>,
    /// Moved boxes whose containing block was outside their run, with its old index: the
    /// build leaves those `NONE`.
    pub containing_blocks: Vec<(u32, u32)>,
    pub count: usize,
}

impl Moved {
    fn from(&self, i: usize) -> u32 {
        self.from.get(i).copied().unwrap_or(NONE)
    }
}

/// Moves the caches and layout results of `old`'s boxes to the clean boxes of `new`, and
/// clears those of moved boxes that are not clean. `old_hazard` and `new_hazard` are the
/// trees' [`float_hazard`]s; `restyled` are moved boxes whose collapsed table borders
/// changed ([`super::table::collapse::apply`]), which are not clean. `old_shifts` is
/// whether a cell of `old` may have an alignment shift.
pub(super) fn carry_over(
    new: &mut [LBox],
    old: &mut [Option<LBox>],
    old_node_box: &[u32],
    moved: &Moved,
    (restyled, old_shifts): (&[u32], bool),
    old_hazard: &[bool],
    new_hazard: &[bool],
) -> Reuse {
    if new.is_empty() || old.is_empty() {
        return Reuse::default();
    }
    let matched = match_boxes(new, old, old_node_box, moved);
    // Per moved box, the parent its run's first box had, or `NOT_ROOT`.
    const NOT_ROOT: u32 = NONE - 1;
    let mut old_parent_of_root = vec![];
    if !moved.roots.is_empty() {
        old_parent_of_root = vec![NOT_ROOT; new.len()];
        for &(root, parent) in &moved.roots {
            old_parent_of_root[root as usize] = parent;
        }
    }
    let mut restyled_box = vec![];
    if !restyled.is_empty() {
        restyled_box = vec![false; new.len()];
        for &i in restyled {
            restyled_box[i as usize] = true;
        }
    }
    let mut clean = vec![false; new.len()];
    for i in (0..new.len()).rev() {
        let m = matched[i];
        if m == NONE || new_hazard[i] || old_hazard[m as usize] {
            continue;
        }
        let b = &new[i];
        let is_moved = moved.from(i) != NONE;
        // A moved box keeps its parent's old index, but the root of a moved run has a
        // parent that was built.
        let old_parent = if !is_moved {
            match &old[m as usize] {
                Some(o) => o.parent,
                None => continue,
            }
        } else if old_parent_of_root.get(i).is_some_and(|&p| p != NOT_ROOT) {
            old_parent_of_root[i]
        } else {
            // Inside a moved run: its parent moved with it.
            matched[b.parent as usize]
        };
        let same_parent = if b.parent == NONE {
            old_parent == NONE
        } else {
            old_parent != NONE && matched[b.parent as usize] == old_parent
        };
        if !same_parent {
            continue;
        }
        if !is_moved {
            let o = old[m as usize].as_ref().expect("matched");
            if !same_inputs(new, old, i, m as usize) || b.children.len() != o.children.len() {
                continue;
            }
            let children_clean = b
                .children
                .iter()
                .zip(&o.children)
                .all(|(&c, &oc)| clean[c as usize] && matched[c as usize] == oc);
            let inline_clean = match (&b.inline, &o.inline) {
                (None, None) => true,
                (Some(a), Some(z)) => same_atoms(a, z, &matched, &clean),
                _ => false,
            };
            clean[i] = children_clean && inline_clean;
        } else {
            // The same box: its inputs and children are those it had.
            let targets_clean = b.inline.as_ref().is_none_or(|content| {
                content
                    .atoms
                    .iter()
                    .all(|a| a.target == NONE || clean[a.target as usize])
            });
            clean[i] = targets_clean
                && b.children.iter().all(|&c| clean[c as usize])
                && !restyled_box.get(i).is_some_and(|&r| r);
        }
    }
    // A cell's cached layout has its content moved by its table's alignment shift, which
    // only a table applies: a cell whose row left its table lays out again, and so do the
    // boxes it is in. A moved cell keeps its shift until `collapse::apply` checks it.
    let mut cell_shifts = false;
    if old_shifts {
        for i in 0..new.len() {
            if !clean[i] || moved.from(i) != NONE {
                continue;
            }
            if old[matched[i] as usize]
                .as_ref()
                .is_none_or(|o| o.cell_shift() == 0.0)
            {
                continue;
            }
            if super::table::collapse::table_of(new, i).is_some() {
                cell_shifts = true;
                continue;
            }
            let mut j = i as u32;
            while j != NONE && clean[j as usize] {
                clean[j as usize] = false;
                j = new[j as usize].parent;
            }
        }
    }
    // Old index to new index, for the clean boxes.
    let mut to_new = vec![NONE; old.len()];
    for (i, &is_clean) in clean.iter().enumerate() {
        if is_clean {
            to_new[matched[i] as usize] = i as u32;
        }
    }
    let renumber = |i: u32| {
        let n = to_new[i as usize];
        debug_assert!(
            n != NONE,
            "an out-of-flow candidate outside a clean subtree"
        );
        n
    };
    let mut clean_boxes = 0;
    for (i, b) in new.iter_mut().enumerate() {
        if moved.from(i) != NONE {
            if clean[i] {
                clean_boxes += 1;
            } else {
                // Lay it out as a built box would be.
                b.cache.clear();
                b.layout = taffy::Layout::new();
                b.fragments.clear();
                if let Some(rare) = b.rare.as_mut() {
                    rare.hoisted.clear();
                    rare.detailed = taffy::DetailedLayoutInfo::None;
                }
                b.containing_block = NONE;
            }
            continue;
        }
        if !clean[i] {
            continue;
        }
        clean_boxes += 1;
        let o = old[matched[i] as usize].as_mut().expect("matched");
        b.cache = std::mem::take(&mut o.cache);
        b.cache.renumber_candidates(renumber);
        b.layout = o.layout;
        b.fragments = std::mem::take(&mut o.fragments);
        // Taffy's cache hit skips `inline::compute`, which fills the line boxes that range
        // geometry and caret hit tests read.
        if let (Some(content), Some(old_content)) = (b.inline.as_mut(), o.inline.as_mut()) {
            content.lines = std::mem::take(&mut old_content.lines);
        }
        if let Some(old_rare) = o.rare.as_mut() {
            let detailed =
                std::mem::replace(&mut old_rare.detailed, taffy::DetailedLayoutInfo::None);
            // The boxes a clean box hoisted are in its subtree, so they are clean too.
            let hoisted: Vec<u32> = old_rare.hoisted.iter().map(|&h| renumber(h)).collect();
            // The cached layout has the cell's content moved by this much.
            let cell_shift = old_rare.cell_shift;
            if !hoisted.is_empty()
                || !matches!(detailed, taffy::DetailedLayoutInfo::None)
                || cell_shift != 0.0
            {
                let rare = b.rare_mut();
                rare.detailed = detailed;
                rare.hoisted = hoisted;
                rare.cell_shift = cell_shift;
            }
        }
        // Outside the subtree, the containing block lays the box out again and sets it.
        b.containing_block = if o.containing_block == NONE {
            NONE
        } else {
            to_new[o.containing_block as usize]
        };
    }
    for &(i, containing_block) in &moved.containing_blocks {
        if clean[i as usize] {
            new[i as usize].containing_block = to_new[containing_block as usize];
        }
    }
    Reuse {
        root_clean: clean[0],
        clean_boxes,
        clean,
        cell_shifts,
    }
}

/// The old box each new box continues, or `NONE`.
fn match_boxes(
    new: &[LBox],
    old: &[Option<LBox>],
    old_node_box: &[u32],
    moved: &Moved,
) -> Vec<u32> {
    let mut matched = if moved.from.is_empty() {
        vec![NONE; new.len()]
    } else {
        moved.from.clone()
    };
    for (i, b) in new.iter().enumerate() {
        if matched[i] != NONE {
            continue;
        }
        let Some(node) = b.node else { continue };
        let Some(&m) = old_node_box.get(node.index()) else {
            continue;
        };
        let same = m != NONE
            && old[m as usize]
                .as_ref()
                .is_some_and(|o| o.node == Some(node) && o.kind == b.kind);
        if same {
            matched[i] = m;
        }
    }
    // Anonymous boxes of built boxes, by their order among their parent's anonymous
    // children (a moved box's are moved with it). Parents come before their children in
    // the box list.
    for i in 0..new.len() {
        let m = matched[i];
        if m == NONE || moved.from(i) != NONE {
            continue;
        }
        let Some(o) = &old[m as usize] else { continue };
        let is_anonymous = |c: &u32| {
            old[*c as usize]
                .as_ref()
                .is_some_and(|b| b.kind == Kind::Anonymous)
        };
        let mut old_anonymous = o.children.iter().copied().filter(is_anonymous);
        for &c in &new[i].children {
            if new[c as usize].kind == Kind::Anonymous {
                if let Some(oc) = old_anonymous.next() {
                    matched[c as usize] = oc;
                }
            }
        }
    }
    matched
}

/// Whether everything the build read for new box `i` equals what it read for old box `m`,
/// apart from the children.
fn same_inputs(new: &[LBox], old: &[Option<LBox>], i: usize, m: usize) -> bool {
    let (b, o) = (&new[i], old[m].as_ref().expect("matched"));
    let same_style = if b.kind == Kind::Anonymous {
        // An anonymous box's style is its parent's anonymous box style, built anew each
        // time; the parents match (checked by the caller), so compare theirs.
        match &old[o.parent as usize] {
            Some(parent) => Arc::ptr_eq(&new[b.parent as usize].style, &parent.style),
            None => false,
        }
    } else {
        Arc::ptr_eq(&b.style, &o.style)
    };
    same_style
        && b.kind == o.kind
        && b.flags == o.flags
        && b.out_of_flow == o.out_of_flow
        && b.col_span() == o.col_span()
        && b.row_span() == o.row_span()
        && b.collapsed_border() == o.collapsed_border()
        && b.replaced() == o.replaced()
        && b.control_text() == o.control_text()
        && b.control_placeholder() == o.control_placeholder()
}

fn same_atoms(a: &InlineContent, z: &InlineContent, matched: &[u32], clean: &[bool]) -> bool {
    a.atoms.len() == z.atoms.len()
        && a.atoms.iter().zip(&z.atoms).all(|(x, y)| {
            x.kind == y.kind
                && x.width.to_bits() == y.width.to_bits()
                && x.break_after == y.break_after
                && x.joins == y.joins
                && (x.target == NONE && y.target == NONE
                    || x.target != NONE
                        && clean[x.target as usize]
                        && matched[x.target as usize] == y.target)
        })
}

/// The first field in which box `i` of an incremental build differs from box `i` of a full
/// one, for [`super::LayoutEngine::verify_full`].
pub(super) fn box_difference(a: &[LBox], b: &[LBox], i: usize) -> Option<&'static str> {
    let (x, y) = (&a[i], &b[i]);
    let same_style = match x.kind {
        // Built anew each time (an anonymous box's, a list box label's): compare the
        // parents' styles.
        Kind::Anonymous => {
            x.parent != NONE
                && Arc::ptr_eq(&a[x.parent as usize].style, &b[y.parent as usize].style)
        }
        _ => Arc::ptr_eq(&x.style, &y.style),
    };
    let same_atoms = match (&x.inline, &y.inline) {
        (None, None) => true,
        (Some(p), Some(q)) => {
            p.atoms.len() == q.atoms.len()
                && p.atoms.iter().zip(&q.atoms).all(|(s, t)| {
                    s.kind == t.kind
                        && s.width.to_bits() == t.width.to_bits()
                        && s.break_after == t.break_after
                        && s.joins == t.joins
                        && s.target == t.target
                })
        }
        _ => false,
    };
    let rare = |b: &LBox| {
        (
            b.replaced(),
            b.col_span(),
            b.row_span(),
            b.collapsed_border(),
            b.control_text().map(str::to_owned),
            b.control_placeholder().map(str::to_owned),
            b.rare.as_ref().is_some_and(|r| r.layout_style.is_some()),
        )
    };
    [
        ("node", x.node == y.node),
        ("kind", x.kind == y.kind),
        ("parent", x.parent == y.parent),
        ("children", x.children == y.children),
        ("principal flag", x.principal == y.principal),
        ("style", same_style),
        ("flags", x.flags == y.flags),
        ("out-of-flow flag", x.out_of_flow == y.out_of_flow),
        ("inline content", same_atoms),
        ("inline root", x.inline_root == y.inline_root),
        ("rare fields", rare(x) == rare(y)),
        ("line if empty", x.line_if_empty() == y.line_if_empty()),
        ("fieldset", x.fieldset == y.fieldset),
    ]
    .into_iter()
    .find(|(_, same)| !same)
    .map(|(field, _)| field)
}

/// The boxes that lay out in a block formatting context shared with their parent whose
/// context has floats. Parents come before their children in the box list.
pub(super) fn float_hazard(boxes: &[LBox]) -> Vec<bool> {
    // Per box: whether it lays out in its parent's context (conservatively: any in-flow
    // child of a box Taffy's block algorithm lays out, which includes table cells and
    // boxes that establish a context of their own), and whether its children may share
    // its context, worked out when the box comes up, before its children.
    const SHARES: u8 = 1;
    const CHILDREN_SHARE: u8 = 2;
    let mut state = vec![0u8; boxes.len()];
    // The root of the context each box's children lay out in.
    let mut context = vec![NONE; boxes.len()];
    let mut has_floats = vec![false; boxes.len()];
    for i in 0..boxes.len() {
        let b = &boxes[i];
        if b.parent != NONE
            && !b.out_of_flow
            && b.kind != Kind::Span
            && state[b.parent as usize] & CHILDREN_SHARE != 0
        {
            state[i] |= SHARES;
        }
        let inside = b.style.clone_display().inside();
        // A table without rows lays its in-flow children other than captions out in an
        // anonymous cell, a block formatting context rooted at the table, where they can
        // sit beside floats (`table::anonymous_cell`).
        let anonymous_cell = inside == DisplayInside::Table
            && super::table::has_anonymous_cell(&b.children, |c| &boxes[c as usize]);
        if anonymous_cell {
            for &c in &b.children {
                let child = &boxes[c as usize];
                if !child.out_of_flow
                    && child.kind != Kind::Span
                    && child.style.clone_display() != Display::TableCaption
                {
                    state[c as usize] |= SHARES;
                }
            }
        } else if b.kind != Kind::Span
            && b.inline.is_none()
            && b.replaced().is_none()
            && !matches!(
                inside,
                DisplayInside::Flex | DisplayInside::Grid | DisplayInside::Table
            )
        {
            state[i] |= CHILDREN_SHARE;
        }
        // The context box `i`'s own children lay out in: its parent's when it shares it,
        // its own when it establishes one (conservatively, only a table's anonymous cell).
        context[i] = if state[i] & SHARES != 0 && !anonymous_cell {
            context[b.parent as usize]
        } else {
            i as u32
        };
        if b.parent != NONE && b.kind != Kind::Span && b.style.clone_float().is_floating() {
            has_floats[context[b.parent as usize] as usize] = true;
        }
    }
    (0..boxes.len())
        .map(|i| state[i] & SHARES != 0 && has_floats[context[boxes[i].parent as usize] as usize])
        .collect()
}
