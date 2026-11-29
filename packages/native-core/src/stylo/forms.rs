//! Element state for form-related pseudo-classes (:disabled, :required, :read-write,
//! :placeholder-shown, :valid/:invalid, :indeterminate, :default, :in-range, ...),
//! computed from attributes, the tree and the runtime's mirrored control state, after
//! the HTML spec and Chromium.

use stylo_dom::ElementState;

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
    element(store, id)?.attributes.get(name).map(String::as_str)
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

/// Elements below `root` in tree order (not entering shadow trees).
fn descendants(store: &DocumentStore, root: NodeId) -> impl Iterator<Item = NodeId> + '_ {
    let mut stack: Vec<NodeId> = children(store, root).collect();
    stack.reverse();
    std::iter::from_fn(move || {
        let id = stack.pop()?;
        let mut kids: Vec<NodeId> = children(store, id).collect();
        kids.reverse();
        stack.extend(kids);
        Some(id)
    })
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

/// https://html.spec.whatwg.org/#concept-fe-disabled, with optgroup for options.
pub(super) fn is_disabled(store: &DocumentStore, id: NodeId) -> bool {
    let Some(e) = element(store, id) else {
        return false;
    };
    match e.local_name.as_str() {
        "option" => {
            e.attributes.get("disabled").is_some()
                || parent(store, id).is_some_and(|p| {
                    is(store, p, "optgroup") && attr(store, p, "disabled").is_some()
                })
        }
        "optgroup" => e.attributes.get("disabled").is_some(),
        "button" | "input" | "select" | "textarea" | "fieldset" => {
            if e.attributes.get("disabled").is_some() {
                return true;
            }
            // A disabled fieldset ancestor disables it, except inside its first legend.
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
        _ => false,
    }
}

/// The form owner: the `form` attribute's target or the nearest form ancestor; otherwise
/// the document element, as the scope for radio groups.
fn form_scope(store: &DocumentStore, id: NodeId) -> NodeId {
    if let Some(form_id) = attr(store, id, "form") {
        if let Some(form) = store
            .elements_by_id(form_id)
            .into_iter()
            .find(|f| is(store, *f, "form"))
        {
            return form;
        }
    }
    let mut current = parent(store, id);
    while let Some(p) = current {
        if is(store, p, "form") {
            return p;
        }
        current = parent(store, p);
    }
    store.document_element()
}

fn is_checked(store: &DocumentStore, id: NodeId) -> bool {
    store
        .selector_form_state(id)
        .checked
        .unwrap_or_else(|| attr(store, id, "checked").is_some())
}

/// Whether any radio in `id`'s group (same name, same form owner) is checked.
fn radio_group_checked(store: &DocumentStore, id: NodeId) -> bool {
    let Some(name) = attr(store, id, "name").filter(|n| !n.is_empty()) else {
        return is_checked(store, id);
    };
    let scope = form_scope(store, id);
    descendants(store, scope).any(|other| {
        is(store, other, "input")
            && input_type(store, other) == "radio"
            && attr(store, other, "name") == Some(name)
            && form_scope(store, other) == scope
            && is_checked(store, other)
    })
}

fn control_value(store: &DocumentStore, id: NodeId) -> String {
    if let Some(value) = store.control_state(id).and_then(|s| s.value.clone()) {
        return value;
    }
    if is(store, id, "textarea") {
        return children(store, id)
            .filter_map(|c| match &store.node(c).ok()?.kind {
                NodeKind::Text(text) => Some(text.clone()),
                _ => None,
            })
            .collect();
    }
    attr(store, id, "value").unwrap_or("").to_owned()
}

fn select_options(store: &DocumentStore, select: NodeId) -> Vec<NodeId> {
    descendants(store, select)
        .filter(|o| is(store, *o, "option"))
        .collect()
}

/// The option a single-selection select shows as selected, following explicit
/// selectedness, then the `selected` attribute, then the first enabled option.
fn selected_option(store: &DocumentStore, select: NodeId) -> Option<NodeId> {
    let options = select_options(store, select);
    let explicit = |o: &NodeId| store.selector_form_state(*o).selected;
    if options.iter().any(|o| explicit(o).is_some()) {
        return options.iter().copied().find(|o| explicit(o) == Some(true));
    }
    if let Some(o) = options
        .iter()
        .find(|o| attr(store, **o, "selected").is_some())
    {
        return Some(*o);
    }
    if attr(store, select, "multiple").is_some()
        || store.selector_form_state(select).no_selected_option
    {
        return None;
    }
    options.into_iter().find(|o| !is_disabled(store, *o))
}

fn option_value(store: &DocumentStore, option: NodeId) -> String {
    if let Some(value) = attr(store, option, "value") {
        return value.to_owned();
    }
    let text: String = descendants(store, option)
        .filter_map(|c| match &store.node(c).ok()?.kind {
            NodeKind::Text(t) => Some(t.clone()),
            _ => None,
        })
        .collect();
    text.split_ascii_whitespace().collect::<Vec<_>>().join(" ")
}

fn option_select(store: &DocumentStore, option: NodeId) -> Option<NodeId> {
    let p = parent(store, option)?;
    if is(store, p, "select") {
        return Some(p);
    }
    let gp = parent(store, p)?;
    (is(store, p, "optgroup") && is(store, gp, "select")).then_some(gp)
}

fn is_valid_email(value: &str) -> bool {
    let Some((local, domain)) = value.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !local.contains(char::is_whitespace)
        && !domain.is_empty()
        && domain.split('.').all(|label| {
            !label.is_empty()
                && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
                && !label.starts_with('-')
                && !label.ends_with('-')
        })
}

/// Whether the control is a candidate for constraint validation.
fn will_validate(store: &DocumentStore, id: NodeId) -> bool {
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
            !matches!(kind, "hidden" | "reset" | "button" | "image")
                && !(e.attributes.get("readonly").is_some() && is_text_like(kind))
        }
        "textarea" => e.attributes.get("readonly").is_none(),
        "select" => true,
        "button" => !matches!(
            attr(store, id, "type")
                .map(str::to_ascii_lowercase)
                .as_deref(),
            Some("reset" | "button")
        ),
        _ => false,
    }
}

/// Whether a candidate control fails its constraints. Not checked: pattern, step,
/// tooLong/tooShort and date ranges.
fn is_invalid(store: &DocumentStore, id: NodeId) -> bool {
    if store.control_state(id).is_some_and(|s| s.custom_error) {
        return true;
    }
    let required = attr(store, id, "required").is_some();
    if is(store, id, "select") {
        if !required || attr(store, id, "multiple").is_some() {
            return false;
        }
        return match selected_option(store, id) {
            None => true,
            // The placeholder label option: the select's first option child, with an
            // empty value, in a single-row select.
            Some(o) => {
                parent(store, o) == Some(id)
                    && select_options(store, id).first() == Some(&o)
                    && option_value(store, o).is_empty()
                    && attr(store, id, "size")
                        .and_then(|s| s.trim().parse::<u32>().ok())
                        .unwrap_or(1)
                        <= 1
            }
        };
    }
    if is(store, id, "button") {
        return false;
    }
    let kind = if is(store, id, "textarea") {
        "textarea"
    } else {
        input_type(store, id)
    };
    match kind {
        "checkbox" => required && !is_checked(store, id),
        "radio" => required && !radio_group_checked(store, id),
        "file" => {
            required
                && store
                    .control_state(id)
                    .and_then(|s| s.value.as_ref())
                    .is_none_or(|v| v.is_empty())
        }
        "submit" | "color" | "range" => false,
        _ => {
            let value = control_value(store, id);
            if value.is_empty() {
                return required;
            }
            match kind {
                "email" => {
                    if attr(store, id, "multiple").is_some() {
                        value.split(',').any(|v| !is_valid_email(v.trim()))
                    } else {
                        !is_valid_email(&value)
                    }
                }
                "url" => url::Url::parse(&value).is_err(),
                "number" => match value.trim().parse::<f64>() {
                    Ok(v) => out_of_range(store, id, v),
                    Err(_) => false,
                },
                _ => false,
            }
        }
    }
}

fn out_of_range(store: &DocumentStore, id: NodeId, value: f64) -> bool {
    let bound = |name| attr(store, id, name).and_then(|v| v.trim().parse::<f64>().ok());
    bound("min").is_some_and(|min| value < min) || bound("max").is_some_and(|max| value > max)
}

/// Whether `id` is the default button of its form: its first submit button.
fn is_default_button(store: &DocumentStore, id: NodeId) -> bool {
    let is_submit = |b: NodeId| {
        (is(store, b, "button")
            && !matches!(
                attr(store, b, "type")
                    .map(str::to_ascii_lowercase)
                    .as_deref(),
                Some("reset" | "button")
            ))
            || (is(store, b, "input") && matches!(input_type(store, b), "submit" | "image"))
    };
    if !is_submit(id) {
        return false;
    }
    let form = form_scope(store, id);
    if !is(store, form, "form") {
        return false;
    }
    descendants(store, form).find(|b| is_submit(*b) && form_scope(store, *b) == form) == Some(id)
}

/// Whether `id` is editable through `contenteditable` on itself or an ancestor.
fn is_content_editable(store: &DocumentStore, id: NodeId) -> bool {
    let mut current = Some(id);
    while let Some(c) = current {
        if let Some(value) = attr(store, c, "contenteditable") {
            return match value.to_ascii_lowercase().as_str() {
                "" | "true" | "plaintext-only" => true,
                "false" => false,
                _ => {
                    current = parent(store, c);
                    continue;
                }
            };
        }
        current = parent(store, c);
    }
    false
}

/// Form and editing states of an HTML element (`local`), on top of `state`.
pub(super) fn form_states(store: &DocumentStore, id: NodeId, local: &str) -> ElementState {
    let mut state = ElementState::empty();
    let form_control = matches!(
        local,
        "button" | "input" | "select" | "textarea" | "optgroup" | "option" | "fieldset"
    );
    let disabled = form_control && is_disabled(store, id);
    if form_control {
        state |= if disabled {
            ElementState::DISABLED
        } else {
            ElementState::ENABLED
        };
    }
    let readonly = attr(store, id, "readonly").is_some();
    match local {
        "input" => {
            let kind = input_type(store, id);
            if !matches!(
                kind,
                "hidden" | "range" | "color" | "submit" | "reset" | "button" | "image"
            ) {
                state |= if attr(store, id, "required").is_some() {
                    ElementState::REQUIRED
                } else {
                    ElementState::OPTIONAL_
                };
            } else {
                state |= ElementState::OPTIONAL_;
            }
            if is_text_like(kind) && !readonly && !disabled {
                state |= ElementState::READWRITE;
            } else {
                state |= ElementState::READONLY;
            }
            if matches!(
                kind,
                "text" | "search" | "url" | "tel" | "email" | "password" | "number"
            ) && attr(store, id, "placeholder").is_some()
                && control_value(store, id).is_empty()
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
                    } else if !radio_group_checked(store, id) {
                        state |= ElementState::INDETERMINATE;
                    }
                    if attr(store, id, "checked").is_some() {
                        state |= ElementState::DEFAULT;
                    }
                }
                "submit" | "image" if is_default_button(store, id) => {
                    state |= ElementState::DEFAULT;
                }
                _ => {}
            }
            if matches!(kind, "number" | "range") && will_validate(store, id) {
                let has_range = kind == "range"
                    || attr(store, id, "min").is_some()
                    || attr(store, id, "max").is_some();
                if has_range {
                    let value = control_value(store, id).trim().parse::<f64>().ok();
                    state |=
                        if kind == "number" && value.is_some_and(|v| out_of_range(store, id, v)) {
                            ElementState::OUTOFRANGE
                        } else {
                            ElementState::INRANGE
                        };
                }
            }
        }
        "textarea" => {
            state |= if attr(store, id, "required").is_some() {
                ElementState::REQUIRED
            } else {
                ElementState::OPTIONAL_
            };
            state |= if !readonly && !disabled {
                ElementState::READWRITE
            } else {
                ElementState::READONLY
            };
            if attr(store, id, "placeholder").is_some() && control_value(store, id).is_empty() {
                state |= ElementState::PLACEHOLDER_SHOWN;
            }
        }
        "select" => {
            state |= if attr(store, id, "required").is_some() {
                ElementState::REQUIRED
            } else {
                ElementState::OPTIONAL_
            };
            state |= ElementState::READONLY;
        }
        "option" => {
            if option_select(store, id).is_some_and(|s| selected_option(store, s) == Some(id))
                || (option_select(store, id).is_some_and(|s| attr(store, s, "multiple").is_some())
                    && store
                        .selector_form_state(id)
                        .selected
                        .unwrap_or_else(|| attr(store, id, "selected").is_some()))
            {
                state |= ElementState::CHECKED;
            }
            if attr(store, id, "selected").is_some() {
                state |= ElementState::DEFAULT;
            }
        }
        "button" if is_default_button(store, id) => {
            state |= ElementState::DEFAULT;
        }
        "progress" if attr(store, id, "value").is_none() => {
            state |= ElementState::INDETERMINATE;
        }
        _ => {}
    }
    if !matches!(local, "input" | "textarea" | "select") {
        state |= if is_content_editable(store, id) {
            ElementState::READWRITE
        } else {
            ElementState::READONLY
        };
    }
    // Validity: candidates report their own; forms and fieldsets report their controls'.
    if matches!(local, "input" | "textarea" | "select" | "button") {
        if will_validate(store, id) {
            state |= if is_invalid(store, id) {
                ElementState::INVALID
            } else {
                ElementState::VALID
            };
        }
    } else if matches!(local, "form" | "fieldset") {
        let invalid = descendants(store, id).any(|c| {
            matches!(
                element(store, c).map(|e| e.local_name.as_str()),
                Some("input" | "textarea" | "select" | "button")
            ) && (local == "fieldset" || form_scope(store, c) == id)
                && will_validate(store, c)
                && is_invalid(store, c)
        });
        state |= if invalid {
            ElementState::INVALID
        } else {
            ElementState::VALID
        };
    }
    state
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
