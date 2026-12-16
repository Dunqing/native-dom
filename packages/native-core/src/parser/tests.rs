use super::{
    create_html_fragment, insert_html_fragment, parse_html_document, parse_html_document_into,
    parse_html_fragment, replace_with_html_fragment, set_html_fragment, FragmentContext,
};
use crate::node::ElementNamespace;
use crate::{query_selector, query_selector_all, serialize_children, serialize_node, text_content};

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
fn parses_a_document_into_its_own_store_and_keeps_the_old_nodes() {
    let mut store = parse_html_document("<!DOCTYPE html><body><div id=old><b>x</b></div>").unwrap();
    let old = store.elements_by_id("old")[0];
    let old_html = store.document_element();

    parse_html_document_into(&mut store, "<section id=new><i>n</i></section>").unwrap();

    // The old nodes keep their ids and contents, detached; the new ones take other ids.
    assert_eq!(
        serialize_node(&store, old).unwrap(),
        "<div id=\"old\"><b>x</b></div>"
    );
    assert!(store.node(old_html).unwrap().parent.is_none());
    assert_ne!(store.document_element(), old_html);
    assert_eq!(
        serialize_children(&store, store.body()).unwrap(),
        "<section id=\"new\"><i>n</i></section>"
    );
    // No doctype: the parser puts the document in quirks mode.
    assert!(store.quirks_mode);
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
fn keeps_attributes_whose_names_have_quotes() {
    let store = parse_html_fragment(
        r#"<span key1="value1""></span><span key1 key2 key3="value3"''" " "></span>"#,
        "div",
    )
    .unwrap();
    let children = store.children(store.document_node()).unwrap();

    // As in Chromium: the tokenizer makes a quote after a value or a name part of the
    // next attribute's name.
    assert_eq!(
        store.attribute_names(children[0]).unwrap(),
        vec!["key1", "\""]
    );
    assert_eq!(
        store.attribute_names(children[1]).unwrap(),
        vec!["key1", "key2", "key3", "''\"", "\""]
    );
    assert_eq!(
        serialize_node(&store, children[0]).unwrap(),
        "<span key1=\"value1\" \"=\"\"></span>"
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
fn keeps_tables_where_the_tree_builder_puts_them() {
    // Without a doctype the document is in quirks mode, where a <table> doesn't close an
    // open <p>.
    let store = parse_html_document("<p>text<table><tr><td>cell</td></tr></table>").unwrap();
    assert_eq!(
        serialize_children(&store, store.body()).unwrap(),
        "<p>text<table><tbody><tr><td>cell</td></tr></tbody></table></p>"
    );
    let store =
        parse_html_document("<!DOCTYPE html><p>text<table><tr><td>cell</td></tr></table>").unwrap();
    assert_eq!(
        serialize_children(&store, store.body()).unwrap(),
        "<p>text</p><table><tbody><tr><td>cell</td></tr></tbody></table>"
    );

    // A table in a caption stays in the caption, in documents and fragments alike.
    let store = parse_html_document(
        "<!DOCTYPE html><table><caption><table><tr><td>x</td></tr></table></caption><tbody></tbody></table>",
    )
    .unwrap();
    let caption = query_selector(&store, store.body(), "caption")
        .unwrap()
        .unwrap();
    assert!(query_selector(&store, caption, "table").unwrap().is_some());
    let mut store = parse_html_document("<main></main>").unwrap();
    let fragment = create_html_fragment(
        &mut store,
        "<table><caption>a<table><tr><td>x</td></tr></table>b</caption></table>",
        "div",
    )
    .unwrap();
    assert_eq!(
        serialize_children(&store, fragment).unwrap(),
        "<table><caption>a<table><tbody><tr><td>x</td></tr></tbody></table>b</caption></table>"
    );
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
fn replacing_with_html_removes_the_node_before_inserting() {
    use crate::document::BoundaryPoint;
    let mut store =
        parse_html_document("<main><i>a</i><u id=target>cccc</u><s>d</s></main>").unwrap();
    let body = store.body();
    let target = query_selector(&store, body, "#target").unwrap().unwrap();
    let main = query_selector(&store, body, "main").unwrap().unwrap();
    let text = store.node(target).unwrap().first_child.unwrap();
    let point = |node, offset| BoundaryPoint { node, offset };
    let range = store.create_live_range(point(text, 1), point(main, 3));

    // The point inside the node goes to its place before the fragment comes in, so it
    // stays before the inserted nodes (Chromium and the DOM Standard: offset 1, not 3).
    assert!(replace_with_html_fragment(&mut store, target, "<q>1</q><q>2</q>", "div").unwrap());
    assert_eq!(
        serialize_children(&store, main).unwrap(),
        "<i>a</i><q>1</q><q>2</q><s>d</s>"
    );
    assert_eq!(
        store.live_range(range).unwrap(),
        [point(main, 1), point(main, 4)]
    );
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

/// The length of the chain of first element children below `root`.
fn first_child_depth(store: &crate::DocumentStore, root: crate::NodeId) -> usize {
    let (mut depth, mut current) = (0, root);
    loop {
        let mut child = store.node(current).unwrap().first_child;
        while let Some(id) = child {
            if matches!(store.node(id).unwrap().kind, crate::NodeKind::Element(_)) {
                break;
            }
            child = store.node(id).unwrap().next_sibling;
        }
        match child {
            Some(id) => (depth, current) = (depth + 1, id),
            None => return depth,
        }
    }
}

#[test]
fn caps_parsed_depth_at_chromiums_512_open_elements() {
    // Chromium's HTMLConstructionSite attaches elements past 512 open ones to their
    // parent's parent; without a cap, markup alone overflowed the native stack.
    let mut store = parse_html_document("<!doctype html><body><main></main>").unwrap();
    let main = query_selector(&store, store.body(), "main")
        .unwrap()
        .unwrap();
    // Chromium 158's [depth, count] for each markup, parsed into a <div> (fragment).
    for (markup, depth, count) in [
        ("<div>".repeat(600), 512, 600),
        ("<div>".repeat(2000), 512, 2000),
        ("<b>".repeat(1000), 512, 1000),
        ("<ul><li>".repeat(600), 512, 1200),
        ("<table><tr><td>".repeat(200), 512, 800),
        (format!("<svg>{}", "<g>".repeat(1000)), 512, 1001),
    ] {
        let div = store.create_element("div");
        store.append_child(main, div).unwrap();
        insert_html_fragment(&mut store, div, None, &markup, "div").unwrap();
        assert_eq!(first_child_depth(&store, div), depth, "{}", &markup[..10]);
        let all = crate::query_selector_all(&store, div, "*").unwrap().len();
        assert_eq!(all, count, "{}", &markup[..10]);
        store.remove_child(main, div).unwrap();
    }

    // Text goes to the current node: the last of the flattened siblings.
    let div = store.create_element("div");
    insert_html_fragment(&mut store, div, None, &("<div>".repeat(1000) + "x"), "div").unwrap();
    let mut deepest = div;
    for _ in 0..511 {
        deepest = store.node(deepest).unwrap().first_child.unwrap();
    }
    let mut children = 0;
    let mut child = store.node(deepest).unwrap().first_child;
    while let Some(id) = child {
        children += 1;
        child = store.node(id).unwrap().next_sibling;
    }
    assert_eq!(children, 489);
    let last = store.node(deepest).unwrap().last_child.unwrap();
    assert_eq!(text_content(&store, last).unwrap(), "x");

    // A document counts html and body: 511 below the body, as in Chromium.
    let store = parse_html_document(&"<div>".repeat(1000)).unwrap();
    assert_eq!(first_child_depth(&store, store.body()), 511);

    // Template contents count from the template's depth.
    let mut store = parse_html_document("").unwrap();
    let template = store.create_element("template");
    store.append_child(store.body(), template).unwrap();
    let content = store.create_document_fragment();
    store.set_template_content(template, content).unwrap();
    // As template.innerHTML parses: into the contents, with a template context.
    insert_html_fragment(&mut store, content, None, &"<div>".repeat(1000), "template").unwrap();
    assert_eq!(first_child_depth(&store, content), 512);
    let store = parse_html_document(&format!(
        "{}<template>{}",
        "<div>".repeat(500),
        "<div>".repeat(100)
    ))
    .unwrap();
    let template = crate::query_selector(&store, store.document_node(), "template")
        .unwrap()
        .unwrap();
    let content = store.template_content(template).unwrap().unwrap();
    // The template is the 503rd open element (html, body, 500 divs, template), so its
    // contents nest 10 deep before the rest flatten, as in Chromium 158.
    assert_eq!(first_child_depth(&store, content), 10);
}

fn namespaces_of_children(
    store: &crate::DocumentStore,
    parent: crate::NodeId,
) -> Vec<ElementNamespace> {
    let mut namespaces = Vec::new();
    let mut child = store.node(parent).unwrap().first_child;
    while let Some(id) = child {
        if let Ok(namespace) = store.element_namespace(id) {
            namespaces.push(namespace);
        }
        child = store.node(id).unwrap().next_sibling;
    }
    namespaces
}

#[test]
fn parses_fragments_in_a_foreign_context_element() {
    let mut store = parse_html_document(
        "<svg><g id=g></g><foreignObject id=fo></foreignObject><title id=t></title></svg>\
         <math><mrow id=r></mrow><annotation-xml id=ax encoding=text/html></annotation-xml></math>",
    )
    .unwrap();
    let body = store.body();
    let find = |store: &crate::DocumentStore, selector| {
        query_selector(store, body, selector).unwrap().unwrap()
    };

    // An SVG context: self-closing tags close, names keep the parser's case.
    let g = find(&store, "#g");
    let context = FragmentContext::for_node(&store, g, None, false).unwrap();
    set_html_fragment(&mut store, g, "<path/><linearGradient/><p>x</p>", context).unwrap();
    assert_eq!(
        serialize_children(&store, g).unwrap(),
        "<path></path><linearGradient></linearGradient><p>x</p>"
    );
    assert_eq!(
        namespaces_of_children(&store, g),
        [
            ElementNamespace::Svg,
            ElementNamespace::Svg,
            ElementNamespace::Html
        ]
    );

    // foreignObject (adjusted from the store's lowercase name) and title are HTML integration
    // points.
    for selector in ["#fo", "#t"] {
        let point = find(&store, selector);
        let context = FragmentContext::for_node(&store, point, None, false).unwrap();
        set_html_fragment(&mut store, point, "<b>x</b><circle/>", context).unwrap();
        assert_eq!(
            namespaces_of_children(&store, point),
            [ElementNamespace::Html, ElementNamespace::Html],
            "{selector}"
        );
    }

    let mrow = find(&store, "#r");
    let context = FragmentContext::for_node(&store, mrow, None, false).unwrap();
    set_html_fragment(&mut store, mrow, "<mi>x</mi><mspace/><mn>1</mn>", context).unwrap();
    assert_eq!(
        serialize_children(&store, mrow).unwrap(),
        "<mi>x</mi><mspace></mspace><mn>1</mn>"
    );

    // annotation-xml with an HTML encoding is an integration point through its attribute.
    let annotation = find(&store, "#ax");
    let context = FragmentContext::for_node(&store, annotation, None, false).unwrap();
    set_html_fragment(&mut store, annotation, "<p>z</p><mi/>", context).unwrap();
    assert_eq!(
        namespaces_of_children(&store, annotation),
        [ElementNamespace::Html, ElementNamespace::Html]
    );
}

#[test]
fn parses_fragments_in_another_namespace_and_body_contexts() {
    let mut store = parse_html_document("<div id=d></div>").unwrap();
    let body = store.body();
    let other = store.create_element("foo");
    store
        .set_element_namespace(other, ElementNamespace::Other)
        .unwrap();
    store.append_child(body, other).unwrap();
    let context = FragmentContext::for_node(&store, other, Some(""), false).unwrap();
    set_html_fragment(&mut store, other, "<b>x</b><tr><td>y", context).unwrap();
    assert_eq!(
        serialize_children(&store, other).unwrap(),
        "<b>x</b><tr><td>y</td></tr>"
    );
    assert_eq!(
        namespaces_of_children(&store, other),
        [ElementNamespace::Html, ElementNamespace::Other]
    );

    // insertAdjacentHTML's context: an HTML html element, or a node that isn't an element,
    // gives a body context; innerHTML's keeps the html element.
    let html = store.document_element();
    let context = FragmentContext::for_node(&store, html, None, true).unwrap();
    let fragment = create_html_fragment(&mut store, "<head></head><p>x</p>", context).unwrap();
    assert_eq!(serialize_children(&store, fragment).unwrap(), "<p>x</p>");
    let document = store.document_node();
    let context = FragmentContext::for_node(&store, document, None, true).unwrap();
    let fragment = create_html_fragment(&mut store, "<tr><td>x</td></tr>", context).unwrap();
    assert_eq!(serialize_children(&store, fragment).unwrap(), "x");

    let table = store.create_element("table");
    store.append_child(body, table).unwrap();
    let context = FragmentContext::for_node(&store, table, None, true).unwrap();
    assert!(insert_html_fragment(&mut store, table, None, "<tr><td>x</td></tr>", context).unwrap());
    assert_eq!(
        serialize_children(&store, table).unwrap(),
        "<tbody><tr><td>x</td></tr></tbody>"
    );
}

#[test]
fn empty_fragment_parses_clear_or_insert_nothing() {
    let mut store =
        parse_html_document("<!DOCTYPE html><body><div id=host><b>x</b></div>").unwrap();
    let host = store.elements_by_id("host")[0];
    set_html_fragment(&mut store, host, "", "div").unwrap();
    assert_eq!(serialize_children(&store, host).unwrap(), "");

    let fragment = create_html_fragment(&mut store, "", "div").unwrap();
    assert!(store.node(fragment).unwrap().first_child.is_none());

    assert!(!insert_html_fragment(&mut store, host, None, "", "div").unwrap());
    let text = store.create_text("t");
    store.append_child(host, text).unwrap();
    assert!(insert_html_fragment(&mut store, text, None, "", "div").is_err());
    assert!(insert_html_fragment(&mut store, text, None, "<i></i>", "div").is_err());
}

#[test]
fn fragment_parses_into_the_root_refresh_the_head_and_body() {
    let mut store =
        parse_html_document("<!DOCTYPE html><head><title>t</title></head><body><p>a</p>").unwrap();
    let html = store.document_element();
    set_html_fragment(
        &mut store,
        html,
        "<head></head><body><main>b</main></body>",
        "html",
    )
    .unwrap();
    assert_eq!(
        serialize_children(&store, store.body()).unwrap(),
        "<main>b</main>"
    );
    assert_eq!(store.node(store.head()).unwrap().parent, Some(html));

    // Empty markup in an html context still makes a head and a body.
    set_html_fragment(&mut store, html, "", "html").unwrap();
    assert_eq!(
        serialize_children(&store, html).unwrap(),
        "<head></head><body></body>"
    );
    assert_eq!(store.node(store.body()).unwrap().parent, Some(html));
    let fragment = create_html_fragment(&mut store, "", "html").unwrap();
    assert_eq!(
        serialize_children(&store, fragment).unwrap(),
        "<head></head><body></body>"
    );
}

#[test]
fn fragment_parses_take_the_documents_quirks_mode() {
    for (doctype, expected) in [
        (
            "",
            "<p>a<table><tbody><tr><td>b</td></tr></tbody></table></p>",
        ),
        (
            "<!DOCTYPE html>",
            "<p>a</p><table><tbody><tr><td>b</td></tr></tbody></table>",
        ),
    ] {
        let mut store = parse_html_document(&format!("{doctype}<body>")).unwrap();
        let body = store.body();
        set_html_fragment(&mut store, body, "<p>a<table><tr><td>b</table>", "body").unwrap();
        assert_eq!(serialize_children(&store, body).unwrap(), expected);
    }
}

#[test]
fn fragment_parses_in_a_form_ignore_nested_forms() {
    let mut store =
        parse_html_document("<!DOCTYPE html><form id=outer><div id=d></div></form>").unwrap();
    let div = store.elements_by_id("d")[0];
    let context = FragmentContext::for_node(&store, div, None, false).unwrap();
    set_html_fragment(
        &mut store,
        div,
        "<form id=inner><input name=q></form><input name=r>",
        context,
    )
    .unwrap();
    assert_eq!(
        serialize_children(&store, div).unwrap(),
        "<input name=\"q\"><input name=\"r\">"
    );

    // A template builds its contents from scratch: no form pointer there.
    let template = store.create_element("template");
    store.append_child(div, template).unwrap();
    let content = store.template_content(template).unwrap().unwrap();
    let context = FragmentContext::for_node(&store, template, None, false).unwrap();
    set_html_fragment(
        &mut store,
        content,
        "<div><form></div><input type=text></form>",
        context,
    )
    .unwrap();
    assert!(query_selector(&store, content, "form").unwrap().is_some());
}

#[test]
fn noscript_follows_the_scripting_flag() {
    let first_child_is_text = |store: &crate::DocumentStore, id| {
        let child = store.node(id).unwrap().first_child.unwrap();
        matches!(store.node(child).unwrap().kind, crate::NodeKind::Text(_))
    };
    let markup = "<!DOCTYPE html><body><noscript><p>a&amp;b</p></noscript>";
    let scripted = parse_html_document(markup).unwrap();
    let noscript = query_selector(&scripted, scripted.body(), "noscript")
        .unwrap()
        .unwrap();
    assert!(first_child_is_text(&scripted, noscript));
    assert_eq!(
        serialize_children(&scripted, noscript).unwrap(),
        "<p>a&amp;b</p>"
    );

    // DOMParser's documents have no scripting: the contents are markup, and text in a
    // noscript is escaped.
    let mut inert = super::parse_html_document_with_scripting(markup, false).unwrap();
    let noscript = query_selector(&inert, inert.body(), "noscript")
        .unwrap()
        .unwrap();
    assert!(!first_child_is_text(&inert, noscript));
    inert.clear_children(noscript).unwrap();
    let text = inert.create_text("a<b");
    inert.append_child(noscript, text).unwrap();
    assert_eq!(serialize_children(&inert, noscript).unwrap(), "a&lt;b");

    // With scripting, a fragment in a noscript context is text, while a template's
    // contents are inert.
    let mut store = parse_html_document("<!DOCTYPE html><body><noscript></noscript>").unwrap();
    let noscript = query_selector(&store, store.body(), "noscript")
        .unwrap()
        .unwrap();
    let context = FragmentContext::for_node(&store, noscript, None, false).unwrap();
    set_html_fragment(&mut store, noscript, "<b>c</b>", context).unwrap();
    assert!(first_child_is_text(&store, noscript));
    let template = store.create_element("template");
    let content = store.template_content(template).unwrap().unwrap();
    let context = FragmentContext::for_node(&store, template, None, false).unwrap();
    set_html_fragment(
        &mut store,
        content,
        "<noscript><p>a</p></noscript>",
        context,
    )
    .unwrap();
    let noscript = store.node(content).unwrap().first_child.unwrap();
    assert!(!first_child_is_text(&store, noscript));
}

#[test]
fn the_parser_keeps_form_owners_outside_the_form() {
    let store = parse_html_document(
        "<!DOCTYPE html><table><form id=f><tr><td><input name=a></td></tr></form></table><input name=b>",
    )
    .unwrap();
    let form = store.elements_by_id("f")[0];
    let inputs = query_selector_all(&store, store.body(), "input").unwrap();
    assert_eq!(store.parser_form_owner(inputs[0]), Some(form));
    assert_eq!(store.parser_form_owner(inputs[1]), None);
    assert_eq!(store.form_control_ids(form).unwrap(), vec![inputs[0]]);

    // A fragment parse sets none, as in Chromium.
    let mut store = parse_html_document("<!DOCTYPE html><div id=d></div>").unwrap();
    let div = store.elements_by_id("d")[0];
    set_html_fragment(
        &mut store,
        div,
        "<table><form id=f><tr><td><input name=a></td></tr></form></table>",
        "div",
    )
    .unwrap();
    let input = query_selector(&store, div, "input").unwrap().unwrap();
    assert_eq!(store.parser_form_owner(input), None);

    // Moving the control to another tree ends the association.
    let mut store = parse_html_document(
        "<!DOCTYPE html><div><form id=f></div><input id=i><input id=j form=x></form>",
    )
    .unwrap();
    let form = store.elements_by_id("f")[0];
    let input = store.elements_by_id("i")[0];
    assert_eq!(store.parser_form_owner(input), Some(form));
    assert_eq!(store.form_control_ids(form).unwrap(), vec![input]);
    let parent = store.node(input).unwrap().parent.unwrap();
    store.remove_child(parent, input).unwrap();
    assert_eq!(store.parser_form_owner(input), None);
}

/// Chromium 158 values: the owner resets as in `ResetFormOwner`, not on read.
#[test]
fn parser_form_owners_reset_as_in_chromium() {
    let html = "<!DOCTYPE html><table id=t><form id=f><tr><td><input id=i></td></tr></form></table><div id=o></div><form id=g></form>";
    let setup = || {
        let store = parse_html_document(html).unwrap();
        let [t, f, i, o, g] = ["t", "f", "i", "o", "g"].map(|id| store.elements_by_id(id)[0]);
        (store, t, f, i, o, g)
    };

    // Moving the control within the document resets it, even back to where it was.
    let (mut store, _, _, i, o, _) = setup();
    store.append_child(o, i).unwrap();
    assert_eq!(store.parser_form_owner(i), None);
    let (mut store, _, _, i, _, _) = setup();
    let td = store.node(i).unwrap().parent.unwrap();
    store.remove_child(td, i).unwrap();
    store.append_child(td, i).unwrap();
    assert_eq!(store.form_owner_without_form_attribute(i), None);

    // Any change to the form attribute resets it; other attributes don't.
    let (mut store, _, f, i, _, _) = setup();
    store.set_attribute(i, "x", "1").unwrap();
    store.remove_attribute(i, "form").unwrap();
    assert_eq!(store.parser_form_owner(i), Some(f));
    store.set_attribute(i, "form", "f").unwrap();
    store.remove_attribute(i, "form").unwrap();
    assert_eq!(store.parser_form_owner(i), None);
    assert!(store.form_control_ids(f).unwrap().is_empty());

    // Removing the form from the control's tree resets it, even when put back.
    let (mut store, _, f, i, _, _) = setup();
    let table = store.node(f).unwrap().parent.unwrap();
    let next = store.node(f).unwrap().next_sibling;
    store.remove_child(table, f).unwrap();
    store.insert_before(table, f, next).unwrap();
    assert_eq!(store.parser_form_owner(i), None);

    // Moving both together keeps it, and it wins over a new form ancestor.
    let (mut store, t, f, i, _, g) = setup();
    let body = store.body();
    store.remove_child(body, t).unwrap();
    assert_eq!(store.parser_form_owner(i), Some(f));
    store.append_child(g, t).unwrap();
    assert_eq!(store.form_owner_without_form_attribute(i), Some(f));
    assert_eq!(store.form_control_ids(f).unwrap(), vec![i]);
    assert!(store.form_control_ids(g).unwrap().is_empty());

    // Misnested end tags: removing the form's parent separates them.
    let mut store =
        parse_html_document("<!DOCTYPE html><div id=a><form id=f></div><input id=i></form>")
            .unwrap();
    let [a, i] = ["a", "i"].map(|id| store.elements_by_id(id)[0]);
    let body = store.body();
    store.remove_child(body, a).unwrap();
    assert_eq!(store.parser_form_owner(i), None);
}

#[test]
fn templates_outside_html_have_no_contents() {
    let mut store = parse_html_document("<!DOCTYPE html><body>").unwrap();
    let body = store.body();
    set_html_fragment(
        &mut store,
        body,
        "<svg><template><circle/></template></svg>",
        "body",
    )
    .unwrap();
    assert_eq!(
        serialize_children(&store, body).unwrap(),
        "<svg><template><circle></circle></template></svg>"
    );
    let template = query_selector(&store, body, "template").unwrap().unwrap();
    assert_eq!(store.template_content(template).unwrap(), None);

    // createElementNS(svg, "template")
    let template = store.create_element("template");
    store
        .set_element_namespace(template, ElementNamespace::Svg)
        .unwrap();
    assert_eq!(store.template_content(template).unwrap(), None);
    let circle = store.create_element("circle");
    store.append_child(template, circle).unwrap();
    assert_eq!(
        serialize_children(&store, template).unwrap(),
        "<circle></circle>"
    );
}

#[test]
fn void_elements_serialize_no_children_and_is_comes_first() {
    let mut store = parse_html_document("<!DOCTYPE html><body><p id=i></p>").unwrap();
    let br = store.create_element("br");
    let b = store.create_element("b");
    store.append_child(br, b).unwrap();
    assert_eq!(serialize_children(&store, br).unwrap(), "");
    assert_eq!(serialize_node(&store, br).unwrap(), "<br>");

    let p = store.elements_by_id("i")[0];
    store.set_is_value(p, "a\"b".to_owned());
    assert_eq!(
        serialize_node(&store, p).unwrap(),
        "<p is=\"a&quot;b\" id=\"i\"></p>"
    );
}

#[test]
fn document_parses_attach_declarative_shadow_roots() {
    use crate::document::{DECLARATIVE_SHADOW_CLONABLE, DECLARATIVE_SHADOW_CLOSED};
    let mut store = parse_html_document(concat!(
        "<!DOCTYPE html><div id=h><template shadowrootmode=open><slot></slot><b>s</b></template>light</div>",
        "<div id=c><template shadowrootmode=closed shadowrootclonable>one</template><template shadowrootmode=open>two</template></div>",
        "<img><template shadowrootmode=bogus>x</template>",
        "<template><x-a><template shadowrootmode=open>in</template></x-a></template>",
    ))
    .unwrap();
    let host = store.elements_by_id("h")[0];
    let root = store.shadow_root_of(host).unwrap();
    assert_eq!(
        serialize_children(&store, root).unwrap(),
        "<slot></slot><b>s</b>"
    );
    assert_eq!(serialize_children(&store, host).unwrap(), "light");

    // A host with a shadow root keeps the second template.
    let closed = store.elements_by_id("c")[0];
    let closed_root = store.shadow_root_of(closed).unwrap();
    assert_eq!(serialize_children(&store, closed_root).unwrap(), "one");
    assert_eq!(
        serialize_children(&store, closed).unwrap(),
        "<template shadowrootmode=\"open\">two</template>"
    );
    // An invalid mode keeps the template; inside template contents a custom element hosts.
    assert!(store.shadow_root_of(store.body()).is_none());
    let roots = store.take_declarative_shadow_roots();
    assert_eq!(roots.len(), 3);
    assert_eq!(roots[0], (host, root, 0));
    assert_eq!(
        roots[1],
        (
            closed,
            closed_root,
            DECLARATIVE_SHADOW_CLOSED | DECLARATIVE_SHADOW_CLONABLE
        )
    );
    assert!(store.take_declarative_shadow_roots().is_empty());

    // Neither fragment parses nor documents without scripting (DOMParser) attach.
    let markup = "<div id=h><template shadowrootmode=open>s</template></div>";
    let body = store.body();
    set_html_fragment(&mut store, body, markup, "body").unwrap();
    let host = query_selector(&store, body, "#h").unwrap().unwrap();
    assert!(store.shadow_root_of(host).is_none());
    let inert = super::parse_html_document_with_scripting(markup, false).unwrap();
    assert!(inert.shadow_root_of(inert.elements_by_id("h")[0]).is_none());
}

/// `shadowrootmode` is enumerated, so ASCII case-insensitive (Chromium 158), though
/// html5ever matches it exactly; a template that stays keeps the value as written.
#[test]
fn shadowrootmode_is_ascii_case_insensitive() {
    let mut store = parse_html_document(concat!(
        "<!DOCTYPE html><div id=a><template shadowrootmode=OPEN>x</template></div>",
        "<div id=b><template shadowrootmode=Closed>y</template></div>",
        "<div id=c><template shadowrootmode=open>1</template><template shadowrootmode=OPEN>2</template></div>",
        "<div id=d><template shadowrootmode=\"opEn \">z</template></div>",
    ))
    .unwrap();
    let [a, b, c, d] = ["a", "b", "c", "d"].map(|id| store.elements_by_id(id)[0]);
    let a_root = store.shadow_root_of(a).unwrap();
    assert_eq!(serialize_children(&store, a_root).unwrap(), "x");
    let b_root = store.shadow_root_of(b).unwrap();
    assert_eq!(serialize_children(&store, b).unwrap(), "");
    assert_eq!(
        serialize_children(&store, c).unwrap(),
        "<template shadowrootmode=\"OPEN\">2</template>"
    );
    assert!(store.shadow_root_of(d).is_none());
    let roots = store.take_declarative_shadow_roots();
    assert_eq!(roots[0], (a, a_root, 0));
    assert_eq!(
        roots[1],
        (b, b_root, crate::document::DECLARATIVE_SHADOW_CLOSED)
    );

    // Without scripting the template stays as written.
    let inert = super::parse_html_document_with_scripting(
        "<div id=h><template shadowrootmode=OPEN>s</template></div>",
        false,
    )
    .unwrap();
    let host = inert.elements_by_id("h")[0];
    assert_eq!(
        serialize_children(&inert, host).unwrap(),
        "<template shadowrootmode=\"OPEN\">s</template>"
    );
}

#[test]
fn the_parser_fills_selectedcontent_from_the_selected_option() {
    let store = parse_html_document(concat!(
        "<!DOCTYPE html><select id=a><button><selectedcontent></selectedcontent></button>",
        "<option>one</option><option selected><b>two</b></option></select>",
        "<select id=b><div><option disabled>x</option><option>d</option></div>",
        "<button><selectedcontent>old</selectedcontent><selectedcontent></selectedcontent></button></select>",
        "<select id=c multiple><button><selectedcontent></selectedcontent></button><option selected>m</option></select>",
        // Options in a disabled optgroup are disabled, with a div between them too
        // (Chromium 158), unless selected.
        "<select id=d><button><selectedcontent></selectedcontent></button><optgroup disabled><option>A</option>",
        "<div><option>B</option></div></optgroup><optgroup><option>C</option></optgroup></select>",
        "<select id=e><button><selectedcontent></selectedcontent></button>",
        "<optgroup disabled><option selected>A</option></optgroup><option>B</option></select>",
        "<select id=f><button><selectedcontent></selectedcontent></button><optgroup disabled><option>A</option></optgroup></select>",
    ))
    .unwrap();
    let contents = |id: &str| {
        let select = store.elements_by_id(id)[0];
        query_selector_all(&store, select, "selectedcontent")
            .unwrap()
            .into_iter()
            .map(|node| serialize_children(&store, node).unwrap())
            .collect::<Vec<_>>()
    };
    assert_eq!(contents("a"), vec!["<b>two</b>"]);
    // The first enabled option, into the first selectedcontent only.
    assert_eq!(contents("b"), vec!["d", ""]);
    assert_eq!(contents("c"), vec![""]);
    assert_eq!(contents("d"), vec!["C"]);
    assert_eq!(contents("e"), vec!["A"]);
    assert_eq!(contents("f"), vec![""]);
}

/// insertAdjacentHTML and outerHTML parse into a fragment script never sees: once emptied
/// into the document it is freed with what it inserted, so a body filled by many such calls
/// and emptied gives its whole arena back, as one filled by a single call does.
#[test]
fn html_insertion_fragments_are_freed() {
    for replace in [false, true] {
        let mut store = crate::DocumentStore::new();
        store.link_chunk(0);
        store.enable_node_freeing();
        let body = store.body();
        let start = store.arena_len();
        let markup = "<b></b>".repeat(100);
        for _ in 0..50 {
            if replace {
                let placeholder = store.create_element("i");
                store.append_child(body, placeholder).unwrap();
                assert!(
                    replace_with_html_fragment(&mut store, placeholder, &markup, "body").unwrap()
                );
            } else {
                insert_html_fragment(&mut store, body, None, &markup, "body").unwrap();
            }
        }
        assert_eq!(store.children(body).unwrap().len(), 5000);
        store.clear_children(body).unwrap();
        store.reclaim_detached();
        assert_eq!(store.live_slot_count(), start, "replace: {replace}");
        assert_eq!(store.arena_len(), start, "replace: {replace}");
    }

    // A failed insertion leaves the parsed nodes in the fragment, which go with it.
    let mut store = crate::DocumentStore::new();
    store.link_chunk(0);
    store.enable_node_freeing();
    let body = store.body();
    let elsewhere = store.create_element("i");
    let start = store.live_slot_count();
    assert!(insert_html_fragment(&mut store, body, Some(elsewhere), "<b>x</b>", "body").is_err());
    assert!(store.live_slot_count() > start);
    store.reclaim_detached();
    assert_eq!(store.live_slot_count(), start);
}

/// Chromium 158 parses `<?target data?>` in HTML as a processing instruction. Each
/// expected value is `div.innerHTML` after setting it to the input, in Playwright's
/// Chromium 158.0.8127.88.
#[test]
fn parses_processing_instructions_as_chromium_does() {
    let cases = [
        ("<?t a='1'?>", "<?t a='1'?>"),
        ("<?t?>", "<?t ?>"),
        ("<?t\n?>", "<?t ?>"),
        ("<?_x?>", "<?_x ?>"),
        ("<?t-?>", "<?t- ?>"),
        ("<?t_9?>", "<?t_9 ?>"),
        ("<?T X?>", "<?T X?>"),
        ("<?t data>more", "<?t data?>more"),
        ("<?t a?b?>", "<?t a?b?>"),
        ("<?t??>", "<?t ??>"),
        ("<?t a??>", "<?t a??>"),
        ("<?t ? >?>", "<?t ? ?>?&gt;"),
        ("<?t a> b ?>", "<?t a?> b ?&gt;"),
        ("<?t\ta\x0Cb\r\nc?>", "<?t a\x0Cb\nc?>"),
        ("<?t a\0b?>", "<?t a\u{FFFD}b?>"),
        ("<?xmlx a?>", "<?xmlx a?>"),
        ("<?xml-stylesheetx?>", "<?xml-stylesheetx ?>"),
        // Reserved or invalid targets stay bogus comments.
        ("<?xml version='1.0'?>", "<!--?xml version='1.0'?-->"),
        ("<?XML a?>", "<!--?XML a?-->"),
        ("<?Xml-Stylesheet a?>", "<!--?Xml-Stylesheet a?-->"),
        ("<?>", "<!--?-->"),
        ("<??>", "<!--??-->"),
        ("<?1x y?>", "<!--?1x y?-->"),
        ("<? t?>", "<!--? t?-->"),
        ("<?/t?>", "<!--?/t?-->"),
        ("<?t-a:b c?>", "<!--?t-a:b c?-->"),
        ("<?t\0a?>", "<!--?t\u{FFFD}a?-->"),
        // End of file drops the unfinished instruction.
        ("x<?", "x"),
        ("x<?t", "x"),
        ("x<?t a", "x"),
        ("x<?t a?", "x"),
        // Placed where a comment would be.
        (
            "<table><?t a?><tr>",
            "<table><?t a?><tbody><tr></tr></tbody></table>",
        ),
        ("<table>x<?t a?>", "x<table><?t a?></table>"),
        ("<svg><?t a?></svg>", "<svg><?t a?></svg>"),
        ("<select><?t?></select>", "<select><?t ?></select>"),
        (
            "<textarea><?t?></textarea>",
            "<textarea>&lt;?t?&gt;</textarea>",
        ),
    ];
    for (input, expected) in cases {
        let store = parse_html_fragment(input, "div").unwrap();
        assert_eq!(
            serialize_children(&store, store.document_node()).unwrap(),
            expected,
            "{input:?}"
        );
    }

    // Chromium 158, DOMParser text/html: processing instructions before the doctype go to
    // the document without switching it to quirks mode.
    let store = parse_html_document(
        "<?a?><!doctype html><?b?><html><?c?><head><?d?></head><?e?><body><?f?></body><?g?></html><?h?>",
    )
    .unwrap();
    assert!(!store.quirks_mode);
    assert_eq!(
        serialize_children(&store, store.document_node()).unwrap(),
        "<?a ?><!DOCTYPE html><?b ?><html><?c ?><head><?d ?></head><?e ?><body><?f ?></body><?g ?></html><?h ?>"
    );
}
