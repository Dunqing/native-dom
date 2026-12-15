//! HTML fragment serialization, following the HTML Standard's "serializing HTML
//! fragments" algorithm: <https://html.spec.whatwg.org/multipage/parsing.html#serialising-html-fragments>.

use crate::node::{ElementData, ElementNamespace};
use crate::{DocumentStore, NodeId, NodeKind, StoreError};

/// Serializes `node_id` itself (`outerHTML` for elements).
pub fn serialize_node(store: &DocumentStore, node_id: NodeId) -> Result<String, StoreError> {
    let mut output = String::new();
    let node = store.node(node_id)?;
    let raw_text = match node.parent {
        Some(parent) if matches!(node.kind, NodeKind::Text(_)) => {
            has_raw_text_children(store, parent)
        }
        _ => false,
    };
    serialize_node_into(store, node_id, raw_text, &mut output)?;
    Ok(output)
}

/// Serializes the children of `node_id` (`innerHTML`). A `template` serializes its
/// template contents, and an element that serializes as void, nothing.
pub fn serialize_children(store: &DocumentStore, node_id: NodeId) -> Result<String, StoreError> {
    let mut output = String::new();
    let node = store.node(node_id)?;
    let (children_of, raw_text) = match &node.kind {
        NodeKind::Element(element) => {
            let raw_text = match content_kind(store, node_id, element) {
                ContentKind::Void => return Ok(output),
                ContentKind::RawText => true,
                ContentKind::Normal => false,
            };
            (element.template_content.unwrap_or(node_id), raw_text)
        }
        _ => (node_id, false),
    };
    serialize_children_into(store, children_of, raw_text, &mut output)?;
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
    raw_text: bool,
    output: &mut String,
) -> Result<(), StoreError> {
    let node = store.node(node_id)?;
    match &node.kind {
        NodeKind::Document | NodeKind::DocumentFragment => {
            serialize_children_into(store, node_id, false, output)?;
        }
        NodeKind::DocumentType(document_type) => {
            // The HTML algorithm writes only the name; the identifiers are kept for
            // `XMLSerializer`, which reuses this path for doctypes.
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
            let tag_name = store.element_tag_name(node_id, element);
            output.push('<');
            output.push_str(tag_name);
            // A customized built-in without an `is` attribute serializes its is value as
            // one, per the HTML fragment serialization algorithm, before the attributes.
            if let Some(is_value) = store.is_value(node_id) {
                if element.attributes.iter().all(|(name, _)| name != "is") {
                    output.push_str(" is=\"");
                    push_escaped(output, is_value, true);
                    output.push('"');
                }
            }
            for (name, value) in element.attributes.iter() {
                output.push(' ');
                output.push_str(name);
                output.push_str("=\"");
                push_escaped(output, value, true);
                output.push('"');
            }
            output.push('>');
            let raw_text = match content_kind(store, node_id, element) {
                ContentKind::Void => return Ok(()),
                ContentKind::RawText => true,
                ContentKind::Normal => false,
            };
            serialize_children_into(
                store,
                element.template_content.unwrap_or(node_id),
                raw_text,
                output,
            )?;
            output.push_str("</");
            output.push_str(tag_name);
            output.push('>');
        }
        NodeKind::Text(text) => {
            if raw_text {
                output.push_str(text);
            } else {
                push_escaped(output, text, false);
            }
        }
        NodeKind::Comment(data) => {
            if let Some(target) = store.processing_instruction_target(node_id) {
                // As Chromium serializes one, in HTML too: `<?target data?>`.
                output.push_str("<?");
                output.push_str(target);
                output.push(' ');
                output.push_str(data);
                output.push_str("?>");
            } else {
                output.push_str("<!--");
                output.push_str(data);
                output.push_str("-->");
            }
        }
    }
    Ok(())
}

fn serialize_children_into(
    store: &DocumentStore,
    node_id: NodeId,
    raw_text: bool,
    output: &mut String,
) -> Result<(), StoreError> {
    let mut current = store.node(node_id)?.first_child;
    while let Some(child) = current {
        serialize_node_into(store, child, raw_text, output)?;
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
            // The descendant texts in tree order; only containers have children.
            let mut current = node.first_child;
            while let Some(id) = current {
                if let NodeKind::Text(text) = &store.node(id)?.kind {
                    output.push_str(text);
                }
                current = store.next_in_tree_order(node_id, id)?;
            }
        }
    }
    Ok(())
}

fn has_raw_text_children(store: &DocumentStore, node_id: NodeId) -> bool {
    matches!(
        store.node(node_id).map(|node| &node.kind),
        Ok(NodeKind::Element(element)) if content_kind(store, node_id, element) == ContentKind::RawText
    )
}

#[derive(Clone, Copy, Eq, PartialEq)]
enum ContentKind {
    /// Serializes as void: no children and no end tag.
    Void,
    /// Text children are written without escaping.
    RawText,
    Normal,
}

/// Only HTML-namespace elements are void or raw text. `noscript` (element `id`) is raw
/// text when scripting is enabled for it, as the parser then keeps its contents as text.
fn content_kind(store: &DocumentStore, id: NodeId, element: &ElementData) -> ContentKind {
    if element.namespace != ElementNamespace::Html {
        return ContentKind::Normal;
    }
    if is_void(element) {
        return ContentKind::Void;
    }
    match element.local_name.as_str() {
        "style" | "script" | "xmp" | "iframe" | "noembed" | "noframes" | "plaintext" => {
            ContentKind::RawText
        }
        "noscript" if scripting_enabled_for(store, id) => ContentKind::RawText,
        _ => ContentKind::Normal,
    }
}

fn is_void(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && matches!(
            element.local_name.as_str(),
            "area"
                | "base"
                | "basefont"
                | "bgsound"
                | "br"
                | "col"
                | "embed"
                | "frame"
                | "hr"
                | "img"
                | "input"
                | "keygen"
                | "link"
                | "meta"
                | "param"
                | "source"
                | "track"
                | "wbr"
        )
}

/// Whether scripting is enabled for `id`: its document's flag, and not in a template's
/// contents, whose document is inert. Only `noscript` asks, so the walk is rare.
fn scripting_enabled_for(store: &DocumentStore, id: NodeId) -> bool {
    if !store.scripting {
        return false;
    }
    !store.is_template_content(store.root_node(id).unwrap_or(id))
}

/// The tag name of an element with no recorded name ([`DocumentStore::element_tag_name`]).
/// Element names are stored lowercase, so SVG names that the parser camel-cases are
/// restored from the HTML Standard's adjustment table.
pub(crate) fn default_tag_name(element: &ElementData) -> &str {
    if element.namespace == ElementNamespace::Svg {
        if let Some(adjusted) = adjusted_svg_tag_name(&element.local_name) {
            return adjusted;
        }
    }
    &element.local_name
}

fn adjusted_svg_tag_name(local_name: &str) -> Option<&'static str> {
    Some(match local_name {
        "altglyph" => "altGlyph",
        "altglyphdef" => "altGlyphDef",
        "altglyphitem" => "altGlyphItem",
        "animatecolor" => "animateColor",
        "animatemotion" => "animateMotion",
        "animatetransform" => "animateTransform",
        "clippath" => "clipPath",
        "feblend" => "feBlend",
        "fecolormatrix" => "feColorMatrix",
        "fecomponenttransfer" => "feComponentTransfer",
        "fecomposite" => "feComposite",
        "feconvolvematrix" => "feConvolveMatrix",
        "fediffuselighting" => "feDiffuseLighting",
        "fedisplacementmap" => "feDisplacementMap",
        "fedistantlight" => "feDistantLight",
        "fedropshadow" => "feDropShadow",
        "feflood" => "feFlood",
        "fefunca" => "feFuncA",
        "fefuncb" => "feFuncB",
        "fefuncg" => "feFuncG",
        "fefuncr" => "feFuncR",
        "fegaussianblur" => "feGaussianBlur",
        "feimage" => "feImage",
        "femerge" => "feMerge",
        "femergenode" => "feMergeNode",
        "femorphology" => "feMorphology",
        "feoffset" => "feOffset",
        "fepointlight" => "fePointLight",
        "fespecularlighting" => "feSpecularLighting",
        "fespotlight" => "feSpotLight",
        "fetile" => "feTile",
        "feturbulence" => "feTurbulence",
        "foreignobject" => "foreignObject",
        "glyphref" => "glyphRef",
        "lineargradient" => "linearGradient",
        "radialgradient" => "radialGradient",
        "textpath" => "textPath",
        _ => return None,
    })
}

/// Escapes `value` per the HTML Standard: `&`, U+00A0, `<`, and `>` always, and
/// `"` in attribute mode. Unescaped runs are copied as whole slices.
fn push_escaped(output: &mut String, value: &str, attribute_mode: bool) {
    let bytes = value.as_bytes();
    let mut start = 0;
    let mut index = 0;
    while index < bytes.len() {
        let (replacement, width) = match bytes[index] {
            b'&' => ("&amp;", 1),
            b'<' => ("&lt;", 1),
            b'>' => ("&gt;", 1),
            b'"' if attribute_mode => ("&quot;", 1),
            // U+00A0 is the only character encoded as C2 A0.
            0xC2 if bytes.get(index + 1) == Some(&0xA0) => ("&nbsp;", 2),
            _ => {
                index += 1;
                continue;
            }
        };
        output.push_str(&value[start..index]);
        output.push_str(replacement);
        index += width;
        start = index;
    }
    output.push_str(&value[start..]);
}

#[cfg(test)]
mod tests {
    use super::{serialize_children, serialize_node, text_content};
    use crate::node::ElementNamespace;
    use crate::{parse_html_document, DocumentStore};

    #[test]
    fn serializes_elements_text_and_attributes() {
        let mut store = DocumentStore::new();
        let element = store.create_element("div");
        let text = store.create_text("a < b & c\u{a0}");

        store
            .set_attribute(element, "data-value", "\"<quoted>\"\u{a0}")
            .unwrap();
        store.set_attribute(element, "class", "card").unwrap();
        store.append_child(element, text).unwrap();

        assert_eq!(
            serialize_node(&store, element).unwrap(),
            "<div data-value=\"&quot;&lt;quoted&gt;&quot;&nbsp;\" class=\"card\">a &lt; b &amp; c&nbsp;</div>"
        );
        assert_eq!(text_content(&store, element).unwrap(), "a < b & c\u{a0}");
    }

    #[test]
    fn serializes_void_elements_without_closing_tags() {
        let mut store = DocumentStore::new();
        let image = store.create_element("img");
        let keygen = store.create_element("keygen");
        let child = store.create_element("span");

        store.set_attribute(image, "src", "/avatar.png").unwrap();
        store.set_attribute(image, "alt", "Avatar").unwrap();
        store.append_child(keygen, child).unwrap();

        assert_eq!(
            serialize_node(&store, image).unwrap(),
            "<img src=\"/avatar.png\" alt=\"Avatar\">"
        );
        assert_eq!(serialize_node(&store, keygen).unwrap(), "<keygen>");
    }

    #[test]
    fn keeps_raw_text_element_contents_unescaped() {
        let store = parse_html_document(concat!(
            "<script>if (a < b && c) f()</script>",
            "<style>.a > .b { content: \"&\" }</style>",
            "<noscript><img src=x></noscript>",
            "<xmp>a<b>&amp;</xmp>",
            "<textarea>a<b>&amp;</textarea>",
        ))
        .unwrap();

        assert_eq!(
            serialize_children(&store, store.head()).unwrap(),
            "<script>if (a < b && c) f()</script><style>.a > .b { content: \"&\" }</style><noscript><img src=x></noscript>"
        );
        assert_eq!(
            serialize_children(&store, store.body()).unwrap(),
            "<xmp>a<b>&amp;</xmp><textarea>a&lt;b&gt;&amp;</textarea>"
        );

        let script = store.node(store.head()).unwrap().first_child.unwrap();
        let script_text = store.node(script).unwrap().first_child.unwrap();
        assert_eq!(
            serialize_children(&store, script).unwrap(),
            "if (a < b && c) f()"
        );
        assert_eq!(
            serialize_node(&store, script_text).unwrap(),
            "if (a < b && c) f()"
        );
    }

    #[test]
    fn escapes_foreign_raw_text_names_and_restores_svg_case() {
        let mut store = parse_html_document(concat!(
            "<svg viewBox=\"0 0 1 1\"><style>.a > .b {}</style>",
            "<foreignObject><style>.c > .d {}</style></foreignObject>",
            "<linearGradient></linearGradient></svg>",
        ))
        .unwrap();

        assert_eq!(
            serialize_children(&store, store.body()).unwrap(),
            concat!(
                "<svg viewBox=\"0 0 1 1\"><style>.a &gt; .b {}</style>",
                "<foreignObject><style>.c > .d {}</style></foreignObject>",
                "<linearGradient></linearGradient></svg>",
            )
        );

        let created = store.create_element("style");
        let text = store.create_text("a > b");
        store.append_child(created, text).unwrap();
        store
            .set_element_namespace(created, ElementNamespace::Svg)
            .unwrap();
        assert_eq!(
            serialize_node(&store, created).unwrap(),
            "<style>a &gt; b</style>"
        );
    }

    #[test]
    fn serializes_template_contents_for_inner_html() {
        let store = parse_html_document("<template><b>x</b>&lt;</template>").unwrap();
        let template = store.node(store.head()).unwrap().first_child.unwrap();

        assert_eq!(
            serialize_children(&store, template).unwrap(),
            "<b>x</b>&lt;"
        );
        assert_eq!(
            serialize_node(&store, template).unwrap(),
            "<template><b>x</b>&lt;</template>"
        );
    }
}
