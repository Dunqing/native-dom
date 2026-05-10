mod document;
mod node;

pub use document::{DocumentStore, StoreError};
pub use node::{ElementData, NodeData, NodeId, NodeKind};

#[cfg(test)]
mod tests {
    use super::DocumentStore;

    #[test]
    fn creates_default_document_tree() {
        let store = DocumentStore::new();

        assert_eq!(store.node_name(store.document_node()).unwrap(), "#document");
        assert_eq!(store.node_name(store.document_element()).unwrap(), "HTML");
        assert_eq!(store.node_name(store.head()).unwrap(), "HEAD");
        assert_eq!(store.node_name(store.body()).unwrap(), "BODY");
    }
}
