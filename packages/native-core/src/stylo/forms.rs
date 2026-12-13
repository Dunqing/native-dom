//! Element state for form-related pseudo-classes (:disabled, :required, :read-write,
//! :placeholder-shown, :valid/:invalid, :indeterminate, :default, :in-range, ...),
//! computed from attributes, the tree and the runtime's mirrored control state, after
//! the HTML spec and Chromium.

use std::{cell::RefCell, rc::Rc};

use rustc_hash::FxHashMap;
use stylo_dom::ElementState;

use super::validity;
pub(crate) use super::validity::set_pattern_evaluator;
use crate::{DocumentStore, ElementData, ElementNamespace, NodeId, NodeKind};

fn element(store: &DocumentStore, id: NodeId) -> Option<&ElementData> {
    match &store.node(id).ok()?.kind {
        NodeKind::Element(element) if element.namespace == ElementNamespace::Html => Some(element),
        _ => None,
    }
}

pub(super) fn is(store: &DocumentStore, id: NodeId, name: &str) -> bool {
    element(store, id).is_some_and(|e| *e.local_name == *name)
}

fn attr<'a>(store: &'a DocumentStore, id: NodeId, name: &str) -> Option<&'a str> {
    element(store, id)?.attributes.get(name)
}

fn parent(store: &DocumentStore, id: NodeId) -> Option<NodeId> {
    store.node(id).ok()?.parent
}

fn children(store: &DocumentStore, id: NodeId) -> impl Iterator<Item = NodeId> + '_ {
    let mut next = store.node(id).ok().and_then(|n| n.first_child);
    std::iter::from_fn(move || {
        let current = next?;
        next = store.node(current).ok().and_then(|n| n.next_sibling);
        Some(current)
    })
}

/// The child of `parent` that is `id` or its ancestor, if `id` is below `parent`.
fn child_below(store: &DocumentStore, id: NodeId, parent: NodeId) -> Option<NodeId> {
    let mut current = id;
    loop {
        let p = self::parent(store, current)?;
        if p == parent {
            return Some(current);
        }
        current = p;
    }
}

/// Whether `child` of `parent` is from `first` to `last` (`None`: the first or last child).
fn in_sibling_range(
    store: &DocumentStore,
    parent: NodeId,
    child: NodeId,
    first: Option<NodeId>,
    last: Option<NodeId>,
) -> bool {
    let mut current = first.or_else(|| children(store, parent).next());
    while let Some(id) = current {
        if id == child {
            return true;
        }
        if Some(id) == last {
            return false;
        }
        current = store.node(id).ok().and_then(|n| n.next_sibling);
    }
    false
}

/// Nodes below `root` in tree order (not entering shadow trees), following the tree links
/// without allocating.
fn descendants(store: &DocumentStore, root: NodeId) -> impl Iterator<Item = NodeId> + '_ {
    let mut next = store.node(root).ok().and_then(|n| n.first_child);
    std::iter::from_fn(move || {
        let current = next?;
        next = following_below(store, current, root);
        Some(current)
    })
}

/// The node after `id` in tree order that is still below `root`: its first child, else
/// the next sibling of it or of its nearest ancestor below `root` that has one.
fn following_below(store: &DocumentStore, id: NodeId, root: NodeId) -> Option<NodeId> {
    let node = store.node(id).ok()?;
    if let Some(child) = node.first_child {
        return Some(child);
    }
    following_subtree_below(store, id, root)
}

/// The node after `id`'s subtree in tree order that is still below `root`: the next
/// sibling of `id` or of its nearest ancestor below `root` that has one.
fn following_subtree_below(store: &DocumentStore, id: NodeId, root: NodeId) -> Option<NodeId> {
    let mut node = store.node(id).ok()?;
    let mut current = id;
    loop {
        if current == root {
            return None;
        }
        if let Some(sibling) = node.next_sibling {
            return Some(sibling);
        }
        current = node.parent?;
        if current == root {
            return None;
        }
        node = store.node(current).ok()?;
    }
}

/// Lookups that the form states of many elements share, made once per style flush (the
/// store does not change while a flush syncs) instead of once per element: without them a
/// flush that recomputes every form state scans a select's options for each option and
/// the whole tree for each radio. A default cache computes each lookup afresh.
#[derive(Default)]
pub(crate) struct FormCache {
    /// A select's selected option (`selected_option`).
    selected: RefCell<FxHashMap<NodeId, Option<NodeId>>>,
    /// Per tree root, its radio groups by name, then by form owner.
    radio_groups: RefCell<FxHashMap<NodeId, RadioGroups>>,
    /// A form's default button (`is_default_button`).
    default_buttons: RefCell<FxHashMap<NodeId, Option<NodeId>>>,
    /// Per tree root, the elements in it with a `form` attribute.
    form_attributes: RefCell<FxHashMap<NodeId, Rc<[NodeId]>>>,
}

type RadioGroups = FxHashMap<Box<str>, Vec<(Option<NodeId>, RadioGroupState)>>;

/// Whether any radio of a group is checked, and whether any is required.
#[derive(Clone, Copy, Default)]
struct RadioGroupState {
    checked: bool,
    required: bool,
}

fn input_type(store: &DocumentStore, id: NodeId) -> &'static str {
    const TYPES: [&str; 22] = [
        "hidden",
        "text",
        "search",
        "tel",
        "url",
        "email",
        "password",
        "date",
        "month",
        "week",
        "time",
        "datetime-local",
        "number",
        "range",
        "color",
        "checkbox",
        "radio",
        "file",
        "submit",
        "image",
        "reset",
        "button",
    ];
    let value = attr(store, id, "type").unwrap_or("");
    TYPES
        .iter()
        .find(|t| t.eq_ignore_ascii_case(value))
        .copied()
        .unwrap_or("text")
}

fn is_text_like(kind: &str) -> bool {
    matches!(
        kind,
        "text"
            | "search"
            | "url"
            | "tel"
            | "email"
            | "password"
            | "date"
            | "month"
            | "week"
            | "time"
            | "datetime-local"
            | "number"
    )
}

/// https://html.spec.whatwg.org/#concept-fe-disabled, with optgroup for options and, as
/// in Chromium, the select for its options and optgroups. Covers
/// form-associated custom elements, which Chromium disables like the other listed
/// elements.
pub(crate) fn is_disabled(store: &DocumentStore, id: NodeId) -> bool {
    let Some(e) = element(store, id) else {
        return false;
    };
    match e.local_name.as_str() {
        "option" => {
            e.attributes.get("disabled").is_some()
                || option_list_ancestor(store, id).is_some_and(|p| {
                    (is(store, p, "optgroup") || is(store, p, "select")) && is_disabled(store, p)
                })
        }
        "optgroup" => {
            e.attributes.get("disabled").is_some()
                || option_list_ancestor(store, id)
                    .is_some_and(|s| is(store, s, "select") && is_disabled(store, s))
        }
        local
            if matches!(
                local,
                "button" | "input" | "select" | "textarea" | "fieldset"
            ) || is_form_associated_custom_element(store, id, local) =>
        {
            e.attributes.get("disabled").is_some() || in_disabled_fieldset(store, id)
        }
        _ => false,
    }
}

/// Chromium: an option or optgroup is also disabled when its select is, and an option
/// through any ancestor optgroup, not only its parent. Both are found as the nearest
/// ancestor that is a select, optgroup, option, datalist or hr; only a select or (for an
/// option) an optgroup counts, so another list element in between cuts the link.
/// Checked against Chromium 158; the spec disables an option only through its parent
/// optgroup.
fn option_list_ancestor(store: &DocumentStore, id: NodeId) -> Option<NodeId> {
    let mut current = parent(store, id);
    while let Some(p) = current {
        if let Some(e) = element(store, p) {
            if matches!(
                e.local_name.as_str(),
                "select" | "optgroup" | "option" | "datalist" | "hr"
            ) {
                return Some(p);
            }
        }
        current = parent(store, p);
    }
    None
}

/// Whether a disabled fieldset ancestor disables `id`: it does unless `id` is inside
/// that fieldset's first legend.
fn in_disabled_fieldset(store: &DocumentStore, id: NodeId) -> bool {
    let mut child = id;
    let mut current = parent(store, id);
    while let Some(p) = current {
        if is(store, p, "fieldset") && attr(store, p, "disabled").is_some() {
            let first_legend = children(store, p).find(|c| is(store, *c, "legend"));
            if first_legend != Some(child) {
                return true;
            }
        }
        child = p;
        current = parent(store, p);
    }
    false
}

/// Whether the HTML element `id` named `local` is a form-associated custom element. The
/// name check first keeps the lookup off other elements.
pub(crate) fn is_form_associated_custom_element(
    store: &DocumentStore,
    id: NodeId,
    local: &str,
) -> bool {
    local.contains('-') && store.is_form_associated_custom_element(id, local)
}

/// The root of `id`'s tree: the document, a shadow root, a fragment or the top of a
/// disconnected subtree.
fn tree_root(store: &DocumentStore, id: NodeId) -> NodeId {
    store.root_node(id).unwrap_or(id)
}

/// The form owner (https://html.spec.whatwg.org/#reset-the-form-owner): with a `form`
/// attribute and connected, the form with that ID in the element's tree, or none;
/// otherwise the parser's form owner or the nearest form ancestor in its tree.
fn form_owner(store: &DocumentStore, id: NodeId, root: NodeId) -> Option<NodeId> {
    if let Some(form_id) = attr(store, id, "form") {
        // Connected: in the document or in a shadow tree of a connected host, where the
        // ID is looked up in that shadow tree.
        if store.is_connected(id).unwrap_or(false) {
            return store
                .element_by_id(root, form_id)
                .ok()
                .flatten()
                .filter(|f| is(store, *f, "form"));
        }
    }
    // The form the parser associated it with wins over a form ancestor, as in Chromium.
    if let Some(form) = store.parser_form_owner(id) {
        return Some(form);
    }
    let mut current = parent(store, id);
    while let Some(p) = current {
        if is(store, p, "form") {
            return Some(p);
        }
        current = parent(store, p);
    }
    None
}

/// The elements whose `:valid` and `:invalid` read `id`'s validity: its fieldset
/// ancestors and its form owner (see `form_states_with_cache`).
pub(super) fn validity_dependents(store: &DocumentStore, id: NodeId) -> Vec<NodeId> {
    let mut dependents = Vec::new();
    let mut current = parent(store, id);
    while let Some(p) = current {
        if is(store, p, "fieldset") {
            dependents.push(p);
        }
        current = parent(store, p);
    }
    dependents.extend(form_of(store, id));
    dependents
}

/// `id`'s form owner.
fn form_of(store: &DocumentStore, id: NodeId) -> Option<NodeId> {
    form_owner(store, id, tree_root(store, id))
}

fn is_checked(store: &DocumentStore, id: NodeId) -> bool {
    store
        .selector_form_state(id)
        .checked
        .unwrap_or_else(|| attr(store, id, "checked").is_some())
}

fn control_value(store: &DocumentStore, id: NodeId) -> String {
    if let Some(value) = store.control_state(id).and_then(|s| s.value.clone()) {
        return value;
    }
    if is(store, id, "textarea") {
        return children(store, id)
            .filter_map(|c| match &store.node(c).ok()?.kind {
                NodeKind::Text(text) => Some(text.as_str()),
                _ => None,
            })
            .collect();
    }
    attr(store, id, "value").unwrap_or("").to_owned()
}

/// A select's list of options, as `HTMLSelectElement.options` lists them.
fn select_options(store: &DocumentStore, select: NodeId) -> Vec<NodeId> {
    store.option_element_ids(select).unwrap_or_default()
}

/// The number of rows a select shows: its `size`, else 4 with `multiple`, else 1.
fn select_display_size(store: &DocumentStore, select: NodeId) -> u32 {
    attr(store, select, "size")
        .and_then(validity::non_negative_integer)
        .and_then(|size| u32::try_from(size).ok())
        .filter(|size| *size > 0)
        .unwrap_or(if attr(store, select, "multiple").is_some() {
            4
        } else {
            1
        })
}

/// `selected_option`, once per select and cache.
fn selected_option_cached(
    store: &DocumentStore,
    select: NodeId,
    cache: &FormCache,
) -> Option<NodeId> {
    if let Some(selected) = cache.selected.borrow().get(&select) {
        return *selected;
    }
    let selected = selected_option(store, select);
    cache.selected.borrow_mut().insert(select, selected);
    selected
}

/// An option's selectedness by itself: set by script or the user, else its `selected`
/// attribute.
fn option_own_selectedness(store: &DocumentStore, option: NodeId) -> bool {
    store
        .selector_form_state(option)
        .selected
        .unwrap_or_else(|| attr(store, option, "selected").is_some())
}

/// Whether an option is disabled by its own `disabled` attribute or a disabled optgroup.
/// Unlike `is_disabled`, a disabled select doesn't count: Chromium still selects the first
/// option of a disabled select.
fn option_disabled_in_list(store: &DocumentStore, option: NodeId) -> bool {
    attr(store, option, "disabled").is_some()
        || option_list_ancestor(store, option)
            .is_some_and(|p| is(store, p, "optgroup") && attr(store, p, "disabled").is_some())
}

/// The option a single-selection select shows as selected, as the runtime's
/// `selectedIndexOfSingleSelect` finds it: the first option with selectedness (set by
/// script or the user, else the `selected` attribute; Chromium keeps the most recently
/// inserted one, see `select-options.ts`), else, for a single-row select that script
/// didn't clear, the first option that isn't disabled.
fn selected_option(store: &DocumentStore, select: NodeId) -> Option<NodeId> {
    let options = select_options(store, select);
    if let Some(o) = options.iter().find(|o| option_own_selectedness(store, **o)) {
        return Some(*o);
    }
    // Only a single-row select falls back to its first enabled option.
    if attr(store, select, "multiple").is_some()
        || select_display_size(store, select) > 1
        || store.selector_form_state(select).no_selected_option
    {
        return None;
    }
    options
        .into_iter()
        .find(|o| !option_disabled_in_list(store, *o))
}

/// Whether `option` is selected (`:checked`, `option.selected`): in a single-selection
/// select, when it is the select's selected option; otherwise (a multiple select, a
/// datalist, no list) by its own selectedness.
fn option_selected(store: &DocumentStore, option: NodeId, cache: &FormCache) -> bool {
    match option_select(store, option) {
        Some(select) if attr(store, select, "multiple").is_none() => {
            selected_option_cached(store, select, cache) == Some(option)
        }
        _ => option_own_selectedness(store, option),
    }
}

fn option_value(store: &DocumentStore, option: NodeId) -> String {
    if let Some(value) = attr(store, option, "value") {
        return value.to_owned();
    }
    // The option's text: its descendant text, leaving out the subtrees of HTML and SVG
    // script elements.
    let mut text = String::new();
    let mut next = store.node(option).ok().and_then(|n| n.first_child);
    while let Some(id) = next {
        match store.node(id).map(|n| &n.kind) {
            Ok(NodeKind::Text(t)) => text.push_str(t),
            Ok(NodeKind::Element(e))
                if *e.local_name == *"script"
                    && matches!(e.namespace, ElementNamespace::Html | ElementNamespace::Svg) =>
            {
                next = following_subtree_below(store, id, option);
                continue;
            }
            _ => {}
        }
        next = following_below(store, id, option);
    }
    text.split_ascii_whitespace().collect::<Vec<_>>().join(" ")
}

/// The select whose list of options holds `option` (`DocumentStore::option_element_ids`):
/// its nearest select ancestor, unless a datalist, an option, an hr or a second optgroup
/// comes first.
fn option_select(store: &DocumentStore, option: NodeId) -> Option<NodeId> {
    let mut optgroups = 0;
    let mut current = parent(store, option);
    while let Some(p) = current {
        match element(store, p).map(|e| e.local_name.as_str()) {
            Some("select") => return Some(p),
            Some("datalist" | "option" | "hr") => return None,
            Some("optgroup") => {
                optgroups += 1;
                if optgroups > 1 {
                    return None;
                }
            }
            _ => {}
        }
        current = parent(store, p);
    }
    None
}

/// Whether the control is a candidate for constraint validation: not barred from it. The
/// runtime's `willValidate` reads this through `BARRED_FROM_VALIDATION`.
pub(crate) fn will_validate(store: &DocumentStore, id: NodeId) -> bool {
    let Some(e) = element(store, id) else {
        return false;
    };
    let mut ancestor = parent(store, id);
    while let Some(p) = ancestor {
        if is(store, p, "datalist") {
            return false;
        }
        ancestor = parent(store, p);
    }
    if is_disabled(store, id) {
        return false;
    }
    match e.local_name.as_str() {
        "input" => {
            let kind = input_type(store, id);
            // Chromium bars a readonly input of any type (ListedElement::RecalcWillValidate),
            // as willValidate reports, though readonly applies only to text-like types.
            !matches!(kind, "hidden" | "reset" | "button" | "image")
                && e.attributes.get("readonly").is_none()
        }
        "textarea" => e.attributes.get("readonly").is_none(),
        "select" => true,
        "button" => !is_reset_or_plain_button(store, id),
        // A form-associated custom element is barred only as any control is, and by
        // `readonly` (HTML "barred from constraint validation").
        local if is_form_associated_custom_element(store, id, local) => {
            e.attributes.get("readonly").is_none()
        }
        _ => false,
    }
}

/// Whether `id` takes part in `:valid` and `:invalid` as a control: a submittable
/// element or a form-associated custom element.
fn is_validated_control(store: &DocumentStore, id: NodeId, local: &str) -> bool {
    matches!(local, "input" | "textarea" | "select" | "button")
        || is_form_associated_custom_element(store, id, local)
}

// ValidityState flags, as `validity()` returns them.
pub(crate) const VALUE_MISSING: u32 = 1 << 0;
pub(crate) const TYPE_MISMATCH: u32 = 1 << 1;
pub(crate) const PATTERN_MISMATCH: u32 = 1 << 2;
pub(crate) const TOO_LONG: u32 = 1 << 3;
pub(crate) const TOO_SHORT: u32 = 1 << 4;
pub(crate) const RANGE_UNDERFLOW: u32 = 1 << 5;
pub(crate) const RANGE_OVERFLOW: u32 = 1 << 6;
pub(crate) const STEP_MISMATCH: u32 = 1 << 7;
pub(crate) const BAD_INPUT: u32 = 1 << 8;
pub(crate) const CUSTOM_ERROR: u32 = 1 << 9;
/// Not a ValidityState flag: `validity_flags` sets it for an element barred from
/// constraint validation (`!will_validate`), so the runtime decides `willValidate` here.
pub(crate) const BARRED_FROM_VALIDATION: u32 = 1 << 16;

/// The input's value as constraint validation sees it: the runtime's current value or the
/// `value` attribute, sanitized for the input's type.
fn input_value(store: &DocumentStore, id: NodeId, kind: &str) -> String {
    if kind == "file" {
        return store
            .control_state(id)
            .and_then(|s| s.value.clone())
            .unwrap_or_default();
    }
    if kind == "range" {
        // Chromium sanitizes a range value against the input's limits, so the value
        // attribute's 50 for max=10 is 10, which is valid.
        let bound = |name, default| {
            attr(store, id, name)
                .and_then(|v| validity::value_as_number(kind, v))
                .unwrap_or(default)
        };
        return validity::sanitize_range(
            &control_value(store, id),
            bound("min", 0.0),
            bound("max", 100.0),
            validity::allowed_step(kind, attr(store, id, "step")),
            step_base(store, id, kind, 0.0),
        );
    }
    validity::sanitize(
        kind,
        control_value(store, id),
        attr(store, id, "multiple").is_some(),
    )
}

/// Whether any radio in `id`'s group is checked and whether any is required, indexing the
/// groups of `id`'s whole tree in `cache` on the first lookup there.
fn radio_group_state(store: &DocumentStore, id: NodeId, cache: &FormCache) -> RadioGroupState {
    let Some(name) = attr(store, id, "name").filter(|n| !n.is_empty()) else {
        return RadioGroupState {
            checked: is_checked(store, id),
            required: attr(store, id, "required").is_some(),
        };
    };
    let root = tree_root(store, id);
    let owner = form_owner(store, id, root);
    let lookup = |groups: &RadioGroups| {
        groups
            .get(name)
            .and_then(|g| g.iter().find(|(o, _)| *o == owner))
            .map(|(_, state)| *state)
    };
    if let Some(groups) = cache.radio_groups.borrow().get(&root) {
        // `id` is a named radio of this tree, so its group was indexed.
        return lookup(groups).unwrap_or_default();
    }
    let mut groups = RadioGroups::default();
    for other in std::iter::once(root).chain(descendants(store, root)) {
        let Some(name) = attr(store, other, "name").filter(|n| !n.is_empty()) else {
            continue;
        };
        if !(is(store, other, "input") && input_type(store, other) == "radio") {
            continue;
        }
        let owner = form_owner(store, other, root);
        let by_owner = groups.entry(name.into()).or_default();
        let index = match by_owner.iter().position(|(o, _)| *o == owner) {
            Some(index) => index,
            None => {
                by_owner.push((owner, RadioGroupState::default()));
                by_owner.len() - 1
            }
        };
        let state = &mut by_owner[index].1;
        state.checked |= is_checked(store, other);
        state.required |= attr(store, other, "required").is_some();
    }
    let state = lookup(&groups).unwrap_or_default();
    cache.radio_groups.borrow_mut().insert(root, groups);
    state
}

/// The radios in `id`'s group (https://html.spec.whatwg.org/#radio-button-group): same
/// tree, same form owner and same non-empty name; only itself when unnamed.
fn radio_group(store: &DocumentStore, id: NodeId) -> Vec<NodeId> {
    let Some(name) = attr(store, id, "name").filter(|n| !n.is_empty()) else {
        return vec![id];
    };
    let root = tree_root(store, id);
    let owner = form_owner(store, id, root);
    std::iter::once(root)
        .chain(descendants(store, root))
        .filter(|other| {
            *other == id
                || (is(store, *other, "input")
                    && input_type(store, *other) == "radio"
                    && attr(store, *other, "name") == Some(name)
                    && form_owner(store, *other, root) == owner)
        })
        .collect()
}

/// The radios that inserting the children of `parent` from `first` to `last` unchecks
/// (`None`: from its first child, to its last child). As in Chromium, an inserted checked
/// radio joins its group when it is connected or has a form owner, and joining checked
/// unchecks the group's other radios; of several checked radios inserted into one group, the
/// last in tree order stays checked. A disconnected radio without a form owner unchecks
/// nothing.
pub(crate) fn radios_unchecked_by_insertion(
    store: &DocumentStore,
    parent: NodeId,
    first: Option<NodeId>,
    last: Option<NodeId>,
) -> Vec<NodeId> {
    let is_named_radio = |id: NodeId| {
        is(store, id, "input")
            && input_type(store, id) == "radio"
            && attr(store, id, "name").is_some_and(|n| !n.is_empty())
    };
    // Walk the inserted subtrees while that visits fewer nodes than there are elements that
    // may be checked (inserting a leaf visits one), in tree order.
    let mut inserted: Vec<NodeId> = Vec::new();
    let mut budget = store.checked_candidates().size_hint().0;
    let mut walked = true;
    let mut top = first.or_else(|| children(store, parent).next());
    'walk: while let Some(child) = top {
        for id in std::iter::once(child).chain(descendants(store, child)) {
            let Some(next) = budget.checked_sub(1) else {
                walked = false;
                break 'walk;
            };
            budget = next;
            if is_named_radio(id) && is_checked(store, id) {
                inserted.push(id);
            }
        }
        if Some(child) == last {
            break;
        }
        top = store.node(child).ok().and_then(|n| n.next_sibling);
    }
    if !walked {
        // The store knows every element that may be checked, so look among those for
        // inserted ones.
        inserted = store
            .checked_candidates()
            .filter(|&id| {
                // Tree links first: they rule out most candidates without an attribute
                // lookup.
                child_below(store, id, parent).is_some_and(|child| {
                    first == Some(child)
                        || last == Some(child)
                        || in_sibling_range(store, parent, child, first, last)
                }) && is_named_radio(id)
                    && is_checked(store, id)
            })
            .collect();
        if inserted.len() > 1 {
            // Tree order: Node.DOCUMENT_POSITION_FOLLOWING is 4.
            inserted.sort_by(|a, b| {
                match store.compare_document_position(*a, *b).unwrap_or(0) & 4 {
                    0 => std::cmp::Ordering::Greater,
                    _ => std::cmp::Ordering::Less,
                }
            });
        }
    }
    let mut unchecked: Vec<NodeId> = Vec::new();
    let checked =
        |id: NodeId, unchecked: &[NodeId]| is_checked(store, id) && !unchecked.contains(&id);
    for &radio in inserted.iter().rev() {
        if !checked(radio, &unchecked)
            || !(store.is_connected(radio).unwrap_or(false) || form_of(store, radio).is_some())
        {
            continue;
        }
        for other in radio_group(store, radio) {
            if other != radio && checked(other, &unchecked) {
                unchecked.push(other);
            }
        }
    }
    unchecked
}

/// A steppable input's value against its range and step, as the HTML Standard defines
/// them.
struct RangeCheck {
    underflow: bool,
    overflow: bool,
    step_mismatch: bool,
    /// The input has a minimum or a maximum.
    has_limits: bool,
    /// The value parses as a number.
    has_value: bool,
}

/// The step base: the `min` attribute, else the `value` attribute, else the type's default
/// (a range input's default minimum of 0 is no `min` attribute here).
fn step_base(store: &DocumentStore, id: NodeId, kind: &str, default_base: f64) -> f64 {
    ["min", "value"]
        .into_iter()
        .find_map(|name| attr(store, id, name).and_then(|v| validity::value_as_number(kind, v)))
        .unwrap_or(default_base)
}

fn range_check(store: &DocumentStore, id: NodeId, kind: &str, value: &str) -> Option<RangeCheck> {
    let (_, _, default_base) = validity::step_parameters(kind)?;
    let bound = |name| attr(store, id, name).and_then(|v| validity::value_as_number(kind, v));
    let (mut min, mut max) = (bound("min"), bound("max"));
    if kind == "range" {
        // As in Chromium, a range maximum below the minimum is the minimum.
        let low = min.unwrap_or(0.0);
        min = Some(low);
        max = Some(max.unwrap_or(100.0).max(low));
    }
    let has_limits = min.is_some() || max.is_some();
    let Some(number) = validity::value_as_number(kind, value) else {
        return Some(RangeCheck {
            underflow: false,
            overflow: false,
            step_mismatch: false,
            has_limits,
            has_value: false,
        });
    };
    let mut underflow = min.is_some_and(|min| number < min);
    let mut overflow = max.is_some_and(|max| number > max);
    // A time range may wrap past midnight: then only the gap between them is out of range.
    if let (Some(min), Some(max)) = (min, max) {
        if kind == "time" && min > max {
            underflow = number < min && number > max;
            overflow = underflow;
        }
    }
    let step = validity::allowed_step(kind, attr(store, id, "step"));
    let step_mismatch = step.is_some_and(|step| {
        let base = step_base(store, id, kind, default_base);
        let offset = (number - base) / step;
        (offset - offset.round()).abs() > 1e-9 * offset.abs().max(1.0)
    });
    Some(RangeCheck {
        underflow,
        overflow,
        step_mismatch,
        has_limits,
        has_value: true,
    })
}

/// Whether a `required` text control has no value, as Chromium checks it: a control that
/// is disabled or read-only doesn't need one.
fn text_value_missing(store: &DocumentStore, id: NodeId, value: &str) -> bool {
    attr(store, id, "required").is_some()
        && attr(store, id, "readonly").is_none()
        && !is_disabled(store, id)
        && value.is_empty()
}

fn length_flags(store: &DocumentStore, id: NodeId, value: &str) -> u32 {
    // tooShort and tooLong apply only to a value the user edited: Chromium reports neither
    // for a value set by script.
    if value.is_empty() || !store.control_state(id).is_some_and(|s| s.edited) {
        return 0;
    }
    let length = value.encode_utf16().count();
    let limit = |name| attr(store, id, name).and_then(validity::non_negative_integer);
    let mut flags = 0;
    if limit("maxlength").is_some_and(|max| length > max) {
        flags |= TOO_LONG;
    }
    if limit("minlength").is_some_and(|min| length < min) {
        flags |= TOO_SHORT;
    }
    flags
}

/// The input types `minlength` and `maxlength` (and `pattern`) apply to.
fn is_text_field(kind: &str) -> bool {
    matches!(
        kind,
        "email" | "password" | "search" | "tel" | "text" | "url"
    )
}

/// The element's ValidityState as flags (`VALUE_MISSING`, ...), whether or not it is a
/// candidate for constraint validation: the single source for `:valid`, `:invalid` and the
/// runtime's `validity`. `patternMismatch` comes from the runtime's evaluator (see
/// `validity::pattern_mismatch`).
pub(crate) fn validity(store: &DocumentStore, id: NodeId) -> u32 {
    validity_cached(store, id, &FormCache::default())
}

/// `validity`, sharing the lookups in `cache`.
fn validity_cached(store: &DocumentStore, id: NodeId, cache: &FormCache) -> u32 {
    let mut flags = 0;
    if store.control_state(id).is_some_and(|s| s.custom_error) {
        flags |= CUSTOM_ERROR;
    }
    let Some(e) = element(store, id) else {
        return flags;
    };
    let required = e.attributes.get("required").is_some();
    match e.local_name.as_str() {
        "select" if required && select_value_missing(store, id, cache) => {
            flags |= VALUE_MISSING;
        }
        "textarea" => {
            let value = control_value(store, id);
            if text_value_missing(store, id, &value) {
                flags |= VALUE_MISSING;
            }
            flags |= length_flags(store, id, &value);
        }
        "input" => {
            let kind = input_type(store, id);
            let value = input_value(store, id, kind);
            let missing = match kind {
                "checkbox" => required && !is_checked(store, id),
                // Any required radio in the group makes the group need a checked one. As
                // in Chromium, a radio without a name is never in a required group.
                "radio" if attr(store, id, "name").is_some_and(|n| !n.is_empty()) => {
                    let group = radio_group_state(store, id, cache);
                    group.required && !group.checked
                }
                "file" => required && value.is_empty(),
                _ if is_text_like(kind) => text_value_missing(store, id, &value),
                _ => false,
            };
            if missing {
                flags |= VALUE_MISSING;
            }
            if kind == "number" && store.control_state(id).is_some_and(|state| state.bad_input) {
                flags |= BAD_INPUT;
            }
            if value.is_empty() || kind == "file" {
                return flags;
            }
            let multiple = e.attributes.get("multiple").is_some();
            let type_mismatch = match kind {
                "email" if multiple => value.split(',').any(|v| !validity::is_valid_email(v)),
                "email" => !validity::is_valid_email(&value),
                "url" => !validity::is_valid_url(&value),
                _ => false,
            };
            if type_mismatch {
                flags |= TYPE_MISMATCH;
            }
            if let Some(range) = range_check(store, id, kind, &value) {
                if range.underflow {
                    flags |= RANGE_UNDERFLOW;
                }
                if range.overflow {
                    flags |= RANGE_OVERFLOW;
                }
                if range.step_mismatch {
                    flags |= STEP_MISMATCH;
                }
            }
            if is_text_field(kind) {
                flags |= length_flags(store, id, &value);
                if let Some(pattern) = e.attributes.get("pattern") {
                    // Each address of a multiple email input must match on its own.
                    let mismatch = if kind == "email" && multiple {
                        value
                            .split(',')
                            .any(|v| validity::pattern_mismatch(pattern, v))
                    } else {
                        validity::pattern_mismatch(pattern, &value)
                    };
                    if mismatch {
                        flags |= PATTERN_MISMATCH;
                    }
                }
            }
        }
        _ => {}
    }
    flags
}

/// A required select is missing its value when no option is selected, or the only
/// selected one is its placeholder label option: the select's first list item, an option
/// child with an empty value, in a single-row select.
fn select_value_missing(store: &DocumentStore, id: NodeId, cache: &FormCache) -> bool {
    if attr(store, id, "multiple").is_some() {
        return !select_options(store, id)
            .into_iter()
            .any(|o| option_own_selectedness(store, o));
    }
    match selected_option_cached(store, id, cache) {
        None => true,
        Some(o) => {
            // Chromium: the placeholder label option is the select's first list item,
            // so an `<hr>` or optgroup before it makes it an ordinary option.
            parent(store, o) == Some(id)
                && children(store, id).find(|c| {
                    element(store, *c).is_some_and(|e| {
                        matches!(e.local_name.as_str(), "option" | "optgroup" | "hr")
                    })
                }) == Some(o)
                && option_value(store, o).is_empty()
                && select_display_size(store, id) == 1
        }
    }
}

fn is_invalid(store: &DocumentStore, id: NodeId, cache: &FormCache) -> bool {
    validity_cached(store, id, cache) != 0
}

/// Whether a `<button>`'s type is reset or button, which makes it no submit button.
fn is_reset_or_plain_button(store: &DocumentStore, id: NodeId) -> bool {
    attr(store, id, "type")
        .is_some_and(|t| t.eq_ignore_ascii_case("reset") || t.eq_ignore_ascii_case("button"))
}

fn is_submit_button(store: &DocumentStore, id: NodeId) -> bool {
    (is(store, id, "button") && !is_reset_or_plain_button(store, id))
        || (is(store, id, "input") && matches!(input_type(store, id), "submit" | "image"))
}

/// Whether `id` is the default button of its form: its first submit button.
fn is_default_button(store: &DocumentStore, id: NodeId, cache: &FormCache) -> bool {
    if !is_submit_button(store, id) {
        return false;
    }
    let Some(form) = form_of(store, id) else {
        return false;
    };
    if let Some(default) = cache.default_buttons.borrow().get(&form) {
        return *default == Some(id);
    }
    let owned_submit = |b: &NodeId| is_submit_button(store, *b) && form_of(store, *b) == Some(form);
    let mut default = descendants(store, form).find(owned_submit);
    // A submit button outside the form that names it in its `form` attribute comes first
    // when it precedes the form's own in tree order.
    if attr(store, form, "id").is_some_and(|i| !i.is_empty()) {
        let elements = form_attribute_elements(store, tree_root(store, form), cache);
        // Node.DOCUMENT_POSITION_PRECEDING is 2.
        if let Some(b) = elements.iter().copied().find(owned_submit) {
            if default.is_none_or(|d| store.compare_document_position(d, b).unwrap_or(0) & 2 != 0) {
                default = Some(b);
            }
        }
    }
    cache.default_buttons.borrow_mut().insert(form, default);
    default == Some(id)
}

/// Whether `id` is editable through `contenteditable` on itself or an ancestor.
/// With `designMode` on, every element in the document is, `contenteditable=false` or not
/// (Chromium 158).
pub(crate) fn is_content_editable(store: &DocumentStore, id: NodeId) -> bool {
    if store.design_mode() && store.is_connected(id).unwrap_or(false) {
        return true;
    }
    let mut current = Some(id);
    while let Some(c) = current {
        if let Some(value) = attr(store, c, "contenteditable") {
            if is_editable_keyword(value) {
                return true;
            }
            if value.eq_ignore_ascii_case("false") {
                return false;
            }
        }
        current = parent(store, c);
    }
    false
}

fn is_editable_keyword(value: &str) -> bool {
    value.is_empty()
        || value.eq_ignore_ascii_case("true")
        || value.eq_ignore_ascii_case("plaintext-only")
}

/// Whether `id` is an editing host: an HTML element whose `contenteditable` makes it
/// editable while its parent is not.
#[cfg(feature = "layout")]
pub(crate) fn is_editing_host(store: &DocumentStore, id: NodeId) -> bool {
    let editable_attr = attr(store, id, "contenteditable").is_some_and(is_editable_keyword);
    // `attr` reads only HTML elements.
    editable_attr && !parent(store, id).is_some_and(|p| is_content_editable(store, p))
}

/// Form and editing states of an HTML element (`local`).
pub(super) fn form_states(
    store: &DocumentStore,
    id: NodeId,
    local: &str,
    cache: &FormCache,
) -> ElementState {
    form_states_with_cache(store, id, local, ElementState::all(), cache)
}

/// `form_states`, skipping the costlier states outside `want` (validity, ranges, `:default`,
/// a radio group's `:indeterminate` and an editable element's `:read-write`): those may be
/// missing from the result. Shares the lookups in `cache` (one query's matching shares
/// one).
pub(crate) fn form_states_with_cache(
    store: &DocumentStore,
    id: NodeId,
    local: &str,
    want: ElementState,
    cache: &FormCache,
) -> ElementState {
    let mut state = ElementState::empty();
    let form_control = matches!(
        local,
        "button" | "input" | "select" | "textarea" | "optgroup" | "option" | "fieldset"
    ) || is_form_associated_custom_element(store, id, local);
    let disabled = form_control && is_disabled(store, id);
    if form_control {
        state |= if disabled {
            ElementState::DISABLED
        } else {
            ElementState::ENABLED
        };
    }
    let readonly = attr(store, id, "readonly").is_some();
    let required_or_optional = |applies: bool| {
        if applies && attr(store, id, "required").is_some() {
            ElementState::REQUIRED
        } else {
            ElementState::OPTIONAL_
        }
    };
    match local {
        "input" => {
            let kind = input_type(store, id);
            let excluded = matches!(
                kind,
                "hidden" | "range" | "color" | "submit" | "reset" | "button" | "image"
            );
            state |= required_or_optional(!excluded);
            if is_text_like(kind) && !readonly && !disabled {
                state |= ElementState::READWRITE;
            } else {
                state |= ElementState::READONLY;
            }
            if matches!(
                kind,
                "text" | "search" | "url" | "tel" | "email" | "password" | "number"
            ) && attr(store, id, "placeholder").is_some()
                // The sanitized value: a number input's "v" is empty.
                && input_value(store, id, kind).is_empty()
            {
                state |= ElementState::PLACEHOLDER_SHOWN;
            }
            match kind {
                "checkbox" => {
                    if is_checked(store, id) {
                        state |= ElementState::CHECKED;
                    }
                    if store.control_state(id).is_some_and(|s| s.indeterminate) {
                        state |= ElementState::INDETERMINATE;
                    }
                    if attr(store, id, "checked").is_some() {
                        state |= ElementState::DEFAULT;
                    }
                }
                "radio" => {
                    if is_checked(store, id) {
                        state |= ElementState::CHECKED;
                    } else if want.contains(ElementState::INDETERMINATE)
                        && !radio_group_state(store, id, cache).checked
                    {
                        state |= ElementState::INDETERMINATE;
                    }
                    if attr(store, id, "checked").is_some() {
                        state |= ElementState::DEFAULT;
                    }
                }
                "submit" | "image"
                    if want.contains(ElementState::DEFAULT)
                        && is_default_button(store, id, cache) =>
                {
                    state |= ElementState::DEFAULT;
                }
                _ => {}
            }
            // Chromium: an empty steppable value is in range; one with a value is in or
            // out of range only when the input has a minimum or a maximum.
            if want.intersects(ElementState::INRANGE | ElementState::OUTOFRANGE)
                && validity::step_parameters(kind).is_some()
                && will_validate(store, id)
            {
                let value = input_value(store, id, kind);
                if let Some(range) = range_check(store, id, kind, &value) {
                    if !range.has_value {
                        state |= ElementState::INRANGE;
                    } else if range.has_limits {
                        state |= if range.underflow || range.overflow {
                            ElementState::OUTOFRANGE
                        } else {
                            ElementState::INRANGE
                        };
                    }
                }
            }
        }
        "textarea" => {
            state |= required_or_optional(true);
            state |= if !readonly && !disabled {
                ElementState::READWRITE
            } else {
                ElementState::READONLY
            };
            if attr(store, id, "placeholder").is_some() && control_value(store, id).is_empty() {
                state |= ElementState::PLACEHOLDER_SHOWN;
            }
        }
        // A select is :read-write only where it is editable (Chromium 158: inside an
        // editing host), as the elements below.
        "select" => {
            state |= required_or_optional(true);
        }
        "option" => {
            if option_selected(store, id, cache) {
                state |= ElementState::CHECKED;
            }
            if attr(store, id, "selected").is_some() {
                state |= ElementState::DEFAULT;
            }
        }
        "button" => {
            // Chromium matches :optional on buttons.
            state |= ElementState::OPTIONAL_;
            if want.contains(ElementState::DEFAULT) && is_default_button(store, id, cache) {
                state |= ElementState::DEFAULT;
            }
        }
        "progress" if attr(store, id, "value").is_none() => {
            state |= ElementState::INDETERMINATE;
        }
        _ => {}
    }
    if !matches!(local, "input" | "textarea")
        && want.intersects(ElementState::READWRITE | ElementState::READONLY)
    {
        state |= if is_content_editable(store, id) {
            ElementState::READWRITE
        } else {
            ElementState::READONLY
        };
    }
    // Validity: candidates report their own; forms and fieldsets report their controls'.
    if !want.intersects(ElementState::VALID | ElementState::INVALID) {
        return state;
    }
    if is_validated_control(store, id, local) {
        if will_validate(store, id) {
            state |= if is_invalid(store, id, cache) {
                ElementState::INVALID
            } else {
                ElementState::VALID
            };
        }
    } else if matches!(local, "form" | "fieldset") {
        let invalid_control = |c: NodeId| {
            element(store, c).is_some_and(|e| is_validated_control(store, c, &e.local_name))
                && (local == "fieldset" || form_of(store, c) == Some(id))
                && will_validate(store, c)
                && is_invalid(store, c, cache)
        };
        let mut invalid = descendants(store, id).any(invalid_control);
        // A form also owns the controls elsewhere in its tree that name its id in their
        // `form` attribute.
        if !invalid && local == "form" && attr(store, id, "id").is_some_and(|i| !i.is_empty()) {
            invalid = form_attribute_elements(store, tree_root(store, id), cache)
                .iter()
                .any(|c| invalid_control(*c));
        }
        state |= if invalid {
            ElementState::INVALID
        } else {
            ElementState::VALID
        };
    }
    state
}

/// The elements of `root`'s tree with a `form` attribute, once per tree and cache.
fn form_attribute_elements(store: &DocumentStore, root: NodeId, cache: &FormCache) -> Rc<[NodeId]> {
    if let Some(elements) = cache.form_attributes.borrow().get(&root) {
        return elements.clone();
    }
    let elements: Rc<[NodeId]> = descendants(store, root)
        .filter(|c| attr(store, *c, "form").is_some())
        .collect();
    cache
        .form_attributes
        .borrow_mut()
        .insert(root, elements.clone());
    elements
}

/// Whether a change at `id` can change other elements' form states: it is inside (or is)
/// a form, fieldset, select, optgroup or datalist.
pub(super) fn in_form_context(store: &DocumentStore, id: NodeId) -> bool {
    let mut current = Some(id);
    while let Some(c) = current {
        if element(store, c).is_some_and(|e| {
            matches!(
                e.local_name.as_str(),
                "form" | "fieldset" | "select" | "optgroup" | "datalist"
            )
        }) {
            return true;
        }
        current = parent(store, c);
    }
    false
}

/// Whether an element entering or leaving a tree can change other elements' form states
/// wherever it is: a named radio (its group), a form (the owner of the controls naming it
/// in their `form` attribute) or an element with a `form` attribute (that form's
/// validity).
pub(super) fn groups_with_others(store: &DocumentStore, id: NodeId, local: &str) -> bool {
    let Some(e) = element(store, id) else {
        return false;
    };
    local == "form"
        || e.attributes.get("form").is_some()
        || (local == "input"
            && input_type(store, id) == "radio"
            && e.attributes.get("name").is_some_and(|n| !n.is_empty()))
}

/// Elements whose form states depend on other elements, so they are recomputed when a
/// change touches a form-related element.
pub(super) fn has_dependent_state(local: &str) -> bool {
    matches!(
        local,
        "input"
            | "select"
            | "textarea"
            | "button"
            | "option"
            | "optgroup"
            | "form"
            | "fieldset"
            | "progress"
    )
}
