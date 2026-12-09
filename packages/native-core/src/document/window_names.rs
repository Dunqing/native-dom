//! Window names that may have lost their last element, which the runtime takes to drop
//! the window's named properties for them.
//!
//! The runtime gives the window (and a test environment global's named properties
//! object) a property for each id or exposed name an element of the document tree has
//! had. Chromium's `"name" in window` is false once no element has the name, so the
//! property has to go when the last one does: when an element leaves the document tree,
//! or its id or exposed name changes or is removed. The store records the old names
//! then, once the runtime asks it to (`watch_window_names`), and raises a flag in a
//! one-word buffer the runtime reads after each mutation, so a mutation that drops no
//! name costs the runtime one typed-array read.

use super::link_mirror::LinkChunk;
use super::traversal::{exposes_window_name, WINDOW_NAME_TAGS};
use super::*;
use std::sync::Arc;

#[derive(Default)]
pub(crate) struct RemovedWindowNames {
    /// Whether the runtime has window named properties to drop: until it has, removals
    /// record nothing.
    watched: bool,
    /// Names that lost a connected element since the runtime last took them. Some may
    /// still have other elements; [`DocumentStore::take_lost_window_names`] filters those.
    names: Vec<CompactString>,
    /// Word 0 is 1 while `names` isn't empty, for the runtime to read without a call.
    flag: Option<Arc<LinkChunk>>,
}

/// A cloned store starts unwatched: its runtime asks for itself.
impl Clone for RemovedWindowNames {
    fn clone(&self) -> Self {
        Self::default()
    }
}

impl fmt::Debug for RemovedWindowNames {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RemovedWindowNames")
            .field("watched", &self.watched)
            .field("names", &self.names)
            .finish_non_exhaustive()
    }
}

impl DocumentStore {
    /// Starts recording the names elements leaving the document tree had, and the old
    /// values of changed ids and exposed names, for [`Self::take_lost_window_names`].
    pub fn watch_window_names(&mut self) {
        self.removed_window_names.watched = true;
    }

    /// The flag buffer: its one word is 1 while names are recorded, which
    /// [`Self::take_lost_window_names`] takes.
    pub fn removed_window_names_flag(&mut self) -> Arc<LinkChunk> {
        let removed = &mut self.removed_window_names;
        let flag = removed
            .flag
            .get_or_insert_with(|| Arc::new(LinkChunk::with_len(1)));
        flag.write(0, u32::from(!removed.names.is_empty()));
        flag.clone()
    }

    /// The names recorded since the last call that no element in the document tree has
    /// any more, as [`Self::window_named_objects`] finds them, each once. Exposed names
    /// take one pass over the tag indexes for the whole batch, so removing many named
    /// elements at once stays linear.
    pub fn take_lost_window_names(&mut self) -> Result<Vec<CompactString>, StoreError> {
        let removed = &mut self.removed_window_names;
        if let Some(flag) = &removed.flag {
            flag.write(0, 0);
        }
        let mut names = std::mem::take(&mut removed.names);
        if names.is_empty() {
            return Ok(names);
        }
        names.sort_unstable();
        names.dedup();
        let document = self.document_node;
        let in_tree = |id: NodeId| self.root_node(id).is_ok_and(|root| root == document);
        names.retain(|name| {
            !self
                .indexed_elements_by_id(name)
                .iter()
                .any(|&id| in_tree(id))
        });
        if names.is_empty() {
            return Ok(names);
        }
        let mut exposed = FxHashSet::<&str>::default();
        for tag in WINDOW_NAME_TAGS {
            for &candidate in self.indexed_elements_by_tag_name(tag) {
                let NodeKind::Element(element) = &self.node(candidate)?.kind else {
                    continue;
                };
                let Some(name) = element.attributes.get("name") else {
                    continue;
                };
                if exposes_window_name(element)
                    && names
                        .binary_search_by(|lost| lost.as_str().cmp(name))
                        .is_ok()
                    && in_tree(candidate)
                {
                    exposed.insert(name);
                }
            }
        }
        names.retain(|name| !exposed.contains(name.as_str()));
        Ok(names)
    }

    fn record_removed_window_name(&mut self, name: CompactString) {
        let removed = &mut self.removed_window_names;
        if removed.names.is_empty() {
            if let Some(flag) = &removed.flag {
                flag.write(0, 1);
            }
        }
        removed.names.push(name);
    }

    /// Records the ids and exposed names in `root`'s subtree, just removed from `parent`,
    /// when `parent` is connected (shadow-including, as insertion checks). The walk doesn't
    /// enter the shadow trees of hosts in the subtree, whose names the window doesn't have.
    pub(super) fn note_window_names_removed(
        &mut self,
        parent: NodeId,
        root: NodeId,
    ) -> Result<(), StoreError> {
        if !self.removed_window_names.watched {
            return Ok(());
        }
        // As insertion: a childless root, the usual removal, is read before the walk up from
        // the parent that tells whether it was connected; a larger subtree only after.
        let childless = self.node(root)?.first_child.is_none();
        if !childless && !self.is_connected(parent)? {
            return Ok(());
        }
        let mut names = Vec::new();
        // A preorder walk through the sibling links, which needs no stack.
        let mut id = root;
        loop {
            let node = self.node(id)?;
            if let NodeKind::Element(element) = &node.kind {
                if let Some(name) = element.attributes.get("id").filter(|name| !name.is_empty()) {
                    names.push(CompactString::from(name));
                }
                if exposes_window_name(element) {
                    if let Some(name) = element
                        .attributes
                        .get("name")
                        .filter(|name| !name.is_empty())
                    {
                        names.push(CompactString::from(name));
                    }
                }
            }
            id = match node.first_child {
                Some(child) => child,
                None => match self.next_skipping_children(root, id)? {
                    Some(next) => next,
                    None => break,
                },
            };
        }
        if names.is_empty() || (childless && !self.is_connected(parent)?) {
            return Ok(());
        }
        for name in names {
            self.record_removed_window_name(name);
        }
        Ok(())
    }

    /// The value `name` has on `element_id` before a write, when the write can take a
    /// window name away: an id or exposed name of a connected element, in a watched store. Pass it to [`Self::note_window_name_written`] after the write.
    pub(super) fn window_name_before(
        &self,
        element_id: NodeId,
        name: &str,
    ) -> Result<Option<CompactString>, StoreError> {
        if !self.removed_window_names.watched || (name != "id" && name != "name") {
            return Ok(None);
        }
        let NodeKind::Element(element) = &self.node(element_id)?.kind else {
            return Ok(None);
        };
        if name == "name" && !exposes_window_name(element) {
            return Ok(None);
        }
        let Some(old) = element.attributes.get(name).filter(|old| !old.is_empty()) else {
            return Ok(None);
        };
        if !self.is_connected(element_id)? {
            return Ok(None);
        }
        Ok(Some(CompactString::from(old)))
    }

    /// Records `old`, from [`Self::window_name_before`], unless the write kept it.
    pub(super) fn note_window_name_written(
        &mut self,
        old: Option<CompactString>,
        new: Option<&str>,
    ) {
        if let Some(old) = old {
            if new != Some(old.as_str()) {
                self.record_removed_window_name(old);
            }
        }
    }
}
