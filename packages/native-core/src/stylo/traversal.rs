//! `RecalcStyle`, the sequential Stylo traversal a flush runs.

use crate::stylo::dom::SN;
use html5ever::local_name;
use std::sync::atomic::Ordering;
use style::context::{SharedStyleContext, StyleContext};
use style::data::{ElementData, RestyleKind};
use style::dom::{TElement, TNode};
use style::matching::MatchMethods;
use style::servo_arc::Arc;
use style::style_resolver::{
    PrimaryStyle, PseudoElementResolution, ResolvedStyle, StyleResolverForElement,
};
use style::stylist::RuleInclusion;
use style::traversal::{recalc_style_at, DomTraversal};

pub(super) struct RecalcStyle<'a> {
    pub(super) context: SharedStyleContext<'a>,
    /// Marks the elements this traversal has visited (`StyNode::traversed`).
    pub(super) stamp: u32,
    pub(super) starting_style: bool,
    pub(super) has_provisional_styles: bool,
    /// Whether to record the elements whose primary style changes for layout
    /// (`Shared::layout_changes`): not when verification restyles from scratch, as it
    /// puts the incremental styles back afterwards.
    pub(super) notes_layout: bool,
}

impl RecalcStyle<'_> {
    // Stylo's Servo path skips transitions when there's no rendered before-change
    // style. Its resolver can still cascade the matching @starting-style rules.
    // Feed that style to the usual transition machinery before visiting children.
    fn start_transitions<'dom>(
        context: &mut StyleContext<SN<'dom>>,
        el: SN<'dom>,
        data: &mut ElementData,
    ) {
        if data.styles.is_display_none() || !data.styles.primary().get_ui().specifies_transitions()
        {
            return;
        }
        let mut resolver = StyleResolverForElement::new(
            el,
            context,
            RuleInclusion::All,
            PseudoElementResolution::IfApplicable,
        );
        let Some(mut start) = resolver.resolve_starting_style(data.styles.primary()) else {
            return;
        };
        if start.style().get_box().get_display().is_none() {
            return;
        }
        // HTML blockifies legends. Servo omits that adjustment, so compare the
        // blockified displays here. Use the actual target value when equivalent
        // to avoid creating a discrete transition between e.g. inline and block.
        if el.local_name() == &local_name!("legend") && el.is_html_element() {
            let from = start.style().get_box().display;
            let to = data.styles.primary().get_box().display;
            let block = from.equivalent_block_display(false);
            let adjusted = if block == to.equivalent_block_display(false) {
                to
            } else {
                block
            };
            if from != adjusted {
                Arc::make_mut(&mut start.0)
                    .mutate_box()
                    .set_adjusted_display(adjusted, false);
            }
        }
        // Reuse the just-matched rules and pseudo styles. Children of an entering
        // element already need styling and will see its initial animated values.
        let after = data.share_styles();
        data.styles.primary = Some(start.0);
        el.finish_restyle(context, data, after, false);
    }

    /// Offers Stylo's style sharing cache the styled siblings of an element about to be
    /// matched again, before `recalc_style_at` looks it up there.
    ///
    /// The cache only holds elements styled earlier in the same traversal. An incremental
    /// restyle of one element (an attribute or state change) visits none of its siblings,
    /// so the element would get a ComputedValues of its own (about 1.4 KB) even when a
    /// sibling has the same style, and keep it after it matches its siblings again.
    /// Stylo's candidate test decides whether sharing is valid, as for any candidate. A
    /// sibling is offered only while its style is current: no pending hint or unhandled
    /// snapshot (invalidation has set every hint at this depth before the traversal
    /// reaches it), and not visited by this traversal, which inserted it already.
    fn offer_siblings<'dom>(&self, context: &mut StyleContext<SN<'dom>>, el: SN<'dom>) {
        const PER_SIDE: usize = 2;
        // A visited previous sibling means a broad restyle: the traversal inserted it
        // already, and the siblings after this element still have hints.
        let first_prev = selectors::Element::prev_sibling_element(&el);
        if first_prev.is_some_and(|s| s.sty().traversed.load(Ordering::Relaxed) == self.stamp) {
            return;
        }
        let depth = context.thread_local.current_dom_depth;
        let parent = TElement::traversal_parent(&el);
        let mut offer = |candidate: SN<'dom>| {
            let sty = candidate.sty();
            if sty.traversed.load(Ordering::Relaxed) == self.stamp {
                return;
            }
            let Some(data) = sty.element_data() else {
                return;
            };
            let Some(style) = data.styles.get_primary() else {
                return;
            };
            if !data.hint.is_empty()
                || (candidate.has_snapshot() && !candidate.handled_snapshot())
                || TElement::traversal_parent(&candidate) != parent
            {
                return;
            }
            let primary = PrimaryStyle {
                style: ResolvedStyle(style.clone()),
                reused_via_rule_node: false,
            };
            context.thread_local.sharing_cache.insert_if_possible(
                &candidate,
                &primary,
                None,
                depth,
                context.shared,
            );
        };
        let walk = |from: Option<SN<'dom>>, next: fn(&SN<'dom>) -> Option<SN<'dom>>| {
            std::iter::successors(from, next).take(PER_SIDE)
        };
        let prev = |s: &SN<'dom>| selectors::Element::prev_sibling_element(s);
        let next = |s: &SN<'dom>| selectors::Element::next_sibling_element(s);
        for sibling in walk(first_prev, prev).chain(walk(next(&el), next)) {
            offer(sibling);
        }
    }
}

impl<'dom> DomTraversal<SN<'dom>> for RecalcStyle<'_> {
    fn process_preorder<F: FnMut(SN<'dom>)>(
        &self,
        context: &mut StyleContext<SN<'dom>>,
        node: SN<'dom>,
        note_child: F,
    ) {
        if let Some(el) = node.as_element() {
            el.sty().traversed.store(self.stamp, Ordering::Relaxed);
            let mut data = unsafe { el.ensure_data() };
            // Kept alive, so a new style can't take its address and compare equal.
            let before = data.styles.get_primary().cloned();
            if data.has_styles()
                && matches!(
                    data.restyle_kind(context.shared),
                    Some(RestyleKind::MatchAndCascade)
                )
            {
                self.offer_siblings(context, el);
            }
            // A newly styled element has no rendered before-change style. Its
            // provisional viewport fallback must not start a transition when
            // this same layout supplies the actual container size.
            let entering = !data.has_styles() || data.styles.is_display_none();
            if self.has_provisional_styles
                && !entering
                && !el.may_have_animations()
                && el.shared().entering.borrow().contains(&el.0.id)
            {
                data.styles = Default::default();
            }
            recalc_style_at(self, context, el, &mut data, note_child);
            if entering
                && !el.shared().containers.borrow().is_empty()
                && data.styles.primary().get_ui().specifies_transitions()
            {
                el.shared().entering.borrow_mut().insert(el.0.id);
            }
            if entering && self.starting_style {
                Self::start_transitions(context, el, &mut data);
            }
            // Layout builds again the boxes of elements whose style changed, by pointer,
            // as its reuse compares them (`layout/reuse.rs`).
            let same = match (data.styles.get_primary(), &before) {
                (Some(after), Some(before)) => Arc::ptr_eq(after, before),
                (after, before) => after.is_none() && before.is_none(),
            };
            if self.notes_layout && !same {
                el.shared().layout_changes.borrow_mut().note(el.0.id);
            }
            unsafe { el.unset_dirty_descendants() };
        }
    }

    fn needs_postorder_traversal() -> bool {
        false
    }

    fn process_postorder(&self, _context: &mut StyleContext<SN<'dom>>, _node: SN<'dom>) {
        unreachable!()
    }

    fn shared_context(&self) -> &SharedStyleContext<'_> {
        &self.context
    }
}
