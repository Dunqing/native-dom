//! NodeIterator positions the store keeps up to date as nodes are removed, by
//! the DOM Standard's NodeIterator pre-removing steps. Each iterator has its
//! reference and the candidate of a traversal in progress, which a filter that
//! removes nodes can move.
//!
//! Iterators are indexed by root, so a removal visits only the iterators rooted
//! at the removed node's ancestors. Iterators the runtime has dropped stay until
//! their wrappers are collected, and the index keeps them from slowing removals
//! elsewhere in the tree.

use super::*;
use std::sync::Arc;

/// A NodeIterator position: a node, and whether the pointer is before it.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct IteratorPointer {
    pub node: NodeId,
    pub before: bool,
}

#[derive(Clone, Copy, Debug)]
struct NodeIteratorState {
    root: NodeId,
    /// The reference, then the candidate of a traversal in progress.
    pointers: [IteratorPointer; 2],
}

/// The store's node iterators, by handle. A clone of the store starts with none.
#[derive(Debug, Default)]
pub struct NodeIterators {
    slots: Vec<Option<NodeIteratorState>>,
    free: Vec<u32>,
    /// The handles of the live iterators, by root.
    by_root: FxHashMap<NodeId, Vec<u32>>,
    /// The roots, references and candidates of the live iterators, built when reclaiming
    /// needs it and kept until an iterator is created, moves or is released.
    referenced: Option<Arc<FxHashSet<NodeId>>>,
}

impl Clone for NodeIterators {
    fn clone(&self) -> Self {
        Self::default()
    }
}

impl DocumentStore {
    pub fn create_node_iterator(&mut self, root: NodeId) -> u32 {
        let pointer = IteratorPointer {
            node: root,
            before: true,
        };
        let state = Some(NodeIteratorState {
            root,
            pointers: [pointer; 2],
        });
        let iterators = &mut self.node_iterators;
        iterators.referenced = None;
        let handle = match iterators.free.pop() {
            Some(handle) => {
                iterators.slots[handle as usize] = state;
                handle
            }
            None => {
                iterators.slots.push(state);
                (iterators.slots.len() - 1) as u32
            }
        };
        iterators.by_root.entry(root).or_default().push(handle);
        handle
    }

    fn node_iterator_state(&mut self, handle: u32) -> Result<&mut NodeIteratorState, StoreError> {
        // The caller may move a pointer.
        self.node_iterators.referenced = None;
        match self.node_iterators.slots.get_mut(handle as usize) {
            Some(Some(state)) => Ok(state),
            _ => Err(StoreError::InvalidNodeIterator(handle)),
        }
    }

    /// The iterator's reference (`which` 0) or candidate (`which` 1).
    pub fn node_iterator_pointer(
        &mut self,
        handle: u32,
        which: usize,
    ) -> Result<IteratorPointer, StoreError> {
        match self.node_iterators.slots.get(handle as usize) {
            Some(Some(state)) => Ok(state.pointers[which.min(1)]),
            _ => Err(StoreError::InvalidNodeIterator(handle)),
        }
    }

    pub fn set_node_iterator_pointer(
        &mut self,
        handle: u32,
        which: usize,
        pointer: IteratorPointer,
    ) -> Result<(), StoreError> {
        self.node_iterator_state(handle)?.pointers[which.min(1)] = pointer;
        Ok(())
    }

    pub fn release_node_iterator(&mut self, handle: u32) {
        let iterators = &mut self.node_iterators;
        let Some(slot) = iterators.slots.get_mut(handle as usize) else {
            return;
        };
        let Some(state) = slot.take() else {
            return;
        };
        iterators.free.push(handle);
        iterators.referenced = None;
        if let Some(handles) = iterators.by_root.get_mut(&state.root) {
            if let Some(position) = handles.iter().position(|&other| other == handle) {
                handles.swap_remove(position);
            }
            if handles.is_empty() {
                iterators.by_root.remove(&state.root);
            }
        }
    }

    /// One step of the DOM Standard's traverse, skipping nodes `what_to_show`
    /// rejects: from the reference, or from the candidate of the traversal in
    /// progress, to the next node shown, which becomes the candidate, and the
    /// reference too when `accept`. Comment nodes count as shown for
    /// processing instructions too; the runtime tells the two apart.
    pub fn node_iterator_step(
        &mut self,
        handle: u32,
        next: bool,
        what_to_show: u32,
        from_candidate: bool,
        accept: bool,
    ) -> Result<Option<NodeId>, StoreError> {
        const SHOW_PROCESSING_INSTRUCTION: u32 = 0x40;
        let state = match self.node_iterators.slots.get(handle as usize) {
            Some(Some(state)) => *state,
            _ => return Err(StoreError::InvalidNodeIterator(handle)),
        };
        let root = state.root;
        let IteratorPointer {
            mut node,
            mut before,
        } = state.pointers[from_candidate as usize];
        loop {
            if next {
                if before {
                    before = false;
                } else {
                    match self.following_within(node, root) {
                        Some(following) => node = following,
                        None => return Ok(None),
                    }
                }
            } else if before {
                match self.preceding_within(node, root) {
                    Some(preceding) => node = preceding,
                    None => return Ok(None),
                }
            } else {
                before = true;
            }
            let node_type = self.node_type(node)? as u32;
            let shown = (what_to_show >> (node_type - 1)) & 1 == 1
                || (node_type == 8 && what_to_show & SHOW_PROCESSING_INSTRUCTION != 0);
            if shown {
                let pointer = IteratorPointer { node, before };
                let state = self.node_iterator_state(handle)?;
                state.pointers[1] = pointer;
                if accept {
                    state.pointers[0] = pointer;
                }
                return Ok(Some(node));
            }
        }
    }

    /// Makes the candidate of the traversal in progress the reference.
    pub fn accept_node_iterator_candidate(&mut self, handle: u32) -> Result<(), StoreError> {
        let state = self.node_iterator_state(handle)?;
        state.pointers[0] = state.pointers[1];
        Ok(())
    }

    pub(super) fn following_within(&self, node: NodeId, root: NodeId) -> Option<NodeId> {
        let data = self.node(node).ok()?;
        if let Some(child) = data.first_child {
            return Some(child);
        }
        let mut current = node;
        while current != root {
            let data = self.node(current).ok()?;
            if let Some(next) = data.next_sibling {
                return Some(next);
            }
            current = data.parent?;
        }
        None
    }

    fn preceding_within(&self, node: NodeId, root: NodeId) -> Option<NodeId> {
        if node == root {
            return None;
        }
        let data = self.node(node).ok()?;
        let Some(mut previous) = data.previous_sibling else {
            return data.parent;
        };
        while let Some(child) = self.node(previous).ok().and_then(|node| node.last_child) {
            previous = child;
        }
        Some(previous)
    }

    /// The NodeIterator pre-removing steps for `removed`, run before it is
    /// detached. As in Chromium, only removals inside an iterator's root move
    /// its pointers.
    pub(super) fn has_node_iterators(&self) -> bool {
        self.node_iterators.slots.len() > self.node_iterators.free.len()
    }

    pub(super) fn node_iterators_before_remove(&mut self, removed: NodeId) {
        if !self.has_node_iterators() {
            return;
        }
        let mut iterators = std::mem::take(&mut self.node_iterators);
        // Only iterators rooted at an ancestor of `removed` (not at `removed` itself) move.
        let mut ancestor = self.node(removed).ok().and_then(|node| node.parent);
        while let Some(root) = ancestor {
            if let Some(handles) = iterators.by_root.get(&root) {
                for &handle in handles {
                    let Some(state) = iterators.slots[handle as usize].as_mut() else {
                        continue;
                    };
                    for pointer in &mut state.pointers {
                        if self.iterator_pointer_before_remove(root, removed, pointer) {
                            iterators.referenced = None;
                        }
                    }
                }
            }
            ancestor = self.node(root).ok().and_then(|node| node.parent);
        }
        self.node_iterators = iterators;
    }

    /// Moves `pointer` out of `removed`'s subtree. Returns whether it was in it.
    fn iterator_pointer_before_remove(
        &self,
        root: NodeId,
        removed: NodeId,
        pointer: &mut IteratorPointer,
    ) -> bool {
        if !self.is_inclusive_ancestor_of(removed, pointer.node) {
            return false;
        }
        if pointer.before {
            // The first node after `removed`'s subtree, within root.
            let mut current = removed;
            loop {
                if current == root {
                    break;
                }
                let Ok(node) = self.node(current) else { break };
                if let Some(next) = node.next_sibling {
                    pointer.node = next;
                    return true;
                }
                let Some(parent) = node.parent else { break };
                current = parent;
            }
            pointer.before = false;
        }
        let Ok(node) = self.node(removed) else {
            return true;
        };
        pointer.node = match node.previous_sibling {
            Some(mut last) => {
                while let Some(child) = self.node(last).ok().and_then(|node| node.last_child) {
                    last = child;
                }
                last
            }
            None => match node.parent {
                Some(parent) => parent,
                None => return true,
            },
        };
        true
    }
}

impl NodeIterators {
    /// The roots, references and candidates of the live iterators.
    pub(super) fn referenced_nodes(&mut self) -> Arc<FxHashSet<NodeId>> {
        self.referenced
            .get_or_insert_with(|| {
                let mut nodes = FxHashSet::default();
                for state in self.slots.iter().flatten() {
                    nodes.insert(state.root);
                    nodes.extend(state.pointers.iter().map(|pointer| pointer.node));
                }
                Arc::new(nodes)
            })
            .clone()
    }
}
