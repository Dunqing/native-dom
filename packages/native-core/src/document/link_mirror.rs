//! A copy of every node's tree links in memory JavaScript reads directly, so the runtime's
//! `parentNode`, `firstChild`, `nextSibling` and similar getters don't make a napi call per
//! read (docs/design/performance.md, "Count napi calls first").
//!
//! The links live in fixed-size chunks of [`LINK_CHUNK_NODES`] nodes, [`LINK_SLOTS`] `u32`s
//! per node: parent, first child, last child, previous sibling, next sibling and, for a
//! shadow root, its host. Each value is the linked node's JavaScript id
//! ([`NodeId::to_js_number`]), 0 for none, or [`LINK_UNKNOWN`] when the id doesn't fit a
//! `u32` and the runtime must ask the store. A chunk is allocated only when the runtime asks
//! for it, and is then kept up to date by every link write, so a store nobody reads through
//! JavaScript pays nothing. Chunks never move or shrink: the store growing appends chunks,
//! and a typed array over a chunk stays valid for as long as JavaScript holds it, since the
//! array's finalizer owns a reference to the chunk.

use super::{DocumentStore, NodeData, NodeId, NodeSlot};
use std::{
    fmt,
    ops::{Deref, DerefMut},
    ptr::NonNull,
    sync::Arc,
};

pub(crate) const LINK_CHUNK_NODES: usize = 1024;
pub(crate) const LINK_SLOTS: usize = 6;
pub(crate) const LINK_UNKNOWN: u32 = u32::MAX;
const CHUNK_LEN: usize = LINK_CHUNK_NODES * LINK_SLOTS;
const HOST_SLOT: usize = 5;

/// One chunk's memory, freed when the store and every typed array over it are gone.
pub struct LinkChunk {
    data: NonNull<u32>,
    len: usize,
}

// SAFETY: the chunk is plain memory. The store writes it and JavaScript reads it on the
// thread that owns the store's `NativeDocument`; nothing else touches it.
unsafe impl Send for LinkChunk {}
unsafe impl Sync for LinkChunk {}

impl LinkChunk {
    fn new() -> Self {
        Self::with_len(CHUNK_LEN)
    }

    fn with_len(len: usize) -> Self {
        let data: Box<[u32]> = vec![0; len].into_boxed_slice();
        // SAFETY: a boxed slice's pointer is non-null.
        let data = unsafe { NonNull::new_unchecked(Box::into_raw(data).cast::<u32>()) };
        Self { data, len }
    }

    /// The chunk's memory, for a typed array over it.
    pub fn as_ptr(&self) -> *mut u32 {
        self.data.as_ptr()
    }

    pub fn len(&self) -> usize {
        self.len
    }

    fn read(&self, offset: usize) -> u32 {
        debug_assert!(offset < self.len);
        // SAFETY: in bounds; JavaScript writes the chunk only between native calls on this
        // thread.
        unsafe { self.data.as_ptr().add(offset).read() }
    }

    fn write(&self, offset: usize, value: u32) {
        debug_assert!(offset < self.len);
        // SAFETY: in bounds; no Rust reference into the chunk exists, and JavaScript only
        // reads it between native calls on this thread.
        unsafe { self.data.as_ptr().add(offset).write(value) }
    }
}

impl Drop for LinkChunk {
    fn drop(&mut self) {
        // SAFETY: `data` came from `Box::into_raw` of a `len` slice in `with_len`.
        unsafe {
            drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(
                self.data.as_ptr(),
                self.len,
            )));
        }
    }
}

#[derive(Default)]
pub struct LinkMirror {
    chunks: Vec<Option<Arc<LinkChunk>>>,
    /// The runtime's held marks, three bits per node, in chunks of [`LINK_CHUNK_NODES`]
    /// nodes: the first [`HELD_WORDS`] words mark nodes with a wrapper, which the runtime
    /// clears when a detached tree's wrappers are collected, and the next [`HELD_WORDS`]
    /// pin nodes whose ids it keeps without a wrapper, for good, and the last
    /// [`HELD_WORDS`] mark wrappers it holds weakly. The store never frees a wrapped or
    /// pinned node (`lifetime`). A chunk the runtime never asked for has no marks.
    held: Vec<Option<Arc<LinkChunk>>>,
}

/// A cloned store starts without a mirror: its runtime asks for its own chunks.
impl Clone for LinkMirror {
    fn clone(&self) -> Self {
        Self::default()
    }
}

/// Words of one kind of held mark per chunk.
pub(crate) const HELD_WORDS: usize = LINK_CHUNK_NODES / 32;
/// Words after the pins mark wrapped nodes the runtime holds weakly, in a group
/// (`wrapper-groups.ts`): their tree needs no sweep.
const GROUPED_OFFSET: usize = HELD_WORDS * 2;
const HELD_CHUNK_LEN: usize = HELD_WORDS * 3;

impl fmt::Debug for LinkMirror {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let live = self.chunks.iter().filter(|c| c.is_some()).count();
        f.debug_struct("LinkMirror").field("chunks", &live).finish()
    }
}

fn js_link(id: Option<NodeId>) -> u32 {
    match id {
        None => 0,
        Some(id) if id.is_small() => id.to_js_number() as u32,
        Some(_) => LINK_UNKNOWN,
    }
}

impl LinkMirror {
    fn chunk_for(&self, index: usize) -> Option<&LinkChunk> {
        self.chunks
            .get(index / LINK_CHUNK_NODES)
            .and_then(|chunk| chunk.as_deref())
    }

    fn write_links(&self, index: usize, node: &NodeData) {
        if let Some(chunk) = self.chunk_for(index) {
            let base = (index % LINK_CHUNK_NODES) * LINK_SLOTS;
            chunk.write(base, js_link(node.parent));
            chunk.write(base + 1, js_link(node.first_child));
            chunk.write(base + 2, js_link(node.last_child));
            chunk.write(base + 3, js_link(node.previous_sibling));
            chunk.write(base + 4, js_link(node.next_sibling));
        }
    }

    fn write_host(&self, index: usize, host: Option<NodeId>) {
        if let Some(chunk) = self.chunk_for(index) {
            chunk.write(
                (index % LINK_CHUNK_NODES) * LINK_SLOTS + HOST_SLOT,
                js_link(host),
            );
        }
    }

    fn held_for(&self, index: usize) -> Option<&LinkChunk> {
        self.held
            .get(index / LINK_CHUNK_NODES)
            .and_then(|chunk| chunk.as_deref())
    }

    /// Whether the runtime marked the node at `index` as held, wrapped or pinned.
    pub(crate) fn is_held(&self, index: usize) -> bool {
        self.held_for(index).is_some_and(|chunk| {
            let bit = index % LINK_CHUNK_NODES;
            (chunk.read(bit / 32) | chunk.read(HELD_WORDS + bit / 32)) & (1 << (bit % 32)) != 0
        })
    }

    /// Whether the runtime pinned the node at `index`: it keeps the id without a wrapper.
    pub(crate) fn is_pinned(&self, index: usize) -> bool {
        self.held_for(index).is_some_and(|chunk| {
            let bit = index % LINK_CHUNK_NODES;
            chunk.read(HELD_WORDS + bit / 32) & (1 << (bit % 32)) != 0
        })
    }

    /// Whether the node at `index` has a wrapper mark.
    pub(crate) fn is_wrapped(&self, index: usize) -> bool {
        self.held_for(index).is_some_and(|chunk| {
            let bit = index % LINK_CHUNK_NODES;
            chunk.read(bit / 32) & (1 << (bit % 32)) != 0
        })
    }

    /// Whether the runtime holds the wrapper of the node at `index` weakly, in a group.
    pub(crate) fn is_grouped(&self, index: usize) -> bool {
        self.held_for(index).is_some_and(|chunk| {
            let bit = index % LINK_CHUNK_NODES;
            chunk.read(GROUPED_OFFSET + bit / 32) & (1 << (bit % 32)) != 0
        })
    }

    /// Clears the wrapper and group marks of the node at `index`, whose wrapper was
    /// collected.
    pub(crate) fn clear_wrapped(&self, index: usize) {
        if let Some(chunk) = self.held_for(index) {
            let bit = index % LINK_CHUNK_NODES;
            let mask = !(1 << (bit % 32));
            chunk.write(bit / 32, chunk.read(bit / 32) & mask);
            let grouped = GROUPED_OFFSET + bit / 32;
            chunk.write(grouped, chunk.read(grouped) & mask);
        }
    }

    /// Zeroes a freed slot's links and held marks.
    pub(crate) fn clear(&self, index: usize) {
        if let Some(chunk) = self.chunk_for(index) {
            let base = (index % LINK_CHUNK_NODES) * LINK_SLOTS;
            for slot in 0..LINK_SLOTS {
                chunk.write(base + slot, 0);
            }
        }
        if let Some(chunk) = self.held_for(index) {
            let bit = index % LINK_CHUNK_NODES;
            let mask = !(1 << (bit % 32));
            chunk.write(bit / 32, chunk.read(bit / 32) & mask);
            chunk.write(
                HELD_WORDS + bit / 32,
                chunk.read(HELD_WORDS + bit / 32) & mask,
            );
        }
    }

    /// The held-mark chunk `chunk`, allocated on first use.
    pub(crate) fn held_chunk(&mut self, chunk: usize) -> Arc<LinkChunk> {
        if self.held.len() <= chunk {
            self.held.resize(chunk + 1, None);
        }
        self.held[chunk]
            .get_or_insert_with(|| Arc::new(LinkChunk::with_len(HELD_CHUNK_LEN)))
            .clone()
    }
}

/// A node borrowed for link writes; its links are copied to the mirror when it is dropped.
pub(crate) struct LinksMut<'a> {
    node: &'a mut NodeData,
    mirror: &'a LinkMirror,
    index: usize,
}

impl Deref for LinksMut<'_> {
    type Target = NodeData;
    fn deref(&self) -> &NodeData {
        self.node
    }
}

impl DerefMut for LinksMut<'_> {
    fn deref_mut(&mut self) -> &mut NodeData {
        self.node
    }
}

impl Drop for LinksMut<'_> {
    fn drop(&mut self) {
        self.mirror.write_links(self.index, self.node);
    }
}

fn slot_node_mut(nodes: &mut [NodeSlot], id: NodeId) -> Option<&mut NodeData> {
    nodes
        .get_mut(id.index())
        .filter(|slot| slot.generation == id.generation())
        .and_then(|slot| slot.node.as_mut())
}

impl DocumentStore {
    /// `node_mut` for writes to tree links, which keeps the mirror in step.
    pub(crate) fn links_mut(&mut self, id: NodeId) -> Result<LinksMut<'_>, super::StoreError> {
        let mirror = &self.link_mirror;
        let node = slot_node_mut(&mut self.nodes, id).ok_or(super::StoreError::InvalidNode(id))?;
        Ok(LinksMut {
            node,
            mirror,
            index: id.index(),
        })
    }

    pub(crate) fn mirror_shadow_host(&self, root: NodeId, host: Option<NodeId>) {
        self.link_mirror.write_host(root.index(), host);
    }

    /// The mirror chunk `chunk`, allocated and filled from the current links on first use.
    pub fn link_chunk(&mut self, chunk: usize) -> Arc<LinkChunk> {
        if self.link_mirror.chunks.len() <= chunk {
            self.link_mirror.chunks.resize(chunk + 1, None);
        }
        if let Some(existing) = &self.link_mirror.chunks[chunk] {
            return existing.clone();
        }
        let new_chunk = Arc::new(LinkChunk::new());
        self.link_mirror.chunks[chunk] = Some(new_chunk.clone());
        let start = chunk * LINK_CHUNK_NODES;
        let end = (start + LINK_CHUNK_NODES).min(self.nodes.len());
        for index in start..end {
            if let Some(node) = self.nodes[index].node.as_ref() {
                self.link_mirror.write_links(index, node);
            }
        }
        if !self.shadow_hosts.is_empty() {
            for (root, host) in &self.shadow_hosts {
                if (start..end).contains(&root.index()) {
                    self.link_mirror.write_host(root.index(), Some(*host));
                }
            }
        }
        new_chunk
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(id: Option<NodeId>) -> u32 {
        id.map_or(0, |id| id.to_js_number() as u32)
    }

    /// Every node's mirrored links match the store's.
    fn assert_mirror_matches(store: &mut DocumentStore) {
        let chunks = store.nodes.len().div_ceil(LINK_CHUNK_NODES);
        for c in 0..chunks {
            let chunk = store.link_chunk(c);
            // SAFETY: a test-only read of a chunk no one writes meanwhile.
            let data = unsafe { std::slice::from_raw_parts(chunk.as_ptr(), chunk.len()) };
            for index in c * LINK_CHUNK_NODES..store.nodes.len().min((c + 1) * LINK_CHUNK_NODES) {
                let Some(node) = store.nodes[index].node.as_ref() else {
                    continue;
                };
                let id = NodeId::new(index, store.nodes[index].generation);
                let base = (index % LINK_CHUNK_NODES) * LINK_SLOTS;
                let host = store.shadow_hosts.get(&id).copied();
                assert_eq!(
                    &data[base..base + LINK_SLOTS],
                    &[
                        link(node.parent),
                        link(node.first_child),
                        link(node.last_child),
                        link(node.previous_sibling),
                        link(node.next_sibling),
                        link(host),
                    ],
                    "node {index}"
                );
            }
        }
    }

    #[test]
    fn mirror_follows_every_link_write() {
        let mut store = DocumentStore::new();
        // Ask for the first chunk before the mutations, so later writes update it in place.
        store.link_chunk(0);
        let body = store.body();
        let a = store.create_element("div");
        let b = store.create_element("span");
        let c = store.create_text("c");
        store.append_child(body, a).unwrap();
        store.append_children(a, &[b, c]).unwrap();
        store.insert_before(a, c, Some(b)).unwrap();
        let fragment = store.create_document_fragment();
        let d = store.create_element("p");
        let e = store.create_element("p");
        store.append_children(fragment, &[d, e]).unwrap();
        store
            .insert_document_fragment(a, fragment, Some(b))
            .unwrap();
        store.remove_child(a, c).unwrap();
        let host = store.create_element("x-host");
        let root = store.create_document_fragment();
        store.attach_shadow_root(host, root).unwrap();
        store.append_child(root, c).unwrap();
        store.append_child(body, host).unwrap();
        assert_mirror_matches(&mut store);

        // Nodes past the first chunk, filled on first use and then written in place.
        let mut last = body;
        for _ in 0..LINK_CHUNK_NODES + 10 {
            let child = store.create_element("i");
            store.append_child(last, child).unwrap();
            last = child;
        }
        assert_mirror_matches(&mut store);
        store.remove_child(body, a).unwrap();
        store.append_child(host, a).unwrap();
        store.clear_children(body).unwrap();
        assert_mirror_matches(&mut store);
    }
}
