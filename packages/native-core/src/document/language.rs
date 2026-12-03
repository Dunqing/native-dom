//! `:lang()`, `:dir()` and `:state()`: an element's language and
//! directionality as HTML defines them, and the custom states the runtime
//! mirrors from `ElementInternals.states`. Matching follows Chromium.

use super::*;

/// An element's directionality.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum Direction {
    Ltr,
    Rtl,
}

#[derive(Clone, Copy, Eq, PartialEq)]
enum DirAttribute {
    Ltr,
    Rtl,
    Auto,
}

/// The element's `dir` attribute. It is an HTML attribute: on an SVG or MathML
/// element it means nothing, and the element inherits its directionality.
fn dir_attribute(element: &ElementData) -> Option<DirAttribute> {
    if element.namespace != ElementNamespace::Html {
        return None;
    }
    let value = element.attributes.get("dir")?;
    if value.eq_ignore_ascii_case("ltr") {
        Some(DirAttribute::Ltr)
    } else if value.eq_ignore_ascii_case("rtl") {
        Some(DirAttribute::Rtl)
    } else if value.eq_ignore_ascii_case("auto") {
        Some(DirAttribute::Auto)
    } else {
        None
    }
}

fn is_html(element: &ElementData, local_name: &str) -> bool {
    element.namespace == ElementNamespace::Html && *element.local_name == *local_name
}

/// Input types whose value decides `dir=auto`.
fn input_uses_value_for_direction(element: &ElementData) -> bool {
    let kind = element.attributes.get("type").unwrap_or("");
    [
        "", "text", "search", "tel", "url", "email", "password", "submit", "reset", "button",
        "hidden",
    ]
    .iter()
    .any(|candidate| kind.eq_ignore_ascii_case(candidate))
        || !is_known_input_type(kind)
}

fn is_known_input_type(kind: &str) -> bool {
    [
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
    ]
    .iter()
    .any(|candidate| kind.eq_ignore_ascii_case(candidate))
}

/// The direction of `c` when its bidi class is strong: left-to-right for
/// class L (which includes U+200E LEFT-TO-RIGHT MARK), right-to-left for R and
/// AL (U+200F RIGHT-TO-LEFT MARK, NKo digits, Arabic signs). Every other class
/// (digits, punctuation, marks, isolates and embeddings) is weak or neutral.
fn strong_direction(c: char) -> Option<Direction> {
    use icu_properties::{props::BidiClass, CodePointMapData};
    if c.is_ascii() {
        // ASCII letters are L; digits, punctuation and controls are weak or neutral.
        return c.is_ascii_alphabetic().then_some(Direction::Ltr);
    }
    match CodePointMapData::<BidiClass>::new().get(c) {
        BidiClass::LeftToRight => Some(Direction::Ltr),
        BidiClass::RightToLeft | BidiClass::ArabicLetter => Some(Direction::Rtl),
        _ => None,
    }
}

/// Elements whose text `dir=auto` doesn't read: `bdi`, `script`, `style`,
/// `textarea` and elements with a valid `dir`.
fn skipped_for_auto_direction(element: &ElementData) -> bool {
    dir_attribute(element).is_some()
        || ["bdi", "script", "style", "textarea"]
            .iter()
            .any(|name| is_html(element, name))
}

fn first_strong_direction(text: &str) -> Option<Direction> {
    text.chars().find_map(strong_direction)
}

impl DocumentStore {
    pub(crate) fn set_custom_states(&mut self, id: NodeId, states: Vec<String>) {
        if self.custom_states(id) == states.as_slice() {
            return;
        }
        #[cfg(feature = "stylo")]
        self.note_style_state(id);
        if states.is_empty() {
            self.custom_states.remove(&id);
        } else {
            self.custom_states.insert(id, states);
        }
    }

    /// The element's custom state set, which `:state()` matches.
    pub(crate) fn custom_states(&self, id: NodeId) -> &[String] {
        self.custom_states.get(&id).map_or(&[], Vec::as_slice)
    }

    /// Whether `:state(name)` matches: `name` is in the element's custom
    /// state set, compared case-sensitively.
    pub(crate) fn has_custom_state(&self, id: NodeId, name: &str) -> bool {
        self.custom_states
            .get(&id)
            .is_some_and(|states| states.iter().any(|state| state == name))
    }

    /// The parent an element inherits language and direction from: its
    /// parent element, or a shadow root's host.
    fn inheritance_parent(&self, id: NodeId) -> Option<NodeId> {
        let parent = self.node(id).ok()?.parent?;
        match self.node(parent).ok()?.kind {
            NodeKind::Element(_) => Some(parent),
            NodeKind::DocumentFragment => self.shadow_host_of(parent),
            _ => None,
        }
    }

    /// The element's language: the `xml:lang` attribute in the XML namespace,
    /// else the `lang` attribute of an HTML or SVG element, of it or its nearest
    /// ancestor that has one, else, for an element in the document, the language
    /// a `<meta http-equiv=content-language>` set. `None` when there is neither.
    pub(crate) fn element_language(&self, id: NodeId) -> Option<&str> {
        let mut current = Some(id);
        let mut last = id;
        while let Some(element_id) = current {
            last = element_id;
            if let Ok(NodeData {
                kind: NodeKind::Element(element),
                ..
            }) = self.node(element_id)
            {
                if self.xml_lang_is_namespaced(element_id, element) {
                    if let Some(value) = element.attributes.get("xml:lang") {
                        return Some(value);
                    }
                }
                if matches!(
                    element.namespace,
                    ElementNamespace::Html | ElementNamespace::Svg
                ) {
                    if let Some(value) = element.attributes.get("lang") {
                        return Some(value);
                    }
                }
            }
            current = self.inheritance_parent(element_id);
        }
        let language = self.content_language.as_deref()?;
        let in_document = self.node(last).ok()?.parent == Some(self.document_node());
        in_document.then_some(language)
    }

    /// Whether the element's `xml:lang` attribute, if it has one, is in the XML
    /// namespace. The store keys attributes by qualified name, so this is
    /// inferred: an XML parser and the HTML parser's foreign-attribute
    /// adjustment (SVG and MathML) put it there; on an HTML element of an HTML
    /// document only `setAttributeNS` does, which the runtime records.
    fn xml_lang_is_namespaced(&self, id: NodeId, element: &ElementData) -> bool {
        !self.is_html_document
            || element.namespace != ElementNamespace::Html
            || (!self.namespaced_xml_lang.is_empty() && self.namespaced_xml_lang.contains(&id))
    }

    /// Records that the element's `xml:lang` attribute was set in the XML
    /// namespace (`setAttributeNS`). Removing the attribute forgets it.
    pub(crate) fn set_xml_lang_namespaced(&mut self, id: NodeId) {
        self.namespaced_xml_lang.insert(id);
    }

    /// Whether `:lang(range)` matches: the element's language equals `range`
    /// or starts with it and a hyphen, ignoring ASCII case. An empty
    /// language matches nothing.
    pub(crate) fn element_matches_lang(&self, id: NodeId, range: &str) -> bool {
        let Some(language) = self.element_language(id) else {
            return false;
        };
        if language.is_empty() || range.is_empty() {
            return false;
        }
        // A non-ASCII language may not have a character boundary at `range.len()`.
        let (Some(prefix), Some(rest)) = (language.get(..range.len()), language.get(range.len()..))
        else {
            return false;
        };
        prefix.eq_ignore_ascii_case(range) && (rest.is_empty() || rest.starts_with('-'))
    }

    /// Whether `:dir(rtl)` matches the element; `:dir(ltr)` matches the rest.
    pub(crate) fn element_is_rtl(&self, id: NodeId) -> bool {
        self.element_directionality(id) == Direction::Rtl
    }

    /// The element's directionality, as `:dir()` matches it.
    pub(crate) fn element_directionality(&self, id: NodeId) -> Direction {
        let mut current = id;
        loop {
            let Ok(NodeData {
                kind: NodeKind::Element(element),
                ..
            }) = self.node(current)
            else {
                return Direction::Ltr;
            };
            match dir_attribute(element) {
                Some(DirAttribute::Ltr) => return Direction::Ltr,
                Some(DirAttribute::Rtl) => return Direction::Rtl,
                Some(DirAttribute::Auto) => return self.auto_directionality(current, element),
                None if is_html(element, "bdi") => {
                    return self.auto_directionality(current, element);
                }
                None if is_html(element, "input")
                    && element
                        .attributes
                        .get("type")
                        .is_some_and(|kind| kind.eq_ignore_ascii_case("tel")) =>
                {
                    return Direction::Ltr;
                }
                None => {}
            }
            match self.inheritance_parent(current) {
                Some(parent) => current = parent,
                None => return Direction::Ltr,
            }
        }
    }

    /// `dir=auto`: the direction of the first strong character in the
    /// control's value, or in the element's text outside `bdi`, `script`,
    /// `style`, `textarea` and elements with a valid `dir`; ltr without one.
    fn auto_directionality(&self, id: NodeId, element: &ElementData) -> Direction {
        if is_html(element, "input") || is_html(element, "textarea") {
            if is_html(element, "input") && !input_uses_value_for_direction(element) {
                return Direction::Ltr;
            }
            let dirty = self
                .control_states
                .get(&id)
                .and_then(|state| state.value.as_deref());
            let direction = match dirty {
                Some(value) => first_strong_direction(value),
                None if is_html(element, "input") => element
                    .attributes
                    .get("value")
                    .and_then(first_strong_direction),
                None => self.descendant_text_direction(id, false),
            };
            return direction.unwrap_or(Direction::Ltr);
        }
        if is_html(element, "slot") {
            if let Some(assigned) = self.slot_assigned_nodes(id, element) {
                return assigned
                    .into_iter()
                    .find_map(|child| self.assigned_node_direction(child))
                    .unwrap_or(Direction::Ltr);
            }
        }
        self.descendant_text_direction(id, true)
            .unwrap_or(Direction::Ltr)
    }

    /// A node assigned to a `dir=auto` slot: a text node's first strong
    /// character, or an element's text as `dir=auto` reads it, unless the
    /// element is itself one the text walk skips.
    fn assigned_node_direction(&self, id: NodeId) -> Option<Direction> {
        match &self.node(id).ok()?.kind {
            NodeKind::Text(text) => first_strong_direction(text),
            NodeKind::Element(element) if !skipped_for_auto_direction(element) => {
                self.descendant_text_direction(id, true)
            }
            _ => None,
        }
    }

    /// The nodes assigned to a slot in a shadow tree, by name: the host's
    /// children whose `slot` attribute (text: none) equals the slot's name,
    /// when the slot is the first in the shadow tree with that name. `None`
    /// when the slot isn't in a shadow tree or nothing is assigned to it.
    /// Manual slot assignment is not supported, as in the style engine.
    fn slot_assigned_nodes(&self, slot: NodeId, element: &ElementData) -> Option<Vec<NodeId>> {
        let mut root = slot;
        while let Some(parent) = self.node(root).ok()?.parent {
            root = parent;
        }
        let host = self.shadow_host_of(root)?;
        let name = element.attributes.get("name").unwrap_or("");
        let slot_name = |id: NodeId| match &self.node(id).ok()?.kind {
            NodeKind::Element(element) if is_html(element, "slot") => {
                Some(element.attributes.get("name").unwrap_or(""))
            }
            _ => None,
        };
        let first = std::iter::successors(self.following_within(root, root), |&id| {
            self.following_within(id, root)
        })
        .find(|&id| slot_name(id) == Some(name))?;
        if first != slot {
            return None;
        }
        let mut assigned = Vec::new();
        let mut child = self.node(host).ok()?.first_child;
        while let Some(id) = child {
            let node = self.node(id).ok()?;
            let slottable_name = match &node.kind {
                NodeKind::Text(_) => Some(""),
                NodeKind::Element(element) => Some(element.attributes.get("slot").unwrap_or("")),
                _ => None,
            };
            if slottable_name == Some(name) {
                assigned.push(id);
            }
            child = node.next_sibling;
        }
        (!assigned.is_empty()).then_some(assigned)
    }

    fn descendant_text_direction(&self, root: NodeId, skip_elements: bool) -> Option<Direction> {
        let mut stack = Vec::new();
        let mut child = self.node(root).ok()?.first_child;
        loop {
            while let Some(id) = child {
                let node = self.node(id).ok()?;
                match &node.kind {
                    NodeKind::Text(text) => {
                        if let Some(direction) = first_strong_direction(text) {
                            return Some(direction);
                        }
                    }
                    NodeKind::Element(element) => {
                        let skipped = skip_elements && skipped_for_auto_direction(element);
                        if !skipped && node.first_child.is_some() {
                            stack.push(node.next_sibling);
                            child = node.first_child;
                            continue;
                        }
                    }
                    _ => {}
                }
                child = node.next_sibling;
            }
            child = stack.pop()?;
        }
    }
}
