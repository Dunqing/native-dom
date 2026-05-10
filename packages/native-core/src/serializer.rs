use crate::{DocumentStore, NodeId, NodeKind, StoreError};

pub fn serialize_node(store: &DocumentStore, node_id: NodeId) -> Result<String, StoreError> {
    let node = store.node(node_id)?;
    let mut output = String::new();
    match &node.kind {
        NodeKind::Document | NodeKind::DocumentFragment => {
            output.push_str(&serialize_children(store, node_id)?);
        }
        NodeKind::Element(element) => {
            output.push('<');
            output.push_str(&element.local_name);
            for (name, value) in &element.attributes {
                output.push(' ');
                output.push_str(name);
                output.push_str("=\"");
                output.push_str(&escape_attribute(value));
                output.push('"');
            }
            output.push('>');
            output.push_str(&serialize_children(store, node_id)?);
            output.push_str("</");
            output.push_str(&element.local_name);
            output.push('>');
        }
        NodeKind::Text(text) => output.push_str(&escape_text(text)),
        NodeKind::Comment(comment) => {
            output.push_str("<!--");
            output.push_str(comment);
            output.push_str("-->");
        }
    }
    Ok(output)
}

pub fn serialize_children(store: &DocumentStore, node_id: NodeId) -> Result<String, StoreError> {
    let mut output = String::new();
    for child in store.children(node_id)? {
        output.push_str(&serialize_node(store, child)?);
    }
    Ok(output)
}

pub fn text_content(store: &DocumentStore, node_id: NodeId) -> Result<String, StoreError> {
    let node = store.node(node_id)?;
    let mut output = String::new();
    match &node.kind {
        NodeKind::Text(text) => output.push_str(text),
        NodeKind::Comment(_) => {}
        NodeKind::Document | NodeKind::DocumentFragment | NodeKind::Element(_) => {
            for child in store.children(node_id)? {
                output.push_str(&text_content(store, child)?);
            }
        }
    }
    Ok(output)
}

fn escape_text(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn escape_attribute(value: &str) -> String {
    escape_text(value).replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::{serialize_node, text_content};
    use crate::DocumentStore;

    #[test]
    fn serializes_elements_text_and_attributes() {
        let mut store = DocumentStore::new();
        let element = store.create_element("div");
        let text = store.create_text("a < b & c");

        store
            .set_attribute(element, "data-value", "\"quoted\"")
            .unwrap();
        store.append_child(element, text).unwrap();

        assert_eq!(
            serialize_node(&store, element).unwrap(),
            "<div data-value=\"&quot;quoted&quot;\">a &lt; b &amp; c</div>"
        );
        assert_eq!(text_content(&store, element).unwrap(), "a < b & c");
    }
}
