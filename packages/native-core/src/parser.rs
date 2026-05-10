use crate::{DocumentStore, NodeId, StoreError};
use html5ever::tendril::TendrilSink;
use html5ever::{ns, LocalName, QualName};
use markup5ever_rcdom::{Handle, NodeData as RcNodeData, RcDom};

pub fn parse_html_document(html: &str) -> Result<DocumentStore, StoreError> {
    let dom = html5ever::parse_document(RcDom::default(), Default::default()).one(html);
    let mut store = DocumentStore::new_empty_document();
    let document_node = store.document_node();
    append_children(&mut store, document_node, &dom.document)?;
    store.refresh_document_pointers();
    Ok(store)
}

pub fn parse_html_fragment(html: &str, context_name: &str) -> Result<DocumentStore, StoreError> {
    let dom = parse_fragment_dom(html, context_name);
    let mut store = DocumentStore::new_empty_document();
    let document_node = store.document_node();
    append_children(&mut store, document_node, &dom.document)?;
    unwrap_fragment_document_element(&mut store)?;
    Ok(store)
}

pub fn set_html_fragment(
    store: &mut DocumentStore,
    parent: NodeId,
    html: &str,
    context_name: &str,
) -> Result<(), StoreError> {
    let dom = parse_fragment_dom(html, context_name);
    store.clear_children(parent)?;
    append_fragment_document_children(store, parent, &dom.document)
}

fn parse_fragment_dom(html: &str, context_name: &str) -> RcDom {
    let context_name = QualName::new(
        None,
        ns!(html),
        LocalName::from(context_name.to_ascii_lowercase()),
    );
    html5ever::parse_fragment(
        RcDom::default(),
        Default::default(),
        context_name,
        vec![],
        false,
    )
    .one(html)
}

fn append_fragment_document_children(
    store: &mut DocumentStore,
    parent: NodeId,
    handle: &Handle,
) -> Result<(), StoreError> {
    let children = handle.children.borrow();
    if children.len() == 1 && is_element_named(&children[0], "html") {
        append_children(store, parent, &children[0])?;
        return Ok(());
    }
    drop(children);
    append_children(store, parent, handle)
}

fn is_element_named(handle: &Handle, local_name: &str) -> bool {
    matches!(
        &handle.data,
        RcNodeData::Element { name, .. } if name.local.as_ref() == local_name
    )
}

fn unwrap_fragment_document_element(store: &mut DocumentStore) -> Result<(), StoreError> {
    let document_node = store.document_node();
    let Some(wrapper) = store.node(document_node)?.first_child else {
        return Ok(());
    };
    if store.node(wrapper)?.next_sibling.is_some() || !store.is_element_named(wrapper, "html") {
        return Ok(());
    }

    let mut child = store.node(wrapper)?.first_child;
    while let Some(child_id) = child {
        let next_child = store.node(child_id)?.next_sibling;
        store.append_child(document_node, child_id)?;
        child = next_child;
    }

    store.remove_child(document_node, wrapper)?;
    Ok(())
}

fn append_children(
    store: &mut DocumentStore,
    parent: NodeId,
    handle: &Handle,
) -> Result<(), StoreError> {
    for child in handle.children.borrow().iter() {
        append_rc_node(store, parent, child)?;
    }
    Ok(())
}

fn append_rc_node(
    store: &mut DocumentStore,
    parent: NodeId,
    handle: &Handle,
) -> Result<Option<NodeId>, StoreError> {
    let id = match &handle.data {
        RcNodeData::Document => {
            append_children(store, parent, handle)?;
            return Ok(None);
        }
        RcNodeData::Doctype { .. } | RcNodeData::ProcessingInstruction { .. } => return Ok(None),
        RcNodeData::Text { contents } => {
            let text = contents.borrow().to_string();
            if text.is_empty() {
                return Ok(None);
            }
            store.create_text(text)
        }
        RcNodeData::Comment { contents } => store.create_comment(contents.to_string()),
        RcNodeData::Element { name, attrs, .. } => {
            let attrs = attrs.borrow();
            store.create_element_with_attributes(
                name.local.to_string(),
                attrs
                    .iter()
                    .map(|attr| (attr.name.local.to_string(), attr.value.to_string())),
            )
        }
    };

    store.append_child(parent, id)?;
    append_children(store, id, handle)?;
    Ok(Some(id))
}

#[cfg(test)]
mod tests {
    use super::{parse_html_document, parse_html_fragment};
    use crate::{serialize_children, text_content};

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
    fn preserves_attributes_and_nested_text() {
        let store =
            parse_html_document("<section id=x class='a b'>Hi <em>there</em></section>").unwrap();

        let section = store.elements_by_id("x")[0];
        assert_eq!(store.elements_by_class("a"), vec![section]);
        assert_eq!(text_content(&store, section).unwrap(), "Hi there");
    }

    #[test]
    fn parses_fragments_without_document_wrappers() {
        let store = parse_html_fragment("<span>Hi</span><!--ok-->", "div").unwrap();

        assert_eq!(
            serialize_children(&store, store.document_node()).unwrap(),
            "<span>Hi</span><!--ok-->"
        );
    }
}
