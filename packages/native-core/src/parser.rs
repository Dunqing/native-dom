use crate::node::{ElementNamespace, NodeKind};
use crate::serializer::serialized_tag_name;
use crate::{DocumentStore, NodeId, StoreError};
use html5ever::tendril::TendrilSink;
use html5ever::{local_name, ns, Attribute, LocalName, Namespace, QualName};

mod cache;
mod sink;
pub use cache::parse_html_document_cached;
use sink::HtmlSink;

pub fn parse_html_document(html: &str) -> Result<DocumentStore, StoreError> {
    let mut store = DocumentStore::new_empty_document();
    let document = store.document_node();
    let output = html5ever::parse_document(HtmlSink::new(&mut store, document), Default::default())
        .one(html);
    if let Some(error) = output.error {
        return Err(error);
    }
    normalize_malformed_table_content(&mut store, document)?;
    store.refresh_document_pointers();
    store.shrink_after_parse();
    Ok(store)
}

/// Parses `html` as a whole document into `store`'s own document node, after removing the
/// node's children, as `document.open()` followed by `document.write()` does. The removed
/// nodes stay in the store as detached trees, so the runtime's wrappers of them keep naming
/// them, and the parsed nodes take fresh or freed ids, never one of theirs.
pub fn parse_html_document_into(store: &mut DocumentStore, html: &str) -> Result<(), StoreError> {
    let document = store.document_node();
    store.clear_children(document)?;
    // The parser decides the mode from the new markup's doctype.
    store.quirks_mode = false;
    let output =
        html5ever::parse_document(HtmlSink::new(store, document), Default::default()).one(html);
    let result = match output.error {
        Some(error) => Err(error),
        None => normalize_malformed_table_content(store, document),
    };
    store.refresh_document_pointers();
    result
}

pub fn parse_html_fragment(
    html: &str,
    context: impl Into<FragmentContext>,
) -> Result<DocumentStore, StoreError> {
    let mut store = DocumentStore::new_empty_document();
    let document = store.document_node();
    parse_fragment_into(&mut store, document, html, context.into())?;
    store.refresh_document_pointers();
    Ok(store)
}

pub fn create_html_fragment(
    store: &mut DocumentStore,
    html: &str,
    context: impl Into<FragmentContext>,
) -> Result<NodeId, StoreError> {
    let context = context.into();
    let fragment = store.create_document_fragment();
    if html.is_empty() && context.parses_empty_markup_to_nothing() {
        return Ok(fragment);
    }
    // A fragment isn't in the document: its parse leaves the document's pointers as they
    // were.
    parse_fragment_into(store, fragment, html, context)?;
    Ok(fragment)
}

pub fn set_html_fragment(
    store: &mut DocumentStore,
    parent: NodeId,
    html: &str,
    context: impl Into<FragmentContext>,
) -> Result<(), StoreError> {
    let context = context.into();
    // Clearing children refreshes the document's pointers itself when `parent` is the
    // document or its root element.
    store.clear_children(parent)?;
    if html.is_empty() && context.parses_empty_markup_to_nothing() {
        return Ok(());
    }
    let result = parse_fragment_into(store, parent, html, context);
    refresh_pointers_after_insertion(store, parent);
    result
}

pub fn insert_html_fragment(
    store: &mut DocumentStore,
    parent: NodeId,
    reference: Option<NodeId>,
    html: &str,
    context: impl Into<FragmentContext>,
) -> Result<bool, StoreError> {
    let context = context.into();
    store.node(parent)?;
    if let Some(reference) = reference {
        store.node(reference)?;
    }
    if html.is_empty() && context.parses_empty_markup_to_nothing() {
        // What inserting an empty fragment checks before finding nothing to insert.
        return match store.node(parent)?.kind {
            NodeKind::Element(_) | NodeKind::Document | NodeKind::DocumentFragment => Ok(false),
            _ => Err(StoreError::InvalidParent(parent)),
        };
    }

    let fragment = store.create_document_fragment();
    let result = parse_fragment_into(store, fragment, html, context)
        .and_then(|()| store.insert_document_fragment(parent, fragment, reference));
    refresh_pointers_after_insertion(store, parent);
    result
}

pub fn replace_with_html_fragment(
    store: &mut DocumentStore,
    node: NodeId,
    html: &str,
    context: impl Into<FragmentContext>,
) -> Result<bool, StoreError> {
    let Some(parent) = store.node(node)?.parent else {
        return Ok(false);
    };
    let context = context.into();
    // Parse first, then replace as the DOM Standard does: the node goes before the
    // fragment comes in, which live ranges and NodeIterators observe.
    let fragment = if html.is_empty() && context.parses_empty_markup_to_nothing() {
        None
    } else {
        let fragment = store.create_document_fragment();
        parse_fragment_into(store, fragment, html, context)?;
        Some(fragment)
    };
    let reference = store.node(node)?.next_sibling;
    store.remove_child(parent, node)?;
    if let Some(fragment) = fragment {
        store.insert_document_fragment(parent, fragment, reference)?;
    }
    refresh_pointers_after_insertion(store, parent);
    Ok(true)
}

/// The document's head and body pointers name children of its root element: only a change
/// to the document's or the root's children can move them.
fn refresh_pointers_after_insertion(store: &mut DocumentStore, parent: NodeId) {
    if parent == store.document_node() || parent == store.document_element() {
        store.refresh_document_pointers();
    }
}

/// The context element of a fragment parse: its qualified name, with the SVG name in its
/// adjusted case (`foreignObject`), and the attributes the tree builder reads from it (a
/// MathML `annotation-xml` element's `encoding`, which makes it an HTML integration point).
pub struct FragmentContext {
    name: QualName,
    attributes: Vec<Attribute>,
}

impl FragmentContext {
    /// Whether empty markup parses to no nodes in this context. In an HTML `html` element,
    /// the end of input still inserts a head and a body.
    fn parses_empty_markup_to_nothing(&self) -> bool {
        !(self.name.ns == ns!(html) && self.name.local == local_name!("html"))
    }

    /// An HTML element named `local_name`.
    pub fn html(local_name: &str) -> Self {
        // Callers pass lowercase names; lowercasing only the others keeps a known
        // name a static atom with no allocation.
        let local_name = if local_name.bytes().any(|byte| byte.is_ascii_uppercase()) {
            LocalName::from(local_name.to_ascii_lowercase())
        } else {
            LocalName::from(local_name)
        };
        Self::html_atom(local_name)
    }

    fn html_atom(local_name: LocalName) -> Self {
        Self {
            name: QualName::new(None, ns!(html), local_name),
            attributes: Vec::new(),
        }
    }

    /// The context `node` gives a fragment parse: the element itself, in its namespace.
    /// `other_namespace` is the namespace URI of an element outside HTML, SVG and MathML,
    /// which the store doesn't keep (`None` or empty: no namespace). With `html_as_body`, a
    /// node that isn't an element, or an HTML `html` element, gives a `body` context, as
    /// insertAdjacentHTML, the outerHTML setter and createContextualFragment use.
    pub fn for_node(
        store: &DocumentStore,
        node: NodeId,
        other_namespace: Option<&str>,
        html_as_body: bool,
    ) -> Result<Self, StoreError> {
        let element = match &store.node(node)?.kind {
            NodeKind::Element(element) => element,
            _ if html_as_body => return Ok(Self::html_atom(local_name!("body"))),
            NodeKind::Document => return Ok(Self::html_atom(local_name!("html"))),
            NodeKind::DocumentFragment => return Ok(Self::html_atom(local_name!("div"))),
            _ => return Err(StoreError::InvalidParent(node)),
        };
        Ok(match element.namespace {
            ElementNamespace::Html => {
                if html_as_body && element.local_name == local_name!("html") {
                    Self::html_atom(local_name!("body"))
                } else {
                    Self::html_atom(element.local_name.clone())
                }
            }
            ElementNamespace::Svg => Self {
                name: QualName::new(
                    None,
                    ns!(svg),
                    LocalName::from(serialized_tag_name(element)),
                ),
                attributes: Vec::new(),
            },
            ElementNamespace::MathMl => {
                let mut attributes = Vec::new();
                if element.local_name == local_name!("annotation-xml") {
                    if let Some(encoding) = element.attributes.get("encoding") {
                        attributes.push(Attribute {
                            name: QualName::new(None, ns!(), local_name!("encoding")),
                            value: encoding.into(),
                        });
                    }
                }
                Self {
                    name: QualName::new(None, ns!(mathml), element.local_name.clone()),
                    attributes,
                }
            }
            ElementNamespace::Other => Self {
                name: QualName::new(
                    None,
                    Namespace::from(other_namespace.unwrap_or("")),
                    element.local_name.clone(),
                ),
                attributes: Vec::new(),
            },
        })
    }
}

impl From<&str> for FragmentContext {
    fn from(local_name: &str) -> Self {
        Self::html(local_name)
    }
}

/// Parses `html` in `context` and appends the result to `parent`'s children.
fn parse_fragment_into(
    store: &mut DocumentStore,
    parent: NodeId,
    html: &str,
    context: FragmentContext,
) -> Result<(), StoreError> {
    let output = html5ever::parse_fragment(
        HtmlSink::new(store, parent),
        Default::default(),
        context.name,
        context.attributes,
        false,
    )
    .one(html);
    if let Some(error) = output.error {
        return Err(error);
    }
    unwrap_fragment_document_element(store, parent)?;
    normalize_malformed_table_content(store, parent)
}

fn unwrap_fragment_document_element(
    store: &mut DocumentStore,
    parent: NodeId,
) -> Result<(), StoreError> {
    let Some(wrapper) = store.node(parent)?.first_child else {
        return Ok(());
    };
    if store.node(wrapper)?.next_sibling.is_some() || !store.is_element_named(wrapper, "html") {
        return Ok(());
    }

    let mut child = store.node(wrapper)?.first_child;
    while let Some(child_id) = child {
        let next_child = store.node(child_id)?.next_sibling;
        store.append_child(parent, child_id)?;
        child = next_child;
    }

    store.remove_child(parent, wrapper)?;
    Ok(())
}

fn normalize_malformed_table_content(
    store: &mut DocumentStore,
    root: NodeId,
) -> Result<(), StoreError> {
    // The index covers the whole store, including detached fragments. An empty
    // bucket rules out repairs in this subtree without visiting its nodes.
    if store.indexed_elements_by_tag_name("table").is_empty() {
        return Ok(());
    }
    let mut nodes = Vec::new();
    collect_descendants(store, root, &mut nodes)?;
    for node in nodes {
        if store.is_element_named(node, "p") {
            move_table_and_following_siblings_after_element(store, node)?;
        } else if store.is_element_named(node, "caption") {
            move_direct_table_children_after_element(store, node)?;
        }
    }
    Ok(())
}

fn collect_descendants(
    store: &DocumentStore,
    root: NodeId,
    nodes: &mut Vec<NodeId>,
) -> Result<(), StoreError> {
    let mut child = store.node(root)?.first_child;
    while let Some(child_id) = child {
        child = store.node(child_id)?.next_sibling;
        nodes.push(child_id);
        collect_descendants(store, child_id, nodes)?;
    }
    Ok(())
}

fn move_table_and_following_siblings_after_element(
    store: &mut DocumentStore,
    element: NodeId,
) -> Result<(), StoreError> {
    let Some(parent) = store.node(element)?.parent else {
        return Ok(());
    };

    let mut child = store.node(element)?.first_child;
    while let Some(child_id) = child {
        let next = store.node(child_id)?.next_sibling;
        if store.is_element_named(child_id, "table") {
            let reference = store.node(element)?.next_sibling;
            let mut moving = Some(child_id);
            while let Some(moving_id) = moving {
                moving = store.node(moving_id)?.next_sibling;
                store.insert_before(parent, moving_id, reference)?;
            }
            return Ok(());
        }
        child = next;
    }
    Ok(())
}

fn move_direct_table_children_after_element(
    store: &mut DocumentStore,
    element: NodeId,
) -> Result<(), StoreError> {
    let Some(parent) = store.node(element)?.parent else {
        return Ok(());
    };

    let mut child = store.node(element)?.first_child;
    while let Some(child_id) = child {
        child = store.node(child_id)?.next_sibling;
        if store.is_element_named(child_id, "table") {
            let reference = store.node(element)?.next_sibling;
            store.insert_before(parent, child_id, reference)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
