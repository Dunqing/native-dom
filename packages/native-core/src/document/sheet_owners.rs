//! Which elements a document's and its shadow trees' style sheets come from, so the
//! runtime collects sheets again only after a change that can change them.
//!
//! The runtime used to walk every `<style>` and `<link>` of the document and of each
//! shadow tree after any mutation. Instead it asks the store two things:
//!
//! - [`DocumentStore::sheet_owner_attributes`], a counter that moves when an attribute of
//!   a sheet owner changes (`media`, `type`, `title`, `href`, `rel`, `disabled`, ...);
//! - after a tree change, [`DocumentStore::sheet_owner_changes`]: the trees whose sheet
//!   owners, in tree order, or a `<style>`'s text changed since the last call.
//!
//! Sheet owners are the elements whose changes can change which sheets apply: `style`,
//! `link`, `base` (link URLs) and `meta` (the page's color scheme) elements.

use super::*;

/// One sheet owner as the last [`DocumentStore::sheet_owner_changes`] found it: its tree's
/// root, itself, and a signature of its text (a `<style>`'s children). Entries within each
/// tree are stored in document tree order, so moves that reorder sheet owners change the
/// sequence without falsely invalidating on unrelated sibling insertions.
type OwnerEntry = (NodeId, NodeId, u64);

#[derive(Clone, Debug, Default)]
pub(crate) struct SheetOwners {
    attributes: u64,
    /// Monotonic counter bumped whenever a sheet owner (or subtree containing one) moves,
    /// or a `<style>` element's child list / child text changes.
    tree_epoch: u32,
    /// The owners in the document and in connected shadow trees, ordered by `(root, tree order)`.
    last: Vec<OwnerEntry>,
    scratch: Vec<OwnerEntry>,
    candidates: Vec<NodeId>,
}

impl SheetOwners {
    pub(crate) fn attributes(&self) -> u64 {
        self.attributes
    }

    pub(crate) fn tree_epoch(&self) -> u32 {
        self.tree_epoch
    }

    pub(crate) fn last_is_empty(&self) -> bool {
        self.last.is_empty()
    }
}

const OWNER_NAMES: [&str; 4] = ["style", "link", "base", "meta"];

pub(crate) fn is_sheet_owner(element: &ElementData) -> bool {
    // By local name in any namespace: the runtime reads a sheet from any `style` element
    // it finds (`styleSheetForElement`).
    matches!(
        element.local_name,
        html5ever::local_name!("style")
            | html5ever::local_name!("link")
            | html5ever::local_name!("base")
            | html5ever::local_name!("meta")
    )
}

impl DocumentStore {
    /// A value that changes whenever an attribute of a sheet owner changes.
    pub fn sheet_owner_attributes(&self) -> u64 {
        self.sheet_owners.attributes
    }

    pub(super) fn note_sheet_owner_attribute(&mut self, element_id: NodeId) {
        if self.sheet_owner_elements == 0 {
            return;
        }
        if matches!(
            self.node(element_id).map(|node| &node.kind),
            Ok(NodeKind::Element(element)) if is_sheet_owner(element)
        ) {
            self.sheet_owners.attributes += 1;
            self.sync_sheet_owner_status();
        }
    }

    pub(crate) fn bump_sheet_owner_tree_epoch(&mut self) {
        self.sheet_owners.tree_epoch = self.sheet_owners.tree_epoch.wrapping_add(1);
        self.sync_sheet_owner_status();
    }

    pub(crate) fn note_sheet_owner_tree_maybe_changed(&mut self) {
        if self.sheet_owner_elements != 0 || !self.sheet_owners.last_is_empty() {
            self.bump_sheet_owner_tree_epoch();
        }
    }

    pub(crate) fn note_sheet_owner_subtree_moved(&mut self, child: NodeId) {
        if self.sheet_owner_elements == 0 && self.sheet_owners.last_is_empty() {
            return;
        }
        if self.subtree_contains_sheet_owner(child) {
            self.bump_sheet_owner_tree_epoch();
        }
    }

    fn subtree_contains_sheet_owner(&self, target: NodeId) -> bool {
        let Ok(node) = self.node(target) else {
            return false;
        };
        if matches!(&node.kind, NodeKind::Element(element) if is_sheet_owner(element)) {
            return true;
        }
        if node.first_child.is_none() && !self.shadow_roots.contains_key(&target) {
            return false;
        }
        if self.sheet_owner_elements > 16 {
            return true;
        }
        for name in OWNER_NAMES {
            let Some(ids) = self.tag_index.get(name) else {
                continue;
            };
            for &owner in ids {
                let mut cur = Some(owner);
                while let Some(id) = cur {
                    if id == target {
                        return true;
                    }
                    cur = self
                        .node(id)
                        .ok()
                        .and_then(|n| n.parent.or_else(|| self.shadow_hosts.get(&id).copied()));
                }
            }
        }
        false
    }

    /// The trees (the document node or shadow roots) whose sheet owners changed since the
    /// last call: inserted, removed, moved, or a `<style>` whose text changed. Reads the
    /// tag index, so it costs the owners and their depth, not the document's size; the
    /// first call returns every tree with owners.
    pub fn sheet_owner_changes(&mut self) -> Vec<NodeId> {
        let mut candidates = std::mem::take(&mut self.sheet_owners.candidates);
        candidates.clear();
        for name in OWNER_NAMES {
            if let Some(ids) = self.tag_index.get(name) {
                candidates.extend(ids.iter().copied());
            }
        }
        let mut current = std::mem::take(&mut self.sheet_owners.scratch);
        current.clear();
        let mut connected: FxHashMap<NodeId, bool> = FxHashMap::default();
        for &id in &candidates {
            let Ok(node) = self.node(id) else { continue };
            let NodeKind::Element(element) = &node.kind else {
                continue;
            };
            let is_style = element.local_name == html5ever::local_name!("style");
            if !is_sheet_owner(element) {
                continue;
            }
            let signature = if is_style { self.children_stamp(id) } else { 0 };
            let mut root = id;
            while let Some(parent) = self.node(root).ok().and_then(|node| node.parent) {
                root = parent;
            }
            let is_connected = match connected.get(&root) {
                Some(&known) => known,
                None => {
                    let known = self.is_connected(root).unwrap_or(false);
                    connected.insert(root, known);
                    known
                }
            };
            if is_connected {
                current.push((root, id, signature));
            }
        }
        self.sheet_owners.candidates = candidates;
        if current.len() > 1 {
            current.sort_by(|a, b| {
                a.0.cmp(&b.0).then_with(|| {
                    if a.1 == b.1 {
                        std::cmp::Ordering::Equal
                    } else if self.compare_document_position(a.1, b.1).unwrap_or(0) & 4 != 0 {
                        std::cmp::Ordering::Less
                    } else {
                        std::cmp::Ordering::Greater
                    }
                })
            });
        }
        if current == self.sheet_owners.last {
            self.sheet_owners.scratch = current;
            self.sync_sheet_owner_status();
            return Vec::new();
        }
        let changed = changed_trees(&self.sheet_owners.last, &current);
        self.sheet_owners.scratch = std::mem::replace(&mut self.sheet_owners.last, current);
        self.sync_sheet_owner_status();
        changed
    }
}

/// The trees whose owners differ between `old` and `new`, both sorted.
fn changed_trees(old: &[OwnerEntry], new: &[OwnerEntry]) -> Vec<NodeId> {
    let by_tree = |entries: &[OwnerEntry]| {
        let mut owners: FxHashMap<NodeId, Vec<(NodeId, u64)>> = FxHashMap::default();
        for &(root, id, signature) in entries {
            owners.entry(root).or_default().push((id, signature));
        }
        owners
    };
    let (old_owners, new_owners) = (by_tree(old), by_tree(new));
    let mut changed: Vec<NodeId> = new_owners
        .iter()
        .filter(|(root, owners)| old_owners.get(root) != Some(owners))
        .map(|(root, _)| *root)
        .chain(
            old_owners
                .keys()
                .filter(|root| !new_owners.contains_key(root))
                .copied(),
        )
        .collect();
    changed.sort_unstable();
    changed
}

#[cfg(test)]
mod tests {
    use crate::{parse_html_document, NodeId, NodeKind};

    fn by_id(store: &crate::DocumentStore, id: &str) -> NodeId {
        let mut next = Some(store.document_node());
        while let Some(node) = next {
            if matches!(&store.node(node).unwrap().kind, NodeKind::Element(e)
                if e.attributes.get("id") == Some(id))
            {
                return node;
            }
            next = store.following_within(node, store.document_node());
        }
        panic!("no #{id}");
    }

    #[test]
    fn reports_the_trees_whose_sheet_owners_changed() {
        let mut store = parse_html_document(
            "<style id=s>p{}</style><div id=d><span id=x></span></div><div id=host></div>",
        )
        .unwrap();
        let document = store.document_node();
        assert_eq!(store.sheet_owner_changes(), vec![document]);
        assert!(store.sheet_owner_changes().is_empty());

        // Elements that aren't sheet owners.
        let (d, x) = (by_id(&store, "d"), by_id(&store, "x"));
        let extra = store.create_element("b");
        store.append_child(d, extra).unwrap();
        store.remove_child(d, x).unwrap();
        assert!(store.sheet_owner_changes().is_empty());
        let attributes = store.sheet_owner_attributes();
        store.set_attribute(d, "class", "a").unwrap();
        assert_eq!(store.sheet_owner_attributes(), attributes);

        // A style element's attributes and text.
        let style = by_id(&store, "s");
        store.set_attribute(style, "media", "print").unwrap();
        assert_ne!(store.sheet_owner_attributes(), attributes);
        let text = store.node(style).unwrap().first_child.unwrap();
        store.set_text_content(text, "p{color:red}").unwrap();
        assert_eq!(store.sheet_owner_changes(), vec![document]);

        // A link inserted inside a subtree, then moved before the style.
        let wrapper = store.create_element("section");
        let link = store.create_element("link");
        store.append_child(wrapper, link).unwrap();
        store.append_child(d, wrapper).unwrap();
        assert_eq!(store.sheet_owner_changes(), vec![document]);
        let parent = store.node(style).unwrap().parent.unwrap();
        store.insert_before(parent, link, Some(style)).unwrap();
        assert_eq!(store.sheet_owner_changes(), vec![document]);
        assert!(store.sheet_owner_changes().is_empty());

        // A shadow tree: attaching it, a style in it, and its host leaving.
        let host = by_id(&store, "host");
        let root = store.create_document_fragment();
        store.attach_shadow_root(host, root).unwrap();
        assert!(store.sheet_owner_changes().is_empty());
        let inner = store.create_element("style");
        store.append_child(root, inner).unwrap();
        assert_eq!(store.sheet_owner_changes(), vec![root]);
        let parent = store.node(host).unwrap().parent.unwrap();
        store.remove_child(parent, host).unwrap();
        assert_eq!(store.sheet_owner_changes(), vec![root]);
        store.append_child(d, host).unwrap();
        assert_eq!(store.sheet_owner_changes(), vec![root]);
    }

    #[test]
    fn tree_epoch_ignores_unrelated_siblings_of_sheet_owners() {
        let mut store = parse_html_document(
            "<body><style id=s>body { overflow: hidden }</style><div id=a></div></body>",
        )
        .unwrap();
        let document = store.document_node();
        assert_eq!(store.sheet_owner_changes(), vec![document]);
        let body = store.body();
        let status = store.status_chunk();
        let read_epoch = || {
            // SAFETY: test-only read of the status chunk with no concurrent writer.
            unsafe {
                *status
                    .as_ptr()
                    .add(crate::document::link_mirror::STATUS_SHEET_OWNER_TREE_EPOCH)
            }
        };
        let epoch_before = read_epoch();

        // Inserting and removing a sibling subtree in the same parent as <style> leaves
        // both the sheet-owner tree epoch and sheet_owner_changes untouched.
        let wrapper = store.create_element("div");
        let child = store.create_element("span");
        store.append_child(wrapper, child).unwrap();
        store.append_child(body, wrapper).unwrap();
        store.remove_child(body, wrapper).unwrap();
        assert_eq!(read_epoch(), epoch_before);
        assert!(store.sheet_owner_changes().is_empty());

        // Inserting a second <style> and reordering them bumps the epoch and reports a change.
        let style1 = by_id(&store, "s");
        let style2 = store.create_element("style");
        store.append_child(body, style2).unwrap();
        let epoch_after_add = read_epoch();
        assert_ne!(epoch_after_add, epoch_before);
        assert_eq!(store.sheet_owner_changes(), vec![document]);

        store.insert_before(body, style2, Some(style1)).unwrap();
        assert_ne!(read_epoch(), epoch_after_add);
        assert_eq!(store.sheet_owner_changes(), vec![document]);
    }
}
