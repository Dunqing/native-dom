use super::*;

impl DocumentStore {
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

        if old_value.is_none() && is_event_handler_attribute(&name) {
            self.event_handler_attributes += 1;
        }
        if name.eq_ignore_ascii_case("id") {
            self.update_id_index(element_id, old_value.as_deref(), Some(&value));
        } else if name.eq_ignore_ascii_case("class") {
            self.update_class_index(element_id, old_value.as_deref(), Some(&value));
        }

        self.bump_mutation();
        self.note_attribute_changed(&name);
        #[cfg(feature = "stylo")]
        self.note_style_attributes(element_id);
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

        if old_value.is_some() && is_event_handler_attribute(&name) {
            self.event_handler_attributes -= 1;
        }
        if name.eq_ignore_ascii_case("id") {
            self.update_id_index(element_id, old_value.as_deref(), None);
        } else if name.eq_ignore_ascii_case("class") {
            self.update_class_index(element_id, old_value.as_deref(), None);
        }

        self.bump_mutation();
        self.note_attribute_changed(&name);
        #[cfg(feature = "stylo")]
        self.note_style_attributes(element_id);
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
        let indexed_candidates = self.indexed_elements_by_class(candidate_token);
        if indexed_candidates.is_empty() {
            return Ok(Vec::new());
        }
        let mut result = Vec::new();
        for id in indexed_candidates.iter().copied() {
            if !self.is_descendant_of(id, root)? {
                continue;
            }
            let NodeKind::Element(element) = &self.node(id)?.kind else {
                continue;
            };
            if element.attributes.get("class").is_some_and(|class_attr| {
                tokens.iter().all(|token| {
                    class_attr
                        .split_ascii_whitespace()
                        .any(|class| class == *token)
                })
            }) {
                result.push(id);
            }
        }
        self.sort_nodes_in_tree_order(&mut result);
        Ok(result)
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
        // Selectors store lowercase tag names, so the usual lookup needs no copy.
        let nodes = if tag_name.bytes().any(|byte| byte.is_ascii_uppercase()) {
            self.tag_index.get(&tag_name.to_ascii_lowercase())
        } else {
            self.tag_index.get(tag_name)
        };
        nodes.map(Vec::as_slice).unwrap_or(&[])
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

    pub(super) fn index_node(&mut self, id: NodeId) {
        // Borrow the node and the indexes separately so the keys need no copies.
        let Self {
            nodes,
            id_index,
            class_index,
            tag_index,
            ..
        } = self;
        let Some(NodeKind::Element(element)) = node_in(nodes, id).map(|node| &node.kind) else {
            return;
        };

        push_index_entry(tag_index, &element.local_name, id);
        if let Some(id_attr) = element.attributes.get("id") {
            push_index_entry(id_index, id_attr, id);
        }
        if let Some(class_attr) = element.attributes.get("class") {
            push_class_index_entries(class_index, class_attr, id);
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
}

fn push_index_entry(index: &mut NodeIndex, key: &str, id: NodeId) {
    // Only allocate the key the first time it is seen.
    if let Some(nodes) = index.get_mut(key) {
        nodes.push(id);
    } else {
        index.insert(key.to_owned(), vec![id]);
    }
}

fn push_class_index_entries(index: &mut NodeIndex, class_attr: &str, id: NodeId) {
    for_each_class(class_attr, |name| push_index_entry(index, name, id));
}

fn remove_class_index_entries(index: &mut NodeIndex, class_attr: &str, id: NodeId) {
    for_each_class(class_attr, |name| remove_index_entry(index, name, id));
}

fn for_each_class(class_attr: &str, mut visit: impl FnMut(&str)) {
    let mut classes = class_attr.split_ascii_whitespace();
    let Some(first) = classes.next() else { return };
    visit(first);
    let Some(second) = classes.next() else { return };
    if second != first {
        visit(second);
    }

    // Keep the first two tokens inline; allocate only for other distinct tokens.
    let mut rest = Vec::new();
    for name in classes {
        if name != first && name != second && !rest.contains(&name) {
            rest.push(name);
            visit(name);
        }
    }
}

fn remove_index_entry(index: &mut NodeIndex, key: &str, id: NodeId) {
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
