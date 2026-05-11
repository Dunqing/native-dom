use crate::{DocumentStore, NodeId, NodeKind, StoreError};
use html5ever::tendril::{StrTendril, TendrilSink};
use html5ever::tree_builder::{ElementFlags, NodeOrText, QuirksMode, TreeSink};
use html5ever::Attribute;
use html5ever::{ns, LocalName, QualName};
use std::cell::{Cell, Ref, RefCell, UnsafeCell};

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
        None => unwrap_fragment_document_element(&mut target, fragment).map(|()| fragment),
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
        None => unwrap_fragment_document_element(&mut target, parent),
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
    let context_name = QualName::new(
        None,
        ns!(html),
        LocalName::from(context_name.to_ascii_lowercase()),
    );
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

struct ParseOutput {
    store: DocumentStore,
    error: Option<StoreError>,
}

struct HtmlSink {
    store: UnsafeCell<DocumentStore>,
    document: NodeId,
    element_names: RefCell<Vec<Option<QualName>>>,
    template_contents: RefCell<Vec<Option<NodeId>>>,
    mathml_annotation_xml_integration_points: RefCell<Vec<bool>>,
    ignored_nodes: RefCell<Vec<bool>>,
    has_ignored_nodes: Cell<bool>,
    error: RefCell<Option<StoreError>>,
}

impl HtmlSink {
    fn new(store: DocumentStore, document: NodeId) -> Self {
        Self {
            store: UnsafeCell::new(store),
            document,
            element_names: RefCell::new(Vec::new()),
            template_contents: RefCell::new(Vec::new()),
            mathml_annotation_xml_integration_points: RefCell::new(Vec::new()),
            ignored_nodes: RefCell::new(Vec::new()),
            has_ignored_nodes: Cell::new(false),
            error: RefCell::new(None),
        }
    }

    fn store(&self) -> &DocumentStore {
        // html5ever drives TreeSink synchronously, so parser callbacks cannot
        // observe concurrent mutable access to this sink-local store.
        unsafe { &*self.store.get() }
    }

    fn store_mut(&self) -> &mut DocumentStore {
        // html5ever drives TreeSink synchronously, so parser callbacks cannot
        // observe concurrent mutable access to this sink-local store.
        unsafe { &mut *self.store.get() }
    }

    fn record_error(&self, error: StoreError) {
        let mut current = self.error.borrow_mut();
        if current.is_none() {
            *current = Some(error);
        }
    }

    fn record_result<T>(&self, result: Result<T, StoreError>) -> Option<T> {
        match result {
            Ok(value) => Some(value),
            Err(error) => {
                self.record_error(error);
                None
            }
        }
    }

    fn is_ignored(&self, node: NodeId) -> bool {
        if !self.has_ignored_nodes.get() {
            return false;
        }
        self.ignored_nodes
            .borrow()
            .get(node.index())
            .copied()
            .unwrap_or(false)
    }

    fn set_element_name(&self, node: NodeId, name: QualName) {
        let mut names = self.element_names.borrow_mut();
        grow_options_to_node(&mut names, node);
        names[node.index()] = Some(name);
    }

    fn set_template_contents(&self, node: NodeId, contents: NodeId) {
        let mut template_contents = self.template_contents.borrow_mut();
        grow_options_to_node(&mut template_contents, node);
        template_contents[node.index()] = Some(contents);
    }

    fn template_contents_for(&self, node: NodeId) -> NodeId {
        match self.store().template_content(node) {
            Ok(Some(contents)) => contents,
            _ => {
                let contents = self.store_mut().create_document_fragment();
                let result = self.store_mut().set_template_content(node, contents);
                self.record_result(result);
                contents
            }
        }
    }

    fn set_mathml_annotation_xml_integration_point(&self, node: NodeId) {
        let mut points = self.mathml_annotation_xml_integration_points.borrow_mut();
        grow_bools_to_node(&mut points, node);
        points[node.index()] = true;
    }

    fn mark_ignored(&self, node: NodeId) {
        let mut ignored_nodes = self.ignored_nodes.borrow_mut();
        grow_bools_to_node(&mut ignored_nodes, node);
        ignored_nodes[node.index()] = true;
        self.has_ignored_nodes.set(true);
    }

    fn append_text(&self, parent: NodeId, text: StrTendril) {
        if text.is_empty() || self.is_ignored(parent) {
            return;
        }

        if let Some((last_child, mut value)) = {
            let store = self.store();
            match store.node(parent) {
                Ok(parent_node) => parent_node.last_child.and_then(|last_child| {
                    let child = store.node(last_child).ok()?;
                    match &child.kind {
                        NodeKind::Text(value) => Some((last_child, value.clone())),
                        _ => None,
                    }
                }),
                Err(error) => {
                    self.record_error(error);
                    return;
                }
            }
        } {
            value.push_str(text.as_ref());
            let result = self.store_mut().set_node_value(last_child, value);
            self.record_result(result);
            return;
        }

        let text_node = self.store_mut().create_text(text.to_string());
        let result = self.store_mut().append_child(parent, text_node);
        self.record_result(result);
    }

    fn append_text_before_sibling(&self, sibling: NodeId, text: StrTendril) {
        if text.is_empty() || self.is_ignored(sibling) {
            return;
        }

        let (parent, previous_text) = {
            let store = self.store();
            let sibling_node = match store.node(sibling) {
                Ok(node) => node,
                Err(error) => {
                    self.record_error(error);
                    return;
                }
            };
            let Some(parent) = sibling_node.parent else {
                return;
            };
            let previous_text = sibling_node.previous_sibling.and_then(|previous| {
                let node = store.node(previous).ok()?;
                match &node.kind {
                    NodeKind::Text(value) => Some((previous, value.clone())),
                    _ => None,
                }
            });
            (parent, previous_text)
        };

        if let Some((previous, mut value)) = previous_text {
            value.push_str(text.as_ref());
            let result = self.store_mut().set_node_value(previous, value);
            self.record_result(result);
            return;
        }

        let text_node = self.store_mut().create_text(text.to_string());
        let result = self
            .store_mut()
            .insert_before(parent, text_node, Some(sibling));
        self.record_result(result);
    }

    fn append_node(&self, parent: NodeId, child: NodeId) {
        if self.is_ignored(parent) || self.is_ignored(child) {
            return;
        }
        let result = self.store_mut().append_child(parent, child);
        self.record_result(result);
    }

    fn append_node_before_sibling(&self, sibling: NodeId, child: NodeId) {
        if self.is_ignored(sibling) || self.is_ignored(child) {
            return;
        }
        let parent = {
            let store = self.store();
            match store.node(sibling) {
                Ok(node) => node.parent,
                Err(error) => {
                    self.record_error(error);
                    return;
                }
            }
        };
        let Some(parent) = parent else {
            return;
        };
        let result = self.store_mut().insert_before(parent, child, Some(sibling));
        self.record_result(result);
    }
}

fn grow_options_to_node<T>(values: &mut Vec<Option<T>>, node: NodeId) {
    if values.len() <= node.index() {
        values.resize_with(node.index() + 1, || None);
    }
}

fn grow_bools_to_node(values: &mut Vec<bool>, node: NodeId) {
    if values.len() <= node.index() {
        values.resize(node.index() + 1, false);
    }
}

impl TreeSink for HtmlSink {
    type ElemName<'a> = Ref<'a, QualName>;
    type Handle = NodeId;
    type Output = ParseOutput;

    fn finish(self) -> Self::Output {
        let Self { store, error, .. } = self;
        ParseOutput {
            store: store.into_inner(),
            error: error.into_inner(),
        }
    }

    fn parse_error(&self, _msg: std::borrow::Cow<'static, str>) {}

    fn get_document(&self) -> Self::Handle {
        self.document
    }

    fn elem_name<'a>(&'a self, target: &'a Self::Handle) -> Self::ElemName<'a> {
        Ref::map(self.element_names.borrow(), |names| {
            names
                .get(target.index())
                .and_then(Option::as_ref)
                .expect("html5ever requested a name for a non-element node")
        })
    }

    fn create_element(
        &self,
        name: QualName,
        attrs: Vec<Attribute>,
        flags: ElementFlags,
    ) -> Self::Handle {
        let element = self.store_mut().create_element_with_attributes(
            name.local.to_string(),
            attrs
                .iter()
                .map(|attr| (attr.name.local.to_string(), attr.value.to_string())),
        );
        self.set_element_name(element, name);

        if flags.template {
            let contents = self.template_contents_for(element);
            self.set_template_contents(element, contents);
        }
        if flags.mathml_annotation_xml_integration_point {
            self.set_mathml_annotation_xml_integration_point(element);
        }

        element
    }

    fn create_comment(&self, text: StrTendril) -> Self::Handle {
        self.store_mut().create_comment(text.to_string())
    }

    fn create_pi(&self, _target: StrTendril, _data: StrTendril) -> Self::Handle {
        let node = self.store_mut().create_document_fragment();
        self.mark_ignored(node);
        node
    }

    fn append(&self, parent: &Self::Handle, child: NodeOrText<Self::Handle>) {
        match child {
            NodeOrText::AppendNode(child) => self.append_node(*parent, child),
            NodeOrText::AppendText(text) => self.append_text(*parent, text),
        }
    }

    fn append_based_on_parent_node(
        &self,
        element: &Self::Handle,
        prev_element: &Self::Handle,
        child: NodeOrText<Self::Handle>,
    ) {
        let has_parent = {
            let store = self.store();
            match store.node(*element) {
                Ok(node) => node.parent.is_some(),
                Err(error) => {
                    self.record_error(error);
                    return;
                }
            }
        };

        if has_parent {
            self.append_before_sibling(element, child);
        } else {
            self.append(prev_element, child);
        }
    }

    fn append_doctype_to_document(
        &self,
        name: StrTendril,
        public_id: StrTendril,
        system_id: StrTendril,
    ) {
        let document_type = self.store_mut().create_document_type(
            name.to_string(),
            public_id.to_string(),
            system_id.to_string(),
        );
        let result = self.store_mut().append_child(self.document, document_type);
        self.record_result(result);
    }

    fn mark_script_already_started(&self, _node: &Self::Handle) {}

    fn pop(&self, _node: &Self::Handle) {}

    fn get_template_contents(&self, target: &Self::Handle) -> Self::Handle {
        self.template_contents
            .borrow()
            .get(target.index())
            .and_then(|contents| *contents)
            .expect("html5ever requested template contents for a non-template node")
    }

    fn same_node(&self, x: &Self::Handle, y: &Self::Handle) -> bool {
        x == y
    }

    fn set_quirks_mode(&self, _mode: QuirksMode) {}

    fn append_before_sibling(&self, sibling: &Self::Handle, child: NodeOrText<Self::Handle>) {
        match child {
            NodeOrText::AppendNode(child) => self.append_node_before_sibling(*sibling, child),
            NodeOrText::AppendText(text) => self.append_text_before_sibling(*sibling, text),
        }
    }

    fn add_attrs_if_missing(&self, target: &Self::Handle, attrs: Vec<Attribute>) {
        if self.is_ignored(*target) {
            return;
        }
        for attr in attrs {
            let name = attr.name.local.to_string();
            let value = attr.value.to_string();
            let exists = {
                let store = self.store();
                match store.get_attribute(*target, &name) {
                    Ok(value) => value.is_some(),
                    Err(error) => {
                        self.record_error(error);
                        return;
                    }
                }
            };
            if !exists {
                let result = self.store_mut().set_attribute(*target, name, value);
                self.record_result(result);
            }
        }
    }

    fn associate_with_form(
        &self,
        _target: &Self::Handle,
        _form: &Self::Handle,
        _nodes: (&Self::Handle, Option<&Self::Handle>),
    ) {
    }

    fn remove_from_parent(&self, target: &Self::Handle) {
        if self.is_ignored(*target) {
            return;
        }
        let parent = {
            let store = self.store();
            match store.node(*target) {
                Ok(node) => node.parent,
                Err(error) => {
                    self.record_error(error);
                    return;
                }
            }
        };
        if let Some(parent) = parent {
            let result = self.store_mut().remove_child(parent, *target);
            self.record_result(result);
        }
    }

    fn reparent_children(&self, node: &Self::Handle, new_parent: &Self::Handle) {
        loop {
            let child = {
                let store = self.store();
                match store.node(*node) {
                    Ok(node) => node.first_child,
                    Err(error) => {
                        self.record_error(error);
                        return;
                    }
                }
            };
            let Some(child) = child else {
                return;
            };
            let result = self.store_mut().append_child(*new_parent, child);
            if self.record_result(result).is_none() {
                return;
            }
        }
    }

    fn is_mathml_annotation_xml_integration_point(&self, handle: &Self::Handle) -> bool {
        self.mathml_annotation_xml_integration_points
            .borrow()
            .get(handle.index())
            .copied()
            .unwrap_or(false)
    }
}

#[cfg(test)]
mod tests {
    use super::{
        create_html_fragment, insert_html_fragment, parse_html_document, parse_html_fragment,
        replace_with_html_fragment,
    };
    use crate::{query_selector, serialize_children, serialize_node, text_content};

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

    #[test]
    fn creates_detached_html_fragments_in_existing_store() {
        let mut store = parse_html_document("<main></main>").unwrap();
        let fragment = create_html_fragment(&mut store, "<span>Hi</span><!--ok-->", "div").unwrap();

        assert_eq!(
            serialize_children(&store, fragment).unwrap(),
            "<span>Hi</span><!--ok-->"
        );
        assert_eq!(store.node(fragment).unwrap().parent, None);
    }

    #[test]
    fn inserts_html_fragments_at_native_references() {
        let mut store =
            parse_html_document("<main><p id=target>Text</p><footer></footer></main>").unwrap();
        let body = store.body();
        let target = query_selector(&store, body, "#target").unwrap().unwrap();
        let footer = query_selector(&store, body, "footer").unwrap().unwrap();
        let main = query_selector(&store, body, "main").unwrap().unwrap();

        assert!(
            insert_html_fragment(&mut store, main, Some(target), "<header>A</header>", "div")
                .unwrap()
        );
        assert!(
            insert_html_fragment(&mut store, main, Some(footer), "<aside>B</aside>", "div")
                .unwrap()
        );
        assert!(insert_html_fragment(&mut store, target, None, "<span>C</span>", "div").unwrap());

        assert_eq!(
            serialize_children(&store, main).unwrap(),
            "<header>A</header><p id=\"target\">Text<span>C</span></p><aside>B</aside><footer></footer>"
        );
    }

    #[test]
    fn replaces_nodes_with_html_fragments() {
        let mut store =
            parse_html_document("<main><p id=target>Old</p><footer>End</footer></main>").unwrap();
        let body = store.body();
        let target = query_selector(&store, body, "#target").unwrap().unwrap();
        let main = query_selector(&store, body, "main").unwrap().unwrap();

        assert!(replace_with_html_fragment(
            &mut store,
            target,
            "<section>New</section><aside>Side</aside>",
            "div"
        )
        .unwrap());

        assert_eq!(
            serialize_children(&store, main).unwrap(),
            "<section>New</section><aside>Side</aside><footer>End</footer>"
        );
        assert!(query_selector(&store, body, "#target").unwrap().is_none());
    }

    #[test]
    fn preserves_template_contents_as_detached_fragments() {
        let store = parse_html_document(
            "<template id='tpl'><button id='save'>Save</button><span>Next</span></template>",
        )
        .unwrap();
        let template = store.elements_by_id("tpl")[0];
        let content = store.template_content(template).unwrap().unwrap();

        assert_eq!(store.children(template).unwrap(), Vec::new());
        assert_eq!(
            serialize_children(&store, content).unwrap(),
            "<button id=\"save\">Save</button><span>Next</span>"
        );
        assert_eq!(
            serialize_node(&store, template).unwrap(),
            "<template id=\"tpl\"><button id=\"save\">Save</button><span>Next</span></template>"
        );
        assert_eq!(text_content(&store, template).unwrap(), "");
        assert_eq!(text_content(&store, content).unwrap(), "SaveNext");
        assert_eq!(query_selector(&store, store.body(), "#save").unwrap(), None);
        assert!(query_selector(&store, content, "#save").unwrap().is_some());
    }

    #[test]
    fn preserves_document_type_nodes() {
        let store = parse_html_document(
            "<!doctype html public \"-//W3C//DTD HTML 4.01//EN\" \"http://www.w3.org/TR/html4/strict.dtd\"><p>Hello</p>",
        )
        .unwrap();
        let document_type = store.document_type().unwrap();

        assert_eq!(store.node_name(document_type).unwrap(), "html");
        assert_eq!(
            store.document_type_public_id(document_type).unwrap(),
            "-//W3C//DTD HTML 4.01//EN"
        );
        assert_eq!(
            store.document_type_system_id(document_type).unwrap(),
            "http://www.w3.org/TR/html4/strict.dtd"
        );
        assert_eq!(
            serialize_node(&store, document_type).unwrap(),
            "<!DOCTYPE html PUBLIC \"-//W3C//DTD HTML 4.01//EN\" \"http://www.w3.org/TR/html4/strict.dtd\">"
        );
        assert_eq!(
            store.node(document_type).unwrap().parent,
            Some(store.document_node())
        );
        assert_eq!(
            store.node(document_type).unwrap().next_sibling,
            Some(store.document_element())
        );
    }
}
