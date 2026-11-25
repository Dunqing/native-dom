use super::{
    create_html_fragment, insert_html_fragment, parse_html_document, parse_html_fragment,
    replace_with_html_fragment,
};
use crate::{query_selector, serialize_children, serialize_node, text_content};

#[test]
fn parses_implicit_html_head_and_body() {
    let store = parse_html_document("<p>Hello</p>").unwrap();

    assert_eq!(store.node_name(store.document_element()).unwrap(), "HTML");
    assert_eq!(store.node_name(store.head()).unwrap(), "HEAD");
    assert_eq!(store.node_name(store.body()).unwrap(), "BODY");
    assert_eq!(
        serialize_children(&store, store.body()).unwrap(),
        "<p>Hello</p>"
    );
}

#[test]
fn preserves_attributes_and_nested_text() {
    let store =
        parse_html_document("<section id=x class='a b'>Hi <em>there</em></section>").unwrap();

    let section = store.elements_by_id("x")[0];
    assert_eq!(store.elements_by_class("a"), vec![section]);
    assert_eq!(text_content(&store, section).unwrap(), "Hi there");
}

#[test]
fn drops_quote_only_malformed_attributes() {
    let store = parse_html_fragment(
        r#"<span key1="value1""></span><span key1 key2 key3="value3"''" " "></span>"#,
        "div",
    )
    .unwrap();
    let children = store.children(store.document_node()).unwrap();

    assert_eq!(store.attribute_names(children[0]).unwrap(), vec!["key1"]);
    assert_eq!(
        store.attribute_names(children[1]).unwrap(),
        vec!["key1", "key2", "key3"]
    );
}

#[test]
fn keeps_prefixes_of_foreign_attributes() {
    let store = parse_html_fragment(
        concat!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">"##,
            r##"<use xlink:href="#a"></use><use href="#b" xlink:href="#c"></use>"##,
            r##"<text xml:lang="en"></text></svg>"##,
        ),
        "div",
    )
    .unwrap();
    let svg = store.children(store.document_node()).unwrap()[0];
    let children = store.children(svg).unwrap();
    let attribute = |node, name| store.get_attribute(node, name).unwrap();

    assert_eq!(
        store.attribute_names(svg).unwrap(),
        vec!["xmlns", "xmlns:xlink"]
    );
    assert_eq!(attribute(children[0], "xlink:href").as_deref(), Some("#a"));
    assert_eq!(attribute(children[0], "href"), None);
    assert_eq!(
        store.attribute_names(children[1]).unwrap(),
        vec!["href", "xlink:href"]
    );
    assert_eq!(attribute(children[1], "href").as_deref(), Some("#b"));
    assert_eq!(attribute(children[1], "xlink:href").as_deref(), Some("#c"));
    assert_eq!(
        serialize_children(&store, store.document_node()).unwrap(),
        concat!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">"##,
            r##"<use xlink:href="#a"></use><use href="#b" xlink:href="#c"></use>"##,
            r##"<text xml:lang="en"></text></svg>"##,
        )
    );
}

#[test]
fn moves_tables_out_of_malformed_paragraphs() {
    let store = parse_html_document("<p>text<table><tr><td>cell</td></tr></table>").unwrap();

    assert_eq!(
        serialize_children(&store, store.body()).unwrap(),
        "<p>text</p><table><tbody><tr><td>cell</td></tr></tbody></table>"
    );
}

#[test]
fn repairs_tables_in_detached_fragments() {
    let mut store = parse_html_document("<main></main>").unwrap();
    let fragment = create_html_fragment(
        &mut store,
        "<table><caption><table><tr><td>x</td></tr></table></caption></table>",
        "div",
    )
    .unwrap();
    assert_eq!(
        serialize_children(&store, fragment).unwrap(),
        "<table><caption></caption><table><tbody><tr><td>x</td></tr></tbody></table></table>"
    );
}

#[test]
fn moves_direct_table_children_out_of_captions() {
    let store = parse_html_document(
        "<table><caption><table><tr><td>Nested table</td></tr></table></caption><tbody></tbody></table>",
    )
    .unwrap();
    let body = store.body();
    let caption = query_selector(&store, body, "caption").unwrap().unwrap();
    let nested_table = query_selector(&store, caption, "table").unwrap();

    assert!(nested_table.is_none());
}

#[test]
fn parses_fragments_without_document_wrappers() {
    let store = parse_html_fragment("<span>Hi</span><!--ok-->", "div").unwrap();

    assert_eq!(
        serialize_children(&store, store.document_node()).unwrap(),
        "<span>Hi</span><!--ok-->"
    );
}

#[test]
fn creates_detached_html_fragments_in_existing_store() {
    let mut store = parse_html_document("<main></main>").unwrap();
    let fragment = create_html_fragment(&mut store, "<span>Hi</span><!--ok-->", "div").unwrap();

    assert_eq!(
        serialize_children(&store, fragment).unwrap(),
        "<span>Hi</span><!--ok-->"
    );
    assert_eq!(store.node(fragment).unwrap().parent, None);
}

#[test]
fn inserts_html_fragments_at_native_references() {
    let mut store =
        parse_html_document("<main><p id=target>Text</p><footer></footer></main>").unwrap();
    let body = store.body();
    let target = query_selector(&store, body, "#target").unwrap().unwrap();
    let footer = query_selector(&store, body, "footer").unwrap().unwrap();
    let main = query_selector(&store, body, "main").unwrap().unwrap();

    assert!(
        insert_html_fragment(&mut store, main, Some(target), "<header>A</header>", "div").unwrap()
    );
    assert!(
        insert_html_fragment(&mut store, main, Some(footer), "<aside>B</aside>", "div").unwrap()
    );
    assert!(insert_html_fragment(&mut store, target, None, "<span>C</span>", "div").unwrap());

    assert_eq!(
            serialize_children(&store, main).unwrap(),
            "<header>A</header><p id=\"target\">Text<span>C</span></p><aside>B</aside><footer></footer>"
        );
}

#[test]
fn replaces_nodes_with_html_fragments() {
    let mut store =
        parse_html_document("<main><p id=target>Old</p><footer>End</footer></main>").unwrap();
    let body = store.body();
    let target = query_selector(&store, body, "#target").unwrap().unwrap();
    let main = query_selector(&store, body, "main").unwrap().unwrap();

    assert!(replace_with_html_fragment(
        &mut store,
        target,
        "<section>New</section><aside>Side</aside>",
        "div"
    )
    .unwrap());

    assert_eq!(
        serialize_children(&store, main).unwrap(),
        "<section>New</section><aside>Side</aside><footer>End</footer>"
    );
    assert!(query_selector(&store, body, "#target").unwrap().is_none());
}

#[test]
fn preserves_template_contents_as_detached_fragments() {
    let store = parse_html_document(
        "<template id='tpl'><button id='save'>Save</button><span>Next</span></template>",
    )
    .unwrap();
    let template = store.elements_by_id("tpl")[0];
    let content = store.template_content(template).unwrap().unwrap();

    assert_eq!(store.children(template).unwrap(), Vec::new());
    assert_eq!(
        serialize_children(&store, content).unwrap(),
        "<button id=\"save\">Save</button><span>Next</span>"
    );
    assert_eq!(
        serialize_node(&store, template).unwrap(),
        "<template id=\"tpl\"><button id=\"save\">Save</button><span>Next</span></template>"
    );
    assert_eq!(text_content(&store, template).unwrap(), "");
    assert_eq!(text_content(&store, content).unwrap(), "SaveNext");
    assert_eq!(query_selector(&store, store.body(), "#save").unwrap(), None);
    assert!(query_selector(&store, content, "#save").unwrap().is_some());
}

#[test]
fn preserves_document_type_nodes() {
    let store = parse_html_document(
            "<!doctype html public \"-//W3C//DTD HTML 4.01//EN\" \"http://www.w3.org/TR/html4/strict.dtd\"><p>Hello</p>",
        )
        .unwrap();
    let document_type = store.document_type().unwrap();

    assert_eq!(store.node_name(document_type).unwrap(), "html");
    assert_eq!(
        store.document_type_public_id(document_type).unwrap(),
        "-//W3C//DTD HTML 4.01//EN"
    );
    assert_eq!(
        store.document_type_system_id(document_type).unwrap(),
        "http://www.w3.org/TR/html4/strict.dtd"
    );
    assert_eq!(
            serialize_node(&store, document_type).unwrap(),
            "<!DOCTYPE html PUBLIC \"-//W3C//DTD HTML 4.01//EN\" \"http://www.w3.org/TR/html4/strict.dtd\">"
        );
    assert_eq!(
        store.node(document_type).unwrap().parent,
        Some(store.document_node())
    );
    assert_eq!(
        store.node(document_type).unwrap().next_sibling,
        Some(store.document_element())
    );
}
