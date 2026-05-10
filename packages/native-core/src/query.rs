use crate::{DocumentStore, NodeId, NodeKind, StoreError};
use std::fmt;

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum SelectorError {
    Empty,
    Unsupported(String),
    Store(StoreError),
}

impl fmt::Display for SelectorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Empty => write!(f, "selector cannot be empty"),
            Self::Unsupported(selector) => write!(f, "unsupported selector `{selector}`"),
            Self::Store(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for SelectorError {}

impl From<StoreError> for SelectorError {
    fn from(value: StoreError) -> Self {
        Self::Store(value)
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
enum SimpleSelector {
    Universal,
    Id(String),
    Class(String),
    Tag(String),
    TagClass { tag: String, class_name: String },
    AttrExists(String),
    AttrEquals { name: String, value: String },
}

pub fn query_selector(
    store: &DocumentStore,
    root: NodeId,
    selector: &str,
) -> Result<Option<NodeId>, SelectorError> {
    Ok(query_selector_all(store, root, selector)?
        .into_iter()
        .next())
}

pub fn query_selector_all(
    store: &DocumentStore,
    root: NodeId,
    selector: &str,
) -> Result<Vec<NodeId>, SelectorError> {
    let selector = parse_simple_selector(selector)?;
    if let Some(candidates) = indexed_candidates(store, &selector) {
        let result = candidates
            .into_iter()
            .filter(|id| {
                store.is_descendant_of(*id, root).unwrap_or(false)
                    && matches_selector(store, *id, &selector)
            })
            .collect::<Vec<_>>();
        return Ok(result);
    }

    let mut result = Vec::new();
    visit_descendants(store, root, &mut |id| {
        if matches_selector(store, id, &selector) {
            result.push(id);
        }
        Ok(())
    })?;
    Ok(result)
}

fn indexed_candidates(store: &DocumentStore, selector: &SimpleSelector) -> Option<Vec<NodeId>> {
    match selector {
        SimpleSelector::Universal => None,
        SimpleSelector::Id(id) => Some(store.elements_by_id(id)),
        SimpleSelector::Class(class_name) => Some(store.elements_by_class(class_name)),
        SimpleSelector::Tag(tag) => Some(store.elements_by_tag_name(tag)),
        SimpleSelector::TagClass { tag, .. } => Some(store.elements_by_tag_name(tag)),
        SimpleSelector::AttrExists(_) | SimpleSelector::AttrEquals { .. } => None,
    }
}

fn visit_descendants(
    store: &DocumentStore,
    root: NodeId,
    visitor: &mut impl FnMut(NodeId) -> Result<(), SelectorError>,
) -> Result<(), SelectorError> {
    for child in store.children(root)? {
        visitor(child)?;
        visit_descendants(store, child, visitor)?;
    }
    Ok(())
}

fn matches_selector(store: &DocumentStore, id: NodeId, selector: &SimpleSelector) -> bool {
    let Ok(node) = store.node(id) else {
        return false;
    };
    let NodeKind::Element(element) = &node.kind else {
        return false;
    };

    match selector {
        SimpleSelector::Universal => true,
        SimpleSelector::Id(expected) => element.attributes.get("id") == Some(expected),
        SimpleSelector::Class(expected) => element
            .attributes
            .get("class")
            .is_some_and(|class_attr| class_attr.split_ascii_whitespace().any(|c| c == expected)),
        SimpleSelector::Tag(expected) => element.local_name == *expected,
        SimpleSelector::TagClass { tag, class_name } => {
            element.local_name == *tag
                && element.attributes.get("class").is_some_and(|class_attr| {
                    class_attr
                        .split_ascii_whitespace()
                        .any(|class| class == class_name)
                })
        }
        SimpleSelector::AttrExists(name) => element.attributes.contains_key(name),
        SimpleSelector::AttrEquals { name, value } => element.attributes.get(name) == Some(value),
    }
}

fn parse_simple_selector(selector: &str) -> Result<SimpleSelector, SelectorError> {
    let selector = selector.trim();
    if selector.is_empty() {
        return Err(SelectorError::Empty);
    }
    if selector.contains(char::is_whitespace)
        || selector.contains('>')
        || selector.contains('+')
        || selector.contains('~')
        || selector.contains(':')
    {
        return Err(SelectorError::Unsupported(selector.to_string()));
    }

    if let Some(id) = selector.strip_prefix('#') {
        return non_empty(id, selector).map(|id| SimpleSelector::Id(id.to_string()));
    }
    if selector == "*" {
        return Ok(SimpleSelector::Universal);
    }
    if let Some(class_name) = selector.strip_prefix('.') {
        return non_empty(class_name, selector)
            .map(|class_name| SimpleSelector::Class(class_name.to_string()));
    }
    if let Some(attr) = selector.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
        let (name, value) = parse_attribute_selector(attr, selector)?;
        return Ok(match value {
            Some(value) => SimpleSelector::AttrEquals { name, value },
            None => SimpleSelector::AttrExists(name),
        });
    }
    if let Some((tag, class_name)) = selector.split_once('.') {
        non_empty(tag, selector)?;
        non_empty(class_name, selector)?;
        return Ok(SimpleSelector::TagClass {
            tag: tag.to_ascii_lowercase(),
            class_name: class_name.to_string(),
        });
    }

    non_empty(selector, selector).map(|tag| SimpleSelector::Tag(tag.to_ascii_lowercase()))
}

fn parse_attribute_selector(
    attr: &str,
    full_selector: &str,
) -> Result<(String, Option<String>), SelectorError> {
    if attr.is_empty() {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }
    if let Some((name, value)) = attr.split_once('=') {
        non_empty(name, full_selector)?;
        let value = value.trim_matches(['"', '\'']);
        return Ok((name.to_ascii_lowercase(), Some(value.to_string())));
    }
    Ok((attr.to_ascii_lowercase(), None))
}

fn non_empty<'a>(value: &'a str, full_selector: &str) -> Result<&'a str, SelectorError> {
    if value.is_empty() {
        Err(SelectorError::Unsupported(full_selector.to_string()))
    } else {
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::{query_selector, query_selector_all, SelectorError};
    use crate::parse_html_document;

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
        let main = query_selector(&store, body, "main").unwrap().unwrap();
        assert_eq!(query_selector(&store, main, "*").unwrap(), Some(button));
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
    fn rejects_complex_selectors_until_fallback_exists() {
        let store = parse_html_document("<div><span></span></div>").unwrap();

        assert!(matches!(
            query_selector(&store, store.body(), "div span"),
            Err(SelectorError::Unsupported(_))
        ));
    }
}
