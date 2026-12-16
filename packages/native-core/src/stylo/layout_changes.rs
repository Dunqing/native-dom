//! The nodes whose boxes layout must build again: what the flushes since the last layout
//! restyled or synced. Layout's box build keeps the boxes of every element whose flat
//! subtree holds none of them (`layout/build.rs`, `docs/design/incremental-layout.md`).

use crate::NodeId;

/// Changes recorded by style flushes for the next layout ([`super::StyleEngine::take_layout_changes`]).
pub struct LayoutChanges {
    /// Elements whose primary style changed (by pointer), and nodes the style log named for
    /// their child list, text, attributes or control state.
    pub nodes: Vec<NodeId>,
    /// Elements whose whole flat subtree builds again: an editing host reads its
    /// ancestors' `contenteditable` (`forms::is_editing_host`), which restyles nothing
    /// when no rule tests it.
    pub subtrees: Vec<NodeId>,
    /// Whether the whole tree builds again: the log overflowed or the document re-synced,
    /// so the changes above are incomplete.
    pub all: bool,
}

/// Nodes recorded before the whole tree counts as changed, so a document that is restyled
/// often and never laid out keeps at most 128 KiB here.
const LIMIT: usize = 16 * 1024;

impl Default for LayoutChanges {
    fn default() -> Self {
        // Nothing was laid out yet.
        Self {
            nodes: Vec::new(),
            subtrees: Vec::new(),
            all: true,
        }
    }
}

impl LayoutChanges {
    pub(crate) fn note(&mut self, id: NodeId) {
        if self.all {
            return;
        }
        if self.nodes.len() >= LIMIT {
            self.note_all();
            return;
        }
        self.nodes.push(id);
    }

    pub(crate) fn note_subtree(&mut self, id: NodeId) {
        if !self.all {
            self.subtrees.push(id);
        }
    }

    pub(crate) fn note_all(&mut self) {
        self.all = true;
        self.nodes = Vec::new();
        self.subtrees = Vec::new();
    }

    /// Empties the record, keeping its buffers.
    pub fn clear(&mut self) {
        self.nodes.clear();
        self.subtrees.clear();
        self.all = false;
    }
}
