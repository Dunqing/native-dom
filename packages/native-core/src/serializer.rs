use crate::{DocumentStore, NodeId, NodeKind, StoreError};

pub fn serialize_node(store: &DocumentStore, node_id: NodeId) -> Result<String, StoreError> {
    let mut output = String::with_capacity(serialized_node_len(store, node_id)?);
    serialize_node_into(store, node_id, &mut output)?;
    Ok(output)
}

pub fn serialize_children(store: &DocumentStore, node_id: NodeId) -> Result<String, StoreError> {
    let mut output = String::with_capacity(serialized_children_len(store, node_id)?);
    serialize_children_into(store, node_id, &mut output)?;
    Ok(output)
}

pub fn text_content(store: &DocumentStore, node_id: NodeId) -> Result<String, StoreError> {
    let mut output = String::new();
    text_content_into(store, node_id, &mut output)?;
    Ok(output)
}

fn serialize_node_into(
    store: &DocumentStore,
    node_id: NodeId,
    output: &mut String,
) -> Result<(), StoreError> {
    let node = store.node(node_id)?;
    match &node.kind {
        NodeKind::Document | NodeKind::DocumentFragment => {
            serialize_children_into(store, node_id, output)?;
        }
        NodeKind::DocumentType(document_type) => {
            output.push_str("<!DOCTYPE ");
            output.push_str(&document_type.name);
            if !document_type.public_id.is_empty() {
                output.push_str(" PUBLIC \"");
                output.push_str(&document_type.public_id);
                output.push('"');
                if !document_type.system_id.is_empty() {
                    output.push_str(" \"");
                    output.push_str(&document_type.system_id);
                    output.push('"');
                }
            } else if !document_type.system_id.is_empty() {
                output.push_str(" SYSTEM \"");
                output.push_str(&document_type.system_id);
                output.push('"');
            }
            output.push('>');
        }
        NodeKind::Element(element) => {
            output.push('<');
            output.push_str(&element.local_name);
            for (name, value) in element.attributes.iter() {
                output.push(' ');
                output.push_str(name);
                output.push_str("=\"");
                push_escaped_attribute(output, value);
                output.push('"');
            }
            output.push('>');
            if is_void_element(&element.local_name) {
                return Ok(());
            }
            serialize_children_into(store, element.template_content.unwrap_or(node_id), output)?;
            output.push_str("</");
            output.push_str(&element.local_name);
            output.push('>');
        }
        NodeKind::Text(text) => push_escaped_text(output, text),
        NodeKind::Comment(comment) => {
            output.push_str("<!--");
            output.push_str(comment);
            output.push_str("-->");
        }
    }
    Ok(())
}

fn serialized_node_len(store: &DocumentStore, node_id: NodeId) -> Result<usize, StoreError> {
    let node = store.node(node_id)?;
    Ok(match &node.kind {
        NodeKind::Document | NodeKind::DocumentFragment => serialized_children_len(store, node_id)?,
        NodeKind::DocumentType(document_type) => {
            let mut len = document_type.name.len() + 11;
            if !document_type.public_id.is_empty() {
                len += document_type.public_id.len() + 10;
                if !document_type.system_id.is_empty() {
                    len += document_type.system_id.len() + 3;
                }
            } else if !document_type.system_id.is_empty() {
                len += document_type.system_id.len() + 10;
            }
            len
        }
        NodeKind::Element(element) => {
            let mut len = element.local_name.len() + 2;
            for (name, value) in element.attributes.iter() {
                len += name.len() + escaped_attribute_len(value) + 4;
            }
            if is_void_element(&element.local_name) {
                return Ok(len);
            }
            let children_root = element.template_content.unwrap_or(node_id);
            len + element.local_name.len() + 3 + serialized_children_len(store, children_root)?
        }
        NodeKind::Text(text) => escaped_text_len(text),
        NodeKind::Comment(comment) => comment.len() + 7,
    })
}

fn serialized_children_len(store: &DocumentStore, node_id: NodeId) -> Result<usize, StoreError> {
    let mut len = 0;
    let mut current = store.node(node_id)?.first_child;
    while let Some(child) = current {
        len += serialized_node_len(store, child)?;
        current = store.node(child)?.next_sibling;
    }
    Ok(len)
}

fn serialize_children_into(
    store: &DocumentStore,
    node_id: NodeId,
    output: &mut String,
) -> Result<(), StoreError> {
    let mut current = store.node(node_id)?.first_child;
    while let Some(child) = current {
        serialize_node_into(store, child, output)?;
        current = store.node(child)?.next_sibling;
    }
    Ok(())
}

fn text_content_into(
    store: &DocumentStore,
    node_id: NodeId,
    output: &mut String,
) -> Result<(), StoreError> {
    let node = store.node(node_id)?;
    match &node.kind {
        NodeKind::Text(text) => output.push_str(text),
        NodeKind::Comment(_) | NodeKind::DocumentType(_) => {}
        NodeKind::Document | NodeKind::DocumentFragment | NodeKind::Element(_) => {
            let mut current = node.first_child;
            while let Some(child) = current {
                text_content_into(store, child, output)?;
                current = store.node(child)?.next_sibling;
            }
        }
    }
    Ok(())
}

fn is_void_element(local_name: &str) -> bool {
    matches!(
        local_name,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

fn push_escaped_text(output: &mut String, value: &str) {
    for character in value.chars() {
        match character {
            '&' => output.push_str("&amp;"),
            '<' => output.push_str("&lt;"),
            '>' => output.push_str("&gt;"),
            '\u{a0}' => output.push_str("&nbsp;"),
            _ => output.push(character),
        }
    }
}

fn push_escaped_attribute(output: &mut String, value: &str) {
    for character in value.chars() {
        match character {
            '&' => output.push_str("&amp;"),
            '<' => output.push_str("&lt;"),
            '"' => output.push_str("&quot;"),
            _ => output.push(character),
        }
    }
}

fn escaped_text_len(value: &str) -> usize {
    value
        .chars()
        .map(|character| match character {
            '&' => 5,
            '\u{a0}' => 6,
            '<' | '>' => 4,
            _ => character.len_utf8(),
        })
        .sum()
}

fn escaped_attribute_len(value: &str) -> usize {
    value
        .chars()
        .map(|character| match character {
            '&' => 5,
            '<' => 4,
            '"' => 6,
            _ => character.len_utf8(),
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::{serialize_node, text_content};
    use crate::DocumentStore;

    #[test]
    fn serializes_elements_text_and_attributes() {
        let mut store = DocumentStore::new();
        let element = store.create_element("div");
        let text = store.create_text("a < b & c\u{a0}");

        store
            .set_attribute(element, "data-value", "\"quoted>\"")
            .unwrap();
        store.set_attribute(element, "class", "card").unwrap();
        store.append_child(element, text).unwrap();

        assert_eq!(
            serialize_node(&store, element).unwrap(),
            "<div data-value=\"&quot;quoted>&quot;\" class=\"card\">a &lt; b &amp; c&nbsp;</div>"
        );
        assert_eq!(text_content(&store, element).unwrap(), "a < b & c\u{a0}");
    }

    #[test]
    fn serializes_void_elements_without_closing_tags() {
        let mut store = DocumentStore::new();
        let image = store.create_element("img");

        store.set_attribute(image, "src", "/avatar.png").unwrap();
        store.set_attribute(image, "alt", "Avatar").unwrap();

        assert_eq!(
            serialize_node(&store, image).unwrap(),
            "<img src=\"/avatar.png\" alt=\"Avatar\">"
        );
    }
}
