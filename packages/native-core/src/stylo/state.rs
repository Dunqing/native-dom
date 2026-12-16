//! Element inputs Stylo's snapshots compare: attribute snapshots, element state and
//! focus-within.

use crate::stylo::carry_unsupported;
use crate::stylo::dom::StyNode;
use crate::stylo::forms;
use crate::stylo::hints::{self, HintCache};
use crate::{DocumentStore, NodeId};
use html5ever::{local_name, ns, LocalName, Namespace};
use rustc_hash::FxHashMap;
use selectors::matching::QuirksMode;
use std::cell::RefCell;
use style::attr::{AttrIdentifier, AttrValue};
use style::properties::declaration_block::{parse_style_attribute, PropertyDeclarationBlock};
use style::servo_arc::Arc;
use style::shared_lock::SharedRwLock;
use style::stylesheets::{CssRuleType, UrlExtraData};
use style::values::GenericAtomIdent;
use style::Atom;
use stylo_dom::ElementState;

/// Declaration blocks an inline `CSSStyleDeclaration` already parsed, keyed by element,
/// with the `style` text written for them (`StyloDeclarations::write_style_attribute`).
/// The next sync of the element takes its block instead of parsing that text again: on
/// tldraw-ui, serializing a detached element's style at insertion and parsing it again
/// cost 0.57 s of 17.62 s (t729, 1cef0d0). An entry counts only while the attribute
/// still holds its text, so any other write to `style` invalidates it.
#[derive(Default)]
pub(crate) struct ParsedInlineStyles {
    blocks: RefCell<FxHashMap<NodeId, (String, PropertyDeclarationBlock)>>,
}

/// A copy of a store starts without offered blocks; its syncs parse the text.
impl Clone for ParsedInlineStyles {
    fn clone(&self) -> Self {
        Self::default()
    }
}

impl std::fmt::Debug for ParsedInlineStyles {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ParsedInlineStyles")
            .field("len", &self.blocks.borrow().len())
            .finish()
    }
}

impl ParsedInlineStyles {
    /// Entries kept at most, for a document whose styles aren't flushed: each flush drops
    /// the entries it didn't take.
    const LIMIT: usize = 4096;

    /// Offers `block`, parsed from `text`, for `id`'s next sync. A block whose text has a
    /// URL or an escape isn't kept: the CSSOM parses with an `about:blank` base, and the
    /// attribute resolves URLs against the document's.
    pub(crate) fn offer(
        &self,
        id: NodeId,
        text: String,
        block: impl FnOnce() -> PropertyDeclarationBlock,
    ) {
        let mut blocks = self.blocks.borrow_mut();
        if blocks.len() >= Self::LIMIT && !blocks.contains_key(&id) {
            return;
        }
        if text.contains('\\')
            || contains_ignore_ascii_case(&text, b"url(")
            || contains_ignore_ascii_case(&text, b"image-set(")
        {
            blocks.remove(&id);
            return;
        }
        blocks.insert(id, (text, block()));
    }

    /// `id`'s offered block when its `style` attribute still holds the text it came from.
    pub(super) fn take(&self, id: NodeId, text: Option<&str>) -> Option<PropertyDeclarationBlock> {
        let mut blocks = self.blocks.borrow_mut();
        if blocks.is_empty() {
            return None;
        }
        let (offered, block) = blocks.remove(&id)?;
        (Some(offered.as_str()) == text).then_some(block)
    }

    pub(super) fn clear(&self) {
        let mut blocks = self.blocks.borrow_mut();
        if !blocks.is_empty() {
            blocks.clear();
        }
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        let blocks = self.blocks.get_mut();
        if !blocks.is_empty() {
            blocks.remove(&id);
        }
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.blocks.borrow().len()
    }
}

fn contains_ignore_ascii_case(text: &str, needle: &[u8]) -> bool {
    text.as_bytes()
        .windows(needle.len())
        .any(|window| window.eq_ignore_ascii_case(needle))
}

#[inline]
pub(super) fn apply_attrs(
    sty: &mut StyNode,
    attrs: Vec<(LocalName, String)>,
    style_block: Option<PropertyDeclarationBlock>,
    cache: &mut HintCache,
    lock: &SharedRwLock,
    url: &UrlExtraData,
    quirks: QuirksMode,
) {
    sty.attrs = attrs;
    derive_from_attrs(sty, None, style_block, cache, lock, url, quirks);
}

/// Recomputes what the engine derives from the synced attributes when `changed` names
/// them (all of them for `None`): the presentational hints, the id, the classes and the
/// parsed `style` attribute, which is `style_block` when one was offered for the current
/// text (`ParsedInlineStyles`). Returns whether the element's own hint block and the block
/// a table gives its cells changed.
#[inline]
pub(super) fn derive_from_attrs(
    sty: &mut StyNode,
    changed: Option<&[style::LocalName]>,
    style_block: Option<PropertyDeclarationBlock>,
    cache: &mut HintCache,
    lock: &SharedRwLock,
    url: &UrlExtraData,
    quirks: QuirksMode,
) -> (bool, bool) {
    let redo = |name: LocalName| changed.is_none_or(|c| c.iter().any(|n| n.0 == name));
    let svg = sty.ns == ns!(svg);
    let mut blocks_changed = (false, false);
    if changed.is_none_or(|c| c.iter().any(|n| hints::is_hint_attr(&sty.local, svg, &n.0))) {
        let (hints, cell_style) = cache.blocks(&sty.local, &sty.ns, &sty.attrs, lock, url);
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
            let block = style_block.unwrap_or_else(|| {
                parse_style_attribute(
                    &carry_unsupported(value),
                    url,
                    None,
                    quirks,
                    CssRuleType::Style,
                )
            });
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
