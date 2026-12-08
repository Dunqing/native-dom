//! Sequential focus navigation: the elements of a focus scope that can be tab stops.

use super::DocumentStore;
use crate::node::{ElementData, ElementNamespace, NodeId, NodeKind};

impl DocumentStore {
    /// The elements in the inclusive subtrees of `roots`, in tree order, that the runtime's
    /// sequential focus navigation needs to look at: shadow hosts and slots in a shadow tree,
    /// which open focus scopes of their own (their subtrees are left out), and every other
    /// element that can have a sequential tabindex. That is a superset: an element with a
    /// `tabindex` attribute, an HTML element that is focusable by default for its name or
    /// has a `contenteditable` attribute (an editing host has its own, outside designMode),
    /// an SVG `a`, and an HTML element `scrolls` accepts (a keyboard-focusable scroller).
    /// The runtime makes the exact checks on these.
    pub fn focus_scope_candidates(
        &self,
        roots: &[NodeId],
        mut scrolls: impl FnMut(NodeId) -> bool,
        out: &mut Vec<NodeId>,
    ) {
        for &root in roots {
            let mut next = Some(root);
            while let Some(id) = next {
                let Ok(node) = self.node(id) else {
                    break;
                };
                let mut descend = true;
                if let NodeKind::Element(element) = &node.kind {
                    if self.shadow_root_of(id).is_some() || self.is_scope_slot(id, element) {
                        out.push(id);
                        descend = false;
                    } else if may_have_sequential_tabindex(element)
                        || (element.namespace == ElementNamespace::Html && scrolls(id))
                    {
                        out.push(id);
                    }
                }
                next = self.following_in(id, root, descend);
            }
        }
    }

    /// A slot whose tree is a shadow tree (the runtime's `isScopeSlot`).
    fn is_scope_slot(&self, id: NodeId, element: &ElementData) -> bool {
        if element.namespace != ElementNamespace::Html || local_name(element) != "slot" {
            return false;
        }
        let mut current = id;
        while let Some(parent) = self.node(current).ok().and_then(|n| n.parent) {
            current = parent;
        }
        self.shadow_host_of(current).is_some()
    }

    /// The node after `id` in tree order within `root`'s inclusive subtree, skipping `id`'s
    /// children unless `descend`.
    fn following_in(&self, id: NodeId, root: NodeId, descend: bool) -> Option<NodeId> {
        let mut node = self.node(id).ok()?;
        if descend {
            if let Some(child) = node.first_child {
                return Some(child);
            }
        }
        let mut current = id;
        loop {
            if current == root {
                return None;
            }
            if let Some(sibling) = node.next_sibling {
                return Some(sibling);
            }
            current = node.parent?;
            node = self.node(current).ok()?;
        }
    }
}

/// Whether `element` can have a sequential tabindex for its name or attributes (see
/// `focus_scope_candidates`); scrollers aside.
fn may_have_sequential_tabindex(element: &ElementData) -> bool {
    if element.attributes.get("tabindex").is_some() {
        return true;
    }
    match element.namespace {
        ElementNamespace::Html => {
            matches!(
                local_name(element),
                "a" | "area"
                    | "button"
                    | "select"
                    | "textarea"
                    | "iframe"
                    | "dialog"
                    | "input"
                    | "audio"
                    | "video"
                    | "summary"
            ) || element.attributes.get("contenteditable").is_some()
        }
        ElementNamespace::Svg => local_name(element) == "a",
        _ => false,
    }
}

/// The element's name without a prefix: native-core keeps an element's qualified name
/// (`svg:a` from `createElementNS(svgNS, "svg:a")`), where the runtime reads `localName`.
/// An HTML parser's `h:button`, whose local name has the colon, also matches: a candidate
/// the runtime then rejects.
fn local_name(element: &ElementData) -> &str {
    let name: &str = &element.local_name;
    name.rsplit_once(':').map_or(name, |(_, local)| local)
}
