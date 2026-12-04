//! Selectors and lookups: compiled selectors, `querySelector`, `closest`, ids, names and form controls.

use napi::bindgen_prelude::Result;
use napi_derive::napi;

use crate::napi_helpers::{
    decode_node_id, encode_node_id, invalid_arg_error, to_napi_error, NodeIdBuffer,
};
use crate::query::{self, ParsedSelector, SelectorError, SelectorHandle, SelectorRegistry};
use std::cell::RefCell;

use super::document::NativeDocument;

thread_local! {
    /// Selectors compiled by `compileSelector`. Each JavaScript thread has its own
    /// registry, and every document on that thread shares it.
    static COMPILED_SELECTORS: RefCell<SelectorRegistry> =
        const { RefCell::new(SelectorRegistry::new()) };
}

/// Compiles `selector` for the current thread and returns a handle for
/// `querySelectorCompiled`, `querySelectorAllInto`, `matchesSelectorCompiled`,
/// and `closestCompiled`. Throws for the selectors `querySelector` rejects.
/// The handle stays valid until `releaseSelector`.
#[napi]
pub fn compile_selector(selector: String) -> Result<i64> {
    COMPILED_SELECTORS
        .with(|registry| registry.borrow_mut().compile(&selector))
        .map(|handle| handle.to_raw() as i64)
        .map_err(to_napi_error)
}

/// The specificity of the most specific complex selector in `selector`, per
/// Selectors Level 4, packed as `ids << 20 | classes << 10 | types` so packed
/// values compare as specificities do. Unknown pseudo-classes and
/// pseudo-elements count as such. Returns -1 when `selector` does not parse.
#[napi]
pub fn selector_specificity(selector: String) -> i64 {
    query::selector_specificity(&selector).map_or(-1, i64::from)
}

/// Frees a compiled selector. Returns false when the handle was not live.
#[napi]
pub fn release_selector(handle: i64) -> bool {
    u64::try_from(handle).is_ok_and(|raw| {
        COMPILED_SELECTORS
            .with(|registry| registry.borrow_mut().release(SelectorHandle::from_raw(raw)))
    })
}

/// Runs `run` with a compiled selector, borrowed without allocating.
fn with_compiled_selector<T>(
    handle: i64,
    run: impl FnOnce(&ParsedSelector) -> std::result::Result<T, SelectorError>,
) -> Result<T> {
    COMPILED_SELECTORS.with(|registry| {
        let registry = registry.borrow();
        let parsed = u64::try_from(handle)
            .ok()
            .and_then(|raw| registry.get(SelectorHandle::from_raw(raw)))
            .ok_or_else(|| invalid_arg_error("unknown selector handle"))?;
        run(parsed).map_err(to_napi_error)
    })
}

/// Parallel arrays: `names[i]` is a `name` or `id` attribute of control `node_ids[i]`.
#[napi(object)]
pub struct FormControlNames {
    pub node_ids: Vec<i64>,
    pub names: Vec<String>,
}

/// The forms above an insertion point, nearest first, and the control names the inserted
/// subtrees add to them, as parallel `node_ids` and `names` arrays.
#[napi(object)]
pub struct InsertedFormControlNames {
    pub form_ids: Vec<i64>,
    pub node_ids: Vec<i64>,
    pub names: Vec<String>,
}

#[napi]
impl NativeDocument {
    #[napi]
    pub fn elements_by_id(&self, id: String) -> Vec<i64> {
        self.store
            .elements_by_id(id)
            .into_iter()
            .map(encode_node_id)
            .collect()
    }

    #[napi]
    pub fn element_by_id(&self, root_id: i64, id: String) -> Result<Option<i64>> {
        self.store
            .element_by_id(decode_node_id(root_id)?, id)
            .map(|node| node.map(encode_node_id))
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn elements_by_class_name(&self, root_id: i64, class_names: String) -> Result<Vec<i64>> {
        self.store
            .elements_by_class_name(decode_node_id(root_id)?, class_names)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn elements_by_name(&self, root_id: i64, name: String) -> Result<Vec<i64>> {
        self.store
            .elements_by_name(decode_node_id(root_id)?, name)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn option_element_ids(&self, root_id: i64) -> Result<Vec<i64>> {
        self.store
            .option_element_ids(decode_node_id(root_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    /// The form owner of `control_id` while it has no `form` attribute: the parser's form
    /// owner or the nearest form ancestor; see
    /// `DocumentStore::form_owner_without_form_attribute`.
    #[napi]
    pub fn form_owner_without_form_attribute(&self, control_id: i64) -> Result<Option<i64>> {
        Ok(self
            .store
            .form_owner_without_form_attribute(decode_node_id(control_id)?)
            .map(encode_node_id))
    }

    #[napi]
    pub fn form_control_ids(&self, form_id: i64) -> Result<Vec<i64>> {
        self.store
            .form_control_ids(decode_node_id(form_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn form_control_names(&self, form_id: i64) -> Result<FormControlNames> {
        let (node_ids, names) = self
            .store
            .form_control_names(decode_node_id(form_id)?)
            .map_err(to_napi_error)?
            .into_iter()
            .map(|(node, name)| (encode_node_id(node), name))
            .unzip();
        Ok(FormControlNames { node_ids, names })
    }

    #[napi]
    pub fn inserted_form_control_names(
        &self,
        parent_id: i64,
        root_ids: Vec<i64>,
    ) -> Result<Option<InsertedFormControlNames>> {
        let roots = root_ids
            .into_iter()
            .map(decode_node_id)
            .collect::<Result<Vec<_>>>()?;
        let Some((forms, controls)) = self
            .store
            .inserted_form_control_names(decode_node_id(parent_id)?, &roots)
            .map_err(to_napi_error)?
        else {
            return Ok(None);
        };
        let (node_ids, names) = controls
            .into_iter()
            .map(|(node, name)| (encode_node_id(node), name))
            .unzip();
        Ok(Some(InsertedFormControlNames {
            form_ids: forms.into_iter().map(encode_node_id).collect(),
            node_ids,
            names,
        }))
    }

    #[napi]
    pub fn label_control_id(&self, label_id: i64) -> Result<Option<i64>> {
        self.store
            .label_control_id(decode_node_id(label_id)?)
            .map(|node| node.map(encode_node_id))
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn label_ids_for_control(&self, control_id: i64) -> Result<Vec<i64>> {
        self.store
            .label_ids_for_control(decode_node_id(control_id)?)
            .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
            .map_err(to_napi_error)
    }

    #[napi]
    pub fn matches_selector(&self, element_id: i64, selector: String) -> Result<bool> {
        let element_id = decode_node_id(element_id)?;
        self.with_parsed_selector(selector, |parsed| {
            Ok(query::matches_selector_with_parsed(
                &self.store,
                element_id,
                parsed,
            ))
        })
    }

    #[napi]
    pub fn closest(&self, element_id: i64, selector: String) -> Result<Option<i64>> {
        let element_id = decode_node_id(element_id)?;
        self.with_parsed_selector(selector, |parsed| {
            query::closest_with_parsed(&self.store, element_id, parsed)
                .map(|node| node.map(encode_node_id))
        })
    }

    #[napi]
    pub fn query_selector(&self, root_id: i64, selector: String) -> Result<Option<i64>> {
        let root_id = decode_node_id(root_id)?;
        self.with_parsed_selector(selector, |parsed| {
            query::query_selector_first(&self.store, root_id, parsed)
                .map(|node| node.map(encode_node_id))
        })
    }

    #[napi]
    pub fn query_selector_all(&self, root_id: i64, selector: String) -> Result<Vec<i64>> {
        let root_id = decode_node_id(root_id)?;
        self.with_parsed_selector(selector, |parsed| {
            query::query_selector_all_with_parsed(&self.store, root_id, parsed)
                .map(|nodes| nodes.into_iter().map(encode_node_id).collect())
        })
    }

    #[napi]
    pub fn query_selector_compiled(&self, root_id: i64, selector: i64) -> Result<Option<i64>> {
        let root_id = decode_node_id(root_id)?;
        with_compiled_selector(selector, |parsed| {
            query::query_selector_first(&self.store, root_id, parsed)
        })
        .map(|node| node.map(encode_node_id))
    }

    /// Writes the ids of the root's matching descendants, in tree order, to
    /// `out[offset..offset + capacity]` and returns the number of matches.
    ///
    /// A result larger than `capacity` leaves those slots unspecified; the caller
    /// must not publish them and calls again with at least that many slots.
    /// Nothing outside the range is written, and `out` is not retained.
    #[napi]
    pub fn query_selector_all_into(
        &self,
        root_id: i64,
        selector: i64,
        #[napi(ts_arg_type = "Float64Array")] mut out: NodeIdBuffer,
        offset: u32,
        capacity: u32,
    ) -> Result<u32> {
        let root_id = decode_node_id(root_id)?;
        let slots = out.slots(offset, capacity)?;
        let count = with_compiled_selector(selector, |parsed| {
            query::query_selector_all_into(&self.store, root_id, parsed, slots)
        })?;
        u32::try_from(count).map_err(|_| invalid_arg_error("too many query results"))
    }

    #[napi]
    pub fn matches_selector_compiled(&self, element_id: i64, selector: i64) -> Result<bool> {
        let element_id = decode_node_id(element_id)?;
        with_compiled_selector(selector, |parsed| {
            Ok(query::matches_selector_with_parsed(
                &self.store,
                element_id,
                parsed,
            ))
        })
    }

    #[napi]
    pub fn closest_compiled(&self, element_id: i64, selector: i64) -> Result<Option<i64>> {
        let element_id = decode_node_id(element_id)?;
        with_compiled_selector(selector, |parsed| {
            query::closest_with_parsed(&self.store, element_id, parsed)
        })
        .map(|node| node.map(encode_node_id))
    }

    /// Parses `selector` for one call. Repeated selectors go through `compile_selector`, whose
    /// handles the runtime caches and bounds, so nothing here keeps a parse: a cache keyed by
    /// the string would keep one per distinct selector (`:target` fragments, generated ids)
    /// for the document's life.
    pub(super) fn with_parsed_selector<T>(
        &self,
        selector: String,
        run: impl FnOnce(&query::ParsedSelector) -> std::result::Result<T, SelectorError>,
    ) -> Result<T> {
        let parsed = query::parse_selector_list(&selector).map_err(to_napi_error)?;
        run(&parsed).map_err(to_napi_error)
    }
}
