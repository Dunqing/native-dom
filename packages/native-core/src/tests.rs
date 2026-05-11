use super::{parse_html_document, query_selector, serialize_children, DocumentStore};

#[test]
fn creates_default_document_tree() {
    let store = DocumentStore::new();

    assert_eq!(store.node_name(store.document_node()).unwrap(), "#document");
    assert_eq!(store.node_name(store.document_element()).unwrap(), "HTML");
    assert_eq!(store.node_name(store.head()).unwrap(), "HEAD");
    assert_eq!(store.node_name(store.body()).unwrap(), "BODY");
}

#[test]
fn parses_and_serializes_basic_html() {
    let store = parse_html_document("<main id='app'><p>Hello <b>DOM</b></p></main>").unwrap();
    let body_html = serialize_children(&store, store.body()).unwrap();

    assert_eq!(body_html, "<main id=\"app\"><p>Hello <b>DOM</b></p></main>");
    assert_eq!(
        store
            .node_name(
                query_selector(&store, store.body(), "#app")
                    .unwrap()
                    .unwrap()
            )
            .unwrap(),
        "MAIN"
    );
}
