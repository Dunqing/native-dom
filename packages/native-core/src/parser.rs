use crate::{DocumentStore, NodeId, StoreError};
use html5ever::tendril::TendrilSink;
use html5ever::{ns, LocalName, QualName};

mod cache;
mod sink;
pub use cache::parse_html_document_cached;
use sink::{HtmlSink, ParseOutput};

pub fn parse_html_document(html: &str) -> Result<DocumentStore, StoreError> {
    let store = DocumentStore::new_empty_document();
    let document = store.document_node();
    let output =
        html5ever::parse_document(HtmlSink::new(store, document), Default::default()).one(html);
    finish_parse_output(output)
}

pub fn parse_html_fragment(html: &str, context_name: &str) -> Result<DocumentStore, StoreError> {
    let store = DocumentStore::new_empty_document();
    let document = store.document_node();
    let output = parse_fragment_into_sink(store, document, html, context_name);
    let mut store = output.store;
    if let Some(error) = output.error {
        return Err(error);
    }
    unwrap_fragment_document_element(&mut store, document)?;
    normalize_malformed_table_content(&mut store, document)?;
    store.refresh_document_pointers();
    Ok(store)
}

pub fn create_html_fragment(
    store: &mut DocumentStore,
    html: &str,
    context_name: &str,
) -> Result<NodeId, StoreError> {
    let fragment = store.create_document_fragment();
    let mut target = std::mem::replace(store, DocumentStore::new_empty_document());
    let output = parse_fragment_into_sink(target, fragment, html, context_name);
    target = output.store;
    let result = match output.error {
        Some(error) => Err(error),
        None => unwrap_fragment_document_element(&mut target, fragment)
            .and_then(|()| normalize_malformed_table_content(&mut target, fragment))
            .map(|()| fragment),
    };
    target.refresh_document_pointers();
    *store = target;
    result
}

pub fn set_html_fragment(
    store: &mut DocumentStore,
    parent: NodeId,
    html: &str,
    context_name: &str,
) -> Result<(), StoreError> {
    let mut target = std::mem::replace(store, DocumentStore::new_empty_document());
    if let Err(error) = target.clear_children(parent) {
        *store = target;
        return Err(error);
    }

    let output = parse_fragment_into_sink(target, parent, html, context_name);
    let mut target = output.store;
    let result = match output.error {
        Some(error) => Err(error),
        None => unwrap_fragment_document_element(&mut target, parent)
            .and_then(|()| normalize_malformed_table_content(&mut target, parent)),
    };
    target.refresh_document_pointers();
    *store = target;
    result
}

pub fn insert_html_fragment(
    store: &mut DocumentStore,
    parent: NodeId,
    reference: Option<NodeId>,
    html: &str,
    context_name: &str,
) -> Result<bool, StoreError> {
    store.node(parent)?;
    if let Some(reference) = reference {
        store.node(reference)?;
    }

    let fragment = store.create_document_fragment();
    let mut target = std::mem::replace(store, DocumentStore::new_empty_document());
    let output = parse_fragment_into_sink(target, fragment, html, context_name);
    target = output.store;
    let result = match output.error {
        Some(error) => Err(error),
        None => unwrap_fragment_document_element(&mut target, fragment)
            .and_then(|()| normalize_malformed_table_content(&mut target, fragment))
            .and_then(|()| target.insert_document_fragment(parent, fragment, reference)),
    };
    target.refresh_document_pointers();
    *store = target;
    result
}

pub fn replace_with_html_fragment(
    store: &mut DocumentStore,
    node: NodeId,
    html: &str,
    context_name: &str,
) -> Result<bool, StoreError> {
    let Some(parent) = store.node(node)?.parent else {
        return Ok(false);
    };
    insert_html_fragment(store, parent, Some(node), html, context_name)?;
    store.remove_child(parent, node)?;
    store.refresh_document_pointers();
    Ok(true)
}

fn parse_fragment_into_sink(
    store: DocumentStore,
    document: NodeId,
    html: &str,
    context_name: &str,
) -> ParseOutput {
    // Callers pass lowercase names; lowercasing only the others keeps a known
    // name a static atom with no allocation.
    let local_name = if context_name.bytes().any(|byte| byte.is_ascii_uppercase()) {
        LocalName::from(context_name.to_ascii_lowercase())
    } else {
        LocalName::from(context_name)
    };
    let context_name = QualName::new(None, ns!(html), local_name);
    html5ever::parse_fragment(
        HtmlSink::new(store, document),
        Default::default(),
        context_name,
        vec![],
        false,
    )
    .one(html)
}

fn finish_parse_output(output: ParseOutput) -> Result<DocumentStore, StoreError> {
    let mut store = output.store;
    if let Some(error) = output.error {
        return Err(error);
    }
    let document = store.document_node();
    normalize_malformed_table_content(&mut store, document)?;
    store.refresh_document_pointers();
    Ok(store)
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
