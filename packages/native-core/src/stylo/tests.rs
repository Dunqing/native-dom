use super::{CssAnimationControl, CssAnimationState, StyleEngine};
use crate::{parse_html_document, DocumentStore, NodeId, NodeKind};

#[test]
fn serializes_matrix_numbers_as_chromium() {
    use super::profile::chromium::{chromium_number, sin_cos_degrees};
    // C's `%.6g`, as Chromium 158 prints matrix() components.
    for (value, text) in [
        (0.0, "0"),
        (-0.0, "0"),
        (1.0, "1"),
        (0.7071067811865476, "0.707107"),
        (123456.7, "123457"),
        (999999.5, "1e+06"),
        (1234567.0, "1.23457e+06"),
        (0.0001234, "0.0001234"),
        (0.00001234, "1.234e-05"),
        (1.7453292519943295e-9, "1.74533e-09"),
        (-0.000001, "-1e-06"),
        // Exact ties round to even, as Chromium 158 writes `88.28125%` and `1234565%`.
        (88.28125, "88.2812"),
        (1.234375, "1.23438"),
        (1234565.0, "1.23456e+06"),
    ] {
        assert_eq!(chromium_number(value), text, "{value}");
    }
    assert_eq!(sin_cos_degrees(90.0), (1.0, 0.0));
    assert_eq!(sin_cos_degrees(-90.0), (-1.0, 0.0));
    assert_eq!(sin_cos_degrees(450.0), (1.0, 0.0));
}

#[test]
fn serializes_stylo_numbers_as_chromium() {
    use cssparser::ToCss;
    // The Chromium profile switches the vendored dtoa-short to `%.6g`.
    super::profile::init_prefs();
    // Stylo's f32 read back as the double Chromium parses, then `%.6g` (Chromium 158).
    for (value, text) in [
        (88.28125f32, "88.2812"),
        (12.34565, "12.3456"),
        (50.00005, "50.0001"),
        (0.000015, "1.5e-05"),
        (1234567.0, "1.23457e+06"),
        (0.0001, "0.0001"),
        (-2.5, "-2.5"),
    ] {
        assert_eq!(value.to_css_string(), text, "{value}");
    }
}

const CSS: &str = "
    .a { color: rgb(1, 0, 0) } .a > .b { color: rgb(2, 0, 0) }
    li:nth-child(2n) { margin-left: 3px } p:empty { width: 4px }
    .x ~ .y { height: 5px } [data-on] span { padding-left: 6px }
    :focus { outline-width: 7px } div:has(> .z) { border-left-width: 8px; border-left-style: solid }";

#[test]
fn parses_pseudo_elt_as_css() {
    use super::{pseudo_element, PseudoElement};
    for text in [
        ":before",
        "::before",
        "::BEFORE",
        ":bef\\oRE",
        "::be/**/fore",
    ] {
        let parsed = pseudo_element(text);
        if text.contains("/**/") {
            assert_eq!(parsed, None, "{text:?}");
        } else {
            assert_eq!(parsed, Some(PseudoElement::Before), "{text:?}");
        }
    }
    assert_eq!(pseudo_element("::\\000041fter"), Some(PseudoElement::After));
    assert_eq!(pseudo_element("::marker"), Some(PseudoElement::Marker));
    for text in [
        "",
        "before",
        ":marker",
        ":backdrop",
        "::before ",
        "::before,",
        "::before,::after",
        "::before@after",
        "::\"before\"",
        "::before\u{0}",
        "::before-->",
        "::before0",
        ":::before",
        ": :before",
        "::before(test)",
        "::totallynotapseudo",
    ] {
        assert_eq!(pseudo_element(text), None, "{text:?}");
    }
}

fn elements(store: &DocumentStore) -> Vec<NodeId> {
    let mut out = Vec::new();
    let mut stack = vec![store.document_element()];
    while let Some(id) = stack.pop() {
        let node = store.node(id).unwrap();
        if matches!(node.kind, NodeKind::Element(_)) {
            out.push(id);
        }
        let mut child = node.first_child;
        while let Some(c) = child {
            stack.push(c);
            child = store.node(c).unwrap().next_sibling;
        }
    }
    out
}

const PROPS: [&str; 7] = [
    "color",
    "margin-left",
    "width",
    "height",
    "padding-left",
    "outline-width",
    "border-left-width",
];

/// The incrementally maintained engine agrees with a fresh engine after each mutation.
fn assert_matches_fresh(store: &mut DocumentStore, engine: &mut StyleEngine, step: &str) {
    assert_matches_fresh_with(store, engine, CSS, step);
}

fn assert_matches_fresh_with(
    store: &mut DocumentStore,
    engine: &mut StyleEngine,
    css: &str,
    step: &str,
) {
    engine.flush(store, 0.0);
    let mut fresh = StyleEngine::new(1024, 768);
    fresh.set_author_sheets(vec![css.to_owned()]);
    let mut copy = store.clone();
    fresh.flush(&mut copy, 0.0);
    for id in elements(store) {
        for prop in PROPS {
            assert_eq!(
                engine.value(store, id, prop),
                fresh.value(&copy, id, prop),
                "{step}: {prop} of {id:?}"
            );
        }
    }
}

/// An element restyled alone shares its ComputedValues with a sibling of the same
/// style instead of keeping one of its own (`RecalcStyle::offer_siblings`).
#[test]
fn incremental_restyle_shares_with_siblings() {
    let css = "li[aria-selected=true] { color: rgb(9, 0, 0) }";
    let mut store = parse_html_document(
        "<ul><li aria-selected=false>a</li><li aria-selected=true>b</li>\
         <li aria-selected=false>c</li></ul>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![css.to_owned()]);
    engine.flush(&mut store, 0.0);
    let items: Vec<NodeId> = elements(&store)
        .into_iter()
        .filter(|id| store.attribute(*id, "aria-selected").unwrap().is_some())
        .collect();
    let selected = |store: &DocumentStore, id: NodeId| {
        store.attribute(id, "aria-selected").unwrap() == Some("true")
    };
    let (on, off): (Vec<NodeId>, Vec<NodeId>) =
        items.into_iter().partition(|id| selected(&store, *id));
    let on = on[0];
    for id in off {
        store.set_attribute(id, "aria-selected", "true").unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, css, "select");
        assert_eq!(
            engine.value(&store, id, "color"),
            engine.value(&store, on, "color")
        );
        assert_eq!(
            primary_style(&engine, id),
            primary_style(&engine, on),
            "{id:?} shares"
        );
    }
}

/// Inserting and removing elements invalidates the `:has()` subjects they affect:
/// ancestors, earlier siblings, and tree-structural pseudo-classes in the argument.
#[test]
fn has_invalidation_on_child_list_changes() {
    const HAS_CSS: &str = "
        .anc:has(.t) { color: rgb(1, 0, 0) } .sib:has(~ .t) { margin-left: 2px }
        .adj:has(+ .t) { width: 3px } .e:has(:empty) { height: 4px }
        .f:has(> .t:first-child) { padding-left: 5px }
        .n:has(> :nth-child(3)) { outline-width: 6px; outline-style: solid }
        .anc:has(.t) + .after { border-left-width: 7px; border-left-style: solid }";
    let mut store = parse_html_document(
        "<div class=anc id=anc><section><div id=deep></div></section></div><p class=after></p>\
         <div class=sib></div><div class=adj id=adj></div><div id=mid></div>\
         <div class='e f n' id=e><i>x</i><i>y</i></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![HAS_CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "initial");
    let by_id = |store: &DocumentStore, id: &str| {
        store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap()
    };
    let make_t = |store: &mut DocumentStore| {
        let t = store.create_element("div");
        store.set_attribute(t, "class", "t").unwrap();
        t
    };

    let deep = by_id(&store, "deep");
    let t = make_t(&mut store);
    store.append_child(deep, t).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "descendant inserted");
    store.remove_child(deep, t).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "descendant removed");

    let body = store.node(by_id(&store, "mid")).unwrap().parent.unwrap();
    let mid = by_id(&store, "mid");
    let t = make_t(&mut store);
    store.insert_before(body, t, Some(mid)).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "sibling inserted");
    store.remove_child(body, t).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "sibling removed");
    store.remove_child(body, mid).unwrap();
    let t = make_t(&mut store);
    store.append_child(body, t).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "later sibling appended");

    let e = by_id(&store, "e");
    let empty = store.create_element("b");
    store.append_child(e, empty).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "empty child appended");
    let first = store.node(e).unwrap().first_child.unwrap();
    let t = make_t(&mut store);
    store.insert_before(e, t, Some(first)).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "first child inserted");
    store.remove_child(e, t).unwrap();
    store.remove_child(e, empty).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "children removed");
}

/// A tree inserted into a later sibling's subtree, then a class changed inside it,
/// as in WPT's has-in-adjacent-position.html.
#[test]
fn has_invalidation_in_inserted_sibling_subtree() {
    const HAS_CSS: &str = "div:has(~ div .test) + #subject { color: rgb(1, 0, 0) }";
    let mut store = parse_html_document(
        "<main><div id=prev><div><div></div></div></div><div id=subject></div>\
         <div id=next><div id=next_child><div></div></div></div></main>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![HAS_CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "initial");
    let by_id = |store: &DocumentStore, id: &str| {
        store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap()
    };
    let next = by_id(&store, "next");
    let new_element = store.create_element("div");
    let new_child = store.create_element("div");
    store.set_attribute(new_child, "class", "test").unwrap();
    store.append_child(new_element, new_child).unwrap();
    store.append_child(next, new_element).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "tree inserted");
    store.set_attribute(new_child, "class", "").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "class removed");
    store.set_attribute(new_child, "class", "test").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "class added");
}

/// A state change matched through `:is()` with a never-matching alternative, as in
/// WPT's is-where-pseudo-containing-hard-pseudo-and-never-matching.html.
#[test]
fn is_with_has_and_focus_within() {
    const IS_CSS: &str = ".c { color: rgb(1, 0, 0) }
        #s1:is(.c:has(.d):focus-within, .never) { color: rgb(2, 0, 0) }
        #s3:is(:nth-child(1 of .c):focus-within, .never) { color: rgb(3, 0, 0) }";
    let mut store = parse_html_document(
        "<div id=s1 class=c><div class=d></div><a id=a1 href=#>x</a></div>\
         <div><div id=s3 class=c><div class=d></div><a id=a3 href=#>x</a></div></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![IS_CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, IS_CSS, "initial");
    for anchor in ["a1", "a3"] {
        let a = store
            .element_by_id(store.document_node(), anchor)
            .unwrap()
            .unwrap();
        store.set_selector_focus(vec![a]);
        assert_matches_fresh_with(&mut store, &mut engine, IS_CSS, "focused");
        store.set_selector_focus(Vec::new());
        assert_matches_fresh_with(&mut store, &mut engine, IS_CSS, "blurred");
    }
}

/// Custom states restyle what `:state()` reaches: the element, later siblings and
/// `:nth-child(of)` among the siblings.
#[test]
fn custom_state_changes_restyle() {
    const STATE_CSS: &str = ":state(--a) { color: rgb(1, 0, 0) }
        :state(--a) + p { width: 2px }
        :nth-child(2 of :state(--a)) { height: 3px }";
    let mut store = parse_html_document("<x-a id=a></x-a><p></p><x-a id=b></x-a><p></p>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![STATE_CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, STATE_CSS, "initial");
    let by_id = |store: &DocumentStore, id: &str| {
        store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap()
    };
    let (a, b) = (by_id(&store, "a"), by_id(&store, "b"));
    store.set_custom_states(a, vec!["--a".into()]);
    assert_matches_fresh_with(&mut store, &mut engine, STATE_CSS, "first state");
    store.set_custom_states(b, vec!["--a".into()]);
    assert_matches_fresh_with(&mut store, &mut engine, STATE_CSS, "second state");
    assert_eq!(engine.value(&store, b, "height").as_deref(), Some("3px"));
    assert_eq!(
        engine.value(&store, a, "color").as_deref(),
        Some("rgb(1, 0, 0)")
    );
    store.set_custom_states(a, Vec::new());
    assert_matches_fresh_with(&mut store, &mut engine, STATE_CSS, "first cleared");
}

#[test]
fn incremental_sync_matches_full_sync() {
    let mut store = parse_html_document(
        "<div class=a><span class=b>t</span><p></p><ul><li>1</li><li>2</li><li>3</li></ul>\
         <i class=x></i><i></i><i class=y></i><div id=h></div></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh(&mut store, &mut engine, "initial");

    let find = |store: &DocumentStore, tag: &str, nth: usize| {
        elements(store)
            .into_iter()
            .filter(|id| store.is_element_named(*id, tag))
            .nth(nth)
            .unwrap()
    };
    let div = find(&store, "div", 0);
    store.set_attribute(div, "class", "").unwrap();
    assert_matches_fresh(&mut store, &mut engine, "class removed");
    store.set_attribute(div, "class", "a").unwrap();
    store.set_attribute(div, "data-on", "").unwrap();
    assert_matches_fresh(&mut store, &mut engine, "attribute added");

    let ul = find(&store, "ul", 0);
    let first_li = find(&store, "li", 0);
    store.remove_child(ul, first_li).unwrap();
    assert_matches_fresh(&mut store, &mut engine, "li removed");
    store.append_child(ul, first_li).unwrap();
    assert_matches_fresh(&mut store, &mut engine, "li moved to end");

    let p = find(&store, "p", 0);
    let text = store.create_text("x");
    store.append_child(p, text).unwrap();
    assert_matches_fresh(&mut store, &mut engine, "p no longer empty");

    let detached = store.create_element("span");
    let inner = store.create_element("b");
    store.set_attribute(inner, "class", "z").unwrap();
    store.append_child(detached, inner).unwrap();
    let h = find(&store, "div", 1);
    store.append_child(h, detached).unwrap();
    assert_matches_fresh(&mut store, &mut engine, "subtree inserted");
    let z = elements(&store)
        .into_iter()
        .find(|id| store.is_element_named(*id, "b"))
        .unwrap();
    let hd = find(&store, "div", 1);
    store.append_child(hd, z).unwrap();
    assert_matches_fresh(&mut store, &mut engine, ":has child appended");

    let i_first = find(&store, "i", 0);
    store.set_attribute(i_first, "class", "").unwrap();
    assert_matches_fresh(&mut store, &mut engine, "sibling combinator source removed");

    let span = find(&store, "span", 0);
    store
        .set_attribute(span, "style", "color: rgb(9, 9, 9)")
        .unwrap();
    assert_matches_fresh(&mut store, &mut engine, "style attribute");

    store.set_selector_focus(vec![span]);
    assert_matches_fresh(&mut store, &mut engine, "focus moved");
    store.set_selector_focus(Vec::new());
    assert_matches_fresh(&mut store, &mut engine, "focus cleared");
}

#[test]
fn restyles_when_presentational_attributes_change() {
    let mut store = parse_html_document("<table><tr><td>x</td></tr></table><img>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    let find = |store: &DocumentStore, tag: &str| {
        elements(store)
            .into_iter()
            .find(|id| store.is_element_named(*id, tag))
            .unwrap()
    };
    let (table, td, img) = (
        find(&store, "table"),
        find(&store, "td"),
        find(&store, "img"),
    );
    assert_eq!(
        engine.value(&store, td, "padding-top").as_deref(),
        Some("1px")
    );

    store.set_attribute(td, "bgcolor", "#abcdef").unwrap();
    store.set_attribute(img, "width", "40").unwrap();
    store.set_attribute(table, "cellpadding", "7").unwrap();
    store.set_attribute(table, "border", "1").unwrap();
    engine.flush(&mut store, 0.0);
    let value = |engine: &StyleEngine, store: &DocumentStore, id, prop| {
        engine.value(store, id, prop).unwrap()
    };
    assert_eq!(
        value(&engine, &store, td, "background-color"),
        "rgb(171, 205, 239)"
    );
    assert_eq!(value(&engine, &store, img, "width"), "40px");
    assert_eq!(value(&engine, &store, td, "padding-top"), "7px");
    assert_eq!(value(&engine, &store, td, "border-top-style"), "inset");

    store.remove_attribute(table, "cellpadding").unwrap();
    store.remove_attribute(td, "bgcolor").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value(&engine, &store, td, "padding-top"), "1px");
    assert_eq!(
        value(&engine, &store, td, "background-color"),
        "rgba(0, 0, 0, 0)"
    );
}

/// The primary ComputedValues of `id`, by address.
fn primary_style(engine: &StyleEngine, id: NodeId) -> *const style::properties::ComputedValues {
    let entry = engine.nodes[id.index()].as_deref().unwrap();
    let data = entry.el.as_deref().unwrap().element_data().unwrap();
    &**data.styles.primary() as *const _
}

/// Equal presentational attributes give equal elements one interned hint block, so they
/// share their ComputedValues: Stylo compares hint blocks by pointer.
#[test]
fn elements_with_equal_hints_share_styles() {
    let mut store = parse_html_document(
        "<p><img width=100 height=50><img width=100 height=50><img width=99></p>\
         <table cellpadding=3><tr><td width=10>a</td><td width=10>b</td></tr></table>\
         <table cellpadding=3><tr><td width=10>c</td></tr></table>\
         <svg><path d='M0 0L5 5' fill=red /><path d='M0 0L5 5' fill=red /></svg>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    let named = |tag: &str| -> Vec<NodeId> {
        elements(&store)
            .into_iter()
            .filter(|id| store.is_element_named(*id, tag))
            .collect()
    };
    let (imgs, tds, paths) = (named("img"), named("td"), named("path"));
    let style = |id| primary_style(&engine, id);
    let (narrow, sized): (Vec<NodeId>, Vec<NodeId>) = imgs
        .into_iter()
        .partition(|id| store.attribute(*id, "height").unwrap().is_none());
    assert_eq!(style(sized[0]), style(sized[1]));
    assert_ne!(style(sized[0]), style(narrow[0]));
    assert_eq!(
        engine.value(&store, narrow[0], "width").as_deref(),
        Some("99px")
    );
    // Cells of two tables with the same cellpadding share too.
    assert!(tds.iter().all(|td| style(*td) == style(tds[0])));
    assert_eq!(
        engine.value(&store, tds[0], "padding-top").as_deref(),
        Some("3px")
    );
    assert_eq!(style(paths[0]), style(paths[1]));
}

/// A change to an attribute that maps to no hint keeps the element's hint blocks, so a
/// class change on a table with `cellpadding` doesn't restyle its cells.
#[test]
fn keeps_hints_when_no_hint_attribute_changes() {
    let css = ".on { outline-color: rgb(1, 2, 3) }";
    let mut store =
        parse_html_document("<table cellpadding=4 border=1><tr><td width=5>a</td></tr></table>")
            .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![css.to_owned()]);
    engine.flush(&mut store, 0.0);
    let find = |tag: &str| {
        elements(&store)
            .into_iter()
            .find(|id| store.is_element_named(*id, tag))
            .unwrap()
    };
    let (table, td) = (find("table"), find("td"));
    let td_style = primary_style(&engine, td);
    store.set_attribute(table, "class", "on").unwrap();
    store.set_attribute(td, "aria-label", "x").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, css, "class change");
    assert_eq!(
        engine.value(&store, table, "outline-color").as_deref(),
        Some("rgb(1, 2, 3)")
    );
    assert_eq!(
        primary_style(&engine, td),
        td_style,
        "the cell isn't restyled"
    );

    store.set_attribute(table, "cellpadding", "6").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, css, "cellpadding change");
    assert_eq!(
        engine.value(&store, td, "padding-top").as_deref(),
        Some("6px")
    );
}

#[test]
fn min_size_auto_resolves_like_chromium() {
    let mut store = parse_html_document(
        "<div id=block><p></p></div><div style='display:flex'><span></span></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    let all = elements(&store);
    let p = *all
        .iter()
        .find(|id| store.is_element_named(**id, "p"))
        .unwrap();
    let span = *all
        .iter()
        .find(|id| store.is_element_named(**id, "span"))
        .unwrap();
    assert_eq!(engine.value(&store, p, "min-width").as_deref(), Some("0px"));
    assert_eq!(
        engine.value(&store, span, "min-width").as_deref(),
        Some("auto")
    );
    assert_eq!(
        engine.value(&store, span, "min-height").as_deref(),
        Some("auto")
    );
}

#[test]
fn styles_shadow_trees_through_slots() {
    let mut store = parse_html_document(
        "<div id=host><span id=a>a</span><span slot=named id=b>b</span><em>unslotted?</em></div>",
    )
    .unwrap();
    let host = by_id(&store, "host");
    let root = store.create_document_fragment();
    let wrapper = store.create_element("p");
    store.set_attribute(wrapper, "class", "in").unwrap();
    let default_slot = store.create_element("slot");
    let named_slot = store.create_element("slot");
    store.set_attribute(named_slot, "name", "named").unwrap();
    store.append_child(wrapper, default_slot).unwrap();
    store.append_child(wrapper, named_slot).unwrap();
    store.append_child(root, wrapper).unwrap();
    store.attach_shadow_root(host, root).unwrap();

    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec!["span { margin-left: 1px }".to_owned()]);
    engine.set_shadow_sheets(
        root,
        vec![":host { color: rgb(1, 2, 3) } .in { height: 4px } \
              ::slotted(span) { width: 5px } slot[name=named] { color: rgb(7, 8, 9) }"
            .to_owned()],
    );
    engine.flush(&mut store, 0.0);
    let a = by_id(&store, "a");
    let b = by_id(&store, "b");
    let value = |engine: &StyleEngine, store: &DocumentStore, id, p| {
        engine.value(store, id, p).unwrap_or_default()
    };
    assert_eq!(value(&engine, &store, host, "color"), "rgb(1, 2, 3)");
    assert_eq!(value(&engine, &store, wrapper, "height"), "4px");
    assert_eq!(value(&engine, &store, a, "width"), "5px");
    assert_eq!(value(&engine, &store, a, "margin-left"), "1px");
    // Slotted nodes inherit from their slot.
    assert_eq!(value(&engine, &store, a, "color"), "rgb(1, 2, 3)");
    assert_eq!(
        value(&engine, &store, named_slot, "color"),
        "rgb(7, 8, 9)",
        "named slot"
    );
    assert_eq!(
        engine.shadow.assigned.get(&b),
        Some(&named_slot),
        "b assigned"
    );
    assert_eq!(value(&engine, &store, b, "color"), "rgb(7, 8, 9)");

    // Reassigning a node restyles it.
    store.set_attribute(b, "slot", "").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value(&engine, &store, b, "color"), "rgb(1, 2, 3)");

    // Changing the shadow sheets restyles the shadow tree.
    engine.set_shadow_sheets(root, vec![".in { height: 6px }".to_owned()]);
    engine.flush(&mut store, 0.0);
    assert_eq!(value(&engine, &store, wrapper, "height"), "6px");
    assert_eq!(value(&engine, &store, a, "width"), "auto");
}

/// `:dir()`, which Stylo's Servo build doesn't parse, matches as in Chromium 158: in
/// light and shadow trees (`:host(:dir(rtl))`, from the host's ancestors), ignoring
/// the argument's case, never for an unknown direction, and again when an ancestor's
/// `dir` changes.
#[test]
fn matches_dir_pseudo_class_like_chromium() {
    let mut store = parse_html_document(
        "<div id=outer dir=ltr><p id=a>a</p><div dir=rtl><p id=b>b</p></div>\
         <div id=host></div></div><p id=c dir=ltr>c</p><p id=d dir=rtl>d</p>",
    )
    .unwrap();
    let (c, d) = (by_id(&store, "c"), by_id(&store, "d"));
    let (outer, a, b, host) = (
        by_id(&store, "outer"),
        by_id(&store, "a"),
        by_id(&store, "b"),
        by_id(&store, "host"),
    );
    let root = store.create_document_fragment();
    let inner = store.create_element("span");
    store.append_child(root, inner).unwrap();
    store.attach_shadow_root(host, root).unwrap();

    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "p:dir(rtl) { padding-left: 1px } p:DIR( Ltr ) { padding-top: 2px } \
         p:dir(foo) { padding-right: 3px }"
            .to_owned(),
    ]);
    engine.set_shadow_sheets(
        root,
        vec![":host(:dir(rtl)) span { width: 4px } span:dir(rtl) { height: 5px }".to_owned()],
    );
    engine.flush(&mut store, 0.0);
    let value = |engine: &StyleEngine, store: &DocumentStore, id, p| {
        engine.value(store, id, p).unwrap_or_default()
    };
    assert_eq!(value(&engine, &store, a, "padding-left"), "0px");
    assert_eq!(value(&engine, &store, a, "padding-top"), "2px");
    assert_eq!(value(&engine, &store, b, "padding-left"), "1px");
    assert_eq!(value(&engine, &store, b, "padding-top"), "0px");
    assert_eq!(value(&engine, &store, b, "padding-right"), "0px");
    assert_eq!(value(&engine, &store, inner, "width"), "auto");

    // The host's ancestor turns rtl: the host and its shadow tree restyle.
    store.set_attribute(outer, "dir", "rtl").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value(&engine, &store, a, "padding-left"), "1px");
    assert_eq!(value(&engine, &store, inner, "width"), "4px");
    assert_eq!(value(&engine, &store, inner, "height"), "5px");
    // Siblings that differ only in `dir` don't share a style.
    assert_eq!(value(&engine, &store, c, "padding-left"), "0px");
    assert_eq!(value(&engine, &store, d, "padding-left"), "1px");
}

/// What tests `:dir()` outside the subtree whose direction changed restyles too, as
/// in Chromium: later siblings, `:has()` subjects, an `<input>` whose `type` makes it
/// ltr, and rules whose other conditions change while the direction doesn't.
#[test]
fn restyles_what_dir_reaches_when_direction_changes() {
    const CSS: &str = "#x:dir(rtl) + p { width: 1px } \
         .a:dir(ltr) ~ p { padding-left: 2px } \
         div:has(> p:dir(rtl)) { outline-width: 3px } \
         input:dir(rtl) { margin-left: 4px }";
    let mut store = parse_html_document(
        "<div id=w><div id=x class=a></div><p id=y></p></div>\
         <section dir=rtl><input id=i></section>",
    )
    .unwrap();
    let (x, y, i) = (by_id(&store, "x"), by_id(&store, "y"), by_id(&store, "i"));
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, y, "padding-left").unwrap(), "2px");
    assert_eq!(engine.value(&store, i, "margin-left").unwrap(), "4px");

    store.set_attribute(x, "dir", "rtl").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "x turns rtl");
    assert_eq!(engine.value(&store, y, "width").unwrap(), "1px");
    store.remove_attribute(x, "dir").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "x turns ltr again");
    store.remove_attribute(x, "class").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "x loses .a");
    assert_eq!(engine.value(&store, y, "padding-left").unwrap(), "0px");
    store.set_attribute(y, "dir", "rtl").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "y turns rtl");
    let w = by_id(&store, "w");
    assert_eq!(engine.value(&store, w, "outline-width").unwrap(), "3px");
    store.set_attribute(i, "type", "tel").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "a tel input is ltr");
    assert_eq!(engine.value(&store, i, "margin-left").unwrap(), "0px");
}

#[test]
fn forgets_the_shadow_sheets_of_a_freed_root() {
    let mut store = parse_html_document("<div id=host></div>").unwrap();
    let host = elements(&store)
        .into_iter()
        .find(|n| {
            matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                if e.attributes.get("id") == Some("host"))
        })
        .unwrap();
    let root = store.create_document_fragment();
    store.attach_shadow_root(host, root).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_shadow_sheets(root, vec![":host { color: red }".to_owned()]);
    engine.flush(&mut store, 0.0);
    assert!(engine.shadow.styles.contains_key(&root));

    // Another slot index stays; the root's goes.
    engine.forget_slots(&[root.index() as u32 + 1000]);
    assert!(engine.shadow.styles.contains_key(&root));
    engine.forget_slots(&[root.index() as u32]);
    assert!(!engine.shadow.styles.contains_key(&root));
}

#[test]
fn reports_svg_pointer_events_keywords_like_chromium() {
    let mut store = parse_html_document(
        "<div id=a style='pointer-events: none'><input id=b style='pointer-events: ALL'>\
         <span id=c><b id=d></b></span></div><p id=e class=svg></p><p id=f class=svg></p>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        ".svg { pointer-events: visiblePainted !important } #f { pointer-events: none }".to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let get = |name: &str| {
        let id = by_id(&store, name);
        engine.value(&store, id, "pointer-events").unwrap()
    };
    assert_eq!(get("a"), "none");
    assert_eq!(get("b"), "all");
    assert_eq!(get("c"), "none");
    assert_eq!(get("d"), "none");
    assert_eq!(get("e"), "visiblepainted");
    // `!important` on the class rule beats the id rule, as in the cascade.
    assert_eq!(get("f"), "visiblepainted");
    assert_eq!(
        super::carry_unsupported("a{--pointer-events:all;x-pointer-events:all}"),
        "a{--pointer-events:all;x-pointer-events:all}"
    );
}

#[test]
fn restyles_has_subjects_when_their_arguments_change() {
    let mut store = parse_html_document(
        "<div class=card><span id=a></span><div id=box></div><i id=marker></i></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        ".card:has([data-selected]) #box { padding-left: 3px } \
         .card:has(.on) #box { padding-top: 4px } .card:has(:focus) #box { margin-top: 5px }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let (bx, marker, a) = (
        by_id(&store, "box"),
        by_id(&store, "marker"),
        by_id(&store, "a"),
    );
    let value =
        |engine: &StyleEngine, store: &DocumentStore, prop| engine.value(store, bx, prop).unwrap();
    assert_eq!(value(&engine, &store, "padding-left"), "0px");

    store.set_attribute(marker, "data-selected", "").unwrap();
    store.set_attribute(a, "class", "on").unwrap();
    store.set_selector_focus(vec![marker]);
    engine.flush(&mut store, 0.0);
    assert_eq!(value(&engine, &store, "padding-left"), "3px");
    assert_eq!(value(&engine, &store, "padding-top"), "4px");
    assert_eq!(value(&engine, &store, "margin-top"), "5px");

    store.remove_attribute(marker, "data-selected").unwrap();
    store.set_attribute(a, "class", "").unwrap();
    store.set_selector_focus(Vec::new());
    engine.flush(&mut store, 0.0);
    assert_eq!(value(&engine, &store, "padding-left"), "0px");
    assert_eq!(value(&engine, &store, "padding-top"), "0px");
    assert_eq!(value(&engine, &store, "margin-top"), "0px");
}

#[test]
fn inherits_user_select_like_chromium() {
    let mut store = parse_html_document(
        "<div id=a style='user-select: none'><span id=b></span><svg><g id=c></g></svg>\
         <i id=d style='user-select: text'><b id=e></b></i></div><p id=f></p>\
         <input id=g type=submit>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    let get = |name: &str| {
        let id = by_id(&store, name);
        engine.value(&store, id, "user-select").unwrap()
    };
    assert_eq!(get("b"), "none");
    assert_eq!(get("c"), "none");
    assert_eq!(get("e"), "text");
    assert_eq!(get("f"), "auto");
    assert_eq!(get("g"), "none");
    let alias = |name: &str| {
        let id = by_id(&store, name);
        engine.value(&store, id, "-webkit-user-select").unwrap()
    };
    assert_eq!(alias("b"), "none");
    assert_eq!(alias("e"), "text");
    assert_eq!(alias("f"), "auto");
}

/// Values Chromium 158 reports where the UA sheet had Servo's or Gecko's (A16).
#[test]
fn ua_sheet_follows_chromium() {
    let mut store = parse_html_document(
        "<a id=link href=#>x</a><mark id=mark>m</mark><img id=img usemap=#m>\
         <canvas id=canvas></canvas><input id=text><input id=check type=checkbox>\
         <input id=color type=color><progress id=progress></progress>\
         <select id=menu></select><select id=list multiple></select>\
         <marquee id=marquee>m</marquee><div id=popover popover></div>\
         <select><option id=option>o</option></select>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    let get = |name: &str, property: &str| {
        let id = by_id(&store, name);
        engine.value(&store, id, property).unwrap()
    };
    assert_eq!(get("link", "cursor"), "pointer");
    assert_eq!(get("mark", "background-color"), "rgb(255, 255, 0)");
    assert_eq!(get("img", "color"), "rgb(0, 0, 0)");
    assert_eq!(get("img", "overflow"), "clip");
    assert_eq!(get("canvas", "user-select"), "auto");
    assert_eq!(get("text", "overflow"), "clip");
    assert_eq!(get("check", "overflow"), "visible");
    assert_eq!(get("color", "inline-size"), "50px");
    assert_eq!(get("color", "block-size"), "27px");
    assert_eq!(get("progress", "inline-size"), "160px");
    assert_eq!(get("menu", "overflow"), "clip");
    assert_eq!(get("list", "overflow"), "hidden scroll");
    assert_eq!(get("list", "vertical-align"), "text-bottom");
    assert_eq!(get("marquee", "overflow"), "hidden");
    assert_eq!(get("popover", "position"), "fixed");
    assert_eq!(get("popover", "display"), "none");
    assert_eq!(get("option", "min-block-size"), "24px");
    assert_eq!(get("option", "padding-bottom"), "1px");
}

#[test]
fn matches_defined_by_custom_element_state() {
    let mut store = parse_html_document(
        "<x-a id=a></x-a><button id=b is=x-b></button><svg><g id=c></g></svg><p id=d></p>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![":not(:defined) { width: 1px }".to_owned()]);
    engine.flush(&mut store, 0.0);
    let width = |engine: &StyleEngine, store: &DocumentStore, name: &str| {
        engine.value(store, by_id(store, name), "width").unwrap()
    };
    assert_eq!(width(&engine, &store, "a"), "1px");
    assert_eq!(width(&engine, &store, "b"), "1px");
    assert_eq!(width(&engine, &store, "c"), "auto");
    assert_eq!(width(&engine, &store, "d"), "auto");
    // A constructor ran for the element: it now matches :defined.
    let a = by_id(&store, "a");
    assert!(store.set_custom_element_defined(a));
    engine.flush(&mut store, 0.0);
    assert_eq!(width(&engine, &store, "a"), "auto");
    assert_eq!(width(&engine, &store, "b"), "1px");
}

#[test]
fn restyles_modal_and_open_state_changes() {
    let mut store =
        parse_html_document("<dialog id=a></dialog><dialog id=b></dialog><details id=c></details>")
            .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "dialog { width: 1px } :modal { width: 2px } details:open { width: 3px }".to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let width = |engine: &StyleEngine, store: &DocumentStore, name: &str| {
        engine.value(store, by_id(store, name), "width").unwrap()
    };
    let (a, c) = (by_id(&store, "a"), by_id(&store, "c"));
    assert_eq!(width(&engine, &store, "c"), "auto");
    // showModal() on one of two sibling dialogs: the other must not
    // share its style.
    store.set_attribute(a, "open", "").unwrap();
    store.set_dialog_modal(a, true);
    store.set_attribute(c, "open", "").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(width(&engine, &store, "a"), "2px");
    assert_eq!(width(&engine, &store, "b"), "1px");
    assert_eq!(width(&engine, &store, "c"), "3px");
    // close()
    store.remove_attribute(a, "open").unwrap();
    store.set_dialog_modal(a, false);
    store.remove_attribute(c, "open").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(width(&engine, &store, "a"), "1px");
    assert_eq!(width(&engine, &store, "c"), "auto");
}

#[test]
fn applies_web_animation_effects() {
    let mut store = parse_html_document(
        "<div id=a style='translate: -100px; width: 10px; color: red'><span id=c></span></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![".wide { width: 30px }".to_owned()]);
    engine.flush(&mut store, 0.0);
    let (a, c) = (by_id(&store, "a"), by_id(&store, "c"));
    let keyframes = |frames: &[(f64, &str)]| {
        frames
            .iter()
            .map(|(offset, css)| {
                (
                    *offset,
                    "linear".to_owned(),
                    "auto".to_owned(),
                    css.to_string(),
                )
            })
            .collect::<Vec<_>>()
    };
    assert!(engine.set_web_effect(
        1,
        "linear",
        "replace",
        keyframes(&[
            (0.0, "transform: none"),
            (1.0, "transform: translateX(100px)")
        ]),
    ));
    // Only `to`: the start is the underlying value, as in Web Animations.
    assert!(engine.set_web_effect(
        2,
        "linear",
        "replace",
        keyframes(&[(1.0, "width: 20px; color: blue")])
    ));
    let active = |progress: f64| {
        vec![
            super::ActiveEffect {
                target: a,
                effect: 1,
                progress,
                before: false,
                pseudo: None,
            },
            super::ActiveEffect {
                target: a,
                effect: 2,
                progress,
                before: false,
                pseudo: None,
            },
        ]
    };
    assert_eq!(engine.set_web_animations(active(0.25)), 1);
    engine.flush(&mut store, 0.0);
    assert_eq!(
        engine.value(&store, a, "transform").unwrap(),
        "matrix(1, 0, 0, 1, 25, 0)"
    );
    assert_eq!(engine.value(&store, a, "translate").unwrap(), "-100px");
    assert_eq!(engine.value(&store, a, "width").unwrap(), "12.5px");
    // Descendants inherit animated values.
    assert_eq!(engine.value(&store, c, "color").unwrap(), "rgb(191, 0, 64)");

    assert_eq!(engine.set_web_animations(active(0.5)), 1);
    engine.flush(&mut store, 0.0);
    assert_eq!(
        engine.value(&store, a, "transform").unwrap(),
        "matrix(1, 0, 0, 1, 50, 0)"
    );
    assert_eq!(engine.value(&store, a, "width").unwrap(), "15px");

    // A new base style moves the implicit start keyframe.
    store.set_attribute(a, "class", "wide").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, a, "width").unwrap(), "15px");
    store
        .set_attribute(a, "style", "translate: -100px; width: 30px; color: red")
        .unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, a, "width").unwrap(), "25px");

    assert_eq!(engine.set_web_animations(Vec::new()), 1);
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, a, "transform").unwrap(), "none");
    assert_eq!(engine.value(&store, a, "width").unwrap(), "30px");
    assert_eq!(engine.value(&store, c, "color").unwrap(), "rgb(255, 0, 0)");
}

#[test]
fn runs_css_transitions_and_animations_on_the_timeline() {
    let mut store = parse_html_document(
        "<div id=a style='width: 100px; transition: width 1s linear'></div><p id=b></p>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "@keyframes grow { from { height: 0px } to { height: 100px } } \
         .anim { animation: grow 2s linear 2 }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let (a, b) = (by_id(&store, "a"), by_id(&store, "b"));
    let value = |engine: &StyleEngine, store: &DocumentStore, id, property| {
        engine.value(store, id, property).unwrap()
    };
    let events = |engine: &mut StyleEngine| -> Vec<(&'static str, String, f64)> {
        engine
            .take_animation_events()
            .into_iter()
            .map(|e| (e.kind.event_type(), e.name, e.elapsed))
            .collect()
    };
    assert_eq!(value(&engine, &store, a, "width"), "100px");
    assert!(!engine.animating());

    store
        .set_attribute(a, "style", "width: 200px; transition: width 1s linear")
        .unwrap();
    store.set_attribute(b, "class", "anim").unwrap();
    engine.flush(&mut store, 1.0);
    assert!(engine.animating());
    assert_eq!(value(&engine, &store, a, "width"), "100px");
    assert_eq!(value(&engine, &store, b, "height"), "0px");
    assert_eq!(
        events(&mut engine),
        [
            ("transitionrun", "width".to_owned(), 0.0),
            ("transitionstart", "width".to_owned(), 0.0),
            ("animationstart", "grow".to_owned(), 0.0),
        ]
    );

    engine.set_time(0.5);
    engine.flush(&mut store, 1.0);
    assert_eq!(value(&engine, &store, a, "width"), "150px");
    assert_eq!(value(&engine, &store, b, "height"), "25px");
    assert!(events(&mut engine).is_empty());

    engine.set_time(2.5);
    engine.flush(&mut store, 1.0);
    assert_eq!(value(&engine, &store, a, "width"), "200px");
    assert_eq!(value(&engine, &store, b, "height"), "25px");
    assert_eq!(
        events(&mut engine),
        [
            ("transitionend", "width".to_owned(), 1.0),
            ("animationiteration", "grow".to_owned(), 2.0),
        ]
    );

    engine.set_time(4.5);
    engine.flush(&mut store, 1.0);
    assert_eq!(
        events(&mut engine),
        [("animationend", "grow".to_owned(), 4.0)]
    );
    assert!(!engine.animating());
    assert_eq!(value(&engine, &store, b, "height"), "auto");
}

#[test]
fn reports_a_running_pseudo_element_transition() {
    let mut store = parse_html_document("<div id=a></div>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "#a::before { content: 'x'; color: rgb(0, 0, 0); transition: color 1s linear } \
         #a.on::before { color: rgb(200, 100, 0) }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let a = store
        .element_by_id(store.document_node(), "a")
        .unwrap()
        .unwrap();
    let before = |engine: &StyleEngine, store: &DocumentStore| {
        engine.pseudo_value(store, a, "::before", "color").unwrap()
    };
    store.set_attribute(a, "class", "on").unwrap();
    engine.flush(&mut store, 0.0);
    engine.set_time(0.5);
    engine.flush(&mut store, 0.0);
    // Chromium reports the transition's current value, as for the element itself.
    assert_eq!(before(&engine, &store), "rgb(100, 50, 0)");
    // A restyle of the originating element keeps the running transition.
    store.set_attribute(a, "style", "width: 10px").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(before(&engine, &store), "rgb(100, 50, 0)");
    engine.set_time(0.75);
    engine.flush(&mut store, 0.0);
    assert_eq!(before(&engine, &store), "rgb(150, 75, 0)");
    engine.set_time(2.0);
    engine.flush(&mut store, 0.0);
    assert_eq!(before(&engine, &store), "rgb(200, 100, 0)");
}

#[test]
fn lists_finishes_and_cancels_css_transitions_and_animations() {
    let mut store = parse_html_document("<div id=a></div><div id=b></div>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "#a { opacity: 0; transition: opacity 1s linear 0.5s } #a.on { opacity: 1 } \
         @keyframes fade { to { opacity: 0.5 } } \
         #b.on { animation: fade 2s linear 3 alternate forwards }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let id = |store: &DocumentStore, name| {
        store
            .element_by_id(store.document_node(), name)
            .unwrap()
            .unwrap()
    };
    let (a, b) = (id(&store, "a"), id(&store, "b"));
    let kinds = |engine: &mut StyleEngine| -> Vec<&'static str> {
        engine
            .take_animation_events()
            .into_iter()
            .map(|e| e.kind.event_type())
            .collect()
    };
    engine.set_time(1.0);
    store.set_attribute(a, "class", "on").unwrap();
    store.set_attribute(b, "class", "on").unwrap();
    engine.flush(&mut store, 0.0);
    let mut listed = engine.css_animations(&store, |_| true);
    listed.sort_by_key(|item| item.transition);
    assert_eq!(listed.len(), 2);
    let (animation, transition) = (&listed[0], &listed[1]);
    assert_eq!(
        (animation.target, animation.name.as_str(), animation.created),
        (b, "fade", 1.0)
    );
    assert_eq!(
        (
            animation.iterations,
            animation.direction.as_str(),
            animation.fill.as_str()
        ),
        (3.0, "alternate", "forwards")
    );
    assert_eq!(
        (
            transition.target,
            transition.name.as_str(),
            transition.created
        ),
        (a, "opacity", 1.0)
    );
    assert_eq!((transition.delay, transition.duration), (0.5, 1.0));
    assert_eq!(kinds(&mut engine), ["transitionrun", "animationstart"]);

    // finish() during the delay: the transition starts and ends, and the element
    // takes the end value.
    assert!(engine.control_css_animation(
        &store,
        a,
        None,
        Some(1.0),
        "opacity",
        CssAnimationControl::Finish
    ));
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, a, "opacity").unwrap(), "1");
    assert_eq!(kinds(&mut engine), ["transitionstart", "transitionend"]);

    // cancel() applies the end value without starting another transition.
    store.set_attribute(a, "class", "").unwrap();
    engine.set_time(2.0);
    engine.flush(&mut store, 0.0);
    engine.set_time(2.75);
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, a, "opacity").unwrap(), "0.75");
    assert!(engine.control_css_animation(
        &store,
        a,
        None,
        Some(2.0),
        "opacity",
        CssAnimationControl::Cancel
    ));
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, a, "opacity").unwrap(), "0");
    assert!(engine
        .css_animations(&store, |_| true)
        .iter()
        .all(|item| !item.transition));
    assert_eq!(
        kinds(&mut engine),
        ["transitionrun", "transitionstart", "transitioncancel"]
    );

    // finish() of an animation ends its last iteration.
    assert!(engine.control_css_animation(
        &store,
        b,
        None,
        None,
        "fade",
        CssAnimationControl::Finish
    ));
    engine.flush(&mut store, 0.0);
    assert_eq!(kinds(&mut engine), ["animationend"]);
    assert!(!engine.control_css_animation(
        &store,
        b,
        None,
        None,
        "missing",
        CssAnimationControl::Cancel
    ));
}

#[test]
fn shares_no_web_animation_styles() {
    // #a fades through element.animate() while its sibling restyles in the same
    // traversal; the sibling must not take #a's animated opacity from the style
    // sharing cache.
    let mut store =
        parse_html_document("<div id=p><div id=a></div><div id=b></div></div>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![".x div { color: red }".to_owned()]);
    engine.flush(&mut store, 0.0);
    let by_id = |store: &DocumentStore, id: &str| {
        store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap()
    };
    let (a, b, p) = (by_id(&store, "a"), by_id(&store, "b"), by_id(&store, "p"));
    let frames = [(0.0, "opacity: 1"), (1.0, "opacity: 0")]
        .iter()
        .map(|(offset, css)| {
            (
                *offset,
                "linear".to_owned(),
                "auto".to_owned(),
                css.to_string(),
            )
        })
        .collect();
    assert!(engine.set_web_effect(1, "linear", "replace", frames));
    let active = vec![super::ActiveEffect {
        target: a,
        effect: 1,
        progress: 0.25,
        before: false,
        pseudo: None,
    }];
    assert_eq!(engine.set_web_animations(active), 1);
    engine.flush(&mut store, 0.0);
    store.set_attribute(p, "class", "x").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, a, "opacity").unwrap(), "0.75");
    assert_eq!(engine.value(&store, b, "opacity").unwrap(), "1");
}

#[test]
fn shares_no_animated_pseudo_element_styles() {
    // #a's ::after transitions while its siblings restyle in the same traversal; the
    // style sharing cache must not hand them #a's animated ::after (the verify mode,
    // on in tests, restyles everything from scratch and catches it).
    let mut store = parse_html_document(
        "<div id=p><button id=a></button><button id=b></button><button></button></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "button::after { content: ''; opacity: 0; transition: opacity 1s linear } \
         button.on::after { opacity: 0.25 } .x button { color: red }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let by_id = |store: &DocumentStore, id: &str| {
        store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap()
    };
    let (a, b, p) = (by_id(&store, "a"), by_id(&store, "b"), by_id(&store, "p"));
    store.set_attribute(a, "class", "on").unwrap();
    engine.flush(&mut store, 0.0);
    engine.set_time(2.0);
    engine.flush(&mut store, 0.0);
    store.set_attribute(a, "class", "").unwrap();
    engine.flush(&mut store, 0.0);
    engine.set_time(2.5);
    store.set_attribute(p, "class", "x").unwrap();
    engine.flush(&mut store, 0.0);
    let after = |id| {
        engine
            .pseudo_value(&store, id, "::after", "opacity")
            .unwrap()
    };
    assert_eq!(after(a), "0.125");
    assert_eq!(after(b), "0");
}

#[test]
fn serializes_computed_transforms_as_chromium_matrices() {
    // Expected values recorded from Chromium.
    let cases = [
        ("none", "none"),
        ("translateY(-50px)", "matrix(1, 0, 0, 1, 0, -50)"),
        (
            "rotate(45deg)",
            "matrix(0.707107, 0.707107, -0.707107, 0.707107, 0, 0)",
        ),
        (
            "scale(1.5) translate(10.123456px, 3px)",
            "matrix(1.5, 0, 0, 1.5, 15.1852, 4.5)",
        ),
        ("translate(50%, 10px)", "matrix(1, 0, 0, 1, 100, 10)"),
        (
            "rotateX(30deg)",
            "matrix3d(1, 0, 0, 0, 0, 0.866025, 0.5, 0, 0, -0.5, 0.866025, 0, 0, 0, 0, 1)",
        ),
        (
            "translate3d(1px,2px,3px)",
            "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1)",
        ),
        ("skewX(10deg)", "matrix(1, 0, 0.176327, 1, 0, 0)"),
        ("translateZ(0)", "matrix(1, 0, 0, 1, 0, 0)"),
    ];
    let html: String = cases
        .iter()
        .enumerate()
        .map(|(i, (transform, _))| {
            format!(
                "<div id=t{i} style='width: 200px; height: 100px; transform: {transform}'></div>"
            )
        })
        .collect();
    let mut store = parse_html_document(&html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    let all = elements(&store);
    for (i, (transform, expected)) in cases.iter().enumerate() {
        let name = format!("t{i}");
        let id = *all
            .iter()
            .find(|n| {
                matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                    if e.attributes.get("id") == Some(&name))
            })
            .unwrap();
        assert_eq!(
            engine.value(&store, id, "transform").unwrap(),
            *expected,
            "{transform}"
        );
    }
}

#[test]
fn computes_legacy_word_break_break_word() {
    // Chromium keeps `break-word` as the computed word-break.
    let mut store = parse_html_document("<div id=a style='word-break: break-word'></div>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    let a = elements(&store)
        .into_iter()
        .find(|n| {
            matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                if e.attributes.get("id") == Some("a"))
        })
        .unwrap();
    assert_eq!(engine.value(&store, a, "word-break").unwrap(), "break-word");
}

#[test]
fn styles_children_added_with_an_attribute_change() {
    let mut store = parse_html_document("<div id=a style='display: none'></div>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    let a = elements(&store)
        .into_iter()
        .find(|n| {
            matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                if e.attributes.get("id") == Some("a"))
        })
        .unwrap();
    // The attribute and the child change before one flush.
    store
        .set_attribute(a, "style".to_owned(), "visibility: hidden".to_owned())
        .unwrap();
    let child = store.create_element("span");
    store.append_child(a, child).unwrap();
    engine.flush(&mut store, 1.0);
    assert_eq!(
        engine.value(&store, child, "visibility").as_deref(),
        Some("hidden")
    );
}

#[test]
fn computes_carried_gecko_only_properties_like_chromium() {
    let mut store = parse_html_document(
        "<div id=a style='font-size: 10px; scroll-margin-top: 1em; scrollbar-gutter: stable; \
         -webkit-text-stroke-width: 2px'><p id=b></p></div>\
         <section id=c class=pad></section>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        ".pad { scroll-padding: 1px 2px; content-visibility: hidden }".to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let get = |name: &str, property: &str| {
        let id = by_id(&store, name);
        engine.value(&store, id, property).unwrap()
    };
    assert_eq!(get("a", "scroll-margin-top"), "10px");
    assert_eq!(get("a", "scroll-margin"), "10px 0px 0px");
    assert_eq!(get("a", "scrollbar-gutter"), "stable");
    // Not inherited, except -webkit-text-stroke-width.
    assert_eq!(get("b", "scroll-margin-top"), "0px");
    assert_eq!(get("b", "scrollbar-gutter"), "auto");
    assert_eq!(get("b", "-webkit-text-stroke-width"), "2px");
    assert_eq!(get("c", "scroll-padding-left"), "2px");
    assert_eq!(get("c", "scroll-padding"), "1px 2px");
    assert_eq!(get("c", "content-visibility"), "hidden");
    assert_eq!(get("b", "content-visibility"), "visible");
    assert_eq!(get("b", "scroll-padding-top"), "auto");
}

#[test]
fn computes_form_states() {
    let mut store = parse_html_document(
        "<form id=f><fieldset id=fs><input id=a required placeholder=p>\
         <input id=r1 type=radio name=g><input id=r2 type=radio name=g></fieldset></form>\
         <div lang=fr-CA><p id=l>x</p></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "input:invalid { margin-left: 1px } input:placeholder-shown { margin-top: 2px } \
         input:disabled { margin-right: 3px } input:indeterminate { margin-bottom: 4px } \
         form:invalid { padding-left: 5px } p:lang(fr) { padding-top: 6px }"
            .to_owned(),
    ]);
    let (a, r1, r2, f, fs) = (
        by_id(&store, "a"),
        by_id(&store, "r1"),
        by_id(&store, "r2"),
        by_id(&store, "f"),
        by_id(&store, "fs"),
    );
    let l = by_id(&store, "l");
    engine.flush(&mut store, 0.0);
    let v = |e: &StyleEngine, s: &DocumentStore, id, p| e.value(s, id, p).unwrap();
    assert_eq!(v(&engine, &store, a, "margin-left"), "1px");
    assert_eq!(v(&engine, &store, a, "margin-top"), "2px");
    assert_eq!(v(&engine, &store, r1, "margin-bottom"), "4px");
    assert_eq!(v(&engine, &store, f, "padding-left"), "5px");
    assert_eq!(v(&engine, &store, l, "padding-top"), "6px");

    // A dirty value mirrored from the runtime fills the input.
    store
        .set_control_state(
            a,
            crate::document::ControlState {
                value: Some("x".into()),
                ..Default::default()
            },
        )
        .unwrap();
    // Checking another radio in the group clears both radios' indeterminate state.
    store
        .set_selector_form_state(
            r2,
            crate::document::SelectorFormState {
                checked: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(v(&engine, &store, a, "margin-left"), "0px");
    assert_eq!(v(&engine, &store, a, "margin-top"), "0px");
    assert_eq!(v(&engine, &store, f, "padding-left"), "0px");
    assert_eq!(v(&engine, &store, r1, "margin-bottom"), "0px");

    // Disabling the fieldset disables its controls.
    store.set_attribute(fs, "disabled", "").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(v(&engine, &store, a, "margin-right"), "3px");
}

/// A named radio or a control with a `form` attribute that enters or leaves through a
/// parent outside any form changes its group's or its form's states (t251 forms-ua k1).
#[test]
fn form_states_follow_controls_moved_outside_forms() {
    let mut store = parse_html_document(
        "<div id=box><input type=radio name=k id=k1></div><div id=box2></div>\
         <form id=f></form><div id=box3><input id=i form=f required></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "input:invalid { padding-left: 1px } form:invalid { padding-left: 2px }".to_owned(),
    ]);
    let [k1, box2, f, box3, i] = ["k1", "box2", "f", "box3", "i"].map(|n| by_id(&store, n));
    let v = |e: &StyleEngine, s: &DocumentStore, id, p| e.value(s, id, p).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(v(&engine, &store, k1, "padding-left"), "0px");
    assert_eq!(v(&engine, &store, f, "padding-left"), "2px");

    let k2 = store.create_element("input");
    for (name, value) in [("type", "radio"), ("name", "k"), ("required", "")] {
        store.set_attribute(k2, name, value).unwrap();
    }
    store.append_child(box2, k2).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(v(&engine, &store, k1, "padding-left"), "1px");
    store.remove_child(box2, k2).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(v(&engine, &store, k1, "padding-left"), "0px");

    store.remove_child(box3, i).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(v(&engine, &store, f, "padding-left"), "0px");
    store.append_child(box2, i).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(v(&engine, &store, f, "padding-left"), "2px");
}

/// The engine forgets the controls removed through a parent outside any form, instead of
/// keeping them until a change in a form.
#[test]
fn forgets_removed_controls() {
    let mut store = parse_html_document("<div id=list></div><button id=b></button>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    let list = by_id(&store, "list");
    engine.flush(&mut store, 0.0);
    let before = engine.stateful.len();
    for _ in 0..3 {
        let buttons: Vec<NodeId> = (0..20)
            .map(|_| {
                let b = store.create_element("button");
                store.append_child(list, b).unwrap();
                b
            })
            .collect();
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.stateful.len(), before + 20);
        for b in buttons {
            store.remove_child(list, b).unwrap();
        }
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.stateful.len(), before);
    }
    // A removed subtree larger than the set: the set is swept instead of walked.
    let wrapper = store.create_element("div");
    for _ in 0..50 {
        let p = store.create_element("p");
        store.append_child(wrapper, p).unwrap();
    }
    let input = store.create_element("input");
    store.append_child(wrapper, input).unwrap();
    store.append_child(list, wrapper).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.stateful.len(), before + 1);
    store.remove_child(list, wrapper).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.stateful.len(), before);
}

/// A change that can't change form states (a class, style, data-* or aria-* attribute)
/// leaves the other controls' form states alone, and the states a flush recomputes with
/// its shared lookups match a fresh engine's.
#[test]
fn recomputes_form_states_only_for_form_changes() {
    let css = "option:checked { color: red } input:indeterminate { margin-left: 1px } \
               input:invalid { width: 2px } :default { height: 3px } \
               form:invalid, fieldset:invalid, select:invalid { padding-left: 4px } \
               button:default { outline-width: 5px; outline-style: solid }";
    let mut store = parse_html_document(
        "<form id=f><fieldset id=fs><select id=s required><option id=o1 value=''>p</option>\
         <option id=o2>a</option><option id=o3>b</option></select>\
         <input type=radio name=g id=r1 required><input type=radio name=g id=r2>\
         <input type=radio name=h id=h1 checked><input type=radio name=h id=h2>\
         <button id=b1>1</button><button id=b2>2</button></fieldset></form>\
         <input type=radio name=g id=r3><button id=b form=f>x</button>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![css.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, css, "initial");
    let (b, o3, r2) = (by_id(&store, "b"), by_id(&store, "o3"), by_id(&store, "r2"));

    let sweeps = engine.form_sweeps();
    for (name, value) in [
        ("class", "x"),
        ("style", "color: blue"),
        ("data-state", "on"),
    ] {
        store.set_attribute(b, name, value).unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(
            engine.form_sweeps(),
            sweeps,
            "{name} recomputed the form states"
        );
    }
    // Focus and :active move between controls without changing any form state.
    store.set_selector_focus(vec![b]);
    engine.flush(&mut store, 0.0);
    store.set_selector_active(vec![r2]);
    engine.flush(&mut store, 0.0);
    store.set_selector_focus(Vec::new());
    store.set_selector_active(Vec::new());
    engine.flush(&mut store, 0.0);
    assert_eq!(
        engine.form_sweeps(),
        sweeps,
        "focus or :active recomputed the form states"
    );
    assert_matches_fresh_with(&mut store, &mut engine, css, "presentational attributes");

    store.set_attribute(b, "title", "t").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        engine.form_sweeps(),
        sweeps + 1,
        "other attributes recompute form states"
    );

    store.set_attribute(o3, "selected", "").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, css, "option selected");
    store
        .set_selector_form_state(
            r2,
            crate::document::SelectorFormState {
                checked: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, css, "radio checked");
    let b1 = by_id(&store, "b1");
    store.set_attribute(b1, "type", "button").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, css, "default button");
    store.remove_attribute(by_id(&store, "f"), "id").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, css, "form id");
}

/// A control's value reaches its own states and the validity of its form owner and
/// fieldset ancestors, without recomputing every form state.
#[test]
fn control_state_updates_its_form_and_fieldsets_only() {
    let css = "input:invalid { margin-left: 1px } input:placeholder-shown { margin-top: 2px } \
               form:invalid { padding-left: 3px } fieldset:invalid { padding-top: 4px } \
               button:default { outline-width: 5px; outline-style: solid }";
    let mut store = parse_html_document(
        "<form id=f><fieldset id=outer><fieldset id=inner>\
         <input id=a required placeholder=p></fieldset></fieldset><button id=b>s</button></form>\
         <input id=linked form=f required><input id=lone required>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![css.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, css, "initial");
    let sweeps = engine.form_sweeps();
    let value = |text: &str| crate::document::ControlState {
        value: Some(text.into()),
        ..Default::default()
    };
    let (a, linked, lone) = (
        by_id(&store, "a"),
        by_id(&store, "linked"),
        by_id(&store, "lone"),
    );
    for (id, text, step) in [
        (a, "x", "nested control filled"),
        (linked, "x", "form attribute control filled"),
        (lone, "x", "control outside a form filled"),
        (a, "", "nested control emptied"),
    ] {
        store.set_control_state(id, value(text)).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, css, step);
    }
    assert_eq!(
        engine.form_sweeps(),
        sweeps,
        "a control's value recomputed every form state"
    );
}

/// Inserting a checked radio unchecks the rest of its group, whether the inserted
/// subtrees are walked (smaller than the set of elements that may be checked) or the set
/// is searched.
#[test]
fn finds_radios_unchecked_by_insertion() {
    let mut store = parse_html_document(
        "<input type=radio name=g id=a checked><input type=checkbox checked>\
         <input type=checkbox checked><input type=checkbox checked><div id=box></div>",
    )
    .unwrap();
    let a = by_id(&store, "a");
    let box_ = by_id(&store, "box");
    let radio = |store: &mut DocumentStore| {
        let r = store.create_element("input");
        for (name, value) in [("type", "radio"), ("name", "g"), ("checked", "")] {
            store.set_attribute(r, name, value).unwrap();
        }
        r
    };
    let unchecked = |store: &DocumentStore, first, last| {
        crate::stylo::forms::radios_unchecked_by_insertion(store, box_, first, last)
    };
    // A leaf.
    let leaf = store.create_element("span");
    store.append_child(box_, leaf).unwrap();
    assert!(unchecked(&store, Some(leaf), Some(leaf)).is_empty());
    // A small subtree with a checked radio: walked.
    let r = radio(&mut store);
    let wrap = store.create_element("p");
    store.append_child(wrap, r).unwrap();
    store.append_child(box_, wrap).unwrap();
    assert_eq!(unchecked(&store, Some(wrap), Some(wrap)), vec![a]);
    // A subtree larger than the set: searched among the set.
    let big = store.create_element("div");
    for _ in 0..20 {
        let p = store.create_element("p");
        store.append_child(big, p).unwrap();
    }
    let r2 = radio(&mut store);
    store.append_child(big, r2).unwrap();
    store.append_child(box_, big).unwrap();
    assert_eq!(unchecked(&store, Some(big), Some(big)), vec![a, r]);
    // Of two inserted into one group, the later stays checked, either way.
    assert_eq!(unchecked(&store, Some(wrap), Some(big)), vec![a, r]);
    assert_eq!(unchecked(&store, None, None), vec![a, r]);
}

/// Toggling a select's `disabled` restyles its options and optgroups, which match
/// `:disabled` with it, as in Chromium.
#[test]
fn restyles_options_when_their_select_is_disabled() {
    let mut store = parse_html_document(
        "<select id=s disabled><option id=o1></option><optgroup id=og>\
         <option id=o2></option></optgroup></select>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "option:disabled, optgroup:disabled { margin-left: 1px } \
         option:enabled, optgroup:enabled { margin-left: 2px }"
            .to_owned(),
    ]);
    let ids = ["o1", "og", "o2"].map(|name| by_id(&store, name));
    let s = by_id(&store, "s");
    let margins = |e: &StyleEngine, store: &DocumentStore| {
        ids.map(|id| e.value(store, id, "margin-left").unwrap())
    };
    engine.flush(&mut store, 0.0);
    assert_eq!(margins(&engine, &store), ["1px"; 3]);
    store.remove_attribute(s, "disabled").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(margins(&engine, &store), ["2px"; 3]);
    store.set_attribute(s, "disabled", "").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(margins(&engine, &store), ["1px"; 3]);
}

#[test]
fn page_color_scheme_resolves_normal_and_leaves_media_queries_light() {
    use super::page_color_scheme_is_dark as dark;
    let list = |items: &[&str]| items.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert!(!dark(&list(&[])));
    assert!(dark(&list(&["dark"])));
    assert!(dark(&list(&[" only dark\n"])));
    assert!(!dark(&list(&["light dark"])));
    assert!(!dark(&list(&["normal", "dark"])));
    // The first content that parses applies.
    assert!(dark(&list(&[
        "",
        "light,dark",
        ",,invalid",
        "dark",
        "light"
    ])));
    assert!(!dark(&list(&["dark; color: red"])));
    assert!(!dark(&list(&["inherit", "dark"])));

    let css = "@media (prefers-color-scheme: dark) { #n { width: 1px } } \
               @media (prefers-color-scheme: light) { #n { height: 2px } } \
               #n { color: CanvasText } #o { color-scheme: only light; color: CanvasText }";
    let mut store = parse_html_document("<div id=n></div><div id=o></div>").unwrap();
    let (n, o) = (by_id(&store, "n"), by_id(&store, "o"));
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![css.to_owned()]);
    engine.flush(&mut store, 0.0);
    let light = engine.value(&store, n, "color").unwrap();
    for dark in [true, false] {
        engine.set_page_color_scheme(&store, dark);
        engine.flush(&mut store, 0.0);
        let value = |id, p| engine.value(&store, id, p).unwrap_or_default();
        assert_eq!(value(n, "color") != light, dark);
        assert_eq!(value(n, "color-scheme"), "normal");
        assert_eq!(value(o, "color"), light);
        assert_eq!([value(n, "width"), value(n, "height")], ["auto", "2px"]);
    }
    let sheet = super::sheets::CssomSheet::new(css);
    assert_eq!(sheet.rule_prelude(&[0]), "(prefers-color-scheme: dark)");
    assert_eq!(sheet.rule_prelude(&[1]), "(prefers-color-scheme: light)");
}

#[test]
fn prefers_reduced_motion_follows_the_device_setting() {
    let css = "@media (prefers-reduced-motion: reduce) { div { width: 1px } } \
               @media (PREFERS-REDUCED-MOTION:no-preference) { div { height: 2px } } \
               @media not (prefers-reduced-motion) { div { margin-left: 3px } }";
    for reduce in [false, true] {
        super::set_prefers_reduced_motion(reduce);
        let mut store = parse_html_document("<div id=d></div>").unwrap();
        let div = elements(&store)
            .into_iter()
            .find(|n| {
                matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                    if e.attributes.get("id") == Some("d"))
            })
            .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![css.to_owned()]);
        engine.flush(&mut store, 0.0);
        let value = |p| engine.value(&store, div, p).unwrap_or_default();
        let want = if reduce {
            ["1px", "auto", "0px"]
        } else {
            ["auto", "2px", "3px"]
        };
        let got = [value("width"), value("height"), value("margin-left")];
        assert_eq!(got, want.map(String::from), "{reduce}");

        let sheet = super::sheets::CssomSheet::new(css);
        assert_eq!(sheet.rule_prelude(&[0]), "(prefers-reduced-motion: reduce)");
        assert_eq!(
            sheet.rule_prelude(&[1]),
            "(prefers-reduced-motion: no-preference)"
        );
        assert_eq!(sheet.rule_prelude(&[2]), "not (prefers-reduced-motion)");
        assert!(sheet
            .rule_css_text(&[0])
            .starts_with("@media (prefers-reduced-motion: reduce) {"));
    }
    super::set_prefers_reduced_motion(false);
}

#[test]
fn textarea_overflow_computes_visible_as_auto() {
    let mut store = parse_html_document(
        "<textarea id=a></textarea><textarea id=b style='overflow: visible'></textarea>\
         <textarea id=c style='overflow-y: hidden'></textarea>\
         <textarea id=d style='overflow-x: clip'></textarea><div id=e></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.flush(&mut store, 0.0);
    let value = |id, p| {
        engine
            .value(&store, by_id(&store, id), p)
            .unwrap_or_default()
    };
    assert_eq!(value("a", "overflow"), "auto");
    assert_eq!(value("b", "overflow-x"), "auto");
    assert_eq!(value("c", "overflow"), "auto hidden");
    assert_eq!(value("c", "overflow-block"), "hidden");
    assert_eq!(value("d", "overflow"), "clip auto");
    assert_eq!(value("e", "overflow"), "visible");
}

#[test]
fn pseudo_element_styles_resolve_whether_or_not_they_generate_a_box() {
    let mut store = parse_html_document(
        "<div id=a style='color: rgb(9, 9, 9)'></div><input id=b placeholder=p>\
         <ul><li id=c>x</li></ul>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "#a::before { content: 'x'; width: 1px } #a::after { height: 2px } \
         #b::placeholder { color: rgb(4, 5, 6) } #c::marker { color: rgb(7, 8, 9) }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let value = |id, pseudo, p| engine.pseudo_value(&store, by_id(&store, id), pseudo, p);
    let some = |v: &str| Some(v.to_owned());
    assert_eq!(value("a", "::before", "width"), some("1px"));
    assert_eq!(value("a", ":before", "content"), some("\"x\""));
    // A matched ::after without content, and an unmatched ::first-line, still have
    // styles: their rules and what they inherit.
    assert_eq!(value("a", "::AFTER", "height"), some("2px"));
    assert_eq!(value("a", "::after", "color"), some("rgb(9, 9, 9)"));
    assert_eq!(value("a", "::first-line", "color"), some("rgb(9, 9, 9)"));
    assert_eq!(value("b", "::placeholder", "color"), some("rgb(4, 5, 6)"));
    assert_eq!(value("c", "::marker", "color"), some("rgb(7, 8, 9)"));
    assert_eq!(value("a", "::nope", "color"), None);
}
/// A zoomed element's line-height is unzoomed in f32, then serialized with six
/// significant digits as Chromium serializes lengths: 31px at zoom 1.1 is 30.999998px
/// before rounding.
#[test]
fn unzoomed_line_height_has_six_significant_digits() {
    let mut store = parse_html_document(
        "<div style='zoom: 1.1'><p id=a style='line-height: 31px'></p>\
         <p id=b style='line-height: 20.25px'></p></div>\
         <div style='zoom: 0.9'><p id=c style='line-height: 12px'></p></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.flush(&mut store, 0.0);
    let value = |id: &str| {
        let node = store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap();
        engine.value(&store, node, "line-height").unwrap()
    };
    assert_eq!(
        [value("a"), value("b"), value("c")],
        ["31px", "20.25px", "12px"]
    );
}
/// The properties behind the Servo prefs `init_prefs` enables parse and compute, and
/// getComputedStyle reports zoomed elements' lengths unzoomed, as Chromium does.
#[test]
fn chromium_prefs_and_zoom() {
    let mut store = parse_html_document(
        "<div id=outer style='zoom: 2'><div id=zoomed style='line-height: 1.5; \
         font-size: 10px; width: 20px; height: 10px; transform: translate(10px, 50%)'>\
         </div><p id=em style='line-height: 2em; font-size: 10px'></p></div>\
         <div id=emphasis style='text-emphasis: filled red'></div>\
         <div id=plain style='counter-reset: a 2; writing-mode: vertical-rl; margin-inline-start: 5px; text-overflow: ellipsis; \
         -webkit-text-fill-color: blue; scrollbar-width: thin; font-size-adjust: 0.5; \
         font-variant-caps: all-petite-caps'></div>\
         <input id=input><input id=hidden type=hidden><button id=button></button>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.flush(&mut store, 0.0);
    let value = |id: &str, property: &str| {
        let node = store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap();
        engine.value(&store, node, property).unwrap()
    };
    assert_eq!(value("outer", "zoom"), "2");
    assert_eq!(value("zoomed", "zoom"), "1");
    assert_eq!(value("zoomed", "line-height"), "15px");
    assert_eq!(value("em", "line-height"), "20px");
    assert_eq!(value("zoomed", "width"), "20px");
    assert_eq!(value("zoomed", "transform"), "matrix(1, 0, 0, 1, 10, 5)");
    assert_eq!(value("plain", "zoom"), "1");
    assert_eq!(value("emphasis", "text-emphasis-style"), "circle");
    assert_eq!(value("emphasis", "text-emphasis-color"), "rgb(255, 0, 0)");
    assert_eq!(value("plain", "counter-reset"), "a 2");
    assert_eq!(value("plain", "writing-mode"), "vertical-rl");
    assert_eq!(value("plain", "margin-top"), "5px");
    assert_eq!(value("plain", "text-overflow"), "ellipsis");
    assert_eq!(value("plain", "-webkit-text-fill-color"), "rgb(0, 0, 255)");
    assert_eq!(value("plain", "scrollbar-width"), "thin");
    assert_eq!(value("plain", "font-size-adjust"), "0.5");
    assert_eq!(value("plain", "font-variant-caps"), "all-petite-caps");
    assert_eq!(value("input", "appearance"), "auto");
    assert_eq!(value("button", "appearance"), "auto");
    assert_eq!(value("hidden", "appearance"), "none");
    assert_eq!(value("plain", "appearance"), "none");
}

/// The computed `font` shorthand quotes family names with spaces, as `font-family`
/// does in Chromium, not the whole value.
#[test]
fn font_shorthand_quotes_only_family_names() {
    let mut store = parse_html_document(
        "<!doctype html><p id=p></p><p id=list style=\"font: italic bold 12px/30px Georgia, \
         'Times New Roman', serif\"></p>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.flush(&mut store, 0.0);
    let value = |id: &str| {
        let node = store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap();
        engine.value(&store, node, "font").unwrap()
    };
    assert_eq!(value("p"), "16px \"Times New Roman\"");
    assert_eq!(
        value("list"),
        "italic 700 12px / 30px Georgia, \"Times New Roman\", serif"
    );
}

/// Without a doctype the document is in quirks mode: class and ID selectors in style
/// rules match case-insensitively, and a style attribute takes unitless lengths and
/// hex colors without `#`, as in Chromium. A doctype turns both off.
#[test]
fn quirks_mode_applies_to_selectors_and_style_attributes() {
    let html =
        "<div id=p class=Foo style='margin-top: 7; color: ff0000'></div><div id=q class=Foo></div>";
    for (doctype, quirks) in [("", true), ("<!doctype html>", false)] {
        let mut store = parse_html_document(&format!("{doctype}{html}")).unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            ".foo { color: rgb(0, 0, 255) } #Q { margin-left: 3px }".into(),
        ]);
        engine.flush(&mut store, 0.0);
        let value = |id: &str, property: &str| {
            let node = store
                .element_by_id(store.document_node(), id)
                .unwrap()
                .unwrap();
            engine.value(&store, node, property).unwrap()
        };
        if quirks {
            assert_eq!(value("p", "margin-top"), "7px");
            assert_eq!(value("p", "color"), "rgb(255, 0, 0)");
            assert_eq!(value("q", "color"), "rgb(0, 0, 255)");
            assert_eq!(value("q", "margin-left"), "3px");
        } else {
            assert_eq!(value("p", "margin-top"), "0px");
            assert_eq!(value("p", "color"), "rgb(0, 0, 0)");
            assert_eq!(value("q", "color"), "rgb(0, 0, 0)");
            assert_eq!(value("q", "margin-left"), "0px");
        }
    }
}

#[test]
fn css_supports_follows_what_parses() {
    use super::declarations::supports;
    for (condition, expected) in [
        ("(display: grid)", true),
        ("display: grid", true),
        ("(zoom: 2)", true),
        ("text-emphasis: filled", true),
        ("(color: nonsense)", false),
        ("(frobnicate: 1)", false),
        ("not (frobnicate: 1)", true),
        ("(display: grid) and (line-clamp: 2)", false),
        ("selector(:has(a))", true),
        ("selector(::-webkit-nope)", false),
        ("selector(:autofill)", true),
        ("selector(:-webkit-autofill)", true),
        ("resize: both", true),
        ("display: grid; color: red", false),
        ("", false),
        // A carried property in a bare condition that doesn't start with `(`.
        ("not (resize: both)", false),
        ("not (resize: sideways)", true),
        // SVG pointer-events keywords hold, as in Chromium.
        ("(pointer-events: all)", true),
        ("pointer-events: visiblePainted", true),
        ("(pointer-events: none)", true),
        ("(pointer-events: bogus)", false),
    ] {
        assert_eq!(supports(condition, None), expected, "{condition:?}");
    }
    for (property, value, expected) in [
        ("display", "grid", true),
        ("DISPLAY", "grid", true),
        ("display", "grid !important", false),
        ("display", "nonsense", false),
        ("display", "grid; color: red", false),
        ("zoom", "150%", true),
        ("appearance", "auto", true),
        ("--custom", "anything [here]", true),
        ("line-clamp", "2", false),
        ("ruby-position", "under", false),
        ("scroll-margin-top", "4px", true),
        ("pointer-events", "none", true),
        ("pointer-events", "all", true),
        ("pointer-events", "visiblePainted", true),
        ("pointer-events", "bogus", false),
        // Chromium takes the name as it is and supports no empty value.
        (" color", "red", false),
        ("color ", "red", false),
        (" resize ", "both", false),
        ("--x", "", false),
        ("--x", " ", true),
    ] {
        assert_eq!(
            supports(property, Some(value)),
            expected,
            "{property}: {value}"
        );
    }
}

#[test]
fn replacing_the_document_element_restyles_the_new_tree() {
    // document.replaceChild(newHtml, document.documentElement) left the store's root, head
    // and body pointers on the old tree: styles came back empty, and the next parse
    // refreshed the root to one the style engine had never synced, which aborted.
    let mut store = parse_html_document("<!DOCTYPE html><p>old</p>").unwrap();
    let mut engine = StyleEngine::new(800, 600);
    engine.set_author_sheets(vec![
        "div.box { display: flex; color: rgb(1, 2, 3) } :root { font-size: 20px }".to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let old = store.document_element();
    let (html, head, body, div) = (
        store.create_element("html"),
        store.create_element("head"),
        store.create_element("body"),
        store.create_element("div"),
    );
    store.set_attribute(div, "class", "box").unwrap();
    store.append_child(body, div).unwrap();
    store.append_child(html, head).unwrap();
    store.append_child(html, body).unwrap();
    store
        .replace_child(store.document_node(), html, old)
        .unwrap();
    assert_eq!(
        (store.document_element(), store.head(), store.body()),
        (html, head, body)
    );
    engine.flush(&mut store, 0.0);
    let value = |engine: &StyleEngine, store: &DocumentStore, id, property| {
        engine.value(store, id, property)
    };
    assert_eq!(
        value(&engine, &store, div, "display").as_deref(),
        Some("flex")
    );
    assert_eq!(
        value(&engine, &store, div, "color").as_deref(),
        Some("rgb(1, 2, 3)")
    );
    assert_eq!(
        value(&engine, &store, html, "font-size").as_deref(),
        Some("20px")
    );

    let span = store.create_element("span");
    crate::parser::insert_html_fragment(&mut store, span, None, "<i>x</i>", "span").unwrap();
    let i = store.create_element("i");
    store.append_child(body, i).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        value(&engine, &store, div, "display").as_deref(),
        Some("flex")
    );

    // Without an html element the pointers fall back to the document, and come back.
    store.remove_child(store.document_node(), html).unwrap();
    assert_eq!(store.body(), store.document_node());
    engine.flush(&mut store, 0.0);
    store.append_child(store.document_node(), html).unwrap();
    assert_eq!(store.body(), body);
    store.remove_child(html, body).unwrap();
    assert_eq!(store.body(), html);
    engine.flush(&mut store, 0.0);
}

/// The element whose `id` attribute is `name`.
fn by_id(store: &DocumentStore, name: &str) -> NodeId {
    elements(store)
        .into_iter()
        .find(|n| {
            matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                if e.attributes.get("id") == Some(name))
        })
        .unwrap_or_else(|| panic!("no #{name}"))
}

fn value_of(engine: &StyleEngine, store: &DocumentStore, id: NodeId, property: &str) -> String {
    engine.value(store, id, property).unwrap_or_default()
}

#[test]
fn moved_elements_restyle_in_their_new_place() {
    // A subtree styled under one parent inherits from and matches in the next one
    // (Chromium 158: rgb(0, 0, 255), 700 and normal after the move).
    let mut store = parse_html_document(
        "<div id=p1 style='color: rgb(255, 0, 0)'><span id=c>x<i id=g>y</i></span></div>\
         <div id=p2 class=b style='color: rgb(0, 0, 255)'></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "i { font-style: italic } .b span { font-weight: 700 } .b i { font-style: normal }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let (p1, p2, c, g) = (
        by_id(&store, "p1"),
        by_id(&store, "p2"),
        by_id(&store, "c"),
        by_id(&store, "g"),
    );
    let styles = |engine: &StyleEngine, store: &DocumentStore| {
        [
            value_of(engine, store, c, "color"),
            value_of(engine, store, c, "font-weight"),
            value_of(engine, store, g, "color"),
            value_of(engine, store, g, "font-style"),
        ]
    };
    assert_eq!(
        styles(&engine, &store),
        ["rgb(255, 0, 0)", "400", "rgb(255, 0, 0)", "italic"]
    );
    store.append_child(p2, c).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        styles(&engine, &store),
        ["rgb(0, 0, 255)", "700", "rgb(0, 0, 255)", "normal"]
    );
    // Removed, flushed, then inserted back.
    store.remove_child(p2, c).unwrap();
    engine.flush(&mut store, 0.0);
    store.append_child(p1, c).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        styles(&engine, &store),
        ["rgb(255, 0, 0)", "400", "rgb(255, 0, 0)", "italic"]
    );
}

/// A moved element's ended animation, held at its end, leaves without
/// `animationcancel` (from its after phase) and starts again in the new place.
#[test]
fn moved_elements_restart_ended_animations_silently() {
    let mut store = parse_html_document(
        "<section id=p><div id=a class=go>x</div></section><section id=q></section>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "@keyframes w { from { width: 0px } to { width: 100px } } \
         .go { animation: w 1s linear forwards }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    engine.set_time(2.0);
    engine.flush(&mut store, 0.0);
    let (a, q) = (by_id(&store, "a"), by_id(&store, "q"));
    assert_eq!(value_of(&engine, &store, a, "width"), "100px");
    engine.take_animation_events();
    store.append_child(q, a).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        value_of(&engine, &store, a, "width"),
        "0px",
        "it starts again"
    );
    let events: Vec<(&str, String)> = engine
        .take_animation_events()
        .into_iter()
        .map(|e| (e.kind.event_type(), e.name))
        .collect();
    assert_eq!(events, [("animationstart", "w".to_owned())]);
}

#[test]
fn moved_elements_do_not_transition_from_their_old_style() {
    // Chromium styles a moved element as a new one: nothing transitions from the old
    // parent's inherited color, and a CSS animation starts again.
    let mut store =
        parse_html_document("<section id=p><div id=a>x</div></section><section id=q></section>")
            .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "#a { transition: color 10s linear } #q { color: rgb(200, 0, 0) } \
         @keyframes w { from { width: 0px } to { width: 100px } } \
         .go { animation: w 10s linear }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let (a, q) = (by_id(&store, "a"), by_id(&store, "q"));
    store.append_child(q, a).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, a, "color"), "rgb(200, 0, 0)");
    assert!(!engine.animating(), "no transition from the old color");

    store.set_attribute(a, "class", "go").unwrap();
    engine.flush(&mut store, 0.0);
    engine.set_time(5.0);
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, a, "width"), "50px");
    engine.take_animation_events();
    let p = by_id(&store, "p");
    store.append_child(p, a).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        value_of(&engine, &store, a, "width"),
        "0px",
        "the animation restarts"
    );
    let events: Vec<(&str, String)> = engine
        .take_animation_events()
        .into_iter()
        .map(|e| (e.kind.event_type(), e.name))
        .collect();
    assert_eq!(
        events,
        [
            ("animationcancel", "w".to_owned()),
            ("animationstart", "w".to_owned())
        ]
    );
}

#[test]
fn slotted_node_moved_around_its_former_host_flushes() {
    // The slot assignment of the previous flush made the slotted node its host's
    // ancestor in the flat tree: marking ancestors dirty never ended.
    let mut store = parse_html_document("<div id=h><span id=x>x</span></div>").unwrap();
    let (h, x) = (by_id(&store, "h"), by_id(&store, "x"));
    let root = store.create_document_fragment();
    let slot = store.create_element("slot");
    store.append_child(root, slot).unwrap();
    store.attach_shadow_root(h, root).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, x, "display"), "inline");
    let body = store.body();
    store.append_child(body, x).unwrap();
    store.append_child(x, h).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, x, "display"), "inline");
    assert_eq!(value_of(&engine, &store, h, "display"), "block");
}

#[test]
fn has_invalidation_after_a_node_moves_below_one_it_left() {
    // `p` leaves `s`, then `s` moves into `p`: walking up from `p`'s old place reached
    // `p` again, and the `:has()` invalidation of the removal never ended.
    let css = ".a:has(.b) { text-decoration-line: underline }";
    let mut store = parse_html_document(
        "<div id=r class=a><section id=s><p id=p class=b>x</p></section></div><div id=t></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![css.to_owned()]);
    engine.flush(&mut store, 0.0);
    let (r, s, p, t) = (
        by_id(&store, "r"),
        by_id(&store, "s"),
        by_id(&store, "p"),
        by_id(&store, "t"),
    );
    assert_eq!(
        value_of(&engine, &store, r, "text-decoration-line"),
        "underline"
    );
    store.append_child(t, p).unwrap();
    store.append_child(p, s).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, r, "text-decoration-line"), "none");
    store.set_attribute(t, "class", "a").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        value_of(&engine, &store, t, "text-decoration-line"),
        "underline"
    );
}

#[test]
fn empty_follows_child_text_data() {
    // Chromium 158: `.badge:empty` and `p:empty + i` follow `text.data` between "" and
    // not, and so does `:has(> p:empty)`.
    let css = ".badge { display: inline-block } .badge:empty { display: none } \
               p:empty + i { color: rgb(1, 2, 3) } \
               div:has(> p:empty) { background-color: rgb(4, 5, 6) }";
    let mut store = parse_html_document(
        "<span id=badge class=badge>t</span><div id=d><p id=p>t</p><i id=i>i</i></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![css.to_owned()]);
    engine.flush(&mut store, 0.0);
    let (badge, d, p, i) = (
        by_id(&store, "badge"),
        by_id(&store, "d"),
        by_id(&store, "p"),
        by_id(&store, "i"),
    );
    let badge_text = store.node(badge).unwrap().first_child.unwrap();
    let p_text = store.node(p).unwrap().first_child.unwrap();
    let styles = |engine: &StyleEngine, store: &DocumentStore| {
        [
            value_of(engine, store, badge, "display"),
            value_of(engine, store, i, "color"),
            value_of(engine, store, d, "background-color"),
        ]
    };
    assert_eq!(
        styles(&engine, &store),
        ["inline-block", "rgb(0, 0, 0)", "rgba(0, 0, 0, 0)"]
    );
    store.set_node_value(badge_text, "").unwrap();
    store.set_node_value(p_text, "").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        styles(&engine, &store),
        ["none", "rgb(1, 2, 3)", "rgb(4, 5, 6)"]
    );
    store.set_node_value(badge_text, "z").unwrap();
    store.set_node_value(p_text, "z").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        styles(&engine, &store),
        ["inline-block", "rgb(0, 0, 0)", "rgba(0, 0, 0, 0)"]
    );
    // A child list change that flips `:empty` restyles the later sibling too.
    store.remove_child(p, p_text).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, i, "color"), "rgb(1, 2, 3)");
}

#[test]
fn has_invalidation_under_display_none() {
    // Chromium 158: `.a:has(.b)` follows a `.b` inserted below a `display: none` child.
    let mut store = parse_html_document(
        "<div id=r class=a><div style='display: none'><i id=k></i></div></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        ".a:has(.b) { text-decoration-line: underline }".to_owned()
    ]);
    engine.flush(&mut store, 0.0);
    let (r, k) = (by_id(&store, "r"), by_id(&store, "k"));
    let span = store.create_element("span");
    store.set_attribute(span, "class", "b").unwrap();
    store.append_child(k, span).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(
        value_of(&engine, &store, r, "text-decoration-line"),
        "underline"
    );
    store.remove_child(k, span).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, r, "text-decoration-line"), "none");
}

#[test]
fn shadow_has_survives_author_sheet_changes() {
    // Replacing the document's sheets kept only their own `:has()` flag, so a shadow
    // tree's `:has()` stopped following child list changes.
    let mut store = parse_html_document("<div id=h></div>").unwrap();
    let h = by_id(&store, "h");
    let root = store.create_document_fragment();
    let d = store.create_element("div");
    let b = store.create_element("b");
    store.append_child(d, b).unwrap();
    store.append_child(root, d).unwrap();
    store.attach_shadow_root(h, root).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec!["p { margin: 0 }".to_owned()]);
    engine.set_shadow_sheets(root, vec!["div:has(.x) { color: rgb(1, 2, 3) }".to_owned()]);
    engine.flush(&mut store, 0.0);
    engine.set_author_sheets(vec!["p { margin: 1px }".to_owned()]);
    engine.flush(&mut store, 0.0);
    let x = store.create_element("i");
    store.set_attribute(x, "class", "x").unwrap();
    store.append_child(b, x).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, d, "color"), "rgb(1, 2, 3)");
}

#[test]
fn focus_within_follows_a_moved_focused_element() {
    // The moved subtree holds the focused element; `q` is above its new parent.
    let mut store = parse_html_document(
        "<div id=p><span id=w><b id=f>f</b></span></div><section id=q><div id=q2></div></section>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![":focus-within { margin-left: 3px }".to_owned()]);
    let (p, w, f, q) = (
        by_id(&store, "p"),
        by_id(&store, "w"),
        by_id(&store, "f"),
        by_id(&store, "q"),
    );
    store.set_selector_focus(vec![f]);
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, p, "margin-left"), "3px");
    let q2 = by_id(&store, "q2");
    store.append_child(q2, w).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, p, "margin-left"), "0px");
    assert_eq!(value_of(&engine, &store, q, "margin-left"), "3px");
}

#[test]
fn removed_trees_drop_their_entries_at_the_next_flush() {
    // Script keeps removed trees (VS Code's tests kept 5,000 styled elements), so their
    // nodes aren't freed; their styles, attributes and parsed `style` attributes went
    // only when the nodes did.
    let mut store = parse_html_document(
        "<div id=c><div id=l><p id=p style='margin-left: 4px'>x</p></div></div>\
         <div id=d><i id=i>y</i></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec!["p { color: rgb(255, 0, 0) }".to_owned()]);
    engine.flush(&mut store, 0.0);
    let [body, c, l, p, d, i] = ["", "c", "l", "p", "d", "i"].map(|name| {
        if name.is_empty() {
            store.body()
        } else {
            by_id(&store, name)
        }
    });
    let has_entry = |engine: &StyleEngine, id: NodeId| matches!(engine.nodes.get(id.index()), Some(Some(e)) if e.id == id);
    assert!([c, l, p, d, i].iter().all(|&id| has_entry(&engine, id)));
    // A tree removed from the document.
    store.remove_child(body, d).unwrap();
    // A tree removed from one that left before the flush, which syncs neither.
    store.remove_child(c, l).unwrap();
    store.remove_child(body, c).unwrap();
    engine.flush(&mut store, 0.0);
    assert!(![c, l, p, d, i].iter().any(|&id| has_entry(&engine, id)));
    // Inserted again, they are styled as new.
    store.append_child(body, l).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, p, "color"), "rgb(255, 0, 0)");
    assert_eq!(value_of(&engine, &store, p, "margin-left"), "4px");
}

#[test]
fn unused_rule_nodes_are_collected() {
    // A rule node keeps its declarations; one no style uses waits on the rule tree's
    // free list until a collection, which nothing ran, so a document kept every node it
    // ever matched (VS Code's tests: about 19 MB).
    let mut store = parse_html_document("<div id=a style='width: 1px'></div>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![String::new()]);
    engine.flush(&mut store, 0.0);
    let a = by_id(&store, "a");
    let style_attr = |engine: &StyleEngine| {
        let entry = engine.nodes[a.index()].as_deref().unwrap();
        entry.el.as_deref().unwrap().style_attr.clone().unwrap()
    };
    let first = style_attr(&engine);
    for width in 2..400 {
        store
            .set_attribute(a, "style", &format!("width: {width}px"))
            .unwrap();
        engine.flush(&mut store, 0.0);
    }
    assert_eq!(value_of(&engine, &store, a, "width"), "399px");
    assert!(first.is_unique());
}

#[test]
fn freed_slots_drop_their_animation_sets() {
    let mut store = parse_html_document("<div id=a></div>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "@keyframes w { from { width: 0px } to { width: 100px } } \
         #a { animation: w 10s linear }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let a = by_id(&store, "a");
    let key = |id: NodeId| style::dom::OpaqueNode(id.index() + 1);
    assert!(engine
        .animations
        .sets
        .read()
        .keys()
        .any(|k| k.node == key(a)));
    engine.forget_slots(&[a.index() as u32]);
    assert!(!engine
        .animations
        .sets
        .read()
        .keys()
        .any(|k| k.node == key(a)));
}

#[test]
fn rejects_has_inside_host_as_chromium() {
    // Chromium 158 drops a rule with `:has()` inside `:host()`; Stylo matched it on a
    // full restyle and never invalidated it.
    let mut sheet = super::sheets::CssomSheet::new(
        ":host(:has(.c)) b { font-size: 9px } b { font-size: 20px } \
         @media all { :host(:is(:has(.c))) { color: red } i { color: blue } }",
    );
    assert_eq!(sheet.rule_count(&[]), 2);
    assert_eq!(sheet.rule_count(&[1]), 1);
    assert!(sheet
        .insert_rule(&[], 0, ":host(:has(.c)) { color: red }")
        .is_err());
    assert!(!sheet.set_selector_text(&[0], ":host(:has(.c)) b"));
    assert!(sheet.set_selector_text(&[0], ":host:has(.c) b"));
    assert_eq!(
        sheet.insert_rule(&[], 0, ":host(.c) { color: red }").ok(),
        Some(0)
    );

    let mut store = parse_html_document("<div id=h><span class=c>x</span></div>").unwrap();
    let h = by_id(&store, "h");
    let root = store.create_document_fragment();
    let b = store.create_element("b");
    store.append_child(root, b).unwrap();
    store.attach_shadow_root(h, root).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_shadow_sheets(
        root,
        vec![":host(:has(.c)) b { font-size: 9px } b { font-size: 20px }".to_owned()],
    );
    engine.flush(&mut store, 0.0);
    assert_eq!(value_of(&engine, &store, b, "font-size"), "20px");
}

/// A move in the flush must still invalidate the siblings of the `:has()` anchors it
/// leaves (`.a:has(.b) + .c`, `.x:has(.b) ~ .y .z`), and a plain removal in the same
/// flush keeps its own invalidation (review t295 of f9b4070).
#[test]
fn has_sibling_rules_follow_a_move_out_of_the_anchor() {
    const CSS: &str = ".a:has(.b) + .c { color: rgb(255, 0, 0) }
        .x:has(.b) ~ .y .z { color: rgb(0, 128, 0) }";
    let html = "<div class=a id=a><span class=b id=b></span></div><p class=c></p>\
        <div id=o></div><div class=x><span class=b id=b2></span></div>\
        <div class=y><i class=z></i></div><div id=u><em id=em></em></div><div id=v></div>";
    let by_id = |store: &DocumentStore, id: &str| {
        store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap()
    };
    // A move out of the anchors.
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (o, b, b2) = (by_id(&store, "o"), by_id(&store, "b"), by_id(&store, "b2"));
    store.append_child(o, b).unwrap();
    store.append_child(o, b2).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "moved out of the anchors");
    // A removal next to an unrelated move.
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (a, b, v, em) = (
        by_id(&store, "a"),
        by_id(&store, "b"),
        by_id(&store, "v"),
        by_id(&store, "em"),
    );
    store.remove_child(a, b).unwrap();
    store.append_child(v, em).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "removal with a move");
}

/// A `:has()` inside `:nth-last-child(of)` styles the anchor's earlier siblings, and
/// removals next to a move (under it, beside it, around it) keep their invalidation
/// and end.
#[test]
fn has_rules_follow_moves_through_nth_of_and_moved_parents() {
    const CSS: &str = ".y:nth-last-child(2 of .a:has(.b), .y) { color: rgb(255, 0, 0) }
        .p:has(.q) + .r { color: rgb(0, 0, 255) }";
    let html = "<div><i class=y></i><div class=a><span class=b id=b></span></div></div>\
        <div id=o></div><div class=p id=p><div id=m><span class=q id=q></span></div></div>\
        <p class=r></p><div id=n></div>";
    let by_id = |store: &DocumentStore, id: &str| {
        store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap()
    };
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (o, b) = (by_id(&store, "o"), by_id(&store, "b"));
    store.append_child(o, b).unwrap();
    assert_matches_fresh_with(
        &mut store,
        &mut engine,
        CSS,
        "moved out of an nth-of anchor",
    );
    // `.q` is removed from `#m`, and `#m` itself moves out of the anchor `.p`.
    let (m, q, n) = (by_id(&store, "m"), by_id(&store, "q"), by_id(&store, "n"));
    store.remove_child(m, q).unwrap();
    store.append_child(n, m).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "removal under a moved parent");
    // `#k` moves into its old next sibling `#r`, whose list is reordered: `#r`'s old
    // links lead to `#k`, whose new links lead back to `#r`.
    let html =
        "<div class=p id=p2><i id=k class=q></i><b id=r></b><u id=x></u></div><p class=r></p>";
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (p, k, r, x) = (
        by_id(&store, "p2"),
        by_id(&store, "k"),
        by_id(&store, "r"),
        by_id(&store, "x"),
    );
    store.append_child(r, k).unwrap();
    store.insert_before(p, x, Some(r)).unwrap();
    assert_matches_fresh_with(
        &mut store,
        &mut engine,
        CSS,
        "moved into a reordered sibling",
    );
    // `#r` is removed from `#m`, and `#m`'s parent then moves into the detached `#r`.
    let html = "<div class=p id=p3><div id=a><div id=m><span class=q id=r><b class=q></b></span></div></div></div>\
        <p class=r></p>";
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (a, m, r) = (by_id(&store, "a"), by_id(&store, "m"), by_id(&store, "r"));
    store.remove_child(m, r).unwrap();
    store.append_child(r, a).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "moved into a removed child");
}

/// Moves out of the reach of sibling and descendant `:has()` searches: `:has(+ .b)` on
/// the moved node's previous sibling, `:has(~ .w .b)` on its old ancestor's previous
/// sibling and `:has(.b)` a few levels up.
#[test]
fn has_sibling_searches_follow_a_move() {
    const CSS: &str = ".s:has(+ .b) { color: rgb(255, 0, 0) }
        .t:has(~ .w .b) { color: rgb(0, 128, 0) }
        .d:has(.b) { color: rgb(0, 0, 255) }";
    let html = "<div><i class=s></i><span class=b id=b1></span></div>\
        <div><i class=t></i><p class=w><span><span class=b id=b2></span></span></p></div>\
        <div class=d><div><div><span class=b id=b3></span></div></div></div><div id=o></div>";
    let by_id = |store: &DocumentStore, id: &str| {
        store
            .element_by_id(store.document_node(), id)
            .unwrap()
            .unwrap()
    };
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let o = by_id(&store, "o");
    for id in ["b1", "b2", "b3"] {
        let b = by_id(&store, id);
        store.append_child(o, b).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, CSS, id);
    }
}

/// Stylo drops a rule or declaration it can't parse without a word, so a Gecko-only
/// selector or a misplaced `@namespace` silently loses UA styles. Both profiles' sheets
/// parse here, under the Chromium prefs the test process fixes (a superset of Firefox's
/// for what the sheets use).
#[test]
fn ua_sheet_parses_without_errors() {
    struct Errors(&'static str, std::cell::RefCell<Vec<String>>);
    impl style::error_reporting::ParseErrorReporter for Errors {
        fn report_error(
            &self,
            _url: &style::stylesheets::UrlExtraData,
            location: cssparser::SourceLocation,
            error: style::error_reporting::ContextualParseError,
        ) {
            self.1
                .borrow_mut()
                .push(format!("{}:{}: {error}", self.0, location.line + 1));
        }
    }
    // The engine sets the prefs the sheet's properties depend on.
    let _ = StyleEngine::new(10, 10);
    for (name, css) in [
        ("ua.css", include_str!("ua.css")),
        ("ua-firefox.css", include_str!("ua-firefox.css")),
    ] {
        let errors = Errors(name, Default::default());
        let lock = style::shared_lock::SharedRwLock::new();
        let _ = style::stylesheets::Stylesheet::from_str(
            css,
            super::declarations::url_data(),
            style::stylesheets::Origin::UserAgent,
            style::servo_arc::Arc::new(lock.wrap(style::media_queries::MediaList::empty())),
            lock.clone(),
            None,
            Some(&errors),
            selectors::matching::QuirksMode::NoQuirks,
            style::stylesheets::AllowImportRules::No,
        );
        assert_eq!(errors.1.into_inner(), Vec::<String>::new());
    }
}

/// Computed values of elements found by id, after one flush with no author sheet.
fn values_by_id(html: &str, wanted: &[(&str, &str, &str)]) {
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(Vec::new());
    engine.flush(&mut store, 0.0);
    for (id, prop, value) in wanted {
        let node = elements(&store)
            .into_iter()
            .find(|n| store.attribute(*n, "id").unwrap() == Some(id))
            .unwrap_or_else(|| panic!("no #{id}"));
        assert_eq!(
            engine.value(&store, node, prop).as_deref(),
            Some(*value),
            "{prop} of #{id}"
        );
    }
}

/// `ch`, `ex` and `cap` use the metrics of the face the family resolves to, at the font
/// size truncated to 1/64 px, as Chromium 158 reports them.
#[test]
fn font_relative_units_follow_the_font() {
    values_by_id(
        "<div id=times style='width:10ch;height:10ex'></div>\
         <div id=arial style='font:13.3333px Arial;width:10ch;height:10cap'></div>\
         <div id=sans style='font-family:sans-serif;width:10ch;height:10ex'></div>\
         <div id=cap style='font:20px Arial;width:10cap'></div>\
         <input id=input style='width:20ch'>",
        &[
            ("times", "width", "80px"),
            ("times", "height", "73.4375px"),
            ("arial", "width", "74.1247px"),
            ("sans", "width", "88.9844px"),
            ("cap", "width", "137.598px"),
            ("input", "width", "148.249px"),
        ],
    );
}

/// UA rules Stylo used to drop (a misplaced `@namespace`, Gecko-only selectors) and UA
/// values that differed from Chromium 158.
#[test]
fn ua_sheet_matches_chromium() {
    values_by_id(
        "<svg><svg id=nested></svg><foreignObject id=fo></foreignObject>\
         <text id=text>t</text></svg>\
         <bdo id=bdo dir=rtl>b</bdo><textarea id=textarea dir=auto></textarea>\
         <pre id=pre dir=AUTO></pre><label id=label>l</label><fieldset id=fieldset></fieldset>\
         <ul id=ul><li>a</li></ul><source id=source><ruby id=ruby><rb id=rb>r</rb></ruby>\
         <table id=rules-none rules=none></table><table id=rules-bogus rules=bogus></table>\
         <table id=frame-box frame=box border=2></table><table id=frame-void frame=void border=2></table>\
         <table id=frame-above frame=above></table><table id=frame-bogus frame=bogus></table>",
        &[
            ("nested", "overflow-x", "hidden"),
            ("fo", "overflow-y", "hidden"),
            ("fo", "display", "block"),
            ("text", "display", "block"),
            ("text", "text-wrap-mode", "nowrap"),
            ("bdo", "unicode-bidi", "isolate-override"),
            ("textarea", "unicode-bidi", "plaintext"),
            ("pre", "unicode-bidi", "plaintext"),
            ("label", "cursor", "default"),
            ("fieldset", "unicode-bidi", "normal"),
            ("ul", "counter-reset", "none"),
            ("source", "display", "inline"),
            ("ruby", "unicode-bidi", "normal"),
            ("rb", "text-wrap-mode", "wrap"),
            ("rules-none", "border-collapse", "collapse"),
            ("rules-none", "border-top-style", "hidden"),
            ("rules-bogus", "border-collapse", "separate"),
            ("rules-bogus", "border-top-style", "none"),
            ("frame-box", "border-left-style", "solid"),
            ("frame-box", "border-left-width", "2px"),
            ("frame-void", "border-top-style", "hidden"),
            ("frame-above", "border-top-style", "solid"),
            ("frame-above", "border-bottom-style", "hidden"),
            ("frame-bogus", "border-top-style", "none"),
        ],
    );
}

/// Presentational hints that differed from Chromium 158.
#[test]
fn presentational_hints_match_chromium() {
    values_by_id(
        "<br id=br-all clear=ALL><br id=br-left clear=left>\
         <ul id=ul1 type=1></ul><ol id=ol-disc type=disc></ol><li id=li-a type=a></li>\
         <table id=table-abc border=abc><tr><td id=td-abc>c</td></tr></table>\
         <img id=img-abc border=abc><hr id=hr-abc size=abc>\
         <textarea id=nowrap wrap=off></textarea><marquee id=marquee bgcolor=red></marquee>\
         <div id=editable contenteditable></div><div id=plain contenteditable=plaintext-only></div>\
         <div id=drag draggable=true></div><fieldset><legend id=legend align=right>l</legend></fieldset>\
         <table id=bordercolor bordercolor=red><tr><td id=td-color>c</td></tr></table>\
         <svg><path id=empty-d d='' /><path id=bogus-d d='bogus' />\
         <path id=rel-d d='M0,0 l 5 5 h 3 v-2 Z' /><text id=baseline dominant-baseline=middle \
         white-space=pre>t</text></svg>",
        &[
            ("br-all", "clear", "both"),
            ("br-left", "clear", "left"),
            ("ul1", "list-style-type", "disc"),
            ("ol-disc", "list-style-type", "decimal"),
            ("li-a", "list-style-type", "lower-alpha"),
            ("table-abc", "border-top-style", "outset"),
            ("table-abc", "border-top-width", "1px"),
            ("td-abc", "border-top-style", "inset"),
            ("img-abc", "border-top-style", "solid"),
            ("img-abc", "border-top-width", "0px"),
            ("hr-abc", "border-bottom-width", "0px"),
            ("nowrap", "overflow-wrap", "normal"),
            ("marquee", "background-color", "rgb(255, 0, 0)"),
            ("editable", "overflow-wrap", "break-word"),
            ("plain", "white-space-collapse", "preserve"),
            ("drag", "user-select", "none"),
            ("legend", "justify-self", "right"),
            ("td-color", "border-top-color", "rgb(0, 0, 0)"),
            ("empty-d", "d", "none"),
            ("bogus-d", "d", "none"),
            ("rel-d", "d", "path(\"M 0 0 L 5 5 H 8 V 3 Z\")"),
            ("baseline", "dominant-baseline", "middle"),
            ("baseline", "white-space-collapse", "collapse"),
        ],
    );
}

#[test]
fn finds_containing_blocks_for_absolute_boxes_like_chromium() {
    let mut store = parse_html_document(
        "<div id=plain></div><div id=tf style='transform: translateX(0)'></div>\
         <div id=wc style='will-change: transform'></div><div id=flt style='filter: blur(1px)'></div>\
         <div id=cn style='contain: paint'></div><div id=persp style='perspective: 100px'></div>\
         <div id=sz style='contain: size'></div><div id=wo style='will-change: opacity'></div>\
         <div id=cv style='content-visibility: auto'></div><div id=rot style='rotate: 10deg'></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.flush(&mut store, 0.0);
    let contains = |name: &str| {
        let id = by_id(&store, name);
        engine.contains_absolutes(&store, id)
    };
    for id in ["tf", "wc", "flt", "cn", "persp", "cv", "rot"] {
        assert!(contains(id), "{id}");
    }
    for id in ["plain", "sz", "wo"] {
        assert!(!contains(id), "{id}");
    }
}

/// The Firefox profile's UA sheet, prefs and resolved values, matching Playwright's
/// Firefox 157. The profile is fixed per process, so the test reruns itself alone in a
/// child process that fixes Firefox.
#[test]
fn firefox_profile_styles() {
    const CHILD: &str = "NATIVE_DOM_FIREFOX_PROFILE_TEST";
    if std::env::var_os(CHILD).is_none() {
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "stylo::tests::firefox_profile_styles",
                "--nocapture",
            ])
            .env(CHILD, "1")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        return;
    }
    assert_eq!(
        crate::set_browser_profile(crate::BrowserProfile::Firefox),
        Ok(())
    );
    values_by_id(
        "<p id=p style='font-family: Georgia, Times New Roman'>p <code id=code>c</code>\
         <span id=span>s</span></p>\
         <div id=noselect style='user-select: none'><span id=inner>i</span></div>\
         <input id=input><textarea id=textarea></textarea><button id=button>b</button>\
         <select id=select></select><table><caption id=caption>c</caption></table>",
        &[
            ("span", "font-family", "Georgia, Times New Roman"),
            ("code", "font-family", "monospace"),
            ("code", "font-size", "12px"),
            ("inner", "user-select", "auto"),
            ("input", "border-top-color", "rgb(143, 143, 157)"),
            ("input", "font-family", "sans-serif"),
            ("textarea", "overflow", "visible"),
            ("textarea", "vertical-align", "text-bottom"),
            ("button", "background-color", "rgb(233, 233, 237)"),
            ("button", "padding-left", "4px"),
            ("select", "user-select", "none"),
            ("caption", "text-align", "center"),
        ],
    );
    // Firefox 157 doesn't ship these (the Chromium profile enables them).
    use super::declarations::supports;
    assert!(!supports("(initial-letter: 2)", None));
    assert!(!supports("(corner-shape: round)", None));
    assert!(supports("(text-box-trim: trim-both)", None));
}

#[test]
fn the_same_shadow_sheets_again_restyle_nothing() {
    let mut store = parse_html_document("<div id=host></div>").unwrap();
    let host = elements(&store)
        .into_iter()
        .find(|n| {
            matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                if e.attributes.get("id") == Some("host"))
        })
        .unwrap();
    let root = store.create_document_fragment();
    let inner = store.create_element("p");
    store.append_child(root, inner).unwrap();
    store.attach_shadow_root(host, root).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    let mut sheet = super::sheets::CssomSheet::new("p { height: 4px }");
    engine.set_shadow_stylesheets(root, vec![super::sheet_handle(&sheet)]);
    engine.flush(&mut store, 0.0);
    assert_eq!(
        engine.value(&store, inner, "height").as_deref(),
        Some("4px")
    );
    let restyles = engine.stats.restyles;

    // The runtime gives every root its sheets again after a change it can't see into.
    engine.set_shadow_stylesheets(root, vec![super::sheet_handle(&sheet)]);
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.stats.restyles, restyles);

    // A rule inserted since is a change.
    sheet.insert_rule(&[], 1, "p { width: 5px }").unwrap();
    engine.set_shadow_stylesheets(root, vec![super::sheet_handle(&sheet)]);
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.value(&store, inner, "width").as_deref(), Some("5px"));
    assert!(engine.stats.restyles > restyles);

    // So are other sheets, and none.
    engine.set_shadow_stylesheets(root, Vec::new());
    engine.flush(&mut store, 0.0);
    assert_eq!(
        engine.value(&store, inner, "height").as_deref(),
        Some("auto")
    );
}

#[test]
fn slot_assignment_waits_for_changes_that_can_move_nodes() {
    let mut store =
        parse_html_document("<div id=light class=a></div><div id=host><b slot=x></b></div>")
            .unwrap();
    let (light, host) = (by_id(&store, "light"), by_id(&store, "host"));
    let b = store.node(host).unwrap().first_child.unwrap();
    let root = store.create_document_fragment();
    let slot = store.create_element("slot");
    store.set_attribute(slot, "name", "x").unwrap();
    store.append_child(root, slot).unwrap();
    store.attach_shadow_root(host, root).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.shadow.assigned.get(&b), Some(&slot));
    let assignments = engine.stats.slot_assignments;

    // A class elsewhere, a node appended and removed outside any host: nothing moves.
    store.set_attribute(light, "class", "b").unwrap();
    engine.flush(&mut store, 0.0);
    let extra = store.create_element("i");
    store.append_child(light, extra).unwrap();
    engine.flush(&mut store, 0.0);
    store.remove_child(light, extra).unwrap();
    engine.flush(&mut store, 0.0);
    // Nor does a class on a slotted node.
    store.set_attribute(b, "class", "c").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.stats.slot_assignments, assignments);

    // A host's child's slot attribute, a slot's name, a shadow tree's child list and a
    // host leaving the document each assign again.
    store.set_attribute(b, "slot", "y").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.shadow.assigned.get(&b), None);
    store.set_attribute(slot, "name", "y").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.shadow.assigned.get(&b), Some(&slot));
    let other = store.create_element("slot");
    store.set_attribute(other, "name", "y").unwrap();
    store.insert_before(root, other, Some(slot)).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.shadow.assigned.get(&b), Some(&other));
    let parent = store.node(host).unwrap().parent.unwrap();
    store.remove_child(parent, host).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.shadow.assigned.get(&b), None);
    store.append_child(light, host).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(engine.shadow.assigned.get(&b), Some(&other));
    assert_eq!(engine.stats.slot_assignments, assignments + 5);
}

/// A class, attribute or state change on one child moves the `:nth-child(of S)` index
/// of its siblings, displayed or not, as Chromium restyles them.
#[test]
fn nth_child_of_restyles_siblings_when_an_argument_changes() {
    const CSS: &str = "div:nth-child(odd of .a) { flex-grow: 2 } .h { display: none }
        b:nth-last-child(1 of [data-k]) { order: 3 } u:nth-child(1 of :focus, #f) { order: 4 }";
    let html = "<section><i id=i></i><div class=a id=d></div><div class='a h' id=h></div></section>        <p><b data-k id=b1></b><b id=b2></b></p><p><u id=u1 tabindex=0></u><u id=u2></u></p>";
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (i, d, h) = (by_id(&store, "i"), by_id(&store, "d"), by_id(&store, "h"));
    assert_eq!(engine.value(&store, d, "flex-grow").as_deref(), Some("2"));
    store.set_attribute(i, "class", "a").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "class");
    assert_eq!(engine.value(&store, d, "flex-grow").as_deref(), Some("0"));
    assert_eq!(engine.value(&store, h, "flex-grow").as_deref(), Some("2"));
    let (b1, b2) = (by_id(&store, "b1"), by_id(&store, "b2"));
    store.set_attribute(b2, "data-k", "").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "attribute");
    assert_eq!(engine.value(&store, b1, "order").as_deref(), Some("0"));
    let (u1, u2) = (by_id(&store, "u1"), by_id(&store, "u2"));
    store.set_attribute(u2, "id", "f").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "id");
    assert_eq!(engine.value(&store, u2, "order").as_deref(), Some("4"));
    store.set_selector_focus(vec![u1]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "focus");
    assert_eq!(engine.value(&store, u1, "order").as_deref(), Some("4"));
    assert_eq!(engine.value(&store, u2, "order").as_deref(), Some("0"));
}

/// The same for `class` and `id` in attribute selectors, case-insensitive classes in
/// quirks mode, and a shadow root's children, which Stylo can't flag a parent for.
#[test]
fn nth_child_of_restyles_siblings_in_quirks_mode_and_shadow_roots() {
    const CSS: &str = "em:nth-child(1 of [class~=k]) { order: 5 }
        div:nth-child(odd of .a) { flex-grow: 2 }";
    let html = "<p><em id=e1></em><em class=k id=e2></em></p>        <section><i id=i></i><div class=a id=d></div></section><span id=host></span>";
    for quirks in [false, true] {
        let doctype = if quirks { "" } else { "<!doctype html>" };
        let mut store = parse_html_document(&format!("{doctype}{html}")).unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![CSS.to_owned()]);
        let host = by_id(&store, "host");
        let root = store.create_document_fragment();
        let (si, sd) = (store.create_element("i"), store.create_element("div"));
        store.set_attribute(sd, "class", "a").unwrap();
        store.append_child(root, si).unwrap();
        store.append_child(root, sd).unwrap();
        store.attach_shadow_root(host, root).unwrap();
        engine.set_shadow_sheets(root, vec![CSS.to_owned()]);
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
        let (e1, e2) = (by_id(&store, "e1"), by_id(&store, "e2"));
        store.set_attribute(e1, "class", "k").unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "attribute selector");
        assert_eq!(engine.value(&store, e2, "order").as_deref(), Some("0"));
        let (i, d) = (by_id(&store, "i"), by_id(&store, "d"));
        let class = if quirks { "A" } else { "a" };
        store.set_attribute(i, "class", class).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "class");
        assert_eq!(engine.value(&store, d, "flex-grow").as_deref(), Some("0"));
        assert_eq!(engine.value(&store, sd, "flex-grow").as_deref(), Some("2"));
        store.set_attribute(si, "class", class).unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(
            engine.value(&store, sd, "flex-grow").as_deref(),
            Some("0"),
            "shadow root's children, quirks: {quirks}"
        );
    }
}

/// A tree removed after a child was inserted into it, before any flush styled that
/// child: the removal's `:has()` invalidation still walks the children after it.
#[test]
fn has_removal_walks_past_children_no_flush_styled() {
    const CSS: &str = ".a:has(.b) { text-decoration-line: underline }";
    let html = "<div id=root class=a><span><b id=s><u class=b></u></b></span></div>";
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (root, s) = (by_id(&store, "root"), by_id(&store, "s"));
    assert_eq!(
        engine
            .value(&store, root, "text-decoration-line")
            .as_deref(),
        Some("underline")
    );
    let first = store.node(s).unwrap().first_child;
    let i = store.create_element("i");
    store.insert_before(s, i, first).unwrap();
    let span = store.node(s).unwrap().parent.unwrap();
    store.remove_child(span, s).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "removed");
    assert_eq!(
        engine
            .value(&store, root, "text-decoration-line")
            .as_deref(),
        Some("none")
    );
}

/// The removal's walk reads `:empty` as of the last flush too: the removed `p` gained
/// a child after it left, which no flush synced. Its earlier sibling makes Stylo check
/// whether the removed element matched `p:empty` itself.
#[test]
fn has_removal_reads_empty_as_last_styled() {
    const CSS: &str = "section:has(p:empty) { column-count: 2 }";
    let html = "<section id=s><div id=d><b></b><p id=p></p></div></section>";
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (s, d, p) = (by_id(&store, "s"), by_id(&store, "d"), by_id(&store, "p"));
    assert_eq!(
        engine.value(&store, s, "column-count").as_deref(),
        Some("2")
    );
    let i = store.create_element("i");
    store.append_child(p, i).unwrap();
    store.remove_child(d, p).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "removed");
    assert_eq!(
        engine.value(&store, s, "column-count").as_deref(),
        Some("auto")
    );
}

/// A `:has()` in `:nth-last-child(of)` that starts matching on an element the rule
/// can't style (a `div` among `li`s) moves its siblings' indices.
#[test]
fn has_inside_nth_child_of_restyles_the_counted_siblings() {
    const CSS: &str = "li:nth-last-child(2 of .a:has(> .c), li) { max-width: 5px }";
    let html = "<ul><li id=l1></li><li id=l2></li><div class=a><b id=x></b></div></ul>";
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (l1, l2, x) = (by_id(&store, "l1"), by_id(&store, "l2"), by_id(&store, "x"));
    assert_eq!(
        engine.value(&store, l1, "max-width").as_deref(),
        Some("5px")
    );
    store.set_attribute(x, "class", "c").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "class");
    assert_eq!(
        engine.value(&store, l1, "max-width").as_deref(),
        Some("none")
    );
    assert_eq!(
        engine.value(&store, l2, "max-width").as_deref(),
        Some("5px")
    );
    store.set_attribute(x, "class", "").unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "class removed");
    assert_eq!(
        engine.value(&store, l1, "max-width").as_deref(),
        Some("5px")
    );
}

/// A removal's old siblings skip the nodes that moved to another parent in the same
/// flush: `#d1` is only reordered within `#root`, so its removal walks its old links,
/// whose next sibling `#d6` has since moved under `#l3`. Stylo's sibling walk from
/// `#d1` asserted that `#d6` shared its parent.
#[test]
fn has_removal_skips_old_siblings_that_moved() {
    const CSS: &str = ".b:has(+ .a) ~ * { margin-top: 5px }";
    let html = "<div id=root><div class=b></div><div class=a id=d1><p id=l3>\
        <span id=s4></span></p></div><div id=d6></div><div id=last></div></div>";
    let mut store = parse_html_document(html).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let ids = ["d1", "d6", "last"].map(|id| by_id(&store, id));
    for id in ids {
        assert_eq!(
            engine.value(&store, id, "margin-top").as_deref(),
            Some("5px")
        );
    }
    let (root, l3, s4) = (
        by_id(&store, "root"),
        by_id(&store, "l3"),
        by_id(&store, "s4"),
    );
    store.append_child(root, ids[0]).unwrap();
    store.insert_before(l3, ids[1], Some(s4)).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "reordered with a move");
    for id in ids {
        assert_eq!(
            engine.value(&store, id, "margin-top").as_deref(),
            Some("0px")
        );
    }
}

/// The same with the moved sibling right after the anchor `.b`, whose old links the
/// search walks forward from, and with two adjacent siblings of `#d1` moving: the old
/// links skip every one of them.
#[test]
fn has_removal_skips_earlier_and_adjacent_old_siblings_that_moved() {
    const CSS: &str = ".b:has(~ .a) ~ * { margin-top: 5px }";
    let html = "<div id=root><div class=b id=b></div><div id=m1></div><div class=a id=d1>\
        <p id=l3><span id=s4></span></p></div><div id=m2></div><div id=m3></div>\
        <div id=last></div></div>";
    for moved in [&["m1"][..], &["m2", "m3"]] {
        let mut store = parse_html_document(html).unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![CSS.to_owned()]);
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
        let [root, d1, l3] = ["root", "d1", "l3"].map(|id| by_id(&store, id));
        store.append_child(root, d1).unwrap();
        for id in moved {
            let id = by_id(&store, id);
            store.append_child(l3, id).unwrap();
        }
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "reordered with moves");
    }
}

/// A removal's old links skip a sibling freed before the flush and reach the one past
/// it: the `.x` that `.p:has(~ .x)` found leaves, and its old previous sibling was
/// freed.
#[test]
fn has_removal_skips_freed_old_siblings() {
    const CSS: &str = ".p:has(~ .x) { margin-top: 5px }";
    let html = "<div id=root><div class=p id=p></div><i id=f></i><div class=x id=x></div>\
        <div id=n></div></div>";
    let mut store = parse_html_document(html).unwrap();
    store.enable_node_freeing();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let [root, p, f, x] = ["root", "p", "f", "x"].map(|id| by_id(&store, id));
    assert_eq!(
        engine.value(&store, p, "margin-top").as_deref(),
        Some("5px")
    );
    store.pin_for_test(x);
    store.remove_child(root, f).unwrap();
    store.remove_child(root, x).unwrap();
    store.reclaim_detached();
    assert!(store.node(f).is_err());
    assert!(store.node(x).is_ok());
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "removed");
    assert_eq!(
        engine.value(&store, p, "margin-top").as_deref(),
        Some("0px")
    );
}

#[test]
fn an_edited_author_rule_keeps_shadow_sheets_animating() {
    let mut store = parse_html_document("<div id=host></div>").unwrap();
    let host = store.elements_by_id("host")[0];
    let root = store.create_document_fragment();
    store.attach_shadow_root(host, root).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    let author = super::sheets::CssomSheet::new("div { color: red }");
    engine.set_author_stylesheets(vec![super::sheet_handle(&author)], 0);
    let shadow = super::sheets::CssomSheet::new(":host { transition: color 1s }");
    engine.set_shadow_stylesheets(root, vec![super::sheet_handle(&shadow)]);
    engine.flush(&mut store, 0.0);
    assert!(engine.may_animate());

    // A rule's declarations edited in place, as `rule.style.color = ...` does.
    author.state().note_declarations(0);
    engine.set_author_stylesheets(Vec::new(), 1);
    engine.flush(&mut store, 0.0);
    assert!(
        engine.may_animate(),
        "the shadow root's sheet still animates"
    );
}

#[test]
fn svg_lengths_serialize_math_functions_simplified() {
    use super::declarations::serialize_svg_length;
    for (text, expected) in [
        ("calc(10px + 5px)", Some("calc(15px)")),
        ("CALC(1px + 2px)", Some("calc(3px)")),
        ("calc(2 * 3)", Some("calc(6)")),
        ("calc(1em + 5px)", Some("calc(1em + 5px)")),
        ("calc(50% + 5px)", Some("calc(50% + 5px)")),
        (" calc(1px) ", Some("calc(1px)")),
        ("calc(10px + 5)", None),
        ("calc(1px) x", None),
        ("abc", None),
    ] {
        assert_eq!(serialize_svg_length(text).as_deref(), expected, "{text:?}");
    }
}

/// A replacing transition gets its own ID, as does one started in the flush after
/// finish(), so the runtime never hands back the old transition's object. The flush
/// that creates a replacement also settles the old one (cancels or drops it) and
/// forgets its ID before any listing.
#[test]
fn gives_each_replacing_transition_a_new_id() {
    let mut store =
        parse_html_document("<div id=a style='width: 0px; transition: width 1s linear'></div>")
            .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.flush(&mut store, 0.0);
    let a = by_id(&store, "a");
    let set_width = |store: &mut DocumentStore, width: u32| {
        store
            .set_attribute(
                a,
                "style",
                &format!("width: {width}px; transition: width 1s linear"),
            )
            .unwrap();
    };
    let list = |engine: &mut StyleEngine, store: &DocumentStore| {
        engine
            .css_animations(store, |_| false)
            .into_iter()
            .filter(|item| item.transition)
            .map(|item| (item.transition_id, item.created, item.state))
            .collect::<Vec<_>>()
    };
    set_width(&mut store, 100);
    engine.flush(&mut store, 0.0);
    let first = list(&mut engine, &store);
    assert_eq!(first.len(), 1);
    let first = first[0].0;

    // Replaced while running: one listed transition, under a new ID, and it stays.
    engine.set_time(0.5);
    set_width(&mut store, 200);
    engine.flush(&mut store, 0.0);
    let second = list(&mut engine, &store);
    assert_eq!(second.len(), 1);
    assert_ne!(second[0].0, first);
    assert_eq!(list(&mut engine, &store), second);
    let second = second[0].0;

    // finish() and a new transition before the next listing.
    assert!(engine.control_css_animation(
        &store,
        a,
        None,
        Some(0.5),
        "width",
        CssAnimationControl::Finish
    ));
    assert_eq!(
        list(&mut engine, &store),
        [(second, 0.5, CssAnimationState::Finished)]
    );
    set_width(&mut store, 10);
    engine.flush(&mut store, 0.0);
    let third = list(&mut engine, &store);
    assert_eq!(third.len(), 1);
    assert!(third[0].0 != first && third[0].0 != second);
    assert_eq!(third[0].2, CssAnimationState::Running);
    assert_eq!(list(&mut engine, &store), third);
}

/// Type selectors match the name as created outside HTML documents, and `:nth-of-type()`
/// counts <Item> and <item> apart (Chromium). The HTML document side is tested in the
/// runtime (`runtime-query.test.ts`).
#[test]
fn type_selectors_match_created_names_in_xml_documents() {
    use crate::node::ElementNamespace;
    let mut store = parse_html_document("<div></div>").unwrap();
    store.is_html_document = false;
    let host = elements(&store)
        .into_iter()
        .find(|id| store.is_element_named(*id, "div"))
        .unwrap();
    let create = |store: &mut DocumentStore, name: &str, namespace: ElementNamespace| {
        let id = store.create_element(name);
        if namespace != ElementNamespace::Html {
            store.set_element_namespace(id, namespace).unwrap();
        }
        store.set_element_name(id, name);
        store.append_child(host, id).unwrap();
        id
    };
    let upper = create(&mut store, "Item", ElementNamespace::Html);
    let lower = create(&mut store, "item", ElementNamespace::Html);
    let svg = create(&mut store, "svg", ElementNamespace::Svg);
    let camel = create(&mut store, "linearGradient", ElementNamespace::Svg);
    let flat = create(&mut store, "lineargradient", ElementNamespace::Svg);
    let foreign = create(&mut store, "foreignObject", ElementNamespace::Svg);
    for id in [camel, flat, foreign] {
        store.remove_child(host, id).unwrap();
        store.append_child(svg, id).unwrap();
    }
    store.set_attribute(foreign, "width", "10").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![
        "Item { margin-top: 1px } item { margin-right: 1px } item:nth-of-type(1) { padding-top: 1px }\
         linearGradient { margin-bottom: 1px } lineargradient { margin-left: 1px }\
         svg > linearGradient { padding-bottom: 1px }"
            .to_owned(),
    ]);
    engine.flush(&mut store, 0.0);
    let set = |store: &DocumentStore, engine: &mut StyleEngine, id| {
        [
            "margin-top",
            "margin-right",
            "margin-bottom",
            "margin-left",
            "padding-top",
            "padding-bottom",
        ]
        .into_iter()
        .filter(|property| engine.value(store, id, property).as_deref() == Some("1px"))
        .collect::<Vec<_>>()
    };
    assert_eq!(set(&store, &mut engine, upper), ["margin-top"]);
    assert_eq!(
        set(&store, &mut engine, lower),
        ["margin-right", "padding-top"]
    );
    assert_eq!(
        set(&store, &mut engine, camel),
        ["margin-bottom", "padding-bottom"]
    );
    assert_eq!(set(&store, &mut engine, flat), ["margin-left"]);
    // Presentational hints go by the stored name, the UA sheet by the created one.
    assert_eq!(
        engine.value(&store, foreign, "width").as_deref(),
        Some("10px")
    );
    assert_eq!(
        engine.value(&store, foreign, "display").as_deref(),
        Some("block")
    );
}

/// The restyle hint a sync left on `id`, before the traversal consumes it.
fn pending_hint(
    engine: &StyleEngine,
    id: NodeId,
) -> style::invalidation::element::restyle_hints::RestyleHint {
    engine
        .sty(id)
        .and_then(|sty| sty.element_data().map(|data| data.hint))
        .unwrap_or_default()
}

/// Syncs `parent`'s child list as a flush would, and returns which of `ids` it left to
/// restyle.
fn restyled_by_child_list(
    engine: &mut StyleEngine,
    store: &DocumentStore,
    parent: NodeId,
    ids: &[NodeId],
) -> Vec<NodeId> {
    engine.sync_subtree(store, parent, &[]);
    ids.iter()
        .copied()
        .filter(|&id| !pending_hint(engine, id).is_empty())
        .collect()
}

/// A child-list change under `:first-child`, `:last-child` and `:only-child` rules
/// restyles only the old and new first and last element children, as Gecko's
/// `RestyleManager` does, not the parent's whole subtree (t913).
#[test]
fn edge_child_rules_restyle_only_the_changed_edges() {
    const CSS: &str = "li:first-child { order: 1 } li:last-child { order: 2 }
        li:only-child { order: 3 } li:first-child b { flex-grow: 4 }";
    let mut store = parse_html_document("<ul id=u><li id=a><b id=ab></b></li></ul>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (u, a, ab) = (by_id(&store, "u"), by_id(&store, "a"), by_id(&store, "ab"));
    let order =
        |engine: &StyleEngine, store: &DocumentStore, id| engine.value(store, id, "order").unwrap();
    assert_eq!(order(&engine, &store, a), "3");

    // Appends restyle only the old last child.
    let b = store.create_element("li");
    store.append_child(u, b).unwrap();
    assert_eq!(restyled_by_child_list(&mut engine, &store, u, &[u, a]), [a]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "append");
    assert_eq!(
        (order(&engine, &store, a), order(&engine, &store, b)),
        ("1".into(), "2".into())
    );
    let c = store.create_element("li");
    store.append_child(u, c).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, u, &[u, a, b]),
        [b]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "second append");
    assert_eq!(order(&engine, &store, b), "0");

    // A text child changes no edge.
    let text = store.create_text("t");
    store.insert_before(u, text, Some(a)).unwrap();
    assert!(restyled_by_child_list(&mut engine, &store, u, &[u, a, b, c]).is_empty());
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "text");

    // A prepend restyles the old first child's subtree; a middle insert nothing.
    let z = store.create_element("li");
    store.insert_before(u, z, Some(a)).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, u, &[u, a, b, c]),
        [a]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "prepend");
    assert_eq!(order(&engine, &store, a), "0");
    assert_eq!(engine.value(&store, ab, "flex-grow").as_deref(), Some("0"));
    let m = store.create_element("li");
    store.insert_before(u, m, Some(b)).unwrap();
    assert!(restyled_by_child_list(&mut engine, &store, u, &[u, z, a, b, c]).is_empty());
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "middle insert");

    // Removals restyle the new edge.
    store.remove_child(u, z).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, u, &[u, a, m, b, c]),
        [a]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "remove first");
    assert_eq!(engine.value(&store, ab, "flex-grow").as_deref(), Some("4"));
    store.remove_child(u, c).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, u, &[u, a, m, b]),
        [b]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "remove last");
    assert_eq!(order(&engine, &store, b), "2");

    // A move within the list restyles the old and new edges it touches.
    store.insert_before(u, b, Some(a)).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, u, &[u, a, m, b]),
        [a, m, b]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "move last to first");
    assert_eq!(
        [b, a, m].map(|id| order(&engine, &store, id)),
        ["1", "0", "2"]
    );

    // Down to one child, which becomes the only child.
    store.remove_child(u, b).unwrap();
    store.remove_child(u, m).unwrap();
    assert_eq!(restyled_by_child_list(&mut engine, &store, u, &[u, a]), [a]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "only child");
    assert_eq!(order(&engine, &store, a), "3");
}

/// Sibling combinators and `:nth-child()` restyle the children after the first changed
/// position, so an append restyles no existing child; `:nth-last-child()` and `:empty`
/// keep restyling the whole container.
#[test]
fn sibling_position_rules_restyle_later_children_or_the_container() {
    const CSS: &str = "p + p { order: 5 } p:nth-child(2) { flex-grow: 6 }
        i:nth-last-child(2) { order: 7 } ol:empty { order: 9 } ol > :first-child { order: 1 }";
    let mut store = parse_html_document(
        "<div id=d><p id=a></p><p id=b></p></div><nav id=n><i id=x></i><i id=y></i></nav>\
         <ol id=o><li id=l></li></ol>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (d, a, b) = (by_id(&store, "d"), by_id(&store, "a"), by_id(&store, "b"));

    let c = store.create_element("p");
    store.append_child(d, c).unwrap();
    assert!(restyled_by_child_list(&mut engine, &store, d, &[d, a, b]).is_empty());
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "append");
    assert_eq!(engine.value(&store, c, "order").as_deref(), Some("5"));

    let t = store.create_element("p");
    store.insert_before(d, t, Some(b)).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, d, &[d, a, b, c]),
        [b, c]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "insert");
    assert_eq!(engine.value(&store, b, "flex-grow").as_deref(), Some("0"));
    assert_eq!(engine.value(&store, t, "flex-grow").as_deref(), Some("6"));

    store.remove_child(d, a).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, d, &[d, t, b, c]),
        [t, b, c]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "remove");
    assert_eq!(engine.value(&store, t, "order").as_deref(), Some("0"));
    assert_eq!(engine.value(&store, b, "flex-grow").as_deref(), Some("6"));

    // `:nth-last-child()`: an append moves every earlier child's index from the end.
    let (n, x, y) = (by_id(&store, "n"), by_id(&store, "x"), by_id(&store, "y"));
    let z = store.create_element("i");
    store.append_child(n, z).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, n, &[n, x, y]),
        [n]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "nth-last append");
    assert_eq!(engine.value(&store, y, "order").as_deref(), Some("7"));
    assert_eq!(engine.value(&store, x, "order").as_deref(), Some("0"));

    // `:empty` flipping through the child list restyles the container.
    let (o, l) = (by_id(&store, "o"), by_id(&store, "l"));
    store.remove_child(o, l).unwrap();
    assert_eq!(restyled_by_child_list(&mut engine, &store, o, &[o]), [o]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "empty");
    assert_eq!(engine.value(&store, o, "order").as_deref(), Some("9"));
    store.append_child(o, l).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "not empty");
    assert_eq!(engine.value(&store, o, "order").as_deref(), Some("0"));
    assert_eq!(engine.value(&store, l, "order").as_deref(), Some("1"));
}

/// `:has()` over edge children follows child-list changes.
#[test]
fn has_over_edge_children_follows_child_list_changes() {
    const CSS: &str =
        "ul:has(> li:first-child.k) { order: 7 } ul:has(> :only-child) { flex-grow: 2 }
        section:has(li:last-child.k) { order: 8 } li:first-child + li { order: 3 }";
    let mut store = parse_html_document(
        "<section id=s><ul id=u><li id=a></li><li id=b class=k></li></ul></section>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (s, u, a, b) = (
        by_id(&store, "s"),
        by_id(&store, "u"),
        by_id(&store, "a"),
        by_id(&store, "b"),
    );
    let value =
        |engine: &StyleEngine, store: &DocumentStore, id, p| engine.value(store, id, p).unwrap();
    assert_eq!(value(&engine, &store, s, "order"), "8");
    assert_eq!(value(&engine, &store, b, "order"), "3");

    store.remove_child(u, a).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "remove first");
    assert_eq!(value(&engine, &store, u, "order"), "7");
    assert_eq!(value(&engine, &store, u, "flex-grow"), "2");
    assert_eq!(value(&engine, &store, b, "order"), "0");

    let c = store.create_element("li");
    store.append_child(u, c).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "append");
    assert_eq!(value(&engine, &store, u, "flex-grow"), "0");
    assert_eq!(value(&engine, &store, s, "order"), "0");
    assert_eq!(value(&engine, &store, c, "order"), "3");

    store.insert_before(u, c, Some(b)).unwrap();
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "move");
    assert_eq!(value(&engine, &store, u, "order"), "0");
    assert_eq!(value(&engine, &store, s, "order"), "8");
    assert_eq!(value(&engine, &store, b, "order"), "3");
}

/// A container a `:has()` anchors still restyles as a whole when its children change:
/// Stylo's insertion invalidation misses a type-only compound before a sibling
/// (WPT `has-non-identifying-compound-insertion.html`).
#[test]
fn has_anchor_restyles_for_a_type_only_compound_insertion() {
    const CSS: &str = "#s:has(div + .a) { order: 1 } #t:has(:not(.x) + .a) { order: 2 }";
    let mut store = parse_html_document(
        "<div id=s><span class=a></span></div><div id=t><span class='a x'></span></div>",
    )
    .unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    for (id, order) in [("s", "1"), ("t", "2")] {
        let anchor = by_id(&store, id);
        let first = store.node(anchor).unwrap().first_child;
        let div = store.create_element("div");
        store.insert_before(anchor, div, first).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "insert");
        assert_eq!(
            engine.value(&store, anchor, "order").as_deref(),
            Some(order)
        );
        store.remove_child(anchor, div).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "remove");
        assert_eq!(engine.value(&store, anchor, "order").as_deref(), Some("0"));
    }
}

/// `:empty + b` and `:empty ~ b` among a shadow root's children follow an earlier
/// sibling's emptiness. Stylo keeps no selector flags for a parent that isn't an
/// element, so the later siblings were left with their old styles (t914).
#[test]
fn empty_sibling_rules_restyle_shadow_root_children() {
    let mut store = parse_html_document("<div id=host></div>").unwrap();
    let host = by_id(&store, "host");
    let root = store.create_document_fragment();
    let p = store.create_element("p");
    let i = store.create_element("i");
    let b = store.create_element("b");
    let x = store.create_text("x");
    store.append_child(i, x).unwrap();
    for c in [p, i, b] {
        store.append_child(root, c).unwrap();
    }
    store.attach_shadow_root(host, root).unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_shadow_sheets(
        root,
        vec![":empty + * { order: 1 } :empty ~ b { flex-grow: 2 }".to_owned()],
    );
    engine.flush(&mut store, 0.0);
    let values = |engine: &StyleEngine, store: &DocumentStore| {
        [(i, "order"), (b, "order"), (b, "flex-grow")]
            .map(|(id, prop)| engine.value(store, id, prop).unwrap_or_default())
    };
    // Values from Chromium 159.
    assert_eq!(values(&engine, &store), ["1", "0", "2"]);
    let text = store.create_text("t");
    store.append_child(p, text).unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(values(&engine, &store), ["0", "0", "0"], "p gets text");
    store.set_node_value(text, "").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(values(&engine, &store), ["1", "0", "2"], "p's text emptied");
    store.set_node_value(text, "t").unwrap();
    engine.flush(&mut store, 0.0);
    assert_eq!(values(&engine, &store), ["0", "0", "0"], "p's text filled");
}

/// A child-list change next to a child that anchors a `:has()` restyles the whole
/// container: Stylo's insertion invalidation misses the type-only `div` compound for an
/// anchor before the change, and the anchor's later siblings can depend on it (t914).
#[test]
fn sibling_has_anchor_restyles_for_a_type_only_compound_insertion() {
    const CSS: &str = ".x:has(~ div + .a) { order: 1 } .y:has(+ div + .a) { order: 2 }
        .z:has(~ div ~ .a) { order: 3 } .x:has(~ div + .a) ~ .w { order: 4 }";
    // Values from Chromium 159: the anchor, then `.w`, after the insert.
    for (class, anchor, w) in [("x", "1", "4"), ("y", "2", "0"), ("z", "3", "0")] {
        let html = format!(
            "<div id=p><i id=s class={class}></i><span class=a></span><u id=w class=w></u></div>"
        );
        let mut store = parse_html_document(&html).unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![CSS.to_owned()]);
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
        let (p, s, u) = (by_id(&store, "p"), by_id(&store, "s"), by_id(&store, "w"));
        let order = |engine: &StyleEngine, store: &DocumentStore| {
            [s, u].map(|id| engine.value(store, id, "order").unwrap_or_default())
        };
        let div = store.create_element("div");
        let a = store.node(s).unwrap().next_sibling;
        store.insert_before(p, div, a).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "insert");
        assert_eq!(order(&engine, &store), [anchor, w], "{class}: insert");
        store.remove_child(p, div).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, CSS, "remove");
        assert_eq!(order(&engine, &store), ["0", "0"], "{class}: remove");
    }
}

/// Parsed items that anchor a descendant `:has()` keep the narrower restyle: an append
/// under `li:first-child` restyles only the old last item.
#[test]
fn descendant_has_anchors_keep_the_narrow_child_list_restyle() {
    const CSS: &str = "li:first-child { order: 1 } li:has(img) { order: 2 }";
    let mut store =
        parse_html_document("<ul id=u><li id=a><img></li><li id=b><img></li></ul>").unwrap();
    let mut engine = StyleEngine::new(1024, 768);
    engine.set_author_sheets(vec![CSS.to_owned()]);
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "initial");
    let (u, a, b) = (by_id(&store, "u"), by_id(&store, "a"), by_id(&store, "b"));
    let c = store.create_element("li");
    store.append_child(u, c).unwrap();
    assert_eq!(
        restyled_by_child_list(&mut engine, &store, u, &[u, a, b]),
        [b]
    );
    assert_matches_fresh_with(&mut store, &mut engine, CSS, "append");
}
