//! The DOM Standard's signal slots list, for `slotchange` events.
//!
//! The store records slot changes where the tree changes, so every mutation method signals
//! them without the runtime snapshotting slots around each one. As the DOM Standard's
//! insertion and removal steps do:
//!
//! - a slottable inserted into or removed from a shadow host, or whose `slot` attribute
//!   changes, signals the slot its name finds (the first slot of that name in the host's
//!   shadow tree, from a per-tree cache of the first slot of each name);
//! - a child inserted into or removed from a slot in a shadow tree signals the slot when its
//!   assigned nodes are empty (fallback content), checked when the runtime takes the list;
//! - an inserted or removed subtree with a slot in it, or a slot's `name` changing, runs
//!   "assign slottables for a tree" on the shadow tree: each slot's assigned nodes now are
//!   compared with what the store knew, and the slots that differ signal, in tree order.
//!
//! The store keeps each slot's assigned nodes as a count and a sum of mixed ids, which the
//! slottable signals update in place, so a host's children are walked only when its tree's
//! slots change. The runtime takes the list at its mutation observer microtask and fires
//! `slotchange` at each slot. As in Chromium, signals keep mutation order, and a change
//! undone in the same task still fires (a slottable appended and removed).
//!
//! Manual slot assignment lives in the runtime: for a shadow root with manual assignment the
//! store reports the host's inserted and removed children and fallback changes, and the
//! runtime finds their slots.

use super::*;

/// What a mutation signaled, resolved when the runtime takes the list.
#[derive(Clone, Copy, Debug)]
enum SlotSignal {
    /// A slot whose assigned nodes changed.
    Slot(NodeId),
    /// A slot whose children changed: signaled if its assigned nodes are empty.
    Fallback(NodeId),
    /// A child inserted into or removed from the host of `root`, which has manual slot
    /// assignment.
    ManualChild { child: NodeId, root: NodeId },
    /// A slot inserted into or removed from the shadow tree of `root`, which has manual slot
    /// assignment.
    ManualSlot { slot: NodeId, root: NodeId },
}

/// A slot's assigned nodes as a set: how many, and the wrapping sum of their mixed ids.
/// Only a tree's slots changing moves a node between slots, and that doesn't reorder them.
type Assigned = (u32, u64);

const LINEAR_SLOT_LIMIT: usize = 16;

#[derive(Clone, Debug)]
enum SlotNames {
    Small(Vec<(CompactString, NodeId)>),
    Indexed(FxHashMap<CompactString, NodeId>),
}

impl SlotNames {
    fn new(slots: Vec<(CompactString, NodeId)>) -> Self {
        if slots.len() <= LINEAR_SLOT_LIMIT {
            return Self::Small(slots);
        }
        let mut names = FxHashMap::default();
        for (name, slot) in slots {
            names.entry(name).or_insert(slot);
        }
        Self::Indexed(names)
    }

    fn first(&self, name: &str) -> Option<NodeId> {
        match self {
            Self::Small(slots) => slots
                .iter()
                .find_map(|(slot_name, slot)| (slot_name == name).then_some(*slot)),
            Self::Indexed(slots) => slots.get(name).copied(),
        }
    }
}

/// What the store keeps of one shadow tree's slots.
#[derive(Clone, Debug, Default)]
struct TreeSlots {
    /// Looks up the first slot with a given name.
    by_name: Option<SlotNames>,
    /// Each slot's assigned nodes as the store knows them.
    assigned: Vec<(NodeId, Assigned)>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct SlotChanges {
    signals: Vec<SlotSignal>,
    trees: FxHashMap<NodeId, TreeSlots>,
    /// Shadow roots with manual slot assignment.
    manual: FxHashSet<NodeId>,
    /// Set while an adoption copies a subtree or a fragment parse builds one.
    paused: bool,
}

/// Kinds in [`DocumentStore::take_slot_changes`]'s list.
pub(crate) const SLOT_SIGNAL_SLOT: u8 = 0;
pub(crate) const SLOT_SIGNAL_MANUAL_FALLBACK: u8 = 1;
pub(crate) const SLOT_SIGNAL_MANUAL_CHILD: u8 = 2;
pub(crate) const SLOT_SIGNAL_MANUAL_SLOT: u8 = 3;

impl DocumentStore {
    /// Records that `root`, a shadow root, assigns its slots manually.
    pub fn set_manual_slot_assignment(&mut self, root: NodeId) {
        self.slot_changes.manual.insert(root);
    }

    pub(crate) fn slot_changes_manual(&self, root: NodeId) -> bool {
        self.slot_changes.manual.contains(&root)
    }

    /// Records `child` inserted into `parent`.
    pub(crate) fn note_child_inserted(&mut self, parent: NodeId, child: NodeId) {
        if self.shadow_hosts.is_empty() || self.slot_changes.paused {
            return;
        }
        self.note_slottable_changed(parent, child, true);
        self.note_slots_moved(parent, child);
    }

    /// Records `child` removed from `parent`.
    pub(crate) fn note_child_removed(&mut self, parent: NodeId, child: NodeId) {
        if self.shadow_hosts.is_empty() || self.slot_changes.paused {
            return;
        }
        self.note_slottable_changed(parent, child, false);
        self.note_slots_moved(parent, child);
    }

    /// A slottable inserted into or removed from a host: its slot's assigned nodes changed.
    fn note_slottable_changed(&mut self, parent: NodeId, child: NodeId, inserted: bool) {
        let Some(&root) = self.shadow_roots.get(&parent) else {
            return;
        };
        let Some(name) = self
            .node(child)
            .ok()
            .and_then(|node| slottable_name(&node.kind))
            .map(CompactString::from)
        else {
            return;
        };
        if self.slot_changes.manual.contains(&root) {
            self.slot_changes
                .signals
                .push(SlotSignal::ManualChild { child, root });
            return;
        }
        if let Some(slot) = self.find_slot(root, &name) {
            self.signal_slot(slot);
            self.adjust_assigned(root, slot, child, inserted);
        }
    }

    /// A subtree inserted into or removed from `parent`: if it has a slot, the slots of
    /// `parent`'s shadow tree changed.
    fn note_slots_moved(&mut self, parent: NodeId, subtree: NodeId) {
        if !self.has_slot_in_subtree(subtree) {
            return;
        }
        let Some(root) = self.containing_shadow_root(parent) else {
            return;
        };
        if !self.slot_changes.manual.contains(&root) {
            self.assign_slottables_for_tree(root);
            return;
        }
        // The runtime knows which nodes such a slot is assigned.
        let mut next = Some(subtree);
        while let Some(id) = next {
            if self.is_slot_element(id) {
                self.slot_changes
                    .signals
                    .push(SlotSignal::ManualSlot { slot: id, root });
            }
            next = self.following_within(id, subtree);
        }
    }

    /// Records that `parent`'s child list changed: a slot's fallback content did.
    pub(crate) fn note_slot_fallback_changed(&mut self, parent: NodeId) {
        if self.shadow_hosts.is_empty() || self.slot_changes.paused || !self.is_slot_element(parent)
        {
            return;
        }
        if self.containing_shadow_root(parent).is_some() {
            self.slot_changes.signals.push(SlotSignal::Fallback(parent));
        }
    }

    /// Records a change of `element`'s `slot` or `name` attribute from `old` to `new`.
    pub(crate) fn note_slot_attribute_changed(
        &mut self,
        element: NodeId,
        name: &str,
        old: Option<&str>,
        new: Option<&str>,
    ) {
        if self.slot_changes.paused || old.unwrap_or("") == new.unwrap_or("") {
            return;
        }
        if name == "name" {
            // A slot's own name: the DOM Standard's assign slottables for its tree.
            if self.is_slot_element(element) {
                if let Some(root) = self.containing_shadow_root(element) {
                    self.assign_slottables_for_tree(root);
                }
            }
            return;
        }
        let Some(parent) = self.node(element).ok().and_then(|node| node.parent) else {
            return;
        };
        let Some(&root) = self.shadow_roots.get(&parent) else {
            return;
        };
        if self.slot_changes.manual.contains(&root) {
            return;
        }
        // The DOM Standard's assign slottables for the old slot, then assign a slot.
        for (name, inserted) in [(old.unwrap_or(""), false), (new.unwrap_or(""), true)] {
            if let Some(slot) = self.find_slot(root, name) {
                self.signal_slot(slot);
                self.adjust_assigned(root, slot, element, inserted);
            }
        }
    }

    /// Stops recording while an adoption copies shadow trees or a fragment parse builds a
    /// subtree; returns the previous setting for the matching resume.
    pub(crate) fn pause_slot_changes(&mut self) -> bool {
        std::mem::replace(&mut self.slot_changes.paused, true)
    }

    /// Resumes recording after an adoption, taking each of `roots`' current assignments as
    /// what the store knows: an adopted host's slots keep their assigned nodes.
    pub(crate) fn resume_slot_changes(&mut self, paused: bool, roots: &[NodeId]) {
        self.slot_changes.paused = paused;
        for &root in roots {
            if self.slot_changes.manual.contains(&root) {
                continue;
            }
            let assigned = self.slot_assignment(root);
            self.slot_changes.trees.entry(root).or_default().assigned = assigned;
        }
    }

    /// Resumes recording after a fragment parse into `parent`: its children are recorded as
    /// inserted, and the declarative shadow roots the parse attached (from
    /// `declarative_roots` on) assign their slottables.
    pub(crate) fn resume_slot_changes_after_parse(
        &mut self,
        paused: bool,
        parent: NodeId,
        declarative_roots: usize,
    ) {
        self.slot_changes.paused = paused;
        if paused || self.shadow_hosts.is_empty() {
            return;
        }
        let roots: Vec<NodeId> = self
            .declarative_shadow_roots
            .get(declarative_roots..)
            .unwrap_or_default()
            .iter()
            .map(|&(_, root, _)| root)
            .collect();
        for root in roots {
            self.assign_slottables_for_tree(root);
        }
        self.note_slot_fallback_changed(parent);
        let mut child = self.node(parent).ok().and_then(|node| node.first_child);
        while let Some(id) = child {
            self.note_child_inserted(parent, id);
            child = self.node(id).ok().and_then(|node| node.next_sibling);
        }
    }

    /// Forgets `root`, a freed shadow root.
    pub(crate) fn forget_slot_tree(&mut self, root: NodeId) {
        self.slot_changes.trees.remove(&root);
        self.slot_changes.manual.remove(&root);
    }

    /// Takes the signal slots list, as kind and id pairs: [`SLOT_SIGNAL_SLOT`] and a slot;
    /// [`SLOT_SIGNAL_MANUAL_FALLBACK`] and a slot of a tree with manual assignment whose
    /// children changed; [`SLOT_SIGNAL_MANUAL_CHILD`], a child inserted into or removed from
    /// a host with manual assignment, then the shadow root (as a second pair's id);
    /// [`SLOT_SIGNAL_MANUAL_SLOT`], a slot inserted into or removed from a tree with manual
    /// assignment, then the shadow root.
    pub fn take_slot_changes(&mut self) -> Vec<(u8, NodeId)> {
        let signals = std::mem::take(&mut self.slot_changes.signals);
        let mut result = Vec::new();
        let mut seen = FxHashSet::default();
        for signal in signals {
            match signal {
                SlotSignal::Slot(slot) => {
                    if self.node(slot).is_ok() && seen.insert(slot) {
                        result.push((SLOT_SIGNAL_SLOT, slot));
                    }
                }
                SlotSignal::Fallback(slot) => {
                    if self.node(slot).is_err() || seen.contains(&slot) {
                        continue;
                    }
                    let Some(root) = self.containing_shadow_root(slot) else {
                        continue;
                    };
                    if self.slot_changes.manual.contains(&root) {
                        result.push((SLOT_SIGNAL_MANUAL_FALLBACK, slot));
                    } else if self.assigned_count(root, slot) == 0 {
                        seen.insert(slot);
                        result.push((SLOT_SIGNAL_SLOT, slot));
                    }
                }
                SlotSignal::ManualChild { child, root } => {
                    if self.node(child).is_ok() && self.node(root).is_ok() {
                        result.push((SLOT_SIGNAL_MANUAL_CHILD, child));
                        result.push((SLOT_SIGNAL_MANUAL_CHILD, root));
                    }
                }
                SlotSignal::ManualSlot { slot, root } => {
                    if self.node(slot).is_ok() && self.node(root).is_ok() {
                        result.push((SLOT_SIGNAL_MANUAL_SLOT, slot));
                        result.push((SLOT_SIGNAL_MANUAL_SLOT, root));
                    }
                }
            }
        }
        result
    }

    /// The DOM Standard's assign slottables for a tree: signals the slots of the tree of
    /// `root` whose assigned nodes differ from what the store knew, in tree order, then the
    /// slots that left the tree with assigned nodes, and keeps the new assignment.
    fn assign_slottables_for_tree(&mut self, root: NodeId) {
        if self.slot_changes.manual.contains(&root) {
            return;
        }
        let slots = self.slots_in_tree(root);
        let now = self.assignment_of(root, &slots);
        let tree = self.slot_changes.trees.entry(root).or_default();
        tree.by_name = Some(SlotNames::new(slots));
        let before = std::mem::replace(&mut tree.assigned, now);
        let now = &tree.assigned;
        let mut old_assignments = (before.len().max(now.len()) > LINEAR_SLOT_LIMIT)
            .then(|| before.iter().copied().collect::<FxHashMap<_, _>>());
        let mut changed = Vec::new();
        for &(slot, assigned) in now {
            let old = match &mut old_assignments {
                Some(old) => old.remove(&slot),
                None => before
                    .iter()
                    .find_map(|&(id, assigned)| (id == slot).then_some(assigned)),
            }
            .unwrap_or_default();
            if old != assigned {
                changed.push(slot);
            }
        }
        for &(slot, (count, _)) in &before {
            if count == 0 {
                continue;
            }
            let removed = match &old_assignments {
                Some(old) => old.contains_key(&slot),
                None => !now.iter().any(|&(id, _)| id == slot),
            };
            if removed {
                changed.push(slot);
            }
        }
        for slot in changed {
            self.signal_slot(slot);
        }
    }

    fn signal_slot(&mut self, slot: NodeId) {
        // A run of insertions into one host signals one slot again and again.
        if !matches!(self.slot_changes.signals.last(), Some(SlotSignal::Slot(last)) if *last == slot)
        {
            self.slot_changes.signals.push(SlotSignal::Slot(slot));
        }
    }

    /// Adds `node` to, or removes it from, the assigned nodes the store keeps for `slot`.
    fn adjust_assigned(&mut self, root: NodeId, slot: NodeId, node: NodeId, inserted: bool) {
        let Some(tree) = self.slot_changes.trees.get_mut(&root) else {
            return;
        };
        let mixed = mix_node_id(node);
        match tree.assigned.iter_mut().find(|(id, _)| *id == slot) {
            Some((_, (count, sum))) if inserted => {
                *count += 1;
                *sum = sum.wrapping_add(mixed);
            }
            Some((_, (count, sum))) => {
                *count = count.saturating_sub(1);
                *sum = sum.wrapping_sub(mixed);
            }
            None if inserted => tree.assigned.push((slot, (1, mixed))),
            None => {}
        }
    }

    /// How many nodes the store knows `slot`, in the tree of `root`, to be assigned.
    fn assigned_count(&self, root: NodeId, slot: NodeId) -> u32 {
        self.slot_changes
            .trees
            .get(&root)
            .and_then(|tree| tree.assigned.iter().find(|&&(id, _)| id == slot))
            .map_or(0, |&(_, (count, _))| count)
    }

    /// The shadow root whose tree holds `id`, if any.
    fn containing_shadow_root(&self, id: NodeId) -> Option<NodeId> {
        let root = self.root_node(id).ok()?;
        self.shadow_hosts.contains_key(&root).then_some(root)
    }

    fn is_slot_element(&self, id: NodeId) -> bool {
        matches!(
            self.node(id).map(|node| &node.kind),
            Ok(NodeKind::Element(element)) if is_html_slot(element)
        )
    }

    /// Whether `id` or a descendant of it is a slot.
    fn has_slot_in_subtree(&self, id: NodeId) -> bool {
        let mut next = Some(id);
        while let Some(current) = next {
            if self.is_slot_element(current) {
                return true;
            }
            next = self.following_within(current, id);
        }
        false
    }

    /// The DOM Standard's find a slot, by name, in the shadow tree of `root`.
    fn find_slot(&mut self, root: NodeId, name: &str) -> Option<NodeId> {
        if self
            .slot_changes
            .trees
            .get(&root)
            .and_then(|tree| tree.by_name.as_ref())
            .is_none()
        {
            let by_name = SlotNames::new(self.slots_in_tree(root));
            self.slot_changes.trees.entry(root).or_default().by_name = Some(by_name);
        }
        let by_name = self.slot_changes.trees.get(&root)?.by_name.as_ref()?;
        by_name.first(name)
    }

    /// The slots of the shadow tree of `root` in tree order, with their names.
    fn slots_in_tree(&self, root: NodeId) -> Vec<(CompactString, NodeId)> {
        let mut slots = Vec::new();
        let mut next = self.following_within(root, root);
        while let Some(id) = next {
            if let Ok(NodeKind::Element(element)) = self.node(id).map(|node| &node.kind) {
                if is_html_slot(element) {
                    let name = element.attributes.get("name").unwrap_or("");
                    slots.push((CompactString::from(name), id));
                }
            }
            next = self.following_within(id, root);
        }
        slots
    }

    /// Each slot of the shadow tree of `root`, in tree order, with its assigned nodes.
    fn slot_assignment(&self, root: NodeId) -> Vec<(NodeId, Assigned)> {
        let slots = self.slots_in_tree(root);
        self.assignment_of(root, &slots)
    }

    /// Each of `slots`, the slots of the shadow tree of `root`, with its assigned nodes.
    fn assignment_of(
        &self,
        root: NodeId,
        slots: &[(CompactString, NodeId)],
    ) -> Vec<(NodeId, Assigned)> {
        if slots.is_empty() {
            return Vec::new();
        }
        let first_by_name = (slots.len() > LINEAR_SLOT_LIMIT).then(|| {
            let mut first = FxHashMap::default();
            for (index, (name, _)) in slots.iter().enumerate() {
                first.entry(name.as_str()).or_insert(index);
            }
            first
        });
        let mut assigned: Vec<Assigned> = vec![(0, 0); slots.len()];
        let host = self.shadow_host_of(root);
        let mut child = host.and_then(|host| self.node(host).ok()?.first_child);
        while let Some(id) = child {
            let Ok(node) = self.node(id) else { break };
            let name = slottable_name(&node.kind);
            // Only the first slot of a name is assigned nodes.
            let index = name.and_then(|name| match &first_by_name {
                Some(first) => first.get(name).copied(),
                None => slots.iter().position(|(n, _)| n == name),
            });
            if let Some(index) = index {
                let (count, sum) = &mut assigned[index];
                *count += 1;
                *sum = sum.wrapping_add(mix_node_id(id));
            }
            child = node.next_sibling;
        }
        slots
            .iter()
            .zip(assigned)
            .map(|(&(_, slot), assigned)| (slot, assigned))
            .collect()
    }
}

/// The name a slottable is assigned by: an element's `slot` attribute, or the empty
/// name for a text node. `None` for nodes that aren't slottables.
pub(super) fn slottable_name(kind: &NodeKind) -> Option<&str> {
    match kind {
        NodeKind::Element(element) => Some(element.attributes.get("slot").unwrap_or("")),
        NodeKind::Text(_) => Some(""),
        _ => None,
    }
}

fn is_html_slot(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && element.local_name == html5ever::local_name!("slot")
}

/// `id` spread over 64 bits (SplitMix64's finalizer), so sums of different sets differ.
fn mix_node_id(id: NodeId) -> u64 {
    let mut z = id.to_js_number().wrapping_add(0x9e37_79b9_7f4a_7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A connected host with a shadow root holding `slots` (name attributes), and the slots.
    fn host_with_slots(store: &mut DocumentStore, slots: &[&str]) -> (NodeId, NodeId, Vec<NodeId>) {
        let host = store.create_element("div");
        store.append_child(store.body(), host).unwrap();
        let root = store.create_document_fragment();
        store.attach_shadow_root(host, root).unwrap();
        let slots = slots
            .iter()
            .map(|name| {
                let slot = store.create_element("slot");
                if !name.is_empty() {
                    store.set_attribute(slot, "name", name).unwrap();
                }
                store.append_child(root, slot).unwrap();
                slot
            })
            .collect();
        store.take_slot_changes();
        (host, root, slots)
    }

    fn signaled(store: &mut DocumentStore) -> Vec<NodeId> {
        store
            .take_slot_changes()
            .into_iter()
            .filter(|&(kind, _)| kind == SLOT_SIGNAL_SLOT)
            .map(|(_, id)| id)
            .collect()
    }

    #[test]
    fn host_children_signal_their_slot_in_mutation_order() {
        let mut store = DocumentStore::new();
        let (host, _, slots) = host_with_slots(&mut store, &["a", "b"]);
        for name in ["b", "a", "b"] {
            let child = store.create_element("i");
            store.set_attribute(child, "slot", name).unwrap();
            store.append_child(host, child).unwrap();
        }
        assert_eq!(signaled(&mut store), vec![slots[1], slots[0]]);
        assert!(store.take_slot_changes().is_empty());
        // Nothing matches a comment or an unknown name.
        let comment = store.create_comment("c");
        store.append_child(host, comment).unwrap();
        let unmatched = store.create_element("i");
        store.set_attribute(unmatched, "slot", "none").unwrap();
        store.append_child(host, unmatched).unwrap();
        assert!(signaled(&mut store).is_empty());
    }

    #[test]
    fn a_change_undone_before_the_take_still_signals() {
        let mut store = DocumentStore::new();
        let (host, _, slots) = host_with_slots(&mut store, &[""]);
        let child = store.create_element("b");
        store.append_child(host, child).unwrap();
        store.remove_child(host, child).unwrap();
        assert_eq!(signaled(&mut store), vec![slots[0]]);
        store.append_child(host, child).unwrap();
        store.take_slot_changes();
        store.set_attribute(child, "slot", "x").unwrap();
        store.remove_attribute(child, "slot").unwrap();
        assert_eq!(signaled(&mut store), vec![slots[0]]);
        // An unchanged value, or "" for none, changes nothing.
        store.set_attribute(child, "slot", "").unwrap();
        assert!(signaled(&mut store).is_empty());
    }

    #[test]
    fn slots_inserted_removed_and_renamed_compare_their_assigned_nodes() {
        let mut store = DocumentStore::new();
        let (host, root, slots) = host_with_slots(&mut store, &["a"]);
        let child = store.create_element("b");
        store.append_child(host, child).unwrap();
        store.take_slot_changes();
        // A default slot inserted gets the child; the named one has nothing.
        let default = store.create_element("slot");
        store.append_child(root, default).unwrap();
        assert_eq!(signaled(&mut store), vec![default]);
        // A second default slot after it gets nothing.
        let second = store.create_element("slot");
        store.append_child(root, second).unwrap();
        assert!(signaled(&mut store).is_empty());
        store.remove_child(root, default).unwrap();
        assert_eq!(signaled(&mut store), vec![second, default]);
        store.set_attribute(second, "name", "a").unwrap();
        // The first slot named "a" keeps nothing; "second" lost the child.
        assert_eq!(signaled(&mut store), vec![second]);
        store.remove_attribute(slots[0], "name").unwrap();
        assert_eq!(signaled(&mut store), vec![slots[0]]);
    }

    #[test]
    fn indexed_slots_signal_the_first_match_in_tree_order() {
        let mut store = DocumentStore::new();
        let names = vec!["same"; LINEAR_SLOT_LIMIT + 2];
        let (host, root, slots) = host_with_slots(&mut store, &names);
        let child = store.create_element("b");
        store.set_attribute(child, "slot", "same").unwrap();
        store.append_child(host, child).unwrap();
        assert_eq!(signaled(&mut store), vec![slots[0]]);

        store.set_attribute(slots[0], "name", "other").unwrap();
        assert_eq!(signaled(&mut store), vec![slots[0], slots[1]]);
        store.remove_child(root, slots[1]).unwrap();
        assert_eq!(signaled(&mut store), vec![slots[2], slots[1]]);
        store.remove_child(root, slots[2]).unwrap();
        assert_eq!(signaled(&mut store), vec![slots[3], slots[2]]);
    }

    #[test]
    fn host_children_keep_the_assigned_nodes_a_tree_change_compares() {
        let mut store = DocumentStore::new();
        let (host, root, slots) = host_with_slots(&mut store, &["", "a"]);
        let children: Vec<NodeId> = (0..3)
            .map(|_| {
                let child = store.create_element("b");
                store.append_child(host, child).unwrap();
                child
            })
            .collect();
        store.remove_child(host, children[1]).unwrap();
        store.set_attribute(children[2], "slot", "a").unwrap();
        assert_eq!(signaled(&mut store), vec![slots[0], slots[1]]);
        // An unrelated slot changes no slot's assigned nodes.
        let other = store.create_element("slot");
        store.set_attribute(other, "name", "z").unwrap();
        store.append_child(root, other).unwrap();
        assert!(signaled(&mut store).is_empty());
        // A default slot before the first takes its node.
        let first = store.create_element("slot");
        store.insert_before(root, first, Some(slots[0])).unwrap();
        assert_eq!(signaled(&mut store), vec![first, slots[0]]);
    }

    #[test]
    fn a_slot_change_undone_before_the_take_still_signals() {
        let mut store = DocumentStore::new();
        let (host, root, _) = host_with_slots(&mut store, &[]);
        let child = store.create_element("b");
        store.append_child(host, child).unwrap();
        store.take_slot_changes();
        // Inserted (gets the child), then renamed (loses it): one signal, as in Chromium.
        let slot = store.create_element("slot");
        store.append_child(root, slot).unwrap();
        store.set_attribute(slot, "name", "none").unwrap();
        assert_eq!(signaled(&mut store), vec![slot]);
        // A subtree without slots changes no slot.
        let plain = store.create_element("div");
        store.append_child(root, plain).unwrap();
        assert!(signaled(&mut store).is_empty());
    }

    #[test]
    fn fallback_changes_signal_a_slot_without_assigned_nodes() {
        let mut store = DocumentStore::new();
        let (host, _, slots) = host_with_slots(&mut store, &["a", ""]);
        let text = store.create_text("x");
        store.append_child(slots[0], text).unwrap();
        assert_eq!(signaled(&mut store), vec![slots[0]]);
        store.set_text_content(text, "y").unwrap();
        assert!(signaled(&mut store).is_empty());
        let child = store.create_element("b");
        store.append_child(host, child).unwrap();
        store.take_slot_changes();
        let fallback = store.create_element("i");
        store.append_child(slots[1], fallback).unwrap();
        assert!(signaled(&mut store).is_empty());
        // A slot outside a shadow tree has no fallback signal.
        let outside = store.create_element("slot");
        store.append_child(store.body(), outside).unwrap();
        let more = store.create_element("i");
        store.append_child(outside, more).unwrap();
        assert!(signaled(&mut store).is_empty());
    }

    #[test]
    fn manual_roots_report_host_children_for_the_runtime() {
        let mut store = DocumentStore::new();
        let (host, root, _) = host_with_slots(&mut store, &[""]);
        store.set_manual_slot_assignment(root);
        let child = store.create_element("b");
        store.append_child(host, child).unwrap();
        assert_eq!(
            store.take_slot_changes(),
            vec![
                (SLOT_SIGNAL_MANUAL_CHILD, child),
                (SLOT_SIGNAL_MANUAL_CHILD, root)
            ]
        );
    }

    #[test]
    fn manual_roots_compare_no_named_assignment() {
        let mut store = DocumentStore::new();
        let (host, root, _) = host_with_slots(&mut store, &[]);
        store.set_manual_slot_assignment(root);
        let child = store.create_element("b");
        store.append_child(host, child).unwrap();
        store.take_slot_changes();
        let slot = store.create_element("slot");
        store.append_child(root, slot).unwrap();
        // The slot is reported for the runtime, which knows its manual assignment.
        assert_eq!(
            store.take_slot_changes(),
            vec![
                (SLOT_SIGNAL_MANUAL_SLOT, slot),
                (SLOT_SIGNAL_MANUAL_SLOT, root)
            ]
        );
    }

    #[test]
    fn an_adopted_host_keeps_its_slots_quiet() {
        let mut source = DocumentStore::new();
        let (host, _, _) = host_with_slots(&mut source, &[""]);
        let child = source.create_element("b");
        source.append_child(host, child).unwrap();
        source.take_slot_changes();
        let mut store = DocumentStore::new();
        let mut pairs = Vec::new();
        let copy = store
            .import_node_from(&source, host, true, true, true, &mut pairs)
            .unwrap();
        assert!(store.take_slot_changes().is_empty());
        let more = store.create_text("t");
        store.append_child(copy, more).unwrap();
        assert_eq!(signaled(&mut store).len(), 1);
    }
}
