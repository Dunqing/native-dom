//! Syncing the engine's per-element side table with the store, and slot assignment.

use crate::document::StyleChange;
use crate::stylo::dom::{
    selector_local_name, Entry, StyNode, ENTRY_IS_DOCUMENT, ENTRY_IS_SHADOW_ROOT, ENTRY_IS_TEXT,
};
use crate::stylo::forms;
use crate::stylo::state::{
    apply_attrs, changed_attr_names, derive_from_attrs, element_state, snapshot_attrs,
};
use crate::stylo::{is_connected, namespace, quirks_mode, StyleEngine, Synced};
use crate::{DocumentStore, ElementNamespace, NodeId, NodeKind};
use html5ever::{local_name, ns, LocalName};
use std::sync::atomic::Ordering;
use style::invalidation::element::restyle_hints::RestyleHint;
use style::selector_parser::ServoElementSnapshot;
use style::values::GenericAtomIdent;
use style::Atom;

impl StyleEngine {
    #[inline]
    pub(super) fn ensure_entry(&mut self, store: &DocumentStore, id: NodeId) {
        let index = id.index();
        if self.nodes.len() <= index {
            self.nodes.resize_with(index + 1, || None);
        }
        if self.nodes[index]
            .as_ref()
            .is_none_or(|e| e.id != id || e.el.is_some())
        {
            if let Some(old_id) = self.nodes[index].as_ref().map(|e| e.id) {
                self.unlink_entry_before_drop(old_id);
            }
            let kind_flags = match store.node(id).map(|n| &n.kind) {
                Ok(NodeKind::Text(_)) => ENTRY_IS_TEXT,
                Ok(NodeKind::Document) => ENTRY_IS_DOCUMENT,
                Ok(NodeKind::DocumentFragment) if store.shadow_host_of(id).is_some() => {
                    ENTRY_IS_SHADOW_ROOT
                }
                _ => 0,
            };
            self.nodes[index] = Some(Entry::new(id, &*self.shared, None, kind_flags));
            if let Ok(node) = store.node(id) {
                if let Some(parent) = node.parent {
                    self.relink_parents.push(parent);
                }
            }
            if kind_flags & (ENTRY_IS_DOCUMENT | ENTRY_IS_SHADOW_ROOT) != 0 {
                self.relink_parents.push(id);
            }
        }
    }

    /// Removes `id` from its parent/sibling linked list without touching its own children.
    pub(super) fn unlink_entry_from_siblings(&mut self, id: NodeId) {
        let Some(entry) = self.entry_mut(id) else {
            return;
        };
        let parent = entry.parent.take();
        let prev = entry.prev_sibling.take();
        let next = entry.next_sibling.take();
        if let Some(prev_id) = prev {
            if let Some(prev_entry) = self.entry_mut(prev_id) {
                prev_entry.next_sibling = next;
            }
        } else if let Some(parent_id) = parent {
            if let Some(parent_entry) = self.entry_mut(parent_id) {
                if parent_entry.first_child == Some(id) {
                    parent_entry.first_child = next;
                }
            }
        }
        if let Some(next_id) = next {
            if let Some(next_entry) = self.entry_mut(next_id) {
                next_entry.prev_sibling = prev;
            }
        } else if let Some(parent_id) = parent {
            if let Some(parent_entry) = self.entry_mut(parent_id) {
                if parent_entry.last_child == Some(id) {
                    parent_entry.last_child = prev;
                }
            }
        }
    }

    /// Detaches `id` from its parent, siblings, and children before dropping or replacing it.
    pub(super) fn unlink_entry_before_drop(&mut self, id: NodeId) {
        self.unlink_entry_from_siblings(id);
        let mut child = self.entry_mut(id).and_then(|e| {
            e.last_child = None;
            e.first_child.take()
        });
        while let Some(cid) = child {
            child = self.entry_mut(cid).and_then(|c| {
                if c.parent == Some(id) {
                    c.parent = None;
                }
                c.prev_sibling = None;
                c.next_sibling.take()
            });
        }
    }

    /// Refreshes cached `Entry` parent/child/sibling `NodeId`s for every parent recorded in
    /// `self.relink_parents` since the last flush.
    pub(super) fn refresh_entry_links(&mut self, store: &DocumentStore) {
        if self.relink_parents.is_empty() {
            return;
        }
        let mut parents = std::mem::take(&mut self.relink_parents);
        if parents.len() > 1 {
            parents.sort_unstable_by_key(|id| id.index());
            parents.dedup();
        }
        for parent_id in parents {
            if self.entry(parent_id).is_none() {
                continue;
            }
            let mut old = self.entry_mut(parent_id).and_then(|p| {
                p.last_child = None;
                p.first_child.take()
            });
            while let Some(cid) = old {
                old = self.entry_mut(cid).and_then(|c| {
                    if c.parent == Some(parent_id) {
                        c.parent = None;
                    }
                    c.prev_sibling = None;
                    c.next_sibling.take()
                });
            }

            let Ok(parent_node) = store.node(parent_id) else {
                continue;
            };
            let mut first: Option<NodeId> = None;
            let mut prev: Option<NodeId> = None;
            let mut child_id = parent_node.first_child;
            while let Some(cid) = child_id {
                let Ok(child_node) = store.node(cid) else {
                    break;
                };
                if let Some(old_parent) = self.entry(cid).map(|c| c.parent) {
                    if old_parent.is_some() && old_parent != Some(parent_id) {
                        self.unlink_entry_from_siblings(cid);
                    }
                    if let Some(child_entry) = self.entry_mut(cid) {
                        child_entry.parent = Some(parent_id);
                        child_entry.prev_sibling = prev;
                        child_entry.next_sibling = None;
                    }
                    if let Some(prev_id) = prev {
                        if let Some(prev_entry) = self.entry_mut(prev_id) {
                            prev_entry.next_sibling = Some(cid);
                        }
                    } else {
                        first = Some(cid);
                    }
                    prev = Some(cid);
                }
                child_id = child_node.next_sibling;
            }
            if let Some(parent_entry) = self.entry_mut(parent_id) {
                parent_entry.first_child = first;
                parent_entry.last_child = prev;
            }
        }
    }

    /// Debug invariant: verifies every connected synced Entry's cached neighbor IDs match the store.
    #[cfg(debug_assertions)]
    pub(super) fn debug_assert_links_match(&self, store: &DocumentStore) {
        let mut stack = vec![store.document_node()];
        while let Some(id) = stack.pop() {
            let Ok(node) = store.node(id) else {
                continue;
            };
            let Some(entry) = self.entry(id) else {
                continue;
            };
            let expected_parent = node.parent.filter(|&p| self.entry(p).is_some());
            debug_assert_eq!(entry.parent, expected_parent, "parent mismatch on {id:?}");

            let mut expected_children = Vec::new();
            let mut c = node.first_child;
            while let Some(cid) = c {
                if self.entry(cid).is_some() {
                    expected_children.push(cid);
                    stack.push(cid);
                }
                c = store.node(cid).ok().and_then(|n| n.next_sibling);
            }
            if let Some(sr) = store.shadow_root_of(id) {
                stack.push(sr);
            }
            let expected_first = expected_children.first().copied();
            let expected_last = expected_children.last().copied();
            debug_assert_eq!(
                entry.first_child, expected_first,
                "first_child mismatch on {id:?}"
            );
            debug_assert_eq!(
                entry.last_child, expected_last,
                "last_child mismatch on {id:?}"
            );
            for (i, &cid) in expected_children.iter().enumerate() {
                let c = self.entry(cid).expect("synced child entry");
                let exp_prev = i.checked_sub(1).map(|p| expected_children[p]);
                let exp_next = expected_children.get(i + 1).copied();
                debug_assert_eq!(c.prev_sibling, exp_prev);
                debug_assert_eq!(c.next_sibling, exp_next);
            }
        }
    }

    /// Syncs `root` and everything below it.
    pub(in crate::stylo) fn sync_subtree(
        &mut self,
        store: &DocumentStore,
        root: NodeId,
        focus_within: &[NodeId],
    ) {
        let mut stack = vec![root];
        while let Some(id) = stack.pop() {
            match self.sync_node(store, id, focus_within, true) {
                Some(synced) => {
                    if synced.affects_descendants {
                        self.restyle_subtree(store, id);
                    }
                    if synced.direction_changed {
                        self.restyle_for_direction_change(store, id);
                    }
                    let start = stack.len();
                    let mut child = store.node(id).ok().and_then(|n| n.first_child);
                    while let Some(c) = child {
                        stack.push(c);
                        child = store.node(c).ok().and_then(|n| n.next_sibling);
                    }
                    stack[start..].reverse();
                    if let Some(shadow_root) = store.shadow_root_of(id) {
                        stack.push(shadow_root);
                    }
                }
                None => {
                    self.ensure_entry(store, id);
                    if store.shadow_host_of(id).is_some() {
                        let mut child = store.node(id).ok().and_then(|n| n.first_child);
                        while let Some(c) = child {
                            stack.push(c);
                            child = store.node(c).ok().and_then(|n| n.next_sibling);
                        }
                    }
                }
            }
        }
    }

    /// Syncs one element's attributes, state and child list with the store, recording
    /// what Stylo needs to invalidate. Returns `None` for non-elements.
    pub(in crate::stylo) fn sync_node(
        &mut self,
        store: &DocumentStore,
        id: NodeId,
        focus_within: &[NodeId],
        children_dirty: bool,
    ) -> Option<Synced> {
        let node = store.node(id).ok()?;
        let NodeKind::Element(element) = &node.kind else {
            return None;
        };
        let index = id.index();
        if self.nodes.len() <= index {
            self.nodes.resize_with(index + 1, || None);
        }
        if self.synced_in.len() <= index {
            self.synced_in.resize(index + 1, 0);
        }
        self.synced_in[index] = self.flush_count;
        // Compare with the synced copy in place, and copy only what changed.
        let existing = match self.nodes[index].as_deref() {
            Some(Entry {
                id: existing,
                el: Some(sty),
                ..
            }) if *existing == id && same_name(store, id, element, sty) => Some(sty),
            _ => None,
        };
        let fresh = existing.is_none();
        let children_changed = match existing {
            None => true,
            Some(_) if !children_dirty => false,
            Some(sty) => {
                let mut synced = sty.children.iter();
                let mut child = node.first_child;
                let mut diff = false;
                while let Some(c) = child {
                    if synced.next() != Some(&c) {
                        diff = true;
                        break;
                    }
                    child = store.node(c).ok().and_then(|n| n.next_sibling);
                }
                diff || synced.next().is_some()
            }
        };
        let attrs_changed = existing.is_none_or(|sty| {
            sty.attrs.len() != element.attributes.len()
                || !sty
                    .attrs
                    .iter()
                    .zip(element.attributes.iter())
                    .all(|((a, av), (b, bv))| &**a == b && av == bv)
        });
        let custom_states_changed_any = existing.is_none_or(|sty| {
            let new = store.custom_states(id);
            sty.custom_states.len() != new.len()
                || !sty
                    .custom_states
                    .iter()
                    .zip(new)
                    .all(|(a, b)| &**a == b.as_str())
        });
        // The stored name, which form states and presentational hints go by; the synced
        // copy keeps the one selectors match by.
        let local = element.local_name.clone();
        let ns = namespace(element.namespace);
        let children: Vec<NodeId> = if children_changed {
            let mut children = Vec::new();
            let mut child = node.first_child;
            while let Some(c) = child {
                children.push(c);
                child = store.node(c).ok().and_then(|n| n.next_sibling);
            }
            children
        } else {
            Vec::new()
        };
        let empty = match existing {
            Some(sty) if !children_dirty => sty.empty_at_sync(),
            _ => is_empty(store, node),
        };
        // A value change keeps the names in order: update the synced copy in place
        // below instead of building a new list.
        let in_place = attrs_changed
            && existing.is_some_and(|sty| {
                sty.attrs.len() == element.attributes.len()
                    && sty
                        .attrs
                        .iter()
                        .zip(element.attributes.iter())
                        .all(|((a, _), (b, _))| &**a == b)
            });
        let attrs: Vec<(LocalName, String)> = if attrs_changed && !in_place {
            element
                .attributes
                .entries()
                .iter()
                .map(|attribute| (attribute.name.clone(), attribute.value.to_string()))
                .collect()
        } else {
            Vec::new()
        };
        if attrs_changed
            && !self.inline_may_animate
            && element.attributes.iter().any(|(n, v)| {
                n == "style" && crate::document::link_mirror::inline_style_may_animate(v)
            })
        {
            self.inline_may_animate = true;
        }
        let state = element_state(
            store,
            id,
            &local,
            &ns,
            &element.attributes,
            focus_within,
            &self.form_cache,
        );
        if ns == ns!(html)
            && (forms::has_dependent_state(&local)
                || forms::is_form_associated_custom_element(store, id, &local))
        {
            self.stateful.insert(id);
            if forms::groups_with_others(store, id, &local) {
                self.group_members_synced += 1;
            }
        }
        let mut affects_descendants = false;
        let mut direction_changed = false;
        let custom_states: Vec<Atom> = if custom_states_changed_any {
            store
                .custom_states(id)
                .iter()
                .map(|state| Atom::from(state.as_str()))
                .collect()
        } else {
            Vec::new()
        };
        let mut dirty = false;
        let mut added;
        let mut custom_states_changed = Vec::new();
        let mut empty_changed = false;
        // Existing children a child-list change moved in a way a selector sees.
        let mut restyle_children: Vec<NodeId> = Vec::new();
        // A child-list change took the narrower path (see below).
        let mut narrowed = false;
        if fresh {
            let selector_local = match selector_local_name(store, id, element) {
                name if name == &*local => local.clone(),
                name => LocalName::from(name),
            };
            let mut sty = StyNode::new(selector_local, ns);
            sty.containing_shadow = self.containing_shadow_of(store, node.parent);
            apply_attrs(
                &mut sty,
                &local,
                attrs,
                &mut self.hint_cache,
                &self.shared.lock,
                &self.url,
                quirks_mode(store),
            );
            sty.state = state;
            sty.custom_states = custom_states;
            sty.set_empty_at_sync(empty);
            added = children.clone();
            sty.children = children;
            sty.shadow_root = store.shadow_root_of(id);
            if let Some(old_id) = self.nodes[index].as_ref().map(|e| e.id) {
                self.unlink_entry_before_drop(old_id);
            }
            self.nodes[index] = Some(Entry::new(id, &*self.shared, Some(Box::new(sty)), 0));
            if let Some(parent) = node.parent {
                self.relink_parents.push(parent);
            }
            self.relink_parents.push(id);
            dirty = true;
        } else {
            let conservative_children = self.sheets_have_relative_selectors;
            let containing_shadow = self.containing_shadow_of(store, node.parent);
            let sty = self.nodes[index]
                .as_mut()
                .unwrap()
                .el
                .as_deref_mut()
                .unwrap();
            sty.containing_shadow = containing_shadow;
            let state_changed = sty.state != state;
            // An unstyled element (under `display: none`) can still match a `:has()`
            // argument, so it needs a snapshot when a sheet uses `:has()`.
            let changed = if !attrs_changed {
                Vec::new()
            } else if in_place {
                sty.attrs
                    .iter()
                    .zip(element.attributes.iter())
                    .filter(|((_, a), (_, b))| a != b)
                    .map(|((name, _), _)| GenericAtomIdent(name.clone()))
                    .collect()
            } else {
                changed_attr_names(&sty.attrs, &attrs)
            };
            let style_changed = changed.iter().any(|n| n.0 == local_name!("style"));
            affects_descendants = changed
                .iter()
                .any(|n| matches!(&*n.0, "lang" | "dir" | "contenteditable"));
            if changed.iter().any(|n| &*n.0 == "contenteditable") {
                self.shared.layout_changes.borrow_mut().note_subtree(id);
            }
            // An `<input type=tel>` is ltr whatever its ancestors' direction.
            let is_input =
                element.namespace == ElementNamespace::Html && &*element.local_name == "input";
            direction_changed = changed
                .iter()
                .any(|n| &*n.0 == "dir" || (is_input && &*n.0 == "type"));
            if (attrs_changed || state_changed) && (sty.is_styled() || conservative_children) {
                let named = |name: LocalName| changed.iter().any(|n| n.0 == name);
                let snapshot = ServoElementSnapshot {
                    state: Some(sty.state),
                    attrs: attrs_changed.then(|| snapshot_attrs(&sty.attrs)),
                    class_changed: named(local_name!("class")),
                    id_changed: named(local_name!("id")),
                    other_attributes_changed: changed
                        .iter()
                        .any(|n| n.0 != local_name!("class") && n.0 != local_name!("id")),
                    changed_attrs: changed.clone(),
                };
                self.snapshots
                    .insert(style::dom::OpaqueNode(index + 1), snapshot);
                sty.has_snapshot.store(true, Ordering::Relaxed);
                sty.snapshot_handled.store(false, Ordering::Relaxed);
                dirty = true;
            }
            if attrs_changed {
                if in_place {
                    for ((_, value), (_, new)) in
                        sty.attrs.iter_mut().zip(element.attributes.iter())
                    {
                        if value != new {
                            value.clear();
                            value.push_str(new);
                        }
                    }
                } else {
                    sty.attrs = attrs;
                }
                // Recompute only what the changed names reach: an unchanged hint block
                // keeps its `Arc`, so the element needs no restyle for it.
                let (hints_changed, cell_style_changed) = derive_from_attrs(
                    sty,
                    &local,
                    Some(&changed),
                    &mut self.hint_cache,
                    &self.shared.lock,
                    &self.url,
                    quirks_mode(store),
                );
                // Snapshots only drive selector invalidation; a new style attribute or
                // presentational hint block needs its own hint, as in Servo.
                if hints_changed {
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::RESTYLE_SELF);
                    }
                    dirty = true;
                }
                if cell_style_changed {
                    // The cells under this table cascade its padding.
                    affects_descendants = true;
                }
                if style_changed {
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::RESTYLE_STYLE_ATTRIBUTE);
                    }
                    dirty = true;
                }
            }
            sty.state = state;
            let shadow_root = store.shadow_root_of(id);
            let shadow_attached = sty.shadow_root != shadow_root;
            sty.shadow_root = shadow_root;
            if shadow_attached {
                if let Some(mut data) = sty.element_data_mut() {
                    data.hint.insert(RestyleHint::restyle_subtree());
                }
                sty.dirty_descendants.store(true, Ordering::Relaxed);
                dirty = true;
            }
            if custom_states_changed_any {
                if sty.is_styled() {
                    // Servo's snapshots do not record custom states, so restyle what
                    // `:state()` can reach outside `:has()`: the element, its
                    // descendants and its siblings (`:state(a) ~ b`, `:nth-child(of)`).
                    custom_states_changed = sty
                        .custom_states
                        .iter()
                        .filter(|s| !custom_states.contains(s))
                        .chain(
                            custom_states
                                .iter()
                                .filter(|s| !sty.custom_states.contains(s)),
                        )
                        .cloned()
                        .collect();
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::restyle_subtree());
                    }
                    dirty = true;
                }
                sty.custom_states = custom_states;
            }
            let flags = sty.selector_flags();
            // `:empty` flipped, through the child list or a child text's data (Gecko's
            // `RestyleManager::RestyleForEmptyChange`): the element and, for
            // `:empty + b`, its later siblings (below).
            let empty_flipped = sty.empty_at_sync() != empty;
            sty.set_empty_at_sync(empty);
            empty_changed = empty_flipped
                && flags.contains(selectors::matching::ElementSelectorFlags::HAS_EMPTY_SELECTOR);
            if children_changed {
                added = children
                    .iter()
                    .copied()
                    .filter(|c| !sty.children.contains(c))
                    .collect();
                // New children are styled because they have no data. Existing children
                // only need restyling when a selector depends on sibling position or
                // emptiness, which Stylo records as selector flags on this element.
                // `:has()` subjects the change affects are invalidated at flush time
                // (`invalidate_relative_selectors_for_child_lists`).
                use selectors::matching::ElementSelectorFlags as Flags;
                if empty_changed
                    || flags.intersects(
                        Flags::HAS_SLOW_SELECTOR
                            | Flags::HAS_SLOW_SELECTOR_NTH_OF
                            | Flags::MAY_HAVE_TREE_COUNTING_FUNCTION
                            | Flags::ANCHORS_RELATIVE_SELECTOR
                            | Flags::ANCHORS_RELATIVE_SELECTOR_NON_SUBJECT
                            | Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_ANCESTOR_SIBLING,
                    )
                {
                    // `:empty` flipped, `:nth-last-*()`, `:nth-child(of S)` or
                    // `sibling-count()`: the whole container, as Gecko's
                    // `RestyleForEmptyChange` and `RestyleWholeContainer` do.
                    // A container a `:has()` anchors or searches keeps that too. Its
                    // subtree hint stops Stylo's `:has()` insertion invalidation from
                    // walking the anchor's descendants again for each inserted child
                    // (WPT `has-complexity.html`: 25,000 appends took 55 s without it,
                    // 0.12 s with it), and restyles an anchor whose `:has(div + .a)`
                    // Stylo's invalidation misses for a type-only compound (WPT
                    // `has-non-identifying-compound-insertion.html`).
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::restyle_subtree());
                    }
                } else {
                    narrowed = !flags.is_empty();
                    // Only the children whose position a selector can see changed, as
                    // Gecko's `RestyleForInsertOrChange`, `RestyleForAppend` and
                    // `ContentRemoved` restyle them. Restyling the whole container for
                    // any flag made each insertion restyle every earlier sibling's
                    // subtree under a `:first-child` rule: 1,000 appended rows, each
                    // read after its append, took 2.0 s against 0.16 s now and without
                    // the rule (docs/design/incremental-restyle.md).
                    let is_element = |c: NodeId| {
                        store
                            .node(c)
                            .is_ok_and(|n| matches!(n.kind, NodeKind::Element(_)))
                    };
                    if flags.contains(Flags::HAS_SLOW_SELECTOR_LATER_SIBLINGS) {
                        // Sibling combinators and `:nth-child()`: the children after
                        // the first position that differs, text included as in Gecko.
                        // An append changes no earlier position.
                        let same = sty
                            .children
                            .iter()
                            .zip(&children)
                            .take_while(|(a, b)| a == b)
                            .count();
                        restyle_children
                            .extend(children[same..].iter().copied().filter(|&c| is_element(c)));
                    }
                    if flags.contains(Flags::HAS_EDGE_CHILD_SELECTOR) {
                        // `:first-child`, `:last-child`, `:only-child`: the old and new
                        // first and last element children, when they changed.
                        // A freed old child counts as an element, so it can't hide a
                        // change of edge.
                        let was_element = |c: NodeId| {
                            store
                                .node(c)
                                .map_or(true, |n| matches!(n.kind, NodeKind::Element(_)))
                        };
                        let old_first = sty.children.iter().copied().find(|&c| was_element(c));
                        let old_last = sty.children.iter().copied().rfind(|&c| was_element(c));
                        let new_first = children.iter().copied().find(|&c| is_element(c));
                        let new_last = children.iter().copied().rfind(|&c| is_element(c));
                        let still_child =
                            |c: NodeId| store.node(c).is_ok_and(|n| n.parent == Some(id));
                        for (old, new) in [(old_first, new_first), (old_last, new_last)] {
                            if old != new {
                                restyle_children.extend(new);
                                restyle_children.extend(old.filter(|&c| still_child(c)));
                            }
                        }
                    }
                }
                let old = std::mem::replace(&mut sty.children, children);
                self.left_children.extend(
                    old.iter()
                        .copied()
                        .filter(|c| store.node(*c).is_ok_and(|n| n.parent != Some(id))),
                );
                if !self.stateful.is_empty() {
                    // Children that left, for `forget_removed_stateful`.
                    self.removed_children
                        .extend(old.iter().copied().filter(|c| {
                            store.node(*c).is_ok_and(|n| {
                                n.parent != Some(id) && matches!(n.kind, NodeKind::Element(_))
                            })
                        }));
                }
                // An unstyled parent (inside `display: none`) can still hold a
                // `:has()` argument.
                if conservative_children {
                    self.child_lists.push((id, old));
                }
                sty.dirty_descendants.store(true, Ordering::Relaxed);
                dirty = true;
            } else {
                added = Vec::new();
                if empty_flipped {
                    // A child text's data changed between empty and not, with the same
                    // child list.
                    if empty_changed {
                        if let Some(mut data) = sty.element_data_mut() {
                            data.hint.insert(RestyleHint::restyle_subtree());
                        }
                        sty.dirty_descendants.store(true, Ordering::Relaxed);
                        dirty = true;
                    }
                    if conservative_children {
                        // `:has(:empty)`: the list compares equal, which leaves only the
                        // `:empty` invalidation of the tree-structural pass.
                        self.child_lists.push((id, sty.children.clone()));
                    }
                }
            }
            if shadow_attached {
                added.extend(shadow_root);
            }
        }
        if narrowed && self.sheets_have_relative_selectors {
            // Children a sibling-direction `:has()` anchors or searches
            // (`.x:has(~ div + .a)`) keep the whole-container restyle: Stylo's insertion
            // invalidation misses a type-only compound there, as it does for a parent
            // anchor (above), and the restyle also reaches the anchor's later siblings
            // (`.x:has(~ div + .a) ~ .y`) (t914). Stylo flags both the anchor and the
            // siblings it searched, and copies the flag to an element inserted after a
            // flagged sibling, so items anchoring a descendant `:has()` (`.row:has(b)`)
            // lose the narrower path once one is inserted: 1,000 appended rows under
            // `.row:first-child` and `.row:has(b)` take 3.0 s again, as on main.
            use selectors::matching::ElementSelectorFlags as Flags;
            let mut child = node.first_child;
            while let Some(c) = child {
                if self.sty(c).is_some_and(|sty| {
                    sty.selector_flags()
                        .contains(Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_SIBLING)
                }) {
                    self.restyle_subtree(store, id);
                    restyle_children.clear();
                    break;
                }
                child = store.node(c).ok().and_then(|n| n.next_sibling);
            }
        }
        for c in restyle_children {
            // New children have no styles yet.
            if self.has_styles(c) {
                self.restyle_subtree(store, c);
            }
        }
        if empty_changed {
            // `:empty + b`, `:empty ~ b`: the later siblings, when the parent's children
            // were matched with sibling combinators. Stylo keeps no flags for a shadow
            // root's children (their parent isn't an element), so those siblings are
            // always restyled.
            let later = node
                .parent
                .is_some_and(|p| match self.styled_element_mut(p) {
                    Some(p) => p.selector_flags().contains(
                        selectors::matching::ElementSelectorFlags::HAS_SLOW_SELECTOR_LATER_SIBLINGS,
                    ),
                    None => store.shadow_host_of(p).is_some(),
                });
            if later {
                let mut sibling = node.next_sibling;
                while let Some(s) = sibling {
                    let Ok(next) = store.node(s) else { break };
                    if matches!(next.kind, NodeKind::Element(_)) {
                        self.restyle_subtree(store, s);
                    }
                    sibling = next.next_sibling;
                }
            }
        }
        if !custom_states_changed.is_empty() {
            if let Some(parent) = node.parent.and_then(|p| self.styled_element_mut(p)) {
                if let Some(mut data) = parent.element_data_mut() {
                    data.hint.insert(RestyleHint::restyle_subtree());
                }
                parent.dirty_descendants.store(true, Ordering::Relaxed);
            }
            if self.sheets_have_relative_selectors {
                self.custom_states_changed.push((id, custom_states_changed));
            }
        }
        if dirty {
            self.sync_changes += 1;
            if let Some(changed) = &mut self.verify_changed {
                changed.push(id);
            }
            self.mark_ancestors_dirty(store, id);
        }
        if children_changed && !fresh {
            self.relink_parents.push(id);
        }
        for &c in &added {
            if !matches!(store.node(c).map(|n| &n.kind), Ok(NodeKind::Element(_))) {
                self.ensure_entry(store, c);
            } else if self.has_styles(c) {
                // A child styled somewhere else (moved here, or removed and inserted
                // again after a flush) is styled as new, as Chromium does.
                self.forget_styles(store, c);
            }
        }
        Some(Synced {
            added,
            affects_descendants,
            direction_changed,
        })
    }

    /// Whether `id`'s attributes changed since its last sync in a way that can change
    /// form states: in anything but `class`, `style`, `data-*` and `aria-*`. True when
    /// `id` has no synced copy to compare with.
    pub(super) fn form_attributes_changed(&self, store: &DocumentStore, id: NodeId) -> bool {
        let Ok(node) = store.node(id) else {
            return false;
        };
        let NodeKind::Element(element) = &node.kind else {
            return false;
        };
        let Some(sty) = self
            .sty(id)
            .filter(|sty| same_name(store, id, element, sty))
        else {
            return true;
        };
        let relevant = |name: &str| {
            !matches!(name, "class" | "style")
                && !name.starts_with("data-")
                && !name.starts_with("aria-")
        };
        element.attributes.iter().any(|(name, value)| {
            relevant(name)
                && sty
                    .attrs
                    .iter()
                    .find(|(n, _)| &**n == name)
                    .is_none_or(|(_, v)| v != value)
        }) || sty
            .attrs
            .iter()
            .any(|(name, _)| relevant(name) && element.attributes.get(name).is_none())
    }

    /// Forgets the stateful elements in the subtrees `removed_children` names that are
    /// still disconnected, and returns whether one could change other elements' form
    /// states by leaving (`forms::groups_with_others`). A walk longer than `stateful`
    /// stops, and checks each stateful element's connection instead.
    pub(super) fn forget_removed_stateful(&mut self, store: &DocumentStore) -> bool {
        let removed = std::mem::take(&mut self.removed_children);
        let mut budget = self.stateful.len();
        let mut left = false;
        let mut stack = Vec::new();
        'walk: for root in removed {
            if is_connected(store, root) {
                // Moved: the sync of its new parent found it.
                continue;
            }
            stack.push(root);
            while let Some(id) = stack.pop() {
                let Some(next) = budget.checked_sub(1) else {
                    stack.clear();
                    let before = self.stateful.len();
                    self.stateful.retain(|id| is_connected(store, *id));
                    // Which of the forgotten ones grouped with others is unknown here.
                    left |= self.stateful.len() != before;
                    break 'walk;
                };
                budget = next;
                let Ok(node) = store.node(id) else { continue };
                if let NodeKind::Element(element) = &node.kind {
                    if self.stateful.remove(&id)
                        && forms::groups_with_others(store, id, &element.local_name)
                    {
                        left = true;
                    }
                }
                let mut child = node.first_child;
                while let Some(c) = child {
                    stack.push(c);
                    child = store.node(c).ok().and_then(|n| n.next_sibling);
                }
                stack.extend(store.shadow_root_of(id));
            }
        }
        left
    }

    /// Drops the entries of the trees in `left_children` that are still out of the
    /// document at the end of the flush that saw them leave, which no longer needs them
    /// (`:has()` invalidation compares the old child lists before the traversal). The
    /// runtime reads no styles of disconnected elements, and Chromium drops a removed
    /// element's computed style too; without this, the styles, attributes and parsed
    /// `style` attributes of removed elements that script still holds stayed until the
    /// nodes were freed. A tree inserted again syncs and styles as new, as after
    /// `forget_styles`.
    pub(in crate::stylo) fn forget_left_trees(&mut self, store: &DocumentStore) {
        let mut roots = std::mem::take(&mut self.left_children);
        let mut stack = Vec::new();
        while let Some(root) = roots.pop() {
            if store.node(root).is_err() || is_connected(store, root) {
                continue;
            }
            // Its animation sets and marks go as when a styled tree is inserted again.
            self.forget_styles(store, root);
            stack.push(root);
            while let Some(id) = stack.pop() {
                let Ok(node) = store.node(id) else { continue };
                let index = id.index();
                if self.entry(id).is_some() {
                    // A child removed while this element was out of the document,
                    // which no flush synced, left with no entry recording it.
                    self.unlink_entry_before_drop(id);
                    if let Some(old) = self.nodes[index].take() {
                        if let Some(sty) = old.el {
                            roots.extend(
                                sty.children
                                    .iter()
                                    .copied()
                                    .filter(|c| store.node(*c).is_ok_and(|n| n.parent != Some(id))),
                            );
                        }
                    }
                }
                if let Some(synced) = self.synced_in.get_mut(index) {
                    *synced = 0;
                }
                let mut child = node.first_child;
                while let Some(c) = child {
                    stack.push(c);
                    child = store.node(c).ok().and_then(|n| n.next_sibling);
                }
                stack.extend(store.shadow_root_of(id));
            }
        }
    }

    /// Whether `id` is an element with styles.
    fn has_styles(&self, id: NodeId) -> bool {
        self.sty(id).is_some_and(|sty| sty.element_data().is_some())
    }

    /// Drops the styles, selector flags and CSS animations of `root`'s flat subtree, so
    /// the next traversal styles it as new: it then inherits from and matches in its new
    /// place, nothing transitions from its old style and its animations start again.
    /// The dropped CSS animations and transitions fire their cancel events, as
    /// Chromium's do when the element leaves the document; script (Web) animations keep
    /// running.
    pub(in crate::stylo) fn forget_styles(&mut self, store: &DocumentStore, root: NodeId) {
        let animated = !self.animations.sets.read().is_empty();
        let mut keys = rustc_hash::FxHashMap::default();
        let mut stack = vec![root];
        while let Some(id) = stack.pop() {
            let Ok(node) = store.node(id) else { continue };
            if let Some(Entry {
                id: entry,
                el: Some(sty),
                ..
            }) = self
                .nodes
                .get_mut(id.index())
                .and_then(|e| e.as_deref_mut())
            {
                if *entry == id {
                    *sty.data.get_mut() = None;
                    *sty.selector_flags.get_mut() &= crate::stylo::dom::EMPTY_AT_SYNC;
                    if std::mem::take(sty.may_have_animations.get_mut()) && animated {
                        keys.insert(style::dom::OpaqueNode(id.index() + 1), id);
                    }
                }
            }
            let mut child = node.first_child;
            while let Some(c) = child {
                stack.push(c);
                child = store.node(c).ok().and_then(|n| n.next_sibling);
            }
            stack.extend(store.shadow_root_of(id));
        }
        if keys.is_empty() {
            return;
        }
        use crate::stylo::{AnimationEvent, AnimationEventKind};
        use style::animation::AnimationState;
        let now = self.now;
        let pending_events = &mut self.animation_events;
        let mut stepped = self.frame_events.as_mut();
        let deferred = &mut self.next_frame_events;
        let marks = &mut self.marks;
        let mut events = Vec::new();
        self.animations.sets.write().retain(|key, set| {
            let Some(&target) = keys.get(&key.node) else {
                return true;
            };
            // The set's animations start again as new ones; an ended one, held at its
            // end, leaves silently.
            let ended = marks.forget(key);
            let mut event = |kind, name: String, elapsed: f64| {
                events.push(AnimationEvent {
                    kind,
                    target,
                    name,
                    elapsed,
                    pseudo: key.pseudo_element,
                })
            };
            let live = |state: &AnimationState| {
                !matches!(state, AnimationState::Finished | AnimationState::Canceled)
            };
            for transition in set.transitions.iter().filter(|t| live(&t.state)) {
                let name = super::animation::transition_name(transition);
                let elapsed = super::animation::transition_cancel_elapsed(transition, now);
                event(AnimationEventKind::TransitionCancel, name, elapsed);
            }
            for animation in set.animations.iter().filter(|a| live(&a.state)) {
                if ended.contains(&animation.name) {
                    continue;
                }
                let pseudo = &key.pseudo_element;
                let pending = [
                    Some(&mut *pending_events),
                    stepped.as_deref_mut(),
                    Some(&mut *deferred),
                ];
                if super::animation::take_queued_start(pending, target, pseudo, &animation.name) {
                    continue;
                }
                if animation.state == AnimationState::Pending {
                    continue;
                }
                event(
                    AnimationEventKind::AnimationCancel,
                    animation.name.to_string(),
                    0.0,
                );
            }
            false
        });
        self.animation_events.extend(events);
    }

    /// The shadow root containing a node whose DOM parent is `parent`, from the
    /// parent's synced entry (parents sync before their children).
    fn containing_shadow_of(
        &self,
        store: &DocumentStore,
        parent: Option<NodeId>,
    ) -> Option<NodeId> {
        let parent = parent?;
        if store.shadow_host_of(parent).is_some() {
            return Some(parent);
        }
        self.sty(parent).and_then(|sty| sty.containing_shadow)
    }

    /// The parent in the flat tree Stylo traverses: a slotted node's slot, a shadow
    /// root's host, otherwise the DOM parent.
    #[inline]
    pub(in crate::stylo) fn flat_parent(
        &self,
        store: &DocumentStore,
        id: NodeId,
    ) -> Option<NodeId> {
        if let Some(slot) = self.shadow.assigned.get(&id) {
            return Some(*slot);
        }
        let parent = store.node(id).ok()?.parent?;
        Some(store.shadow_host_of(parent).unwrap_or(parent))
    }

    #[inline]
    pub(in crate::stylo) fn mark_ancestors_dirty(&self, store: &DocumentStore, id: NodeId) {
        let mut parent = self.flat_parent(store, id);
        while let Some(p) = parent {
            if let Some(sty) = self.sty(p) {
                sty.dirty_descendants.store(true, Ordering::Relaxed);
            }
            parent = self.flat_parent(store, p);
        }
    }

    /// Marks the element `id` (a live entry's) to restyle itself.
    #[inline]
    pub(in crate::stylo) fn restyle_self(&self, store: &DocumentStore, id: NodeId) {
        let el = self
            .nodes
            .get(id.index())
            .and_then(|e| e.as_deref()?.el.as_deref());
        if let Some(mut data) = el.and_then(|sty| sty.element_data_mut()) {
            data.hint.insert(RestyleHint::RESTYLE_SELF);
        }
        self.mark_ancestors_dirty(store, id);
    }

    #[inline]
    /// `id`'s directionality changed, and its descendants' with it. `:dir()` reaches
    /// Stylo as a custom state (`stylo/dir.rs`) that no snapshot records, so restyle
    /// what can test it: the element's subtree, its siblings (`:dir(rtl) ~ b`,
    /// `:nth-child(of :dir(rtl))`) through its parent's, and, when a sheet uses
    /// `:has()`, the document, whose `:has()` subjects may test any of them. A
    /// direction change is rare, so this doesn't track which sheets use `:dir()`.
    pub(in crate::stylo) fn restyle_for_direction_change(&self, store: &DocumentStore, id: NodeId) {
        if self.sheets_have_relative_selectors {
            self.restyle_subtree(store, store.document_element());
            return;
        }
        let parent = store.node(id).ok().and_then(|node| node.parent);
        let parent = match parent.and_then(|p| store.node(p).ok().map(|node| (p, node))) {
            Some((p, node)) if matches!(node.kind, NodeKind::Element(_)) => p,
            // A shadow root's child: its siblings are restyled with the host's tree.
            Some((p, _)) => store.shadow_host_of(p).unwrap_or(id),
            None => id,
        };
        self.restyle_subtree(store, parent);
    }

    pub(in crate::stylo) fn restyle_subtree(&self, store: &DocumentStore, id: NodeId) {
        if let Some(sty) = self.sty(id) {
            if let Some(mut data) = sty.element_data_mut() {
                data.hint.insert(RestyleHint::restyle_subtree());
            }
            sty.dirty_descendants.store(true, Ordering::Relaxed);
        }
        self.mark_ancestors_dirty(store, id);
    }

    /// Whether this flush's changes can change slot assignment: a host's or shadow tree's
    /// child list (attaching a shadow root counts as the host's), any `slot` or `name`
    /// attribute (the style log doesn't name attributes), or a host connected or
    /// disconnected. Other changes
    /// keep last flush's assignment, which `assign_slots` would rebuild walking every
    /// shadow tree.
    pub(super) fn slots_may_have_changed(
        &mut self,
        store: &DocumentStore,
        changes: &[StyleChange],
        full: bool,
    ) -> bool {
        if store.shadow_hosts().next().is_none() {
            // Nothing to assign; an assignment from before (hosts freed) stays harmless
            // until a host exists again, which a child list change then signals.
            return !self.shadow.assigned.is_empty() || !self.shadow.slots.is_empty();
        }
        if full || store.slot_attribute_changes() != self.shadow_slot_attributes {
            return true;
        }
        let mut light_tree_changed = false;
        for change in changes {
            match *change {
                StyleChange::Children(parent) => {
                    if store.shadow_root_of(parent).is_some() || in_shadow_tree(store, parent) {
                        return true;
                    }
                    light_tree_changed = true;
                }
                // `slot` and `name` attributes are checked above.
                StyleChange::Attributes(_)
                | StyleChange::State(_)
                | StyleChange::FormState(_)
                | StyleChange::Control(_) => {}
            }
        }
        light_tree_changed && self.connected_hosts(store) != self.shadow_connected_hosts
    }

    /// The connected shadow hosts as a count and a wrapping sum of their hashed ids.
    pub(super) fn connected_hosts(&self, store: &DocumentStore) -> (usize, u64) {
        let mut count = 0;
        let mut sum = 0u64;
        for (host, _) in store.shadow_hosts() {
            if is_connected(store, host) {
                count += 1;
                let mut hasher = rustc_hash::FxHasher::default();
                std::hash::Hash::hash(&host, &mut hasher);
                sum = sum.wrapping_add(std::hash::Hasher::finish(&hasher));
            }
        }
        (count, sum)
    }

    /// Assigns each host's children to its shadow tree's slots by name, and returns the
    /// nodes whose slot changed and the slots whose nodes changed, for the caller to
    /// restyle once the sync is done. Manual slot assignment is not supported.
    pub(super) fn assign_slots(&mut self, store: &DocumentStore) -> Vec<NodeId> {
        self.stats.slot_assignments += 1;
        let mut assigned = rustc_hash::FxHashMap::default();
        let mut slots: rustc_hash::FxHashMap<NodeId, Vec<NodeId>> =
            rustc_hash::FxHashMap::default();
        for (host, root) in store.shadow_hosts() {
            if !is_connected(store, host) {
                continue;
            }
            // Slots of this shadow tree in tree order (not descending into nested trees,
            // which are separate fragments), first slot per name.
            let mut by_name: Vec<(&str, NodeId)> = Vec::new();
            let mut stack = vec![root];
            while let Some(id) = stack.pop() {
                let Ok(node) = store.node(id) else { continue };
                if let NodeKind::Element(element) = &node.kind {
                    if element.namespace == ElementNamespace::Html
                        && element.local_name == html5ever::local_name!("slot")
                    {
                        let name = element.attributes.get("name").unwrap_or("");
                        if !by_name.iter().any(|(n, _)| *n == name) {
                            by_name.push((name, id));
                        }
                        slots.entry(id).or_default();
                    }
                }
                let start = stack.len();
                let mut child = node.first_child;
                while let Some(c) = child {
                    stack.push(c);
                    child = store.node(c).ok().and_then(|n| n.next_sibling);
                }
                stack[start..].reverse();
            }
            let mut child = store.node(host).ok().and_then(|n| n.first_child);
            while let Some(c) = child {
                let node = store.node(c).unwrap();
                let name = match &node.kind {
                    NodeKind::Element(element) => {
                        Some(element.attributes.get("slot").unwrap_or(""))
                    }
                    NodeKind::Text(_) => Some(""),
                    _ => None,
                };
                if let Some(slot) = name.and_then(|name| {
                    by_name
                        .iter()
                        .find(|(n, _)| *n == name)
                        .map(|(_, slot)| *slot)
                }) {
                    assigned.insert(c, slot);
                    slots.entry(slot).or_default().push(c);
                }
                child = node.next_sibling;
            }
        }
        let mut moved: Vec<NodeId> = Vec::new();
        for (node, slot) in &assigned {
            if self.shadow.assigned.get(node) != Some(slot) {
                moved.push(*node);
            }
        }
        for node in self.shadow.assigned.keys() {
            if !assigned.contains_key(node) {
                moved.push(*node);
            }
        }
        let changed_slots: Vec<NodeId> = slots
            .iter()
            .filter(|(slot, nodes)| self.shadow.slots.get(slot) != Some(nodes))
            .map(|(slot, _)| *slot)
            .collect();
        self.shadow.assigned = assigned;
        self.shadow.slots = slots;
        self.shadow_connected_hosts = self.connected_hosts(store);
        self.shadow_slot_attributes = store.slot_attribute_changes();
        moved.extend(changed_slots);
        moved
    }
}

/// Whether `id` is in a shadow tree (its root is a shadow root).
fn in_shadow_tree(store: &DocumentStore, id: NodeId) -> bool {
    let mut root = id;
    while let Some(parent) = store.node(root).ok().and_then(|node| node.parent) {
        root = parent;
    }
    store.shadow_host_of(root).is_some()
}

/// Whether `node` has no element children and no child text with data, which `:empty`
/// tests (`dom.rs`).
fn is_empty(store: &DocumentStore, node: &crate::NodeData) -> bool {
    let mut child = node.first_child;
    while let Some(id) = child {
        let Ok(node) = store.node(id) else { break };
        match &node.kind {
            NodeKind::Element(_) => return false,
            NodeKind::Text(text) if !text.is_empty() => return false,
            _ => {}
        }
        child = node.next_sibling;
    }
    true
}

/// Whether `sty` is the synced copy of `element` (node `id`) by name: it keeps the name
/// selectors match by, which is the stored one unless the element was created with other
/// letters.
#[inline]
fn same_name(
    store: &DocumentStore,
    id: NodeId,
    element: &crate::ElementData,
    sty: &StyNode,
) -> bool {
    sty.local == element.local_name || *sty.local == *selector_local_name(store, id, element)
}
