use crate::node::{ElementNamespace, NodeKind};
use crate::{DocumentStore, NodeId, StoreError};
use html5ever::driver::{parse_fragment_for_element, ParseOpts};
use html5ever::tendril::StrTendril;
use html5ever::tendril::TendrilSink;
use html5ever::tokenizer::{
    BufferQueue, TagKind, Token, TokenSink, TokenSinkResult, Tokenizer, TokenizerOpts,
};
use html5ever::tree_builder::{create_element, QuirksMode, TreeBuilder, TreeBuilderOpts, TreeSink};
use html5ever::{local_name, ns, Attribute, LocalName, Namespace, QualName};

mod cache;
mod sink;
pub use cache::parse_html_document_cached;
use sink::HtmlSink;

pub fn parse_html_document(html: &str) -> Result<DocumentStore, StoreError> {
    parse_html_document_with_scripting(html, true)
}

/// Parses `html` as a whole document. `scripting` is the new document's scripting flag:
/// false for a document without a browsing context (`DOMParser`), whose `<noscript>`
/// contents the parser reads as markup.
pub fn parse_html_document_with_scripting(
    html: &str,
    scripting: bool,
) -> Result<DocumentStore, StoreError> {
    let mut store = DocumentStore::new_empty_document();
    store.scripting = scripting;
    let document = store.document_node();
    let output = parse_whole_document(
        HtmlSink::new(&mut store, document),
        parse_options(scripting, false),
        html,
    );
    if let Some(error) = output.error {
        return Err(error);
    }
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
    let options = parse_options(store.scripting, false);
    let output = parse_whole_document(HtmlSink::new(store, document), options, html);
    store.refresh_document_pointers();
    output.error.map_or(Ok(()), Err)
}

/// `html5ever::parse_document(sink, options).one(html)`, with [`ShadowRootModeFold`]
/// between the tokenizer and the tree builder. Fragment parses attach no declarative
/// shadow roots, so they don't need it.
fn parse_whole_document(sink: HtmlSink<'_>, options: ParseOpts, html: &str) -> sink::ParseOutput {
    let tree_builder = TreeBuilder::new(sink, options.tree_builder);
    let tokenizer = Tokenizer::new(ShadowRootModeFold(tree_builder), options.tokenizer);
    let input = BufferQueue::default();
    input.push_back(StrTendril::from_slice(html));
    while !matches!(tokenizer.feed(&input), html5ever::TokenizerResult::Done) {}
    tokenizer.end();
    tokenizer.sink.0.sink.finish()
}

/// Passes tokens to the tree builder after `HtmlSink::fold_shadow_root_mode` has seen
/// each template start tag.
struct ShadowRootModeFold<'store>(TreeBuilder<NodeId, HtmlSink<'store>>);

impl TokenSink for ShadowRootModeFold<'_> {
    type Handle = NodeId;

    fn process_token(&self, mut token: Token, line_number: u64) -> TokenSinkResult<NodeId> {
        if let Token::TagToken(tag) = &mut token {
            if tag.kind == TagKind::StartTag && tag.name == local_name!("template") {
                self.0.sink.fold_shadow_root_mode(tag);
            }
        }
        self.0.process_token(token, line_number)
    }

    fn end(&self) {
        self.0.end();
    }

    fn adjusted_current_node_present_but_not_in_html_namespace(&self) -> bool {
        self.0
            .adjusted_current_node_present_but_not_in_html_namespace()
    }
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
    if let Err(error) = parse_fragment_into(store, fragment, html, context) {
        release_parse_fragment(store, fragment);
        return Err(error);
    }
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
    release_parse_fragment(store, fragment);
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
        if let Err(error) = parse_fragment_into(store, fragment, html, context) {
            release_parse_fragment(store, fragment);
            return Err(error);
        }
        Some(fragment)
    };
    let result = store
        .node(node)
        .map(|node| node.next_sibling)
        .and_then(|reference| {
            store.remove_child(parent, node)?;
            match fragment {
                Some(fragment) => store.insert_document_fragment(parent, fragment, reference),
                None => Ok(true),
            }
        });
    if let Some(fragment) = fragment {
        release_parse_fragment(store, fragment);
    }
    result?;
    refresh_pointers_after_insertion(store, parent);
    Ok(true)
}

/// Records a fragment a parse made that no script will reach, for freeing
/// (docs/design/memory.md): the one `insert_html_fragment` and
/// `replace_with_html_fragment` empty into the parent, or any of them left with its children
/// when the parse or the insertion failed. It is a parentless root nothing else records,
/// which would otherwise stay in the arena for the document's life and stop the free slots
/// after it from being given back.
fn release_parse_fragment(store: &mut DocumentStore, fragment: NodeId) {
    store.note_parser_roots(std::iter::once(fragment.index()));
}

fn parse_options(scripting: bool, quirks: bool) -> ParseOpts {
    ParseOpts {
        tree_builder: TreeBuilderOpts {
            scripting_enabled: scripting,
            quirks_mode: if quirks {
                QuirksMode::Quirks
            } else {
                QuirksMode::NoQuirks
            },
            ..Default::default()
        },
        tokenizer: TokenizerOpts {
            // Chromium 158 makes a processing instruction from `<?target data?>`
            // (`HTMLProcessingInstruction`, stable), where the spec and Firefox make a bogus
            // comment. A patch in vendor/html5ever-0.40.1 adds the tokenizer states.
            processing_instructions: crate::browser_profile() == crate::BrowserProfile::Chromium,
            ..Default::default()
        },
    }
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
    /// The parser's form element pointer: the context's nearest inclusive ancestor form.
    form: Option<NodeId>,
    /// False when the parsed nodes go into an inert document: a template's contents, or
    /// below one. Scripting also needs the document's own flag.
    scripting: bool,
    /// Whether `<template shadowrootmode>` attaches a shadow root, as `setHTMLUnsafe()`'s
    /// parse allows and `innerHTML`'s does not.
    declarative_shadow_roots: bool,
}

impl FragmentContext {
    /// Whether empty markup parses to no nodes in this context. In an HTML `html` element,
    /// the end of input still inserts a head and a body.
    fn parses_empty_markup_to_nothing(&self) -> bool {
        !(self.name.ns == ns!(html) && self.name.local == local_name!("html"))
    }

    /// An HTML element named `local_name`.
    pub fn html(local_name: &str) -> Self {
        Self::html_atom(crate::node::lowercase_atom(local_name))
    }

    fn html_atom(local_name: LocalName) -> Self {
        Self::new(QualName::new(None, ns!(html), local_name), Vec::new())
    }

    fn new(name: QualName, attributes: Vec<Attribute>) -> Self {
        Self {
            name,
            attributes,
            form: None,
            scripting: true,
            declarative_shadow_roots: false,
        }
    }

    /// This context with declarative shadow roots allowed (`setHTMLUnsafe()`).
    pub fn with_declarative_shadow_roots(mut self, allowed: bool) -> Self {
        self.declarative_shadow_roots = allowed;
        self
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
        let (form, in_template_contents) = form_and_template_contents_of(store, node)?;
        let mut context = match element.namespace {
            ElementNamespace::Html => {
                if html_as_body && element.local_name == local_name!("html") {
                    Self::html_atom(local_name!("body"))
                } else {
                    Self::html_atom(element.local_name.clone())
                }
            }
            ElementNamespace::Svg => Self::new(
                QualName::new(
                    None,
                    ns!(svg),
                    // The local name: what follows a created element's prefix, up to the
                    // first colon (`s:foreignObject`). Only a created name has a prefix,
                    // and every created name with a colon is in `element_names`; a parsed
                    // `<x:desc>` has no prefix, so its whole name is the local name.
                    LocalName::from(match store.element_names.get(&node) {
                        Some(name) => name
                            .split_once(':')
                            .map_or(name.as_str(), |(_, local)| local),
                        None => crate::serializer::default_tag_name(element),
                    }),
                ),
                Vec::new(),
            ),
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
                Self::new(
                    QualName::new(None, ns!(mathml), element.local_name.clone()),
                    attributes,
                )
            }
            ElementNamespace::Other => Self::new(
                QualName::new(
                    None,
                    Namespace::from(other_namespace.unwrap_or("")),
                    element.local_name.clone(),
                ),
                Vec::new(),
            ),
        };
        let is_template = element.namespace == ElementNamespace::Html
            && element.local_name == local_name!("template");
        // A template context builds template contents from scratch: no form pointer
        // (whatwg/html#12257, as Chromium), and an inert document.
        context.form = if is_template { None } else { form };
        context.scripting = !in_template_contents && !is_template;
        Ok(context)
    }
}

/// `node`'s nearest inclusive ancestor form in its tree, and whether that tree is a
/// template's contents.
fn form_and_template_contents_of(
    store: &DocumentStore,
    node: NodeId,
) -> Result<(Option<NodeId>, bool), StoreError> {
    let mut form = None;
    let mut current = node;
    loop {
        let current_node = store.node(current)?;
        if form.is_none() {
            if let NodeKind::Element(element) = &current_node.kind {
                if element.namespace == ElementNamespace::Html
                    && element.local_name == local_name!("form")
                {
                    form = Some(current);
                }
            }
        }
        match current_node.parent {
            Some(parent) => current = parent,
            None => return Ok((form, store.is_template_content(current))),
        }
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
    // The fragment parsing algorithm takes the context document's quirks mode, and
    // Chromium the context's scripting flag, which governs both the tree builder and the
    // tokenizer's state in a `noscript` context.
    let scripting = context.scripting && store.scripting;
    let options = parse_options(scripting, store.quirks_mode);
    // The parse builds under an `html` wrapper in `parent`, which isn't a slottable of a host
    // `parent`: slots are signaled for the children it leaves behind (see slots.rs).
    let paused = store.pause_slot_changes();
    let declarative_roots = store.declarative_shadow_roots.len();
    let sink = HtmlSink::for_fragment(store, parent, context.declarative_shadow_roots);
    let context_element = create_element(&sink, context.name, context.attributes);
    let output =
        parse_fragment_for_element(sink, options, context_element, scripting, context.form)
            .one(html);
    let result = match output.error {
        Some(error) => Err(error),
        None => unwrap_fragment_document_element(store, parent),
    };
    store.resume_slot_changes_after_parse(paused, parent, declarative_roots);
    result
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

    store.remove_child(parent, wrapper).map(|_| ())
}

#[cfg(test)]
mod tests;
