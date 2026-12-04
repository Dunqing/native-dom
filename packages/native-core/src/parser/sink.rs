use crate::node::ElementNamespace;
use crate::{DocumentStore, NodeId, NodeKind, StoreError};
use html5ever::tendril::StrTendril;
use html5ever::tree_builder::{ElementFlags, NodeOrText, QuirksMode, TreeSink};
use html5ever::{ns, Attribute, LocalName, Namespace, QualName};
use std::cell::{Cell, Ref, RefCell, RefMut};

/// Chromium's kMaximumHTMLParserDOMTreeDepth: the open elements past which the parser
/// attaches new elements to their parent's parent.
const MAX_PARSER_TREE_DEPTH: u32 = 512;

pub(super) struct ParseOutput {
    pub(super) error: Option<StoreError>,
}

/// Builds the parsed nodes in the store it borrows: a fragment parse needs no store of
/// its own.
pub(super) struct HtmlSink<'store> {
    store: RefCell<&'store mut DocumentStore>,
    document: NodeId,
    /// Arena index of the first node this parse can create. The side tables
    /// below are indexed from it, so their size follows the parsed markup
    /// rather than every node the document has ever allocated.
    first_new_index: usize,
    /// Whether the store had freed slots when the parse began. Only then can an element
    /// take one, and need the odd side-table slots (`slot`).
    reuses_slots: bool,
    /// Elements this parse created in freed slots (below `first_new_index`), by slot index,
    /// with their order among them.
    reused: RefCell<rustc_hash::FxHashMap<u32, usize>>,
    /// Each element's name and its depth in the parser's stack of open elements
    /// (`append_node`), by slot.
    element_names: RefCell<Vec<Option<(QualName, u32)>>>,
    template_contents: RefCell<Vec<Option<NodeId>>>,
    mathml_annotation_xml_integration_points: RefCell<Vec<bool>>,
    ignored_nodes: RefCell<Vec<bool>>,
    has_ignored_nodes: Cell<bool>,
    error: RefCell<Option<StoreError>>,
    /// Whether this is a fragment parse, which sets no parser form owners (Chromium).
    fragment: bool,
}

impl<'store> HtmlSink<'store> {
    pub(super) fn new(store: &'store mut DocumentStore, document: NodeId) -> Self {
        let first_new_index = store.arena_len();
        let reuses_slots = store.slot_counts().1 > 0;
        Self {
            store: RefCell::new(store),
            document,
            first_new_index,
            reuses_slots,
            reused: RefCell::default(),
            element_names: RefCell::new(Vec::new()),
            template_contents: RefCell::new(Vec::new()),
            mathml_annotation_xml_integration_points: RefCell::new(Vec::new()),
            ignored_nodes: RefCell::new(Vec::new()),
            has_ignored_nodes: Cell::new(false),
            error: RefCell::new(None),
            fragment: false,
        }
    }

    /// A sink for a fragment parse.
    pub(super) fn for_fragment(store: &'store mut DocumentStore, parent: NodeId) -> Self {
        Self {
            fragment: true,
            ..Self::new(store, parent)
        }
    }

    /// TreeSink callbacks take `&self`. Each borrow ends before the next one
    /// starts, so a still-held borrow is a bug and panics instead of aliasing.
    fn store(&self) -> Ref<'_, DocumentStore> {
        Ref::map(self.store.borrow(), |store| &**store)
    }

    fn store_mut(&self) -> RefMut<'_, DocumentStore> {
        RefMut::map(self.store.borrow_mut(), |store| &mut **store)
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
        self.slot(node).is_some_and(|slot| {
            self.ignored_nodes
                .borrow()
                .get(slot)
                .copied()
                .unwrap_or(false)
        })
    }

    /// The side-table slot of an element this parse created, or None for nodes that
    /// existed before it, which have no entries. When freed slots can be taken, elements in
    /// new slots take the even table slots and elements in freed slots the odd ones;
    /// otherwise new slots map one to one, so the tables are half as long.
    fn slot(&self, node: NodeId) -> Option<usize> {
        match node.index().checked_sub(self.first_new_index) {
            Some(fresh) if self.reuses_slots => Some(fresh * 2),
            Some(fresh) => Some(fresh),
            None => self
                .reused
                .borrow()
                .get(&(node.index() as u32))
                .map(|order| order * 2 + 1),
        }
    }

    /// Records an element created in a freed slot, so `slot` finds its entries.
    fn note_created(&self, node: NodeId) {
        if node.index() < self.first_new_index {
            let mut reused = self.reused.borrow_mut();
            let order = reused.len();
            reused.insert(node.index() as u32, order);
        }
    }

    fn new_node_slot(&self, node: NodeId) -> usize {
        self.slot(node)
            .expect("the parser only records nodes it created")
    }

    fn set_element_name(&self, node: NodeId, name: QualName) {
        let slot = self.new_node_slot(node);
        let mut names = self.element_names.borrow_mut();
        grow_options_to_slot(&mut names, slot);
        names[slot] = Some((name, 0));
    }

    fn set_template_contents(&self, node: NodeId, contents: NodeId) {
        let slot = self.new_node_slot(node);
        let mut template_contents = self.template_contents.borrow_mut();
        grow_options_to_slot(&mut template_contents, slot);
        template_contents[slot] = Some(contents);
    }

    fn template_contents_for(&self, node: NodeId) -> NodeId {
        let existing = self.store().template_content(node);
        match existing {
            Ok(Some(contents)) => contents,
            _ => {
                let mut store = self.store_mut();
                let contents = store.create_document_fragment();
                let result = store.set_template_content(node, contents);
                drop(store);
                self.record_result(result);
                contents
            }
        }
    }

    fn set_mathml_annotation_xml_integration_point(&self, node: NodeId) {
        let slot = self.new_node_slot(node);
        let mut points = self.mathml_annotation_xml_integration_points.borrow_mut();
        grow_bools_to_slot(&mut points, slot);
        points[slot] = true;
    }

    fn mark_ignored(&self, node: NodeId) {
        let slot = self.new_node_slot(node);
        let mut ignored_nodes = self.ignored_nodes.borrow_mut();
        grow_bools_to_slot(&mut ignored_nodes, slot);
        ignored_nodes[slot] = true;
        self.has_ignored_nodes.set(true);
    }

    fn append_text(&self, parent: NodeId, text: StrTendril) {
        if text.is_empty() || self.is_ignored(parent) {
            return;
        }

        // html5ever delivers text in small chunks (a few bytes each inside
        // <style>), so a chunk extends the previous text node in place.
        if let Some(last_child) = {
            let store = self.store();
            match store.node(parent) {
                Ok(parent_node) => parent_node.last_child.filter(|&last_child| {
                    store
                        .node(last_child)
                        .is_ok_and(|child| matches!(child.kind, NodeKind::Text(_)))
                }),
                Err(error) => {
                    self.record_error(error);
                    return;
                }
            }
        } {
            let result = self.store_mut().append_node_data(last_child, &text);
            self.record_result(result);
            return;
        }

        let text_node = self.store_mut().create_text(&*text);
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
            let previous_text = sibling_node.previous_sibling.filter(|&previous| {
                store
                    .node(previous)
                    .is_ok_and(|node| matches!(node.kind, NodeKind::Text(_)))
            });
            (parent, previous_text)
        };

        if let Some(previous) = previous_text {
            let result = self.store_mut().append_node_data(previous, &text);
            self.record_result(result);
            return;
        }

        let text_node = self.store_mut().create_text(&*text);
        let result = self
            .store_mut()
            .insert_before(parent, text_node, Some(sibling));
        self.record_result(result);
    }

    /// The depth of the stack of open elements while `node` is the current node: 0 for
    /// the parse's root, which isn't on the stack, and 1 for the html element (a fragment
    /// parse's own html element included). A template's contents take the template's.
    fn stack_depth(&self, node: NodeId) -> u32 {
        if node == self.document {
            return 0;
        }
        let depth = self.slot(node).and_then(|slot| {
            let names = self.element_names.borrow();
            names
                .get(slot)
                .and_then(Option::as_ref)
                .map(|(_, depth)| *depth)
        });
        match depth {
            Some(depth) => depth,
            None => {
                let template = self.store().host_of_root(node);
                template.map_or(0, |template| self.stack_depth(template))
            }
        }
    }

    fn append_node(&self, parent: NodeId, child: NodeId) {
        if self.is_ignored(parent) || self.is_ignored(child) {
            return;
        }
        // Chromium (HTMLConstructionSite::AttachLater): past kMaximumHTMLParserDOMTreeDepth
        // open elements, an element or comment goes to its parent's parent instead, so
        // markup alone can't build a tree deep enough to overflow the native stack. The
        // stack still grows, so everything after it lands on that level too.
        let depth = self.stack_depth(parent);
        let mut target = parent;
        if depth > MAX_PARSER_TREE_DEPTH {
            let store = self.store();
            // The parent of a template's contents is the template's parent.
            let element = store.host_of_root(parent).unwrap_or(parent);
            if let Ok(Some(grandparent)) = store.node(element).map(|node| node.parent) {
                target = grandparent;
            }
        }
        if let Some(slot) = self.slot(child) {
            if let Some(Some((_, child_depth))) = self.element_names.borrow_mut().get_mut(slot) {
                *child_depth = depth + 1;
            }
        }
        let result = self.store_mut().append_child(target, child);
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
        // A foster-parented element is still pushed onto the stack of open elements.
        if let Some(slot) = self.slot(child) {
            let depth = self.stack_depth(parent) + 1;
            if let Some(Some((_, child_depth))) = self.element_names.borrow_mut().get_mut(slot) {
                *child_depth = depth;
            }
        }
        let result = self.store_mut().insert_before(parent, child, Some(sibling));
        self.record_result(result);
    }
}

fn grow_options_to_slot<T>(values: &mut Vec<Option<T>>, slot: usize) {
    if values.len() <= slot {
        values.resize_with(slot + 1, || None);
    }
}

fn grow_bools_to_slot(values: &mut Vec<bool>, slot: usize) {
    if values.len() <= slot {
        values.resize(slot + 1, false);
    }
}

fn element_namespace(namespace: &Namespace) -> ElementNamespace {
    match *namespace {
        ns!(html) => ElementNamespace::Html,
        ns!(svg) => ElementNamespace::Svg,
        ns!(mathml) => ElementNamespace::MathMl,
        _ => ElementNamespace::Other,
    }
}

/// The attribute's qualified name. On foreign elements the parser splits names
/// such as `xlink:href` and `xml:lang` into a prefix and a local name; the
/// attribute list is keyed by qualified name, so the prefix must stay or
/// `xlink:href` would read back, and serialize, as `href`. html5ever gives
/// `xmlns` an empty prefix, which is not part of the name.
fn attribute_qualified_name(name: &QualName) -> LocalName {
    match &name.prefix {
        Some(prefix) if !prefix.is_empty() => LocalName::from(format!("{prefix}:{}", name.local)),
        _ => name.local.clone(),
    }
}

impl TreeSink for HtmlSink<'_> {
    type ElemName<'a>
        = Ref<'a, QualName>
    where
        Self: 'a;
    type Handle = NodeId;
    type Output = ParseOutput;

    fn finish(self) -> Self::Output {
        let Self {
            store,
            error,
            first_new_index,
            reused,
            ..
        } = self;
        let store = store.into_inner();
        // Nodes the parse made and left without a parent, such as a fragment parse's
        // context element, can be freed like removed ones.
        let reused = reused.into_inner();
        store.note_parser_roots(
            (first_new_index..store.arena_len()).chain(reused.keys().map(|&index| index as usize)),
        );
        ParseOutput {
            error: error.into_inner(),
        }
    }

    fn parse_error(&self, _msg: std::borrow::Cow<'static, str>) {}

    fn get_document(&self) -> Self::Handle {
        self.document
    }

    fn elem_name<'a>(&'a self, target: &'a Self::Handle) -> Self::ElemName<'a> {
        let slot = self.slot(*target);
        Ref::map(self.element_names.borrow(), |names| {
            slot.and_then(|slot| names.get(slot))
                .and_then(Option::as_ref)
                .map(|(name, _)| name)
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
            name.local.clone(),
            element_namespace(&name.ns),
            attrs.iter().map(|attr| {
                (
                    attribute_qualified_name(&attr.name),
                    compact_str::CompactString::from(&*attr.value),
                )
            }),
        );
        self.note_created(element);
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
        self.store_mut().create_comment(&*text)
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
        let slot = self.slot(*target);
        self.template_contents
            .borrow()
            .get(slot.expect("html5ever requested template contents for a non-template node"))
            .and_then(|contents| *contents)
            .expect("html5ever requested template contents for a non-template node")
    }

    fn same_node(&self, x: &Self::Handle, y: &Self::Handle) -> bool {
        x == y
    }

    fn set_quirks_mode(&self, mode: QuirksMode) {
        self.store_mut().quirks_mode = mode == QuirksMode::Quirks;
    }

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
            let name = attribute_qualified_name(&attr.name);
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

    /// The parser's form owner for a control it inserts while its form element pointer
    /// is set. The store keeps it only when the form won't be the control's nearest form
    /// ancestor and is in the tree the control goes into. Chromium sets none in fragment
    /// parses (`innerHTML` of `<table><form><tr><td><input>` leaves `input.form` null).
    fn associate_with_form(
        &self,
        target: &Self::Handle,
        form: &Self::Handle,
        nodes: (&Self::Handle, Option<&Self::Handle>),
    ) {
        if self.fragment {
            return;
        }
        let (parent, _) = nodes;
        let keep = {
            let store = self.store();
            // `img` is form-associated but never listed in `form.elements`.
            if store.is_element_named(*target, "img") {
                return;
            }
            // From the insertion parent (or, when foster parenting, the table) up: the
            // form above it means the ancestor walk finds it.
            let mut current = *parent;
            loop {
                if current == *form {
                    return;
                }
                match store.node(current).map(|node| node.parent) {
                    Ok(Some(next)) => current = next,
                    Ok(None) => break,
                    Err(_) => return,
                }
            }
            let parent_root = current;
            let mut current = *form;
            while let Ok(Some(next)) = store.node(current).map(|node| node.parent) {
                current = next;
            }
            current == parent_root
        };
        if keep {
            self.store_mut().parser_form_owners.insert(*target, *form);
        }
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
        self.slot(*handle).is_some_and(|slot| {
            self.mathml_annotation_xml_integration_points
                .borrow()
                .get(slot)
                .copied()
                .unwrap_or(false)
        })
    }
}
