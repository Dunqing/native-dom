//! `:active`: the elements the user is activating, which the runtime decides from its
//! pointer and keyboard input (Chromium's active chain while a pointer button is held,
//! and a button-like control while Space is held on it).

use super::DocumentStore;
use crate::node::NodeId;

impl DocumentStore {
    /// Sets the elements `:active` matches. The runtime passes each element in the
    /// active chain (an element and its flat-tree ancestors), not just the pressed one.
    pub(crate) fn set_selector_active(&mut self, active: Vec<NodeId>) {
        #[cfg(feature = "stylo")]
        if self.selector_active != active {
            // Only elements whose membership changes restyle.
            let changed: Vec<NodeId> = self
                .selector_active
                .iter()
                .filter(|id| !active.contains(id))
                .chain(
                    active
                        .iter()
                        .filter(|id| !self.selector_active.contains(id)),
                )
                .copied()
                .collect();
            for id in changed {
                self.note_style_state(id);
            }
        }
        self.selector_active = active;
    }

    pub(crate) fn selector_active_matches(&self, id: NodeId) -> bool {
        !self.selector_active.is_empty() && self.selector_active.contains(&id)
    }
}
