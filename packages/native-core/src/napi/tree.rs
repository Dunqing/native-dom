//! Tree mutation: creating, inserting, removing and cloning nodes, attributes, text and serialization.

use napi::bindgen_prelude::{Either, Result};
use napi::Env;
use napi_derive::napi;

use crate::document::{DocumentStore, StoreError};
use crate::napi_helpers::{
    decode_node_id, encode_node_id, invalid_arg_error, to_napi_error, JsStr, JsString, StrArg,
};
use crate::node::{ElementNamespace, NodeId, NodeKind};
use crate::parser::{
    create_html_fragment, insert_html_fragment, parse_html_document_into,
    replace_with_html_fragment, set_html_fragment, FragmentContext,
};
use crate::serializer::{serialize_children, serialize_node, text_content};
use crate::stylo;

use super::document::NativeDocument;

impl NativeDocument {
    /// Creates a node with `create`, first reclaiming detached nodes the runtime let go
    /// of, and records it as created.
    fn create_node(
        &mut self,
        env: &Env,
        create: impl FnOnce(&mut DocumentStore) -> NodeId,
    ) -> NodeId {
        self.reclaim_detached(env);
        let id = create(&mut self.store);
        self.store.note_created(id);
        id
    }
}

#[napi]
impl NativeDocument {
    #[napi]
    pub fn create_element(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] local_name: StrArg,
    ) -> i64 {
        let id = self.create_node(&env, |store| store.create_element(local_name.as_str()));
        encode_node_id(id)
    }

    /// The namespace of element `element_id` as a code: 0 HTML, 1 SVG, 2 MathML, 3 another
    /// namespace or none, 4 not an element.
    #[napi]
    pub fn element_namespace_code(&self, element_id: i64) -> Result<u32> {
        Ok(
            match self.store.element_namespace(decode_node_id(element_id)?) {
                Ok(namespace) => namespace.code(),
                Err(_) => 4,
            },
        )
    }

    /// Sets the namespace of an element created by `createElementNS`. Elements are
    /// HTML by default; `null` or an empty string means no namespace.
    #[napi]
    pub fn set_element_namespace(
        &mut self,
        element_id: i64,
        namespace_uri: Option<String>,
    ) -> Result<()> {
        self.store
            .set_element_namespace(
                decode_node_id(element_id)?,
                ElementNamespace::from_uri(namespace_uri.as_deref()),
            )
            .map_err(to_napi_error)
    }

    /// `createElement` and `setElementNamespace` in one call, for `createElementNS`.
    #[napi(js_name = "createElementNS")]
    pub fn create_element_ns(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] qualified_name: StrArg,
        #[napi(ts_arg_type = "string | undefined | null")] namespace_uri: Option<StrArg>,
    ) -> Result<i64> {
        let id = self.create_node(&env, |store| store.create_element(qualified_name.as_str()));
        let namespace = ElementNamespace::from_uri(namespace_uri.as_deref());
        if namespace != ElementNamespace::Html {
            self.store
                .set_element_namespace(id, namespace)
                .map_err(to_napi_error)?;
        }
        self.store.set_element_name(id, qualified_name.as_str());
        Ok(encode_node_id(id))
    }

    #[napi]
    pub fn create_text_node(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> i64 {
        let id = self.create_node(&env, |store| store.create_text(value.as_str()));
        encode_node_id(id)
    }

    /// A text node that is a CDATA section, for XML documents.
    #[napi(js_name = "createCDATASection")]
    pub fn create_cdata_section(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> i64 {
        let id = self.create_node(&env, |store| store.create_cdata_section(value.as_str()));
        encode_node_id(id)
    }

    /// A processing instruction: a comment node with a target (`DocumentStore::node_type`).
    #[napi]
    pub fn create_processing_instruction(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] target: StrArg,
        #[napi(ts_arg_type = "string")] data: StrArg,
    ) -> i64 {
        let id = self.create_node(&env, |store| {
            store.create_processing_instruction(target.as_str(), data.as_str())
        });
        encode_node_id(id)
    }

    #[napi]
    pub fn create_comment(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> i64 {
        let id = self.create_node(&env, |store| store.create_comment(value.as_str()));
        encode_node_id(id)
    }

    #[napi]
    pub fn create_document_type(
        &mut self,
        env: Env,
        name: String,
        public_id: String,
        system_id: String,
    ) -> i64 {
        let id = self.create_node(&env, |store| {
            store.create_document_type(name, public_id, system_id)
        });
        encode_node_id(id)
    }

    #[napi]
    pub fn create_document_fragment(&mut self, env: Env) -> i64 {
        let id = self.create_node(&env, |store| store.create_document_fragment());
        encode_node_id(id)
    }

    #[napi]
    /// Parses `html` into a new fragment in the context of element `context_id` (see
    /// `FragmentContext::for_node`; a `body` element when absent). `context_namespace` is
    /// the namespace URI of a context outside HTML, SVG and MathML (empty: no namespace).
    /// With `declarative_shadow_roots`, `<template shadowrootmode>` attaches shadow roots
    /// (`setHTMLUnsafe()`), which `take_declarative_shadow_roots` then lists.
    pub fn create_html_fragment(
        &mut self,
        env: Env,
        #[napi(ts_arg_type = "string")] html: StrArg,
        context_id: Option<i64>,
        context_namespace: Option<String>,
        declarative_shadow_roots: Option<bool>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let context = match context_id {
            Some(context_id) => FragmentContext::for_node(
                &self.store,
                decode_node_id(context_id)?,
                context_namespace.as_deref(),
                true,
            )
            .map_err(to_napi_error)?,
            None => FragmentContext::html("body"),
        }
        .with_declarative_shadow_roots(declarative_shadow_roots.unwrap_or(false));
        let id = create_html_fragment(&mut self.store, &html, context).map_err(to_napi_error)?;
        self.store.note_created(id);
        Ok(encode_node_id(id))
    }

    #[napi]
    pub fn document_type_name(&self, node_id: i64) -> Result<String> {
        self.store
            .document_type_name(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn document_type_public_id(&self, node_id: i64) -> Result<String> {
        self.store
            .document_type_public_id(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn document_type_system_id(&self, node_id: i64) -> Result<String> {
        self.store
            .document_type_system_id(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn template_content(&self, element_id: i64) -> Result<Option<i64>> {
        self.store
            .template_content(decode_node_id(element_id)?)
            .map(|id| id.map(encode_node_id))
            .map_err(to_napi_error)
    }

    /// Appends `child_id` and returns the radios the insertion unchecks, as
    /// `radios_unchecked_by_insertion` does, in the same call.
    #[napi]
    pub fn append_child(&mut self, parent_id: i64, child_id: i64) -> Result<Option<Vec<i64>>> {
        let (parent, child) = (decode_node_id(parent_id)?, decode_node_id(child_id)?);
        self.store
            .append_child(parent, child)
            .map_err(to_napi_error)?;
        Ok(self.radios_unchecked_by(parent, Some(child), Some(child)))
    }

    #[napi]
    pub fn append_children(
        &mut self,
        parent_id: i64,
        child_ids: Vec<i64>,
    ) -> Result<Either<bool, Vec<i64>>> {
        let children = child_ids
            .into_iter()
            .map(decode_node_id)
            .collect::<Result<Vec<_>>>()?;
        let parent = decode_node_id(parent_id)?;
        let moved = self
            .store
            .append_children(parent, &children)
            .map_err(to_napi_error)?;
        Ok(self.insertion_result(moved, parent, children.first(), children.last()))
    }

    #[napi]
    pub fn append_child_with_element_init(
        &mut self,
        env: Env,
        parent_id: i64,
        child_id: i64,
        attribute_names: Vec<String>,
        attribute_values: Vec<String>,
        #[napi(ts_arg_type = "string | undefined | null")] text_content: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        if attribute_names.len() != attribute_values.len() {
            return Err(invalid_arg_error(
                "attribute name/value arrays must have the same length",
            ));
        }
        let child = self
            .store
            .append_child_with_element_init(
                decode_node_id(parent_id)?,
                decode_node_id(child_id)?,
                attribute_names.into_iter().zip(attribute_values),
                text_content.as_deref(),
            )
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn append_child_with_text_init(
        &mut self,
        env: Env,
        parent_id: i64,
        child_id: i64,
        #[napi(ts_arg_type = "string | undefined | null")] text_content: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let child = self
            .store
            .append_child_with_text_init(
                decode_node_id(parent_id)?,
                decode_node_id(child_id)?,
                text_content.as_deref(),
            )
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn append_child_with_attribute_and_text_init(
        &mut self,
        env: Env,
        parent_id: i64,
        child_id: i64,
        #[napi(ts_arg_type = "string")] attribute_name: StrArg,
        #[napi(ts_arg_type = "string")] attribute_value: StrArg,
        #[napi(ts_arg_type = "string | undefined | null")] text_content: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let child = self
            .store
            .append_child_with_element_init(
                decode_node_id(parent_id)?,
                decode_node_id(child_id)?,
                [(attribute_name, attribute_value)],
                text_content.as_deref(),
            )
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn append_text_child(
        &mut self,
        env: Env,
        parent_id: i64,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let child = self
            .store
            .append_text_child(decode_node_id(parent_id)?, value.as_str())
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn append_document_fragment(
        &mut self,
        parent_id: i64,
        fragment_id: i64,
    ) -> Result<Either<bool, Vec<i64>>> {
        let (parent, fragment) = (decode_node_id(parent_id)?, decode_node_id(fragment_id)?);
        let (first, last) = self.child_range(fragment)?;
        let moved = self
            .store
            .append_document_fragment(parent, fragment)
            .map_err(to_napi_error)?;
        Ok(self.insertion_result(moved, parent, first.as_ref(), last.as_ref()))
    }

    #[napi]
    pub fn insert_document_fragment(
        &mut self,
        parent_id: i64,
        fragment_id: i64,
        reference_id: Option<i64>,
    ) -> Result<Either<bool, Vec<i64>>> {
        let (parent, fragment) = (decode_node_id(parent_id)?, decode_node_id(fragment_id)?);
        let (first, last) = self.child_range(fragment)?;
        let moved = self
            .store
            .insert_document_fragment(
                parent,
                fragment,
                reference_id.map(decode_node_id).transpose()?,
            )
            .map_err(to_napi_error)?;
        Ok(self.insertion_result(moved, parent, first.as_ref(), last.as_ref()))
    }

    #[napi]
    pub fn insert_before(
        &mut self,
        parent_id: i64,
        child_id: i64,
        reference_id: Option<i64>,
    ) -> Result<Option<Vec<i64>>> {
        let (parent, child) = (decode_node_id(parent_id)?, decode_node_id(child_id)?);
        self.store
            .insert_before(parent, child, reference_id.map(decode_node_id).transpose()?)
            .map_err(to_napi_error)?;
        Ok(self.radios_unchecked_by(parent, Some(child), Some(child)))
    }

    #[napi]
    pub fn insert_before_with_text_init(
        &mut self,
        env: Env,
        parent_id: i64,
        child_id: i64,
        reference_id: Option<i64>,
        #[napi(ts_arg_type = "string | undefined | null")] text_content: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let child = self
            .store
            .insert_before_with_text_init(
                decode_node_id(parent_id)?,
                decode_node_id(child_id)?,
                reference_id.map(decode_node_id).transpose()?,
                text_content.as_deref(),
            )
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    #[allow(clippy::too_many_arguments)]
    pub fn insert_before_with_attribute_and_text_init(
        &mut self,
        env: Env,
        parent_id: i64,
        child_id: i64,
        reference_id: Option<i64>,
        #[napi(ts_arg_type = "string")] attribute_name: StrArg,
        #[napi(ts_arg_type = "string")] attribute_value: StrArg,
        #[napi(ts_arg_type = "string | undefined | null")] text_content: Option<StrArg>,
    ) -> Result<i64> {
        self.reclaim_detached(&env);
        let child = self
            .store
            .insert_before_with_element_init(
                decode_node_id(parent_id)?,
                decode_node_id(child_id)?,
                reference_id.map(decode_node_id).transpose()?,
                [(attribute_name, attribute_value)],
                text_content.as_deref(),
            )
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn remove_child(&mut self, parent_id: i64, child_id: i64) -> Result<i64> {
        let child = self
            .store
            .remove_child(decode_node_id(parent_id)?, decode_node_id(child_id)?)
            .map_err(to_napi_error)?;
        Ok(encode_node_id(child))
    }

    #[napi]
    pub fn replace_child(
        &mut self,
        parent_id: i64,
        new_child_id: i64,
        old_child_id: i64,
    ) -> Result<Option<Vec<i64>>> {
        let (parent, new_child) = (decode_node_id(parent_id)?, decode_node_id(new_child_id)?);
        self.store
            .replace_child(parent, new_child, decode_node_id(old_child_id)?)
            .map_err(to_napi_error)?;
        Ok(self.radios_unchecked_by(parent, Some(new_child), Some(new_child)))
    }

    #[napi]
    pub fn replace_children(
        &mut self,
        parent_id: i64,
        child_ids: Vec<i64>,
    ) -> Result<Either<bool, Vec<i64>>> {
        let children = child_ids
            .into_iter()
            .map(decode_node_id)
            .collect::<Result<Vec<_>>>()?;
        let parent = decode_node_id(parent_id)?;
        let moved = self
            .store
            .replace_children(parent, &children)
            .map_err(to_napi_error)?;
        Ok(self.insertion_result(moved, parent, children.first(), children.last()))
    }

    #[napi]
    pub fn clone_node(&mut self, env: Env, node_id: i64, deep: bool) -> Result<i64> {
        self.reclaim_detached(&env);
        let id = decode_node_id(node_id)?;
        // Cloning reads the source's attributes in order, as Chromium synchronizes them first.
        if deep {
            self.store.observe_style_attributes_in(id, true);
        } else {
            self.store.observe_style_attribute(id);
        }
        let clone = self.store.clone_node(id, deep).map_err(to_napi_error)?;
        self.store.note_created(clone);
        Ok(encode_node_id(clone))
    }

    /// Copies `node_id` of `source`, another document's store, into this one for
    /// `importNode` (`adopt` false: a clone, descendants with `deep`) or `adoptNode`
    /// (`adopt` true: the whole subtree, shadow roots included). Returns the copy's id,
    /// then a source id and its copy's id for each node JavaScript may hold (every node
    /// with `all_pairs`), in tree order.
    #[napi]
    pub fn import_node_from(
        &mut self,
        env: Env,
        source: &NativeDocument,
        node_id: i64,
        deep: bool,
        adopt: bool,
        all_pairs: bool,
    ) -> Result<Vec<i64>> {
        if std::ptr::eq(&self.store, &source.store) {
            return Err(napi::Error::from_reason(
                "importNodeFrom needs another document's store",
            ));
        }
        self.reclaim_detached(&env);
        let mut pairs = Vec::new();
        let copy = self
            .store
            .import_node_from(
                &source.store,
                decode_node_id(node_id)?,
                deep,
                adopt,
                all_pairs,
                &mut pairs,
            )
            .map_err(to_napi_error)?;
        self.store.note_created(copy);
        let mut result = Vec::with_capacity(1 + pairs.len() * 2);
        result.push(encode_node_id(copy));
        for (source_id, id) in pairs {
            result.push(encode_node_id(source_id));
            result.push(encode_node_id(id));
        }
        Ok(result)
    }

    #[napi]
    pub fn clear_children(&mut self, node_id: i64) -> Result<()> {
        self.store
            .clear_children(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi]
    /// Replaces the children of `node_id` with `html` parsed in its context: the element
    /// itself in its namespace (`html` for a document, `div` for a fragment).
    /// `context_namespace` is the namespace URI of an element outside HTML, SVG and MathML
    /// (empty: no namespace).
    pub fn set_inner_html(
        &mut self,
        env: Env,
        node_id: i64,
        #[napi(ts_arg_type = "string")] html: StrArg,
        context_namespace: Option<String>,
    ) -> Result<()> {
        self.reclaim_detached(&env);
        let node_id = decode_node_id(node_id)?;
        // A document has no innerHTML: a fragment parse can't build its html element.
        if matches!(
            self.store.node(node_id).map_err(to_napi_error)?.kind,
            NodeKind::Document
        ) {
            return Err(to_napi_error(StoreError::InvalidParent(node_id)));
        }
        let context =
            FragmentContext::for_node(&self.store, node_id, context_namespace.as_deref(), false)
                .map_err(to_napi_error)?;
        set_html_fragment(&mut self.store, node_id, &html, context).map_err(to_napi_error)
    }

    /// Replaces the children of `node_id` with `html` parsed in the context of element
    /// `context_id` (a `div` when absent): a template's contents in the template's, a shadow
    /// root's children in its host's. `context_namespace` as for `set_inner_html`.
    #[napi]
    pub fn set_inner_html_with_context(
        &mut self,
        env: Env,
        node_id: i64,
        #[napi(ts_arg_type = "string")] html: StrArg,
        context_id: Option<i64>,
        context_namespace: Option<String>,
    ) -> Result<()> {
        self.reclaim_detached(&env);
        let node_id = decode_node_id(node_id)?;
        match &self.store.node(node_id).map_err(to_napi_error)?.kind {
            NodeKind::Element(_) | NodeKind::Document | NodeKind::DocumentFragment => {}
            _ => return Err(to_napi_error(StoreError::InvalidParent(node_id))),
        }
        let context = match context_id {
            Some(context_id) => FragmentContext::for_node(
                &self.store,
                decode_node_id(context_id)?,
                context_namespace.as_deref(),
                false,
            )
            .map_err(to_napi_error)?,
            None => FragmentContext::html("div"),
        };
        set_html_fragment(&mut self.store, node_id, &html, context).map_err(to_napi_error)
    }

    /// `document.open()` and `write()`: empties the document and parses `html` into this
    /// store, so the old nodes keep their ids (and the runtime its wrappers of them).
    #[napi]
    pub fn parse_html_document_into(&mut self, env: Env, html: String) -> Result<()> {
        self.reclaim_detached(&env);
        parse_html_document_into(&mut self.store, &html).map_err(to_napi_error)
    }

    /// Inserts `html` into `parent_id` before `reference_id`, parsed in the context of
    /// `parent_id`, as insertAdjacentHTML does: the element in its namespace, or a `body`
    /// element for a parent that isn't an element or is an HTML `html` element.
    /// `context_namespace` is the namespace URI of a parent outside HTML, SVG and MathML
    /// (empty: no namespace).
    #[napi]
    pub fn insert_html_fragment(
        &mut self,
        env: Env,
        parent_id: i64,
        reference_id: Option<i64>,
        #[napi(ts_arg_type = "string")] html: StrArg,
        context_namespace: Option<String>,
    ) -> Result<bool> {
        self.reclaim_detached(&env);
        let parent_id = decode_node_id(parent_id)?;
        let context =
            FragmentContext::for_node(&self.store, parent_id, context_namespace.as_deref(), true)
                .map_err(to_napi_error)?;
        insert_html_fragment(
            &mut self.store,
            parent_id,
            reference_id.map(decode_node_id).transpose()?,
            &html,
            context,
        )
        .map_err(to_napi_error)
    }

    /// Replaces `node_id` with `html` parsed in the context of its parent, as the outerHTML
    /// setter does (see `insert_html_fragment`). False when the node has no parent.
    #[napi]
    pub fn replace_with_html_fragment(
        &mut self,
        env: Env,
        node_id: i64,
        #[napi(ts_arg_type = "string")] html: StrArg,
        context_namespace: Option<String>,
    ) -> Result<bool> {
        self.reclaim_detached(&env);
        let node_id = decode_node_id(node_id)?;
        let Some(parent_id) = self.store.node(node_id).map_err(to_napi_error)?.parent else {
            return Ok(false);
        };
        let context =
            FragmentContext::for_node(&self.store, parent_id, context_namespace.as_deref(), true)
                .map_err(to_napi_error)?;
        replace_with_html_fragment(&mut self.store, node_id, &html, context).map_err(to_napi_error)
    }

    #[napi]
    pub fn set_attribute(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> Result<bool> {
        self.store
            .set_attribute_changed(decode_node_id(element_id)?, name, value)
            .map_err(to_napi_error)
    }

    /// `set_attribute` of `"style"` for a write through the element's `CSSStyleDeclaration`:
    /// an attribute it creates stays after attributes added later until script reads it, as
    /// Chromium adds it only then.
    #[napi]
    pub fn set_style_attribute_from_declaration(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> Result<bool> {
        let id = decode_node_id(element_id)?;
        let created = self
            .store
            .attribute(id, "style")
            .map_err(to_napi_error)?
            .is_none();
        let changed = self
            .store
            .set_attribute_changed(id, "style", value)
            .map_err(to_napi_error)?;
        if created {
            self.store.note_style_attribute_unsynced(id);
        }
        Ok(changed)
    }

    /// Whether any element may be checked; false means insertions uncheck no radio.
    #[napi]
    pub fn may_have_checked_elements(&self) -> bool {
        self.store.may_have_checked_elements()
    }

    /// The radios that inserting the children of `parent_id` from `first_id` to `last_id`
    /// unchecks (null: from its first child, to its last child), or null, allocating
    /// nothing, when no element may be checked or none is unchecked. The runtime clears
    /// their checkedness.
    #[napi]
    pub fn radios_unchecked_by_insertion(
        &self,
        parent_id: i64,
        first_id: Option<i64>,
        last_id: Option<i64>,
    ) -> Result<Option<Vec<i64>>> {
        if !self.store.may_have_checked_elements() {
            return Ok(None);
        }
        Ok(self.radios_unchecked_by(
            decode_node_id(parent_id)?,
            first_id.map(decode_node_id).transpose()?,
            last_id.map(decode_node_id).transpose()?,
        ))
    }

    #[napi]
    pub fn may_have_event_handler_attributes(&self) -> bool {
        self.store.may_have_event_handler_attributes()
    }

    #[napi(ts_return_type = "string | null")]
    pub fn get_attribute(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> Result<Option<JsStr<'_>>> {
        let id = decode_node_id(element_id)?;
        if &*name == "style" {
            self.store.observe_style_attribute(id);
        }
        Ok(self
            .store
            .attribute(id, &name)
            .map_err(to_napi_error)?
            .map(JsStr))
    }

    /// Whether the element has the attribute, without making its value a string.
    #[napi]
    pub fn has_attribute(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> Result<bool> {
        let id = decode_node_id(element_id)?;
        if &*name == "style" {
            self.store.observe_style_attribute(id);
        }
        Ok(self
            .store
            .attribute(id, &name)
            .map_err(to_napi_error)?
            .is_some())
    }

    /// Whether the element has a `"style"` attribute, without counting as script reading it
    /// (an unread one created by an inline style write stays last).
    #[napi]
    pub fn has_style_attribute_unobserved(&self, element_id: i64) -> Result<bool> {
        Ok(self
            .store
            .attribute(decode_node_id(element_id)?, "style")
            .map_err(to_napi_error)?
            .is_some())
    }

    /// The element's attribute names in order, joined by NUL: one string, where the array
    /// `attributeNames` returns costs a JavaScript string and slot per name. A live
    /// NamedNodeMap compares it with the names it was filled from to tell whether a
    /// mutation elsewhere in the document left this element's attributes alone.
    #[napi(ts_return_type = "string")]
    pub fn attribute_names_key(&mut self, element_id: i64) -> Result<JsString> {
        let id = decode_node_id(element_id)?;
        self.store.observe_style_attribute(id);
        let mut key = String::new();
        for (index, name) in self
            .store
            .attribute_name_strs(id)
            .map_err(to_napi_error)?
            .enumerate()
        {
            if index > 0 {
                key.push('\0');
            }
            key.push_str(name);
        }
        Ok(JsString(key))
    }

    #[napi]
    pub fn attribute_names(&mut self, element_id: i64) -> Result<Vec<&str>> {
        let id = decode_node_id(element_id)?;
        self.store.observe_style_attribute(id);
        Ok(self
            .store
            .attribute_name_strs(id)
            .map_err(to_napi_error)?
            .collect())
    }

    #[napi]
    pub fn remove_attribute(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> Result<bool> {
        self.store
            .remove_attribute_changed(decode_node_id(element_id)?, name)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn set_text_content(
        &mut self,
        env: Env,
        node_id: i64,
        #[napi(ts_arg_type = "string")] value: StrArg,
    ) -> Result<()> {
        self.reclaim_detached(&env);
        self.store
            .set_text_content(decode_node_id(node_id)?, value)
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn normalize_subtree(&mut self, node_id: i64) -> Result<bool> {
        self.store
            .normalize_subtree(decode_node_id(node_id)?)
            .map_err(to_napi_error)
    }

    #[napi(ts_return_type = "string")]
    pub fn serialize_node(&mut self, node_id: i64) -> Result<JsString> {
        let id = decode_node_id(node_id)?;
        self.store.observe_style_attributes_in(id, true);
        serialize_node(&self.store, id)
            .map(JsString)
            .map_err(to_napi_error)
    }

    #[napi(ts_return_type = "string")]
    pub fn serialize_children(&mut self, node_id: i64) -> Result<JsString> {
        let id = decode_node_id(node_id)?;
        self.store.observe_style_attributes_in(id, false);
        serialize_children(&self.store, id)
            .map(JsString)
            .map_err(to_napi_error)
    }

    /// Records that an inline style write created `element_id`'s `"style"` attribute
    /// before the element reached the store (a pending init applied on insertion), so it
    /// stays after attributes added later until script reads it.
    #[napi]
    pub fn note_style_attribute_unsynced(&mut self, element_id: i64) -> Result<()> {
        self.store
            .note_style_attribute_unsynced(decode_node_id(element_id)?);
        Ok(())
    }

    /// Changes whenever the node's child list or one of its child texts' data changes.
    #[napi]
    pub fn children_stamp(&mut self, node_id: i64) -> Result<f64> {
        let id = decode_node_id(node_id)?;
        self.store.node(id).map_err(to_napi_error)?;
        Ok(self.store.children_stamp(id) as f64)
    }

    #[napi(ts_return_type = "string")]
    pub fn text_content(&self, node_id: i64) -> Result<JsString> {
        text_content(&self.store, decode_node_id(node_id)?)
            .map(JsString)
            .map_err(to_napi_error)
    }
}

impl NativeDocument {
    /// What the insertions that return whether they moved anything return: false when they
    /// didn't, else the radios inserting the children from `first` to `last` unchecks (see
    /// `radios_unchecked_by_insertion`), or true when none.
    pub(super) fn insertion_result(
        &self,
        moved: bool,
        parent: NodeId,
        first: Option<&NodeId>,
        last: Option<&NodeId>,
    ) -> Either<bool, Vec<i64>> {
        let (Some(&first), Some(&last), true) = (first, last, moved) else {
            return Either::A(moved);
        };
        match self.radios_unchecked_by(parent, Some(first), Some(last)) {
            Some(ids) => Either::B(ids),
            None => Either::A(true),
        }
    }

    /// The first and last children of `parent`.
    pub(super) fn child_range(&self, parent: NodeId) -> Result<(Option<NodeId>, Option<NodeId>)> {
        let node = self.store.node(parent).map_err(to_napi_error)?;
        Ok((node.first_child, node.last_child))
    }

    /// See `radios_unchecked_by_insertion`; null without a walk when no element may be checked.
    pub(super) fn radios_unchecked_by(
        &self,
        parent: NodeId,
        first: Option<NodeId>,
        last: Option<NodeId>,
    ) -> Option<Vec<i64>> {
        if !self.store.may_have_checked_elements() {
            return None;
        }
        let ids = stylo::forms::radios_unchecked_by_insertion(&self.store, parent, first, last);
        (!ids.is_empty()).then(|| ids.into_iter().map(encode_node_id).collect())
    }
}
