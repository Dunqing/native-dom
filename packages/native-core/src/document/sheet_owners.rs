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
/// root, itself, and a signature of its text (a `<style>`'s children) and of its
/// ancestors' child lists, which any move that can reorder owners changes.
type OwnerEntry = (NodeId, NodeId, u64);

#[derive(Clone, Debug, Default)]
pub(crate) struct SheetOwners {
    attributes: u64,
    /// The owners in the document and in connected shadow trees, sorted.
    last: Vec<OwnerEntry>,
    scratch: Vec<OwnerEntry>,
    candidates: Vec<NodeId>,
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
        if matches!(
            self.node(element_id).map(|node| &node.kind),
            Ok(NodeKind::Element(element)) if is_sheet_owner(element)
        ) {
            self.sheet_owners.attributes += 1;
        }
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
            // A move that reorders owners changes the child list of an ancestor of one.
            let mut signature = if is_style { self.children_stamp(id) } else { 0 };
            let mut root = id;
            while let Some(parent) = self.node(root).ok().and_then(|node| node.parent) {
                signature = signature
                    .wrapping_mul(0x9e37_79b9_7f4a_7c15)
                    .wrapping_add(self.children_stamp(parent));
                root = parent;
            }
            let is_connected = match connected.get(&root) {
                Some(&known) => known,
                None => {
                    let known = self.tree_is_connected(root);
                    connected.insert(root, known);
                    known
                }
            };
            if is_connected {
                current.push((root, id, signature));
            }
        }
        self.sheet_owners.candidates = candidates;
        current.sort_unstable();
        if current == self.sheet_owners.last {
            self.sheet_owners.scratch = current;
            return Vec::new();
        }
        let changed = changed_trees(&self.sheet_owners.last, &current);
        self.sheet_owners.scratch = std::mem::replace(&mut self.sheet_owners.last, current);
        changed
    }

    /// Whether `root`, the root of a tree, is the document or a shadow root whose host is
    /// connected.
    fn tree_is_connected(&self, mut root: NodeId) -> bool {
        loop {
            if root == self.document_node {
                return true;
            }
            let Some(mut node) = self.shadow_host_of(root) else {
                return false;
            };
            while let Some(parent) = self.node(node).ok().and_then(|data| data.parent) {
                node = parent;
            }
            root = node;
        }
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
}
