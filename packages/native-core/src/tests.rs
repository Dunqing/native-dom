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

#[test]
fn observing_style_attributes_clears_only_the_subtree() {
    let store = parse_html_document(
        "<div id='outer'><p id='a'><b id='b'></b></p><i id='c'></i><i></i><i></i><i></i><i></i>\
         <i></i><i></i><i></i><i></i><i><u id='deep'></u></i></div><span id='other'></span>",
    )
    .unwrap();
    let find = |selector: &str| {
        query_selector(&store, store.body(), selector)
            .unwrap()
            .unwrap()
    };
    let (outer, a, b, c, deep, other) = (
        find("#outer"),
        find("#a"),
        find("#b"),
        find("#c"),
        find("#deep"),
        find("#other"),
    );
    let mark = |ids: &[_]| {
        let mut unsynced = store.unsynced_style_attributes.borrow_mut();
        unsynced.clear();
        unsynced.extend(ids.iter().copied());
    };
    let left = || {
        let mut ids: Vec<_> = store
            .unsynced_style_attributes
            .borrow()
            .iter()
            .copied()
            .collect();
        ids.sort_by_key(|id| id.index());
        ids
    };
    let sorted = |mut ids: Vec<_>| {
        ids.sort_by_key(|id: &super::NodeId| id.index());
        ids
    };

    // A subtree within the walk's budget.
    mark(&[a, b, c, other]);
    store.observe_style_attributes_in(a, true);
    assert_eq!(left(), sorted(vec![c, other]));
    mark(&[a, b, c, other]);
    store.observe_style_attributes_in(a, false);
    assert_eq!(left(), sorted(vec![a, c, other]));

    // A subtree past the budget (8 nodes per entry): the set scan clears the rest.
    mark(&[deep]);
    store.observe_style_attributes_in(outer, false);
    assert_eq!(left(), vec![]);
    mark(&[deep, other]);
    store.observe_style_attributes_in(outer, true);
    assert_eq!(left(), vec![other]);
}
