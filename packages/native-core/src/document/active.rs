//! The runtime supplies independent `:active` and `:hover` chains from user input.

use super::DocumentStore;
use crate::node::NodeId;

impl DocumentStore {
    /// Sets the elements `:active` matches. The runtime passes each element in the
    /// active chain (an element and its flat-tree ancestors), not just the pressed one.
    pub(crate) fn set_selector_active(&mut self, active: Vec<NodeId>) {
        #[cfg(feature = "stylo")]
        if self.selector_active != active {
            let old = std::mem::take(&mut self.selector_active);
            self.note_chain_changes(&old, &active);
        }
        self.selector_active = active;
    }

    pub(crate) fn set_selector_hover(&mut self, hover: Vec<NodeId>) {
        #[cfg(feature = "stylo")]
        if self.selector_hover != hover {
            let old = std::mem::take(&mut self.selector_hover);
            self.note_chain_changes(&old, &hover);
        }
        self.selector_hover = hover;
    }

    #[cfg(feature = "stylo")]
    fn note_chain_changes(&mut self, old: &[NodeId], new: &[NodeId]) {
        // Only elements whose membership changes restyle.
        let removed = old.iter().filter(|id| !new.contains(id));
        let added = new.iter().filter(|id| !old.contains(id));
        for &id in removed.chain(added) {
            self.note_style_state(id);
        }
    }

    pub(crate) fn selector_hover_matches(&self, id: NodeId) -> bool {
        !self.selector_hover.is_empty() && self.selector_hover.contains(&id)
    }

    pub(crate) fn selector_active_matches(&self, id: NodeId) -> bool {
        !self.selector_active.is_empty() && self.selector_active.contains(&id)
    }
}
