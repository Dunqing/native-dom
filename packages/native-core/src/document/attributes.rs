use super::*;
use compact_str::CompactString;

impl DocumentStore {
    pub fn set_attribute(
        &mut self,
        element_id: NodeId,
        name: impl AsRef<str>,
        value: impl AsRef<str>,
    ) -> Result<(), StoreError> {
        let (name, value) = (name.as_ref(), value.as_ref());
        // Exactly `id` and `class`, as indexing and freeing read them: an `ID` attribute
        // (on an SVG element, say) isn't the element's id.
        let is_id = name == "id";
        let indexed = is_id || name == "class";
        let NodeKind::Element(element) = &mut self.node_mut(element_id)?.kind else {
            return Err(StoreError::InvalidNode(element_id));
        };
        match element.attributes.get_mut(name) {
            // Reuse the existing value's buffer: no allocation when the new value fits.
            Some(slot) if !indexed => {
                slot.clear();
                slot.push_str(value);
            }
            Some(slot) => {
                // The indexes need the old value; reuse its buffer afterwards.
                let mut old_value = std::mem::take(slot);
                if is_id {
                    self.update_id_index(element_id, Some(&old_value), Some(value));
                } else {
                    self.update_class_index(element_id, Some(&old_value), Some(value));
                }
                old_value.clear();
                old_value.push_str(value);
                if let NodeKind::Element(element) = &mut self.node_mut(element_id)?.kind {
                    if let Some(slot) = element.attributes.get_mut(name) {
                        *slot = old_value;
                    }
                }
            }
            None => {
                element
                    .attributes
                    .insert(LocalName::from(name), CompactString::from(value));
                if is_event_handler_attribute(name) {
                    self.event_handler_attributes += 1;
                }
                if name == "checked" {
                    self.checked_candidates.insert(element_id);
                }
                if is_id {
                    self.update_id_index(element_id, None, Some(value));
                } else if indexed {
                    self.update_class_index(element_id, None, Some(value));
                }
            }
        }

        self.bump_mutation();
        self.note_attribute_changed(name);
        #[cfg(feature = "stylo")]
        self.note_style_attributes(element_id);
        Ok(())
    }

    pub fn get_attribute(
        &self,
        element_id: NodeId,
        name: impl AsRef<str>,
    ) -> Result<Option<String>, StoreError> {
        Ok(self
            .attribute(element_id, name.as_ref())?
            .map(str::to_owned))
    }

    /// [`Self::get_attribute`] without copying the value.
    pub fn attribute(&self, element_id: NodeId, name: &str) -> Result<Option<&str>, StoreError> {
        match &self.node(element_id)?.kind {
            NodeKind::Element(element) => Ok(element.attributes.get(name)),
            _ => Err(StoreError::InvalidNode(element_id)),
        }
    }

    pub fn attribute_names(&self, element_id: NodeId) -> Result<Vec<String>, StoreError> {
        Ok(self
            .attribute_name_strs(element_id)?
            .map(str::to_owned)
            .collect())
    }

    /// [`Self::attribute_names`] without copying the names.
    pub fn attribute_name_strs(
        &self,
        element_id: NodeId,
    ) -> Result<impl Iterator<Item = &str>, StoreError> {
        match &self.node(element_id)?.kind {
            NodeKind::Element(element) => Ok(element.attributes.keys()),
            _ => Err(StoreError::InvalidNode(element_id)),
        }
    }

    pub fn remove_attribute(
        &mut self,
        element_id: NodeId,
        name: impl AsRef<str>,
    ) -> Result<(), StoreError> {
        let name = name.as_ref();
        let old_value = match &mut self.node_mut(element_id)?.kind {
            NodeKind::Element(element) => element.attributes.remove(name),
            _ => return Err(StoreError::InvalidNode(element_id)),
        };

        if old_value.is_some() && is_event_handler_attribute(name) {
            self.event_handler_attributes -= 1;
        }
        if !self.namespaced_xml_lang.is_empty() && name == "xml:lang" {
            self.namespaced_xml_lang.remove(&element_id);
        }
        if old_value.is_some()
            && name == "checked"
            && self.selector_form_state(element_id).checked != Some(true)
        {
            self.checked_candidates.remove(&element_id);
        }
        if name == "id" {
            self.update_id_index(element_id, old_value.as_deref(), None);
        } else if name == "class" {
            self.update_class_index(element_id, old_value.as_deref(), None);
        }

        self.bump_mutation();
        self.note_attribute_changed(name);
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
        if self.quirks_mode {
            return self.elements_by_class_name_ignoring_case(root, &tokens);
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

    /// Quirks mode matches class names ignoring ASCII case, as Chromium does there. The
    /// class index is case-sensitive, so walk the subtree, which is in tree order.
    fn elements_by_class_name_ignoring_case(
        &self,
        root: NodeId,
        tokens: &[&str],
    ) -> Result<Vec<NodeId>, StoreError> {
        let mut result = Vec::new();
        let mut current = self.node(root)?.first_child;
        while let Some(id) = current {
            let node = self.node(id)?;
            if let NodeKind::Element(element) = &node.kind {
                if element.attributes.get("class").is_some_and(|class_attr| {
                    tokens.iter().all(|token| {
                        class_attr
                            .split_ascii_whitespace()
                            .any(|class| class.eq_ignore_ascii_case(token))
                    })
                }) {
                    result.push(id);
                }
            }
            current = match node.first_child {
                Some(child) => Some(child),
                None => {
                    let mut next = None;
                    let mut ancestor = id;
                    while ancestor != root {
                        let node = self.node(ancestor)?;
                        if let Some(sibling) = node.next_sibling {
                            next = Some(sibling);
                            break;
                        }
                        match node.parent {
                            Some(parent) => ancestor = parent,
                            None => break,
                        }
                    }
                    next
                }
            };
        }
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

    /// Points the store at the document's html element and that element's first head
    /// and body children, as the HTML Standard finds `document.head` and `.body`. The
    /// parser calls it after each parse, and a change to the document's or the html
    /// element's children calls it (`note_children_changed`): the stale pointers left by
    /// `document.replaceChild(html, document.documentElement)` restyled the old root and
    /// then aborted on the new one. The children walk stays short, so it costs little.
    pub(crate) fn refresh_document_pointers(&mut self) {
        self.document_element = self
            .first_child_by_tag(self.document_node, "html")
            .unwrap_or(self.document_node);

        self.head = self
            .first_child_by_tag(self.document_element, "head")
            .unwrap_or(self.document_element);
        self.body = self
            .first_child_by_tag(self.document_element, "body")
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
        // A class change usually adds or removes a token or two: touch only those, so the
        // tokens both values share keep their index entries, allocations and positions.
        let (old_value, new_value) = (old_value.unwrap_or(""), new_value.unwrap_or(""));
        for_each_class(old_value, |name| {
            if !has_class(new_value, name) {
                remove_index_entry(&mut self.class_index, name, id);
            }
        });
        for_each_class(new_value, |name| {
            if !has_class(old_value, name) {
                push_index_entry(&mut self.class_index, name, id);
            }
        });
    }
}

fn has_class(class_attr: &str, name: &str) -> bool {
    class_attr
        .split_ascii_whitespace()
        .any(|token| token == name)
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

fn for_each_class(class_attr: &str, mut visit: impl FnMut(&str)) {
    // Visit each distinct token once. Comparing with the earlier tokens is quadratic, as
    // a list of the tokens seen would be, but allocates nothing.
    for name in class_attr.split_ascii_whitespace() {
        let start = name.as_ptr() as usize - class_attr.as_ptr() as usize;
        if !has_class(&class_attr[..start], name) {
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
