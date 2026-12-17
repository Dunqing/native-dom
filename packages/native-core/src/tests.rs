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

    // An ancestor's pending edit isn't serialized or cloned with the subtree, so it stays:
    // after a walk that covers the subtree, and after one that runs out of budget (17
    // nodes from body against 16).
    mark(&[outer, a, b, other]);
    store.observe_style_attributes_in(a, true);
    assert_eq!(left(), sorted(vec![outer, other]));
    let html = store.document_element();
    mark(&[html, deep]);
    store.observe_style_attributes_in(store.body(), true);
    assert_eq!(left(), vec![html]);
}

#[test]
fn observing_style_attributes_follows_moved_nodes() {
    let mut store =
        parse_html_document("<div id='from'><b id='moved'></b></div><div id='to'></div>").unwrap();
    let body = store.body();
    let find = |store: &DocumentStore, selector: &str| {
        query_selector(store, body, selector).unwrap().unwrap()
    };
    let (from, moved, to) = (
        find(&store, "#from"),
        find(&store, "#moved"),
        find(&store, "#to"),
    );
    store.unsynced_style_attributes.get_mut().insert(moved);
    store.append_child(to, moved).unwrap();

    // The walk reads the tree as it is now: the old parent's subtree no longer holds it.
    store.observe_style_attributes_in(from, true);
    assert!(store.unsynced_style_attributes.borrow().contains(&moved));
    store.observe_style_attributes_in(to, false);
    assert!(store.unsynced_style_attributes.borrow().is_empty());
}
