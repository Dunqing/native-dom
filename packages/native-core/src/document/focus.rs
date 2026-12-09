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
                next = match node.first_child.filter(|_| descend) {
                    Some(child) => Some(child),
                    None => self.next_skipping_children(root, id).ok().flatten(),
                };
            }
        }
    }

    /// A slot whose tree is a shadow tree (the runtime's `isScopeSlot`).
    fn is_scope_slot(&self, id: NodeId, element: &ElementData) -> bool {
        if element.namespace != ElementNamespace::Html || local_name(element) != "slot" {
            return false;
        }
        self.shadow_host_of(self.root_node(id).unwrap_or(id))
            .is_some()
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
