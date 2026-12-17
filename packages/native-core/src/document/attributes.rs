use super::*;
use crate::node::string_heap_bytes;
use compact_str::CompactString;
use std::cmp::Ordering;

impl DocumentStore {
    pub fn set_attribute(
        &mut self,
        element_id: NodeId,
        name: impl AsRef<str>,
        value: impl AsRef<str>,
    ) -> Result<(), StoreError> {
        self.set_attribute_changed(element_id, name, value)
            .map(|_| ())
    }

    /// Sets `name` to `value` on `element_id` and returns whether the stored attribute
    /// was added or changed. Writing the exact existing value is a store-side no-op: no
    /// indexes, query caches, mirror flags, or style invalidation entries change.
    pub fn set_attribute_changed(
        &mut self,
        element_id: NodeId,
        name: impl AsRef<str>,
        value: impl AsRef<str>,
    ) -> Result<bool, StoreError> {
        let (name, value) = (name.as_ref(), value.as_ref());
        let slot_attribute = self.slot_attribute_before(element_id, name)?;
        let window_name = self.window_name_before(element_id, name)?;
        // Exactly `id` and `class`, as indexing and freeing read them: an `ID` attribute
        // (on an SVG element, say) isn't the element's id.
        let is_id = name == "id";
        let indexed = is_id || name == "class";
        let had_deferred_style = name == "style"
            && !self.deferred_style_flags.is_empty()
            && self.deferred_style_flags.remove(&element_id).is_some();
        // A new attribute goes before a `"style"` attribute script hasn't read yet (see
        // `unsynced_style_attributes`); setting `"style"` itself reads it first.
        let unsynced = self.unsynced_style_attributes.get_mut();
        let keep_style_last = !unsynced.is_empty()
            && if name == "style" {
                unsynced.remove(&element_id);
                false
            } else {
                unsynced.contains(&element_id)
            };
        let NodeKind::Element(element) = &mut self.node_mut(element_id)?.kind else {
            return Err(StoreError::InvalidNode(element_id));
        };
        let mut mirrored_flags: Option<u32> = None;
        match element.attributes.get_mut(name) {
            // Unchanged write: keep the existing slot without mutating indexes, mirror flags,
            // query caches, or style invalidation logs.
            Some(slot) if slot.as_str() == value && !had_deferred_style => {
                if name == "form" && !self.parser_form_owners.is_empty() {
                    self.parser_form_owners.remove(&element_id);
                }
                return Ok(false);
            }
            // Reuse the existing value's buffer: no allocation when the new value fits.
            Some(slot) if !indexed => {
                let before = string_heap_bytes(slot);
                slot.clear();
                slot.push_str(value);
                let after = string_heap_bytes(slot);
                self.adjust_string_bytes(before, after);
                if name == "style" || name == "type" || name == "dir" {
                    mirrored_flags = self.mirror_node_flags(element_id);
                }
            }
            Some(slot) => {
                // The indexes need the old value; reuse its buffer afterwards.
                let mut old_value = std::mem::take(slot);
                let before = string_heap_bytes(&old_value);
                if is_id {
                    self.update_id_index(element_id, Some(&old_value), Some(value));
                } else {
                    self.update_class_index(element_id, Some(&old_value), Some(value));
                }
                old_value.clear();
                old_value.push_str(value);
                let after = string_heap_bytes(&old_value);
                self.adjust_string_bytes(before, after);
                if let NodeKind::Element(element) = &mut self.node_mut(element_id)?.kind {
                    if let Some(slot) = element.attributes.get_mut(name) {
                        *slot = old_value;
                    }
                }
            }
            None => {
                let was_empty_attrs = element.attributes.is_empty();
                let value_string = CompactString::from(value);
                let added = string_heap_bytes(&value_string);
                element
                    .attributes
                    .insert(LocalName::from(name), value_string);
                if keep_style_last {
                    element.attributes.move_to_end("style");
                }
                self.string_bytes += added;
                if is_event_handler_attribute(name) {
                    let was_zero = self.event_handler_attributes == 0;
                    self.event_handler_attributes += 1;
                    if was_zero {
                        self.link_mirror
                            .write_status(link_mirror::STATUS_MAY_HAVE_EVENT_HANDLERS, 1);
                    }
                }
                if name == "disabled" {
                    let was_zero = self.disabled_attributes == 0;
                    self.disabled_attributes += 1;
                    if was_zero {
                        self.link_mirror
                            .write_status(link_mirror::STATUS_MAY_HAVE_DISABLED, 1);
                    }
                }
                if name == "contenteditable" {
                    let was_zero = self.contenteditable_attributes == 0;
                    self.contenteditable_attributes += 1;
                    if was_zero {
                        self.link_mirror
                            .write_status(link_mirror::STATUS_MAY_HAVE_CONTENTEDITABLE, 1);
                    }
                }
                if name == "checked" {
                    let was_empty = self.checked_candidates.is_empty();
                    self.checked_candidates.insert(element_id);
                    if was_empty {
                        self.link_mirror
                            .write_status(link_mirror::STATUS_MAY_HAVE_CHECKED, 1);
                    }
                }
                if was_empty_attrs
                    || matches!(
                        name,
                        "disabled"
                            | "hidden"
                            | "popover"
                            | "style"
                            | "type"
                            | "dir"
                            | "marginwidth"
                            | "marginheight"
                            | "leftmargin"
                            | "topmargin"
                            | "rightmargin"
                            | "bottommargin"
                            | "border"
                            | "cellpadding"
                            | "cellspacing"
                            | "hspace"
                            | "vspace"
                    )
                {
                    mirrored_flags = self.mirror_node_flags(element_id);
                } else {
                    self.link_mirror
                        .or_flags(element_id.index(), link_mirror::attr_bloom_mask(name));
                }
                if added != 0 {
                    self.sync_sweep_due_status();
                }
                if is_id {
                    self.update_id_index(element_id, None, Some(value));
                } else if indexed {
                    self.update_class_index(element_id, None, Some(value));
                }
            }
        }

        // Any change to the `form` attribute resets the form owner, ending a parser one.
        if name == "form" && !self.parser_form_owners.is_empty() {
            self.parser_form_owners.remove(&element_id);
        }
        if !self.may_animate && name == "style" {
            let may_animate = match mirrored_flags {
                Some(flags) => flags & link_mirror::FLAG_MAY_AFFECT_ANIMATION != 0,
                None => link_mirror::inline_style_may_animate(value),
            };
            if may_animate {
                self.note_may_animate();
            }
        }

        self.note_window_name_written(window_name, Some(value));
        self.note_attribute_written(element_id, name, slot_attribute, Some(value));
        Ok(true)
    }

    /// The notifications every attribute write sends: `slot_attribute` is what
    /// [`Self::slot_attribute_before`] returned, and `new` the value after the write.
    fn note_attribute_written(
        &mut self,
        element_id: NodeId,
        name: &str,
        slot_attribute: Option<Option<CompactString>>,
        new: Option<&str>,
    ) {
        self.bump_mutation();
        self.note_attribute_changed(element_id, name);
        self.note_sheet_owner_attribute(element_id);
        if name == "slot" || name == "name" {
            self.slot_attribute_changes += 1;
        }
        self.note_style_attributes(element_id);
        if let Some(old) = slot_attribute {
            self.note_slot_attribute_changed(element_id, name, old.as_deref(), new);
        }
    }

    /// The old value of `name` when changing it may signal a slot change: a `slot` or
    /// `name` attribute in a store with shadow roots.
    fn slot_attribute_before(
        &self,
        element_id: NodeId,
        name: &str,
    ) -> Result<Option<Option<CompactString>>, StoreError> {
        if self.shadow_hosts.is_empty() || (name != "slot" && name != "name") {
            return Ok(None);
        }
        Ok(Some(
            self.attribute(element_id, name)?.map(CompactString::from),
        ))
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

    /// Records that an inline `CSSStyleDeclaration` write just created `element_id`'s
    /// `"style"` attribute, which must be its last (see `unsynced_style_attributes`).
    pub(crate) fn note_style_attribute_unsynced(&mut self, element_id: NodeId) {
        if let Ok(NodeKind::Element(element)) = self.node_mut(element_id).map(|node| &mut node.kind)
        {
            if element.attributes.get("style").is_some() {
                element.attributes.move_to_end("style");
                self.unsynced_style_attributes.get_mut().insert(element_id);
            }
        }
    }

    /// Script read `element_id`'s `"style"` attribute or its attribute order: it now keeps
    /// its place, as in Chromium once it synchronizes the attribute.
    pub(crate) fn observe_style_attribute(&self, element_id: NodeId) {
        self.unsynced_style_attributes
            .borrow_mut()
            .remove(&element_id);
    }

    /// [`Self::observe_style_attribute`] for the nodes being serialized or cloned.
    pub(crate) fn observe_style_attributes_in(&self, root: NodeId, include_root: bool) {
        let mut unsynced = self.unsynced_style_attributes.borrow_mut();
        if unsynced.is_empty() {
            return;
        }
        // Walk the subtree first, removing its entries: a cloned template or a serialized
        // element is usually far smaller than the set, which keeps every element whose
        // inline style script wrote and never read. Scanning the set costs an ancestor
        // walk per entry on every deep clone, and Solid clones a template per component:
        // on base-ui-solid under realmPool the scan was 0.5 s of 14 s of Rust, and the walk
        // took cloneNode's CPU from 1.07 to 0.34 s (t832, profiles at 04343e1, release
        // bindings). Past a budget the subtree is large, so the scan finishes the job.
        let mut budget = unsynced.len().saturating_mul(8);
        let mut next = if include_root {
            Some(root)
        } else {
            self.node(root).ok().and_then(|node| node.first_child)
        };
        while let Some(id) = next {
            if budget == 0 {
                break;
            }
            budget -= 1;
            unsynced.remove(&id);
            next = self.next_in_tree_order(root, id).ok().flatten();
        }
        if next.is_none() || unsynced.is_empty() {
            return;
        }
        unsynced.retain(|&id| {
            if id == root {
                !include_root
            } else {
                !self.is_descendant_of(id, root).unwrap_or(false)
            }
        });
    }

    /// Marks `element_id`'s `"style"` attribute dirty after an inline `CSSStyleDeclaration`
    /// mutation without serializing `css_text`. Ensures the `"style"` attribute slot exists, last
    /// until script reads it (`unsynced_style_attributes`), and ORs conservative capability flags for `prop_name` into
    /// `LinkMirror`. Returns whether the document may animate.
    pub(crate) fn note_deferred_style_property(
        &mut self,
        element_id: NodeId,
        prop_name: &str,
        value: &str,
    ) -> Result<bool, StoreError> {
        let NodeKind::Element(element) = &mut self.node_mut(element_id)?.kind else {
            return Err(StoreError::InvalidNode(element_id));
        };
        if element.attributes.get("style").is_none() {
            element
                .attributes
                .insert(LocalName::from("style"), CompactString::const_new(""));
            self.unsynced_style_attributes.get_mut().insert(element_id);
        }
        let (prop_flags, animates) =
            link_mirror::property_name_to_node_flags_with_value(prop_name, value);
        if prop_flags != 0 {
            *self.deferred_style_flags.entry(element_id).or_insert(0) |= prop_flags;
        }
        let bits = prop_flags
            | link_mirror::FLAG_HAS_ATTRIBUTES
            | link_mirror::FLAG_HAS_STYLE_ATTR
            | link_mirror::attr_bloom_mask("style");
        self.link_mirror.or_flags(element_id.index(), bits);
        if animates {
            self.note_may_animate();
        }
        self.bump_mutation();
        self.note_attribute_changed(element_id, "style");
        self.note_style_attributes(element_id);
        Ok(self.may_animate)
    }

    /// Flushes a deferred inline style's serialized `css_text` into `element_id`'s `"style"`
    /// attribute slot and recomputes exact `LinkMirror` flags.
    pub(crate) fn sync_deferred_style_attribute(
        &mut self,
        element_id: NodeId,
        css_text: &str,
    ) -> Result<(), StoreError> {
        let NodeKind::Element(element) = &mut self.node_mut(element_id)?.kind else {
            return Err(StoreError::InvalidNode(element_id));
        };
        match element.attributes.get_mut("style") {
            Some(slot) => {
                if slot.as_str() != css_text {
                    let before = string_heap_bytes(slot);
                    slot.clear();
                    slot.push_str(css_text);
                    let after = string_heap_bytes(slot);
                    self.adjust_string_bytes(before, after);
                }
            }
            None => {
                let value_string = CompactString::from(css_text);
                let added = string_heap_bytes(&value_string);
                element
                    .attributes
                    .insert(LocalName::from("style"), value_string);
                self.unsynced_style_attributes.get_mut().insert(element_id);
                self.string_bytes += added;
                if added != 0 {
                    self.sync_sweep_due_status();
                }
            }
        }
        if !self.deferred_style_flags.is_empty() {
            self.deferred_style_flags.remove(&element_id);
        }
        let mirrored_flags = self.mirror_node_flags(element_id);
        if !self.may_animate {
            let may_animate = match mirrored_flags {
                Some(flags) => flags & link_mirror::FLAG_MAY_AFFECT_ANIMATION != 0,
                None => link_mirror::inline_style_may_animate(css_text),
            };
            if may_animate {
                self.note_may_animate();
            }
        }
        self.note_style_attributes(element_id);
        Ok(())
    }

    pub fn remove_attribute(
        &mut self,
        element_id: NodeId,
        name: impl AsRef<str>,
    ) -> Result<(), StoreError> {
        self.remove_attribute_changed(element_id, name).map(|_| ())
    }

    /// Removes `name` from `element_id` and returns whether an attribute was actually present.
    pub fn remove_attribute_changed(
        &mut self,
        element_id: NodeId,
        name: impl AsRef<str>,
    ) -> Result<bool, StoreError> {
        let name = name.as_ref();
        let slot_attribute = self.slot_attribute_before(element_id, name)?;
        let window_name = self.window_name_before(element_id, name)?;
        let old_value = match &mut self.node_mut(element_id)?.kind {
            NodeKind::Element(element) => element.attributes.remove(name),
            _ => return Err(StoreError::InvalidNode(element_id)),
        };

        let Some(old_value) = old_value else {
            return Ok(false);
        };
        self.adjust_string_bytes(string_heap_bytes(&old_value), 0);
        if is_event_handler_attribute(name) {
            self.event_handler_attributes = self.event_handler_attributes.saturating_sub(1);
            if self.event_handler_attributes == 0 {
                self.link_mirror
                    .write_status(link_mirror::STATUS_MAY_HAVE_EVENT_HANDLERS, 0);
            }
        }
        if name == "disabled" {
            self.disabled_attributes = self.disabled_attributes.saturating_sub(1);
            if self.disabled_attributes == 0 {
                self.link_mirror
                    .write_status(link_mirror::STATUS_MAY_HAVE_DISABLED, 0);
            }
        }
        if name == "contenteditable" {
            self.contenteditable_attributes = self.contenteditable_attributes.saturating_sub(1);
            if self.contenteditable_attributes == 0 {
                self.link_mirror
                    .write_status(link_mirror::STATUS_MAY_HAVE_CONTENTEDITABLE, 0);
            }
        }
        if name == "style" && !self.deferred_style_flags.is_empty() {
            self.deferred_style_flags.remove(&element_id);
        }
        if name == "style" {
            self.observe_style_attribute(element_id);
        }
        self.mirror_node_flags(element_id);
        if !self.namespaced_xml_lang.is_empty() && name == "xml:lang" {
            self.namespaced_xml_lang.remove(&element_id);
        }
        if name == "checked" && self.selector_form_state(element_id).checked != Some(true) {
            self.checked_candidates.remove(&element_id);
            if self.checked_candidates.is_empty() {
                self.link_mirror
                    .write_status(link_mirror::STATUS_MAY_HAVE_CHECKED, 0);
            }
        }
        if name == "id" {
            self.update_id_index(element_id, Some(&old_value), None);
        } else if name == "class" {
            self.update_class_index(element_id, Some(&old_value), None);
        } else if name == "form" && !self.parser_form_owners.is_empty() {
            self.parser_form_owners.remove(&element_id);
        }

        self.note_window_name_written(window_name, None);
        self.note_attribute_written(element_id, name, slot_attribute, None);
        Ok(true)
    }

    pub fn elements_by_id(&self, id: impl AsRef<str>) -> Vec<NodeId> {
        self.id_index
            .get(id.as_ref())
            .map(|ids| ids.to_vec())
            .unwrap_or_default()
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
            best = match best {
                Some(current) if self.compare_tree_order(candidate, current)? != Ordering::Less => {
                    Some(current)
                }
                _ => Some(candidate),
            };
        }
        Ok(best)
    }

    pub(crate) fn indexed_elements_by_id(&self, id: &str) -> &[NodeId] {
        self.id_index
            .get(id)
            .map(|ids| ids.as_slice())
            .unwrap_or(&[])
    }

    pub fn elements_by_class(&self, class_name: impl AsRef<str>) -> Vec<NodeId> {
        self.class_index
            .get(class_name.as_ref())
            .map(|ids| ids.to_vec())
            .unwrap_or_default()
    }

    pub(crate) fn indexed_elements_by_class(&self, class_name: &str) -> &[NodeId] {
        self.class_index
            .get(class_name)
            .map(|ids| ids.as_slice())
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
                None => self.next_skipping_children(root, id)?,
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
        // The HTML Standard's getElementsByName() lists HTML elements only, not SVG or
        // MathML elements with a name attribute.
        self.collect_descendant_elements_matching(root, &mut result, &mut |_id, element| {
            element.namespace == ElementNamespace::Html
                && element
                    .attributes
                    .get("name")
                    .is_some_and(|value| value == name)
        })?;
        Ok(result)
    }

    pub fn elements_by_tag_name(&self, tag_name: impl AsRef<str>) -> Vec<NodeId> {
        self.tag_index
            .get(tag_name.as_ref().to_ascii_lowercase().as_str())
            .map(|ids| ids.to_vec())
            .unwrap_or_default()
    }

    pub(crate) fn indexed_elements_by_tag_name(&self, tag_name: &str) -> &[NodeId] {
        // Selectors store lowercase tag names, so the usual lookup needs no copy.
        let nodes = if tag_name.bytes().any(|byte| byte.is_ascii_uppercase()) {
            self.tag_index.get(tag_name.to_ascii_lowercase().as_str())
        } else {
            self.tag_index.get(tag_name)
        };
        nodes.map(|ids| ids.as_slice()).unwrap_or(&[])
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
            for name in class_attr.split_ascii_whitespace() {
                push_class_index_entry(class_index, name, id);
            }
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
        let (old_value, new_value) = (old_value.unwrap_or(""), new_value.unwrap_or(""));
        if old_value == new_value {
            return;
        }
        let index = &mut self.class_index;
        // A first value or a removal touches every token; a repeated token finds its entry
        // already pushed, or already removed.
        if old_value.is_empty() {
            for name in new_value.split_ascii_whitespace() {
                push_class_index_entry(index, name, id);
            }
            return;
        }
        if new_value.is_empty() {
            for name in old_value.split_ascii_whitespace() {
                remove_index_entry(index, name, id);
            }
            return;
        }
        // Otherwise touch only the tokens that changed, so the tokens both values share keep
        // their index entries, allocations and positions.
        let mut tokens = std::mem::take(&mut self.class_tokens);
        diff_class_tokens(&mut tokens, old_value, new_value, |name, added| {
            if added {
                push_index_entry(index, name, id);
            } else {
                remove_index_entry(index, name, id);
            }
        });
        self.class_tokens = tokens;
    }
}

/// Changed tokens past which [`diff_class_tokens`] sorts instead of looking each one up.
const FEW_CHANGED_CLASSES: usize = 4;

/// Whether `name`, a class token, is one of `class_attr`'s tokens.
fn has_class(class_attr: &str, name: &str) -> bool {
    let bytes = class_attr.as_bytes();
    let step = name.chars().next().map_or(1, char::len_utf8);
    let mut from = 0;
    while let Some(found) = class_attr[from..].find(name) {
        let start = from + found;
        let end = start + name.len();
        if (start == 0 || bytes[start - 1].is_ascii_whitespace())
            && (end == bytes.len() || bytes[end].is_ascii_whitespace())
        {
            return true;
        }
        from = start + step;
    }
    false
}

/// The length of the longest common prefix of `left` and `right` that ends where a token
/// ends in both, so the tokens in it are the same in both, in order.
fn common_token_prefix(left: &[u8], right: &[u8]) -> usize {
    let len = left.len().min(right.len());
    let mut same = 0;
    while same + 8 <= len {
        let difference = u64::from_le_bytes(left[same..same + 8].try_into().unwrap())
            ^ u64::from_le_bytes(right[same..same + 8].try_into().unwrap());
        if difference != 0 {
            same += difference.trailing_zeros() as usize / 8;
            break;
        }
        same += 8;
    }
    while same < len && left[same] == right[same] {
        same += 1;
    }
    let ends_token = |value: &[u8]| same == value.len() || value[same].is_ascii_whitespace();
    if ends_token(left) && ends_token(right) {
        return same;
    }
    // Back off to the whitespace after the last token both share whole.
    left[..same]
        .iter()
        .rposition(u8::is_ascii_whitespace)
        .map_or(0, |space| space + 1)
}

/// The same as [`common_token_prefix`], from the end.
fn common_token_suffix(left: &[u8], right: &[u8]) -> usize {
    let len = left.len().min(right.len());
    let mut same = 0;
    while same < len && left[left.len() - 1 - same] == right[right.len() - 1 - same] {
        same += 1;
    }
    let starts_token =
        |value: &[u8]| same == value.len() || value[value.len() - 1 - same].is_ascii_whitespace();
    if starts_token(left) && starts_token(right) {
        return same;
    }
    left[left.len() - same..]
        .iter()
        .position(u8::is_ascii_whitespace)
        .map_or(0, |space| same - space)
}

/// A class token: its byte range in the old or the new value, which one, and a hash of
/// its text to sort by.
#[derive(Clone, Copy, Debug)]
pub(super) struct ClassToken {
    hash: u64,
    start: u32,
    end: u32,
    in_new: bool,
}

/// Calls `visit(name, true)` for each distinct token of `new_value` that `old_value`
/// lacks, and `visit(name, false)` for each distinct token of `old_value` that
/// `new_value` lacks. `tokens` is scratch space, kept between calls so the usual update
/// allocates nothing.
fn diff_class_tokens(
    tokens: &mut Vec<ClassToken>,
    old_value: &str,
    new_value: &str,
    mut visit: impl FnMut(&str, bool),
) {
    use std::hash::Hasher;
    // The usual change adds or removes a token or two and keeps the rest in order: skip
    // the tokens both values start and end with, and when few are left, look each one up
    // in the other value.
    let prefix = common_token_prefix(old_value.as_bytes(), new_value.as_bytes());
    let suffix = common_token_suffix(
        &old_value.as_bytes()[prefix..],
        &new_value.as_bytes()[prefix..],
    );
    let old_rest = &old_value[prefix..old_value.len() - suffix];
    let new_rest = &new_value[prefix..new_value.len() - suffix];
    let changed = old_rest.split_ascii_whitespace();
    if changed
        .chain(new_rest.split_ascii_whitespace())
        .nth(FEW_CHANGED_CLASSES)
        .is_none()
    {
        for (rest, other, added) in [(old_rest, new_value, false), (new_rest, old_value, true)] {
            for name in rest.split_ascii_whitespace() {
                let start = name.as_ptr() as usize - rest.as_ptr() as usize;
                // A token the other value has, or a repeat of an earlier one, is no change.
                // An earlier copy outside `rest` is in the shared part, so in `other`.
                if !has_class(other, name) && !has_class(&rest[..start], name) {
                    visit(name, added);
                }
            }
        }
        return;
    }

    // Many changed tokens: split each value once and sort the tokens by hash, which costs
    // O(n log n) integer comparisons rather than a string comparison per pair of tokens.
    tokens.clear();
    for (value, in_new) in [(old_value, false), (new_value, true)] {
        let base = value.as_ptr() as usize;
        tokens.extend(value.split_ascii_whitespace().map(|token| {
            let start = token.as_ptr() as usize - base;
            let mut hasher = rustc_hash::FxHasher::default();
            hasher.write(token.as_bytes());
            ClassToken {
                hash: hasher.finish(),
                start: start as u32,
                end: (start + token.len()) as u32,
                in_new,
            }
        }));
    }
    let text = |token: &ClassToken| {
        let value = if token.in_new { new_value } else { old_value };
        &value[token.start as usize..token.end as usize]
    };
    tokens.sort_unstable_by_key(|token| token.hash);
    let mut start = 0;
    while start < tokens.len() {
        let hash = tokens[start].hash;
        let mut end = start + 1;
        while end < tokens.len() && tokens[end].hash == hash {
            end += 1;
        }
        // Tokens with one hash: almost always copies of one name, but compare the text.
        let run = &tokens[start..end];
        for (index, token) in run.iter().enumerate() {
            let name = text(token);
            if run[..index].iter().any(|earlier| text(earlier) == name) {
                continue;
            }
            let (mut in_old, mut in_new) = (false, false);
            for other in &run[index..] {
                if text(other) == name {
                    if other.in_new {
                        in_new = true;
                    } else {
                        in_old = true;
                    }
                }
            }
            if in_old != in_new {
                visit(name, in_new);
            }
        }
        start = end;
    }
    tokens.clear();
}

/// Pushes `id` under a class token, once: a token repeated in one value finds `id` last.
fn push_class_index_entry(index: &mut NodeIndex, key: &str, id: NodeId) {
    if let Some(nodes) = index.get_mut(key) {
        if nodes.last() != Some(&id) {
            nodes.push(id);
        }
    } else {
        index.insert(CompactString::from(key), smallvec::smallvec![id]);
    }
}

fn push_index_entry(index: &mut NodeIndex, key: &str, id: NodeId) {
    // Only allocate the key the first time it is seen.
    if let Some(nodes) = index.get_mut(key) {
        nodes.push(id);
    } else {
        index.insert(CompactString::from(key), smallvec::smallvec![id]);
    }
}

fn remove_index_entry(index: &mut NodeIndex, key: &str, id: NodeId) {
    let Some(nodes) = index.get_mut(key) else {
        return;
    };
    // A list holds each node once. Search from both ends, since a changed node is usually
    // either recent (near the end) or among the first of a list being cleared in order,
    // then close the gap with one move of the entries after it.
    let (mut front, mut back) = (0, nodes.len());
    let position = loop {
        if front >= back {
            return;
        }
        back -= 1;
        if nodes[back] == id {
            break back;
        }
        if nodes[front] == id {
            break front;
        }
        front += 1;
    };
    nodes.remove(position);
    if nodes.is_empty() {
        index.remove(key);
    }
}
