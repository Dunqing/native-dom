//! Live ranges: boundary points the store keeps up to date as the tree and
//! character data change, following the DOM Standard's live range steps for
//! insertion, removal, replace data, split text and normalize.
//!
//! Offsets into character data count UTF-16 code units, as the runtime
//! reports them; the store never converts them, it only shifts them by the
//! amounts the runtime passes.
//!
//! Boundary points are indexed by node, so a mutation only visits the points in
//! the nodes it changes. Ranges the runtime has dropped stay until their
//! wrappers are collected, and the index keeps them from slowing mutations
//! elsewhere in the tree.
//!
//! A removal from a node that holds boundary points needs the removed child's
//! index. It is counted from whichever end of the child list is nearer, with the
//! child count of the last node indexed that way kept up to date, so removing a
//! list's children from the end with a range on the list (`selectNodeContents`)
//! stays linear.

use super::*;

/// A node and an offset into it.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct BoundaryPoint {
    pub node: NodeId,
    pub offset: u32,
}

/// A boundary point of a live range: its handle times two, plus one for the end.
type PointKey = u32;

#[derive(Clone, Copy, Debug)]
struct IndexedBoundaryPoint {
    node: NodeId,
    offset: u32,
    /// Position in this node's boundary list.
    position: u32,
}

impl From<BoundaryPoint> for IndexedBoundaryPoint {
    fn from(point: BoundaryPoint) -> Self {
        Self {
            node: point.node,
            offset: point.offset,
            position: 0,
        }
    }
}

impl From<IndexedBoundaryPoint> for BoundaryPoint {
    fn from(point: IndexedBoundaryPoint) -> Self {
        Self {
            node: point.node,
            offset: point.offset,
        }
    }
}

/// The store's live ranges, by handle. A clone of the store starts with none,
/// as ranges belong to the runtime objects that created them.
#[derive(Debug, Default)]
pub struct LiveRanges {
    points: Vec<IndexedBoundaryPoint>,
    in_use: Vec<bool>,
    free: Vec<u32>,
    by_node: FxHashMap<NodeId, Vec<PointKey>>,
    /// The number of children of the last node whose child was indexed from its end.
    /// Every change to that node's child list updates it.
    child_count: Option<(NodeId, u32)>,
}

impl Clone for LiveRanges {
    fn clone(&self) -> Self {
        Self::default()
    }
}

impl LiveRanges {
    fn attach(&mut self, key: PointKey) {
        let point = &mut self.points[key as usize];
        let keys = self.by_node.entry(point.node).or_default();
        point.position = keys.len() as u32;
        keys.push(key);
    }

    fn detach(&mut self, key: PointKey) {
        let point = self.points[key as usize];
        let keys = self
            .by_node
            .get_mut(&point.node)
            .expect("indexed boundary point");
        let position = point.position as usize;
        debug_assert_eq!(keys[position], key);
        keys.swap_remove(position);
        if let Some(&moved) = keys.get(position) {
            self.points[moved as usize].position = point.position;
        }
        if keys.is_empty() {
            self.by_node.remove(&point.node);
        }
    }

    fn set(&mut self, key: PointKey, point: BoundaryPoint) {
        if self.points[key as usize].node == point.node {
            self.points[key as usize].offset = point.offset;
            return;
        }
        self.detach(key);
        self.points[key as usize] = point.into();
        self.attach(key);
    }

    /// The point keys in `node`, copied so the points can be moved.
    fn keys_in(&self, node: NodeId) -> Vec<PointKey> {
        self.by_node.get(&node).cloned().unwrap_or_default()
    }

    /// Records that `count` children were inserted into `parent`.
    #[inline]
    pub(super) fn children_inserted(&mut self, parent: NodeId, count: u32) {
        if let Some((node, children)) = &mut self.child_count {
            if *node == parent {
                *children += count;
            }
        }
    }

    /// Records that `parent` lost all its children (a fragment inserted elsewhere).
    fn children_emptied(&mut self, parent: NodeId) {
        if let Some((node, children)) = &mut self.child_count {
            if *node == parent {
                *children = 0;
            }
        }
    }

    #[cfg(test)]
    pub(super) fn kept_child_count(&self) -> Option<(NodeId, u32)> {
        self.child_count
    }

    fn shift_offsets_in(&mut self, node: NodeId, mut f: impl FnMut(u32) -> u32) {
        if let Some(keys) = self.by_node.get(&node) {
            for &key in keys {
                let point = &mut self.points[key as usize];
                point.offset = f(point.offset);
            }
        }
    }
}

impl DocumentStore {
    pub fn create_live_range(&mut self, start: BoundaryPoint, end: BoundaryPoint) -> u32 {
        let ranges = &mut self.live_ranges;
        let handle = match ranges.free.pop() {
            Some(handle) => {
                ranges.points[handle as usize * 2] = start.into();
                ranges.points[handle as usize * 2 + 1] = end.into();
                ranges.in_use[handle as usize] = true;
                handle
            }
            None => {
                ranges.points.push(start.into());
                ranges.points.push(end.into());
                ranges.in_use.push(true);
                (ranges.in_use.len() - 1) as u32
            }
        };
        ranges.attach(handle * 2);
        ranges.attach(handle * 2 + 1);
        handle
    }

    fn ensure_live_range(&self, handle: u32) -> Result<(), StoreError> {
        match self.live_ranges.in_use.get(handle as usize) {
            Some(true) => Ok(()),
            _ => Err(StoreError::InvalidLiveRange(handle)),
        }
    }

    pub fn set_live_range(
        &mut self,
        handle: u32,
        start: BoundaryPoint,
        end: BoundaryPoint,
    ) -> Result<(), StoreError> {
        self.ensure_live_range(handle)?;
        self.live_ranges.set(handle * 2, start);
        self.live_ranges.set(handle * 2 + 1, end);
        Ok(())
    }

    pub fn live_range(&self, handle: u32) -> Result<[BoundaryPoint; 2], StoreError> {
        self.ensure_live_range(handle)?;
        let points = &self.live_ranges.points;
        Ok([
            points[handle as usize * 2].into(),
            points[handle as usize * 2 + 1].into(),
        ])
    }

    pub fn release_live_range(&mut self, handle: u32) {
        if self.ensure_live_range(handle).is_err() {
            return;
        }
        let ranges = &mut self.live_ranges;
        ranges.detach(handle * 2);
        ranges.detach(handle * 2 + 1);
        ranges.in_use[handle as usize] = false;
        ranges.free.push(handle);
    }

    pub fn live_range_count(&self) -> usize {
        self.live_ranges.in_use.len() - self.live_ranges.free.len()
    }

    /// Handles of the ranges with a boundary point in `root`'s subtree, which
    /// move with it when it is adopted into another document.
    pub fn live_ranges_in_subtree(&self, root: NodeId) -> Vec<u32> {
        let mut handles: Vec<u32> = self
            .point_keys_in_subtree(root)
            .into_iter()
            .map(|key| key / 2)
            .collect();
        handles.sort_unstable();
        handles.dedup();
        handles
    }

    /// The point keys in `root`'s inclusive subtree. It walks whichever is
    /// smaller: the subtree, or the nodes that hold boundary points.
    fn point_keys_in_subtree(&self, root: NodeId) -> Vec<PointKey> {
        let by_node = &self.live_ranges.by_node;
        if by_node.is_empty() {
            return Vec::new();
        }
        let budget = by_node.len().saturating_mul(8).max(64);
        let mut keys = Vec::new();
        let mut visited = 0;
        let mut current = Some(root);
        while let Some(id) = current {
            visited += 1;
            if visited > budget {
                keys.clear();
                for (&node, node_keys) in by_node {
                    if self.is_inclusive_ancestor_of(root, node) {
                        keys.extend_from_slice(node_keys);
                    }
                }
                return keys;
            }
            if let Some(node_keys) = by_node.get(&id) {
                keys.extend_from_slice(node_keys);
            }
            current = self.following_within(id, root);
        }
        keys
    }

    pub(super) fn is_inclusive_ancestor_of(&self, ancestor: NodeId, node: NodeId) -> bool {
        let mut current = Some(node);
        while let Some(id) = current {
            if id == ancestor {
                return true;
            }
            current = self.node(id).ok().and_then(|node| node.parent);
        }
        false
    }

    fn child_index(&self, child: NodeId) -> u32 {
        let mut index = 0;
        let mut current = self.node(child).ok().and_then(|node| node.previous_sibling);
        while let Some(id) = current {
            index += 1;
            current = self.node(id).ok().and_then(|node| node.previous_sibling);
        }
        index
    }

    /// The index of `child` in `parent`, counted from whichever end of the child list is
    /// nearer. Counting from the end takes the child count, which is kept for the last
    /// parent counted (see `LiveRanges::child_count`).
    fn child_index_from_nearer_end(&mut self, parent: NodeId, child: NodeId) -> u32 {
        let siblings = |store: &Self, id: NodeId| {
            store
                .node(id)
                .map(|node| (node.previous_sibling, node.next_sibling))
                .unwrap_or_default()
        };
        let (mut previous, mut next) = siblings(self, child);
        let (mut before, mut after) = (0u32, 0u32);
        loop {
            let Some(previous_id) = previous else {
                return before;
            };
            let Some(next_id) = next else {
                let count = match self.live_ranges.child_count {
                    Some((node, count)) if node == parent => count,
                    _ => {
                        let mut count = before + 1 + after;
                        let mut current = Some(previous_id);
                        while let Some(id) = current {
                            count += 1;
                            current = siblings(self, id).0;
                        }
                        self.live_ranges.child_count = Some((parent, count));
                        count
                    }
                };
                return count - 1 - after;
            };
            before += 1;
            previous = siblings(self, previous_id).0;
            after += 1;
            next = siblings(self, next_id).1;
        }
    }

    /// The live range steps for removing `child` from `parent`, run before it is
    /// detached.
    pub(super) fn ranges_before_remove(&mut self, parent: NodeId, child: NodeId) {
        self.move_points_before_remove(parent, child);
        if let Some((node, children)) = &mut self.live_ranges.child_count {
            if *node == parent {
                *children -= 1;
            }
        }
    }

    fn move_points_before_remove(&mut self, parent: NodeId, child: NodeId) {
        if self.live_ranges.by_node.is_empty() {
            return;
        }
        let inside = self.point_keys_in_subtree(child);
        let has_parent_points = self.live_ranges.by_node.contains_key(&parent);
        if inside.is_empty() && !has_parent_points {
            return;
        }
        let index = self.child_index_from_nearer_end(parent, child);
        self.live_ranges.shift_offsets_in(
            parent,
            |offset| {
                if offset > index {
                    offset - 1
                } else {
                    offset
                }
            },
        );
        for key in inside {
            self.live_ranges.set(
                key,
                BoundaryPoint {
                    node: parent,
                    offset: index,
                },
            );
        }
    }

    /// The live range steps for inserting `count` nodes into `parent` before
    /// `reference`, run before they are inserted. Inserting at the end moves no
    /// boundary point, so appends need not call this.
    pub(super) fn ranges_before_insert(&mut self, parent: NodeId, reference: NodeId, count: u32) {
        if !self.live_ranges.by_node.contains_key(&parent) {
            return;
        }
        let index = self.child_index_from_nearer_end(parent, reference);
        self.live_ranges.shift_offsets_in(parent, |offset| {
            if offset > index {
                offset + count
            } else {
                offset
            }
        });
    }

    /// The removal steps for a fragment's children when they are inserted
    /// elsewhere: every boundary point in the fragment ends at its start.
    pub(super) fn ranges_empty_fragment(&mut self, fragment: NodeId) {
        self.live_ranges.children_emptied(fragment);
        for key in self.point_keys_in_subtree(fragment) {
            self.live_ranges.set(
                key,
                BoundaryPoint {
                    node: fragment,
                    offset: 0,
                },
            );
        }
    }

    /// The live range steps of replace data: `count` code units at `offset` of
    /// `node`'s data were replaced by `added` code units.
    pub(super) fn ranges_replace_data(
        &mut self,
        node: NodeId,
        offset: u32,
        count: u32,
        added: u32,
    ) {
        let end = offset as u64 + count as u64;
        self.live_ranges.shift_offsets_in(node, |current| {
            let current = current as u64;
            if current > offset as u64 && current <= end {
                offset
            } else if current > end {
                (current + added as u64 - count as u64) as u32
            } else {
                current as u32
            }
        });
    }

    /// The live range steps of splitting `node` at `offset` once `new_node`
    /// has been inserted after it. The runtime then deletes the moved data with
    /// replace data.
    pub fn ranges_split_text(&mut self, node: NodeId, new_node: NodeId, offset: u32) {
        if self.live_ranges.by_node.is_empty() {
            return;
        }
        let Some(parent) = self.node(node).ok().and_then(|node| node.parent) else {
            return;
        };
        for key in self.live_ranges.keys_in(node) {
            let point = self.live_ranges.points[key as usize];
            if point.offset > offset {
                self.live_ranges.set(
                    key,
                    BoundaryPoint {
                        node: new_node,
                        offset: point.offset - offset,
                    },
                );
            }
        }
        if self.live_ranges.by_node.contains_key(&parent) {
            let after = self.child_index(node) + 1;
            self.live_ranges.shift_offsets_in(parent, |current| {
                if current == after {
                    current + 1
                } else {
                    current
                }
            });
        }
    }

    /// The live range steps of normalize for `current`, a text sibling merged
    /// into `node`, whose data was `length` code units long before it.
    pub fn ranges_merge_text(&mut self, node: NodeId, current: NodeId, length: u32) {
        if self.live_ranges.by_node.is_empty() {
            return;
        }
        for key in self.live_ranges.keys_in(current) {
            let point = self.live_ranges.points[key as usize];
            self.live_ranges.set(
                key,
                BoundaryPoint {
                    node,
                    offset: point.offset + length,
                },
            );
        }
        let Some(parent) = self.node(current).ok().and_then(|node| node.parent) else {
            return;
        };
        if self.live_ranges.by_node.contains_key(&parent) {
            let index = self.child_index(current);
            for key in self.live_ranges.keys_in(parent) {
                if self.live_ranges.points[key as usize].offset == index {
                    self.live_ranges.set(
                        key,
                        BoundaryPoint {
                            node,
                            offset: length,
                        },
                    );
                }
            }
        }
    }
}

impl LiveRanges {
    /// Whether a live range has a boundary point in `node`.
    pub(super) fn references(&self, node: NodeId) -> bool {
        !self.by_node.is_empty() && self.by_node.get(&node).is_some_and(|keys| !keys.is_empty())
    }
}
