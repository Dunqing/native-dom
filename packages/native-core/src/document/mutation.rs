use super::*;
use crate::node::string_heap_bytes;
use compact_str::CompactString;

impl DocumentStore {
    pub fn append_child(&mut self, parent: NodeId, child: NodeId) -> Result<NodeId, StoreError> {
        self.ensure_parent_node(parent)?;
        self.node(child)?;
        self.ensure_not_ancestor(child, parent)?;

        if self.node(child)?.parent.is_some() {
            self.detach(child)?;
        }

        self.link_last_child(parent, child)?;
        self.bump_mutation();
        self.note_children_changed(parent);
        self.note_child_inserted(parent, child);
        self.note_sheet_owner_subtree_moved(child);
        Ok(child)
    }

    /// Links the detached `child` as `parent`'s last child and shifts live ranges.
    fn link_last_child(&mut self, parent: NodeId, child: NodeId) -> Result<(), StoreError> {
        let old_last = self.node(parent)?.last_child;
        {
            let mut child_node = self.links_mut(child)?;
            child_node.parent = Some(parent);
            child_node.previous_sibling = old_last;
            child_node.next_sibling = None;
        }

        if let Some(old_last) = old_last {
            self.links_mut(old_last)?.next_sibling = Some(child);
        } else {
            self.links_mut(parent)?.first_child = Some(child);
        }
        self.links_mut(parent)?.last_child = Some(child);
        self.adjust_child_count(parent, 1);
        self.live_ranges.children_inserted(parent, 1);
        Ok(())
    }

    pub fn append_children(
        &mut self,
        parent: NodeId,
        children: &[NodeId],
    ) -> Result<bool, StoreError> {
        if children.is_empty() {
            return Ok(false);
        }
        self.ensure_parent_node(parent)?;
        for child in children {
            self.node(*child)?;
            self.ensure_not_ancestor(*child, parent)?;
        }

        for child in children {
            if self.node(*child)?.parent.is_some() {
                self.detach_without_bump(*child)?;
            }

            self.link_last_child(parent, *child)?;
        }

        self.bump_mutation();
        self.note_children_changed(parent);
        for child in children {
            self.note_child_inserted(parent, *child);
            self.note_sheet_owner_subtree_moved(*child);
        }
        Ok(true)
    }

    pub fn append_child_with_element_init<I, K, V>(
        &mut self,
        parent: NodeId,
        child: NodeId,
        attributes: I,
        text_content: Option<&str>,
    ) -> Result<NodeId, StoreError>
    where
        I: IntoIterator<Item = (K, V)>,
        K: AsRef<str>,
        V: AsRef<str>,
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
        text_content: Option<&str>,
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
        value: impl Into<CompactString>,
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
            if self.live_range_count() > 0 {
                let mut count = 0;
                let mut child = Some(first_child);
                while let Some(id) = child {
                    count += 1;
                    child = self.node(id)?.next_sibling;
                }
                self.ranges_before_insert(parent, reference, count);
            }
            self.node(reference)?.previous_sibling
        } else {
            self.node(parent)?.last_child
        };

        self.ranges_empty_fragment(fragment);
        if self.has_node_iterators() {
            let mut child = Some(first_child);
            while let Some(id) = child {
                child = self.node(id)?.next_sibling;
                self.node_iterators_before_remove(id);
            }
        }
        {
            let mut fragment_node = self.links_mut(fragment)?;
            fragment_node.first_child = None;
            fragment_node.last_child = None;
        }
        self.set_child_count(fragment, 0);

        let count = self.reparent_sibling_range(first_child, last_child, parent)?;
        self.adjust_child_count(parent, count as i32);
        self.live_ranges.children_inserted(parent, count);
        self.links_mut(first_child)?.previous_sibling = previous;
        self.links_mut(last_child)?.next_sibling = reference;

        if let Some(previous) = previous {
            self.links_mut(previous)?.next_sibling = Some(first_child);
        } else {
            self.links_mut(parent)?.first_child = Some(first_child);
        }

        if let Some(reference) = reference {
            self.links_mut(reference)?.previous_sibling = Some(last_child);
        } else {
            self.links_mut(parent)?.last_child = Some(last_child);
        }

        self.bump_mutation();
        self.note_children_changed(parent);
        self.note_sheet_owner_tree_maybe_changed();
        if !self.shadow_hosts.is_empty() {
            let mut child = Some(first_child);
            while let Some(id) = child {
                self.note_child_inserted(parent, id);
                child = if id == last_child {
                    None
                } else {
                    self.node(id)?.next_sibling
                };
            }
        }
        Ok(true)
    }

    pub fn insert_before(
        &mut self,
        parent: NodeId,
        child: NodeId,
        reference: Option<NodeId>,
    ) -> Result<NodeId, StoreError> {
        let Some(reference) = reference else {
            return self.append_child(parent, child);
        };
        self.ensure_parent_node(parent)?;
        self.node(child)?;
        self.ensure_not_ancestor(child, parent)?;

        if self.node(reference)?.parent != Some(parent) {
            return Err(StoreError::HierarchyRequest);
        }
        if child == reference {
            // The DOM Standard inserts before the node's next sibling: the node is still
            // removed and reinserted, which live ranges and NodeIterators observe.
            let next = self.node(child)?.next_sibling;
            return match next {
                Some(next) => self.insert_before(parent, child, Some(next)),
                None => self.append_child(parent, child),
            };
        }

        if self.node(child)?.parent.is_some() {
            self.detach(child)?;
        }

        self.ranges_before_insert(parent, reference, 1);
        let previous = self.node(reference)?.previous_sibling;
        {
            let mut child_node = self.links_mut(child)?;
            child_node.parent = Some(parent);
            child_node.previous_sibling = previous;
            child_node.next_sibling = Some(reference);
        }

        if let Some(previous) = previous {
            self.links_mut(previous)?.next_sibling = Some(child);
        } else {
            self.links_mut(parent)?.first_child = Some(child);
        }
        self.links_mut(reference)?.previous_sibling = Some(child);
        self.adjust_child_count(parent, 1);
        self.live_ranges.children_inserted(parent, 1);
        self.bump_mutation();
        self.note_children_changed(parent);
        self.note_child_inserted(parent, child);
        self.note_sheet_owner_subtree_moved(child);
        Ok(child)
    }

    pub fn insert_before_with_element_init<I, K, V>(
        &mut self,
        parent: NodeId,
        child: NodeId,
        reference: Option<NodeId>,
        attributes: I,
        text_content: Option<&str>,
    ) -> Result<NodeId, StoreError>
    where
        I: IntoIterator<Item = (K, V)>,
        K: AsRef<str>,
        V: AsRef<str>,
    {
        self.ensure_parent_node(parent)?;
        match self.node(child)?.kind {
            NodeKind::Element(_) => {}
            _ => return Err(StoreError::InvalidNode(child)),
        }
        if let Some(reference) = reference {
            if self.node(reference)?.parent != Some(parent) {
                return Err(StoreError::HierarchyRequest);
            }
        }

        for (name, value) in attributes {
            self.set_attribute(child, name, value)?;
        }
        if let Some(text_content) = text_content {
            self.set_text_content(child, text_content)?;
        }

        self.insert_before(parent, child, reference)
    }

    pub fn insert_before_with_text_init(
        &mut self,
        parent: NodeId,
        child: NodeId,
        reference: Option<NodeId>,
        text_content: Option<&str>,
    ) -> Result<NodeId, StoreError> {
        self.ensure_parent_node(parent)?;
        match self.node(child)?.kind {
            NodeKind::Element(_) => {}
            _ => return Err(StoreError::InvalidNode(child)),
        }
        if let Some(reference) = reference {
            if self.node(reference)?.parent != Some(parent) {
                return Err(StoreError::HierarchyRequest);
            }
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

        self.insert_before(parent, child, reference)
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
        self.ensure_not_ancestor(new_child, parent)?;

        // As the DOM Standard replaces: the new child leaves its parent, the old
        // child is removed, then the new child is inserted where it was, which
        // live ranges observe in that order.
        let mut reference = self.node(old_child)?.next_sibling;
        if reference == Some(new_child) {
            reference = self.node(new_child)?.next_sibling;
        }
        if self.node(new_child)?.parent.is_some() {
            self.detach(new_child)?;
        }
        self.detach(old_child)?;
        self.insert_before(parent, new_child, reference)?;
        Ok(old_child)
    }

    pub fn replace_children(
        &mut self,
        parent: NodeId,
        children: &[NodeId],
    ) -> Result<bool, StoreError> {
        self.ensure_parent_node(parent)?;
        for child in children {
            self.node(*child)?;
            self.ensure_not_ancestor(*child, parent)?;
        }

        let had_children = self.node(parent)?.first_child.is_some();
        self.clear_children(parent)?;
        if children.is_empty() {
            if had_children {
                self.bump_mutation();
            }
            return Ok(had_children);
        }

        self.append_children(parent, children)?;
        Ok(true)
    }

    pub fn clone_node(&mut self, source: NodeId, deep: bool) -> Result<NodeId, StoreError> {
        let (kind, source_template_content) = cloneable_kind(&self.node(source)?.kind);
        let clone = self.insert_node(kind);
        if self.is_cdata_section(source) {
            self.mark_cdata_section(clone);
        }
        if let Some(target) = self.processing_instruction_target(source) {
            let target = CompactString::from(target);
            self.mark_processing_instruction(clone, target);
        }
        if self.namespaced_xml_lang.contains(&source) {
            self.namespaced_xml_lang.insert(clone);
        }
        if let NodeKind::Element(element) = &self.node(clone)?.kind {
            // A clone is created with the source's is value, so it starts
            // undefined unless that name or its own is defined.
            let undefined = element.namespace == ElementNamespace::Html
                && self.starts_undefined(&element.local_name, self.is_value(source));
            if undefined {
                self.undefined_custom_elements.insert(clone);
            }
            self.index_node(clone);
            if let Some(value) = self.is_value(source).map(str::to_owned) {
                self.is_values.insert(clone, value);
            }
            if let Some(name) = self.element_names.get(&source).cloned() {
                self.element_names.insert(clone, name);
            }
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

    /// Copies `source_id` from another store into this one, unattached, for `importNode`
    /// (a clone) or `adoptNode` (`adopt`). A clone copies what [`Self::clone_node`] does:
    /// the node, and with `deep` its descendants and template contents, each element
    /// starting undefined when its name has no definition here. An adoption moves the whole
    /// subtree: template contents and shadow roots always, and each node's custom element,
    /// custom state and form control state as they were.
    ///
    /// Pairs each source node that JavaScript may hold (a wrapper, or a node `all_pairs`
    /// asks for) with its copy in `pairs`, in tree order, so the runtime can move or copy
    /// what it keeps on wrappers. Returns the copy of `source_id`.
    pub fn import_node_from(
        &mut self,
        source: &DocumentStore,
        source_id: NodeId,
        deep: bool,
        adopt: bool,
        all_pairs: bool,
        pairs: &mut Vec<(NodeId, NodeId)>,
    ) -> Result<NodeId, StoreError> {
        if matches!(source.node(source_id)?.kind, NodeKind::Document) {
            return Err(StoreError::InvalidNode(source_id));
        }
        let mut import = Import {
            source,
            adopt,
            all_pairs,
            pairs,
            shadow_roots: Vec::new(),
        };
        // An adopted subtree's slots keep their assigned nodes: nothing signals.
        let paused = self.pause_slot_changes();
        let result = self.import_subtree(&mut import, source_id, deep || adopt);
        self.resume_slot_changes(paused, &import.shadow_roots);
        result
    }

    fn import_subtree(
        &mut self,
        import: &mut Import<'_>,
        source_id: NodeId,
        deep: bool,
    ) -> Result<NodeId, StoreError> {
        let source = import.source;
        let (kind, source_template_content) = cloneable_kind(&source.node(source_id)?.kind);
        let id = self.insert_node(kind);
        if import.all_pairs || source.may_be_held(source_id) {
            import.pairs.push((source_id, id));
        }
        if source.is_cdata_section(source_id) {
            self.mark_cdata_section(id);
        }
        if let Some(target) = source.processing_instruction_target(source_id) {
            self.mark_processing_instruction(id, CompactString::from(target));
        }
        if let NodeKind::Element(element) = &self.node(id)?.kind {
            let is_value = source.is_value(source_id);
            let undefined = if import.adopt {
                source.undefined_custom_elements.contains(&source_id)
            } else {
                element.namespace == ElementNamespace::Html
                    && self.starts_undefined(&element.local_name, is_value)
            };
            if undefined {
                self.undefined_custom_elements.insert(id);
            }
            if let Some(value) = is_value {
                self.is_values.insert(id, value.to_owned());
            }
            if let Some(name) = source.element_names.get(&source_id) {
                self.element_names.insert(id, name.clone());
            }
            if source.namespaced_xml_lang.contains(&source_id) {
                self.namespaced_xml_lang.insert(id);
            }
            self.index_node(id);
            if import.adopt {
                self.adopt_element_state(source, source_id, id);
            }
        }
        if let Some(source_content) = source_template_content {
            let content = self.create_document_fragment();
            if import.all_pairs || source.may_be_held(source_content) {
                import.pairs.push((source_content, content));
            }
            self.set_template_content(id, content)?;
            if deep {
                self.import_children(import, content, source_content)?;
            }
        }
        let source_root = if import.adopt {
            source.shadow_root_of(source_id)
        } else {
            None
        };
        if let Some(source_root) = source_root {
            let root = self.create_document_fragment();
            if import.all_pairs || source.may_be_held(source_root) {
                import.pairs.push((source_root, root));
            }
            self.attach_shadow_root(id, root)?;
            if source.slot_changes_manual(source_root) {
                self.set_manual_slot_assignment(root);
            }
            import.shadow_roots.push(root);
            self.import_children(import, root, source_root)?;
        }
        if deep {
            self.import_children(import, id, source_id)?;
        }
        Ok(id)
    }

    fn import_children(
        &mut self,
        import: &mut Import<'_>,
        parent: NodeId,
        source_parent: NodeId,
    ) -> Result<(), StoreError> {
        let mut child = import.source.node(source_parent)?.first_child;
        while let Some(source_child) = child {
            let copy = self.import_subtree(import, source_child, true)?;
            self.append_child(parent, copy)?;
            child = import.source.node(source_child)?.next_sibling;
        }
        Ok(())
    }

    /// Copies what an adopted element keeps of its state in the store: its custom element
    /// state, custom states (`:state()`), form control state and loaded image size.
    fn adopt_element_state(&mut self, source: &DocumentStore, source_id: NodeId, id: NodeId) {
        if source.constructed_custom_elements.contains(&source_id) {
            self.constructed_custom_elements.insert(id);
        }
        if let Some(states) = source.custom_states.get(&source_id) {
            self.custom_states.insert(id, states.clone());
        }
        if let Some(state) = source.selector_form_states.get(&source_id) {
            self.selector_form_states.insert(id, *state);
        }
        if let Some(state) = source.control_states.get(&source_id) {
            self.control_states.insert(id, state.clone());
        }
        if let Some(size) = source.image_natural_sizes.get(&source_id) {
            self.image_natural_sizes.insert(id, *size);
        }
    }

    pub fn set_text_content(
        &mut self,
        node_id: NodeId,
        value: impl AsRef<str>,
    ) -> Result<(), StoreError> {
        let value = value.as_ref();
        if let NodeKind::Text(text) = &mut self.node_mut(node_id)?.kind {
            let before = string_heap_bytes(text);
            text.clear();
            text.push_str(value);
            let after = string_heap_bytes(text);
            self.adjust_string_bytes(before, after);
            self.bump_mutation();
            if let Some(parent) = self.node(node_id)?.parent {
                self.note_child_data_changed(parent);
            }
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

    /// Gives an HTML `template` element its template contents. A `template` in another
    /// namespace (inside `<svg>`) is an ordinary element.
    pub(super) fn ensure_template_content(&mut self, id: NodeId) {
        let is_html_template = matches!(
            &self.node(id).map(|node| &node.kind),
            Ok(NodeKind::Element(element))
                if element.namespace == ElementNamespace::Html
                    && element.local_name == html5ever::local_name!("template")
        );
        if !is_html_template {
            return;
        }
        let Ok(None) = self.template_content(id) else {
            return;
        };
        let content = self.create_document_fragment();
        let _ = self.set_template_content(id, content);
    }

    pub(super) fn ensure_parent_node(&self, id: NodeId) -> Result<(), StoreError> {
        match self.node(id)?.kind {
            NodeKind::Document | NodeKind::DocumentFragment | NodeKind::Element(_) => Ok(()),
            _ => Err(StoreError::InvalidParent(id)),
        }
    }

    pub(super) fn ensure_document_fragment(&self, id: NodeId) -> Result<(), StoreError> {
        match self.node(id)?.kind {
            NodeKind::DocumentFragment => Ok(()),
            _ => Err(StoreError::InvalidParent(id)),
        }
    }

    /// Fails when `possible_ancestor` is a host-including inclusive ancestor of `node`: an
    /// inclusive ancestor, or one of the host's through a shadow root or a template's
    /// contents. Inserting a template into its own contents made a cycle that later
    /// walks never left (a hung wrapper sweep, or a segfault on serialization).
    pub(super) fn ensure_not_ancestor(
        &self,
        possible_ancestor: NodeId,
        node: NodeId,
    ) -> Result<(), StoreError> {
        // A node with no children, shadow root or template contents has no host-including
        // descendants, so it is an ancestor of nothing: skip the walk up from `node`, whose
        // length is `node`'s depth. Most insertions are such nodes, every parsed one
        // included, so insertion cost doesn't grow with the parent's depth.
        if possible_ancestor != node && self.has_no_host_including_descendants(possible_ancestor)? {
            return Ok(());
        }
        let mut current = Some(node);
        while let Some(id) = current {
            if id == possible_ancestor {
                return Err(StoreError::HierarchyRequest);
            }
            current = match self.node(id)?.parent {
                Some(parent) => Some(parent),
                None => self.host_of_root(id),
            };
        }
        Ok(())
    }

    /// Whether `id` has no children, shadow root or template contents: whether it is no
    /// node's host-including ancestor.
    pub(super) fn has_no_host_including_descendants(&self, id: NodeId) -> Result<bool, StoreError> {
        let node = self.node(id)?;
        if node.first_child.is_some() {
            return Ok(false);
        }
        Ok(match &node.kind {
            NodeKind::Element(element) => {
                element.template_content.is_none()
                    && (self.shadow_roots.is_empty() || !self.shadow_roots.contains_key(&id))
            }
            _ => true,
        })
    }

    /// Sets the parent of `first` through `last`, siblings in that order. Returns how many
    /// there are.
    fn reparent_sibling_range(
        &mut self,
        first: NodeId,
        last: NodeId,
        parent: NodeId,
    ) -> Result<u32, StoreError> {
        let mut current = Some(first);
        let mut count = 0;
        while let Some(id) = current {
            let next = self.node(id)?.next_sibling;
            self.links_mut(id)?.parent = Some(parent);
            count += 1;
            if id == last {
                return Ok(count);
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
        self.ranges_before_remove(parent, child);
        self.node_iterators_before_remove(child);
        if !self.top_layer.is_empty() {
            self.top_layer_before_remove(child);
        }

        if let Some(previous) = previous_sibling {
            self.links_mut(previous)?.next_sibling = next_sibling;
        } else {
            self.links_mut(parent)?.first_child = next_sibling;
        }

        if let Some(next) = next_sibling {
            self.links_mut(next)?.previous_sibling = previous_sibling;
        } else {
            self.links_mut(parent)?.last_child = previous_sibling;
        }

        {
            let mut child_node = self.links_mut(child)?;
            child_node.parent = None;
            child_node.previous_sibling = None;
            child_node.next_sibling = None;
        }
        self.adjust_child_count(parent, -1);
        self.note_children_changed(parent);
        self.note_child_removed(parent, child);
        self.note_sheet_owner_subtree_moved(child);
        self.note_window_names_removed(parent, child)?;
        self.note_detached(child);
        if !self.parser_form_owners.is_empty() {
            self.parser_form_owners_after_remove(child);
        }
        Ok(true)
    }

    /// Normalize as the DOM Standard defines it: an empty exclusive Text node is
    /// removed, and the exclusive Text siblings after one are merged into it
    /// with their live range boundary points.
    fn normalize_children(&mut self, parent: NodeId, changed: &mut bool) -> Result<(), StoreError> {
        let mut child = self.node(parent)?.first_child;
        while let Some(child_id) = child {
            let next = self.node(child_id)?.next_sibling;
            let Some(length) = self.exclusive_text_length(child_id)? else {
                self.normalize_children(child_id, changed)?;
                child = next;
                continue;
            };
            if length == 0 {
                self.detach_without_bump(child_id)?;
                *changed = true;
                child = next;
                continue;
            }

            let mut data = String::new();
            let mut merged_length = length;
            let mut sibling = next;
            while let Some(sibling_id) = sibling {
                let Some(sibling_length) = self.exclusive_text_length(sibling_id)? else {
                    break;
                };
                if let NodeKind::Text(text) = &self.node(sibling_id)?.kind {
                    data.push_str(text);
                }
                self.ranges_merge_text(child_id, sibling_id, merged_length);
                merged_length += sibling_length;
                sibling = self.node(sibling_id)?.next_sibling;
            }
            if !data.is_empty() {
                if let NodeKind::Text(text) = &mut self.node_mut(child_id)?.kind {
                    let before = string_heap_bytes(text);
                    text.push_str(&data);
                    let after = string_heap_bytes(text);
                    self.adjust_string_bytes(before, after);
                }
                *changed = true;
            }
            let mut merged = next;
            while merged != sibling {
                let Some(merged_id) = merged else { break };
                merged = self.node(merged_id)?.next_sibling;
                self.detach_without_bump(merged_id)?;
                *changed = true;
            }
            child = sibling;
        }
        Ok(())
    }

    /// The UTF-16 length of an exclusive Text node (a Text node that is not a
    /// CDATA section), or `None` for any other node.
    fn exclusive_text_length(&self, id: NodeId) -> Result<Option<u32>, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::Text(_) if self.cdata_sections.contains(&id) => Ok(None),
            NodeKind::Text(text) => Ok(Some(text.encode_utf16().count() as u32)),
            _ => Ok(None),
        }
    }

    pub(super) fn bump_mutation(&mut self) {
        self.stats.mutation_version += 1;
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

/// The state of one [`DocumentStore::import_node_from`] call.
struct Import<'a> {
    source: &'a DocumentStore,
    adopt: bool,
    all_pairs: bool,
    pairs: &'a mut Vec<(NodeId, NodeId)>,
    /// The shadow roots the import attached.
    shadow_roots: Vec<NodeId>,
}
