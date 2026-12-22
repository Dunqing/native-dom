//! Element inputs Stylo's snapshots compare: attribute snapshots, element state and
//! focus-within.

use crate::stylo::carry_unsupported;
use crate::stylo::dom::StyNode;
use crate::stylo::forms;
use crate::stylo::hints::{self, HintCache};
use crate::{DocumentStore, NodeId};
use html5ever::{local_name, ns, LocalName, Namespace};
use selectors::matching::QuirksMode;
use style::attr::{AttrIdentifier, AttrValue};
use style::properties::declaration_block::parse_style_attribute;
use style::servo_arc::Arc;
use style::shared_lock::SharedRwLock;
use style::stylesheets::{CssRuleType, UrlExtraData};
use style::values::GenericAtomIdent;
use style::Atom;
use stylo_dom::ElementState;

#[inline]
pub(super) fn apply_attrs(
    sty: &mut StyNode,
    local: &LocalName,
    attrs: Vec<(LocalName, String)>,
    cache: &mut HintCache,
    lock: &SharedRwLock,
    url: &UrlExtraData,
    quirks: QuirksMode,
) {
    sty.attrs = attrs;
    derive_from_attrs(sty, local, None, cache, lock, url, quirks);
}

/// Recomputes what the engine derives from the synced attributes when `changed` names
/// them (all of them for `None`): the presentational hints, the id, the classes and the
/// parsed `style` attribute. Returns whether the element's own hint block and the block a
/// table gives its cells changed. `local` is the store's name for the element, which
/// presentational hints go by (see `SN::html_local_name`).
#[inline]
pub(super) fn derive_from_attrs(
    sty: &mut StyNode,
    local: &LocalName,
    changed: Option<&[style::LocalName]>,
    cache: &mut HintCache,
    lock: &SharedRwLock,
    url: &UrlExtraData,
    quirks: QuirksMode,
) -> (bool, bool) {
    let redo = |name: LocalName| changed.is_none_or(|c| c.iter().any(|n| n.0 == name));
    let svg = sty.ns == ns!(svg);
    let mut blocks_changed = (false, false);
    if changed.is_none_or(|c| c.iter().any(|n| hints::is_hint_attr(local, svg, &n.0))) {
        let (hints, cell_style) = cache.blocks(local, &sty.ns, &sty.attrs, lock, url);
        let differs = |old: &Option<Arc<_>>, new: &Option<Arc<_>>| match (old, new) {
            (Some(old), Some(new)) => !Arc::ptr_eq(old, new),
            (old, new) => old.is_some() != new.is_some(),
        };
        blocks_changed = (
            differs(&sty.hints, &hints),
            differs(&sty.cell_style, &cell_style),
        );
        sty.hints = hints;
        sty.cell_style = cell_style;
    }
    if redo(local_name!("id")) {
        sty.id = sty.attr(&local_name!("id")).map(Atom::from);
    }
    if redo(local_name!("class")) {
        let mut classes = std::mem::take(&mut sty.classes);
        classes.clear();
        if let Some(value) = sty.attr(&local_name!("class")) {
            classes.extend(value.split_ascii_whitespace().map(Atom::from));
        }
        sty.classes = classes;
    }
    if redo(local_name!("style")) {
        sty.style_attr = sty.attr(&local_name!("style")).map(|value| {
            let block = parse_style_attribute(
                &carry_unsupported(value),
                url,
                None,
                quirks,
                CssRuleType::Style,
            );
            Arc::new(lock.wrap(block))
        });
    }
    blocks_changed
}

#[inline]
pub(super) fn snapshot_attrs(attrs: &[(LocalName, String)]) -> Vec<(AttrIdentifier, AttrValue)> {
    attrs
        .iter()
        .map(|(name, value)| {
            let ident = AttrIdentifier {
                local_name: GenericAtomIdent(name.clone()),
                name: GenericAtomIdent(name.clone()),
                namespace: GenericAtomIdent(ns!()),
                prefix: None,
            };
            let value = if *name == local_name!("id") {
                AttrValue::Atom(Atom::from(value.as_str()))
            } else if *name == local_name!("class") {
                AttrValue::TokenList(
                    std::sync::OnceLock::from(value.clone()),
                    value.split_ascii_whitespace().map(Atom::from).collect(),
                )
            } else {
                AttrValue::String(value.clone())
            };
            (ident, value)
        })
        .collect()
}

#[inline]
pub(super) fn changed_attr_names(
    old: &[(LocalName, String)],
    new: &[(LocalName, String)],
) -> Vec<style::LocalName> {
    let mut names: Vec<style::LocalName> = Vec::new();
    for (name, value) in old {
        if !new.iter().any(|(n, v)| n == name && v == value) {
            names.push(GenericAtomIdent(name.clone()));
        }
    }
    for (name, value) in new {
        if !old.iter().any(|(n, v)| n == name && v == value) && !names.iter().any(|n| n.0 == *name)
        {
            names.push(GenericAtomIdent(name.clone()));
        }
    }
    names
}

pub(super) fn focus_within_set(store: &DocumentStore) -> Vec<NodeId> {
    let mut out = Vec::new();
    for id in store.selector_focus_ids() {
        let mut current = Some(id);
        while let Some(c) = current {
            out.push(c);
            current = store.node(c).ok().and_then(|n| n.parent);
        }
    }
    out
}

#[inline]
pub(super) fn element_state(
    store: &DocumentStore,
    id: NodeId,
    local: &LocalName,
    ns: &Namespace,
    attrs: &crate::node::AttributeList,
    focus_within: &[NodeId],
    form_cache: &forms::FormCache,
) -> ElementState {
    let mut state = ElementState::empty();
    if store.element_is_defined(id) {
        state |= ElementState::DEFINED;
    }
    let attr = |name: &str| attrs.get(name);
    // Focus applies in every namespace (a focused `<svg tabindex>` or `<math>`).
    if store.selector_focus_matches(id) {
        state |= ElementState::FOCUS;
    }
    // `:focus-visible`, as a state so focus changes invalidate it.
    if store.selector_focus_visible_matches(id) {
        state |= ElementState::FOCUSRING;
    }
    if focus_within.contains(&id) {
        state |= ElementState::FOCUS_WITHIN;
    }
    // `:active` is a state, so pressing and releasing restyle the active chain.
    if store.selector_active_matches(id) {
        state |= ElementState::ACTIVE;
    }
    if store.selector_hover_matches(id) {
        state |= ElementState::HOVER;
    }
    // `:target` is a state, so a fragment change restyles the old and new targets.
    if store.selector_target_matches(id) {
        state |= ElementState::URLTARGET;
    }
    if *ns != ns!(html) {
        return state;
    }
    state |= forms::form_states(store, id, local, form_cache);
    if matches!(&**local, "a" | "area") && attr("href").is_some() {
        state |= ElementState::UNVISITED;
    }
    if matches!(&**local, "details" | "dialog") && attr("open").is_some() {
        state |= ElementState::OPEN;
    }
    if !store.top_layer.is_empty() {
        if store.is_modal(id) {
            state |= ElementState::MODAL;
        }
        if store.is_popover_open(id) {
            state |= ElementState::POPOVER_OPEN;
        }
    }
    state
}
