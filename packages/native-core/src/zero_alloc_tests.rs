//! Warmed compiled-selector queries into pre-reserved storage must not call the
//! Rust allocator. The unit-test binary counts allocator calls made on the test
//! thread while a measured closure runs; other test threads are not counted.
//!
//! This lives in the unit tests rather than `tests/` because an integration test
//! links the N-API registration code, which needs symbols only Node provides.

use crate::{
    closest_with_parsed, matches_selector, matches_selector_with_parsed, parse_html_document,
    parse_selector_list, query_selector_all_into, query_selector_first, serialize_children,
    set_html_fragment, DocumentStore, NodeId, NodeIdSlot, NodeKind, SelectorRegistry,
};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

const ITERATIONS: usize = 100_000;

thread_local! {
    static COUNTING: Cell<bool> = const { Cell::new(false) };
    static CALLS: Cell<u64> = const { Cell::new(0) };
    static BYTES: Cell<u64> = const { Cell::new(0) };
}

struct CountingAllocator;

fn record_call() {
    if COUNTING.try_with(Cell::get).unwrap_or(false) {
        let _ = CALLS.try_with(|calls| calls.set(calls.get() + 1));
    }
}

fn record_bytes(bytes: usize) {
    if COUNTING.try_with(Cell::get).unwrap_or(false) {
        let _ = BYTES.try_with(|total| total.set(total.get() + bytes as u64));
    }
}

// SAFETY: every call forwards to the system allocator unchanged.
unsafe impl GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        record_call();
        record_bytes(layout.size());
        unsafe { System.alloc(layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        record_call();
        record_bytes(layout.size());
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        record_call();
        record_bytes(new_size.saturating_sub(layout.size()));
        unsafe { System.realloc(ptr, layout, new_size) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        record_call();
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator;

/// Allocator calls made on this thread while `run` executes.
fn allocator_calls(run: impl FnOnce()) -> u64 {
    CALLS.with(|calls| calls.set(0));
    COUNTING.with(|counting| counting.set(true));
    run();
    COUNTING.with(|counting| counting.set(false));
    CALLS.with(Cell::get)
}

/// Bytes requested from the allocator on this thread while `run` executes.
fn allocated_bytes(run: impl FnOnce()) -> u64 {
    BYTES.with(|total| total.set(0));
    COUNTING.with(|counting| counting.set(true));
    run();
    COUNTING.with(|counting| counting.set(false));
    BYTES.with(Cell::get)
}

/// The upstream turbo-dom suite component: a form with 30 rows.
fn component_html() -> String {
    let rows: String = (0..30)
        .map(|index| {
            let class = if index % 3 == 0 { "row active" } else { "row" };
            format!("<li class=\"{class}\"><span>Item {index}</span><button>buy</button></li>")
        })
        .collect();
    format!(
        "<!doctype html><html><body><form><label for=\"q\">Search</label>\
         <input id=\"q\" type=\"text\" /><ul class=\"results\">{rows}</ul>\
         <button type=\"submit\">Go</button></form></body></html>"
    )
}

/// Matching descendants of `root` in tree order, found by matching every node
/// against a freshly parsed selector.
fn reference_matches(store: &DocumentStore, root: NodeId, selector: &str) -> Vec<NodeId> {
    store
        .document_order(root)
        .unwrap()
        .into_iter()
        .filter(|id| *id != root)
        .filter(|id| matches!(store.node(*id).unwrap().kind, NodeKind::Element(_)))
        .filter(|id| matches_selector(store, *id, selector).unwrap())
        .collect()
}

/// Runs warmed `querySelectorAll`, `querySelector`, `matches`, and `closest`
/// queries for `selector` and asserts that they allocate nothing and keep
/// returning the reference result in order.
fn assert_queries_do_not_allocate(
    store: &DocumentStore,
    root: NodeId,
    selector: &str,
    expected_len: usize,
) {
    let mut registry = SelectorRegistry::new();
    let handle = registry.compile(selector).unwrap();
    let expected = reference_matches(store, root, selector);
    assert_eq!(expected.len(), expected_len, "{selector}");
    let expected_slots: Vec<f64> = expected.iter().copied().map(f64::from_node_id).collect();
    let first = expected[0];
    let last = *expected.last().unwrap();
    // Pre-reserved and sufficient: both slot types the API supports.
    let mut encoded = vec![0.0_f64; expected.len() + 8];
    let mut ids = vec![root; expected.len() + 8];

    let mut run = || {
        let parsed = registry.get(handle).unwrap();
        let count = query_selector_all_into(store, root, parsed, &mut encoded).unwrap();
        assert!(count == expected_slots.len() && encoded[..count] == expected_slots[..]);
        let count = query_selector_all_into(store, root, parsed, &mut ids).unwrap();
        assert!(count == expected.len() && ids[..count] == expected[..]);
        assert!(query_selector_first(store, root, parsed).unwrap() == Some(first));
        assert!(matches_selector_with_parsed(store, last, parsed));
        assert!(!matches_selector_with_parsed(store, root, parsed));
        assert!(closest_with_parsed(store, last, parsed).unwrap() == Some(last));
    };
    for _ in 0..16 {
        run();
    }
    let calls = allocator_calls(|| {
        for _ in 0..ITERATIONS {
            run();
        }
    });
    assert_eq!(
        calls, 0,
        "`{selector}` made {calls} allocator calls in {ITERATIONS} warmed iterations"
    );
}

#[test]
fn indexed_selector_queries_do_not_allocate() {
    let store = parse_html_document(&component_html()).unwrap();
    // Tag index candidates filtered by class.
    assert_queries_do_not_allocate(&store, store.document_node(), "li.active", 10);
    // Class index candidates, queried from a subtree root.
    let form = query_selector_first(
        &store,
        store.document_node(),
        &parse_selector_list("form").unwrap(),
    )
    .unwrap()
    .unwrap();
    assert_queries_do_not_allocate(&store, form, ".row", 30);
}

#[test]
fn traversal_selector_queries_do_not_allocate() {
    let store = parse_html_document(&component_html()).unwrap();
    // Combinators are matched during a tree walk, not from an index.
    assert_queries_do_not_allocate(&store, store.document_node(), "form ul > li button", 30);
    // A selector list matches each node once, in tree order, without a seen-set.
    assert_queries_do_not_allocate(
        &store,
        store.document_node(),
        "li.active > button, label, span",
        41,
    );
}

#[test]
fn indexed_results_are_sorted_in_place_without_allocating() {
    // Insert each row before the previous one, so the tag index lists the rows in
    // the reverse of tree order and every query has to sort.
    let mut store = DocumentStore::new();
    let list = store.create_element("ul");
    store.append_child(store.body(), list).unwrap();
    for index in 0..40 {
        let row = store.create_element("li");
        store
            .set_attribute(
                row,
                "class",
                if index % 2 == 0 { "row even" } else { "row" },
            )
            .unwrap();
        let first = store.node(list).unwrap().first_child;
        store.insert_before(list, row, first).unwrap();
    }
    let mut index_order = store.elements_by_tag_name("li");
    index_order.reverse();
    assert_eq!(
        index_order,
        reference_matches(&store, store.document_node(), "li")
    );

    assert_queries_do_not_allocate(&store, store.document_node(), "li", 40);
    assert_queries_do_not_allocate(&store, store.document_node(), "li.even", 20);
}

#[test]
fn indexed_results_in_partly_ascending_order_are_sorted() {
    // Rows appended in order, then rows inserted in front of them, then rows
    // appended again: each index ascends, drops back, and ascends again, so the
    // earliest match is neither the first nor the last index candidate.
    let mut store = DocumentStore::new();
    let list = store.create_element("ul");
    store.append_child(store.body(), list).unwrap();
    let add = |store: &mut DocumentStore, class: &str, at_front: bool| {
        let row = store.create_element("li");
        store.set_attribute(row, "class", class).unwrap();
        let before = if at_front {
            store.node(list).unwrap().first_child
        } else {
            None
        };
        store.insert_before(list, row, before).unwrap();
    };
    for index in 0..12 {
        add(
            &mut store,
            if index >= 10 { "row hit" } else { "row" },
            false,
        );
    }
    for index in 0..6 {
        add(&mut store, if index == 3 { "row hit" } else { "row" }, true);
    }
    for _ in 0..2 {
        add(&mut store, "row hit", false);
    }

    assert_queries_do_not_allocate(&store, store.document_node(), "li", 20);
    assert_queries_do_not_allocate(&store, store.document_node(), ".row", 20);
    assert_queries_do_not_allocate(&store, store.document_node(), "li.hit", 5);
}

#[test]
fn undersized_storage_reports_the_full_count_for_a_retry() {
    let store = parse_html_document(&component_html()).unwrap();
    let mut registry = SelectorRegistry::new();
    let root = store.document_node();
    for selector in ["li.active", "form ul > li button"] {
        let handle = registry.compile(selector).unwrap();
        let parsed = registry.get(handle).unwrap();
        let expected = reference_matches(&store, root, selector);
        let mut none: [f64; 0] = [];
        assert_eq!(
            query_selector_all_into(&store, root, parsed, &mut none).unwrap(),
            expected.len()
        );
        let mut small = [0.0_f64; 3];
        assert_eq!(
            query_selector_all_into(&store, root, parsed, &mut small).unwrap(),
            expected.len()
        );
        let mut retry = vec![0.0_f64; expected.len()];
        assert_eq!(
            query_selector_all_into(&store, root, parsed, &mut retry).unwrap(),
            expected.len()
        );
        assert_eq!(
            retry.into_iter().map(f64::to_node_id).collect::<Vec<_>>(),
            expected
        );
    }
}

#[test]
fn allocator_counter_detects_allocations() {
    let store = parse_html_document(&component_html()).unwrap();
    let parsed = parse_selector_list("li.active").unwrap();
    let root = store.document_node();
    assert!(allocator_calls(|| drop(std::hint::black_box(vec![0_u8; 16]))) >= 2);
    // The `Vec`-returning query, kept for the string APIs, allocates its result.
    let calls = allocator_calls(|| {
        let ids = crate::query::query_selector_all_with_parsed(&store, root, &parsed).unwrap();
        assert_eq!(ids.len(), 10);
    });
    assert!(calls > 0);
}

/// Setting innerHTML used to size the parser's side tables by arena index, so
/// every fragment parse allocated memory for every node the document had ever
/// created, detached ones included.
#[test]
fn fragment_parsing_allocates_independent_of_arena_size() {
    let html = "<li>a</li><template><b>t</b></template><svg><foreignObject><p>x</p>\
                </foreignObject></svg><math><annotation-xml encoding=\"text/html\"><i>y</i>\
                </annotation-xml></math><?pi ignored?>";
    let mut store =
        parse_html_document("<!doctype html><html><body><ul></ul></body></html>").unwrap();
    let list = store.body();
    set_html_fragment(&mut store, list, html, "ul").unwrap();
    let expected = serialize_children(&store, list).unwrap();
    let small = allocated_bytes(|| set_html_fragment(&mut store, list, html, "ul").unwrap());

    for _ in 0..200_000 {
        store.create_element("span");
    }
    let large = allocated_bytes(|| set_html_fragment(&mut store, list, html, "ul").unwrap());

    assert_eq!(serialize_children(&store, list).unwrap(), expected);
    assert!(
        large < small * 2 + 4096,
        "a fragment parse allocated {large} bytes with 200,000 extra nodes, {small} without"
    );
}

#[test]
fn attribute_reads_and_value_updates_do_not_allocate() {
    let mut store = parse_html_document(
        "<!doctype html><html><body><div class=\"x active\" data-state=\"open\"></div>\
         <p class=\"active\"></p></body></html>",
    )
    .unwrap();
    let body = store.body();
    let div = store.node(body).unwrap().first_child.unwrap();
    // Warm: the first update can grow the style change log.
    store.set_attribute(div, "data-state", "shut").unwrap();
    store.set_attribute(div, "class", "x").unwrap();
    store.set_attribute(div, "class", "x active").unwrap();

    let calls = allocator_calls(|| {
        for index in 0..ITERATIONS {
            let open = index % 2 == 0;
            assert!(store.attribute(div, "data-state").unwrap().is_some());
            assert!(store.attribute(div, "aria-label").unwrap().is_none());
            // Reuses the value's buffer.
            let state = if open { "open" } else { "shut" };
            store.set_attribute(div, "data-state", state).unwrap();
            // Only the toggled token's index entry changes, and it keeps its other node.
            store
                .set_attribute(div, "class", if open { "x" } else { "x active" })
                .unwrap();
            assert!(store.node_name_parts(div).unwrap() == ("div", true));
        }
    });
    assert_eq!(calls, 0);
    assert_eq!(store.indexed_elements_by_class("x"), &[div]);
    assert_eq!(store.indexed_elements_by_class("active").len(), 2);
}

#[test]
fn inserted_nodes_without_names_or_steps_do_not_allocate() {
    let store = parse_html_document(
        "<!doctype html><html><body><div><p><span></span>text</p><b></b></div>\
         <section id=\"named\"><form><i id=\"inner\"></i></form></section></body></html>",
    )
    .unwrap();
    let body = store.body();
    let div = store.node(body).unwrap().first_child.unwrap();
    let section = store.node(div).unwrap().next_sibling.unwrap();

    let calls = allocator_calls(|| {
        for _ in 0..ITERATIONS {
            assert!(store
                .inserted_nodes(body, Some(div), Some(div))
                .unwrap()
                .is_none());
        }
    });
    assert_eq!(calls, 0);

    let inserted = store
        .inserted_nodes(body, Some(section), Some(section))
        .unwrap()
        .unwrap();
    assert_eq!(inserted.names, ["named", "inner"]);
    assert!(inserted.name_values.is_empty());
    assert_eq!(inserted.forms.len(), 1);
    assert!(!inserted.has_frames);
    assert!(inserted.step_elements.is_empty());
    // The walk stays inside the range: the html element's other children aren't visited.
    let html = store.node(body).unwrap().parent.unwrap();
    let inserted = store
        .inserted_nodes(html, Some(body), Some(body))
        .unwrap()
        .unwrap();
    assert_eq!(inserted.names, ["named", "inner"]);
}

#[test]
fn class_changes_reindex_only_changed_tokens() {
    let mut store = parse_html_document(
        "<!doctype html><html><body><div class=\"a b b c\"></div></body></html>",
    )
    .unwrap();
    let div = store.node(store.body()).unwrap().first_child.unwrap();
    store.set_attribute(div, "class", "c d a d").unwrap();
    assert!(store.indexed_elements_by_class("b").is_empty());
    for token in ["a", "c", "d"] {
        assert_eq!(store.indexed_elements_by_class(token), &[div], "{token}");
    }
    store.remove_attribute(div, "class").unwrap();
    for token in ["a", "b", "c", "d"] {
        assert!(store.indexed_elements_by_class(token).is_empty(), "{token}");
    }
    // Only `class` is the class attribute: freeing unindexes only that one.
    store.set_attribute(div, "CLASS", "e").unwrap();
    assert!(store.indexed_elements_by_class("e").is_empty());
}

/// CSS shaped like a compiled framework stylesheet: short rules, one per line,
/// so html5ever delivers the `<style>` text in many small chunks.
fn stylesheet_text(bytes: usize) -> String {
    let mut css = String::with_capacity(bytes + 64);
    let mut index = 0;
    while css.len() < bytes {
        css.push_str(&format!(
            ".v-btn--size-{index} {{\n  padding: 0 {index}px;\n  color: rgba(0,0,0,.87);\n}}\n"
        ));
        index += 1;
    }
    css
}

/// The parser used to merge each text chunk into the previous text node by
/// cloning the node's whole string, so a long `<style>` cost time and memory
/// quadratic in its length (50 KB of CSS requested 244 MB).
#[test]
fn parsed_text_runs_grow_in_place() {
    let mut store = parse_html_document("<!doctype html><html><body></body></html>").unwrap();
    let body = store.body();
    for kb in [50, 200] {
        let css = stylesheet_text(kb * 1024);
        let html = format!("<style>{css}</style>");
        let mut calls = 0;
        let bytes = allocated_bytes(|| {
            calls = allocator_calls(|| set_html_fragment(&mut store, body, &html, "body").unwrap());
        });
        let style = store.node(body).unwrap().first_child.unwrap();
        let text = store.node(style).unwrap().first_child.unwrap();
        assert!(matches!(&store.node(text).unwrap().kind, NodeKind::Text(value) if *value == css));
        assert!(
            bytes < 4 * css.len() as u64 + 64 * 1024 && calls < 200,
            "a {kb} KB <style> made {calls} allocator calls for {bytes} bytes"
        );
    }
}

/// Creating elements and short text, and setting short attribute values and text data,
/// allocate nothing per node: element and attribute names are atoms, values and text up
/// to 24 bytes are inline, and an element's attribute list is one block. Only the
/// amortized growth of the store's node array and indexes remains.
#[test]
fn node_creation_with_short_names_and_values_does_not_allocate_per_node() {
    const N: u64 = 1000;
    let mut store = DocumentStore::new();
    let body = store.body();
    // Warm the dynamic atoms and the store's arrays.
    for _ in 0..N {
        let element = store.create_element("my-card");
        store.set_attribute(element, "data-state", "open").unwrap();
    }
    let elements = allocator_calls(|| {
        for _ in 0..N {
            store.create_element("div");
            store.create_element("my-card");
        }
    });
    assert!(
        elements < N / 20,
        "createElement: {elements} calls for {}",
        2 * N
    );

    let mut ids = Vec::new();
    for _ in 0..N {
        ids.push(store.create_element("div"));
    }
    let attributes = allocator_calls(|| {
        for &id in &ids {
            store
                .set_attribute(id, "aria-label", "Open the menu")
                .unwrap();
            store.set_attribute(id, "data-state", "closed").unwrap();
        }
    });
    // The two-attribute list's block per element: room for one, then for two (an
    // element's first attribute takes exactly one slot, `AttributeList::insert`), plus
    // the style log's amortized growth.
    assert!(
        attributes <= 2 * N + N / 50,
        "setAttribute: {attributes} calls for {}",
        2 * N
    );
    let updates = allocator_calls(|| {
        for &id in &ids {
            store.set_attribute(id, "data-state", "open").unwrap();
        }
    });
    // The style log's amortized growth only.
    assert!(
        updates < N / 50,
        "setAttribute updates: {updates} calls for {N}"
    );

    let text = store.create_text("x");
    store.append_child(body, text).unwrap();
    let texts = allocator_calls(|| {
        for _ in 0..N {
            store.create_text("Body text, some words");
        }
    });
    assert!(texts < N / 20, "createTextNode: {texts} calls for {N}");
    let data = allocator_calls(|| {
        for _ in 0..N {
            store.set_node_value(text, "new data").unwrap();
            store.set_text_content(text, "other data").unwrap();
        }
    });
    assert!(
        data < N / 50,
        "setting short text data: {data} calls for {}",
        2 * N
    );
}
