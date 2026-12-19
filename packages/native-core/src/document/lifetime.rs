//! Freeing removed nodes (docs/design/memory.md).
//!
//! A subtree removed from its parent is freed once nothing can reach it: no JavaScript
//! wrapper or held id for any node in it (the runtime marks those in the link mirror, see
//! [`super::link_mirror`]), and no live range or node iterator pointing into it. Its slots
//! go on a free list with their generation advanced, so an id that outlived its node
//! names no slot instead of the slot's next node.
//!
//! Removal only records the subtree's root. The check and the freeing wait for
//! [`DocumentStore::reclaim_detached`], which the N-API layer calls between operations, so
//! a node a native algorithm detaches and inserts again (a move, the parser's adoption
//! agency) is never freed in between.

use super::{DocumentStore, NodeData, NodeId, NodeIndex, NodeKind, NodeSlot};
use crate::node::{MAX_SMI_GENERATION, SMALL_SLOTS};
use compact_str::CompactString;
use rustc_hash::{FxHashMap, FxHashSet};

/// Scratch lists past this capacity are dropped after a batch rather than kept for the
/// next one, so the document does not keep a large batch's scratch space.
const MAX_KEPT_SCRATCH: usize = 4096;

/// Freed nodes per index key. The last node recorded makes repeated class tokens count
/// once, since freeing visits all tokens of one node together.
type FreedKeys = FxHashMap<CompactString, (NodeId, usize)>;

#[derive(Clone, Debug, Default)]
pub(super) struct FreedIndexKeys {
    tags: FreedKeys,
    ids: FreedKeys,
    classes: FreedKeys,
}

impl FreedIndexKeys {
    fn capacity(&self) -> usize {
        self.tags.capacity() + self.ids.capacity() + self.classes.capacity()
    }
}

/// String growth that makes a wrapper sweep due (`wrapper_sweep_due`).
const SWEEP_STRING_BYTES: usize = 4 * 1024 * 1024;
/// Live-slot growth that makes a wrapper sweep due (`wrapper_sweep_due`), catching
/// detached trees whose strings fit inline (`CompactString`).
const SWEEP_LIVE_SLOTS: usize = 8192;

/// Batches freeing fewer slots than this leave the tables' capacity alone, and a free tail
/// shorter than this stays in the arena, so churn doesn't shrink and regrow them.
const MIN_RELEASED_SLOTS: usize = 4096;

// A released slot's generation is below MAX_SMI_GENERATION, so a byte holds it.
const _: () = assert!(MAX_SMI_GENERATION <= u8::MAX as u32);

/// The generations of the slots [`DocumentStore::release_free_tail`] dropped, by index from
/// `start`, so a slot appended at one of those indexes continues from its old slot's
/// generation: no id of a freed node names a new one, and each index keeps the reuses it
/// had left. Entries below the arena's length are used up; the table is dropped once the
/// arena grows past its end, and an index past it starts at generation 1.
#[derive(Clone, Debug, Default)]
pub(super) struct ReleasedGenerations {
    start: usize,
    generations: Vec<u8>,
}

impl ReleasedGenerations {
    /// The generation for a slot appended at `index`, the arena's length.
    pub(super) fn take(&mut self, index: usize) -> u32 {
        let Some(offset) = index.checked_sub(self.start) else {
            return 1;
        };
        let generation = self
            .generations
            .get(offset)
            .map_or(1, |&generation| u32::from(generation));
        if offset + 1 == self.generations.len() {
            *self = Self::default();
        }
        generation
    }

    /// Records the slots dropped from index `start`, keeping the entries an earlier release
    /// left past them.
    fn release(&mut self, start: usize, dropped: &[super::NodeSlot]) {
        let end = start + dropped.len();
        let kept = if self.generations.is_empty() {
            &[][..]
        } else {
            // The arena is at least `self.start` long, so `end` is too.
            &self.generations[(end - self.start).min(self.generations.len())..]
        };
        let mut generations = Vec::with_capacity(dropped.len() + kept.len());
        // Below MAX_SMI_GENERATION: a tail ends at a slot that reached it.
        generations.extend(dropped.iter().map(|slot| slot.generation as u8));
        generations.extend_from_slice(kept);
        *self = Self { start, generations };
    }

    pub(super) fn capacity(&self) -> usize {
        self.generations.capacity()
    }
}

impl DocumentStore {
    /// Lets the store free removed subtrees. The runtime calls it once it can mark the
    /// nodes it holds (`held_chunk`); until then every node counts as held.
    pub fn enable_node_freeing(&mut self) {
        self.node_freeing = super::FreeingSwitch(true);
    }

    pub fn node_freeing_enabled(&self) -> bool {
        *self.node_freeing
    }

    /// Records a node that just lost its parent, for [`Self::reclaim_detached`].
    pub(super) fn note_detached(&mut self, root: NodeId) {
        // A held node stays held, so its subtree can never be freed: most removals the
        // runtime makes are of nodes it wrapped, and cost one mirror read here.
        if !*self.node_freeing {
            return;
        }
        if self.link_mirror.is_held(root.index()) {
            // Freed once the runtime collects the tree's wrappers (`release_wrappers`).
            self.wrapped_detached.push(root);
        } else {
            self.detached_roots.push(root);
        }
    }

    /// Records a node script just created, which is a detached root until inserted.
    pub fn note_created(&mut self, id: NodeId) {
        if *self.node_freeing {
            self.wrapped_detached.push(id);
        }
    }

    /// The root [`Self::reclaim_detached`] starts from for `id`: past its ancestors,
    /// shadow hosts and template elements.
    fn detached_root_of(&self, id: NodeId) -> Option<NodeId> {
        let mut current = id;
        loop {
            let node = self.node(current).ok()?;
            if let Some(parent) = node.parent {
                current = parent;
            } else if let Some(host) = self.host_of_root(current) {
                current = host;
            } else {
                return Some(current);
            }
        }
    }

    /// Whether the store keeps `id` whatever happens to its wrapper: the runtime pinned
    /// its id, or the store needs it.
    fn is_pinned(&self, id: NodeId) -> bool {
        self.kept_by_store(id)
            || self.link_mirror.is_pinned(id.index())
            || self.live_ranges.references(id)
    }

    /// Whether `id` is past the mirrored range, where the runtime can't mark it, or is
    /// one of the nodes the store itself points to.
    fn kept_by_store(&self, id: NodeId) -> bool {
        id.index() >= SMALL_SLOTS
            || id == self.document_node
            || id == self.document_element
            || id == self.head
            || id == self.body
            || self.selector_target == Some(id)
    }

    /// Pushes `node`'s children, then its template contents, then its shadow root: the
    /// nodes a shadow-including walk that enters template contents visits below `id`.
    fn push_tree_children(&self, id: NodeId, node: &NodeData, out: &mut Vec<NodeId>) {
        let mut child = node.first_child;
        while let Some(child_id) = child {
            out.push(child_id);
            child = self.node(child_id).ok().and_then(|n| n.next_sibling);
        }
        if let NodeKind::Element(element) = &node.kind {
            if let Some(content) = element.template_content {
                out.push(content);
            }
        }
        if !self.shadow_roots.is_empty() {
            if let Some(&shadow) = self.shadow_roots.get(&id) {
                out.push(shadow);
            }
        }
    }

    /// The detached trees with wrapped nodes the runtime may hold weakly: for each tree
    /// that roots a node recorded since the last call, that is detached, and that nothing
    /// but wrappers keeps, its node count and then the JavaScript ids of its wrapped
    /// nodes. A tree with a pinned node, a live range or a node iterator in it is left
    /// out: it stays whatever happens to its wrappers.
    pub fn detached_wrapper_trees(&mut self) -> Vec<u32> {
        self.sweep_string_bytes = self.string_bytes;
        self.sweep_live_slots = self.live_slot_count();
        self.link_mirror
            .write_status(super::link_mirror::STATUS_SWEEP_DUE, 0);
        let mut candidates = std::mem::take(&mut self.wrapped_detached);
        let mut roots: Vec<NodeId> = Vec::with_capacity(candidates.len());
        for &id in &candidates {
            // A tree's wrappers are all strong or all in a group: one grouped is enough.
            if self.node(id).is_err() || self.link_mirror.is_grouped(id.index()) {
                continue;
            }
            if let Some(root) = self.detached_root_of(id) {
                if root != self.document_node {
                    roots.push(root);
                }
            }
        }
        candidates.clear();
        if self.wrapped_detached.is_empty() {
            self.wrapped_detached = candidates;
        }
        roots.sort_unstable_by_key(|id| id.to_js_number());
        roots.dedup();
        let iterators = self.node_iterators.referenced_nodes();
        let mut out = Vec::new();
        let mut subtree = std::mem::take(&mut self.reclaim_scratch);
        'trees: for root in roots {
            subtree.clear();
            subtree.push(root);
            let count_at = out.len();
            out.push(0);
            let mut next = 0;
            while next < subtree.len() {
                let id = subtree[next];
                next += 1;
                if self.is_pinned(id) || iterators.contains(&id) {
                    out.truncate(count_at);
                    continue 'trees;
                }
                if self.link_mirror.is_wrapped(id.index()) {
                    out.push(id.to_js_number() as u32);
                }
                let Ok(node) = self.node(id) else {
                    out.truncate(count_at);
                    continue 'trees;
                };
                self.push_tree_children(id, node, &mut subtree);
            }
            let wrapped = out.len() - count_at - 1;
            if wrapped == 0 {
                out.truncate(count_at);
            } else {
                out[count_at] = wrapped as u32;
            }
        }
        subtree.clear();
        self.reclaim_scratch = subtree;
        out
    }

    /// The JavaScript ids of the wrapped nodes in `id`'s tree, shadow trees and template
    /// contents included, or `None` when the tree is the document's.
    pub fn wrapped_nodes_in_tree(&self, id: NodeId) -> Option<Vec<u32>> {
        let root = self.detached_root_of(id)?;
        if root == self.document_node {
            return None;
        }
        let mut out = Vec::new();
        let mut pending = vec![root];
        while let Some(current) = pending.pop() {
            let Ok(node) = self.node(current) else {
                continue;
            };
            if current.is_small() && self.link_mirror.is_wrapped(current.index()) {
                out.push(current.to_js_number() as u32);
            }
            self.push_tree_children(current, node, &mut pending);
        }
        Some(out)
    }

    /// Clears the wrapper marks of `ids`, whose wrappers the runtime collected, and
    /// records their trees for [`Self::reclaim_detached`]. Ids of freed nodes are skipped.
    pub fn release_wrappers(&mut self, ids: &[u32]) {
        let mut last_root = None;
        for &js in ids {
            let id = NodeId::from_js_number(u64::from(js));
            if self.node(id).is_err() {
                continue;
            }
            self.link_mirror.clear_wrapped(id.index());
            if let Some(root) = self.detached_root_of(id) {
                if root != self.document_node && last_root != Some(root) {
                    last_root = Some(root);
                    self.detached_roots.push(root);
                }
            }
        }
    }

    /// Records the trees of `ids`, whose pins the runtime released (the last static list or
    /// event path naming them was collected), for [`Self::reclaim_detached`] and, when they
    /// have wrappers, for [`Self::detached_wrapper_trees`]. Ids of freed nodes and nodes in
    /// the document's tree are skipped.
    pub fn release_pins(&mut self, ids: &[u32]) {
        if !*self.node_freeing {
            return;
        }
        // A list's ids share ancestors: each node's root is found once.
        let mut roots: FxHashMap<NodeId, NodeId> = FxHashMap::default();
        let mut path: Vec<NodeId> = Vec::new();
        let mut recorded: FxHashSet<NodeId> = FxHashSet::default();
        for &js in ids {
            let id = NodeId::from_js_number(u64::from(js));
            if self.node(id).is_err() {
                continue;
            }
            path.clear();
            let mut current = id;
            let root = loop {
                if let Some(&root) = roots.get(&current) {
                    break Some(root);
                }
                path.push(current);
                let Ok(node) = self.node(current) else {
                    break None;
                };
                if let Some(parent) = node.parent {
                    current = parent;
                } else if let Some(host) = self.host_of_root(current) {
                    current = host;
                } else {
                    break Some(current);
                }
            };
            let Some(root) = root else {
                continue;
            };
            for &node in &path {
                roots.insert(node, root);
            }
            if root != self.document_node && recorded.insert(root) {
                self.detached_roots.push(root);
                self.wrapped_detached.push(root);
            }
        }
    }

    /// Records the parentless nodes among `indexes`, which a parse just created, for
    /// [`Self::reclaim_detached`].
    pub(crate) fn note_parser_roots(&mut self, indexes: impl Iterator<Item = usize>) {
        if !*self.node_freeing {
            return;
        }
        for index in indexes {
            let slot = &self.nodes[index];
            if slot.node.as_ref().is_some_and(|node| node.parent.is_none()) {
                let id = NodeId::new(index, slot.generation);
                self.detached_roots.push(id);
            }
        }
    }

    /// The runtime's held marks for nodes `chunk * 256 ..`, one bit each, which it sets
    /// for every node it wraps or keeps an id for.
    pub fn held_chunk(&mut self, chunk: usize) -> std::sync::Arc<super::link_mirror::LinkChunk> {
        self.link_mirror.held_chunk(chunk)
    }

    /// Whether the nodes' strings grew by [`SWEEP_STRING_BYTES`] or live slots grew by
    /// [`SWEEP_LIVE_SLOTS`] since the runtime last called [`Self::detached_wrapper_trees`].
    /// The runtime sweeps every 4,096 wrappers, and also when this says so: removed trees
    /// holding large text or many unwrapped nodes with inline strings would otherwise stay
    /// alive for thousands of wrapper allocations.
    pub fn wrapper_sweep_due(&mut self) -> bool {
        // Growth from the lowest point since the sweep: freed strings/slots don't count twice.
        self.sweep_string_bytes = self.sweep_string_bytes.min(self.string_bytes);
        let live_slots = self.live_slot_count();
        self.sweep_live_slots = self.sweep_live_slots.min(live_slots);
        self.string_bytes - self.sweep_string_bytes >= SWEEP_STRING_BYTES
            || live_slots - self.sweep_live_slots >= SWEEP_LIVE_SLOTS
    }

    /// How many removed roots are waiting for [`Self::reclaim_detached`].
    pub fn detached_root_count(&self) -> usize {
        self.detached_roots.len()
    }

    /// Whether removals are waiting for [`Self::reclaim_detached`].
    pub fn has_detached_roots(&self) -> bool {
        !self.detached_roots.is_empty()
    }

    /// Frees each recorded subtree that is still a root (no parent, not a shadow root or
    /// template contents) and that nothing holds. Returns how many nodes were freed.
    pub fn reclaim_detached(&mut self) -> usize {
        if self.detached_roots.is_empty() {
            return 0;
        }
        let roots = std::mem::take(&mut self.detached_roots);
        // One batch, so each index list is purged once however many trees go: trees the
        // runtime released after a collection are old, far from the lists' ends.
        let mut subtree = std::mem::take(&mut self.reclaim_scratch);
        subtree.clear();
        let iterators = self.node_iterators.referenced_nodes();
        for &root in &roots {
            let start = subtree.len();
            if !self.collect_unheld_subtree(root, &iterators, &mut subtree) {
                subtree.truncate(start);
                // Kept by a wrapper below an unwrapped root (an innerHTML tree removed after
                // script touched one of its nodes): the wrapper sweep may group the tree, which
                // `note_detached` left out since the root itself had no mark.
                if self.node(root).is_ok_and(|node| node.parent.is_none()) {
                    self.wrapped_detached.push(root);
                }
            }
        }
        // A root recorded twice is collected twice.
        if roots.len() > 1 {
            subtree.sort_unstable_by_key(|id| id.to_js_number());
            subtree.dedup();
        }
        let freed = subtree.len();
        self.free_nodes(&subtree);
        subtree.clear();
        // Keep the scratch lists' capacity for the next batch of removals, unless a large
        // batch left them big.
        if subtree.capacity() <= MAX_KEPT_SCRATCH {
            self.reclaim_scratch = subtree;
        }
        let mut roots = roots;
        roots.clear();
        if self.detached_roots.is_empty() && roots.capacity() <= MAX_KEPT_SCRATCH {
            self.detached_roots = roots;
        }
        if freed >= MIN_RELEASED_SLOTS {
            self.shrink_after_free();
        }
        freed
    }

    /// After a large batch, gives back what freeing left unused: index tables that are
    /// mostly empty, and the free slots at the end of the arena.
    fn shrink_after_free(&mut self) {
        for index in [
            &mut self.tag_index,
            &mut self.id_index,
            &mut self.class_index,
        ] {
            if index.len() * 4 < index.capacity() {
                index.shrink_to_fit();
            }
        }
        if self.free_slots.len() * 2 >= self.nodes.len() {
            self.release_free_tail();
        }
    }

    /// Drops the free slots at the end of the arena (a document emptied after it held a
    /// large tree), so the arena gives their memory back. Their generations stay in
    /// [`ReleasedGenerations`], a byte each, so slots appended there later continue from
    /// them. A retired slot, or one past the Smi generations, ends the tail, since new slots
    /// must keep Smi ids.
    fn release_free_tail(&mut self) {
        let mut len = self.nodes.len();
        while let Some(slot) = len.checked_sub(1).map(|last| &self.nodes[last]) {
            // A free slot's generation is the next one its ids would use; a retired slot's
            // is its last node's.
            if slot.node.is_some() || slot.generation >= MAX_SMI_GENERATION {
                break;
            }
            len -= 1;
        }
        if self.nodes.len() - len < MIN_RELEASED_SLOTS {
            return;
        }
        self.released_generations.release(len, &self.nodes[len..]);
        self.nodes.truncate(len);
        self.nodes.shrink_to_fit();
        self.free_slots.retain(|&index| (index as usize) < len);
        self.free_slots.shrink_to_fit();
    }

    /// Whether JavaScript may hold `id`: it is marked held in the link mirror, past the
    /// mirrored range, or node freeing is off, when the runtime marks nothing.
    pub(crate) fn may_be_held(&self, id: NodeId) -> bool {
        !*self.node_freeing || id.index() >= SMALL_SLOTS || self.link_mirror.is_held(id.index())
    }

    /// Whether JavaScript holds `id` (a wrapper or a kept id), or the store must keep it.
    fn is_held(&self, id: NodeId) -> bool {
        self.kept_by_store(id)
            || self.link_mirror.is_held(id.index())
            || self.live_ranges.references(id)
    }

    /// Appends `root`'s shadow-including subtree, template contents included, to `out` when
    /// `root` is still a detached root and no node in it is held. Returns false, leaving
    /// `out` partly filled, when the subtree must stay.
    fn collect_unheld_subtree(
        &self,
        root: NodeId,
        iterators: &FxHashSet<NodeId>,
        out: &mut Vec<NodeId>,
    ) -> bool {
        let Ok(node) = self.node(root) else {
            return false;
        };
        if node.parent.is_some()
            || self.shadow_hosts.contains_key(&root)
            || self.template_contents.contains_key(&root)
            || self.is_held(root)
        {
            return false;
        }
        let start = out.len();
        out.push(root);
        let mut next = start;
        while next < out.len() {
            let id = out[next];
            next += 1;
            let Ok(node) = self.node(id) else {
                return false;
            };
            if next > start + 1 && self.is_held(id) {
                return false;
            }
            if iterators.contains(&id) {
                return false;
            }
            self.push_tree_children(id, node, out);
        }
        true
    }

    /// Frees `nodes`, which [`Self::collect_unheld_subtree`] found unreachable, dropping
    /// every side table entry for them.
    fn free_nodes(&mut self, nodes: &[NodeId]) {
        let mut keys = self.reclaim_keys.take();
        let mut handlers = self.event_handler_attributes;
        let mut disabled = self.disabled_attributes;
        let mut contenteditables = self.contenteditable_attributes;
        let mut fieldsets = self.fieldset_count;
        let mut forms = self.form_count;
        let mut sheet_owners = self.sheet_owner_elements;
        let mut string_bytes = self.string_bytes;
        for &id in nodes {
            if let Ok(node) = self.node(id) {
                string_bytes = string_bytes.saturating_sub(node.kind.string_heap_bytes());
                if let NodeKind::Element(element) = &node.kind {
                    // The counter is only a hint, but one freed inline handler left it on for
                    // the document's life.
                    if handlers != 0 {
                        handlers = handlers.saturating_sub(
                            element
                                .attributes
                                .keys()
                                .filter(|name| super::is_event_handler_attribute(name))
                                .count(),
                        );
                    }
                    if disabled != 0 && element.attributes.get("disabled").is_some() {
                        disabled -= 1;
                    }
                    if contenteditables != 0 && element.attributes.get("contenteditable").is_some()
                    {
                        contenteditables -= 1;
                    }
                    if fieldsets != 0 && element.local_name == html5ever::local_name!("fieldset") {
                        fieldsets -= 1;
                    }
                    if forms != 0 && element.local_name == html5ever::local_name!("form") {
                        forms -= 1;
                    }
                    if sheet_owners != 0 && super::sheet_owners::is_sheet_owner(element) {
                        sheet_owners -= 1;
                    }
                    // Group as we go so a shared tag or class needs one key for the batch.
                    let keys = keys.get_or_insert_with(Box::default);
                    record_freed_key(&mut keys.tags, &element.local_name, id);
                    if let Some(value) = element.attributes.get("id") {
                        record_freed_key(&mut keys.ids, value, id);
                    }
                    if let Some(value) = element.attributes.get("class") {
                        for token in value.split_ascii_whitespace() {
                            record_freed_key(&mut keys.classes, token, id);
                        }
                    }
                }
            }
            self.forget_side_tables(id);
            let index = id.index();
            let slot = &mut self.nodes[index];
            slot.node = None;
            slot.child_count = 0;
            self.link_mirror.clear(index);
            self.freed_slots.push(index as u32);
            // A slot inside the Smi range stops at MAX_SMI_GENERATION, so its ids never
            // repeat; slots past it use the wide id form and can count further.
            let last = if index < SMALL_SLOTS {
                MAX_SMI_GENERATION
            } else {
                u32::MAX - 1
            };
            if slot.generation < last {
                slot.generation += 1;
                self.free_slots.push(index as u32);
            }
        }
        self.event_handler_attributes = handlers;
        self.disabled_attributes = disabled;
        self.contenteditable_attributes = contenteditables;
        self.fieldset_count = fieldsets;
        self.form_count = forms;
        self.sheet_owner_elements = sheet_owners;
        self.string_bytes = string_bytes;
        if !nodes.is_empty() {
            self.sync_all_status_words();
        }
        if let Some(mut keys) = keys {
            remove_freed_keys(&mut self.tag_index, &mut keys.tags, &self.nodes);
            remove_freed_keys(&mut self.id_index, &mut keys.ids, &self.nodes);
            remove_freed_keys(&mut self.class_index, &mut keys.classes, &self.nodes);
            if keys.capacity() <= MAX_KEPT_SCRATCH {
                self.reclaim_keys = Some(keys);
            }
        }
    }

    fn forget_side_tables(&mut self, id: NodeId) {
        self.selector_form_states.remove(&id);
        self.checked_candidates.remove(&id);
        self.control_states.remove(&id);
        self.image_natural_sizes.remove(&id);
        self.selector_focus.retain(|&focus| focus != id);
        self.selector_active.retain(|&active| active != id);
        self.selector_hover.retain(|&hover| hover != id);
        if let Some(shadow) = self.shadow_roots.remove(&id) {
            self.shadow_hosts.remove(&shadow);
            self.forget_slot_tree(shadow);
        }
        self.undefined_custom_elements.remove(&id);
        self.custom_states.remove(&id);
        self.top_layer.retain(|entry| entry.id != id);
        self.template_contents.remove(&id);
        self.constructed_custom_elements.remove(&id);
        self.is_values.remove(&id);
        if !self.element_names.is_empty() {
            self.element_names.remove(&id);
        }
        if !self.parser_form_owners.is_empty() {
            self.parser_form_owners.remove(&id);
        }
        self.cdata_sections.remove(&id);
        if !self.processing_instructions.is_empty() {
            self.processing_instructions.remove(&id);
        }
        self.namespaced_xml_lang.remove(&id);
        if !self.deferred_style_flags.is_empty() {
            self.deferred_style_flags.remove(&id);
        }
        self.unsynced_style_attributes.get_mut().remove(&id);
        self.children_stamps.remove(&id);
    }

    /// Slot indexes freed since the last call, for the style and layout engines, which
    /// index their own tables by slot.
    pub fn take_freed_slots(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.freed_slots)
    }

    /// The next slot for a new node: the most recently freed one, if any.
    pub(super) fn reusable_slot(&mut self) -> Option<usize> {
        self.free_slots.pop().map(|index| index as usize)
    }

    /// Slots that aren't free: the store's nodes, and the retired slots, which keep an
    /// empty record.
    pub fn live_slot_count(&self) -> usize {
        self.nodes.len() - self.free_slots.len()
    }

    /// Live and free slot counts, for tests and probes.
    pub fn slot_counts(&self) -> (usize, usize) {
        (self.nodes.len(), self.free_slots.len())
    }
}

fn record_freed_key(keys: &mut FreedKeys, key: &str, id: NodeId) {
    if let Some((last, count)) = keys.get_mut(key) {
        if *last != id {
            *last = id;
            *count += 1;
        }
    } else {
        keys.insert(CompactString::from(key), (id, 1));
    }
}

fn remove_freed_keys(index: &mut NodeIndex, keys: &mut FreedKeys, nodes: &[NodeSlot]) {
    if keys.is_empty() {
        return;
    }
    for (key, (_, freed)) in keys.drain() {
        if let Some(ids) = index.get_mut(key.as_str()) {
            remove_freed_entries(ids, freed, nodes);
            if ids.is_empty() {
                index.remove(key.as_str());
            }
        }
    }
}

/// Removes the `freed` entries of `ids` whose nodes were just freed, keeping the others in
/// order. Freed nodes are usually recent, near the end of the list, so one pass back from
/// the end packs the kept entries toward the end until it has met every freed one, and
/// one move closes the gap: freeing old nodes costs one pass over the list, not one per
/// node.
fn remove_freed_entries(ids: &mut super::IndexList, freed: usize, nodes: &[super::NodeSlot]) {
    let len = ids.len();
    // Kept entries go to `ids[kept..len]`, below which `ids[read..kept]` is free.
    let (mut read, mut kept, mut found) = (len, len, 0);
    while read > 0 && found < freed {
        read -= 1;
        let id = ids[read];
        if super::node_in(nodes, id).is_some() {
            kept -= 1;
            ids[kept] = id;
        } else {
            found += 1;
        }
    }
    ids.copy_within(kept..len, read);
    ids.truncate(read + (len - kept));
}

#[cfg(test)]
impl DocumentStore {
    /// What the runtime does when it keeps `id` without a wrapper.
    pub(crate) fn pin_for_test(&mut self, id: NodeId) {
        let nodes = super::link_mirror::LINK_CHUNK_NODES;
        let chunk = self.held_chunk(id.index() / nodes);
        let bit = id.index() % nodes;
        // SAFETY: a test-only write to the chunk, as the runtime makes between calls.
        unsafe {
            let p = chunk
                .as_ptr()
                .add(super::link_mirror::HELD_WORDS + bit / 32);
            p.write(p.read() | (1 << (bit % 32)));
        }
    }

    /// What the runtime does when the last holder of a pinned `id` is collected.
    pub(crate) fn unpin_for_test(&mut self, id: NodeId) {
        let nodes = super::link_mirror::LINK_CHUNK_NODES;
        let chunk = self.held_chunk(id.index() / nodes);
        let bit = id.index() % nodes;
        // SAFETY: a test-only write to the chunk, as the runtime makes between calls.
        unsafe {
            let p = chunk
                .as_ptr()
                .add(super::link_mirror::HELD_WORDS + bit / 32);
            p.write(p.read() & !(1 << (bit % 32)));
        }
    }

    /// What the runtime does when it wraps or keeps `id`.
    pub(crate) fn mark_held_for_test(&mut self, id: NodeId) {
        let nodes = super::link_mirror::LINK_CHUNK_NODES;
        let chunk = self.held_chunk(id.index() / nodes);
        let bit = id.index() % nodes;
        // SAFETY: a test-only write to the chunk, as the runtime makes between calls.
        unsafe {
            let p = chunk.as_ptr().add(bit / 32);
            p.write(p.read() | (1 << (bit % 32)));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::BoundaryPoint;

    /// A store that frees, with its first chunk mirrored as the runtime has it.
    fn freeing_store() -> DocumentStore {
        let mut store = DocumentStore::new();
        store.link_chunk(0);
        store.enable_node_freeing();
        store
    }

    fn card(store: &mut DocumentStore, parent: NodeId) -> NodeId {
        let card = store.create_element("div");
        store.set_attribute(card, "class", "card big").unwrap();
        store.set_attribute(card, "id", "c").unwrap();
        let span = store.create_element("span");
        let text = store.create_text("x");
        store.append_child(span, text).unwrap();
        store.append_child(card, span).unwrap();
        store.append_child(parent, card).unwrap();
        card
    }

    #[test]
    fn a_shorter_release_keeps_the_generations_an_earlier_one_left() {
        let slots = |generations: std::ops::Range<u32>| {
            generations
                .map(|generation| crate::document::NodeSlot {
                    generation,
                    child_count: 0,
                    node: None,
                })
                .collect::<Vec<_>>()
        };
        let mut released = ReleasedGenerations::default();
        // Indexes 10..30 released at generations 10..30.
        released.release(10, &slots(10..30));
        // The arena grows back to 20, then 5..20 is released at generations 100..115.
        for index in 10..20 {
            assert_eq!(released.take(index), index as u32);
        }
        released.release(5, &slots(100..115));
        let taken: Vec<u32> = (5..30).map(|index| released.take(index)).collect();
        let expected: Vec<u32> = (100..115).chain(20..30).collect();
        assert_eq!(taken, expected);
        // Past its end, the table is gone and slots start at 1.
        assert_eq!(released.capacity(), 0);
        assert_eq!(released.take(30), 1);
    }

    #[test]
    fn emptying_a_large_document_gives_its_memory_back() {
        let mut store = freeing_store();
        let body = store.body();
        let start = store.arena_len();
        let n = 20_000;
        for i in 0..n {
            let element = store.create_element("div");
            store
                .set_attribute(element, "class", format!("row r{}", i % 100))
                .unwrap();
            store
                .set_attribute(element, "id", format!("id{i}"))
                .unwrap();
            store
                .set_attribute(element, "title", "x".repeat(40))
                .unwrap();
            store.append_child(body, element).unwrap();
            let text = store.create_text(format!("cell {i} {}", "y".repeat(40)));
            store.append_child(element, text).unwrap();
        }
        assert!(store.string_bytes() >= 2 * n * 40);
        store.clear_children(body).unwrap();
        assert_eq!(store.reclaim_detached(), 2 * n);
        // The free tail is gone, and with it the arena's capacity.
        assert_eq!(store.arena_len(), start);
        assert!(store.nodes.capacity() < start + MIN_RELEASED_SLOTS);
        assert!(store.free_slots.capacity() < MIN_RELEASED_SLOTS);
        assert!(
            store.id_index.capacity() < 64,
            "{}",
            store.id_index.capacity()
        );
        assert!(store.class_index.capacity() < 64);
        assert!(store
            .reclaim_keys
            .as_deref()
            .is_none_or(|keys| keys.capacity() <= MAX_KEPT_SCRATCH));
        assert!(store.reclaim_scratch.capacity() <= MAX_KEPT_SCRATCH);
        assert!(store.detached_roots.capacity() <= MAX_KEPT_SCRATCH);
        assert_eq!(store.string_bytes(), 0);
        // New slots start above the dropped slots' generations, so the ids of freed nodes
        // never name a new node.
        let element = store.create_element("p");
        assert_eq!(element.index(), start);
        assert!(element.generation() > 1);
        assert_eq!(store.elements_by_class("row"), Vec::new());
    }

    #[test]
    fn freeing_the_last_inline_handler_turns_the_handler_hint_off() {
        let mut store = freeing_store();
        let body = store.body();
        let button = store.create_element("button");
        store.set_attribute(button, "onclick", "a()").unwrap();
        store.set_attribute(button, "onfocus", "b()").unwrap();
        let kept = store.create_element("div");
        store.set_attribute(kept, "onclick", "c()").unwrap();
        store.append_child(body, button).unwrap();
        store.append_child(body, kept).unwrap();
        store.remove_child(body, button).unwrap();
        store.reclaim_detached();
        assert!(store.may_have_event_handler_attributes());
        store.remove_child(body, kept).unwrap();
        store.reclaim_detached();
        assert!(!store.may_have_event_handler_attributes());
    }

    #[test]
    fn freeing_old_or_recent_nodes_keeps_the_other_index_entries_in_order() {
        // Freed entries at the front, the middle and the end of long index lists: each
        // list keeps its live entries, in order, whatever the share freed.
        for (before, freed, after) in [(0, 30, 300), (300, 30, 0), (150, 30, 150), (5, 300, 5)] {
            let mut store = freeing_store();
            let body = store.body();
            let mut live = Vec::new();
            let mut add = |store: &mut DocumentStore, parent: NodeId, keep: bool| {
                let element = store.create_element("div");
                store.set_attribute(element, "class", "c d c").unwrap();
                store.append_child(parent, element).unwrap();
                if keep {
                    live.push(element);
                }
            };
            for _ in 0..before {
                add(&mut store, body, true);
            }
            let holder = store.create_element("section");
            store.append_child(body, holder).unwrap();
            for _ in 0..freed {
                add(&mut store, holder, false);
            }
            for _ in 0..after {
                add(&mut store, body, true);
            }
            store.remove_child(body, holder).unwrap();
            assert_eq!(store.reclaim_detached(), freed + 1);
            assert_eq!(store.elements_by_class("c"), live);
            assert_eq!(store.elements_by_class("d"), live);
            assert_eq!(store.elements_by_tag_name("div"), live);
            assert!(store.elements_by_tag_name("section").is_empty());
        }
    }

    #[test]
    fn cleared_children_nothing_holds_are_freed_and_their_slots_reused() {
        let mut store = freeing_store();
        let body = store.body();
        let old = card(&mut store, body);
        let (slots, _) = store.slot_counts();
        store.clear_children(body).unwrap();
        assert_eq!(store.reclaim_detached(), 3);
        assert!(store.node(old).is_err());
        assert!(store.elements_by_tag_name("span").is_empty());
        assert!(store
            .element_by_id(store.document_node(), "c")
            .unwrap()
            .is_none());
        assert!(store.elements_by_class("card").is_empty());
        let new = card(&mut store, body);
        assert_eq!(
            store.slot_counts(),
            (slots, 0),
            "the new card took the freed slots"
        );
        assert_ne!(new.to_js_number(), old.to_js_number());
        assert!(new.to_js_number() < 1 << 31, "reused ids stay Smis");
        assert_eq!(NodeId::from_js_number(new.to_js_number()), new);
        assert!(store.node(old).is_err());
    }

    #[test]
    fn upper_case_id_and_class_attributes_are_not_indexed() {
        // Freeing unindexes only `id` and `class`, so indexing `ID` or `CLASS` left
        // entries for freed nodes that made later lookups fail with InvalidNode.
        let mut store = freeing_store();
        let body = store.body();
        let g = store.create_element("g");
        store.set_attribute(g, "ID", "upp").unwrap();
        store.set_attribute(g, "CLASS", "UPC").unwrap();
        store.append_child(body, g).unwrap();
        assert!(store.elements_by_id("upp").is_empty());
        assert!(store.elements_by_class("UPC").is_empty());
        store.remove_attribute(g, "ID").unwrap();
        store.set_attribute(g, "ID", "again").unwrap();
        store.clear_children(body).unwrap();
        assert_eq!(store.reclaim_detached(), 1);
        let root = store.document_node();
        assert_eq!(store.element_by_id(root, "upp").unwrap(), None);
        assert_eq!(store.element_by_id(root, "again").unwrap(), None);
        assert!(store
            .elements_by_class_name(root, "UPC")
            .unwrap()
            .is_empty());
    }

    #[test]
    fn wrapped_detached_trees_are_listed_and_freed_once_released() {
        let mut store = freeing_store();
        let body = store.body();
        let a = card(&mut store, body);
        let span = store.node(a).unwrap().first_child.unwrap();
        store.mark_held_for_test(a);
        store.mark_held_for_test(span);
        let b = card(&mut store, body);
        store.mark_held_for_test(b);
        store.remove_child(body, a).unwrap();
        store.remove_child(body, b).unwrap();
        // A pinned node keeps its tree whatever happens to the wrappers: b's is left out.
        let b_text = store
            .node(store.node(b).unwrap().first_child.unwrap())
            .unwrap()
            .first_child
            .unwrap();
        store.pin_for_test(b_text);
        let js = |id: NodeId| id.to_js_number() as u32;
        let trees = store.detached_wrapper_trees();
        assert_eq!(trees, vec![2, js(a), js(span)]);
        assert!(store.detached_wrapper_trees().is_empty(), "listed once");
        assert_eq!(store.reclaim_detached(), 0);
        assert_eq!(
            store.wrapped_nodes_in_tree(span),
            Some(vec![js(a), js(span)])
        );
        assert_eq!(store.wrapped_nodes_in_tree(body), None);
        store.release_wrappers(&[js(a), js(span)]);
        assert_eq!(store.reclaim_detached(), 3);
        assert!(store.node(a).is_err());
        // Ids of freed nodes are skipped.
        store.release_wrappers(&[js(a)]);
        assert_eq!(store.reclaim_detached(), 0);
        assert!(store.node(b).is_ok());
    }

    #[test]
    fn trees_kept_by_a_wrapper_below_their_root_go_to_the_sweep() {
        let mut store = freeing_store();
        let body = store.body();
        let js = |id: NodeId| id.to_js_number() as u32;
        let a = card(&mut store, body);
        let span = store.node(a).unwrap().first_child.unwrap();
        store.mark_held_for_test(span);
        store.remove_child(body, a).unwrap();
        assert!(
            store.detached_wrapper_trees().is_empty(),
            "the root had no mark"
        );
        assert_eq!(store.reclaim_detached(), 0);
        assert_eq!(store.detached_wrapper_trees(), vec![1, js(span)]);
        store.release_wrappers(&[js(span)]);
        assert_eq!(store.reclaim_detached(), 3);
    }

    #[test]
    fn released_pins_let_their_trees_go() {
        let mut store = freeing_store();
        let body = store.body();
        let js = |id: NodeId| id.to_js_number() as u32;
        // An unwrapped tree a static list names, and a wrapped one an event path names.
        let a = card(&mut store, body);
        let a_span = store.node(a).unwrap().first_child.unwrap();
        store.pin_for_test(a);
        store.pin_for_test(a_span);
        let b = card(&mut store, body);
        let b_span = store.node(b).unwrap().first_child.unwrap();
        store.mark_held_for_test(b);
        store.pin_for_test(b_span);
        let connected = card(&mut store, body);
        store.pin_for_test(connected);
        store.remove_child(body, a).unwrap();
        store.remove_child(body, b).unwrap();
        assert_eq!(store.reclaim_detached(), 0);
        assert!(
            store.detached_wrapper_trees().is_empty(),
            "pinned trees stay strong"
        );
        for id in [a, a_span, b_span, connected] {
            store.unpin_for_test(id);
        }
        store.release_pins(&[js(a), js(a_span), js(b_span), js(connected)]);
        assert_eq!(store.detached_wrapper_trees(), vec![1, js(b)]);
        assert_eq!(store.reclaim_detached(), 3, "a's tree, recorded once");
        assert!(store.node(a).is_err());
        assert!(store.node(b).is_ok() && store.node(connected).is_ok());
        // Ids of freed nodes are skipped.
        store.release_pins(&[js(a)]);
        assert_eq!(store.reclaim_detached(), 0);
    }

    #[test]
    fn created_nodes_and_template_contents_go_with_their_tree() {
        let mut store = freeing_store();
        let template = store.create_element("template");
        store.note_created(template);
        let content = store.create_document_fragment();
        store.set_template_content(template, content).unwrap();
        let inner = store.create_element("i");
        store.append_child(content, inner).unwrap();
        store.mark_held_for_test(template);
        store.mark_held_for_test(inner);
        let js = |id: NodeId| id.to_js_number() as u32;
        assert_eq!(
            store.detached_wrapper_trees(),
            vec![2, js(template), js(inner)]
        );
        assert_eq!(
            store.wrapped_nodes_in_tree(content),
            Some(vec![js(template), js(inner)])
        );
        store.release_wrappers(&[js(inner), js(template)]);
        assert_eq!(store.reclaim_detached(), 3);
    }

    #[test]
    fn held_nodes_keep_their_subtree() {
        let mut store = freeing_store();
        let body = store.body();
        let card_id = card(&mut store, body);
        let text = store
            .node(store.node(card_id).unwrap().first_child.unwrap())
            .unwrap()
            .first_child
            .unwrap();
        store.mark_held_for_test(text);
        store.clear_children(body).unwrap();
        assert_eq!(store.reclaim_detached(), 0);
        assert!(store.node(card_id).is_ok());
    }

    #[test]
    fn nothing_is_freed_until_enabled_or_while_reattached() {
        let mut store = DocumentStore::new();
        let body = store.body();
        let a = card(&mut store, body);
        store.clear_children(body).unwrap();
        assert_eq!(store.reclaim_detached(), 0);
        assert!(store.node(a).is_ok());

        let mut store = freeing_store();
        let body = store.body();
        let a = card(&mut store, body);
        let div = store.create_element("div");
        store.append_child(body, div).unwrap();
        store.clear_children(body).unwrap();
        // Moved back in before the reclaim, as a native move would.
        store.append_child(div, a).unwrap();
        store.mark_held_for_test(div);
        assert_eq!(store.reclaim_detached(), 0);
        assert!(store.node(a).is_ok());
    }

    #[test]
    fn live_ranges_pin_the_subtree() {
        let mut store = freeing_store();
        let body = store.body();
        let a = card(&mut store, body);
        let span = store.node(a).unwrap().first_child.unwrap();
        store.remove_child(body, a).unwrap();
        // A range made inside the removed subtree afterwards (removal itself moves
        // boundaries out of it).
        store.create_live_range(
            BoundaryPoint {
                node: span,
                offset: 0,
            },
            BoundaryPoint {
                node: span,
                offset: 0,
            },
        );
        assert_eq!(store.reclaim_detached(), 0);
        assert!(store.node(span).is_ok());
    }

    #[test]
    fn the_parser_takes_freed_slots() {
        let mut store = freeing_store();
        let body = store.body();
        card(&mut store, body);
        store.clear_children(body).unwrap();
        store.reclaim_detached();
        let (slots, _) = store.slot_counts();
        crate::parser::set_html_fragment(&mut store, body, "<p>a</p><svg><g/></svg>", "body")
            .unwrap();
        assert!(store.slot_counts().0 < slots + 5);
        assert_eq!(
            crate::serializer::serialize_children(&store, body).unwrap(),
            "<p>a</p><svg><g></g></svg>"
        );
    }

    #[test]
    fn slots_retire_at_the_last_smi_generation() {
        let mut store = freeing_store();
        let body = store.body();
        let mut last = None;
        for _ in 0..(MAX_SMI_GENERATION + 3) {
            let p = store.create_element("p");
            store.append_child(body, p).unwrap();
            assert!(p.to_js_number() < 1 << 31);
            if let Some(last) = last {
                assert_ne!(last, p.to_js_number());
            }
            last = Some(p.to_js_number());
            store.clear_children(body).unwrap();
            store.reclaim_detached();
        }
    }
}
