//! `:has()` invalidation for attribute, child-list and custom-state changes.

use crate::stylo::dom;
use crate::stylo::dom::StyNode;
use crate::stylo::StyleEngine;
use crate::{DocumentStore, NodeId};
use style::attr::AttrValue;
use style::context::QuirksMode;
use style::dom::{TElement, TNode};
use style::values::AtomIdent;
use style::Atom;
use stylo_dom::ElementState;

impl StyleEngine {
    /// Invalidates the subjects of `:has()` selectors whose arguments the changes recorded
    /// in snapshots may affect (an attribute on a descendant, say). Stylo's snapshot
    /// invalidation covers an element's own selectors, descendants and siblings; relative
    /// selectors are the embedder's to invalidate, as Gecko does.
    pub(super) fn invalidate_relative_selectors(&self) {
        use style::invalidation::element::invalidator::SiblingTraversalMap;
        use style::invalidation::element::relative_selector::RelativeSelectorInvalidator;
        let quirks_mode = self.stylist.quirks_mode();
        let snapshots =
            style::invalidation::element::element_wrapper::Snapshots::new(&self.snapshots);
        for opaque in self.snapshots.keys() {
            let Some(Some(entry)) = self.nodes.get(opaque.0 - 1).map(|e| e.as_deref()) else {
                continue;
            };
            if entry.el.is_none() {
                continue;
            }
            let element = dom::SN(entry);
            let Some(snapshot) = self.snapshots.get(&element) else {
                continue;
            };
            let invalidator = RelativeSelectorInvalidator {
                element,
                quirks_mode,
                snapshots: Some(&snapshots),
                invalidated: dom::relative_selector_invalidated,
                sibling_traversal_map: SiblingTraversalMap::default(),
            };
            invalidator.invalidate_relative_selectors_for_this(
                &self.stylist,
                |element, scope, data, quirks_mode, collector| {
                    let map = data.relative_selector_invalidation_map();
                    for name in &snapshot.changed_attrs {
                        if let Some(dependencies) =
                            map.other_attribute_affecting_selectors.get(name)
                        {
                            for dependency in dependencies {
                                collector.add_dependency(dependency, *element, scope);
                            }
                        }
                    }
                    // The old and new ids and classes; dependencies whose compound did
                    // not change are dropped by the collector.
                    let old = |name: &str| {
                        snapshot.attrs.iter().flatten().find_map(|(ident, value)| {
                            (&*ident.local_name.0 == name).then_some(value)
                        })
                    };
                    let mut ids: Vec<Atom> = element.id().cloned().into_iter().collect();
                    if let Some(AttrValue::Atom(id)) = old("id") {
                        ids.push(id.clone());
                    }
                    for id in &ids {
                        if let Some(dependencies) = map.id_to_selector.get(id, quirks_mode) {
                            for dependency in dependencies {
                                collector.add_dependency(dependency, *element, scope);
                            }
                        }
                    }
                    let mut classes: Vec<Atom> = Vec::new();
                    element.each_class(|class| classes.push(class.0.clone()));
                    if let Some(AttrValue::TokenList(_, old_classes)) = old("class") {
                        classes.extend(old_classes.iter().cloned());
                    }
                    for class in &classes {
                        if let Some(dependencies) = map.class_to_selector.get(class, quirks_mode) {
                            for dependency in dependencies {
                                collector.add_dependency(dependency, *element, scope);
                            }
                        }
                    }
                    let changed_state = snapshot
                        .state
                        .map_or(ElementState::empty(), |old| old ^ element.state());
                    if !changed_state.is_empty() {
                        map.state_affecting_selectors.lookup_with_additional(
                            *element,
                            quirks_mode,
                            None,
                            &[],
                            changed_state,
                            |dependency| {
                                if dependency.state.intersects(changed_state) {
                                    collector.add_dependency(&dependency.dep, *element, scope);
                                }
                                true
                            },
                        );
                    }
                },
            );
        }
    }

    /// Restyles the siblings of elements whose changed class, id, attribute or state can
    /// change which children a parent's `:nth-child(of S)` counts, as Gecko's
    /// `RestyleManager::MaybeRestyleForNthOf*` does: snapshot invalidation reaches the
    /// changed element alone, while `S` matching it or not moves every sibling's index.
    /// Also the siblings of the `:has()` anchors in `S` that this flush's `:has()`
    /// invalidation reached (`dom::relative_selector_invalidated`). Custom states take
    /// the coarser path in `sync_node`. Runs after the stylist's flush, so its
    /// dependency sets are this flush's.
    pub(super) fn invalidate_nth_of_siblings(&self, store: &DocumentStore) {
        use selectors::matching::ElementSelectorFlags as Flags;
        let mut parents: rustc_hash::FxHashSet<NodeId> =
            self.shared.counted_parents.take().into_iter().collect();
        // Quirks mode matches classes and ids ignoring case, which the dependency sets
        // don't: any class or id change counts there.
        let quirks = self.stylist.quirks_mode() == QuirksMode::Quirks;
        for opaque in self.snapshots.keys() {
            let Some(Some(entry)) = self.nodes.get(opaque.0 - 1).map(|e| e.as_deref()) else {
                continue;
            };
            let Some(sty) = entry.el.as_deref().filter(|sty| sty.is_styled()) else {
                continue;
            };
            let Some(parent) = store.node(entry.id).ok().and_then(|n| n.parent) else {
                continue;
            };
            let parent_sty = self
                .nodes
                .get(parent.index())
                .and_then(|e| e.as_deref())
                .filter(|e| e.id == parent)
                .and_then(|e| e.el.as_deref());
            // Stylo flags an element parent; a shadow root's children have none.
            let counted = match parent_sty {
                Some(p) => p.selector_flags().contains(Flags::HAS_SLOW_SELECTOR_NTH_OF),
                None => {
                    store.shadow_host_of(parent).is_some()
                        && self.shared.shadow_children_counted.get()
                }
            };
            if !counted || parents.contains(&parent) {
                continue;
            }
            let element = dom::SN(entry);
            let Some(snapshot) = self.snapshots.get(&element) else {
                continue;
            };
            let old = |name: &str| {
                snapshot
                    .attrs
                    .iter()
                    .flatten()
                    .find_map(|(ident, value)| (&*ident.local_name.0 == name).then_some(value))
            };
            let mut classes: Vec<Atom> = Vec::new();
            let mut ids: Vec<Atom> = Vec::new();
            // `[class~=a]` and `[id=b]` are attribute dependencies, so `class` and `id`
            // are looked up there too.
            let attrs = &snapshot.changed_attrs;
            for name in attrs {
                match &*name.0 {
                    "class" => {
                        let mut old_classes: &[Atom] = &[];
                        if let Some(AttrValue::TokenList(_, list)) = old("class") {
                            old_classes = list;
                        }
                        // The classes added or removed.
                        classes.extend(
                            old_classes
                                .iter()
                                .filter(|c| !sty.classes.contains(c))
                                .chain(sty.classes.iter().filter(|c| !old_classes.contains(c)))
                                .cloned(),
                        );
                    }
                    "id" => {
                        if let Some(AttrValue::Atom(id)) = old("id") {
                            ids.push(id.clone());
                        }
                        ids.extend(sty.id.clone());
                    }
                    _ => {}
                }
            }
            let changed_state = snapshot
                .state
                .map_or(ElementState::empty(), |old| old ^ sty.state);
            if attrs.is_empty() && changed_state.is_empty() {
                continue;
            }
            let depends = (quirks && (!classes.is_empty() || !ids.is_empty()))
                || self.stylist.any_applicable_rule_data(element, |data| {
                    classes
                        .iter()
                        .any(|c| data.might_have_nth_of_class_dependency(c))
                        || ids
                            .iter()
                            .any(|id| data.might_have_nth_of_id_dependency(id))
                        || attrs
                            .iter()
                            .any(|a| data.might_have_nth_of_attribute_dependency(a))
                        || data.has_nth_of_state_dependency(changed_state)
                });
            if depends {
                parents.insert(parent);
            }
        }
        for parent in parents {
            // Every child, as Gecko's `StyleSiblings` for a parent counting `of S`:
            // `:nth-last-child(of)` counts from the end.
            let mut child = store.node(parent).ok().and_then(|n| n.first_child);
            while let Some(c) = child {
                let Ok(node) = store.node(c) else { break };
                if matches!(node.kind, crate::NodeKind::Element(_)) {
                    self.restyle_subtree(store, c);
                }
                child = node.next_sibling;
            }
        }
    }

    /// Invalidates the subjects of `:has()` selectors that elements inserted into or
    /// removed from `child_lists` may affect, along with the `:empty`, `:first-child`,
    /// `:last-child` and `:nth-*()` arguments the changes may flip. This follows Gecko's
    /// `RestyleManager` and its `Servo_StyleSet_MaybeInvalidateRelativeSelectorFor*`
    /// glue, run once per changed child list at flush time instead of per mutation.
    pub(super) fn invalidate_relative_selectors_for_child_lists(
        &self,
        store: &DocumentStore,
        child_lists: &[(NodeId, Vec<NodeId>)],
    ) {
        use selectors::matching::ElementSelectorFlags as Flags;
        use selectors::Element as _;
        use style::invalidation::element::invalidation_map::TSStateForInvalidation as Ts;
        use style::invalidation::element::invalidator::SiblingTraversalMap;
        use style::invalidation::element::relative_selector::{
            DomMutationOperation, RelativeSelectorInvalidator,
        };
        if child_lists.is_empty() {
            return;
        }
        let stylist = &self.stylist;
        let quirks_mode = stylist.quirks_mode();
        let entry = |id: NodeId| -> Option<dom::SN<'_>> {
            store.node(id).ok()?;
            self.nodes
                .get(id.index())
                .and_then(|e| e.as_deref())
                .filter(|e| e.id == id)
                .map(dom::SN)
        };
        let element = |id: NodeId| entry(id).filter(|e| e.as_element().is_some());
        let invalidator = |element, sibling_traversal_map| RelativeSelectorInvalidator {
            element,
            quirks_mode,
            snapshots: None,
            invalidated: dom::relative_selector_invalidated,
            sibling_traversal_map,
        };
        let mutation = |e, map, subtree, inherited, operation| {
            invalidator(e, map).invalidate_relative_selectors_for_dom_mutation(
                subtree, stylist, inherited, operation,
            );
        };
        let inherit = |parent: Option<dom::SN<'_>>, prev: Option<dom::SN<'_>>| {
            let mut inherited = Flags::empty();
            if let Some(parent) = parent {
                inherited |= parent
                    .relative_selector_search_direction()
                    .intersection(Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_ANCESTOR);
            }
            if let Some(prev) = prev {
                inherited |= prev
                    .relative_selector_search_direction()
                    .intersection(Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_ANCESTOR_SIBLING);
            }
            inherited
        };
        let tree_structural = |e, state: Ts| {
            invalidator(e, SiblingTraversalMap::default()).invalidate_relative_selectors_for_this(
                stylist,
                |element, scope, data, quirks_mode, collector| {
                    data.relative_invalidation_map_attributes()
                        .ts_state_to_selector
                        .lookup_with_additional(
                            *element,
                            quirks_mode,
                            None,
                            &[],
                            ElementState::empty(),
                            |dependency| {
                                if dependency.state.intersects(state) {
                                    collector.add_dependency(&dependency.dep, *element, scope);
                                }
                                true
                            },
                        );
                },
            );
        };

        // What each list lost and gained. A kept element whose order changed counts as
        // removed and inserted again.
        let mut lists = Vec::with_capacity(child_lists.len());
        for (parent, old) in child_lists {
            let Some(parent_el) = element(*parent) else {
                continue;
            };
            let new = &parent_el.sty().children;
            let new_set: rustc_hash::FxHashSet<NodeId> = new.iter().copied().collect();
            let old_set: rustc_hash::FxHashSet<NodeId> = old.iter().copied().collect();
            let reordered = !old
                .iter()
                .filter(|c| new_set.contains(c))
                .eq(new.iter().filter(|c| old_set.contains(c)));
            let removed: Vec<NodeId> = old
                .iter()
                .copied()
                .filter(|c| reordered || !new_set.contains(c))
                .collect();
            let inserted: Vec<NodeId> = new
                .iter()
                .copied()
                .filter(|c| reordered || !old_set.contains(c))
                .collect();
            lists.push((parent_el, old, removed, inserted));
        }
        // A removed node whose parent is now another one moved.
        let moved: rustc_hash::FxHashSet<NodeId> = lists
            .iter()
            .flat_map(|(parent, _, removed, _)| {
                removed.iter().copied().filter(|&id| {
                    store
                        .node(id)
                        .ok()
                        .and_then(|n| n.parent)
                        .is_some_and(|p| p != parent.0.id)
                })
            })
            .collect();
        // Where each removed node was: its old parent, and its nearest old siblings
        // that neither moved to another parent nor were freed. A sibling that moved
        // walks its new links, so a walk reaching it from here would leave the parent
        // (`Should be siblings` in Stylo's sibling invalidation). Siblings removed
        // without a new parent stay: they walk their own old links.
        let mut removed_links = rustc_hash::FxHashMap::default();
        let kept = |id: NodeId| !moved.contains(&id) && store.node(id).is_ok();
        for (parent, old, removed, _) in &lists {
            if removed.is_empty() {
                continue;
            }
            // `removed` is in `old`'s order.
            let mut pending = removed.iter().peekable();
            let mut prev = None;
            for &child in old.iter() {
                if pending.next_if_eq(&&child).is_some() {
                    let links = dom::OldLinks {
                        parent: parent.0.id,
                        prev,
                        next: None,
                    };
                    removed_links.insert(child, links);
                }
                if kept(child) {
                    prev = Some(child);
                }
            }
            let mut pending = removed.iter().rev().peekable();
            let mut next = None;
            for &child in old.iter().rev() {
                if pending.next_if_eq(&&child).is_some() {
                    if let Some(links) = removed_links.get_mut(&child) {
                        links.next = next;
                    }
                }
                if kept(child) {
                    next = Some(child);
                }
            }
        }

        // A node removed from one list and now in another (moved) walks from its old
        // place while every other node uses its new links. Gecko invalidates each
        // mutation in a tree that is consistent at that moment; with only the end state
        // here, the mixed links are no tree: walks leave their scope, and can cycle
        // (`p` left `s`, then `s` moved into `p`), so Stylo's searches never ended.
        // Moves restyle instead the `:has()` anchors (elements a `:has()` was evaluated
        // on, which Stylo flags) that a search could have reached each moved node from:
        // its old parent's inclusive ancestors, their siblings (`:has(~ a b)`) and the
        // old parent's children (`:has(+ a)`), within the old parent's tree, as far as
        // the searches' flags say one went. The other removals keep their own
        // invalidation: they walk their old links, and the moved nodes their new ones, so
        // no parent chain cycles (a removal under a moved or detached parent isn't
        // recorded, its list being unstyled).
        if !moved.is_empty() {
            let anchor = |id: NodeId| {
                element(id).is_some_and(|e| {
                    e.sty().selector_flags().intersects(
                        Flags::ANCHORS_RELATIVE_SELECTOR
                            | Flags::ANCHORS_RELATIVE_SELECTOR_NON_SUBJECT,
                    )
                })
            };
            let children = |id: NodeId| {
                let mut out = Vec::new();
                let mut child = store.node(id).ok().and_then(|n| n.first_child);
                while let Some(c) = child {
                    out.push(c);
                    child = store.node(c).ok().and_then(|n| n.next_sibling);
                }
                out
            };
            // A search descending into an element flags it `..._DIRECTION_ANCESTOR`, and
            // the anchor of a sibling search (`:has(~ a)`, `:has(+ a b)`) is flagged
            // `..._DIRECTION_SIBLING`, so the walk up stops at the first ancestor no
            // search entered, and takes only siblings that searched their siblings.
            let searched = |id: NodeId, direction: Flags| {
                element(id).is_some_and(|e| e.sty().selector_flags().intersects(direction))
            };
            let sibling_anchor = |c: NodeId| {
                anchor(c) && searched(c, Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_SIBLING)
            };
            let mut seen = rustc_hash::FxHashSet::default();
            let mut parents = rustc_hash::FxHashSet::default();
            let mut anchors = Vec::new();
            for links in moved.iter().map(|id| &removed_links[id]) {
                if parents.insert(links.parent) {
                    anchors.extend(
                        children(links.parent)
                            .into_iter()
                            .filter(|&c| sibling_anchor(c)),
                    );
                }
                let mut current = Some(links.parent);
                while let Some(id) = current.filter(|id| seen.insert(*id)) {
                    if anchor(id) {
                        anchors.push(id);
                    }
                    if !searched(id, Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_ANCESTOR) {
                        break;
                    }
                    let parent = store.node(id).ok().and_then(|n| n.parent);
                    if let Some(p) = parent {
                        anchors.extend(children(p).into_iter().filter(|&c| sibling_anchor(c)));
                    }
                    current = parent.filter(|&p| element(p).is_some());
                }
            }
            anchors.sort_unstable_by_key(|id| id.index());
            anchors.dedup();
            // An anchor outside the rule's subject (`.a:has(.b) + .c`) also styles its
            // later siblings' subtrees, and any anchor under a parent that counts
            // children `of` a selector (`:nth-last-child(1 of .a:has(.b))`) all of its
            // siblings'. Without an element parent the count goes unflagged: all of them.
            let mut walked = rustc_hash::FxHashSet::default();
            for id in anchors {
                self.restyle_subtree(store, id);
                let parent = store.node(id).ok().and_then(|n| n.parent);
                let nth_of = parent.is_some_and(|p| {
                    element(p).is_none_or(|p| {
                        p.sty()
                            .selector_flags()
                            .contains(Flags::HAS_SLOW_SELECTOR_NTH_OF)
                    })
                });
                let mut sibling = if nth_of {
                    parent
                        .and_then(|p| store.node(p).ok())
                        .and_then(|n| n.first_child)
                } else if element(id).is_some_and(|e| {
                    e.sty()
                        .selector_flags()
                        .contains(Flags::ANCHORS_RELATIVE_SELECTOR_NON_SUBJECT)
                }) {
                    store.node(id).ok().and_then(|n| n.next_sibling)
                } else {
                    None
                };
                while let Some(s) = sibling.filter(|&s| walked.insert(s)) {
                    if s != id && element(s).is_some() {
                        self.restyle_subtree(store, s);
                    }
                    sibling = store.node(s).ok().and_then(|n| n.next_sibling);
                }
            }
            removed_links.retain(|id, _| !moved.contains(id));
        }
        // Removals, with each removed node back in its old place.
        self.shared.removed.set(&removed_links);
        for (_, _, removed, _) in &lists {
            for &id in removed.iter().filter(|id| removed_links.contains_key(id)) {
                let Some(e) = element(id) else {
                    continue;
                };
                let search_direction = e.relative_selector_search_direction();
                if search_direction.is_empty() {
                    continue;
                }
                let (prev, next) = (e.prev_sibling_element(), e.next_sibling_element());
                let inherited = inherit(selectors::Element::parent_element(&e), prev);
                if inherited.is_empty() {
                    continue;
                }
                if let Some(next) = next {
                    // The removed element may have been the one the search matched, so
                    // the next sibling continues the search path.
                    next.apply_selector_flags(search_direction);
                }
                if let (Some(prev), Some(next)) = (prev, next) {
                    let map =
                        SiblingTraversalMap::new(prev, prev.prev_sibling_element(), Some(next));
                    mutation(
                        prev,
                        map,
                        false,
                        Flags::empty(),
                        DomMutationOperation::SideEffectPrevSibling,
                    );
                    let map =
                        SiblingTraversalMap::new(next, Some(prev), next.next_sibling_element());
                    mutation(
                        next,
                        map,
                        false,
                        Flags::empty(),
                        DomMutationOperation::SideEffectNextSibling,
                    );
                }
                let map = SiblingTraversalMap::default();
                mutation(e, map, true, inherited, DomMutationOperation::Remove);
            }
        }
        self.shared.removed.set(std::ptr::null());

        for (parent, old, _, inserted) in &lists {
            for &id in inserted {
                let Some(e) = element(id) else {
                    continue;
                };
                let inherited = inherit(
                    selectors::Element::parent_element(&e),
                    e.prev_sibling_element(),
                );
                if inherited.is_empty() {
                    continue;
                }
                if let (Some(prev), Some(next)) =
                    (e.prev_sibling_element(), e.next_sibling_element())
                {
                    if !prev.relative_selector_search_direction().is_empty() {
                        // The inserted element may bridge a gap in a sibling search path.
                        e.apply_selector_flags(Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_SIBLING);
                        // Pretend the inserted element is not there.
                        let map =
                            SiblingTraversalMap::new(prev, prev.prev_sibling_element(), Some(next));
                        mutation(
                            prev,
                            map,
                            false,
                            Flags::empty(),
                            DomMutationOperation::SideEffectPrevSibling,
                        );
                        let map =
                            SiblingTraversalMap::new(next, Some(prev), next.next_sibling_element());
                        mutation(
                            next,
                            map,
                            false,
                            Flags::empty(),
                            DomMutationOperation::SideEffectNextSibling,
                        );
                    }
                }
                mutation(
                    e,
                    SiblingTraversalMap::default(),
                    true,
                    inherited,
                    DomMutationOperation::Insert,
                );
            }

            // Tree-structural pseudo-classes in `:has()` arguments.
            let elements_of = |list: &[NodeId]| -> Vec<dom::SN<'_>> {
                list.iter().filter_map(|&c| element(c)).collect()
            };
            let old_elements: Vec<NodeId> = old
                .iter()
                .copied()
                .filter(|&c| element(c).is_some())
                .collect();
            let new_elements = elements_of(&parent.sty().children);
            if old_elements.is_empty() || new_elements.is_empty() {
                // Conservatively: text children are not compared.
                tree_structural(*parent, Ts::EMPTY);
            }
            let ids = |e: &dom::SN<'_>| e.0.id;
            let old_first = old_elements.first().copied();
            let old_last = old_elements.last().copied();
            let new_first = new_elements.first().map(ids);
            let new_last = new_elements.last().map(ids);
            if old_first != new_first {
                // The new edge element, and the old one if it is still a child.
                let old_first = old_first.filter(|e| parent.sty().children.contains(e));
                for e in [new_first, old_first]
                    .into_iter()
                    .flatten()
                    .filter_map(element)
                {
                    tree_structural(e, Ts::NTH_EDGE_FIRST);
                }
            }
            if old_last != new_last {
                // The new edge element, and the old one if it is still a child.
                let old_last = old_last.filter(|e| parent.sty().children.contains(e));
                for e in [new_last, old_last]
                    .into_iter()
                    .flatten()
                    .filter_map(element)
                {
                    tree_structural(e, Ts::NTH_EDGE_LAST);
                }
            }
            let flags = parent.sty().selector_flags();
            if flags.intersects(Flags::HAS_SLOW_SELECTOR_NTH | Flags::HAS_SLOW_SELECTOR_NTH_OF) {
                for e in new_elements {
                    tree_structural(e, Ts::NTH);
                }
            }
        }
    }

    /// A styled element's style node.
    #[inline]
    pub(super) fn styled_element_mut(&mut self, id: NodeId) -> Option<&mut StyNode> {
        let entry = self.nodes.get_mut(id.index())?.as_deref_mut()?;
        if entry.id != id {
            return None;
        }
        entry.el.as_deref_mut().filter(|sty| sty.is_styled())
    }

    /// Invalidates the subjects of `:has()` selectors whose arguments test custom states
    /// that changed, as Gecko's `MaybeInvalidateRelativeSelectorCustomStateDependency`.
    pub(super) fn invalidate_relative_selectors_for_custom_states(
        &self,
        changes: &[(NodeId, Vec<Atom>)],
    ) {
        use style::invalidation::element::invalidator::SiblingTraversalMap;
        use style::invalidation::element::relative_selector::RelativeSelectorInvalidator;
        for (id, states) in changes {
            let Some(Some(entry)) = self.nodes.get(id.index()).map(|e| e.as_deref()) else {
                continue;
            };
            if entry.id != *id || entry.el.as_deref().is_none_or(|sty| !sty.is_styled()) {
                continue;
            }
            let invalidator = RelativeSelectorInvalidator {
                element: dom::SN(entry),
                quirks_mode: self.stylist.quirks_mode(),
                snapshots: None,
                invalidated: dom::relative_selector_invalidated,
                sibling_traversal_map: SiblingTraversalMap::default(),
            };
            invalidator.invalidate_relative_selectors_for_this(
                &self.stylist,
                |element, scope, data, _, collector| {
                    let map = data.relative_selector_invalidation_map();
                    for state in states {
                        if let Some(dependencies) = map
                            .custom_state_affecting_selectors
                            .get(AtomIdent::cast(state))
                        {
                            for dependency in dependencies {
                                collector.add_dependency(dependency, *element, scope);
                            }
                        }
                    }
                },
            );
        }
    }
}
