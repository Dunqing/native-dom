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
    /// Whether a fragment parse attaches declarative shadow roots (`setHTMLUnsafe()`).
    fragment_declarative_shadow_roots: bool,
    /// The `selectedcontent` elements this parse created, filled at the end.
    selectedcontents: RefCell<Vec<NodeId>>,
    /// The `shadowrootmode` value of the template start tag being processed, when
    /// `fold_shadow_root_mode` lowercased it; the template element keeps it.
    shadow_root_mode_original: RefCell<Option<StrTendril>>,
}

impl<'store> HtmlSink<'store> {
    /// Lowercases the `shadowrootmode` of a template start tag that is "open" or "closed"
    /// in another case, before the tree builder reads it: html5ever 0.40.1 matches the
    /// values exactly, but the attribute is enumerated, so ASCII case-insensitive, and
    /// Chromium attaches for `OPEN`. Only where a declarative shadow root can attach; the
    /// template element keeps the original value (seen when attaching fails).
    pub(super) fn fold_shadow_root_mode(&self, tag: &mut html5ever::tokenizer::Tag) {
        let mut original = None;
        if self.allow_declarative_shadow_roots(&self.document) {
            let attr = tag.attrs.iter_mut().find(|attr| {
                attr.name.ns == ns!() && attr.name.local == html5ever::local_name!("shadowrootmode")
            });
            if let Some(attr) = attr {
                for mode in ["open", "closed"] {
                    if &*attr.value != mode && attr.value.eq_ignore_ascii_case(mode) {
                        original = Some(std::mem::replace(&mut attr.value, mode.into()));
                    }
                }
            }
        }
        *self.shadow_root_mode_original.borrow_mut() = original;
    }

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
            fragment_declarative_shadow_roots: false,
            selectedcontents: RefCell::default(),
            shadow_root_mode_original: RefCell::new(None),
        }
    }

    /// A sink for a fragment parse.
    pub(super) fn for_fragment(
        store: &'store mut DocumentStore,
        parent: NodeId,
        declarative_shadow_roots: bool,
    ) -> Self {
        Self {
            fragment: true,
            fragment_declarative_shadow_roots: declarative_shadow_roots,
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

/// Fills each select's first `selectedcontent` with a copy of the select's selected
/// option's children, as Chromium 158's parser leaves a customizable select (the HTML
/// Standard's "maybe clone an option into selectedcontent", and the same step when the
/// `selectedcontent` comes after the option). Only parsed markup: a later change of
/// selection doesn't update it.
fn fill_selectedcontents(
    store: &mut DocumentStore,
    selectedcontents: &[NodeId],
) -> Result<(), StoreError> {
    let mut selects = Vec::new();
    for &selectedcontent in selectedcontents {
        let Some(select) = nearest_ancestor_select(store, selectedcontent) else {
            continue;
        };
        // Only the first selectedcontent of a select without `multiple` is enabled.
        if selects.contains(&select) || store.get_attribute(select, "multiple")?.is_some() {
            continue;
        }
        selects.push(select);
        let mut first_selectedcontent = None;
        let mut first_enabled = None;
        let mut last_selected = None;
        let mut current = store.node(select)?.first_child;
        while let Some(id) = current {
            let is_select = store.is_html_element_named(id, "select");
            if is_select {
                // A nested select's descendants are its own.
                current = next_skipping_children(store, select, id)?;
                continue;
            }
            if first_selectedcontent.is_none() && store.is_html_element_named(id, "selectedcontent")
            {
                first_selectedcontent = Some(id);
            }
            if store.is_html_element_named(id, "option") {
                if store.get_attribute(id, "selected")?.is_some() {
                    last_selected = Some(id);
                }
                if first_enabled.is_none() && !option_is_disabled(store, select, id)? {
                    first_enabled = Some(id);
                }
            }
            current = store.next_in_tree_order(select, id)?;
        }
        let (Some(target), Some(option)) = (first_selectedcontent, last_selected.or(first_enabled))
        else {
            continue;
        };
        if target != selectedcontent {
            continue;
        }
        store.clear_children(target)?;
        let mut child = store.node(option)?.first_child;
        while let Some(id) = child {
            let copy = store.clone_node(id, true)?;
            store.append_child(target, copy)?;
            child = store.node(id)?.next_sibling;
        }
    }
    Ok(())
}

/// Whether `option` is disabled: its own `disabled` attribute, or its nearest `optgroup`
/// ancestor below `select`'s (Chromium 158 counts one with a `div` between them).
fn option_is_disabled(
    store: &DocumentStore,
    select: NodeId,
    option: NodeId,
) -> Result<bool, StoreError> {
    if store.attribute(option, "disabled")?.is_some() {
        return Ok(true);
    }
    let mut current = store.node(option)?.parent;
    while let Some(parent) = current {
        if parent == select {
            break;
        }
        if store.is_html_element_named(parent, "optgroup") {
            return Ok(store.attribute(parent, "disabled")?.is_some());
        }
        current = store.node(parent)?.parent;
    }
    Ok(false)
}

fn nearest_ancestor_select(store: &DocumentStore, id: NodeId) -> Option<NodeId> {
    let mut current = store.node(id).ok()?.parent;
    while let Some(parent) = current {
        if store.is_html_element_named(parent, "select") {
            return Some(parent);
        }
        current = store.node(parent).ok()?.parent;
    }
    None
}

/// The node after `id` in tree order within `root`, past `id`'s descendants.
fn next_skipping_children(
    store: &DocumentStore,
    root: NodeId,
    id: NodeId,
) -> Result<Option<NodeId>, StoreError> {
    let mut current = id;
    loop {
        if current == root {
            return Ok(None);
        }
        let node = store.node(current)?;
        if let Some(next) = node.next_sibling {
            return Ok(Some(next));
        }
        match node.parent {
            Some(parent) => current = parent,
            None => return Ok(None),
        }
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
            selectedcontents,
            ..
        } = self;
        let store = store.into_inner();
        let selectedcontents = selectedcontents.into_inner();
        let error = error.into_inner().or_else(|| {
            if selectedcontents.is_empty() {
                None
            } else {
                fill_selectedcontents(store, &selectedcontents).err()
            }
        });
        // Nodes the parse made and left without a parent, such as a fragment parse's
        // context element, can be freed like removed ones.
        let reused = reused.into_inner();
        store.note_parser_roots(
            (first_new_index..store.arena_len()).chain(reused.keys().map(|&index| index as usize)),
        );
        ParseOutput { error }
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
        let original_mode = self.shadow_root_mode_original.borrow();
        let element = self.store_mut().create_element_with_attributes(
            name.local.clone(),
            element_namespace(&name.ns),
            attrs.iter().map(|attr| {
                let value = match &*original_mode {
                    Some(original)
                        if flags.template
                            && attr.name.ns == ns!()
                            && attr.name.local == html5ever::local_name!("shadowrootmode") =>
                    {
                        original
                    }
                    _ => &attr.value,
                };
                (
                    attribute_qualified_name(&attr.name),
                    compact_str::CompactString::from(&**value),
                )
            }),
        );
        drop(original_mode);
        self.note_created(element);
        if name.ns == ns!(html) && name.local == html5ever::local_name!("selectedcontent") {
            self.selectedcontents.borrow_mut().push(element);
        }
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

    /// Declarative shadow roots attach in whole-document parses of documents with
    /// scripting or that allow them (`parseHTMLUnsafe()`, not `DOMParser`), and in fragment parses that allow them
    /// (`setHTMLUnsafe()`, not `innerHTML`).
    fn allow_declarative_shadow_roots(&self, _intended_parent: &Self::Handle) -> bool {
        if self.fragment {
            self.fragment_declarative_shadow_roots
        } else {
            let store = self.store();
            store.scripting || store.allows_declarative_shadow_roots
        }
    }

    /// Attaches a shadow root to `host` for a `<template shadowrootmode>`, whose contents
    /// the parser then builds in it. As in Chromium, a host that already has a shadow
    /// root, or that `attachShadow()` refuses, keeps the template.
    fn attach_declarative_shadow(
        &self,
        host: &Self::Handle,
        template: &Self::Handle,
        attrs: &[Attribute],
    ) -> bool {
        use crate::document::*;
        {
            let store = self.store();
            let valid = match store.node(*host).map(|node| &node.kind) {
                Ok(NodeKind::Element(element)) => is_valid_shadow_host(element),
                _ => false,
            };
            if !valid || store.shadow_root_of(*host).is_some() {
                return false;
            }
        }
        let mut flags = 0;
        for attr in attrs {
            flags |= match &*attr.name.local {
                "shadowrootmode" if attr.value.eq_ignore_ascii_case("closed") => {
                    DECLARATIVE_SHADOW_CLOSED
                }
                "shadowrootclonable" => DECLARATIVE_SHADOW_CLONABLE,
                "shadowrootserializable" => DECLARATIVE_SHADOW_SERIALIZABLE,
                "shadowrootdelegatesfocus" => DECLARATIVE_SHADOW_DELEGATES_FOCUS,
                "shadowrootslotassignment" if attr.value.eq_ignore_ascii_case("manual") => {
                    DECLARATIVE_SHADOW_MANUAL_SLOTS
                }
                _ => 0,
            };
        }
        let mut store = self.store_mut();
        let root = store.create_document_fragment();
        let result = store.attach_shadow_root(*host, root);
        if result.is_ok() {
            if flags & DECLARATIVE_SHADOW_MANUAL_SLOTS != 0 {
                store.set_manual_slot_assignment(root);
            }
            store.declarative_shadow_roots.push((*host, root, flags));
        }
        drop(store);
        if self.record_result(result).is_none() {
            return false;
        }
        // The template, which stays out of the tree, has the shadow root as its contents.
        self.set_template_contents(*template, root);
        true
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
