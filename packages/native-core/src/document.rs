use crate::node::{DocumentTypeData, ElementData, NodeData, NodeId, NodeKind};
use std::collections::HashMap;
use std::fmt;

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum StoreError {
    InvalidNode(NodeId),
    InvalidParent(NodeId),
    HierarchyRequest,
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidNode(id) => write!(f, "invalid node id {id:?}"),
            Self::InvalidParent(id) => write!(f, "invalid parent node id {id:?}"),
            Self::HierarchyRequest => write!(f, "operation would create an invalid DOM hierarchy"),
        }
    }
}

impl std::error::Error for StoreError {}

#[derive(Clone, Debug)]
struct NodeSlot {
    generation: u32,
    node: Option<NodeData>,
}

#[derive(Clone, Debug, Default)]
pub struct StoreStats {
    pub mutation_version: u64,
    pub nodes_created: u64,
}

const DOCUMENT_POSITION_DISCONNECTED: i32 = 1;
const DOCUMENT_POSITION_PRECEDING: i32 = 2;
const DOCUMENT_POSITION_FOLLOWING: i32 = 4;
const DOCUMENT_POSITION_CONTAINS: i32 = 8;
const DOCUMENT_POSITION_CONTAINED_BY: i32 = 16;
const DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: i32 = 32;

#[derive(Clone, Debug)]
pub struct DocumentStore {
    nodes: Vec<NodeSlot>,
    document_node: NodeId,
    document_element: NodeId,
    head: NodeId,
    body: NodeId,
    id_index: HashMap<String, Vec<NodeId>>,
    class_index: HashMap<String, Vec<NodeId>>,
    tag_index: HashMap<String, Vec<NodeId>>,
    stats: StoreStats,
}

impl Default for DocumentStore {
    fn default() -> Self {
        Self::new()
    }
}

impl DocumentStore {
    pub fn new() -> Self {
        let mut store = Self {
            nodes: Vec::new(),
            document_node: NodeId::new(0, 0),
            document_element: NodeId::new(0, 0),
            head: NodeId::new(0, 0),
            body: NodeId::new(0, 0),
            id_index: HashMap::new(),
            class_index: HashMap::new(),
            tag_index: HashMap::new(),
            stats: StoreStats::default(),
        };

        let document = store.insert_node(NodeKind::Document);
        let html = store.create_element("html");
        let head = store.create_element("head");
        let body = store.create_element("body");

        store
            .append_child(document, html)
            .expect("document accepts html");
        store.append_child(html, head).expect("html accepts head");
        store.append_child(html, body).expect("html accepts body");

        store.document_node = document;
        store.document_element = html;
        store.head = head;
        store.body = body;
        store
    }

    pub(crate) fn new_empty_document() -> Self {
        let mut store = Self {
            nodes: Vec::new(),
            document_node: NodeId::new(0, 0),
            document_element: NodeId::new(0, 0),
            head: NodeId::new(0, 0),
            body: NodeId::new(0, 0),
            id_index: HashMap::new(),
            class_index: HashMap::new(),
            tag_index: HashMap::new(),
            stats: StoreStats::default(),
        };
        let document = store.insert_node(NodeKind::Document);
        store.document_node = document;
        store.document_element = document;
        store.head = document;
        store.body = document;
        store
    }

    pub fn document_node(&self) -> NodeId {
        self.document_node
    }

    pub fn document_element(&self) -> NodeId {
        self.document_element
    }

    pub fn document_type(&self) -> Option<NodeId> {
        let mut child = self.node(self.document_node).ok()?.first_child;
        while let Some(child_id) = child {
            let node = self.node(child_id).ok()?;
            if matches!(node.kind, NodeKind::DocumentType(_)) {
                return Some(child_id);
            }
            child = node.next_sibling;
        }
        None
    }

    pub fn head(&self) -> NodeId {
        self.head
    }

    pub fn body(&self) -> NodeId {
        self.body
    }

    pub fn stats(&self) -> &StoreStats {
        &self.stats
    }

    pub fn create_element(&mut self, local_name: impl Into<String>) -> NodeId {
        let id = self.insert_node(NodeKind::Element(ElementData::new(local_name)));
        self.index_node(id);
        self.ensure_template_content(id);
        id
    }

    pub(crate) fn create_element_with_attributes<I, K, V>(
        &mut self,
        local_name: impl Into<String>,
        attributes: I,
    ) -> NodeId
    where
        I: IntoIterator<Item = (K, V)>,
        K: Into<String>,
        V: Into<String>,
    {
        let mut element = ElementData::new(local_name);
        for (name, value) in attributes {
            element.attributes.insert(name.into(), value.into());
        }

        let id = self.insert_node(NodeKind::Element(element));
        self.index_node(id);
        self.ensure_template_content(id);
        id
    }

    pub fn create_text(&mut self, value: impl Into<String>) -> NodeId {
        self.insert_node(NodeKind::Text(value.into()))
    }

    pub fn create_comment(&mut self, value: impl Into<String>) -> NodeId {
        self.insert_node(NodeKind::Comment(value.into()))
    }

    pub fn create_document_type(
        &mut self,
        name: impl Into<String>,
        public_id: impl Into<String>,
        system_id: impl Into<String>,
    ) -> NodeId {
        self.insert_node(NodeKind::DocumentType(DocumentTypeData::new(
            name, public_id, system_id,
        )))
    }

    pub fn create_document_fragment(&mut self) -> NodeId {
        self.insert_node(NodeKind::DocumentFragment)
    }

    pub fn node(&self, id: NodeId) -> Result<&NodeData, StoreError> {
        self.nodes
            .get(id.index())
            .filter(|slot| slot.generation == id.generation())
            .and_then(|slot| slot.node.as_ref())
            .ok_or(StoreError::InvalidNode(id))
    }

    pub fn node_mut(&mut self, id: NodeId) -> Result<&mut NodeData, StoreError> {
        self.nodes
            .get_mut(id.index())
            .filter(|slot| slot.generation == id.generation())
            .and_then(|slot| slot.node.as_mut())
            .ok_or(StoreError::InvalidNode(id))
    }

    pub fn node_name(&self, id: NodeId) -> Result<String, StoreError> {
        Ok(match &self.node(id)?.kind {
            NodeKind::Document => "#document".to_string(),
            NodeKind::DocumentType(document_type) => document_type.name.clone(),
            NodeKind::DocumentFragment => "#document-fragment".to_string(),
            NodeKind::Element(element) => element.local_name.to_ascii_uppercase(),
            NodeKind::Text(_) => "#text".to_string(),
            NodeKind::Comment(_) => "#comment".to_string(),
        })
    }

    pub fn node_value(&self, id: NodeId) -> Result<Option<String>, StoreError> {
        Ok(match &self.node(id)?.kind {
            NodeKind::Text(value) | NodeKind::Comment(value) => Some(value.clone()),
            NodeKind::Document
            | NodeKind::DocumentType(_)
            | NodeKind::DocumentFragment
            | NodeKind::Element(_) => None,
        })
    }

    pub fn set_node_value(
        &mut self,
        id: NodeId,
        value: impl Into<String>,
    ) -> Result<(), StoreError> {
        match &mut self.node_mut(id)?.kind {
            NodeKind::Text(text) | NodeKind::Comment(text) => {
                *text = value.into();
                self.bump_mutation();
                Ok(())
            }
            NodeKind::Document
            | NodeKind::DocumentType(_)
            | NodeKind::DocumentFragment
            | NodeKind::Element(_) => Ok(()),
        }
    }

    pub fn document_type_name(&self, id: NodeId) -> Result<String, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::DocumentType(document_type) => Ok(document_type.name.clone()),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    pub fn document_type_public_id(&self, id: NodeId) -> Result<String, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::DocumentType(document_type) => Ok(document_type.public_id.clone()),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    pub fn document_type_system_id(&self, id: NodeId) -> Result<String, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::DocumentType(document_type) => Ok(document_type.system_id.clone()),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    pub fn is_element_named(&self, id: NodeId, local_name: impl AsRef<str>) -> bool {
        let Ok(node) = self.node(id) else {
            return false;
        };
        match &node.kind {
            NodeKind::Element(element) => element.local_name == local_name.as_ref(),
            _ => false,
        }
    }

    pub fn template_content(&self, id: NodeId) -> Result<Option<NodeId>, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::Element(element) => Ok(element.template_content),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }

    pub(crate) fn set_template_content(
        &mut self,
        element_id: NodeId,
        content_id: NodeId,
    ) -> Result<(), StoreError> {
        self.ensure_document_fragment(content_id)?;
        match &mut self.node_mut(element_id)?.kind {
            NodeKind::Element(element) => {
                element.template_content = Some(content_id);
                Ok(())
            }
            _ => Err(StoreError::InvalidNode(element_id)),
        }
    }

    pub fn children(&self, parent: NodeId) -> Result<Vec<NodeId>, StoreError> {
        self.node(parent)?;
        let mut children = Vec::new();
        let mut current = self.node(parent)?.first_child;
        while let Some(child) = current {
            children.push(child);
            current = self.node(child)?.next_sibling;
        }
        Ok(children)
    }

    pub fn document_order(&self, root: NodeId) -> Result<Vec<NodeId>, StoreError> {
        self.node(root)?;
        let mut nodes = Vec::new();
        let mut stack = vec![root];
        while let Some(id) = stack.pop() {
            nodes.push(id);
            let mut child = self.node(id)?.last_child;
            while let Some(child_id) = child {
                stack.push(child_id);
                child = self.node(child_id)?.previous_sibling;
            }
        }
        Ok(nodes)
    }

    pub fn root_node(&self, node_id: NodeId) -> Result<NodeId, StoreError> {
        self.node(node_id)?;
        let mut root = node_id;
        while let Some(parent) = self.node(root)?.parent {
            root = parent;
        }
        Ok(root)
    }

    pub fn is_connected(&self, node_id: NodeId) -> Result<bool, StoreError> {
        Ok(self.root_node(node_id)? == self.document_node)
    }

    pub fn contains(&self, ancestor_id: NodeId, node_id: NodeId) -> Result<bool, StoreError> {
        if ancestor_id == node_id {
            self.node(ancestor_id)?;
            return Ok(true);
        }
        self.is_descendant_of(node_id, ancestor_id)
    }

    pub fn is_descendant_of(
        &self,
        node_id: NodeId,
        ancestor_id: NodeId,
    ) -> Result<bool, StoreError> {
        self.node(node_id)?;
        self.node(ancestor_id)?;

        let mut current = self.node(node_id)?.parent;
        while let Some(parent) = current {
            if parent == ancestor_id {
                return Ok(true);
            }
            current = self.node(parent)?.parent;
        }
        Ok(false)
    }

    pub fn compare_document_position(
        &self,
        reference: NodeId,
        other: NodeId,
    ) -> Result<i32, StoreError> {
        self.node(reference)?;
        self.node(other)?;
        if reference == other {
            return Ok(0);
        }

        let root = self.root_node(reference)?;
        if root != self.root_node(other)? {
            return Ok(DOCUMENT_POSITION_DISCONNECTED
                | DOCUMENT_POSITION_FOLLOWING
                | DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC);
        }

        if self.contains(reference, other)? {
            return Ok(DOCUMENT_POSITION_FOLLOWING | DOCUMENT_POSITION_CONTAINED_BY);
        }
        if self.contains(other, reference)? {
            return Ok(DOCUMENT_POSITION_PRECEDING | DOCUMENT_POSITION_CONTAINS);
        }

        Ok(
            if self.first_in_document_order(root, reference, other)? == Some(reference) {
                DOCUMENT_POSITION_FOLLOWING
            } else {
                DOCUMENT_POSITION_PRECEDING
            },
        )
    }

    pub fn first_element_child(&self, node_id: NodeId) -> Result<Option<NodeId>, StoreError> {
        self.node(node_id)?;
        let mut current = self.node(node_id)?.first_child;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                return Ok(Some(id));
            }
            current = node.next_sibling;
        }
        Ok(None)
    }

    pub fn last_element_child(&self, node_id: NodeId) -> Result<Option<NodeId>, StoreError> {
        self.node(node_id)?;
        let mut current = self.node(node_id)?.last_child;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                return Ok(Some(id));
            }
            current = node.previous_sibling;
        }
        Ok(None)
    }

    pub fn next_element_sibling(&self, node_id: NodeId) -> Result<Option<NodeId>, StoreError> {
        self.node(node_id)?;
        let mut current = self.node(node_id)?.next_sibling;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                return Ok(Some(id));
            }
            current = node.next_sibling;
        }
        Ok(None)
    }

    pub fn previous_element_sibling(&self, node_id: NodeId) -> Result<Option<NodeId>, StoreError> {
        self.node(node_id)?;
        let mut current = self.node(node_id)?.previous_sibling;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                return Ok(Some(id));
            }
            current = node.previous_sibling;
        }
        Ok(None)
    }

    pub fn child_element_count(&self, node_id: NodeId) -> Result<u32, StoreError> {
        self.node(node_id)?;
        let mut count = 0;
        let mut current = self.node(node_id)?.first_child;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                count += 1;
            }
            current = node.next_sibling;
        }
        Ok(count)
    }

    pub fn append_child(&mut self, parent: NodeId, child: NodeId) -> Result<NodeId, StoreError> {
        self.ensure_parent_node(parent)?;
        self.node(child)?;
        self.ensure_not_ancestor(child, parent)?;

        if self.node(child)?.parent.is_some() {
            self.detach(child)?;
        }

        let old_last = self.node(parent)?.last_child;
        {
            let child_node = self.node_mut(child)?;
            child_node.parent = Some(parent);
            child_node.previous_sibling = old_last;
            child_node.next_sibling = None;
        }

        if let Some(old_last) = old_last {
            self.node_mut(old_last)?.next_sibling = Some(child);
        } else {
            self.node_mut(parent)?.first_child = Some(child);
        }
        self.node_mut(parent)?.last_child = Some(child);
        self.bump_mutation();
        Ok(child)
    }

    pub fn append_child_with_element_init<I, K, V>(
        &mut self,
        parent: NodeId,
        child: NodeId,
        attributes: I,
        text_content: Option<String>,
    ) -> Result<NodeId, StoreError>
    where
        I: IntoIterator<Item = (K, V)>,
        K: Into<String>,
        V: Into<String>,
    {
        self.ensure_parent_node(parent)?;
        match self.node(child)?.kind {
            NodeKind::Element(_) => {}
            _ => return Err(StoreError::InvalidNode(child)),
        }

        for (name, value) in attributes {
            self.set_attribute(child, name, value)?;
        }
        if let Some(text_content) = text_content {
            self.set_text_content(child, text_content)?;
        }

        self.append_child(parent, child)
    }

    pub fn append_child_with_text_init(
        &mut self,
        parent: NodeId,
        child: NodeId,
        text_content: Option<String>,
    ) -> Result<NodeId, StoreError> {
        self.ensure_parent_node(parent)?;
        match self.node(child)?.kind {
            NodeKind::Element(_) => {}
            _ => return Err(StoreError::InvalidNode(child)),
        }

        if let Some(text_content) = text_content {
            if self.node(child)?.first_child.is_some() {
                self.clear_children(child)?;
            }
            if !text_content.is_empty() {
                let text = self.create_text(text_content);
                self.append_child(child, text)?;
            }
        }

        self.append_child(parent, child)
    }

    pub fn append_text_child(
        &mut self,
        parent: NodeId,
        value: impl Into<String>,
    ) -> Result<NodeId, StoreError> {
        self.ensure_parent_node(parent)?;
        let text = self.create_text(value);
        self.append_child(parent, text)
    }

    pub fn append_document_fragment(
        &mut self,
        parent: NodeId,
        fragment: NodeId,
    ) -> Result<bool, StoreError> {
        self.insert_document_fragment(parent, fragment, None)
    }

    pub fn insert_document_fragment(
        &mut self,
        parent: NodeId,
        fragment: NodeId,
        reference: Option<NodeId>,
    ) -> Result<bool, StoreError> {
        self.ensure_parent_node(parent)?;
        self.ensure_document_fragment(fragment)?;
        self.ensure_not_ancestor(fragment, parent)?;

        let Some(first_child) = self.node(fragment)?.first_child else {
            return Ok(false);
        };
        let last_child = self.node(fragment)?.last_child.unwrap_or(first_child);

        let previous = if let Some(reference) = reference {
            if self.node(reference)?.parent != Some(parent) {
                return Err(StoreError::HierarchyRequest);
            }
            self.node(reference)?.previous_sibling
        } else {
            self.node(parent)?.last_child
        };

        {
            let fragment_node = self.node_mut(fragment)?;
            fragment_node.first_child = None;
            fragment_node.last_child = None;
        }

        self.reparent_sibling_range(first_child, last_child, parent)?;
        self.node_mut(first_child)?.previous_sibling = previous;
        self.node_mut(last_child)?.next_sibling = reference;

        if let Some(previous) = previous {
            self.node_mut(previous)?.next_sibling = Some(first_child);
        } else {
            self.node_mut(parent)?.first_child = Some(first_child);
        }

        if let Some(reference) = reference {
            self.node_mut(reference)?.previous_sibling = Some(last_child);
        } else {
            self.node_mut(parent)?.last_child = Some(last_child);
        }

        self.bump_mutation();
        Ok(true)
    }

    pub fn insert_before(
        &mut self,
        parent: NodeId,
        child: NodeId,
        reference: Option<NodeId>,
    ) -> Result<NodeId, StoreError> {
        self.ensure_parent_node(parent)?;
        self.node(child)?;
        self.ensure_not_ancestor(child, parent)?;

        let Some(reference) = reference else {
            return self.append_child(parent, child);
        };

        if child == reference {
            if self.node(child)?.parent == Some(parent) {
                return Ok(child);
            }
            return Err(StoreError::HierarchyRequest);
        }

        if self.node(reference)?.parent != Some(parent) {
            return Err(StoreError::HierarchyRequest);
        }

        if self.node(child)?.parent.is_some() {
            self.detach(child)?;
        }

        let previous = self.node(reference)?.previous_sibling;
        {
            let child_node = self.node_mut(child)?;
            child_node.parent = Some(parent);
            child_node.previous_sibling = previous;
            child_node.next_sibling = Some(reference);
        }

        if let Some(previous) = previous {
            self.node_mut(previous)?.next_sibling = Some(child);
        } else {
            self.node_mut(parent)?.first_child = Some(child);
        }
        self.node_mut(reference)?.previous_sibling = Some(child);
        self.bump_mutation();
        Ok(child)
    }

    pub fn remove_child(&mut self, parent: NodeId, child: NodeId) -> Result<NodeId, StoreError> {
        if self.node(child)?.parent != Some(parent) {
            return Err(StoreError::HierarchyRequest);
        }
        self.detach(child)?;
        Ok(child)
    }

    pub fn replace_child(
        &mut self,
        parent: NodeId,
        new_child: NodeId,
        old_child: NodeId,
    ) -> Result<NodeId, StoreError> {
        if new_child == old_child {
            if self.node(old_child)?.parent == Some(parent) {
                return Ok(old_child);
            }
            return Err(StoreError::HierarchyRequest);
        }

        if self.node(old_child)?.parent != Some(parent) {
            return Err(StoreError::HierarchyRequest);
        }

        self.insert_before(parent, new_child, Some(old_child))?;
        self.remove_child(parent, old_child)
    }

    pub fn clone_node(&mut self, source: NodeId, deep: bool) -> Result<NodeId, StoreError> {
        let (kind, source_template_content) = cloneable_kind(&self.node(source)?.kind);
        let clone = self.insert_node(kind);
        if matches!(self.node(clone)?.kind, NodeKind::Element(_)) {
            self.index_node(clone);
        }
        if let Some(source_content) = source_template_content {
            let clone_content = self.create_document_fragment();
            self.set_template_content(clone, clone_content)?;
            if deep {
                self.clone_children_into(clone_content, source_content)?;
            }
        }

        if deep {
            self.clone_children_into(clone, source)?;
        }

        Ok(clone)
    }

    pub fn replace_children_from(
        &mut self,
        parent: NodeId,
        source: &DocumentStore,
        source_parent: NodeId,
    ) -> Result<(), StoreError> {
        self.ensure_parent_node(parent)?;
        source.ensure_parent_node(source_parent)?;

        self.clear_children(parent)?;
        let mut child = source.node(source_parent)?.first_child;
        while let Some(child_id) = child {
            let next_child = source.node(child_id)?.next_sibling;
            self.append_subtree_from(parent, source, child_id)?;
            child = next_child;
        }
        Ok(())
    }

    pub fn set_text_content(
        &mut self,
        node_id: NodeId,
        value: impl Into<String>,
    ) -> Result<(), StoreError> {
        let value = value.into();
        if let NodeKind::Text(text) = &mut self.node_mut(node_id)?.kind {
            *text = value;
            self.bump_mutation();
            return Ok(());
        }

        self.clear_children(node_id)?;
        if !value.is_empty() {
            let text = self.create_text(value);
            self.append_child(node_id, text)?;
        }
        self.bump_mutation();
        Ok(())
    }

    pub fn normalize_subtree(&mut self, root: NodeId) -> Result<bool, StoreError> {
        self.node(root)?;
        let mut changed = false;
        self.normalize_children(root, &mut changed)?;
        if changed {
            self.bump_mutation();
        }
        Ok(changed)
    }

    pub fn clear_children(&mut self, parent: NodeId) -> Result<(), StoreError> {
        self.ensure_parent_node(parent)?;
        let mut child = self.node(parent)?.first_child;
        while let Some(child_id) = child {
            let next_child = self.node(child_id)?.next_sibling;
            self.detach(child_id)?;
            child = next_child;
        }
        Ok(())
    }

    pub fn set_attribute(
        &mut self,
        element_id: NodeId,
        name: impl Into<String>,
        value: impl Into<String>,
    ) -> Result<(), StoreError> {
        let name = name.into();
        let value = value.into();
        let old_value = match &mut self.node_mut(element_id)?.kind {
            NodeKind::Element(element) => element.attributes.insert(name.clone(), value.clone()),
            _ => return Err(StoreError::InvalidNode(element_id)),
        };

        if name.eq_ignore_ascii_case("id") {
            self.update_id_index(element_id, old_value.as_deref(), Some(&value));
        } else if name.eq_ignore_ascii_case("class") {
            self.update_class_index(element_id, old_value.as_deref(), Some(&value));
        }

        self.bump_mutation();
        Ok(())
    }

    pub fn get_attribute(
        &self,
        element_id: NodeId,
        name: impl AsRef<str>,
    ) -> Result<Option<String>, StoreError> {
        let node = self.node(element_id)?;
        match &node.kind {
            NodeKind::Element(element) => Ok(element.attributes.get(name.as_ref()).cloned()),
            _ => Err(StoreError::InvalidNode(element_id)),
        }
    }

    pub fn attribute_names(&self, element_id: NodeId) -> Result<Vec<String>, StoreError> {
        let node = self.node(element_id)?;
        match &node.kind {
            NodeKind::Element(element) => Ok(element.attributes.keys().cloned().collect()),
            _ => Err(StoreError::InvalidNode(element_id)),
        }
    }

    pub fn remove_attribute(
        &mut self,
        element_id: NodeId,
        name: impl AsRef<str>,
    ) -> Result<(), StoreError> {
        let name = name.as_ref().to_string();
        let old_value = match &mut self.node_mut(element_id)?.kind {
            NodeKind::Element(element) => element.attributes.remove(&name),
            _ => return Err(StoreError::InvalidNode(element_id)),
        };

        if name.eq_ignore_ascii_case("id") {
            self.update_id_index(element_id, old_value.as_deref(), None);
        } else if name.eq_ignore_ascii_case("class") {
            self.update_class_index(element_id, old_value.as_deref(), None);
        }

        self.bump_mutation();
        Ok(())
    }

    pub fn elements_by_id(&self, id: impl AsRef<str>) -> Vec<NodeId> {
        self.id_index.get(id.as_ref()).cloned().unwrap_or_default()
    }

    pub fn element_by_id(
        &self,
        root: NodeId,
        id: impl AsRef<str>,
    ) -> Result<Option<NodeId>, StoreError> {
        self.node(root)?;
        let mut best = None;
        for candidate in self.indexed_elements_by_id(id.as_ref()).iter().copied() {
            if candidate != root && !self.is_descendant_of(candidate, root)? {
                continue;
            }
            if best.is_none()
                || self.first_in_document_order(root, candidate, best.unwrap())? == Some(candidate)
            {
                best = Some(candidate);
            }
        }
        Ok(best)
    }

    pub(crate) fn indexed_elements_by_id(&self, id: &str) -> &[NodeId] {
        self.id_index.get(id).map(Vec::as_slice).unwrap_or(&[])
    }

    pub fn elements_by_class(&self, class_name: impl AsRef<str>) -> Vec<NodeId> {
        self.class_index
            .get(class_name.as_ref())
            .cloned()
            .unwrap_or_default()
    }

    pub(crate) fn indexed_elements_by_class(&self, class_name: &str) -> &[NodeId] {
        self.class_index
            .get(class_name)
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    pub fn elements_by_class_name(
        &self,
        root: NodeId,
        class_names: impl AsRef<str>,
    ) -> Result<Vec<NodeId>, StoreError> {
        self.node(root)?;
        let mut tokens = Vec::new();
        for token in class_names.as_ref().split_ascii_whitespace() {
            if !tokens.contains(&token) {
                tokens.push(token);
            }
        }
        if tokens.is_empty() {
            return Ok(Vec::new());
        }

        let candidate_token = tokens
            .iter()
            .min_by_key(|token| self.indexed_elements_by_class(token).len())
            .copied()
            .unwrap_or_default();
        Ok(self
            .indexed_elements_by_class(candidate_token)
            .iter()
            .copied()
            .filter(|id| self.is_descendant_of(*id, root).unwrap_or(false))
            .filter(|id| {
                self.node(*id)
                    .ok()
                    .and_then(|node| match &node.kind {
                        NodeKind::Element(element) => element.attributes.get("class"),
                        _ => None,
                    })
                    .is_some_and(|class_attr| {
                        tokens.iter().all(|token| {
                            class_attr
                                .split_ascii_whitespace()
                                .any(|class| class == *token)
                        })
                    })
            })
            .collect())
    }

    pub fn elements_by_name(
        &self,
        root: NodeId,
        name: impl AsRef<str>,
    ) -> Result<Vec<NodeId>, StoreError> {
        self.node(root)?;
        let name = name.as_ref();
        let mut result = Vec::new();
        self.collect_descendant_elements_matching(root, &mut result, &mut |_id, element| {
            element
                .attributes
                .get("name")
                .is_some_and(|value| value == name)
        })?;
        Ok(result)
    }

    pub fn elements_by_tag_name(&self, tag_name: impl AsRef<str>) -> Vec<NodeId> {
        self.tag_index
            .get(&tag_name.as_ref().to_ascii_lowercase())
            .cloned()
            .unwrap_or_default()
    }

    pub(crate) fn indexed_elements_by_tag_name(&self, tag_name: &str) -> &[NodeId] {
        self.tag_index
            .get(&tag_name.to_ascii_lowercase())
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    pub(crate) fn refresh_document_pointers(&mut self) {
        self.document_element = self
            .first_child_by_tag(self.document_node, "html")
            .unwrap_or(self.document_node);

        self.head = self
            .first_descendant_by_tag(self.document_element, "head")
            .unwrap_or(self.document_element);
        self.body = self
            .first_descendant_by_tag(self.document_element, "body")
            .unwrap_or(self.document_element);
    }

    fn insert_node(&mut self, kind: NodeKind) -> NodeId {
        let index = self.nodes.len();
        let id = NodeId::new(index, 1);
        self.nodes.push(NodeSlot {
            generation: 1,
            node: Some(NodeData::new(kind)),
        });
        self.stats.nodes_created += 1;
        id
    }

    fn first_descendant_by_tag(&self, root: NodeId, tag_name: &str) -> Option<NodeId> {
        let mut child = self.node(root).ok()?.first_child;
        while let Some(child_id) = child {
            if self.is_element_named(child_id, tag_name) {
                return Some(child_id);
            }
            if let Some(found) = self.first_descendant_by_tag(child_id, tag_name) {
                return Some(found);
            }
            child = self.node(child_id).ok()?.next_sibling;
        }
        None
    }

    fn first_child_by_tag(&self, root: NodeId, tag_name: &str) -> Option<NodeId> {
        let mut child = self.node(root).ok()?.first_child;
        while let Some(child_id) = child {
            if self.is_element_named(child_id, tag_name) {
                return Some(child_id);
            }
            child = self.node(child_id).ok()?.next_sibling;
        }
        None
    }

    fn first_in_document_order(
        &self,
        root: NodeId,
        first: NodeId,
        second: NodeId,
    ) -> Result<Option<NodeId>, StoreError> {
        if root == first || root == second {
            return Ok(Some(root));
        }

        let mut child = self.node(root)?.first_child;
        while let Some(child_id) = child {
            let next_child = self.node(child_id)?.next_sibling;
            if let Some(found) = self.first_in_document_order(child_id, first, second)? {
                return Ok(Some(found));
            }
            child = next_child;
        }
        Ok(None)
    }

    fn collect_descendant_elements_matching(
        &self,
        root: NodeId,
        result: &mut Vec<NodeId>,
        predicate: &mut impl FnMut(NodeId, &ElementData) -> bool,
    ) -> Result<(), StoreError> {
        let mut child = self.node(root)?.first_child;
        while let Some(child_id) = child {
            let (next_child, matches) = {
                let node = self.node(child_id)?;
                let matches = match &node.kind {
                    NodeKind::Element(element) => predicate(child_id, element),
                    _ => false,
                };
                (node.next_sibling, matches)
            };
            if matches {
                result.push(child_id);
            }
            self.collect_descendant_elements_matching(child_id, result, predicate)?;
            child = next_child;
        }
        Ok(())
    }

    fn append_subtree_from(
        &mut self,
        parent: NodeId,
        source: &DocumentStore,
        source_id: NodeId,
    ) -> Result<NodeId, StoreError> {
        let source_node = source.node(source_id)?;
        match &source_node.kind {
            NodeKind::Document | NodeKind::DocumentFragment => {
                let mut last = None;
                let mut child = source.node(source_id)?.first_child;
                while let Some(child_id) = child {
                    let next_child = source.node(child_id)?.next_sibling;
                    last = Some(self.append_subtree_from(parent, source, child_id)?);
                    child = next_child;
                }
                return last.ok_or(StoreError::InvalidNode(source_id));
            }
            _ => {}
        }

        let (kind, source_template_content) = cloneable_kind(&source_node.kind);
        let id = self.insert_node(kind);
        if matches!(self.node(id)?.kind, NodeKind::Element(_)) {
            self.index_node(id);
        }
        self.append_child(parent, id)?;

        if let Some(source_content) = source_template_content {
            let content = self.create_document_fragment();
            self.set_template_content(id, content)?;
            let mut child = source.node(source_content)?.first_child;
            while let Some(child_id) = child {
                let next_child = source.node(child_id)?.next_sibling;
                self.append_subtree_from(content, source, child_id)?;
                child = next_child;
            }
        }

        let mut child = source.node(source_id)?.first_child;
        while let Some(child_id) = child {
            let next_child = source.node(child_id)?.next_sibling;
            self.append_subtree_from(id, source, child_id)?;
            child = next_child;
        }

        Ok(id)
    }

    fn clone_children_into(&mut self, parent: NodeId, source: NodeId) -> Result<(), StoreError> {
        let mut child = self.node(source)?.first_child;
        while let Some(child_id) = child {
            let next_child = self.node(child_id)?.next_sibling;
            let cloned_child = self.clone_node(child_id, true)?;
            self.append_child(parent, cloned_child)?;
            child = next_child;
        }
        Ok(())
    }

    fn ensure_template_content(&mut self, id: NodeId) {
        if !self.is_element_named(id, "template") {
            return;
        }
        let Ok(None) = self.template_content(id) else {
            return;
        };
        let content = self.create_document_fragment();
        let _ = self.set_template_content(id, content);
    }

    fn ensure_parent_node(&self, id: NodeId) -> Result<(), StoreError> {
        match self.node(id)?.kind {
            NodeKind::Document | NodeKind::DocumentFragment | NodeKind::Element(_) => Ok(()),
            _ => Err(StoreError::InvalidParent(id)),
        }
    }

    fn ensure_document_fragment(&self, id: NodeId) -> Result<(), StoreError> {
        match self.node(id)?.kind {
            NodeKind::DocumentFragment => Ok(()),
            _ => Err(StoreError::InvalidParent(id)),
        }
    }

    fn ensure_not_ancestor(
        &self,
        possible_ancestor: NodeId,
        node: NodeId,
    ) -> Result<(), StoreError> {
        let mut current = Some(node);
        while let Some(id) = current {
            if id == possible_ancestor {
                return Err(StoreError::HierarchyRequest);
            }
            current = self.node(id)?.parent;
        }
        Ok(())
    }

    fn reparent_sibling_range(
        &mut self,
        first: NodeId,
        last: NodeId,
        parent: NodeId,
    ) -> Result<(), StoreError> {
        let mut current = Some(first);
        while let Some(id) = current {
            let next = self.node(id)?.next_sibling;
            self.node_mut(id)?.parent = Some(parent);
            if id == last {
                return Ok(());
            }
            current = next;
        }
        Err(StoreError::HierarchyRequest)
    }

    fn detach(&mut self, child: NodeId) -> Result<(), StoreError> {
        if self.detach_without_bump(child)? {
            self.bump_mutation();
        }
        Ok(())
    }

    fn detach_without_bump(&mut self, child: NodeId) -> Result<bool, StoreError> {
        let (parent, previous_sibling, next_sibling) = {
            let node = self.node(child)?;
            let Some(parent) = node.parent else {
                return Ok(false);
            };
            (parent, node.previous_sibling, node.next_sibling)
        };

        if let Some(previous) = previous_sibling {
            self.node_mut(previous)?.next_sibling = next_sibling;
        } else {
            self.node_mut(parent)?.first_child = next_sibling;
        }

        if let Some(next) = next_sibling {
            self.node_mut(next)?.previous_sibling = previous_sibling;
        } else {
            self.node_mut(parent)?.last_child = previous_sibling;
        }

        let child_node = self.node_mut(child)?;
        child_node.parent = None;
        child_node.previous_sibling = None;
        child_node.next_sibling = None;
        Ok(true)
    }

    fn normalize_children(&mut self, parent: NodeId, changed: &mut bool) -> Result<(), StoreError> {
        let mut child = self.node(parent)?.first_child;
        while let Some(child_id) = child {
            let next = self.node(child_id)?.next_sibling;
            if !matches!(self.node(child_id)?.kind, NodeKind::Text(_)) {
                self.normalize_children(child_id, changed)?;
                child = next;
                continue;
            }

            let mut data = match &self.node(child_id)?.kind {
                NodeKind::Text(text) => text.clone(),
                _ => unreachable!(),
            };
            let mut sibling = next;
            while let Some(sibling_id) = sibling {
                let next_sibling = self.node(sibling_id)?.next_sibling;
                let sibling_text = match &self.node(sibling_id)?.kind {
                    NodeKind::Text(text) => text.clone(),
                    _ => break,
                };
                data.push_str(&sibling_text);
                self.detach_without_bump(sibling_id)?;
                *changed = true;
                sibling = next_sibling;
            }

            if data.is_empty() {
                let next_after_removed_run = self.node(child_id)?.next_sibling;
                self.detach_without_bump(child_id)?;
                *changed = true;
                child = next_after_removed_run;
                continue;
            }

            match &mut self.node_mut(child_id)?.kind {
                NodeKind::Text(text) if *text != data => {
                    *text = data;
                    *changed = true;
                }
                _ => {}
            }
            child = sibling;
        }
        Ok(())
    }

    fn index_node(&mut self, id: NodeId) {
        let Ok(node) = self.node(id) else {
            return;
        };
        let NodeKind::Element(element) = &node.kind else {
            return;
        };

        let local_name = element.local_name.clone();
        let id_attr = element.attributes.get("id").cloned();
        let class_attr = element.attributes.get("class").cloned();

        push_index_entry(&mut self.tag_index, local_name, id);
        if let Some(id_attr) = id_attr {
            push_index_entry(&mut self.id_index, id_attr, id);
        }
        if let Some(class_attr) = class_attr {
            push_class_index_entries(&mut self.class_index, &class_attr, id);
        }
    }

    fn update_id_index(&mut self, id: NodeId, old_value: Option<&str>, new_value: Option<&str>) {
        if old_value == new_value {
            return;
        }
        if let Some(old_value) = old_value {
            remove_index_entry(&mut self.id_index, old_value, id);
        }
        if let Some(new_value) = new_value {
            push_index_entry(&mut self.id_index, new_value, id);
        }
    }

    fn update_class_index(&mut self, id: NodeId, old_value: Option<&str>, new_value: Option<&str>) {
        if old_value == new_value {
            return;
        }
        if let Some(old_value) = old_value {
            remove_class_index_entries(&mut self.class_index, old_value, id);
        }
        if let Some(new_value) = new_value {
            push_class_index_entries(&mut self.class_index, new_value, id);
        }
    }

    fn bump_mutation(&mut self) {
        self.stats.mutation_version += 1;
    }
}

fn push_index_entry(index: &mut HashMap<String, Vec<NodeId>>, key: impl Into<String>, id: NodeId) {
    index.entry(key.into()).or_default().push(id);
}

fn push_class_index_entries(
    index: &mut HashMap<String, Vec<NodeId>>,
    class_attr: &str,
    id: NodeId,
) {
    let mut seen_classes = Vec::new();
    for class_name in class_attr.split_ascii_whitespace() {
        if seen_classes.contains(&class_name) {
            continue;
        }
        seen_classes.push(class_name);
        push_index_entry(index, class_name, id);
    }
}

fn remove_class_index_entries(
    index: &mut HashMap<String, Vec<NodeId>>,
    class_attr: &str,
    id: NodeId,
) {
    let mut seen_classes = Vec::new();
    for class_name in class_attr.split_ascii_whitespace() {
        if seen_classes.contains(&class_name) {
            continue;
        }
        seen_classes.push(class_name);
        remove_index_entry(index, class_name, id);
    }
}

fn remove_index_entry(index: &mut HashMap<String, Vec<NodeId>>, key: &str, id: NodeId) {
    let should_remove = if let Some(nodes) = index.get_mut(key) {
        nodes.retain(|node_id| *node_id != id);
        nodes.is_empty()
    } else {
        false
    };
    if should_remove {
        index.remove(key);
    }
}

fn cloneable_kind(kind: &NodeKind) -> (NodeKind, Option<NodeId>) {
    match kind {
        NodeKind::Element(element) => {
            let mut element = element.clone();
            let template_content = element.template_content.take();
            (NodeKind::Element(element), template_content)
        }
        _ => (kind.clone(), None),
    }
}

#[cfg(test)]
mod tests {
    use super::{
        DocumentStore, DOCUMENT_POSITION_CONTAINED_BY, DOCUMENT_POSITION_FOLLOWING,
        DOCUMENT_POSITION_PRECEDING,
    };

    #[test]
    fn append_child_links_parent_and_siblings() {
        let mut store = DocumentStore::new();
        let first = store.create_element("section");
        let second = store.create_text("hello");

        store.append_child(store.body(), first).unwrap();
        store.append_child(store.body(), second).unwrap();

        assert_eq!(store.children(store.body()).unwrap(), vec![first, second]);
        assert_eq!(store.node(first).unwrap().parent, Some(store.body()));
        assert_eq!(store.node(first).unwrap().next_sibling, Some(second));
        assert_eq!(store.node(second).unwrap().previous_sibling, Some(first));
    }

    #[test]
    fn append_child_moves_existing_child() {
        let mut store = DocumentStore::new();
        let first_parent = store.create_element("div");
        let second_parent = store.create_element("main");
        let child = store.create_element("span");

        store.append_child(store.body(), first_parent).unwrap();
        store.append_child(store.body(), second_parent).unwrap();
        store.append_child(first_parent, child).unwrap();
        store.append_child(second_parent, child).unwrap();

        assert_eq!(store.children(first_parent).unwrap(), Vec::new());
        assert_eq!(store.children(second_parent).unwrap(), vec![child]);
        assert_eq!(store.node(child).unwrap().parent, Some(second_parent));
    }

    #[test]
    fn appends_child_with_element_init_in_one_native_operation() {
        let mut store = DocumentStore::new();
        let list = store.create_element("ul");
        let item = store.create_element("li");
        store.append_child(store.body(), list).unwrap();

        store
            .append_child_with_element_init(
                list,
                item,
                [("class", "item selected"), ("data-index", "1")],
                Some("Row 1".to_string()),
            )
            .unwrap();

        assert_eq!(store.children(list).unwrap(), vec![item]);
        assert_eq!(
            store.get_attribute(item, "class").unwrap().as_deref(),
            Some("item selected")
        );
        assert_eq!(
            store.get_attribute(item, "data-index").unwrap().as_deref(),
            Some("1")
        );
        assert_eq!(crate::text_content(&store, item).unwrap(), "Row 1");
        assert_eq!(store.indexed_elements_by_class("selected"), &[item]);
    }

    #[test]
    fn appends_text_child_in_one_native_operation() {
        let mut store = DocumentStore::new();
        let paragraph = store.create_element("p");
        store.append_child(store.body(), paragraph).unwrap();

        let text = store.append_text_child(paragraph, "Hello").unwrap();

        assert_eq!(store.children(paragraph).unwrap(), vec![text]);
        assert_eq!(store.node(text).unwrap().parent, Some(paragraph));
        assert_eq!(crate::text_content(&store, paragraph).unwrap(), "Hello");
    }

    #[test]
    fn returns_nodes_in_document_order_from_root() {
        let mut store = DocumentStore::new();
        let main = store.create_element("main");
        let first = store.create_element("p");
        let text = store.create_text("A");
        let second = store.create_element("span");
        store.append_child(store.body(), main).unwrap();
        store.append_child(main, first).unwrap();
        store.append_child(first, text).unwrap();
        store.append_child(main, second).unwrap();

        assert_eq!(
            store.document_order(main).unwrap(),
            vec![main, first, text, second]
        );
    }

    #[test]
    fn appends_document_fragment_children_in_one_move() {
        let mut store = DocumentStore::new();
        let fragment = store.create_document_fragment();
        let first = store.create_element("span");
        let second = store.create_element("em");

        store.append_child(fragment, first).unwrap();
        store.append_child(fragment, second).unwrap();
        store
            .append_document_fragment(store.body(), fragment)
            .unwrap();

        assert_eq!(store.children(fragment).unwrap(), Vec::new());
        assert_eq!(store.children(store.body()).unwrap(), vec![first, second]);
        assert_eq!(store.node(first).unwrap().parent, Some(store.body()));
        assert_eq!(store.node(second).unwrap().parent, Some(store.body()));
        assert_eq!(store.node(first).unwrap().previous_sibling, None);
        assert_eq!(store.node(second).unwrap().previous_sibling, Some(first));
    }

    #[test]
    fn inserts_document_fragment_children_before_reference() {
        let mut store = DocumentStore::new();
        let fragment = store.create_document_fragment();
        let first = store.create_element("span");
        let second = store.create_element("em");
        let reference = store.create_element("p");

        store.append_child(store.body(), reference).unwrap();
        store.append_child(fragment, first).unwrap();
        store.append_child(fragment, second).unwrap();
        store
            .insert_document_fragment(store.body(), fragment, Some(reference))
            .unwrap();

        assert_eq!(store.children(fragment).unwrap(), Vec::new());
        assert_eq!(
            store.children(store.body()).unwrap(),
            vec![first, second, reference]
        );
        assert_eq!(
            store.node(reference).unwrap().previous_sibling,
            Some(second)
        );
        assert_eq!(store.node(second).unwrap().next_sibling, Some(reference));
    }

    #[test]
    fn reports_native_tree_relation_helpers() {
        let mut store = DocumentStore::new();
        let first = store.create_element("section");
        let text = store.create_text("gap");
        let second = store.create_element("article");
        let child = store.create_element("button");
        let detached = store.create_element("aside");

        store.append_child(store.body(), first).unwrap();
        store.append_child(store.body(), text).unwrap();
        store.append_child(store.body(), second).unwrap();
        store.append_child(first, child).unwrap();

        assert!(store.is_connected(child).unwrap());
        assert!(!store.is_connected(detached).unwrap());
        assert!(store.contains(first, child).unwrap());
        assert!(store.contains(first, first).unwrap());
        assert!(!store.contains(second, child).unwrap());
        assert_eq!(
            store.first_element_child(store.body()).unwrap(),
            Some(first)
        );
        assert_eq!(
            store.last_element_child(store.body()).unwrap(),
            Some(second)
        );
        assert_eq!(store.next_element_sibling(first).unwrap(), Some(second));
        assert_eq!(store.previous_element_sibling(second).unwrap(), Some(first));
        assert_eq!(store.child_element_count(store.body()).unwrap(), 2);
        assert_eq!(
            store.compare_document_position(first, child).unwrap(),
            DOCUMENT_POSITION_FOLLOWING | DOCUMENT_POSITION_CONTAINED_BY
        );
        assert_eq!(
            store.compare_document_position(second, first).unwrap(),
            DOCUMENT_POSITION_PRECEDING
        );
    }

    #[test]
    fn indexes_id_class_and_tag_attributes() {
        let mut store = DocumentStore::new();
        let element = store.create_element("article");

        store.set_attribute(element, "id", "hero").unwrap();
        store
            .set_attribute(element, "class", "card selected card")
            .unwrap();

        assert_eq!(store.elements_by_id("hero"), vec![element]);
        assert_eq!(store.elements_by_class("card"), vec![element]);
        assert_eq!(store.elements_by_class("selected"), vec![element]);
        assert!(store.elements_by_tag_name("article").contains(&element));

        store.set_attribute(element, "class", "card").unwrap();
        assert_eq!(store.elements_by_class("selected"), Vec::new());
    }

    #[test]
    fn collects_class_and_name_matches_in_tree_order() {
        let mut store = DocumentStore::new();
        let main = store.create_element("main");
        let first = store.create_element("button");
        let nested = store.create_element("span");
        let second = store.create_element("button");
        let outside = store.create_element("button");

        store
            .set_attribute(first, "class", "item selected")
            .unwrap();
        store.set_attribute(first, "name", "action").unwrap();
        store
            .set_attribute(nested, "class", "item selected")
            .unwrap();
        store.set_attribute(nested, "name", "action").unwrap();
        store.set_attribute(second, "class", "item").unwrap();
        store.set_attribute(second, "name", "other").unwrap();
        store
            .set_attribute(outside, "class", "item selected")
            .unwrap();
        store.set_attribute(outside, "name", "action").unwrap();
        store.append_child(store.body(), main).unwrap();
        store.append_child(main, first).unwrap();
        store.append_child(first, nested).unwrap();
        store.append_child(main, second).unwrap();
        store.append_child(store.body(), outside).unwrap();

        assert_eq!(
            store.elements_by_class_name(main, "selected item").unwrap(),
            vec![first, nested]
        );
        assert_eq!(
            store.elements_by_name(main, "action").unwrap(),
            vec![first, nested]
        );
        assert_eq!(
            store
                .elements_by_class_name(store.body(), "item selected item")
                .unwrap(),
            vec![first, nested, outside]
        );
    }

    #[test]
    fn finds_scoped_element_by_id_in_tree_order() {
        let mut store = DocumentStore::new();
        let main = store.create_element("main");
        let first = store.create_element("section");
        let second = store.create_element("section");
        let outside = store.create_element("section");
        store.set_attribute(second, "id", "duplicate").unwrap();
        store.set_attribute(first, "id", "duplicate").unwrap();
        store.set_attribute(outside, "id", "duplicate").unwrap();
        store.append_child(store.body(), main).unwrap();
        store.append_child(main, first).unwrap();
        store.append_child(main, second).unwrap();
        store.append_child(store.body(), outside).unwrap();

        assert_eq!(
            store
                .element_by_id(store.document_node(), "duplicate")
                .unwrap(),
            Some(first)
        );
        assert_eq!(store.element_by_id(main, "duplicate").unwrap(), Some(first));
        assert_eq!(
            store.element_by_id(outside, "duplicate").unwrap(),
            Some(outside)
        );
    }

    #[test]
    fn returns_attribute_names_in_storage_order() {
        let mut store = DocumentStore::new();
        let element = store.create_element("article");

        store.set_attribute(element, "id", "card").unwrap();
        store.set_attribute(element, "data-kind", "demo").unwrap();

        assert_eq!(
            store.attribute_names(element).unwrap(),
            vec!["id".to_string(), "data-kind".to_string()]
        );
    }

    #[test]
    fn creates_elements_with_attributes_and_indexes_once() {
        let mut store = DocumentStore::new();
        let element = store.create_element_with_attributes(
            "article",
            [
                ("id", "card"),
                ("class", "panel selected"),
                ("data-kind", "demo"),
            ],
        );

        assert_eq!(
            store
                .get_attribute(element, "data-kind")
                .unwrap()
                .as_deref(),
            Some("demo")
        );
        assert_eq!(store.elements_by_id("card"), vec![element]);
        assert_eq!(store.elements_by_class("selected"), vec![element]);
        assert!(store.elements_by_tag_name("article").contains(&element));
    }

    #[test]
    fn sets_text_content_by_replacing_children() {
        let mut store = DocumentStore::new();
        let element = store.create_element("div");
        let child = store.create_element("span");

        store.append_child(element, child).unwrap();
        store.set_text_content(element, "hello").unwrap();

        let children = store.children(element).unwrap();
        assert_eq!(children.len(), 1);
        assert_eq!(store.node_name(children[0]).unwrap(), "#text");
        assert_eq!(store.node(child).unwrap().parent, None);
    }

    #[test]
    fn normalizes_text_runs_in_subtree() {
        let mut store = DocumentStore::new();
        let host = store.create_element("div");
        let first = store.create_text("A");
        let second = store.create_text("");
        let third = store.create_text("B");
        let child = store.create_element("span");
        let empty = store.create_text("");
        store.append_child(store.body(), host).unwrap();
        store.append_child(host, first).unwrap();
        store.append_child(host, second).unwrap();
        store.append_child(host, third).unwrap();
        store.append_child(host, child).unwrap();
        store.append_child(child, empty).unwrap();

        assert!(store.normalize_subtree(host).unwrap());

        assert_eq!(store.children(host).unwrap(), vec![first, child]);
        assert_eq!(store.children(child).unwrap(), Vec::new());
        assert_eq!(store.node_value(first).unwrap().as_deref(), Some("AB"));
        assert_eq!(store.node(second).unwrap().parent, None);
        assert_eq!(store.node(third).unwrap().parent, None);
        assert_eq!(store.node(empty).unwrap().parent, None);
    }

    #[test]
    fn gets_and_sets_character_data_node_values() {
        let mut store = DocumentStore::new();
        let text = store.create_text("hello");
        let comment = store.create_comment("note");
        let element = store.create_element("div");

        assert_eq!(store.node_value(text).unwrap().as_deref(), Some("hello"));
        assert_eq!(store.node_value(comment).unwrap().as_deref(), Some("note"));
        assert_eq!(store.node_value(element).unwrap(), None);

        store.set_node_value(text, "updated").unwrap();
        store.set_node_value(comment, "changed").unwrap();

        assert_eq!(store.node_value(text).unwrap().as_deref(), Some("updated"));
        assert_eq!(
            store.node_value(comment).unwrap().as_deref(),
            Some("changed")
        );
    }

    #[test]
    fn clones_nodes_shallowly_and_deeply() {
        let mut store = DocumentStore::new();
        let element = store.create_element("article");
        let child = store.create_element("span");
        let text = store.create_text("hello");

        store.set_attribute(element, "id", "card").unwrap();
        store.append_child(child, text).unwrap();
        store.append_child(element, child).unwrap();

        let shallow = store.clone_node(element, false).unwrap();
        let deep = store.clone_node(element, true).unwrap();

        assert_eq!(store.node(shallow).unwrap().parent, None);
        assert_eq!(
            store.get_attribute(shallow, "id").unwrap().as_deref(),
            Some("card")
        );
        assert_eq!(store.children(shallow).unwrap(), Vec::new());
        assert_eq!(store.children(deep).unwrap().len(), 1);
        assert_eq!(
            store.node_name(store.children(deep).unwrap()[0]).unwrap(),
            "SPAN"
        );
    }

    #[test]
    fn insert_before_links_parent_and_siblings() {
        let mut store = DocumentStore::new();
        let first = store.create_element("a");
        let second = store.create_element("b");
        let inserted = store.create_element("c");

        store.append_child(store.body(), first).unwrap();
        store.append_child(store.body(), second).unwrap();
        store
            .insert_before(store.body(), inserted, Some(second))
            .unwrap();

        assert_eq!(
            store.children(store.body()).unwrap(),
            vec![first, inserted, second]
        );
        assert_eq!(store.node(first).unwrap().next_sibling, Some(inserted));
        assert_eq!(store.node(inserted).unwrap().previous_sibling, Some(first));
        assert_eq!(store.node(inserted).unwrap().next_sibling, Some(second));
        assert_eq!(store.node(second).unwrap().previous_sibling, Some(inserted));
    }

    #[test]
    fn replace_child_swaps_nodes_without_losing_sibling_links() {
        let mut store = DocumentStore::new();
        let first = store.create_element("a");
        let old = store.create_element("b");
        let last = store.create_element("c");
        let replacement = store.create_element("strong");

        store.append_child(store.body(), first).unwrap();
        store.append_child(store.body(), old).unwrap();
        store.append_child(store.body(), last).unwrap();
        store.replace_child(store.body(), replacement, old).unwrap();

        assert_eq!(
            store.children(store.body()).unwrap(),
            vec![first, replacement, last]
        );
        assert_eq!(store.node(old).unwrap().parent, None);
        assert_eq!(
            store.node(replacement).unwrap().previous_sibling,
            Some(first)
        );
        assert_eq!(store.node(replacement).unwrap().next_sibling, Some(last));
    }

    #[test]
    fn replace_children_from_imports_a_detached_subtree() {
        let mut target = DocumentStore::new();
        let host = target.create_element("section");
        let old = target.create_element("span");
        target.append_child(target.body(), host).unwrap();
        target.append_child(host, old).unwrap();

        let mut source = DocumentStore::new();
        let paragraph = source.create_element("p");
        let text = source.create_text("Hello");
        source.set_attribute(paragraph, "id", "copy").unwrap();
        source.append_child(paragraph, text).unwrap();
        source.append_child(source.body(), paragraph).unwrap();

        target
            .replace_children_from(host, &source, source.body())
            .unwrap();

        assert_eq!(target.node(old).unwrap().parent, None);
        assert_eq!(target.children(host).unwrap().len(), 1);
        let imported = target.children(host).unwrap()[0];
        assert_eq!(target.node_name(imported).unwrap(), "P");
        assert_eq!(
            target.get_attribute(imported, "id").unwrap().as_deref(),
            Some("copy")
        );
        assert_eq!(target.elements_by_id("copy"), vec![imported]);
    }
}
