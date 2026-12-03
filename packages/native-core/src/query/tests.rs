use super::{closest, matches_selector, query_selector, query_selector_all, SelectorError};
use crate::{parse_html_document, DocumentStore, ElementNamespace};

#[test]
fn matches_id_class_tag_and_attribute_fast_paths() {
    let store = parse_html_document(
        "<main><button id=save class='primary action' data-kind=submit>Save</button></main>",
    )
    .unwrap();
    let body = store.body();
    let button = query_selector(&store, body, "#save").unwrap().unwrap();

    assert_eq!(
        query_selector(&store, body, ".primary").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "button").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "button.action").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "[data-kind]").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "[data-kind=submit]").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "*[class~=primary]").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "button[data-kind=submit]").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "button#save").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "button.primary.action").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "button.primary[data-kind=submit]").unwrap(),
        Some(button)
    );
    let main = query_selector(&store, body, "main").unwrap().unwrap();
    assert_eq!(query_selector(&store, main, "*").unwrap(), Some(button));
}

#[test]
fn returns_indexed_selector_matches_in_document_order_after_insert_before() {
    let mut store = DocumentStore::new();
    let parent = store.create_element("main");
    let second = store.create_element("input");
    let first = store.create_element("input");
    let body = store.body();
    store.set_attribute(second, "type", "url").unwrap();
    store.set_attribute(first, "type", "url").unwrap();
    store.append_child(body, parent).unwrap();
    store.append_child(parent, second).unwrap();
    store.insert_before(parent, first, Some(second)).unwrap();

    assert_eq!(
        query_selector_all(&store, body, "input[type=url]").unwrap(),
        vec![first, second]
    );
    assert_eq!(
        query_selector(&store, body, "input[type=url]").unwrap(),
        Some(first)
    );
}

#[test]
fn matches_selector_and_closest_reuse_parsed_selector_chains() {
    let store = parse_html_document(
            "<main class=shell><section data-kind=panel><button id=save class='primary action'>Save</button></section></main>",
        )
        .unwrap();
    let body = store.body();
    let main = query_selector(&store, body, "main").unwrap().unwrap();
    let section = query_selector(&store, body, "section").unwrap().unwrap();
    let button = query_selector(&store, body, "#save").unwrap().unwrap();

    assert!(matches_selector(&store, button, "main > section button.primary").unwrap());
    assert!(matches_selector(&store, button, "a, button.action").unwrap());
    assert!(!matches_selector(&store, section, "button.primary").unwrap());
    assert_eq!(
        closest(&store, button, "[data-kind=panel], main").unwrap(),
        Some(section)
    );
    assert_eq!(closest(&store, button, ".shell").unwrap(), Some(main));
    assert_eq!(closest(&store, button, "aside").unwrap(), None);
}

#[test]
fn matches_escaped_identifier_selectors() {
    let store = parse_html_document(
            "<main><button id='v-0:1' class='size:4' data-key='0abc' q:shadowroot>Save</button><label for='v-0:1'>Save</label></main>",
        )
        .unwrap();
    let body = store.body();
    let button = query_selector(&store, body, "#v-0\\:1").unwrap().unwrap();

    assert_eq!(store.node_name(button).unwrap(), "BUTTON");
    assert_eq!(
        query_selector(&store, body, ".size\\:4").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "[data-key=\"\\30 abc\"]").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "[q\\:shadowroot]").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "button#v-0\\:1").unwrap(),
        Some(button)
    );
    assert_eq!(
        query_selector(&store, body, "label[for=\"v-0\\:1\"]")
            .unwrap()
            .map(|id| store.node_name(id).unwrap()),
        Some("LABEL".to_string())
    );
    assert_eq!(
        query_selector(
            &store,
            body,
            "[aria-controls~=\"popup\"][role~=\"combobox\"]:not(select)"
        )
        .unwrap(),
        None
    );
}

#[test]
fn matches_dash_attribute_and_multiple_not_selectors() {
    let store = parse_html_document(
        "<main><input id=plain><input id=typed type=checkbox><input id=list list=items><a href='javascript:void(0)'></a><div class='foo'></div><div class='foo bar'></div><div class='foo other'></div><span attr1='value1-extra' attr3='bracket[]bracket'></span></main>",
    )
    .unwrap();
    let body = store.body();
    let plain = query_selector(&store, body, "#plain").unwrap().unwrap();
    let first_foo = query_selector(&store, body, ".foo").unwrap().unwrap();
    let span = query_selector(&store, body, "span").unwrap().unwrap();

    assert_eq!(
        query_selector(&store, body, "input:not([type]):not([list])").unwrap(),
        Some(plain)
    );
    assert_eq!(
        query_selector(&store, body, "input:not([list])[type=\"checkbox\"]").unwrap(),
        Some(query_selector(&store, body, "#typed").unwrap().unwrap())
    );
    assert_eq!(
        query_selector(&store, body, "input:not([list])[type=\"search\"]").unwrap(),
        None
    );
    assert_eq!(
        query_selector(&store, body, "a[href]:not([href *= \"javascript:\" i])").unwrap(),
        None
    );
    assert_eq!(
        query_selector(&store, body, ".foo:not(.bar, .other)").unwrap(),
        Some(first_foo)
    );
    assert_eq!(
        query_selector(&store, body, "[attr1|=\"value1\"]").unwrap(),
        Some(span)
    );
    assert_eq!(
        query_selector(&store, body, "[class|=\"foo\"]").unwrap(),
        Some(first_foo)
    );
    assert_eq!(
        query_selector(
            &store,
            body,
            "span[attr1=\"value1-extra\"][attr3=\"bracket[]bracket\"]"
        )
        .unwrap(),
        Some(span)
    );
}

#[test]
fn matches_trailing_not_tag_selectors() {
    let store = parse_html_document(
            "<main><button id='trigger' role='combobox' aria-controls='popup list'></button><select id='native' role='combobox' aria-controls='popup'></select><div id='popup' role='listbox'></div></main>",
        )
        .unwrap();
    let body = store.body();
    let trigger = query_selector(&store, body, "#trigger").unwrap().unwrap();

    assert_eq!(
        query_selector(
            &store,
            body,
            "[aria-controls~=\"popup\"][role~=\"combobox\"]:not(select)"
        )
        .unwrap(),
        Some(trigger)
    );
}

#[test]
fn matches_trailing_not_compound_selectors() {
    let store = parse_html_document(
            "<head><style data-emotion='css'></style><style data-emotion='css' data-s=''></style></head><body><div class='item blocked'></div><div class='item'></div></body>",
        )
        .unwrap();
    let head = store.head();
    let body = store.body();
    let style = query_selector(&store, head, "style[data-emotion]:not([data-s])")
        .unwrap()
        .unwrap();
    let item = query_selector(&store, body, ".item:not(.blocked)")
        .unwrap()
        .unwrap();

    assert_eq!(store.node_name(style).unwrap(), "STYLE");
    assert_eq!(store.node_name(item).unwrap(), "DIV");
    assert_eq!(
        store.get_attribute(item, "class").unwrap().as_deref(),
        Some("item")
    );
}

#[test]
fn matches_attribute_operators() {
    let store = parse_html_document(
            "<main><a id=target class='item primary' href='https://example.test/page' data-id='row-42' title='Open details'></a><a id=other href='/local'></a></main>",
        )
        .unwrap();
    let body = store.body();
    let target = query_selector(&store, body, "#target").unwrap().unwrap();

    assert_eq!(
        query_selector(&store, body, "[href^='https://']").unwrap(),
        Some(target)
    );
    assert_eq!(
        query_selector(&store, body, "a[href$='/page']").unwrap(),
        Some(target)
    );
    assert_eq!(
        query_selector(&store, body, "a[title*=details]").unwrap(),
        Some(target)
    );
    assert_eq!(
        query_selector(&store, body, "a.item[data-id^=row]").unwrap(),
        Some(target)
    );
    assert_eq!(
        query_selector(&store, body, "a.item[href*='example.test']").unwrap(),
        Some(target)
    );
}

#[test]
fn matches_quoted_empty_attribute_values() {
    let store = parse_html_document(
        "<main><div id=target data-v-app=''></div><div id=other data-v-app='mounted'></div></main>",
    )
    .unwrap();
    let body = store.body();
    let target = query_selector(&store, body, "#target").unwrap().unwrap();

    assert_eq!(
        query_selector(&store, body, "div[data-v-app=\"\"]").unwrap(),
        Some(target)
    );
    assert_eq!(
        query_selector(&store, body, "[data-v-app='']").unwrap(),
        Some(target)
    );
    assert_eq!(
        query_selector(&store, body, "div[data-v-app^=\"\"]").unwrap(),
        None
    );
    assert!(matches!(
        query_selector(&store, body, "div[data-v-app=]"),
        Err(SelectorError::Unsupported(_))
    ));
}

#[test]
fn matches_child_position_pseudo_classes() {
    let store = parse_html_document(
        "<ul><li id=one checked></li><template></template><li id=two disabled></li><li id=three></li><span id=four></span></ul>",
    )
    .unwrap();
    let body = store.body();
    let one = query_selector(&store, body, "#one").unwrap().unwrap();
    let two = query_selector(&store, body, "#two").unwrap().unwrap();
    let three = query_selector(&store, body, "#three").unwrap().unwrap();
    let four = query_selector(&store, body, "#four").unwrap().unwrap();
    let list = query_selector(&store, body, "ul").unwrap().unwrap();

    assert_eq!(
        query_selector(&store, body, "li:nth-child(1)").unwrap(),
        Some(one)
    );
    assert_eq!(
        query_selector(&store, body, "li:nth-child(3)").unwrap(),
        Some(two)
    );
    assert_eq!(
        query_selector(&store, body, "li:nth-child(even)").unwrap(),
        Some(three)
    );
    assert_eq!(
        query_selector(&store, body, "li:first-child").unwrap(),
        Some(one)
    );
    assert_eq!(query_selector(&store, body, "li:last-child").unwrap(), None);
    assert_eq!(
        query_selector(&store, list, ":first-child").unwrap(),
        Some(one)
    );
    assert_eq!(
        query_selector(&store, list, ":last-child").unwrap(),
        Some(four)
    );
    assert_eq!(
        query_selector(&store, body, "li:first-of-type").unwrap(),
        Some(one)
    );
    assert_eq!(
        query_selector(&store, body, "span:only-of-type").unwrap(),
        Some(four)
    );
    assert_eq!(
        query_selector(&store, body, "span:nth-of-type(1)").unwrap(),
        Some(four)
    );
    assert_eq!(
        query_selector(&store, body, ":nth-child(n+1 of span)").unwrap(),
        Some(four)
    );
    assert_eq!(
        query_selector(&store, body, ":nth-child(2n+1 of li)").unwrap(),
        Some(one)
    );
    assert_eq!(
        query_selector(&store, body, ":nth-last-child(n+1 of span)").unwrap(),
        Some(four)
    );
    assert_eq!(
        query_selector(&store, body, "li:nth-last-child(2n)").unwrap(),
        Some(three)
    );
    assert_eq!(
        query_selector(&store, body, "li:nth-last-of-type(2n)").unwrap(),
        Some(two)
    );
    // `checked` and `disabled` attributes on an <li> don't make it a form control.
    assert_eq!(query_selector(&store, body, ":checked").unwrap(), None);
    assert_eq!(query_selector(&store, body, ":disabled").unwrap(), None);
}

#[test]
fn matches_scope_and_root_pseudo_classes() {
    let store = parse_html_document(
        "<main id=scope><span id=direct></span><p><span id=nested></span></p></main>",
    )
    .unwrap();
    let body = store.body();
    let document_element = store.document_element();
    let main = query_selector(&store, body, "#scope").unwrap().unwrap();
    let direct = query_selector(&store, body, "#direct").unwrap().unwrap();
    let nested = query_selector(&store, body, "#nested").unwrap().unwrap();

    assert_eq!(
        query_selector(&store, store.document_node(), ":root").unwrap(),
        Some(document_element)
    );
    assert!(matches_selector(&store, document_element, ":root").unwrap());
    assert!(!matches_selector(&store, main, ":root").unwrap());
    assert!(matches_selector(&store, main, ":scope").unwrap());
    assert_eq!(
        query_selector_all(&store, main, ":scope").unwrap(),
        Vec::<_>::new()
    );
    assert_eq!(
        query_selector_all(&store, main, ":scope > span").unwrap(),
        vec![direct]
    );
    assert_eq!(
        query_selector_all(&store, main, ":scope span").unwrap(),
        vec![direct, nested]
    );
}

#[test]
fn matches_is_and_where_pseudo_functions() {
    let store = parse_html_document(
        "<main><div id=first></div><span id=target class=match data-kind='a,b'></span></main>",
    )
    .unwrap();
    let body = store.body();
    let first = query_selector(&store, body, "#first").unwrap().unwrap();
    let target = query_selector(&store, body, "#target").unwrap().unwrap();

    assert_eq!(
        query_selector(&store, body, ":is(span.match)").unwrap(),
        Some(target)
    );
    assert_eq!(
        query_selector(&store, body, ":where(div, span[data-kind='a,b'])").unwrap(),
        Some(first)
    );
    assert!(matches_selector(&store, target, ":is(div, span.match)").unwrap());
    assert!(matches_selector(&store, target, "span:where([data-kind='a,b'])").unwrap());
    assert!(!matches_selector(&store, target, ":where(div)").unwrap());
}

#[test]
fn matches_has_pseudo_function_for_descendant_and_child_selectors() {
    let store = parse_html_document(
        "<main><section id=direct><button class=primary>Save</button></section><section id=nested><div><button class=primary>Edit</button></div></section><span id=before-video></span><video></video><h1 id=heading></h1><h2></h2><aside><span></span></aside></main>",
    )
    .unwrap();
    let body = store.body();
    let direct = query_selector(&store, body, "#direct").unwrap().unwrap();
    let nested = query_selector(&store, body, "#nested").unwrap().unwrap();
    let before_video = query_selector(&store, body, "#before-video")
        .unwrap()
        .unwrap();
    let heading = query_selector(&store, body, "#heading").unwrap().unwrap();

    assert_eq!(
        query_selector(&store, body, "section:has(button.primary)").unwrap(),
        Some(direct)
    );
    assert_eq!(
        query_selector_all(&store, body, "section:has(> button)").unwrap(),
        vec![direct]
    );
    assert!(matches_selector(&store, nested, ":has(button.primary)").unwrap());
    assert!(!matches_selector(&store, nested, ":has(> button)").unwrap());
    assert_eq!(
        query_selector(&store, body, "span:has(+ video)").unwrap(),
        Some(before_video)
    );
    assert_eq!(
        query_selector(&store, body, "h1:has(+h2)").unwrap(),
        Some(heading)
    );
    assert!(matches_selector(&store, heading, ":has(+h2)").unwrap());
}

#[test]
fn returns_results_in_tree_order() {
    let store =
        parse_html_document("<ul><li class=item>1</li><li><span class=item>2</span></li></ul>")
            .unwrap();

    let matches = query_selector_all(&store, store.body(), ".item").unwrap();

    assert_eq!(matches.len(), 2);
    assert_eq!(store.node_name(matches[0]).unwrap(), "LI");
    assert_eq!(store.node_name(matches[1]).unwrap(), "SPAN");
}

#[test]
fn indexed_fast_paths_are_scoped_to_the_query_root() {
    let store = parse_html_document(
        "<main><section id=inside class=item></section></main><aside class=item></aside>",
    )
    .unwrap();
    let main = query_selector(&store, store.body(), "main")
        .unwrap()
        .unwrap();
    let matches = query_selector_all(&store, main, ".item").unwrap();

    assert_eq!(matches.len(), 1);
    assert_eq!(
        store.get_attribute(matches[0], "id").unwrap().as_deref(),
        Some("inside")
    );
}

#[test]
fn matches_combinators_and_selector_groups() {
    let store = parse_html_document(
            "<main><section><p id=first class=item></p><span></span><p id=second class=item></p><em id=third></em></section><aside id=side></aside></main>",
        )
        .unwrap();
    let body = store.body();

    let first = query_selector(&store, body, "#first").unwrap().unwrap();
    let second = query_selector(&store, body, "#second").unwrap().unwrap();
    let third = query_selector(&store, body, "#third").unwrap().unwrap();
    let side = query_selector(&store, body, "#side").unwrap().unwrap();

    assert_eq!(
        query_selector_all(&store, body, "section .item").unwrap(),
        vec![first, second]
    );
    assert_eq!(
        query_selector_all(&store, body, "main > aside").unwrap(),
        vec![side]
    );
    assert_eq!(
        query_selector_all(&store, body, "span + p").unwrap(),
        vec![second]
    );
    assert_eq!(
        query_selector_all(&store, body, "p ~ em").unwrap(),
        vec![third]
    );
    assert_eq!(
        query_selector_all(&store, body, "#side, #first").unwrap(),
        vec![first, side]
    );
}

#[test]
fn parses_pseudo_elements_and_popover_open_without_matching() {
    let store = parse_html_document("<div popover><span></span></div><p></p>").unwrap();
    let body = store.body();

    for selector in [
        "div:popover-open",
        "div::before",
        "div:after",
        "::marker",
        "input::placeholder",
        "::-webkit-scrollbar",
        "::-webkit-scrollbar:hover",
        "::highlight(name)",
        "::view-transition-group(*.card)",
        "::slotted(span)",
        "::slotted(span)::before",
        "::part(label)",
        ":host",
        ":host(.x) span",
        ":is(:popover-open) span",
        // :is() forgives the nested :has() by dropping it.
        "div:has(:is(:has(span)))",
    ] {
        assert_eq!(
            query_selector(&store, body, selector),
            Ok(None),
            "{selector} should parse and match nothing"
        );
    }
    let p = query_selector(&store, body, "p").unwrap();
    assert_eq!(query_selector(&store, body, "div::before, p"), Ok(p));
    // No popover is showing.
    assert!(query_selector(&store, body, "[popover]:not(:popover-open)")
        .unwrap()
        .is_some());

    for selector in [
        "::foo",
        "::slotted",
        "::slotted()",
        "::slotted(0)",
        "::-internal-loading-auto-fill-button",
        "::-apple-attachment-controls-container",
        ":not(::before)",
        "::before span",
        "::highlight()",
        ".a:has(.b:has(.c))",
    ] {
        assert!(
            matches!(
                query_selector(&store, body, selector),
                Err(SelectorError::Unsupported(_))
            ),
            "{selector} should be invalid"
        );
    }
    assert!(query_selector(&store, body, "div:has(span)")
        .unwrap()
        .is_some());
    assert!(query_selector(&store, body, "div:has([title=':has(x)'])")
        .unwrap()
        .is_none());
}

#[test]
fn rejects_attribute_names_that_are_not_identifiers() {
    let store =
        parse_html_document("<main><button data-1x=1 -a=2 _b=3>Save</button></main>").unwrap();
    let body = store.body();
    for selector in ["[1]", "[-1]", "[1=x]", "[2^=x]"] {
        assert!(
            query_selector(&store, body, selector).is_err(),
            "{selector} should be invalid"
        );
    }
    for selector in ["[data-1x]", "[-a]", "[_b]", "[data-1x=\"1\"]"] {
        assert!(
            query_selector(&store, body, selector).unwrap().is_some(),
            "{selector} should match"
        );
    }
}

#[test]
fn computes_selector_specificity_per_selectors_level_4() {
    use super::selector_specificity;
    let packed = |ids: u32, classes: u32, types: u32| Some(ids << 20 | classes << 10 | types);
    let cases = [
        ("*", packed(0, 0, 0)),
        ("div", packed(0, 0, 1)),
        ("div p", packed(0, 0, 2)),
        (".a.b", packed(0, 2, 0)),
        ("#x .a > span", packed(1, 1, 1)),
        ("[type=text]", packed(0, 1, 0)),
        ("a:hover", packed(0, 1, 1)),
        ("input::placeholder", packed(0, 0, 2)),
        ("p:before", packed(0, 0, 2)),
        ("::-webkit-scrollbar-thumb:hover", packed(0, 1, 1)),
        ("svg|rect", packed(0, 0, 1)),
        ("li:nth-child(2n of .a)", packed(0, 2, 1)),
        ("li:lang(en)", packed(0, 1, 1)),
        // :is(), :not() and :has() take their most specific argument;
        // :where() adds nothing.
        (":is(#a, .b) span", packed(1, 0, 1)),
        ("div:not(.a, #b)", packed(1, 0, 1)),
        ("div:has(> .a .b)", packed(0, 2, 1)),
        (":where(#a .b) span", packed(0, 0, 1)),
        (":is(span) :where(span)", packed(0, 0, 1)),
        // Forgiving lists drop invalid arguments.
        (":is(.a, :::bad)", packed(0, 1, 0)),
        (":host", packed(0, 1, 0)),
        (":host(.a)", packed(0, 2, 0)),
        ("::slotted(span)", packed(0, 0, 2)),
        // The most specific selector of a list.
        ("a, #b, .c", packed(1, 0, 0)),
        // Blocks left open at the end are closed, as CSS Syntax does.
        ("button:not([type]", packed(0, 1, 1)),
        ("", None),
        ("a..b", None),
    ];
    for (selector, expected) in cases {
        assert_eq!(selector_specificity(selector), expected, "{selector}");
    }
    // Counts do not carry into the next component: 12 type selectors lose
    // to one class, and 12 classes to one id.
    let many_types = "div ".repeat(12);
    assert!(selector_specificity(&many_types) < selector_specificity(".a"));
    assert!(selector_specificity(&".a".repeat(12)) < selector_specificity("#a"));
}

#[test]
fn accepts_user_action_pseudo_classes() {
    let mut store =
        parse_html_document("<main id=outer><a href=#>x</a><button id=b>b</button></main><p></p>")
            .unwrap();
    let body = store.body();
    let button = query_selector(&store, body, "#b").unwrap().unwrap();
    let main = query_selector(&store, body, "#outer").unwrap().unwrap();
    let paragraph = query_selector(&store, body, "p").unwrap().unwrap();
    // No pointer exists, so nothing is hovered, active, or visited.
    for selector in [
        "a:hover",
        ":hover",
        "button:active",
        ":visited",
        "a:hover, p:active",
    ] {
        assert_eq!(
            query_selector(&store, body, selector).unwrap(),
            None,
            "{selector}"
        );
    }
    assert!(matches_selector(&store, button, "button:not(:hover)").unwrap());
    // :focus-within matches nothing until something is focused, then the
    // focused element and its ancestors.
    assert!(!matches_selector(&store, main, ":focus-within").unwrap());
    store.set_selector_focus(vec![button]);
    assert!(matches_selector(&store, button, ":focus-within").unwrap());
    assert!(matches_selector(&store, main, ":focus-within").unwrap());
    assert!(!matches_selector(&store, paragraph, ":focus-within").unwrap());
}

#[test]
fn matches_defined_by_each_elements_custom_element_state() {
    let mut store = parse_html_document(
        "<div></div><x-a></x-a><x-b></x-b><button is=x-c></button><font-face></font-face>",
    )
    .unwrap();
    let body = store.body();
    let find =
        |store: &DocumentStore, selector| query_selector(store, body, selector).unwrap().unwrap();
    let (div, a, b) = (
        find(&store, "div"),
        find(&store, "x-a"),
        find(&store, "x-b"),
    );
    let (button, font_face) = (find(&store, "button"), find(&store, "font-face"));
    let defined = |store: &DocumentStore, id| matches_selector(store, id, ":defined").unwrap();
    assert!(defined(&store, div));
    assert!(
        defined(&store, font_face),
        "reserved names are not custom element names"
    );
    assert!(!defined(&store, a));
    assert!(
        !defined(&store, button),
        "an is value without a definition is undefined"
    );

    // Defining a name changes elements created afterwards; existing ones
    // stay undefined until their constructor runs.
    store.define_custom_element("x-a".to_owned(), false);
    assert!(!defined(&store, a));
    let created = store.create_element("x-a");
    assert!(defined(&store, created));
    assert!(store.set_custom_element_defined(a));
    assert!(!store.set_custom_element_defined(a));
    assert!(defined(&store, a));
    assert!(!defined(&store, b));

    let clone = store.clone_node(b, false).unwrap();
    assert!(!defined(&store, clone));
    let clone_of_defined = store.clone_node(a, false).unwrap();
    assert!(defined(&store, clone_of_defined));

    let svg = store.create_element("x-b");
    store
        .set_element_namespace(svg, ElementNamespace::Svg)
        .unwrap();
    assert!(defined(&store, svg));
}

#[test]
fn matches_lang_dir_and_state_as_chromium_does() {
    let mut store = parse_html_document(
        "<div id=fr lang=fr-CA><span id=inherits></span><span id=empty lang=''></span></div>\
         <div id=rtl dir=rtl><p id=p></p><bdi id=bdi>abc</bdi><input id=tel type=tel>\
         <div id=bad dir=foo></div></div>\
         <div id=auto dir=auto>123 <b dir=ltr>\u{5e9}</b> \u{645}\u{631}\u{62d}\u{628}\u{627}</div>\
         <div id=weak dir=auto>\u{661}\u{662} abc</div>",
    )
    .unwrap();
    let body = store.body();
    let ids = |store: &DocumentStore, selector: &str| -> Vec<String> {
        query_selector_all(store, body, selector)
            .unwrap()
            .into_iter()
            .map(|id| store.get_attribute(id, "id").unwrap().unwrap_or_default())
            .collect()
    };
    assert_eq!(ids(&store, ":lang(fr)"), ["fr", "inherits"]);
    assert_eq!(ids(&store, ":lang(FR-ca)"), ["fr", "inherits"]);
    assert!(ids(&store, ":lang(fr-c)").is_empty());
    // Chromium takes a single identifier.
    for invalid in [
        ":lang('fr')",
        ":lang(fr, en)",
        ":lang()",
        ":dir()",
        ":dir('rtl')",
        ":state()",
    ] {
        assert!(query_selector(&store, body, invalid).is_err(), "{invalid}");
    }
    assert_eq!(ids(&store, "div:dir(rtl)"), ["rtl", "bad", "auto"]);
    assert_eq!(ids(&store, ":dir(RTL)"), ["rtl", "p", "bad", "auto"]);
    assert!(ids(&store, ":dir(auto)").is_empty());
    assert_eq!(
        ids(&store, "#bdi:dir(ltr), #tel:dir(ltr), #weak:dir(ltr)"),
        ["bdi", "tel", "weak"]
    );

    let auto = query_selector(&store, body, "#auto").unwrap().unwrap();
    assert!(ids(&store, ":state(open)").is_empty());
    store.set_custom_states(auto, vec!["open".to_owned()]);
    assert_eq!(ids(&store, ":state(open)"), ["auto"]);
    assert!(ids(&store, ":state(OPEN)").is_empty());
    store.set_custom_states(auto, Vec::new());
    assert!(ids(&store, ":state(open)").is_empty());
}

#[test]
fn dir_auto_reads_bidi_classes_as_chromium_does() {
    // Each div is dir=auto; `rtl` lists the ones Chromium resolves right-to-left.
    let cases = [
        ("rlm", "\u{200f}123", true),
        ("lrm", "\u{200e}\u{5d0}", false),
        ("nko-digit", "\u{7c1}abc", true),
        ("arabic-sign", "\u{608}a", true),
        ("rial", "\u{fdfc}a", true),
        ("syriac-mark", "\u{70f}a", true),
        ("arabic-digits", "\u{661}\u{662} abc", false),
        ("rlo", "\u{202e}abc", false),
        ("rli", "\u{2067}abc", false),
        ("ordinal", "\u{aa}\u{5d0}", false),
        ("combining", "\u{300}\u{5d0}", true),
        ("cypriot", "\u{10800}abc", true),
    ];
    let markup: String = cases
        .iter()
        .map(|(id, text, _)| format!("<div id={id} dir=auto>{text}</div>"))
        .collect();
    let store = parse_html_document(&markup).unwrap();
    let body = store.body();
    for (id, _, rtl) in cases {
        let selector = format!("#{id}:dir(rtl)");
        assert_eq!(
            query_selector(&store, body, &selector).unwrap().is_some(),
            rtl,
            "{id}"
        );
    }
}

#[test]
fn lang_and_dir_come_from_html_attributes_as_chromium_does() {
    let mut store = parse_html_document(
        "<div id=rtl dir=rtl><svg><g id=g dir=ltr></g></svg></div>\
         <div lang=en><p id=p xml:lang=ru></p><svg><text id=text xml:lang=ru></text>\
         <g id=svg-lang lang=nl></g></svg><math><mi id=mi lang=nl></mi></math></div>\
         <div id=host></div>",
    )
    .unwrap();
    let body = store.body();
    let ids = |store: &DocumentStore, selector: &str| -> Vec<String> {
        query_selector_all(store, body, selector)
            .unwrap()
            .into_iter()
            .map(|id| store.get_attribute(id, "id").unwrap().unwrap_or_default())
            .collect()
    };
    // `dir` on an SVG element means nothing: it inherits rtl.
    assert_eq!(ids(&store, "g:dir(rtl)"), ["g"]);
    // xml:lang counts in the XML namespace only: the parser puts it there on foreign
    // elements, not on HTML ones. `lang` counts on HTML and SVG elements only.
    assert_eq!(ids(&store, ":lang(ru)"), ["text"]);
    assert_eq!(ids(&store, ":lang(nl)"), ["svg-lang"]);
    assert_eq!(ids(&store, "#mi:lang(en)"), ["mi"]);
    let p = query_selector(&store, body, "#p").unwrap().unwrap();
    store.set_xml_lang_namespaced(p);
    store.set_attribute(p, "lang", "it").unwrap();
    assert_eq!(ids(&store, ":lang(ru)"), ["p", "text"]);
    // A clone keeps the namespace; removing the attribute forgets it.
    let clone = store.clone_node(p, false).unwrap();
    assert!(store.element_matches_lang(clone, "ru"));
    store.remove_attribute(p, "xml:lang").unwrap();
    store.set_attribute(p, "xml:lang", "ru").unwrap();
    assert_eq!(ids(&store, ":lang(ru)"), ["text"]);
    assert_eq!(ids(&store, ":lang(it)"), ["p"]);

    // <slot dir=auto> reads its assigned nodes, not its fallback content.
    let host = query_selector(&store, body, "#host").unwrap().unwrap();
    let root = store.create_document_fragment();
    let slot = store.create_element("slot");
    store.set_attribute(slot, "dir", "auto").unwrap();
    let fallback = store.create_text("abc");
    store.append_child(slot, fallback).unwrap();
    store.append_child(root, slot).unwrap();
    store.attach_shadow_root(host, root).unwrap();
    assert!(!store.element_is_rtl(slot));
    let text = store.create_text("\u{5d0}");
    store.append_child(host, text).unwrap();
    assert!(store.element_is_rtl(slot));
    // A named slot gets only the children slotted to it by name.
    store.set_attribute(slot, "name", "x").unwrap();
    assert!(!store.element_is_rtl(slot));
    let named = store.create_element("span");
    store.set_attribute(named, "slot", "x").unwrap();
    let hebrew = store.create_text("\u{5d0}");
    store.append_child(named, hebrew).unwrap();
    store.append_child(host, named).unwrap();
    assert!(store.element_is_rtl(slot));
    // Only the first slot with a name is assigned nodes.
    let first = store.create_element("slot");
    store.set_attribute(first, "name", "x").unwrap();
    store.insert_before(root, first, Some(slot)).unwrap();
    assert!(!store.element_is_rtl(slot));
    assert!(!store.element_is_rtl(first));
}

#[test]
fn matches_modal_and_open() {
    let mut store = parse_html_document(
        "<dialog id=d></dialog><details id=x open></details><select id=s></select><div id=v open></div>",
    )
    .unwrap();
    let body = store.body();
    let ids = |store: &DocumentStore, selector: &str| -> Vec<String> {
        query_selector_all(store, body, selector)
            .unwrap()
            .into_iter()
            .map(|id| store.get_attribute(id, "id").unwrap().unwrap_or_default())
            .collect()
    };
    let dialog = query_selector(&store, body, "#d").unwrap().unwrap();
    assert!(ids(&store, ":modal").is_empty());
    assert_eq!(ids(&store, ":open"), ["x"]);
    assert_eq!(ids(&store, ":OPEN"), ["x"]);
    // showModal()
    store.set_attribute(dialog, "open", "").unwrap();
    store.set_dialog_modal(dialog, true);
    assert_eq!(ids(&store, ":modal"), ["d"]);
    assert_eq!(ids(&store, "dialog:open"), ["d"]);
    // As Chromium 158, removing the open attribute without close() keeps the
    // modal flag; close() clears it.
    store.remove_attribute(dialog, "open").unwrap();
    assert_eq!(ids(&store, ":modal"), ["d"]);
    store.set_attribute(dialog, "open", "").unwrap();
    store.set_dialog_modal(dialog, false);
    assert!(ids(&store, ":modal").is_empty());
    // A removed modal dialog stops being modal.
    store.set_dialog_modal(dialog, true);
    store.remove_child(body, dialog).unwrap();
    store.append_child(body, dialog).unwrap();
    assert!(ids(&store, ":modal").is_empty());
    assert_eq!(ids(&store, ":open"), ["x", "d"]);
}

#[test]
fn matches_popover_open_and_hides_on_removal() {
    let mut store = parse_html_document(
        "<div id=a popover><div id=n popover></div></div><div id=b popover></div><div id=m popover=manual></div>",
    )
    .unwrap();
    let body = store.body();
    let ids = |store: &DocumentStore| -> Vec<String> {
        query_selector_all(store, body, ":popover-open")
            .unwrap()
            .into_iter()
            .map(|id| store.get_attribute(id, "id").unwrap().unwrap_or_default())
            .collect()
    };
    let find = |store: &DocumentStore, id: &str| {
        query_selector(store, body, &format!("#{id}"))
            .unwrap()
            .unwrap()
    };
    let (a, n, b, m) = (
        find(&store, "a"),
        find(&store, "n"),
        find(&store, "b"),
        find(&store, "m"),
    );
    assert!(ids(&store).is_empty());
    for id in [a, m, n] {
        store.set_popover_open(id, true);
    }
    assert_eq!(ids(&store), ["a", "n", "m"]);
    // Removing an auto popover hides it and the auto popovers above it, not
    // manual ones; others stay.
    store.set_popover_open(b, true);
    store.remove_child(body, a).unwrap();
    assert!(!store.is_popover_open(a) && !store.is_popover_open(n) && !store.is_popover_open(b));
    assert_eq!(ids(&store), ["m"]);
}

#[test]
fn template_contents_and_failed_custom_elements_do_not_match_defined() {
    let mut store =
        parse_html_document("<x-a id=out></x-a><template><x-a id=in></x-a></template>").unwrap();
    store.define_custom_element("x-a".to_owned(), false);
    let body = store.body();
    let outside = query_selector(&store, body, "#out").unwrap().unwrap();
    let template = query_selector(&store, store.document_node(), "template")
        .unwrap()
        .unwrap();
    let content = store.template_content(template).unwrap().unwrap();
    let inside = query_selector(&store, content, "#in").unwrap().unwrap();
    assert!(store.is_in_template_contents(inside));
    assert!(!store.is_in_template_contents(outside));
    let defined = |store: &DocumentStore, id| matches_selector(store, id, ":defined").unwrap();
    store.set_custom_element_defined(outside);
    assert!(defined(&store, outside));
    // Created where no definition can apply, so not constructed.
    let created_inside = store.create_element("x-a");
    store.append_child(content, created_inside).unwrap();
    assert!(!defined(&store, inside));
    assert!(!defined(&store, created_inside));
    assert!(store.set_custom_element_failed(outside));
    assert!(!defined(&store, outside));
    // A constructed element keeps its state in template contents.
    store.set_custom_element_defined(created_inside);
    assert!(defined(&store, created_inside));
}

#[test]
fn queries_a_small_subtree_among_many_indexed_elements() {
    let mut store = DocumentStore::new();
    let body = store.body();
    // Many detached and attached elements share the tag and class the queries use.
    for _ in 0..64 {
        let detached = store.create_element("summary");
        store.set_attribute(detached, "class", "row").unwrap();
        let attached = store.create_element("summary");
        store.set_attribute(attached, "class", "row").unwrap();
        store.append_child(body, attached).unwrap();
    }
    let details = store.create_element("details");
    let text = store.create_text("x");
    let first = store.create_element("summary");
    let second = store.create_element("summary");
    store.set_attribute(second, "class", "row").unwrap();
    store.append_child(details, text).unwrap();
    store.append_child(details, first).unwrap();
    store.append_child(details, second).unwrap();

    assert_eq!(
        query_selector(&store, details, "summary").unwrap(),
        Some(first)
    );
    assert_eq!(
        query_selector(&store, details, ".row").unwrap(),
        Some(second)
    );
    assert_eq!(
        query_selector(&store, details, "summary:not(.row)").unwrap(),
        Some(first)
    );
    assert_eq!(
        query_selector_all(&store, details, "summary").unwrap(),
        vec![first, second]
    );
    assert_eq!(query_selector(&store, details, "table").unwrap(), None);
    assert_eq!(
        query_selector_all(&store, body, "summary").unwrap().len(),
        64
    );
}

#[cfg(feature = "stylo")]
#[test]
fn matches_form_pseudo_classes_as_stylesheets_do() {
    // Expected lists from Chromium.
    let store = parse_html_document(
        "<form id=f><input id=req required><input id=ro readonly><input id=ph placeholder=x>\
         <input id=num type=number min=1 max=5 value=9><input id=empty type=number required value=abc>\
         <input id=d type=date min=2020-01-01 value=2019-01-01><input id=st type=number step=2 value=3>\
         <input id=pat pattern=\"\\d+\" value=abc><input id=ok pattern=\"\\d+\" value=12>\
         <button id=b>b</button><input id=dis disabled required><video id=v></video></form>",
    )
    .unwrap();
    let doc = store.document_node();
    let ids = |selector: &str| -> Vec<String> {
        query_selector_all(&store, doc, selector)
            .unwrap()
            .into_iter()
            .map(|id| match &store.node(id).unwrap().kind {
                crate::NodeKind::Element(e) => e.attributes.get("id").unwrap_or("").to_owned(),
                _ => unreachable!(),
            })
            .collect()
    };
    assert_eq!(ids(":required"), ["req", "empty", "dis"]);
    assert_eq!(ids(":placeholder-shown"), ["ph"]);
    assert_eq!(ids("input:read-only"), ["ro", "dis"]);
    assert_eq!(ids(":in-range"), ["empty"]);
    assert_eq!(ids(":out-of-range"), ["num", "d"]);
    // Chromium also counts #pat's pattern mismatch, which only the runtime checks.
    assert_eq!(ids(":invalid"), ["f", "req", "num", "empty", "d"]);
    assert_eq!(ids(":valid"), ["ph", "st", "pat", "ok", "b"]);
    assert_eq!(ids(":default"), ["b"]);
    assert_eq!(ids("button:optional"), ["b"]);
    assert_eq!(ids(":paused"), ["v"]);
    for never in [
        ":playing",
        ":user-invalid",
        ":user-valid",
        ":autofill",
        ":-webkit-autofill",
        ":fullscreen",
    ] {
        assert!(ids(never).is_empty(), "{never}");
    }
    assert!(matches!(
        query_selector_all(&store, doc, ":bogus"),
        Err(SelectorError::Unsupported(_))
    ));
}

#[cfg(feature = "stylo")]
#[test]
fn matches_controls_disabled_by_a_fieldset() {
    // Expected lists from Chromium.
    let store = parse_html_document(
        "<fieldset id=fs disabled><legend><button id=legend1></button></legend>\
         <legend><input id=legend2></legend><button id=b></button>\
         <div><select id=s><optgroup id=og disabled><option id=o1></option></optgroup>\
         <option id=o2></option></select></div>\
         <fieldset id=inner><textarea id=t></textarea></fieldset></fieldset>\
         <button id=out></button><div id=d disabled></div>",
    )
    .unwrap();
    let doc = store.document_node();
    let ids = |selector: &str| -> Vec<String> {
        query_selector_all(&store, doc, selector)
            .unwrap()
            .into_iter()
            .map(|id| match &store.node(id).unwrap().kind {
                crate::NodeKind::Element(e) => e.attributes.get("id").unwrap_or("").to_owned(),
                _ => unreachable!(),
            })
            .collect()
    };
    // #d isn't a form control, so it matches neither.
    let disabled = ["fs", "legend2", "b", "s", "og", "o1", "o2", "inner", "t"];
    // The indexed matcher and Servo's matcher agree.
    assert_eq!(ids(":disabled"), disabled);
    assert_eq!(ids(":is(:disabled)"), disabled);
    assert_eq!(ids(":enabled"), ["legend1", "out"]);
    assert_eq!(ids("fieldset :enabled"), ["legend1"]);
}

/// Options and optgroups of a disabled select are disabled, as in Chromium 158, through
/// any ancestor optgroup; another select, option, optgroup, datalist or hr in between
/// cuts the link. Built with DOM calls, since the parser drops some of these nestings.
#[cfg(feature = "stylo")]
#[test]
fn matches_options_of_a_disabled_select() {
    let mut store = parse_html_document("").unwrap();
    let body = query_selector(&store, store.document_node(), "body")
        .unwrap()
        .unwrap();
    // (id, parent id or "" for body, disabled)
    let tree = [
        ("s", "", true),
        ("o1", "s", false),
        ("og", "s", false),
        ("o2", "og", false),
        ("d1", "og", false),
        ("o3", "d1", false),
        ("hr", "s", false),
        ("o4", "hr", false),
        ("dl", "s", false),
        ("o5", "dl", false),
        ("og2", "og", false),
        ("s2", "s", false),
        ("o6", "s2", false),
        ("e", "", false),
        ("og3", "e", false),
        ("o7", "og3", false),
        ("d2", "", false),
        ("og4", "d2", true),
        ("d3", "og4", false),
        ("o8", "d3", false),
    ];
    let mut nodes = std::collections::HashMap::new();
    for (id, parent, disabled) in tree {
        let local = match id.trim_end_matches(char::is_numeric) {
            "s" | "e" => "select",
            "o" => "option",
            "og" => "optgroup",
            "d" => "div",
            "dl" => "datalist",
            other => other,
        };
        let node = store.create_element(local);
        store.set_attribute(node, "id", id).unwrap();
        if disabled {
            store.set_attribute(node, "disabled", "").unwrap();
        }
        let parent = if parent.is_empty() {
            body
        } else {
            nodes[parent]
        };
        store.append_child(parent, node).unwrap();
        nodes.insert(id, node);
    }
    let doc = store.document_node();
    let ids = |store: &DocumentStore, selector: &str| -> Vec<String> {
        query_selector_all(store, doc, selector)
            .unwrap()
            .into_iter()
            .map(|id| match &store.node(id).unwrap().kind {
                crate::NodeKind::Element(e) => e.attributes.get("id").unwrap_or("").to_owned(),
                _ => unreachable!(),
            })
            .collect()
    };
    // Expected lists from Chromium 158.
    for selector in [":disabled", ":is(:disabled)"] {
        assert_eq!(
            ids(&store, selector),
            ["s", "o1", "og", "o2", "o3", "og4", "o8"],
            "{selector}"
        );
    }
    for selector in [":enabled", ":is(:enabled)"] {
        assert_eq!(
            ids(&store, selector),
            ["og2", "o4", "o5", "s2", "o6", "e", "og3", "o7"],
            "{selector}"
        );
    }
    store.remove_attribute(nodes["s"], "disabled").unwrap();
    assert_eq!(ids(&store, ":disabled"), ["og4", "o8"]);
}

/// `:disabled`/`:enabled` apply to form-associated custom elements once defined, by
/// attribute or fieldset ancestor, and not to other custom elements, as in Chromium.
#[test]
fn matches_form_associated_custom_elements_disabled() {
    let mut store = parse_html_document(
        "<fieldset id=fs disabled><x-f id=f1></x-f></fieldset><x-f id=f2 disabled></x-f>\
         <x-f id=f3></x-f><x-p id=p disabled></x-p><div id=d disabled></div>",
    )
    .unwrap();
    let doc = store.document_node();
    let ids = |store: &DocumentStore, selector: &str| -> Vec<String> {
        query_selector_all(store, doc, selector)
            .unwrap()
            .into_iter()
            .map(|id| match &store.node(id).unwrap().kind {
                crate::NodeKind::Element(e) => e.attributes.get("id").unwrap_or("").to_owned(),
                _ => unreachable!(),
            })
            .collect()
    };
    // Undefined, they are not form-associated yet.
    assert_eq!(ids(&store, ":disabled"), ["fs"]);
    assert!(ids(&store, ":enabled").is_empty());
    store.define_custom_element("x-f".to_owned(), true);
    store.define_custom_element("x-p".to_owned(), false);
    for selector in ["x-f", "x-p"] {
        for id in query_selector_all(&store, doc, selector).unwrap() {
            store.set_custom_element_defined(id);
        }
    }
    for selector in [":disabled", ":is(:disabled)"] {
        assert_eq!(ids(&store, selector), ["fs", "f1", "f2"], "{selector}");
    }
    for selector in [":enabled", ":is(:enabled)"] {
        assert_eq!(ids(&store, selector), ["f3"], "{selector}");
    }
}

/// In quirks mode (no doctype) class and ID selectors match case-insensitively, as in
/// Chromium, on the compiled path, its indexes and Servo's; with a doctype they don't.
#[test]
fn quirks_mode_matches_classes_and_ids_case_insensitively() {
    let html = "<p id=Bar class='Foo x'></p><p class=foo></p>";
    let quirks = parse_html_document(html).unwrap();
    let standards = parse_html_document(&format!("<!doctype html>{html}")).unwrap();
    let count = |store: &DocumentStore, selector: &str| {
        query_selector_all(store, store.document_node(), selector)
            .unwrap()
            .len()
    };
    for selector in [".FOO", "#bar", "p.fOo", ".foo:not(.y)", "body > .FOO"] {
        assert!(count(&quirks, selector) > 0, "{selector} in quirks mode");
    }
    assert_eq!(count(&quirks, ".FOO"), 2);
    assert_eq!(count(&standards, ".FOO"), 0);
    assert_eq!(count(&standards, "#bar"), 0);
    assert_eq!(count(&standards, ".foo"), 1);
    let p = query_selector(&quirks, quirks.document_node(), "p")
        .unwrap()
        .unwrap();
    assert!(matches_selector(&quirks, p, "#BAR.FOO").unwrap());
    assert!(!matches_selector(&standards, p, "#BAR").unwrap());
}

#[test]
fn matches_lang_with_a_non_ascii_language() {
    // `range.len()` falls inside a multi-byte character of the language: no match, no panic.
    let store = parse_html_document(
        "<div lang='日本語'><p id=p></p></div><div lang='é-x'><p id=q></p></div>",
    )
    .unwrap();
    let body = store.body();
    let p = query_selector(&store, body, "#p").unwrap().unwrap();
    let q = query_selector(&store, body, "#q").unwrap().unwrap();
    for range in ["en", "e", "日本", "日"] {
        assert!(
            !matches_selector(&store, p, &format!(":lang({range})")).unwrap(),
            "{range}"
        );
    }
    assert!(matches_selector(&store, p, ":lang(日本語)").unwrap());
    assert!(matches_selector(&store, q, ":lang(é)").unwrap());
    assert!(!matches_selector(&store, q, ":lang(e)").unwrap());
}

#[test]
fn rejects_spaced_an_plus_b_and_matches_extreme_offsets() {
    let store = parse_html_document("<ul><li id=a></li><li id=b></li></ul>").unwrap();
    let body = store.body();
    // As in Chromium, no whitespace inside `An` or between a lone B's sign and digits.
    for invalid in [
        "li:nth-child(- n-2147483647)",
        "li:nth-child(- n-2147483647 of li)",
        "li:nth-child(+ 2147483647n-2147483647)",
        "li:nth-child(2 n)",
        "li:nth-child(- 1)",
        "li:nth-of-type(- n+1)",
    ] {
        assert!(query_selector(&store, body, invalid).is_err(), "{invalid}");
    }
    // `position - offset` and `i32::MIN % -1` must not overflow.
    for (selector, count) in [
        ("li:nth-child(-n-2147483647)", 0),
        ("li:nth-child(-n-2147483648)", 0),
        ("li:nth-child(-n+2147483647)", 2),
        ("li:nth-child(2147483647n-2147483647)", 0),
        ("li:nth-child(-2147483648n+1)", 1),
        ("li:nth-child(n - 1)", 2),
        ("li:nth-child( -n+ 1 )", 1),
    ] {
        assert_eq!(
            query_selector_all(&store, body, selector).unwrap().len(),
            count,
            "{selector}"
        );
    }
}

#[test]
fn rejects_selectors_nested_past_the_limit() {
    let store = parse_html_document("<ul><li id=a></li><li id=b></li></ul>").unwrap();
    let body = store.body();
    let nested = |open: &str, n: usize| format!("{}li{}", open.repeat(n), ")".repeat(n));
    // Thousands of levels overflowed the native stack (SIGSEGV); now a SyntaxError.
    for open in [":not(", ":is(", ":where(", ":has("] {
        assert!(
            query_selector_all(&store, body, &nested(open, 5000)).is_err(),
            "{open}"
        );
        assert!(
            query_selector_all(&store, body, &nested(open, 257)).is_err(),
            "{open}"
        );
    }
    assert_eq!(
        query_selector_all(&store, body, &nested(":is(", 64))
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        query_selector_all(&store, body, &nested(":not(", 64))
            .unwrap()
            .len(),
        2
    );
    // Parentheses in strings and escapes don't count.
    let quoted = format!("li:not([title='{}'])", "(".repeat(300));
    assert_eq!(query_selector_all(&store, body, &quoted).unwrap().len(), 2);
    let escaped = format!("li:not(.{})", "\\(".repeat(300));
    assert_eq!(query_selector_all(&store, body, &escaped).unwrap().len(), 2);
}

/// The parsed selector's engine, and the same selector on Servo's matcher.
fn both_engines(selector: &str) -> Option<(super::ParsedSelector, super::ParsedSelector)> {
    let parsed = super::parse_selector_list(selector).ok()?;
    let servo = super::ParsedSelector(super::SelectorEngine::Servo(
        super::servo::Selector::parse(selector)
            .expect("Servo parses what parse_selector_list does"),
    ));
    Some((parsed, servo))
}

fn is_indexed(parsed: &super::ParsedSelector) -> bool {
    matches!(parsed.0, super::SelectorEngine::Indexed(..))
}

/// Asserts that the indexed chains and Servo's matcher agree on `selector` for every
/// query API, from the document, an element and a subtree. Returns whether the selector
/// was translated to the indexed chains.
fn assert_engines_agree(store: &DocumentStore, selector: &str) -> bool {
    use super::{
        closest_with_parsed, matches_selector_with_parsed, query_selector_all_with_parsed,
        query_selector_first,
    };
    let Some((parsed, servo)) = both_engines(selector) else {
        return false;
    };
    if !is_indexed(&parsed) {
        return false;
    }
    let document = store.document_node();
    let elements = query_selector_all(store, document, "*").unwrap();
    for root in std::iter::once(document).chain(elements.iter().copied().step_by(5)) {
        let all = query_selector_all_with_parsed(store, root, &parsed).unwrap();
        assert_eq!(
            all,
            query_selector_all_with_parsed(store, root, &servo).unwrap(),
            "querySelectorAll({selector:?}) from {root:?}"
        );
        assert_eq!(
            query_selector_first(store, root, &parsed).unwrap(),
            all.first().copied(),
            "querySelector({selector:?}) from {root:?}"
        );
    }
    for &element in &elements {
        assert_eq!(
            matches_selector_with_parsed(store, element, &parsed),
            matches_selector_with_parsed(store, element, &servo),
            "matches({selector:?}) on {element:?}"
        );
        assert_eq!(
            closest_with_parsed(store, element, &parsed).unwrap(),
            closest_with_parsed(store, element, &servo).unwrap(),
            "closest({selector:?}) on {element:?}"
        );
    }
    true
}

const DIFFERENTIAL_HTML: &str = r#"<!doctype html><html><body>
<main id=main class="a c">
  <section id=s class=a><span id=s1 class="c x-y"><i id=s2 class=a></i></span><b id=s3 class="b d"></b></section>
  <div id=1num class="2xl:flex x"><p id=p1 class="a b" data-x="a*=b" title="a.b#c:d"></p><p id=p2 class=c data-x=" lead" lang=en-US></p><p id=p3 data-x=""></p></div>
  <ul id=u><li id=l1 class=sel>1</li><li id=l2>2</li><li id=l3 class="sel b">3</li></ul>
  <form id=f><fieldset id=fs disabled><input id=i1><button id=b1></button></fieldset><input id=i2 type=CHECKBOX disabled><select id=sel1><option id=o1 selected>x</option></select></form>
  <svg id=svg viewBox="0 0 1 1"><clipPath id=cp><rect id=r></rect></clipPath><a id=sa href=#x></a><foreignObject id=fo><div id=fd class=a></div></foreignObject></svg>
  <a id=l href=#y class="x y">link</a><a id=nl class=x>no link</a>
</main>
<aside id=as class="x y"><div id=d1 class=a><div id=d2 class=c><span id=d3 class="a c"></span></div></div></aside>
</body></html>"#;

/// A tiny deterministic generator, so the test needs no dependency.
struct XorShift(u64);
impl XorShift {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, bound: usize) -> usize {
        (self.next() % bound as u64) as usize
    }
    fn pick<'a>(&mut self, items: &[&'a str]) -> &'a str {
        items[self.below(items.len())]
    }
}

fn generate_compound(rng: &mut XorShift, depth: usize) -> String {
    const TAGS: &[&str] = &[
        "", "", "*", "div", "p", "span", "li", "section", "DIV", "svg", "clippath", "a", "input",
        "*|p",
    ];
    const PARTS: &[&str] = &[
        ".a",
        ".b",
        ".c",
        ".x",
        ".sel",
        ".x-y",
        "#s1",
        "#main",
        "#\\31 num",
        ".\\32 xl\\:flex",
        "#\\31\tnum",
        "[id]",
        "[ id ]",
        "[data-x]",
        "[data-x=\"a*=b\"]",
        "[data-x^=a]",
        "[data-x$=\"=b\"]",
        "[data-x*=\"*=\"]",
        "[data-x~=lead]",
        "[data-x=\"\"]",
        "[class|=x]",
        "[class~=a]",
        "[lang|=en]",
        "[type=checkbox]",
        "[title=\"a.b#c:d\"]",
        "[viewbox]",
        "[href]",
        ":root",
        ":scope",
        ":disabled",
    ];
    let mut out = TAGS[rng.below(TAGS.len())].to_owned();
    for _ in 0..rng.below(3) {
        match rng.below(if depth < 2 { 8 } else { 6 }) {
            0..=5 => out.push_str(rng.pick(PARTS)),
            6 => {
                let name = rng.pick(&[":not(", ":is(", ":where("]);
                out.push_str(name);
                for index in 0..=rng.below(2) {
                    if index > 0 {
                        out.push_str(", ");
                    }
                    let inner = generate_compound(rng, depth + 1);
                    out.push_str(if inner.is_empty() { "*" } else { &inner });
                }
                out.push(')');
            }
            _ => {
                out.push_str(":has(");
                out.push_str(rng.pick(&["", "> ", "+ ", "~ "]));
                let inner = generate_compound(rng, depth + 1);
                out.push_str(if inner.is_empty() { "*" } else { &inner });
                out.push(')');
            }
        }
    }
    out
}

fn generate_selector(rng: &mut XorShift) -> String {
    let mut out = String::new();
    for index in 0..=rng.below(2) {
        if index > 0 {
            out.push_str(", ");
        }
        for step in 0..=rng.below(4) {
            if step > 0 {
                out.push_str(rng.pick(&[" ", " > ", " + ", " ~ ", ">", "/**/"]));
            }
            let compound = generate_compound(rng, 0);
            out.push_str(if compound.is_empty() { "*" } else { &compound });
        }
    }
    out
}

#[test]
fn indexed_chains_agree_with_servo_on_generated_selectors() {
    let store = parse_html_document(DIFFERENTIAL_HTML).unwrap();
    let mut rng = XorShift(0x9e37_79b9_7f4a_7c15);
    let (mut indexed, mut total) = (0, 0);
    for _ in 0..2_000 {
        let selector = generate_selector(&mut rng);
        total += 1;
        indexed += usize::from(assert_engines_agree(&store, &selector));
    }
    // The comparison only means something for selectors the hand matcher takes.
    assert!(
        indexed * 2 > total,
        "{indexed} of {total} selectors indexed"
    );
}

#[test]
fn indexed_chains_agree_with_servo_on_audited_shapes() {
    let store = parse_html_document(DIFFERENTIAL_HTML).unwrap();
    let quirks = parse_html_document(&DIFFERENTIAL_HTML["<!doctype html>".len()..]).unwrap();
    for selector in [
        "#\\31 num",
        "div#\\31 num",
        "#\\31 num > p",
        ".\\32 xl\\:flex",
        "#\\000031 num",
        "*.x",
        "div *.x",
        "*.x:not(.y)",
        "*|div.x",
        "div/**/.x",
        ":is(.a, .b):is(.c, .d)",
        ":is(.a):where(.c)",
        "section:has(.c)",
        "main:has(+ aside)",
        "section:has(~ div)",
        "[data-x=\"a*=b\"]",
        "p[data-x=\"a*=b\"]",
        "[data-x=\" lead\"]",
        "[ id ]",
        "[class|=x]",
        "[class|=x-y]",
        "clippath",
        "foreignobject > div",
        "[viewbox]",
        "svg [href]",
        ":disabled",
        "input:disabled",
        ":root > body",
        ":scope > body",
        ":not(:scope)",
        ".a .c",
        ".a > .c ~ .a",
        "li + li",
        "ul > li.sel ~ li",
    ] {
        for store in [&store, &quirks] {
            assert!(
                assert_engines_agree(store, selector),
                "{selector:?} should be indexed"
            );
        }
    }
}

#[test]
fn css_escaped_ids_and_classes_that_start_with_a_digit_match() {
    let store = parse_html_document(DIFFERENTIAL_HTML).unwrap();
    let document = store.document_node();
    let id = |selector: &str| {
        query_selector(&store, document, selector)
            .unwrap()
            .map(|node| store.get_attribute(node, "id").unwrap().unwrap().to_owned())
    };
    // CSS.escape("1num") and CSS.escape("2xl:flex"): the space ends the escape.
    assert_eq!(id("#\\31 num").as_deref(), Some("1num"));
    assert_eq!(id(".\\32 xl\\:flex").as_deref(), Some("1num"));
    assert_eq!(id("#\\31\tnum > p").as_deref(), Some("p1"));
}

#[test]
fn several_is_pseudo_classes_in_one_compound_all_apply() {
    let store = parse_html_document(
        "<!doctype html><p id=ac class='a c'></p><p id=a class=a></p><p id=c class=c></p><p id=bd class='b d'></p>",
    )
    .unwrap();
    let ids = |selector: &str| ids(&store, selector);
    assert_eq!(ids(":is(.a, .b):is(.c, .d)"), ["ac", "bd"]);
    assert_eq!(ids(":is(.a):where(.c)"), ["ac"]);
    assert_eq!(ids("p:is(.a):not(.c)"), ["a"]);
}

fn ids(store: &DocumentStore, selector: &str) -> Vec<String> {
    query_selector_all(store, store.document_node(), selector)
        .unwrap()
        .into_iter()
        .map(|node| {
            store
                .get_attribute(node, "id")
                .unwrap()
                .unwrap_or_default()
                .to_owned()
        })
        .collect()
}

#[test]
fn universal_and_namespaced_types_before_a_class_match() {
    let store =
        parse_html_document("<!doctype html><div id=a class=x><p id=b class=x></p></div>").unwrap();
    assert_eq!(ids(&store, "*.x"), ["a", "b"]);
    assert_eq!(ids(&store, "div *.x"), ["b"]);
    assert_eq!(ids(&store, "*|div.x"), ["a"]);
    assert_eq!(ids(&store, "div/**/.x"), ["a"]);
}

#[test]
fn has_matches_relative_selectors_below_the_anchor() {
    let store = parse_html_document(
        "<!doctype html><section id=s class=a><span id=s1 class=c><i id=s2 class=a></i></span></section><div id=d><span id=ds></span></div>",
    )
    .unwrap();
    // `.a .a` must be two descendants of the anchor, not the anchor and a descendant.
    assert!(ids(&store, "section:has(.a .a)").is_empty());
    assert!(ids(&store, "section:has(body .a)").is_empty());
    assert_eq!(ids(&store, "section:not(:has(.a .a))"), ["s"]);
    assert_eq!(ids(&store, "section:has(.c .a)"), ["s"]);
    assert_eq!(ids(&store, "section:has(> .c > .a)"), ["s"]);
    // :scope in :has() is the query's scoping root, the document's root element here.
    assert!(ids(&store, "div:has(:scope > span)").is_empty());
    let div = query_selector(&store, store.document_node(), "#ds")
        .unwrap()
        .unwrap();
    assert_eq!(
        closest(&store, div, "div:has(:scope)").unwrap(),
        query_selector(&store, store.document_node(), "#d").unwrap()
    );
}

#[test]
fn attribute_values_may_contain_operators_and_names_are_trimmed() {
    let store = parse_html_document(
        r#"<!doctype html><p id=v1 data-x="a^=b"></p><p id=v3 data-x="a*=b"></p><p id=v8 data-x="q=1&r*=2"></p><p id=a class="x y"></p><p id=b class="x-y"></p>"#,
    )
    .unwrap();
    assert_eq!(ids(&store, r#"[data-x="a^=b"]"#), ["v1"]);
    assert_eq!(ids(&store, r#"[data-x="a*=b"]"#), ["v3"]);
    assert_eq!(ids(&store, r#"p[data-x="q=1&r*=2"]"#), ["v8"]);
    assert_eq!(ids(&store, "[ id ]").len(), 5);
    // |= compares the whole value, not each class.
    assert_eq!(ids(&store, "[class|=x]"), ["b"]);
}

#[test]
fn rejects_invalid_selectors_as_chromium_does() {
    let store = parse_html_document("<!doctype html><p id=a></p>").unwrap();
    for selector in [
        "-",
        "-1a",
        ".-",
        "#-",
        ".-1c",
        "[id=1num]",
        "[foo=bar baz]",
        "[id=a=b]",
        "[id a]",
        "[id.a]",
        "[id#a]",
        "[id!]",
        "div >",
        "div + ",
        "div ~",
        ":nth-child(2n 1)",
        ":nth-child(1n2)",
        ":has(>)",
        ":has(> )",
        ":has(::before)",
        "d!v.x",
        "1a.b",
        "[id=A s]",
        "[type='text' s]",
    ] {
        assert!(
            matches!(
                query_selector_all(&store, store.document_node(), selector),
                Err(SelectorError::Unsupported(_))
            ),
            "{selector:?} should be a syntax error"
        );
    }
}

#[test]
fn parses_chromium_only_selectors() {
    let store = parse_html_document(
        "<!doctype html><div id=a><a id=l href=#x></a><span id=s></span></div><svg><a id=sa href=#y></a></svg>",
    )
    .unwrap();
    assert_eq!(ids(&store, ":-webkit-any(div, span)"), ["a", "s"]);
    assert_eq!(ids(&store, ":-webkit-any-link"), ["l", "sa"]);
    assert_eq!(ids(&store, "&"), [""]);
    assert!(ids(&store, "div &").is_empty());
    let div = query_selector(&store, store.document_node(), "#a")
        .unwrap()
        .unwrap();
    assert_eq!(
        query_selector_all(&store, div, "& > span").unwrap(),
        query_selector_all(&store, div, ":scope > span").unwrap()
    );
    for selector in [
        ":muted",
        ":seeking",
        ":picture-in-picture",
        ":past",
        ":window-inactive",
        ":xr-overlay",
        "::cue(b)",
        "::scroll-button(*)",
    ] {
        assert!(ids(&store, selector).is_empty(), "{selector:?}");
    }
}

#[test]
fn svg_links_and_names_match_as_chromium_does_in_html_documents() {
    let store = parse_html_document(
        r##"<!doctype html><a id=l href=#x></a><svg id=s viewBox="0 0 1 1"><a id=sa href=#y></a><clipPath id=c1></clipPath><clipPath id=cp></clipPath><foreignObject id=fo></foreignObject></svg>"##,
    )
    .unwrap();
    assert_eq!(ids(&store, ":link"), ["l", "sa"]);
    assert!(ids(&store, "a:not(:link)").is_empty());
    assert_eq!(ids(&store, "[viewbox]"), ["s"]);
    assert_eq!(ids(&store, "svg[VIEWBOX]"), ["s"]);
    assert_eq!(ids(&store, "clippath:nth-child(3)"), ["cp"]);
    assert!(ids(&store, ":not(clippath)#cp").is_empty());
    let fo = query_selector(&store, store.document_node(), "#fo")
        .unwrap()
        .unwrap();
    assert_eq!(
        closest(&store, fo, "foreignobject:last-child").unwrap(),
        Some(fo)
    );
}

#[test]
fn host_matches_in_queries_from_a_shadow_root() {
    let mut store = parse_html_document("<!doctype html><div id=host></div>").unwrap();
    let host = query_selector(&store, store.document_node(), "#host")
        .unwrap()
        .unwrap();
    let root = store.create_document_fragment();
    let div = store.create_element("div");
    let span = store.create_element("span");
    store.append_child(root, div).unwrap();
    store.append_child(div, span).unwrap();
    store.attach_shadow_root(host, root).unwrap();
    assert_eq!(
        query_selector_all(&store, root, ":host > div").unwrap(),
        [div]
    );
    assert_eq!(
        query_selector_all(&store, root, ":host(#host) span").unwrap(),
        [span]
    );
    assert!(query_selector_all(&store, root, ":host(.nope) span")
        .unwrap()
        .is_empty());
    assert!(matches_selector(&store, div, ":host > div").unwrap());
    assert!(
        query_selector_all(&store, store.document_node(), ":host div")
            .unwrap()
            .is_empty()
    );
}

#[test]
fn get_elements_by_class_name_ignores_case_in_quirks_mode() {
    let html = "<p id=a class=Xx></p><p id=b class='XX y'></p><p id=c class=xy></p>";
    let quirks = parse_html_document(html).unwrap();
    let standards = parse_html_document(&format!("<!doctype html>{html}")).unwrap();
    let count = |store: &DocumentStore, names: &str| {
        store
            .elements_by_class_name(store.document_node(), names)
            .unwrap()
            .len()
    };
    assert_eq!(count(&quirks, "xx"), 2);
    assert_eq!(count(&quirks, "xx Y"), 1);
    assert_eq!(count(&standards, "xx"), 0);
    assert_eq!(count(&standards, "Xx"), 1);
}

/// A document whose index lists are out of tree order: rows re-appended in a shuffled
/// order, rows inserted in front, and detached elements with the same names.
fn reordered_store() -> (DocumentStore, crate::NodeId) {
    use crate::NodeId;
    // The filler makes the subtree large enough for chains and lists to use the index.
    let mut store = parse_html_document(&format!(
        "<!doctype html><body><main id=app><ul id=u class=list></ul><ol id=o></ol>{}</main></body>",
        "<p></p>".repeat(1500)
    ))
    .unwrap();
    let list = query_selector(&store, store.document_node(), "#u")
        .unwrap()
        .unwrap();
    let other = query_selector(&store, store.document_node(), "#o")
        .unwrap()
        .unwrap();
    let mut rows: Vec<NodeId> = Vec::new();
    for index in 0..60 {
        let row = store.create_element("li");
        let class = match index % 4 {
            0 => "row hit",
            1 => "row",
            2 => "row odd",
            _ => "row hit odd",
        };
        store.set_attribute(row, "class", class).unwrap();
        let cell = store.create_element("span");
        store.set_attribute(cell, "class", "cell").unwrap();
        store.append_child(row, cell).unwrap();
        store.append_child(list, row).unwrap();
        rows.push(row);
    }
    // Re-append in a deterministic shuffle, as a table sort does.
    let mut rng = XorShift(0x2545_f491_4f6c_dd1d);
    for index in (1..rows.len()).rev() {
        rows.swap(index, rng.below(index + 1));
    }
    for &row in &rows {
        store.append_child(list, row).unwrap();
    }
    for index in 0..10 {
        let row = store.create_element("li");
        store
            .set_attribute(row, "class", if index % 2 == 0 { "row hit" } else { "row" })
            .unwrap();
        let first = store.node(other).unwrap().first_child;
        store.insert_before(other, row, first).unwrap();
    }
    for _ in 0..5 {
        let detached = store.create_element("li");
        store.set_attribute(detached, "class", "row hit").unwrap();
    }
    let app = query_selector(&store, store.document_node(), "#app")
        .unwrap()
        .unwrap();
    (store, app)
}

fn walk_reference(
    store: &DocumentStore,
    root: crate::NodeId,
    selector: &str,
) -> Vec<crate::NodeId> {
    store
        .document_order(root)
        .unwrap()
        .into_iter()
        .filter(|&id| id != root)
        .filter(|&id| matches!(store.node(id).unwrap().kind, crate::NodeKind::Element(_)))
        .filter(|&id| matches_selector(store, id, selector).unwrap())
        .collect()
}

#[test]
fn indexed_queries_return_tree_order_after_a_script_reorders_rows() {
    use super::{parse_selector_list, query_selector_all_into};
    let (store, app) = reordered_store();
    for root in [store.document_node(), app] {
        for selector in [
            "li",
            ".row",
            "li.hit",
            ".hit.odd",
            "ul .row",
            "#u > .row.odd",
            "main .hit .cell",
            ".row + .hit",
            ".odd ~ .hit",
            ".hit, .odd",
            "li.odd, ul .hit, .cell",
            "ol .row, ul .row",
            ".nope, .hit",
            // Servo's matcher, with index candidates.
            ".row:first-child",
            "li:nth-child(odd).hit",
        ] {
            let expected = walk_reference(&store, root, selector);
            assert_eq!(
                query_selector_all(&store, root, selector).unwrap(),
                expected,
                "querySelectorAll({selector:?})"
            );
            assert_eq!(
                query_selector(&store, root, selector).unwrap(),
                expected.first().copied(),
                "querySelector({selector:?})"
            );
            let parsed = parse_selector_list(selector).unwrap();
            let mut out = vec![crate::NodeId::from_js_number(0); expected.len()];
            assert_eq!(
                query_selector_all_into(&store, root, &parsed, &mut out).unwrap(),
                expected.len(),
                "querySelectorAllInto({selector:?}) count"
            );
            assert_eq!(out, expected, "querySelectorAllInto({selector:?})");
        }
        assert_eq!(
            store.elements_by_class_name(root, "hit row").unwrap(),
            walk_reference(&store, root, ".hit.row")
        );
    }
}

#[test]
fn indexed_queries_skip_candidates_outside_the_root() {
    // Candidates are siblings, cousins, detached, or inside another subtree; the
    // descendant check remembers ancestors it found inside the root, which must not
    // admit nodes outside it.
    let (mut store, _) = reordered_store();
    let list = query_selector(&store, store.document_node(), "#u")
        .unwrap()
        .unwrap();
    let rows = query_selector_all(&store, list, "li").unwrap();
    let root = rows[7];
    let inner = store.create_element("li");
    store.set_attribute(inner, "class", "row hit").unwrap();
    let cell = query_selector(&store, root, ".cell").unwrap().unwrap();
    store.append_child(cell, inner).unwrap();
    for selector in [".row", ".hit", "li", ".cell .row", ".row, .cell"] {
        assert_eq!(
            query_selector_all(&store, root, selector).unwrap(),
            walk_reference(&store, root, selector),
            "{selector:?}"
        );
    }
    assert_eq!(
        query_selector_all(&store, root, ".row").unwrap(),
        vec![inner]
    );
}

#[test]
fn combinators_do_not_backtrack_through_every_ancestor() {
    // Without the three-way match result, each `div` step retries every ancestor of
    // every `div` below it: C(40, 8) paths per span, which doesn't finish.
    let html = format!(
        "<!doctype html><body>{}{}{}",
        "<div>".repeat(40),
        "<span>x</span>".repeat(20),
        "</div>".repeat(40)
    );
    let store = parse_html_document(&html).unwrap();
    let root = store.document_node();
    let deep = "div div div div div div div div span";
    assert!(query_selector_all(&store, root, &format!("section {deep}"))
        .unwrap()
        .is_empty());
    assert!(
        query_selector_all(&store, root, &format!("section ~ div {deep}"))
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        query_selector_all(&store, root, &format!("body {deep}"))
            .unwrap()
            .len(),
        20
    );
    assert_eq!(
        query_selector_all(&store, root, &format!("body > {deep}"))
            .unwrap()
            .len(),
        20
    );
}
