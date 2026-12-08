//! Incremental relayout: carrying Taffy's caches and layout results over from the previous
//! box tree to the boxes of the new one whose subtrees are unchanged.
//!
//! The box tree is still rebuilt from the document on every layout, so box indices stay
//! exactly those of a full rebuild. Each new box is matched to its predecessor: element
//! boxes and inline boxes by their node, anonymous boxes by their position among their
//! parent's anonymous children. A box is *clean* when everything the build read for it is
//! unchanged (the same computed style, by pointer, and the same replaced content, column
//! span, control text and inline content), it has the same parent, and all its children
//! are clean. A clean box's subtree lays out exactly as before for the same inputs, so it
//! keeps its Taffy cache and the layout of its subtree from the previous pass; Taffy then
//! only lays out again the boxes on the paths from changed boxes to the root, and the clean
//! subtrees whose inputs changed. Debug builds and `NATIVE_DOM_LAYOUT_VERIFY` compare every
//! incremental layout against a full one ([`LayoutEngine::verify_full`]).
//!
//! Two kinds of state cross a clean subtree's boundary inside Taffy, and boxes they touch
//! are never clean:
//! - An out-of-flow box whose containing block is outside the subtree: Taffy's cached
//!   output of the subtree root carries the box's index as an out-of-flow candidate. When
//!   the box's index changed, every box between it and its containing block is excluded.
//! - Floats: a block box that lays out in its parent's block formatting context sees the
//!   floats placed before it in that context, which Taffy's cache does not key on. When the
//!   context has floats, in the old tree or the new one, its participating boxes are
//!   excluded (the context's root can still be clean as a whole).

use style::servo_arc::Arc;
use style::values::specified::box_::DisplayInside;
#[allow(unused_imports)]
use stylo_taffy::CopyStyleGetters as _;

use super::inline::InlineContent;
use super::{Kind, LBox, NONE};

/// The result of [`carry_over`]: whether the whole tree was unchanged.
pub(super) struct Reuse {
    pub root_clean: bool,
    pub clean_boxes: usize,
    /// Which boxes were clean, kept for [`super::LayoutEngine::verify_full`]'s report.
    pub clean: Vec<bool>,
}

/// Moves the caches and layout results of `old`'s boxes to the clean boxes of `new`.
pub(super) fn carry_over(new: &mut [LBox], old: &mut [LBox], old_node_box: &[u32]) -> Reuse {
    let none = Reuse {
        root_clean: false,
        clean_boxes: 0,
        clean: Vec::new(),
    };
    if new.is_empty() || old.is_empty() {
        return none;
    }
    let matched = match_boxes(new, old, old_node_box);
    let old_blocked = blocked(old, new);
    let new_hazard = float_hazard(new);
    let old_hazard = float_hazard(old);
    let mut clean = vec![false; new.len()];
    for i in (0..new.len()).rev() {
        let m = matched[i];
        if m == NONE {
            continue;
        }
        let (b, o) = (&new[i], &old[m as usize]);
        let same_parent = if b.parent == NONE {
            o.parent == NONE
        } else {
            o.parent != NONE && matched[b.parent as usize] == o.parent
        };
        if !same_parent
            || old_blocked[m as usize]
            || new_hazard[i]
            || old_hazard[m as usize]
            || !same_inputs(new, old, i, m as usize)
            || b.children.len() != o.children.len()
        {
            continue;
        }
        let children_clean = b
            .children
            .iter()
            .zip(&o.children)
            .all(|(&c, &oc)| clean[c as usize] && matched[c as usize] == oc);
        if !children_clean {
            continue;
        }
        let inline_clean = match (&b.inline, &o.inline) {
            (None, None) => true,
            (Some(a), Some(z)) => same_atoms(a, z, &matched, &clean),
            _ => false,
        };
        clean[i] = inline_clean;
    }
    // Old index to new index, for the clean boxes.
    let mut to_new = vec![NONE; old.len()];
    for (i, &is_clean) in clean.iter().enumerate() {
        if is_clean {
            to_new[matched[i] as usize] = i as u32;
        }
    }
    let mut clean_boxes = 0;
    for (i, b) in new.iter_mut().enumerate() {
        if !clean[i] {
            continue;
        }
        clean_boxes += 1;
        let o = &mut old[matched[i] as usize];
        b.cache = std::mem::take(&mut o.cache);
        b.layout = o.layout;
        b.fragments = std::mem::take(&mut o.fragments);
        if let Some(old_rare) = o.rare.as_mut() {
            let detailed =
                std::mem::replace(&mut old_rare.detailed, taffy::DetailedLayoutInfo::None);
            // The boxes a clean box hoisted are in its subtree, so they are clean too.
            let hoisted: Vec<u32> = old_rare
                .hoisted
                .iter()
                .map(|&h| to_new[h as usize])
                .collect();
            debug_assert!(!hoisted.contains(&NONE));
            if !hoisted.is_empty() || !matches!(detailed, taffy::DetailedLayoutInfo::None) {
                let rare = b.rare_mut();
                rare.detailed = detailed;
                rare.hoisted = hoisted;
            }
        }
        // Outside the subtree, the containing block lays the box out again and sets it.
        b.containing_block = if o.containing_block == NONE {
            NONE
        } else {
            to_new[o.containing_block as usize]
        };
    }
    Reuse {
        root_clean: clean[0],
        clean_boxes,
        clean,
    }
}

/// The old box each new box continues, or `NONE`.
fn match_boxes(new: &[LBox], old: &[LBox], old_node_box: &[u32]) -> Vec<u32> {
    let mut matched = vec![NONE; new.len()];
    for (i, b) in new.iter().enumerate() {
        let Some(node) = b.node else { continue };
        let Some(&m) = old_node_box.get(node.index()) else {
            continue;
        };
        if m != NONE && old[m as usize].node == Some(node) && old[m as usize].kind == b.kind {
            matched[i] = m;
        }
    }
    // Anonymous boxes, by their order among their parent's anonymous children. Parents come
    // before their children in the box list.
    for i in 0..new.len() {
        let m = matched[i];
        if m == NONE {
            continue;
        }
        let mut old_anonymous = old[m as usize]
            .children
            .iter()
            .copied()
            .filter(|&c| old[c as usize].kind == Kind::Anonymous);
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
fn same_inputs(new: &[LBox], old: &[LBox], i: usize, m: usize) -> bool {
    let (b, o) = (&new[i], &old[m]);
    let same_style = if b.kind == Kind::Anonymous {
        // An anonymous box's style is its parent's anonymous box style, built anew each
        // time; the parents match (checked by the caller), so compare theirs.
        Arc::ptr_eq(&new[b.parent as usize].style, &old[o.parent as usize].style)
    } else {
        Arc::ptr_eq(&b.style, &o.style)
    };
    same_style
        && b.kind == o.kind
        && b.flags == o.flags
        && b.out_of_flow == o.out_of_flow
        && b.col_span() == o.col_span()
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

/// The boxes of the old tree that an out-of-flow candidate whose index changed passes
/// through on its way to its containing block: from its parent up to, but not including,
/// the containing block.
fn blocked(boxes: &[LBox], new: &[LBox]) -> Vec<bool> {
    let mut blocked = vec![false; boxes.len()];
    for (i, b) in boxes.iter().enumerate() {
        if !b.out_of_flow {
            continue;
        }
        let same_index = new
            .get(i)
            .is_some_and(|n| n.node.is_some() && n.node == b.node && n.kind == b.kind);
        if same_index {
            continue;
        }
        let mut a = b.parent;
        while a != NONE && a != b.containing_block {
            blocked[a as usize] = true;
            a = boxes[a as usize].parent;
        }
    }
    blocked
}

/// The boxes that lay out in a block formatting context shared with their parent whose
/// context has floats. Parents come before their children in the box list.
fn float_hazard(boxes: &[LBox]) -> Vec<bool> {
    // Whether a box lays out in its parent's context (conservatively: any in-flow child of
    // a box Taffy's block algorithm lays out, which includes table cells and boxes that
    // establish a context of their own), and the root of the context each box's children
    // lay out in.
    let shares = |i: usize| {
        let b = &boxes[i];
        b.parent != NONE
            && !b.out_of_flow
            && b.kind != Kind::Span
            && boxes[b.parent as usize].kind != Kind::Span
            && boxes[b.parent as usize].inline.is_none()
            && boxes[b.parent as usize].replaced().is_none()
            && !matches!(
                boxes[b.parent as usize].style.clone_display().inside(),
                DisplayInside::Flex | DisplayInside::Grid | DisplayInside::Table
            )
    };
    let mut context = vec![NONE; boxes.len()];
    let mut has_floats = vec![false; boxes.len()];
    let mut share = vec![false; boxes.len()];
    for i in 0..boxes.len() {
        share[i] = shares(i);
        // The context box `i`'s own children lay out in: its parent's when it shares it.
        context[i] = if share[i] {
            context[boxes[i].parent as usize]
        } else {
            i as u32
        };
        let b = &boxes[i];
        if b.parent != NONE
            && b.kind != Kind::Span
            && b.style.clone_float() != style::computed_values::float::T::None
        {
            has_floats[context[b.parent as usize] as usize] = true;
        }
    }
    (0..boxes.len())
        .map(|i| share[i] && has_floats[context[boxes[i].parent as usize] as usize])
        .collect()
}
