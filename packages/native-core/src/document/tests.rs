use super::{
    BoundaryPoint, DocumentStore, DOCUMENT_POSITION_CONTAINED_BY, DOCUMENT_POSITION_FOLLOWING,
    DOCUMENT_POSITION_PRECEDING,
};

#[test]
fn append_child_links_parent_and_siblings() {
    let mut store = DocumentStore::new();
    let first = store.create_element("section");
    let second = store.create_text("hello");

    store.append_child(store.body(), first).unwrap();
    store.append_child(store.body(), second).unwrap();

    assert_eq!(store.children(store.body()).unwrap(), vec![first, second]);
    assert_eq!(store.node(first).unwrap().parent, Some(store.body()));
    assert_eq!(store.node(first).unwrap().next_sibling, Some(second));
    assert_eq!(store.node(second).unwrap().previous_sibling, Some(first));
}

#[test]
fn append_child_moves_existing_child() {
    let mut store = DocumentStore::new();
    let first_parent = store.create_element("div");
    let second_parent = store.create_element("main");
    let child = store.create_element("span");

    store.append_child(store.body(), first_parent).unwrap();
    store.append_child(store.body(), second_parent).unwrap();
    store.append_child(first_parent, child).unwrap();
    store.append_child(second_parent, child).unwrap();

    assert_eq!(store.children(first_parent).unwrap(), Vec::new());
    assert_eq!(store.children(second_parent).unwrap(), vec![child]);
    assert_eq!(store.node(child).unwrap().parent, Some(second_parent));
}

#[test]
fn appends_children_in_one_native_operation() {
    let mut store = DocumentStore::new();
    let list = store.create_element("ul");
    let first = store.create_element("li");
    let second = store.create_element("li");
    let third = store.create_element("li");

    store.append_child(store.body(), list).unwrap();
    store.append_child(store.body(), third).unwrap();
    assert!(store
        .append_children(list, &[first, second, third])
        .unwrap());

    assert_eq!(store.children(store.body()).unwrap(), vec![list]);
    assert_eq!(store.children(list).unwrap(), vec![first, second, third]);
    assert_eq!(store.node(first).unwrap().previous_sibling, None);
    assert_eq!(store.node(first).unwrap().next_sibling, Some(second));
    assert_eq!(store.node(second).unwrap().previous_sibling, Some(first));
    assert_eq!(store.node(second).unwrap().next_sibling, Some(third));
    assert_eq!(store.node(third).unwrap().previous_sibling, Some(second));
    assert_eq!(store.node(third).unwrap().next_sibling, None);
}

#[test]
fn appends_child_with_element_init_in_one_native_operation() {
    let mut store = DocumentStore::new();
    let list = store.create_element("ul");
    let item = store.create_element("li");
    store.append_child(store.body(), list).unwrap();

    store
        .append_child_with_element_init(
            list,
            item,
            [("class", "item selected"), ("data-index", "1")],
            Some("Row 1"),
        )
        .unwrap();

    assert_eq!(store.children(list).unwrap(), vec![item]);
    assert_eq!(
        store.get_attribute(item, "class").unwrap().as_deref(),
        Some("item selected")
    );
    assert_eq!(
        store.get_attribute(item, "data-index").unwrap().as_deref(),
        Some("1")
    );
    assert_eq!(crate::text_content(&store, item).unwrap(), "Row 1");
    assert_eq!(store.indexed_elements_by_class("selected"), &[item]);
}

#[test]
fn returns_class_name_matches_in_document_order_after_insert_before() {
    let mut store = DocumentStore::new();
    let parent = store.create_element("main");
    let second = store.create_element("input");
    let first = store.create_element("input");
    let body = store.body();
    store
        .set_attribute(second, "class", "field target")
        .unwrap();
    store.set_attribute(first, "class", "field target").unwrap();
    store.append_child(body, parent).unwrap();
    store.append_child(parent, second).unwrap();
    store.insert_before(parent, first, Some(second)).unwrap();

    assert_eq!(
        store.elements_by_class_name(body, "target").unwrap(),
        vec![first, second]
    );
    assert_eq!(
        store.elements_by_class_name(body, "field target").unwrap(),
        vec![first, second]
    );
}

#[test]
fn appends_text_child_in_one_native_operation() {
    let mut store = DocumentStore::new();
    let paragraph = store.create_element("p");
    store.append_child(store.body(), paragraph).unwrap();

    let text = store.append_text_child(paragraph, "Hello").unwrap();

    assert_eq!(store.children(paragraph).unwrap(), vec![text]);
    assert_eq!(store.node(text).unwrap().parent, Some(paragraph));
    assert_eq!(crate::text_content(&store, paragraph).unwrap(), "Hello");
}

#[test]
fn returns_nodes_in_document_order_from_root() {
    let mut store = DocumentStore::new();
    let main = store.create_element("main");
    let first = store.create_element("p");
    let text = store.create_text("A");
    let second = store.create_element("span");
    store.append_child(store.body(), main).unwrap();
    store.append_child(main, first).unwrap();
    store.append_child(first, text).unwrap();
    store.append_child(main, second).unwrap();

    assert_eq!(
        store.document_order(main).unwrap(),
        vec![main, first, text, second]
    );
}

#[test]
fn returns_filter_scoped_nodes_in_document_order() {
    let mut store = DocumentStore::new();
    let main = store.create_element("main");
    let first = store.create_element("p");
    let text = store.create_text("A");
    let comment = store.create_comment("note");
    let second = store.create_element("span");
    store.append_child(store.body(), main).unwrap();
    store.append_child(main, first).unwrap();
    store.append_child(first, text).unwrap();
    store.append_child(main, comment).unwrap();
    store.append_child(main, second).unwrap();

    assert_eq!(
        store.document_order_by_filter(main, 0x1).unwrap(),
        vec![main, first, second]
    );
    assert_eq!(
        store.document_order_by_filter(main, 0x4 | 0x80).unwrap(),
        vec![main, text, comment]
    );
}

#[test]
fn only_html_elements_are_forms_options_and_labels() {
    use crate::node::ElementNamespace;
    // Chromium checks IsA<HTMLFormElement>, IsA<HTMLOptionElement> and so on, so
    // createElementNS(svgNS, "form") is an ordinary element, walked through like a div.
    let mut store = DocumentStore::new();
    let svg = |store: &mut DocumentStore, name: &str| {
        let id = store.create_element(name);
        store
            .set_element_namespace(id, ElementNamespace::Svg)
            .unwrap();
        id
    };

    // A select's options: an SVG option isn't one, and SVG optgroups, selects and datalists
    // don't stop the walk.
    let select = store.create_element("select");
    let svg_option = svg(&mut store, "option");
    let option = store.create_element("option");
    let svg_optgroup = svg(&mut store, "optgroup");
    let optgroup = store.create_element("optgroup");
    let grouped = store.create_element("option");
    let svg_select = svg(&mut store, "select");
    let in_svg_select = store.create_element("option");
    for child in [svg_option, option, svg_optgroup, svg_select] {
        store.append_child(select, child).unwrap();
    }
    store.append_child(svg_optgroup, optgroup).unwrap();
    store.append_child(optgroup, grouped).unwrap();
    store.append_child(svg_select, in_svg_select).unwrap();
    assert_eq!(
        store.option_element_ids(select).unwrap(),
        vec![option, grouped, in_svg_select]
    );
    let datalist = store.create_element("datalist");
    let svg_option = svg(&mut store, "option");
    store.append_child(datalist, svg_option).unwrap();
    assert!(store.option_element_ids(datalist).unwrap().is_empty());
    // An SVG select's descendants are the descendant-option list, not a select's.
    assert_eq!(
        store.option_element_ids(svg_select).unwrap(),
        vec![in_svg_select]
    );

    // A control below an SVG form below an HTML form belongs to the HTML form.
    let form = store.create_element("form");
    let svg_form = svg(&mut store, "form");
    let input = store.create_element("input");
    store.set_attribute(input, "name", "inner").unwrap();
    store.append_child(store.body(), form).unwrap();
    store.append_child(form, svg_form).unwrap();
    assert_eq!(
        store
            .inserted_form_control_names(svg_form, &[input])
            .unwrap(),
        Some((vec![form], vec![(input, "inner".to_owned())]))
    );
    store.append_child(svg_form, input).unwrap();
    assert_eq!(store.form_control_ids(form).unwrap(), vec![input]);
    // Inserting the SVG form itself adds its controls to the HTML form.
    store.remove_child(form, svg_form).unwrap();
    assert_eq!(
        store
            .inserted_form_control_names(form, &[svg_form])
            .unwrap(),
        Some((vec![form], vec![(input, "inner".to_owned())]))
    );
    assert!(store.form_control_ids(svg_form).is_err());
    let lone = svg(&mut store, "form");
    store.append_child(store.body(), lone).unwrap();
    let below_lone = store.create_element("input");
    assert_eq!(
        store
            .inserted_form_control_names(lone, &[below_lone])
            .unwrap(),
        None
    );
    // Window named properties sync HTML forms only.
    let body = store.body();
    assert!(store
        .inserted_nodes(body, Some(lone), Some(lone))
        .unwrap()
        .is_none());

    // An SVG label labels nothing.
    let control = store.create_element("input");
    store.set_attribute(control, "id", "c").unwrap();
    let svg_label = svg(&mut store, "label");
    store.set_attribute(svg_label, "for", "c").unwrap();
    let wrapped = store.create_element("input");
    let wrapping = svg(&mut store, "label");
    store.append_child(wrapping, wrapped).unwrap();
    for child in [control, svg_label, wrapping] {
        store.append_child(store.body(), child).unwrap();
    }
    assert!(store.label_ids_for_control(control).unwrap().is_empty());
    assert!(store.label_ids_for_control(wrapped).unwrap().is_empty());
    assert!(store.label_control_id(svg_label).is_err());
}

#[test]
fn form_controls_follow_the_form_owner_in_tree_order() {
    let mut store = DocumentStore::new();
    let before = store.create_element("button");
    let form = store.create_element("form");
    let own = store.create_element("input");
    let empty_attr = store.create_element("input");
    let other_attr = store.create_element("input");
    let nested_form = store.create_element("form");
    let nested = store.create_element("input");
    let nested_by_id = store.create_element("input");
    let after = store.create_element("button");
    let image = store.create_element("input");
    store.set_attribute(image, "type", "IMAGE").unwrap();
    store.set_attribute(form, "id", "f").unwrap();
    store.set_attribute(before, "form", "f").unwrap();
    store.set_attribute(after, "form", "f").unwrap();
    store.set_attribute(nested_by_id, "form", "f").unwrap();
    store.set_attribute(empty_attr, "form", "").unwrap();
    store.set_attribute(other_attr, "form", "nope").unwrap();
    store.append_child(store.body(), before).unwrap();
    store.append_child(store.body(), form).unwrap();
    store.append_child(form, own).unwrap();
    store.append_child(form, image).unwrap();
    store.append_child(form, empty_attr).unwrap();
    store.append_child(form, other_attr).unwrap();
    store.append_child(form, nested_form).unwrap();
    store.append_child(nested_form, nested).unwrap();
    store.append_child(nested_form, nested_by_id).unwrap();
    store.append_child(store.body(), after).unwrap();

    // Connected: a form attribute names the owner by ID (none for "" or a missing form), a
    // control in a nested form belongs to that form, and the list is in tree order. Image buttons
    // aren't listed.
    assert_eq!(
        store.form_control_ids(form).unwrap(),
        vec![before, own, nested_by_id, after]
    );
    assert_eq!(store.form_control_ids(nested_form).unwrap(), vec![nested]);
    assert_eq!(
        store
            .inserted_form_control_names(nested_form, &[own])
            .unwrap()
            .map(|(forms, _)| forms),
        None
    );

    // A second element with the ID earlier in the tree takes the ID: the form owns only
    // its descendants without a form attribute.
    let decoy = store.create_element("div");
    store.set_attribute(decoy, "id", "f").unwrap();
    store
        .insert_before(store.body(), decoy, Some(before))
        .unwrap();
    assert_eq!(store.form_control_ids(form).unwrap(), vec![own]);
    store.remove_child(store.body(), decoy).unwrap();

    // Disconnected: form attributes don't apply, so every descendant outside a nested form
    // belongs to the form.
    store.remove_child(store.body(), form).unwrap();
    assert_eq!(
        store.form_control_ids(form).unwrap(),
        vec![own, empty_attr, other_attr]
    );
}

#[test]
fn select_options_skip_nested_lists() {
    let mut store = DocumentStore::new();
    let select = store.create_element("select");
    let append = |store: &mut DocumentStore, parent: crate::node::NodeId, name: &str| {
        let id = store.create_element(name);
        store.append_child(parent, id).unwrap();
        id
    };
    let a = append(&mut store, select, "option");
    let group = append(&mut store, select, "optgroup");
    let b = append(&mut store, group, "option");
    let div = append(&mut store, select, "div");
    let c = append(&mut store, div, "option");
    let outer_group = append(&mut store, select, "optgroup");
    let inner_group = append(&mut store, outer_group, "optgroup");
    append(&mut store, inner_group, "option");
    let nested_select = append(&mut store, select, "select");
    append(&mut store, nested_select, "option");
    let datalist = append(&mut store, select, "datalist");
    let listed = append(&mut store, datalist, "option");
    let outer_option = append(&mut store, select, "option");
    append(&mut store, outer_option, "option");

    assert_eq!(
        store.option_element_ids(select).unwrap(),
        vec![a, b, c, outer_option]
    );
    // A datalist lists every option descendant.
    assert_eq!(store.option_element_ids(datalist).unwrap(), vec![listed]);
}

#[test]
fn collects_form_select_and_label_related_ids() {
    let mut store = DocumentStore::new();
    let form = store.create_element("form");
    let input = store.create_element("input");
    let select = store.create_element("select");
    let option = store.create_element("option");
    let external = store.create_element("textarea");
    let label = store.create_element("label");
    let implicit_label = store.create_element("label");
    let button = store.create_element("button");

    store.set_attribute(form, "id", "profile").unwrap();
    store.set_attribute(input, "id", "name").unwrap();
    store.set_attribute(external, "form", "profile").unwrap();
    store.set_attribute(external, "name", "bio").unwrap();
    store.set_attribute(external, "id", "").unwrap();
    store.set_attribute(label, "for", "name").unwrap();

    store.append_child(store.body(), form).unwrap();
    store.append_child(form, input).unwrap();
    store.append_child(form, select).unwrap();
    store.append_child(select, option).unwrap();
    store.append_child(store.body(), external).unwrap();
    store.append_child(store.body(), label).unwrap();
    store.append_child(store.body(), implicit_label).unwrap();
    store.append_child(implicit_label, button).unwrap();

    assert_eq!(store.option_element_ids(select).unwrap(), vec![option]);
    assert_eq!(
        store.form_control_ids(form).unwrap(),
        vec![input, select, external]
    );
    assert_eq!(
        store.form_control_names(form).unwrap(),
        vec![(input, "name".to_owned()), (external, "bio".to_owned())]
    );
    // Inserted controls join the forms above the insertion point unless another form owns them
    // by attribute; nothing joins when no form is above it.
    assert_eq!(
        store
            .inserted_form_control_names(select, &[input, external])
            .unwrap(),
        Some((vec![form], vec![(input, "name".to_owned())]))
    );
    assert_eq!(
        store
            .inserted_form_control_names(select, &[option])
            .unwrap(),
        None
    );
    assert_eq!(
        store
            .inserted_form_control_names(store.body(), &[form])
            .unwrap(),
        None
    );
    assert_eq!(store.label_control_id(label).unwrap(), Some(input));
    assert_eq!(
        store.label_control_id(implicit_label).unwrap(),
        Some(button)
    );
    assert_eq!(store.label_ids_for_control(input).unwrap(), vec![label]);
    assert_eq!(
        store.label_ids_for_control(button).unwrap(),
        vec![implicit_label]
    );
}

#[test]
fn labels_a_control_without_an_id_by_its_ancestors() {
    let mut store = DocumentStore::new();
    let outer = store.create_element("label");
    let targeted = store.create_element("label");
    let inner = store.create_element("label");
    let input = store.create_element("input");
    let sibling = store.create_element("label");
    store.set_attribute(targeted, "for", "other").unwrap();
    store.append_child(store.body(), outer).unwrap();
    store.append_child(outer, targeted).unwrap();
    store.append_child(targeted, inner).unwrap();
    store.append_child(inner, input).unwrap();
    store.append_child(store.body(), sibling).unwrap();
    // Tree order, outermost first; a label with `for` labels only the element it names.
    assert_eq!(
        store.label_ids_for_control(input).unwrap(),
        vec![outer, inner]
    );
    store.set_attribute(input, "id", "").unwrap();
    assert_eq!(
        store.label_ids_for_control(input).unwrap(),
        vec![outer, inner]
    );
    // An earlier labelable descendant takes the containing label.
    let button = store.create_element("button");
    store.insert_before(inner, button, Some(input)).unwrap();
    assert_eq!(store.label_ids_for_control(input).unwrap(), Vec::new());
    store.set_attribute(input, "id", "field").unwrap();
    store.set_attribute(sibling, "for", "field").unwrap();
    assert_eq!(store.label_ids_for_control(input).unwrap(), vec![sibling]);
}

#[test]
fn labels_form_associated_custom_elements() {
    let mut store = DocumentStore::new();
    store.define_custom_element("x-field".to_owned(), true);
    store.define_custom_element("x-plain".to_owned(), false);
    let label = store.create_element("label");
    let field = store.create_element("x-field");
    let plain_label = store.create_element("label");
    let plain = store.create_element("x-plain");
    store.append_child(store.body(), label).unwrap();
    store.append_child(label, field).unwrap();
    store.append_child(store.body(), plain_label).unwrap();
    store.append_child(plain_label, plain).unwrap();
    store.set_custom_element_defined(field);
    store.set_custom_element_defined(plain);
    assert_eq!(store.label_control_id(label).unwrap(), Some(field));
    assert_eq!(store.label_ids_for_control(field).unwrap(), vec![label]);
    // A custom element that isn't form-associated isn't labelable.
    assert_eq!(store.label_control_id(plain_label).unwrap(), None);
    assert!(store.label_ids_for_control(plain).is_err());
}

#[test]
fn appends_document_fragment_children_in_one_move() {
    let mut store = DocumentStore::new();
    let fragment = store.create_document_fragment();
    let first = store.create_element("span");
    let second = store.create_element("em");

    store.append_child(fragment, first).unwrap();
    store.append_child(fragment, second).unwrap();
    store
        .append_document_fragment(store.body(), fragment)
        .unwrap();

    assert_eq!(store.children(fragment).unwrap(), Vec::new());
    assert_eq!(store.children(store.body()).unwrap(), vec![first, second]);
    assert_eq!(store.node(first).unwrap().parent, Some(store.body()));
    assert_eq!(store.node(second).unwrap().parent, Some(store.body()));
    assert_eq!(store.node(first).unwrap().previous_sibling, None);
    assert_eq!(store.node(second).unwrap().previous_sibling, Some(first));
}

#[test]
fn inserts_document_fragment_children_before_reference() {
    let mut store = DocumentStore::new();
    let fragment = store.create_document_fragment();
    let first = store.create_element("span");
    let second = store.create_element("em");
    let reference = store.create_element("p");

    store.append_child(store.body(), reference).unwrap();
    store.append_child(fragment, first).unwrap();
    store.append_child(fragment, second).unwrap();
    store
        .insert_document_fragment(store.body(), fragment, Some(reference))
        .unwrap();

    assert_eq!(store.children(fragment).unwrap(), Vec::new());
    assert_eq!(
        store.children(store.body()).unwrap(),
        vec![first, second, reference]
    );
    assert_eq!(
        store.node(reference).unwrap().previous_sibling,
        Some(second)
    );
    assert_eq!(store.node(second).unwrap().next_sibling, Some(reference));
}

#[test]
fn reports_native_tree_relation_helpers() {
    let mut store = DocumentStore::new();
    let first = store.create_element("section");
    let text = store.create_text("gap");
    let second = store.create_element("article");
    let child = store.create_element("button");
    let detached = store.create_element("aside");

    store.append_child(store.body(), first).unwrap();
    store.append_child(store.body(), text).unwrap();
    store.append_child(store.body(), second).unwrap();
    store.append_child(first, child).unwrap();

    assert!(store.is_connected(child).unwrap());
    assert!(!store.is_connected(detached).unwrap());
    // Shadow trees are connected when their host is.
    let root = store.create_document_fragment();
    let inner = store.create_element("b");
    store.append_child(root, inner).unwrap();
    store.attach_shadow_root(detached, root).unwrap();
    assert!(!store.is_connected(inner).unwrap());
    store.append_child(first, detached).unwrap();
    assert!(store.is_connected(inner).unwrap());
    assert!(store.contains(first, child).unwrap());
    assert!(store.contains(first, first).unwrap());
    assert!(!store.contains(second, child).unwrap());
    // Through shadow hosts: `first` holds `detached`, whose shadow tree holds `inner`.
    assert!(!store.contains(first, inner).unwrap());
    assert!(store.host_including_contains(first, inner).unwrap());
    assert!(store.host_including_contains(inner, inner).unwrap());
    assert!(store
        .host_including_contains(store.document_node(), inner)
        .unwrap());
    assert!(!store.host_including_contains(second, inner).unwrap());
    assert!(!store.host_including_contains(inner, first).unwrap());
    assert_eq!(
        store.first_element_child(store.body()).unwrap(),
        Some(first)
    );
    assert_eq!(
        store.last_element_child(store.body()).unwrap(),
        Some(second)
    );
    assert_eq!(store.next_element_sibling(first).unwrap(), Some(second));
    assert_eq!(store.previous_element_sibling(second).unwrap(), Some(first));
    assert_eq!(store.child_element_count(store.body()).unwrap(), 2);
    assert_eq!(
        store.compare_document_position(first, child).unwrap(),
        DOCUMENT_POSITION_FOLLOWING | DOCUMENT_POSITION_CONTAINED_BY
    );
    assert_eq!(
        store.compare_document_position(second, first).unwrap(),
        DOCUMENT_POSITION_PRECEDING
    );
}

#[test]
fn compare_document_position_matches_tree_order_for_every_pair() {
    use super::DOCUMENT_POSITION_CONTAINS;
    use crate::NodeId;

    // A branching tree with uneven depth and sibling counts, built in
    // pre-order so each node's index in `nodes` is its document position.
    let mut store = DocumentStore::new();
    let mut nodes: Vec<NodeId> = Vec::new();
    let mut ancestors: Vec<Vec<NodeId>> = Vec::new();
    fn build(
        store: &mut DocumentStore,
        parent: NodeId,
        depth: usize,
        path: &mut Vec<NodeId>,
        nodes: &mut Vec<NodeId>,
        ancestors: &mut Vec<Vec<NodeId>>,
    ) {
        for index in 0..(4 - depth.min(3)) {
            let node = if (index + depth) % 3 == 2 {
                store.create_text("t")
            } else {
                store.create_element("div")
            };
            store.append_child(parent, node).unwrap();
            nodes.push(node);
            ancestors.push(path.clone());
            if depth < 3 && (index + depth) % 3 != 2 {
                path.push(node);
                build(store, node, depth + 1, path, nodes, ancestors);
                path.pop();
            }
        }
    }
    let body = store.body();
    build(
        &mut store,
        body,
        0,
        &mut vec![body],
        &mut nodes,
        &mut ancestors,
    );
    assert!(nodes.len() > 30);

    for (left_index, &left) in nodes.iter().enumerate() {
        for (right_index, &right) in nodes.iter().enumerate() {
            let expected = if left == right {
                0
            } else if ancestors[right_index].contains(&left) {
                DOCUMENT_POSITION_FOLLOWING | DOCUMENT_POSITION_CONTAINED_BY
            } else if ancestors[left_index].contains(&right) {
                DOCUMENT_POSITION_PRECEDING | DOCUMENT_POSITION_CONTAINS
            } else if left_index < right_index {
                DOCUMENT_POSITION_FOLLOWING
            } else {
                DOCUMENT_POSITION_PRECEDING
            };
            assert_eq!(
                store.compare_document_position(left, right).unwrap(),
                expected,
                "compare_document_position({left_index}, {right_index})"
            );
        }
    }
}

#[test]
fn indexes_id_class_and_tag_attributes() {
    let mut store = DocumentStore::new();
    let element = store.create_element("article");

    store.set_attribute(element, "id", "hero").unwrap();
    store
        .set_attribute(element, "class", "card card\tselected wide wide card")
        .unwrap();

    assert_eq!(store.elements_by_id("hero"), vec![element]);
    assert_eq!(store.elements_by_class("card"), vec![element]);
    assert_eq!(store.elements_by_class("selected"), vec![element]);
    assert_eq!(store.elements_by_class("wide"), vec![element]);
    assert!(store.elements_by_tag_name("article").contains(&element));

    store.set_attribute(element, "class", "card").unwrap();
    assert!(store.elements_by_class("selected").is_empty());
    assert!(store.elements_by_class("wide").is_empty());
}

#[test]
fn collects_class_and_name_matches_in_tree_order() {
    let mut store = DocumentStore::new();
    let main = store.create_element("main");
    let first = store.create_element("button");
    let nested = store.create_element("span");
    let second = store.create_element("button");
    let outside = store.create_element("button");

    store
        .set_attribute(first, "class", "item selected")
        .unwrap();
    store.set_attribute(first, "name", "action").unwrap();
    store
        .set_attribute(nested, "class", "item selected")
        .unwrap();
    store.set_attribute(nested, "name", "action").unwrap();
    store.set_attribute(second, "class", "item").unwrap();
    store.set_attribute(second, "name", "other").unwrap();
    store
        .set_attribute(outside, "class", "item selected")
        .unwrap();
    store.set_attribute(outside, "name", "action").unwrap();
    store.append_child(store.body(), main).unwrap();
    store.append_child(main, first).unwrap();
    store.append_child(first, nested).unwrap();
    store.append_child(main, second).unwrap();
    store.append_child(store.body(), outside).unwrap();

    assert_eq!(
        store.elements_by_class_name(main, "selected item").unwrap(),
        vec![first, nested]
    );
    assert_eq!(
        store.elements_by_name(main, "action").unwrap(),
        vec![first, nested]
    );
    assert_eq!(
        store
            .elements_by_class_name(store.body(), "item selected item")
            .unwrap(),
        vec![first, nested, outside]
    );
}

#[test]
fn finds_window_named_objects_in_the_document_tree() {
    let store = crate::parse_html_document(
        "<!doctype html><html><body><img name=a id=img><div id=a></div><span name=a></span>\
         <form name=a></form><iframe name=f id=a></iframe>\
         <iframe name=f></iframe><template><b id=a></b></template></body></html>",
    )
    .unwrap();
    let img = store.elements_by_id("img")[0];
    let div = store.elements_by_tag_name("div")[0];
    let iframes = store.elements_by_tag_name("iframe");
    let form = store.elements_by_tag_name("form")[0];

    let objects = store.window_named_objects("a", true).unwrap();
    assert_eq!(objects.frame, None);
    // Ids of any element and the names of img and form, not span.
    assert_eq!(objects.elements, vec![img, div, form, iframes[0]]);
    // Without the name attributes only the ids count, and not the template's.
    assert_eq!(
        store.window_named_objects("a", false).unwrap().elements,
        vec![div, iframes[0]]
    );
    // The first frame by name wins over everything else.
    assert_eq!(
        store.window_named_objects("f", true).unwrap().frame,
        Some(iframes[0])
    );
    let none = store.window_named_objects("", true).unwrap();
    assert!(none.frame.is_none() && none.elements.is_empty());
}

#[test]
fn reports_iframes_among_a_subtrees_window_named_properties() {
    let store = crate::parse_html_document(
        "<!doctype html><html><body><div><p><iframe></iframe></p></div>\
         <section><template><iframe></iframe></template><frame></section></body></html>",
    )
    .unwrap();
    let body = store.body();
    let div = store.elements_by_tag_name("div")[0];
    let section = store.elements_by_tag_name("section")[0];
    let iframe = store.elements_by_tag_name("iframe")[0];

    // An unnamed iframe alone makes the subtree worth reporting: it gives the window an
    // index, and it has insertion steps.
    let inserted = store
        .inserted_nodes(body, Some(div), Some(div))
        .unwrap()
        .unwrap();
    assert!(inserted.has_frames);
    assert!(inserted.names.is_empty() && inserted.name_values.is_empty());
    assert_eq!(inserted.step_elements, [iframe]);
    // Template contents and frame elements give no child navigable and have no steps.
    assert!(store
        .inserted_nodes(body, Some(section), Some(section))
        .unwrap()
        .is_none());
}

#[test]
fn reports_media_elements_and_their_sources_as_having_insertion_steps() {
    let store = crate::parse_html_document(
        "<!doctype html><html><head></head><body><video><source></video>\
         <picture><source><img></picture><audio></audio></body></html>",
    )
    .unwrap();
    let body = store.body();
    let video = store.elements_by_tag_name("video")[0];
    let source = store.elements_by_tag_name("source")[0];
    let audio = store.elements_by_tag_name("audio")[0];
    let inserted = store.inserted_nodes(body, None, None).unwrap().unwrap();
    // A picture's source has no steps.
    assert_eq!(inserted.step_elements, [video, source, audio]);
}

#[test]
fn reports_inserted_elements_with_insertion_steps_in_shadow_including_tree_order() {
    let mut store = crate::parse_html_document(
        "<!doctype html><html><head></head><body><div id=a><style></style><p><link></p></div>\
         <svg><style></style><script></script></svg><meta><script></script><span></span></body></html>",
    )
    .unwrap();
    let body = store.body();
    let div = store.elements_by_tag_name("div")[0];
    let p = store.elements_by_tag_name("p")[0];
    let meta = store.elements_by_tag_name("meta")[0];
    let span = store.elements_by_tag_name("span")[0];
    let style = store.elements_by_tag_name("style")[0];
    let link = store.elements_by_tag_name("link")[0];
    // A shadow tree's elements come after its host and before the host's children.
    let shadow = store.create_document_fragment();
    store.attach_shadow_root(p, shadow).unwrap();
    let shadow_iframe = store.create_element("iframe");
    store.append_child(shadow, shadow_iframe).unwrap();

    let inserted = store.inserted_nodes(body, None, None).unwrap().unwrap();
    // SVG style and script elements have no HTML insertion steps.
    let script = store.elements_by_tag_name("script")[1];
    assert_eq!(
        inserted.step_elements,
        [style, shadow_iframe, link, meta, script]
    );
    assert_eq!(inserted.names, ["a"]);
    // Window names and frames come from the tree, not from shadow trees.
    assert!(!inserted.has_frames);
    // A range stops at its last node.
    let inserted = store
        .inserted_nodes(body, Some(div), Some(div))
        .unwrap()
        .unwrap();
    assert_eq!(inserted.step_elements, [style, shadow_iframe, link]);
    assert!(store
        .inserted_nodes(body, Some(span), None)
        .unwrap()
        .is_none());
}

#[test]
fn finds_scoped_element_by_id_in_tree_order() {
    let mut store = DocumentStore::new();
    let main = store.create_element("main");
    let first = store.create_element("section");
    let second = store.create_element("section");
    let outside = store.create_element("section");
    store.set_attribute(second, "id", "duplicate").unwrap();
    store.set_attribute(first, "id", "duplicate").unwrap();
    store.set_attribute(outside, "id", "duplicate").unwrap();
    store.append_child(store.body(), main).unwrap();
    store.append_child(main, first).unwrap();
    store.append_child(main, second).unwrap();
    store.append_child(store.body(), outside).unwrap();

    assert_eq!(
        store
            .element_by_id(store.document_node(), "duplicate")
            .unwrap(),
        Some(first)
    );
    assert_eq!(store.element_by_id(main, "duplicate").unwrap(), Some(first));
    assert_eq!(
        store.element_by_id(outside, "duplicate").unwrap(),
        Some(outside)
    );
}

#[test]
fn returns_ancestor_path_from_node_to_root() {
    let mut store = DocumentStore::new();
    let main = store.create_element("main");
    let button = store.create_element("button");
    store.append_child(store.body(), main).unwrap();
    store.append_child(main, button).unwrap();

    assert_eq!(
        store.ancestor_path(button).unwrap(),
        vec![
            button,
            main,
            store.body(),
            store.document_element(),
            store.document_node()
        ]
    );
}

#[test]
fn returns_attribute_names_in_storage_order() {
    let mut store = DocumentStore::new();
    let element = store.create_element("article");

    store.set_attribute(element, "id", "card").unwrap();
    store.set_attribute(element, "data-kind", "demo").unwrap();

    assert_eq!(
        store.attribute_names(element).unwrap(),
        vec!["id".to_string(), "data-kind".to_string()]
    );
}

#[test]
fn creates_elements_with_attributes_and_indexes_once() {
    let mut store = DocumentStore::new();
    let element = store.create_element_with_attributes(
        html5ever::local_name!("article"),
        crate::node::ElementNamespace::Html,
        [
            ("id", "card"),
            ("class", "panel selected"),
            ("data-kind", "demo"),
        ],
    );

    assert_eq!(
        store
            .get_attribute(element, "data-kind")
            .unwrap()
            .as_deref(),
        Some("demo")
    );
    assert_eq!(store.elements_by_id("card"), vec![element]);
    assert_eq!(store.elements_by_class("selected"), vec![element]);
    assert!(store.elements_by_tag_name("article").contains(&element));
}

#[test]
fn sets_text_content_by_replacing_children() {
    let mut store = DocumentStore::new();
    let element = store.create_element("div");
    let child = store.create_element("span");

    store.append_child(element, child).unwrap();
    store.set_text_content(element, "hello").unwrap();

    let children = store.children(element).unwrap();
    assert_eq!(children.len(), 1);
    assert_eq!(store.node_name(children[0]).unwrap(), "#text");
    assert_eq!(store.node(child).unwrap().parent, None);
}

#[test]
fn normalizes_text_runs_in_subtree() {
    let mut store = DocumentStore::new();
    let host = store.create_element("div");
    let first = store.create_text("A");
    let second = store.create_text("");
    let third = store.create_text("B");
    let child = store.create_element("span");
    let empty = store.create_text("");
    store.append_child(store.body(), host).unwrap();
    store.append_child(host, first).unwrap();
    store.append_child(host, second).unwrap();
    store.append_child(host, third).unwrap();
    store.append_child(host, child).unwrap();
    store.append_child(child, empty).unwrap();

    assert!(store.normalize_subtree(host).unwrap());

    assert_eq!(store.children(host).unwrap(), vec![first, child]);
    assert_eq!(store.children(child).unwrap(), Vec::new());
    assert_eq!(store.node_value(first).unwrap().as_deref(), Some("AB"));
    assert_eq!(store.node(second).unwrap().parent, None);
    assert_eq!(store.node(third).unwrap().parent, None);
    assert_eq!(store.node(empty).unwrap().parent, None);
}

#[test]
fn gets_and_sets_character_data_node_values() {
    let mut store = DocumentStore::new();
    let text = store.create_text("hello");
    let comment = store.create_comment("note");
    let element = store.create_element("div");

    assert_eq!(store.node_value(text).unwrap().as_deref(), Some("hello"));
    assert_eq!(store.node_value(comment).unwrap().as_deref(), Some("note"));
    assert_eq!(store.node_value(element).unwrap(), None);

    store.set_node_value(text, "updated").unwrap();
    store.set_node_value(comment, "changed").unwrap();

    assert_eq!(store.node_value(text).unwrap().as_deref(), Some("updated"));
    assert_eq!(
        store.node_value(comment).unwrap().as_deref(),
        Some("changed")
    );
}

#[test]
fn clones_nodes_shallowly_and_deeply() {
    let mut store = DocumentStore::new();
    let element = store.create_element("article");
    let child = store.create_element("span");
    let text = store.create_text("hello");

    store.set_attribute(element, "id", "card").unwrap();
    store.append_child(child, text).unwrap();
    store.append_child(element, child).unwrap();

    let shallow = store.clone_node(element, false).unwrap();
    let deep = store.clone_node(element, true).unwrap();

    assert_eq!(store.node(shallow).unwrap().parent, None);
    assert_eq!(
        store.get_attribute(shallow, "id").unwrap().as_deref(),
        Some("card")
    );
    assert_eq!(store.children(shallow).unwrap(), Vec::new());
    assert_eq!(store.children(deep).unwrap().len(), 1);
    assert_eq!(
        store.node_name(store.children(deep).unwrap()[0]).unwrap(),
        "SPAN"
    );
}

#[test]
fn insert_before_links_parent_and_siblings() {
    let mut store = DocumentStore::new();
    let first = store.create_element("a");
    let second = store.create_element("b");
    let inserted = store.create_element("c");

    store.append_child(store.body(), first).unwrap();
    store.append_child(store.body(), second).unwrap();
    store
        .insert_before(store.body(), inserted, Some(second))
        .unwrap();

    assert_eq!(
        store.children(store.body()).unwrap(),
        vec![first, inserted, second]
    );
    assert_eq!(store.node(first).unwrap().next_sibling, Some(inserted));
    assert_eq!(store.node(inserted).unwrap().previous_sibling, Some(first));
    assert_eq!(store.node(inserted).unwrap().next_sibling, Some(second));
    assert_eq!(store.node(second).unwrap().previous_sibling, Some(inserted));
}

#[test]
fn replace_child_swaps_nodes_without_losing_sibling_links() {
    let mut store = DocumentStore::new();
    let first = store.create_element("a");
    let old = store.create_element("b");
    let last = store.create_element("c");
    let replacement = store.create_element("strong");

    store.append_child(store.body(), first).unwrap();
    store.append_child(store.body(), old).unwrap();
    store.append_child(store.body(), last).unwrap();
    store.replace_child(store.body(), replacement, old).unwrap();

    assert_eq!(
        store.children(store.body()).unwrap(),
        vec![first, replacement, last]
    );
    assert_eq!(store.node(old).unwrap().parent, None);
    assert_eq!(
        store.node(replacement).unwrap().previous_sibling,
        Some(first)
    );
    assert_eq!(store.node(replacement).unwrap().next_sibling, Some(last));
}

#[test]
fn replaces_children_with_existing_nodes_in_one_native_operation() {
    let mut store = DocumentStore::new();
    let host = store.create_element("section");
    let old = store.create_element("span");
    let first = store.create_element("p");
    let second = store.create_element("button");

    store.append_child(store.body(), host).unwrap();
    store.append_child(host, old).unwrap();
    store.append_child(store.body(), first).unwrap();

    assert!(store.replace_children(host, &[first, second]).unwrap());

    assert_eq!(store.children(store.body()).unwrap(), vec![host]);
    assert_eq!(store.children(host).unwrap(), vec![first, second]);
    assert_eq!(store.node(old).unwrap().parent, None);
    assert_eq!(store.node(first).unwrap().parent, Some(host));
    assert_eq!(store.node(second).unwrap().parent, Some(host));
}

#[test]
fn tracks_whether_event_handler_attributes_may_exist() {
    let mut store = DocumentStore::new();
    let button = store.create_element("button");
    store.set_attribute(button, "id", "b").unwrap();
    store.set_attribute(button, "data-on", "x").unwrap();
    store.set_attribute(button, "on", "x").unwrap();
    assert!(!store.may_have_event_handler_attributes());

    store.set_attribute(button, "onclick", "a()").unwrap();
    store.set_attribute(button, "onclick", "b()").unwrap();
    assert!(store.may_have_event_handler_attributes());
    let copy = store.clone_node(button, false).unwrap();
    store.remove_attribute(button, "onclick").unwrap();
    assert!(store.may_have_event_handler_attributes());
    store.remove_attribute(copy, "onclick").unwrap();
    assert!(!store.may_have_event_handler_attributes());
    store.remove_attribute(copy, "onclick").unwrap();
    assert!(!store.may_have_event_handler_attributes());

    let parsed = crate::parse_html_document("<p>x</p><div onClick='go()'></div>").unwrap();
    assert!(parsed.may_have_event_handler_attributes());
    assert!(!crate::parse_html_document("<p data-onclick=x>x</p>")
        .unwrap()
        .may_have_event_handler_attributes());
}

#[test]
fn tracks_whether_checked_elements_may_exist() {
    let mut store = DocumentStore::new();
    let input = store.create_element("input");
    store.set_attribute(input, "type", "radio").unwrap();
    assert!(!store.may_have_checked_elements());
    store.set_attribute(input, "checked", "").unwrap();
    store.set_attribute(input, "checked", "x").unwrap();
    assert!(store.may_have_checked_elements());
    store.remove_attribute(input, "checked").unwrap();
    store.remove_attribute(input, "checked").unwrap();
    assert!(!store.may_have_checked_elements());

    use crate::document::SelectorFormState;
    let checked = SelectorFormState {
        checked: Some(true),
        ..SelectorFormState::default()
    };
    store.set_selector_form_state(input, checked).unwrap();
    store.set_selector_form_state(input, checked).unwrap();
    assert!(store.may_have_checked_elements());
    store
        .set_selector_form_state(
            input,
            SelectorFormState {
                checked: Some(false),
                ..SelectorFormState::default()
            },
        )
        .unwrap();
    assert!(!store.may_have_checked_elements());

    assert!(crate::parse_html_document("<input type=radio checked>")
        .unwrap()
        .may_have_checked_elements());
    assert!(!crate::parse_html_document("<input type=radio>")
        .unwrap()
        .may_have_checked_elements());
}

#[test]
fn children_stamp_changes_with_child_list_and_child_text() {
    let mut store = DocumentStore::new();
    let style = store.create_element("style");
    let other = store.create_element("div");
    store.append_child(store.body(), style).unwrap();
    store.append_child(store.body(), other).unwrap();
    let text = store.create_text("a {}");
    store.append_child(style, text).unwrap();

    let mut stamp = store.children_stamp(style);
    assert_eq!(store.children_stamp(style), stamp);
    let mut changed = |store: &mut DocumentStore| {
        let next = store.children_stamp(style);
        let differs = next != stamp;
        stamp = next;
        differs
    };

    // Unrelated mutations, and changes deeper than the children, keep it.
    let span = store.create_element("span");
    store.append_child(other, span).unwrap();
    store.set_text_content(other, "x").unwrap();
    assert!(!changed(&mut store));

    store.set_node_value(text, "b {}").unwrap();
    assert!(changed(&mut store));
    store.set_text_content(text, "c {}").unwrap();
    assert!(changed(&mut store));
    let second = store.create_text("d {}");
    store.append_child(style, second).unwrap();
    assert!(changed(&mut store));
    store.remove_child(style, second).unwrap();
    assert!(changed(&mut store));
    store.insert_before(style, second, Some(text)).unwrap();
    assert!(changed(&mut store));
    store.set_text_content(style, "e {}").unwrap();
    assert!(changed(&mut store));
    store.normalize_subtree(style).unwrap();
    assert!(!changed(&mut store));
}

#[test]
fn live_ranges_follow_removal_insertion_and_data_changes() {
    let mut store = DocumentStore::new();
    let parent = store.create_element("div");
    let first = store.create_element("span");
    let text = store.create_text("abcdef");
    store.append_child(store.body(), parent).unwrap();
    store.append_child(parent, first).unwrap();
    store.append_child(parent, text).unwrap();
    let point = |node, offset| BoundaryPoint { node, offset };
    let in_first = store.create_live_range(point(first, 0), point(parent, 2));
    let in_text = store.create_live_range(point(text, 2), point(text, 5));

    // Inserting before the text moves the end after it; removing the span
    // moves the point inside it to the span's place.
    let inserted = store.create_element("b");
    store.insert_before(parent, inserted, Some(text)).unwrap();
    assert_eq!(
        store.live_range(in_first).unwrap(),
        [point(first, 0), point(parent, 3)]
    );
    store.remove_child(parent, first).unwrap();
    assert_eq!(
        store.live_range(in_first).unwrap(),
        [point(parent, 0), point(parent, 2)]
    );

    // Replacing "bcd" with "X": the start inside it collapses to the offset,
    // the end after it shifts by the change in length.
    store.replace_node_data(text, "aXef", 1, 3, 1).unwrap();
    assert_eq!(
        store.live_range(in_text).unwrap(),
        [point(text, 1), point(text, 3)]
    );

    store.release_live_range(in_text);
    assert!(store.live_range(in_text).is_err());
    assert_eq!(store.live_range_count(), 1);
}

#[test]
fn live_range_indexes_follow_swapped_points_and_reused_handles() {
    let mut store = DocumentStore::new();
    let body = store.body();
    let text = store.create_text("abcd");
    store.append_child(body, text).unwrap();
    let point = |node, offset| BoundaryPoint { node, offset };
    let first = store.create_live_range(point(text, 1), point(text, 3));
    let middle = store.create_live_range(point(text, 2), point(body, 1));
    let last = store.create_live_range(point(text, 3), point(text, 4));

    store.release_live_range(middle);
    let reused = store.create_live_range(point(body, 0), point(text, 2));
    assert_eq!(reused, middle);
    store
        .set_live_range(last, point(body, 0), point(body, 1))
        .unwrap();
    store.replace_node_data(text, "bcd", 0, 1, 0).unwrap();
    assert_eq!(
        store.live_range(first).unwrap(),
        [point(text, 0), point(text, 2)]
    );
    assert_eq!(
        store.live_range(reused).unwrap(),
        [point(body, 0), point(text, 1)]
    );
    assert_eq!(
        store.live_range(last).unwrap(),
        [point(body, 0), point(body, 1)]
    );

    for handle in [reused, first, last] {
        store.release_live_range(handle);
    }
    assert!(!store.live_ranges.references(text));
    assert!(!store.live_ranges.references(body));
}

#[test]
fn normalize_merges_live_range_points_into_the_first_text() {
    let mut store = DocumentStore::new();
    let parent = store.create_element("p");
    let first = store.create_text("ab");
    let empty = store.create_text("");
    let second = store.create_text("cd");
    store.append_child(store.body(), parent).unwrap();
    for child in [first, empty, second] {
        store.append_child(parent, child).unwrap();
    }
    let point = |node, offset| BoundaryPoint { node, offset };
    let range = store.create_live_range(point(second, 1), point(parent, 3));

    store.normalize_subtree(parent).unwrap();
    assert_eq!(store.children(parent).unwrap(), vec![first]);
    assert_eq!(
        store.live_range(range).unwrap(),
        [point(first, 3), point(parent, 1)]
    );
}

#[test]
fn node_iterator_reference_moves_when_its_node_is_removed() {
    use super::IteratorPointer;
    let mut store = DocumentStore::new();
    let root = store.create_element("div");
    let first = store.create_element("a");
    let second = store.create_element("b");
    let child = store.create_element("i");
    store.append_child(store.body(), root).unwrap();
    store.append_child(root, first).unwrap();
    store.append_child(root, second).unwrap();
    store.append_child(second, child).unwrap();
    let iterator = store.create_node_iterator(root);
    for _ in 0..4 {
        store
            .node_iterator_step(iterator, true, 0x1, false, true)
            .unwrap();
    }
    let reference = |store: &mut DocumentStore| store.node_iterator_pointer(iterator, 0).unwrap();
    assert_eq!(
        reference(&mut store),
        IteratorPointer {
            node: child,
            before: false
        }
    );

    // Removing an ancestor of the reference moves it to the last node before it.
    store.remove_child(root, second).unwrap();
    assert_eq!(
        reference(&mut store),
        IteratorPointer {
            node: first,
            before: false
        }
    );
    assert_eq!(
        store
            .node_iterator_step(iterator, true, 0x1, false, true)
            .unwrap(),
        None
    );
}

#[test]
fn insert_before_itself_removes_and_reinserts_the_node() {
    use super::IteratorPointer;
    let mut store = DocumentStore::new();
    let parent = store.create_element("div");
    let [a, b, c] = ["a", "b", "c"].map(|name| store.create_element(name));
    let text = store.create_text("bbbb");
    store.append_child(store.body(), parent).unwrap();
    for child in [a, b, c] {
        store.append_child(parent, child).unwrap();
    }
    store.append_child(b, text).unwrap();
    let point = |node, offset| BoundaryPoint { node, offset };
    let range = store.create_live_range(point(text, 1), point(parent, 3));
    let iterator = store.create_node_iterator(parent);
    for _ in 0..3 {
        store
            .node_iterator_step(iterator, true, 0x1, false, true)
            .unwrap();
    }

    // As the DOM Standard (and Chromium) insert before the node's next sibling: the
    // point inside it goes to the node's place and the reference before it.
    store.insert_before(parent, b, Some(b)).unwrap();
    assert_eq!(store.children(parent).unwrap(), vec![a, b, c]);
    assert_eq!(
        store.live_range(range).unwrap(),
        [point(parent, 1), point(parent, 3)]
    );
    assert_eq!(
        store.node_iterator_pointer(iterator, 0).unwrap(),
        IteratorPointer {
            node: a,
            before: false
        }
    );
    // The last child is appended again.
    store.insert_before(parent, c, Some(c)).unwrap();
    assert_eq!(store.children(parent).unwrap(), vec![a, b, c]);
    assert_eq!(
        store.live_range(range).unwrap(),
        [point(parent, 1), point(parent, 2)]
    );
}

#[test]
fn removal_index_child_count_follows_every_child_list_change() {
    let mut store = DocumentStore::new();
    let parent = store.create_element("ul");
    store.append_child(store.body(), parent).unwrap();
    let mut items = Vec::new();
    for _ in 0..8 {
        let item = store.create_element("li");
        store.append_child(parent, item).unwrap();
        items.push(item);
    }
    let point = |node, offset| BoundaryPoint { node, offset };
    let range = store.create_live_range(point(parent, 0), point(parent, 8));
    let check = |store: &DocumentStore| {
        let count = store.children(parent).unwrap().len() as u32;
        if let Some((node, kept)) = store.live_ranges.kept_child_count() {
            if node == parent {
                assert_eq!(kept, count);
            }
        }
    };

    // Removing the last child counts the children once, then keeps the count.
    store.remove_child(parent, items[7]).unwrap();
    assert_eq!(store.live_ranges.kept_child_count(), Some((parent, 7)));
    assert_eq!(
        store.live_range(range).unwrap(),
        [point(parent, 0), point(parent, 7)]
    );

    let appended = store.create_element("li");
    store.append_child(parent, appended).unwrap();
    check(&store);
    let [x, y] = ["li", "li"].map(|name| store.create_element(name));
    store.append_children(parent, &[x, items[0], y]).unwrap();
    check(&store);
    let before = store.create_element("li");
    store.insert_before(parent, before, Some(items[3])).unwrap();
    check(&store);
    store
        .insert_before(parent, items[4], Some(items[4]))
        .unwrap();
    check(&store);
    let fragment = store.create_document_fragment();
    for _ in 0..3 {
        let item = store.create_element("li");
        store.append_child(fragment, item).unwrap();
    }
    store
        .insert_document_fragment(parent, fragment, Some(items[2]))
        .unwrap();
    check(&store);
    let fragment = store.create_document_fragment();
    let item = store.create_element("li");
    store.append_child(fragment, item).unwrap();
    store.append_document_fragment(parent, fragment).unwrap();
    check(&store);
    let other = store.create_element("ol");
    store.append_child(other, items[5]).unwrap();
    check(&store);
    store.replace_child(parent, items[5], items[1]).unwrap();
    check(&store);

    // Every removal from the end matches a count from the start.
    while let Some(last) = store.node(parent).unwrap().last_child {
        let index = store.children(parent).unwrap().len() as u32 - 1;
        let end = store.live_range(range).unwrap()[1].offset;
        store.remove_child(parent, last).unwrap();
        check(&store);
        let expected = if end > index { end - 1 } else { end };
        assert_eq!(store.live_range(range).unwrap()[1], point(parent, expected));
    }
    let appended = store.create_element("li");
    store.append_child(parent, appended).unwrap();
    check(&store);
    store.clear_children(parent).unwrap();
    check(&store);
}

#[test]
fn node_iterators_are_indexed_by_root() {
    use super::IteratorPointer;
    let mut store = DocumentStore::new();
    let [root, other] = ["div", "div"].map(|name| store.create_element(name));
    let [a, b] = ["a", "b"].map(|name| store.create_element(name));
    for (parent, child) in [
        (store.body(), root),
        (store.body(), other),
        (root, a),
        (root, b),
    ] {
        store.append_child(parent, child).unwrap();
    }
    let iterators: Vec<u32> = (0..3).map(|_| store.create_node_iterator(root)).collect();
    let elsewhere = store.create_node_iterator(other);
    for &iterator in &iterators {
        for _ in 0..3 {
            store
                .node_iterator_step(iterator, true, 0x1, false, true)
                .unwrap();
        }
    }
    store.release_node_iterator(iterators[1]);
    store.release_node_iterator(iterators[1]);

    store.remove_child(root, b).unwrap();
    let after_a = IteratorPointer {
        node: a,
        before: false,
    };
    for iterator in [iterators[0], iterators[2]] {
        assert_eq!(store.node_iterator_pointer(iterator, 0).unwrap(), after_a);
    }
    assert!(store.node_iterator_pointer(iterators[1], 0).is_err());
    assert_eq!(
        store.node_iterator_pointer(elsewhere, 0).unwrap(),
        IteratorPointer {
            node: other,
            before: true
        }
    );
    // An iterator rooted at the removed node keeps its pointers.
    let at_a = store.create_node_iterator(a);
    assert_eq!(at_a, iterators[1]);
    store.remove_child(root, a).unwrap();
    assert_eq!(
        store.node_iterator_pointer(at_a, 0).unwrap(),
        IteratorPointer {
            node: a,
            before: true
        }
    );
    assert!(store.node_iterators.referenced_nodes().contains(&a));
    store.release_node_iterator(at_a);
    assert!(!store.node_iterators.referenced_nodes().contains(&a));
    for handle in [iterators[2], iterators[0], elsewhere] {
        store.release_node_iterator(handle);
    }
    assert!(!store.has_node_iterators());
    assert!(store.node_iterators.referenced_nodes().is_empty());
}

/// The node record's size, which every node pays (t48's design study). Ids are eight
/// bytes and so are optional ids, through the slot index's zero niche; names are atoms,
/// and attribute lists are a single pointer.
#[test]
fn node_record_sizes() {
    use crate::node::{NodeData, NodeId};
    use std::mem::size_of;
    assert_eq!(size_of::<NodeId>(), 8);
    assert_eq!(size_of::<Option<NodeId>>(), 8);
    assert!(
        size_of::<NodeData>() <= 72,
        "NodeData {}",
        size_of::<NodeData>()
    );
    assert!(
        size_of::<super::NodeSlot>() <= 80,
        "NodeSlot {}",
        size_of::<super::NodeSlot>()
    );
}

/// An index entry is a key and a list, each inline when short: an id or class name that one
/// or two elements carry allocates nothing beyond the table entry (a heap `String` and a
/// `Vec` of capacity four cost about 64 B more).
#[test]
fn index_entries_hold_short_keys_and_lists_inline() {
    assert_eq!(size_of_val_entry(), 48);
    let mut store = DocumentStore::new();
    let element = store.create_element("div");
    store.set_attribute(element, "id", "row-123").unwrap();
    store.set_attribute(element, "class", "item").unwrap();
    store.append_child(store.body(), element).unwrap();
    let ids = &store.id_index["row-123"];
    assert!(!ids.spilled());
    assert!(!store.class_index["item"].spilled());
    assert!(!store.id_index.keys().any(|key| key.is_heap_allocated()));

    fn size_of_val_entry() -> usize {
        std::mem::size_of::<(compact_str::CompactString, super::IndexList)>()
    }
}

/// The first attribute script sets takes room for one, not ThinVec's four.
#[test]
fn a_first_set_attribute_allocates_room_for_one() {
    let mut store = DocumentStore::new();
    let element = store.create_element("div");
    store.set_attribute(element, "title", "x").unwrap();
    let attributes = |store: &DocumentStore| match &store.node(element).unwrap().kind {
        crate::NodeKind::Element(element) => element.attributes.capacity(),
        _ => unreachable!(),
    };
    assert_eq!(attributes(&store), 1);
    store.set_attribute(element, "role", "y").unwrap();
    assert_eq!(attributes(&store), 2);
}

/// A parsed document keeps no growth slack in its arena or index lists, like a clone.
#[test]
fn a_parsed_document_has_no_arena_slack() {
    let html = format!("<!doctype html><body>{}", "<p class=a>x</p>".repeat(600));
    let store = crate::parser::parse_html_document(&html).unwrap();
    assert!(store.nodes.capacity() <= store.nodes.len() + store.nodes.len() / 8);
    let list = &store.class_index["a"];
    assert_eq!(list.len(), 600);
    assert!(list.capacity() <= 600 + 600 / 8);
}

/// The running count of string heap bytes matches a recount after every kind of write.
#[test]
fn string_bytes_follow_every_string_write() {
    let recount = |store: &DocumentStore| -> usize {
        store
            .nodes
            .iter()
            .filter_map(|slot| slot.node.as_ref())
            .map(|node| node.kind.string_heap_bytes())
            .sum()
    };
    let long = |c: char, n: usize| c.to_string().repeat(n);
    let mut store = DocumentStore::new();
    store.enable_node_freeing();
    let body = store.body();
    let element = store.create_element("div");
    store.append_child(body, element).unwrap();
    let check = |store: &DocumentStore, step: &str| {
        assert_eq!(store.string_bytes(), recount(store), "{step}");
    };
    store
        .set_attribute(element, "title", long('t', 100))
        .unwrap();
    check(&store, "new attribute");
    store
        .set_attribute(element, "title", long('t', 300))
        .unwrap();
    check(&store, "longer value");
    store.set_attribute(element, "title", "short").unwrap();
    check(&store, "inline value");
    store
        .set_attribute(element, "class", long('c', 50))
        .unwrap();
    store
        .set_attribute(element, "class", long('d', 80))
        .unwrap();
    store.set_attribute(element, "id", long('i', 40)).unwrap();
    check(&store, "indexed values");
    store.remove_attribute(element, "class").unwrap();
    check(&store, "removed attribute");
    store.set_text_content(element, long('x', 1000)).unwrap();
    check(&store, "text content");
    let text = store.children(element).unwrap()[0];
    store.set_text_content(text, long('y', 2000)).unwrap();
    check(&store, "text data in place");
    store
        .replace_node_data(text, long('z', 30), 0, 2000, 30)
        .unwrap();
    check(&store, "replaced data");
    store.append_node_data(text, &long('w', 500)).unwrap();
    check(&store, "appended data");
    let second = store.create_text(long('v', 200));
    store.append_child(element, second).unwrap();
    store.normalize_subtree(element).unwrap();
    check(&store, "normalized");
    let comment = store.create_comment(long('m', 64));
    store.append_child(body, comment).unwrap();
    let clone = store.clone_node(element, true).unwrap();
    store.append_child(body, clone).unwrap();
    check(&store, "clone");
    let html = format!("<p title={}>{}</p>", long('a', 90), long('b', 90));
    crate::parser::set_html_fragment(
        &mut store,
        body,
        &html,
        crate::parser::FragmentContext::html("body"),
    )
    .unwrap();
    store.reclaim_detached();
    check(&store, "freed and parsed");
    store.clear_children(body).unwrap();
    store.reclaim_detached();
    check(&store, "emptied");
    assert_eq!(store.string_bytes(), 0);
}

#[test]
fn finds_custom_element_candidates_in_shadow_including_subtree() {
    let mut store = DocumentStore::new();
    let root = store.create_element("div");
    let first = store.create_element("p");
    let text = store.create_text("x");
    let second = store.create_element("span");
    store.append_child(root, first).unwrap();
    store.append_child(first, text).unwrap();
    store.append_child(root, second).unwrap();
    assert!(!store.has_custom_element_candidate(root).unwrap());
    assert!(!store.has_custom_element_candidate(text).unwrap());

    // A candidate after `root` in tree order is outside it.
    let after = store.create_element("x-after");
    store.append_child(store.body(), root).unwrap();
    store.append_child(store.body(), after).unwrap();
    assert!(!store.has_custom_element_candidate(root).unwrap());
    assert!(store.has_custom_element_candidate(after).unwrap());

    // Template contents are not descendants.
    let template = store.create_element("template");
    let contents = store.create_document_fragment();
    let in_contents = store.create_element("x-inert");
    store.append_child(contents, in_contents).unwrap();
    store.set_template_content(template, contents).unwrap();
    store.append_child(second, template).unwrap();
    assert!(!store.has_custom_element_candidate(root).unwrap());

    // Shadow trees are.
    let shadow = store.create_document_fragment();
    let in_shadow = store.create_element("x-shadowed");
    store.append_child(shadow, in_shadow).unwrap();
    store.attach_shadow_root(first, shadow).unwrap();
    assert!(store.has_custom_element_candidate(root).unwrap());

    // An `is` attribute or value makes an element a candidate.
    let button = store.create_element("button");
    assert!(!store.has_custom_element_candidate(button).unwrap());
    store.set_attribute(button, "is", "x-button").unwrap();
    assert!(store.has_custom_element_candidate(button).unwrap());
    let other = store.create_element("button");
    store.set_is_value(other, "x-button".to_owned());
    assert!(store.has_custom_element_candidate(other).unwrap());
}

#[test]
fn lists_custom_element_candidates_in_shadow_including_tree_order() {
    let mut store = DocumentStore::new();
    let host = store.create_element("x-host");
    let light = store.create_element("div");
    let light_custom = store.create_element("x-light");
    let button = store.create_element("button");
    let valued = store.create_element("p");
    store.append_child(host, light).unwrap();
    store.append_child(light, light_custom).unwrap();
    store.append_child(host, button).unwrap();
    store.append_child(host, valued).unwrap();
    store.set_attribute(button, "is", "x-button").unwrap();
    store.set_is_value(valued, "x-p".to_owned());
    let shadow = store.create_document_fragment();
    let shadowed = store.create_element("x-shadowed");
    store.append_child(shadow, shadowed).unwrap();
    store.attach_shadow_root(host, shadow).unwrap();
    // Template contents are not descendants.
    let template = store.create_element("template");
    let contents = store.create_document_fragment();
    let inert = store.create_element("x-inert");
    store.append_child(contents, inert).unwrap();
    store.set_template_content(template, contents).unwrap();
    store.append_child(light, template).unwrap();
    assert_eq!(
        store.custom_element_candidates(host).unwrap(),
        vec![host, shadowed, light_custom, button, valued]
    );
    assert_eq!(
        store.custom_element_candidates(light).unwrap(),
        vec![light_custom]
    );
}

#[test]
fn finds_custom_element_candidates_by_name_in_shadow_including_tree_order() {
    let mut store = DocumentStore::new();
    let host = store.create_element("x-a");
    let light = store.create_element("x-a");
    let other = store.create_element("x-b");
    store.append_child(store.body(), host).unwrap();
    store.append_child(host, light).unwrap();
    store.append_child(host, other).unwrap();

    // The host's shadow tree comes before its children.
    let shadow = store.create_document_fragment();
    let in_shadow = store.create_element("x-a");
    store.append_child(shadow, in_shadow).unwrap();
    store.attach_shadow_root(host, shadow).unwrap();

    // Template contents are not descendants.
    let template = store.create_element("template");
    let contents = store.create_document_fragment();
    let inert = store.create_element("x-a");
    store.append_child(contents, inert).unwrap();
    store.set_template_content(template, contents).unwrap();
    store.append_child(store.body(), template).unwrap();

    // An `is` value, or else an `is` attribute, names a customized built-in.
    let by_value = store.create_element("button");
    store.set_is_value(by_value, "x-a".to_owned());
    store.set_attribute(by_value, "is", "x-other").unwrap();
    let by_attribute = store.create_element("button");
    store.set_attribute(by_attribute, "is", "X-A").unwrap();
    let overridden = store.create_element("button");
    store.set_is_value(overridden, "x-other".to_owned());
    store.set_attribute(overridden, "is", "x-a").unwrap();
    for button in [by_value, by_attribute, overridden] {
        store.append_child(store.body(), button).unwrap();
    }

    let root = store.document_node();
    assert_eq!(
        store.custom_element_candidates_named(root, "x-a").unwrap(),
        vec![host, in_shadow, light, by_value, by_attribute]
    );
    assert_eq!(
        store.custom_element_candidates_named(root, "x-b").unwrap(),
        vec![other]
    );
    assert!(store
        .custom_element_candidates_named(root, "x-c")
        .unwrap()
        .is_empty());
}

#[test]
fn insertion_rejects_host_including_ancestors_across_template_contents() {
    // template.content.appendChild(template) made a cycle (t -> content -> t) that later
    // walks never left: a hung wrapper sweep, or a segfault on serialization.
    let mut store = DocumentStore::new();
    let body = store.body();
    let wrapper = store.create_element("section");
    let template = store.create_element("template");
    store.append_child(body, wrapper).unwrap();
    store.append_child(wrapper, template).unwrap();
    let content = store.create_document_fragment();
    store.set_template_content(template, content).unwrap();
    let inner = store.create_element("div");
    store.append_child(content, inner).unwrap();

    for (parent, child) in [
        (content, template),
        (inner, template),
        (content, wrapper),
        (inner, body),
    ] {
        assert!(store.append_child(parent, child).is_err());
        assert!(store.insert_before(parent, child, None).is_err());
        assert!(store.replace_child(content, child, inner).is_err());
        assert!(store.replace_children(parent, &[child]).is_err());
        assert!(store.host_including_contains(child, parent).unwrap());
    }
    assert_eq!(store.node(template).unwrap().parent, Some(wrapper));
    assert_eq!(store.node(inner).unwrap().parent, Some(content));
    // Unrelated trees still move in and out of the contents.
    let other = store.create_element("p");
    store.append_child(inner, other).unwrap();
    store.append_child(body, other).unwrap();
    assert!(!store.host_including_contains(template, other).unwrap());
}

#[test]
fn insertion_of_a_childless_node_still_rejects_itself_and_its_shadow_tree() {
    // A node with no children, shadow root or template contents skips the ancestor walk;
    // the node itself and a host whose shadow root is empty still take it.
    let mut store = DocumentStore::new();
    let body = store.body();
    let leaf = store.create_element("span");
    store.append_child(body, leaf).unwrap();
    assert!(store.append_child(leaf, leaf).is_err());
    assert!(store.insert_before(leaf, leaf, None).is_err());

    let host = store.create_element("div");
    store.append_child(body, host).unwrap();
    let shadow = store.create_document_fragment();
    store.attach_shadow_root(host, shadow).unwrap();
    assert!(store.append_child(shadow, host).is_err());
    assert_eq!(store.node(host).unwrap().parent, Some(body));

    let template = store.create_element("template");
    let content = store.create_document_fragment();
    store.set_template_content(template, content).unwrap();
    assert!(store.append_child(content, template).is_err());

    // A deep chain takes childless nodes, and still rejects the top of the chain.
    let mut parent = body;
    for _ in 0..64 {
        let child = store.create_element("span");
        store.append_child(parent, child).unwrap();
        parent = child;
    }
    let top = store.node(body).unwrap().last_child.unwrap();
    assert!(store.append_child(parent, top).is_err());
    let text = store.create_text("x");
    store.append_child(parent, text).unwrap();
}

/// Checks the class index against `value` for `element`: each distinct token lists it
/// once, and other tokens of `tokens` not at all.
fn assert_class_index(store: &DocumentStore, element: super::NodeId, value: &str, tokens: &str) {
    for token in tokens.split_ascii_whitespace() {
        let listed = store
            .elements_by_class(token)
            .iter()
            .filter(|&&id| id == element)
            .count();
        let expected = usize::from(value.split_ascii_whitespace().any(|name| name == token));
        assert_eq!(listed, expected, "{token:?} after class={value:?}");
    }
}

#[test]
fn class_writes_update_only_the_changed_tokens() {
    let mut store = DocumentStore::new();
    let body = store.body();
    let element = store.create_element("div");
    let other = store.create_element("div");
    store.append_child(body, element).unwrap();
    store.append_child(body, other).unwrap();
    store.set_attribute(other, "class", "a b ab é").unwrap();

    let values = [
        "a b c",
        "a b c d",
        "a b",
        "b a",
        "a\tb\nb a",
        "ab a",
        "ab",
        "ab b ab",
        "x a y b z ab é",
        "é a",
        "   ",
        "a",
        "aa a",
        "a aa a",
        "c d e f g h",
        "h g f e d c",
        "a b c d e f g h i",
        "",
        "a b",
    ];
    let all = "a b c d e f g h i x y z ab aa é";
    for value in values {
        store.set_attribute(element, "class", value).unwrap();
        assert_class_index(&store, element, value, all);
        // The other element keeps its entries, before `element` in each shared list.
        assert_class_index(&store, other, "a b ab é", all);
        for token in ["a", "b", "ab", "é"] {
            assert_eq!(store.elements_by_class(token)[0], other);
        }
    }
    store.remove_attribute(element, "class").unwrap();
    assert_class_index(&store, element, "", all);
}

#[test]
fn class_writes_keep_the_unchanged_entries_in_place() {
    let mut store = DocumentStore::new();
    let body = store.body();
    let elements: Vec<_> = (0..4)
        .map(|_| {
            let element = store.create_element("li");
            store.set_attribute(element, "class", "row item").unwrap();
            store.append_child(body, element).unwrap();
            element
        })
        .collect();
    store
        .set_attribute(elements[1], "class", "row item active")
        .unwrap();
    store
        .set_attribute(elements[1], "class", "row item")
        .unwrap();
    assert_eq!(store.elements_by_class("row"), elements);
    assert_eq!(store.elements_by_class("item"), elements);
    // Removing a token from the first and the last element finds each from its end.
    store.set_attribute(elements[0], "class", "item").unwrap();
    store.set_attribute(elements[3], "class", "item").unwrap();
    assert_eq!(store.elements_by_class("row"), &elements[1..3]);
    assert_eq!(store.elements_by_class("item"), elements);
}

#[test]
fn class_writes_match_the_tokens_for_random_values() {
    // Values from a few tokens that share prefixes, with mixed whitespace and repeats, so
    // both the lookup and the sorting paths meet shared prefixes and suffixes.
    let tokens = ["a", "ab", "b", "ba", "c", "é", "aé"];
    let spaces = [" ", "  ", "\t", "\n", " \x0c"];
    let mut seed = 0x2545_f491_u32;
    let mut next = |limit: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        seed as usize % limit
    };
    let mut store = DocumentStore::new();
    let element = store.create_element("div");
    store.append_child(store.body(), element).unwrap();
    let all = tokens.join(" ");
    let mut value = String::new();
    for _ in 0..3000 {
        let mut next_value = String::new();
        if next(2) == 0 && !value.is_empty() {
            // An edit of the current value: keep a prefix and a suffix of it.
            let cut = next(value.len() + 1);
            let keep_end = cut + next(value.len() - cut + 1);
            if value.is_char_boundary(cut) && value.is_char_boundary(keep_end) {
                next_value.push_str(&value[..cut]);
                next_value.push_str(spaces[next(spaces.len())]);
                next_value.push_str(tokens[next(tokens.len())]);
                next_value.push_str(spaces[next(spaces.len())]);
                next_value.push_str(&value[keep_end..]);
            }
        } else {
            for _ in 0..next(10) {
                next_value.push_str(tokens[next(tokens.len())]);
                next_value.push_str(spaces[next(spaces.len())]);
            }
        }
        store.set_attribute(element, "class", &next_value).unwrap();
        assert_class_index(&store, element, &next_value, &all);
        value = next_value;
    }
}

#[test]
fn processing_instructions_keep_their_kind_through_clones_and_serialization() {
    let mut store = DocumentStore::new();
    let parent = store.create_element("div");
    let instruction = store.create_processing_instruction("x", "y z");
    store.append_child(parent, instruction).unwrap();
    assert_eq!(store.node_type(instruction).unwrap(), 7);
    assert_eq!(store.node_name(instruction).unwrap(), "x");
    assert_eq!(
        store.node_value(instruction).unwrap().as_deref(),
        Some("y z")
    );

    let clone = store.clone_node(parent, true).unwrap();
    let cloned = store.node(clone).unwrap().first_child.unwrap();
    assert_eq!(store.node_type(cloned).unwrap(), 7);
    assert_eq!(store.node_name(cloned).unwrap(), "x");
    assert_eq!(
        crate::serializer::serialize_children(&store, clone).unwrap(),
        "<?x y z?>"
    );
}

#[test]
fn import_node_from_copies_a_subtree_from_another_store() {
    let mut source = DocumentStore::new();
    let host = source.create_element("x-host");
    source.set_attribute(host, "id", "h").unwrap();
    let root = source.create_document_fragment();
    source.attach_shadow_root(host, root).unwrap();
    let inner = source.create_element("b");
    source.append_child(root, inner).unwrap();
    let instruction = source.create_processing_instruction("t", "d");
    source.append_child(host, instruction).unwrap();
    let template = source.create_element("template");
    source.ensure_template_content(template);
    let content = source.template_content(template).unwrap().unwrap();
    let in_content = source.create_text("in");
    source.append_child(content, in_content).unwrap();
    source.append_child(host, template).unwrap();

    // A clone leaves the shadow root behind and pairs only what `all_pairs` asks for.
    let mut target = DocumentStore::new();
    let mut pairs = Vec::new();
    let clone = target
        .import_node_from(&source, host, true, false, true, &mut pairs)
        .unwrap();
    assert_eq!(target.shadow_root_of(clone), None);
    assert_eq!(target.elements_by_id("h"), vec![clone]);
    let children = target.children(clone).unwrap();
    assert_eq!(target.node_type(children[0]).unwrap(), 7);
    let cloned_content = target.template_content(children[1]).unwrap().unwrap();
    assert_eq!(target.children(cloned_content).unwrap().len(), 1);
    assert_eq!(pairs.first(), Some(&(host, clone)));
    assert_eq!(pairs.len(), 5);

    // A shallow clone copies the node alone, and its template's contents stay empty.
    let shallow = target
        .import_node_from(&source, template, false, false, false, &mut Vec::new())
        .unwrap();
    let shallow_content = target.template_content(shallow).unwrap().unwrap();
    assert!(target.children(shallow_content).unwrap().is_empty());

    // An adoption takes the shadow tree along.
    let adopted = target
        .import_node_from(&source, host, false, true, false, &mut Vec::new())
        .unwrap();
    let adopted_root = target.shadow_root_of(adopted).unwrap();
    assert_eq!(target.shadow_host_of(adopted_root), Some(adopted));
    assert_eq!(target.children(adopted_root).unwrap().len(), 1);
    assert_eq!(target.children(adopted).unwrap().len(), 2);
}

/// Releasing a free tail keeps each released index's generation: one slot reused many
/// times (a counter re-rendered on every update) doesn't make every later slot start at
/// its generation and retire after a few reuses, which made the arena grow by a whole list
/// on every other render of it.
#[test]
fn a_hot_slot_does_not_age_the_slots_after_a_released_tail() {
    let mut store = DocumentStore::new();
    store.enable_node_freeing();
    let body = store.body();
    let counter = store.create_element("span");
    let list = store.create_element("ul");
    store.append_child(body, counter).unwrap();
    store.append_child(body, list).unwrap();
    // The counter's text slot reaches generation 121.
    for i in 0..120 {
        let text = store.create_text(i.to_string());
        store.append_child(counter, text).unwrap();
        store.remove_child(counter, text).unwrap();
        store.reclaim_detached();
    }
    let mut lengths = Vec::new();
    let mut first_ids = Vec::new();
    for round in 0..30 {
        for _ in 0..5_000 {
            let item = store.create_element("li");
            store.append_child(list, item).unwrap();
            if round == 0 {
                first_ids.push(item);
            }
        }
        // Ids of freed nodes never name a new one.
        if round > 0 {
            assert!(first_ids.iter().all(|&id| store.node(id).is_err()));
        }
        store.clear_children(list).unwrap();
        store.reclaim_detached();
        lengths.push(store.arena_len());
    }
    // The hot slot itself retires once its generations run out and stays in the arena;
    // no other slot does.
    assert!(
        lengths.iter().all(|&len| len <= lengths[0] + 1),
        "{lengths:?}"
    );
}

#[test]
fn records_window_names_connected_elements_lose() {
    use crate::node::ElementNamespace;
    let mut store = DocumentStore::new();
    let body = store.body();
    let img = store.create_element("img");
    store.set_attribute(img, "id", "image").unwrap();
    store.set_attribute(img, "name", "picture").unwrap();
    let wrapper = store.create_element("div");
    let nested = store.create_element("p");
    store.set_attribute(nested, "id", "nested").unwrap();
    store.append_child(wrapper, nested).unwrap();
    store.append_child(body, img).unwrap();
    store.append_child(body, wrapper).unwrap();
    let take = |store: &mut DocumentStore| -> Vec<String> {
        let mut names: Vec<String> = store
            .take_lost_window_names()
            .unwrap()
            .into_iter()
            .map(String::from)
            .collect();
        names.sort();
        names
    };

    // Nothing is recorded until the runtime watches.
    store.remove_child(body, wrapper).unwrap();
    assert!(take(&mut store).is_empty());
    store.append_child(body, wrapper).unwrap();

    store.watch_window_names();
    let flag = store.removed_window_names_flag();
    // SAFETY: the flag is one word the store owns, read between store calls.
    let raised = |flag: &super::LinkChunk| unsafe { flag.as_ptr().read() };
    assert_eq!(raised(&flag), 0);

    // A removed subtree's ids and exposed names, and the flag until they're taken.
    store.remove_child(body, wrapper).unwrap();
    assert_eq!(raised(&flag), 1);
    assert_eq!(take(&mut store), ["nested"]);
    assert_eq!(raised(&flag), 0);
    // Names another element in the document tree still has, by id or exposed name, aren't lost.
    let other = store.create_element("form");
    store.set_attribute(other, "name", "image").unwrap();
    store.append_child(body, other).unwrap();
    store.remove_child(body, img).unwrap();
    assert_eq!(take(&mut store), ["picture"]);
    store.remove_child(body, other).unwrap();
    assert_eq!(take(&mut store), ["image"]);

    // Removals from a detached tree have none to lose.
    store.remove_child(wrapper, nested).unwrap();
    assert!(take(&mut store).is_empty());

    // A changed or removed id or exposed name, but not a write that keeps it.
    store.append_child(body, img).unwrap();
    store.set_attribute(img, "id", "image").unwrap();
    store.set_attribute(img, "id", "renamed").unwrap();
    store.remove_attribute(img, "name").unwrap();
    assert_eq!(take(&mut store), ["image", "picture"]);
    assert_eq!(raised(&flag), 0);

    // A div's name isn't exposed; an SVG img's isn't either.
    let div = store.create_element("div");
    store.set_attribute(div, "name", "plain").unwrap();
    let svg = store.create_element("img");
    store
        .set_element_namespace(svg, ElementNamespace::Svg)
        .unwrap();
    store.set_attribute(svg, "name", "vector").unwrap();
    store.append_child(body, div).unwrap();
    store.append_child(body, svg).unwrap();
    store.set_attribute(div, "name", "other").unwrap();
    store.set_attribute(svg, "name", "other").unwrap();
    assert!(take(&mut store).is_empty());
}

/// `createElementNS` names the stored lowercase name doesn't spell keep their case in
/// serialization, clones and imports, and leave the side table when freed (Chromium).
#[test]
fn created_element_names_keep_their_case() {
    use crate::node::ElementNamespace;
    let mut store = DocumentStore::new();
    store.enable_node_freeing();
    let host = store.create_element("div");
    store.append_child(store.body(), host).unwrap();
    let create = |store: &mut DocumentStore, name: &str, namespace: ElementNamespace| {
        let id = store.create_element(name);
        store.set_element_namespace(id, namespace).unwrap();
        store.set_element_name(id, name);
        store.append_child(host, id).unwrap();
        id
    };
    create(&mut store, "fooBar", ElementNamespace::Svg);
    create(&mut store, "clippath", ElementNamespace::Svg);
    create(&mut store, "clipPath", ElementNamespace::Svg);
    create(&mut store, "rect", ElementNamespace::Svg);
    create(&mut store, "p:bAz", ElementNamespace::Other);
    // Only names the default spelling misses are recorded.
    assert_eq!(store.element_names.len(), 3);
    let expected =
        "<fooBar></fooBar><clippath></clippath><clipPath></clipPath><rect></rect><p:bAz></p:bAz>";
    assert_eq!(
        crate::serializer::serialize_children(&store, host).unwrap(),
        expected
    );

    let clone = store.clone_node(host, true).unwrap();
    assert_eq!(
        crate::serializer::serialize_children(&store, clone).unwrap(),
        expected
    );
    let mut target = DocumentStore::new();
    let imported = target
        .import_node_from(&store, host, true, false, false, &mut Vec::new())
        .unwrap();
    assert_eq!(
        crate::serializer::serialize_children(&target, imported).unwrap(),
        expected
    );

    store.append_child(store.body(), clone).unwrap();
    store.clear_children(store.body()).unwrap();
    store.reclaim_detached();
    assert!(store.element_names.is_empty());
}
