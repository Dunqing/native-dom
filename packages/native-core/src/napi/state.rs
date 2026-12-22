//! Element state the selectors and forms read: quirks mode, form controls, focus, dialogs, popovers, custom elements.

use napi::bindgen_prelude::Result;
use napi::Env;
use napi_derive::napi;

use crate::document::{self};
use crate::napi_helpers::{decode_node_id, encode_node_id, to_napi_error};
use crate::stylo;

use super::document::NativeDocument;

/// Fixes the browser profile of this process (`"chromium"` or `"firefox"`) for every window
/// and thread in it. Throws when another profile is already fixed, or for an unknown name.
#[napi]
pub fn set_browser_profile(browser: String) -> Result<()> {
    let Some(profile) = crate::BrowserProfile::from_name(&browser) else {
        return Err(napi::Error::new(
            napi::Status::InvalidArg,
            format!("unknown browser profile {browser:?}; expected \"chromium\" or \"firefox\""),
        ));
    };
    crate::set_browser_profile(profile).map_err(|fixed| {
        napi::Error::new(
            napi::Status::GenericFailure,
            format!(
                "this process already emulates {:?}, so a window can't use {:?}: the browser \
                 profile is fixed per process. Run the other browser in a Vitest project or \
                 Jest run of its own.",
                fixed.name(),
                profile.name()
            ),
        )
    })
}

/// Registers the function constraint validation uses for the `pattern` attribute on this
/// thread: `(pattern, value)` returns 0 when `value` matches, 1 when it doesn't, and 2 when
/// the pattern doesn't compile. native-core has no ECMAScript regular expressions, so the
/// runtime evaluates patterns with V8's RegExp; native-core caches each answer.
#[napi(ts_args_type = "evaluator: (pattern: string, value: string) => number")]
pub fn set_pattern_evaluator(
    env: Env,
    evaluator: napi::bindgen_prelude::Function<
        napi::bindgen_prelude::FnArgs<(String, String)>,
        u32,
    >,
) -> Result<()> {
    stylo::forms::set_pattern_evaluator(env, evaluator)
}

#[napi]
impl NativeDocument {
    #[napi]
    pub fn is_quirks_mode(&self) -> bool {
        self.store.quirks_mode
    }

    #[napi]
    pub fn set_quirks_mode(&mut self, quirks: bool) {
        self.store.quirks_mode = quirks;
    }

    /// Turns scripting off for a document without a browsing context, such as
    /// `createHTMLDocument()`'s: later fragment parses read `<noscript>` contents as
    /// markup, and the serializer escapes its text.
    #[napi]
    pub fn disable_scripting(&mut self) {
        self.store.scripting = false;
    }

    /// Lets later whole-document parses attach declarative shadow roots without scripting,
    /// as `Document.parseHTMLUnsafe()`'s document does.
    #[napi]
    pub fn allow_declarative_shadow_roots(&mut self) {
        self.store.allows_declarative_shadow_roots = true;
    }

    #[napi]
    pub fn is_scripting_enabled(&self) -> bool {
        self.store.scripting
    }

    /// Sets the document's pragma-set default language, which `:lang()` matches
    /// for elements without a `lang` attribute.
    #[napi]
    pub fn set_content_language(&mut self, language: String) {
        self.store.content_language = Some(language);
    }

    /// Sets the page's color scheme from the contents of the document's
    /// `<meta name=color-scheme>` elements in tree order (the first that parses
    /// applies), and returns whether it changed.
    #[napi]
    pub fn set_page_color_scheme(&mut self, contents: Vec<String>) -> bool {
        let dark = stylo::page_color_scheme_is_dark(&contents);
        if dark == self.store.page_color_scheme_dark {
            return false;
        }
        self.store.page_color_scheme_dark = dark;
        if let Some(engine) = self.stylo.as_mut() {
            engine.set_page_color_scheme(&self.store, dark);
        }
        true
    }

    #[napi]
    pub fn set_html_document(&mut self, is_html: bool) {
        self.store.is_html_document = is_html;
    }

    #[napi]
    pub fn set_selector_form_state(
        &mut self,
        element_id: i64,
        no_selected_option: bool,
        checked: Option<bool>,
        selected: Option<bool>,
    ) -> Result<bool> {
        self.store
            .set_selector_form_state(
                decode_node_id(element_id)?,
                document::SelectorFormState {
                    checked,
                    selected,
                    no_selected_option,
                },
            )
            .map_err(to_napi_error)
    }

    /// Mirrors an element's runtime-only state for selector matching and validation:
    /// a form control's current value when dirty, and `flags`: 1 `indeterminate`,
    /// 2 a custom validity message or a flag set through `ElementInternals.setValidity()`,
    /// 4 the user edited the value, 8 a media element is playing, 16 an unconvertible edit.
    #[napi]
    pub fn set_control_state(
        &mut self,
        element_id: i64,
        value: Option<String>,
        flags: u32,
    ) -> Result<bool> {
        self.store
            .set_control_state(
                decode_node_id(element_id)?,
                document::ControlState {
                    value,
                    indeterminate: flags & 1 != 0,
                    custom_error: flags & 2 != 0,
                    edited: flags & 4 != 0,
                    playing: flags & 8 != 0,
                    bad_input: flags & 16 != 0,
                },
            )
            .map_err(to_napi_error)
    }

    /// Mirrors the natural size, in CSS pixels, of the image the `<img>` or
    /// `<input type=image>` `element_id` has available, which layout sizes it by: a width
    /// and a height, either of which an SVG image may lack, and an SVG's natural ratio
    /// (its viewBox's). Returns whether it changed.
    #[napi]
    pub fn set_image_natural_size(
        &mut self,
        element_id: i64,
        width: Option<f64>,
        height: Option<f64>,
        ratio: Option<f64>,
    ) -> Result<bool> {
        // Chromium's LayoutUnit holds 1/64 px to 33,554,431 px: a smaller dimension is 0
        // and a larger one (an SVG header with a 40-digit width) is the maximum, which
        // keeps the ratios layout scales by under 2^31 rather than infinite.
        let dimension = |v: f64| {
            (v.is_finite() && v >= 0.0).then(|| {
                if v < 1.0 / 64.0 {
                    0.0
                } else {
                    v.min(33_554_431.0) as f32
                }
            })
        };
        let size = crate::document::NaturalSize {
            width: width.and_then(dimension),
            height: height.and_then(dimension),
            ratio: ratio
                .filter(|r| r.is_finite() && *r > 0.0)
                .map(|r| r.clamp(1.0 / 64.0 / 33_554_431.0, 33_554_431.0 * 64.0) as f32),
        };
        self.store
            .set_image_natural_size(decode_node_id(element_id)?, Some(size))
            .map_err(to_napi_error)
    }

    /// Clears the natural size of the element `element_id`, which has no image available.
    /// Returns whether it had one.
    #[napi]
    pub fn clear_image_natural_size(&mut self, element_id: i64) -> Result<bool> {
        self.store
            .set_image_natural_size(decode_node_id(element_id)?, None)
            .map_err(to_napi_error)
    }

    /// An HTML form control's ValidityState as flags: 1 valueMissing, 2 typeMismatch,
    /// 8 tooLong, 16 tooShort, 32 rangeUnderflow, 64 rangeOverflow,
    /// 4 patternMismatch, 128 stepMismatch, 256 badInput, 512 customError. The same check `:valid` and
    /// `:invalid` use. Also 65536 when the element is barred from constraint validation
    /// (`willValidate` false), whether or not it is a control.
    #[napi]
    pub fn validity_flags(&self, element_id: i64) -> Result<u32> {
        let id = decode_node_id(element_id)?;
        self.store.node(id).map_err(to_napi_error)?;
        Ok(stylo::forms::validity(&self.store, id)
            | if stylo::forms::will_validate(&self.store, id) {
                0
            } else {
                stylo::forms::BARRED_FROM_VALIDATION
            })
    }

    /// Records the document fragment `root_id` as the shadow root of `host_id`.
    #[napi]
    pub fn attach_shadow_root(&mut self, host_id: i64, root_id: i64) -> Result<()> {
        let host = decode_node_id(host_id)?;
        let root = decode_node_id(root_id)?;
        self.store
            .attach_shadow_root(host, root)
            .map_err(to_napi_error)
    }

    /// Records that the shadow root `root_id` assigns its slots manually.
    #[napi]
    pub fn set_manual_slot_assignment(&mut self, root_id: i64) -> Result<()> {
        let root = decode_node_id(root_id)?;
        self.store.node(root).map_err(to_napi_error)?;
        self.store.set_manual_slot_assignment(root);
        Ok(())
    }

    /// Takes the signal slots list (`slotchange`) as kind and id pairs, or `null` when it is
    /// empty: kind 0 and a slot to signal; kind 1 and a slot, of a shadow tree with manual
    /// assignment, whose children changed (signaled if its assigned nodes are empty); kind 2
    /// and a child inserted into or removed from a host whose shadow root, in the next
    /// pair, assigns manually; kind 3 and a slot inserted into or removed from the tree of
    /// such a shadow root, in the next pair.
    #[napi]
    pub fn take_slot_changes(&mut self) -> Option<Vec<i64>> {
        let changes = self.store.take_slot_changes();
        if changes.is_empty() {
            return None;
        }
        let mut result = Vec::with_capacity(changes.len() * 2);
        for (kind, id) in changes {
            result.push(i64::from(kind));
            result.push(encode_node_id(id));
        }
        Some(result)
    }

    /// The shadow roots the parser attached since the last call (declarative shadow DOM),
    /// as host, root and flags triples: closed 1, clonable 2, serializable 4,
    /// delegatesFocus 8, manual slot assignment 16. Empty for most documents.
    #[napi]
    pub fn take_declarative_shadow_roots(&mut self) -> Vec<i64> {
        let roots = self.store.take_declarative_shadow_roots();
        let mut result = Vec::with_capacity(roots.len() * 3);
        for (host, root, flags) in roots {
            result.push(encode_node_id(host));
            result.push(encode_node_id(root));
            result.push(i64::from(flags));
        }
        result
    }

    /// Whether the focused element matches `:focus-visible`.
    #[napi]
    pub fn set_selector_focus_visible(&mut self, visible: bool) {
        self.store.set_selector_focus_visible(visible);
    }

    /// Sets or clears a dialog's "is modal" flag (`showModal()`, `close()`),
    /// which `:modal` matches.
    #[napi]
    pub fn set_dialog_modal(&mut self, node_id: i64, modal: bool) -> Result<()> {
        self.store.set_dialog_modal(decode_node_id(node_id)?, modal);
        Ok(())
    }

    /// Whether a dialog's "is modal" flag is set. Removing it from the
    /// document clears the flag; as Chromium, removing its open attribute
    /// doesn't.
    #[napi]
    pub fn is_dialog_modal(&self, node_id: i64) -> Result<bool> {
        Ok(self.store.is_modal(decode_node_id(node_id)?))
    }

    /// Sets or clears a popover's showing state (`showPopover()`,
    /// `hidePopover()`), which `:popover-open` matches.
    #[napi]
    pub fn set_popover_open(&mut self, node_id: i64, open: bool) -> Result<()> {
        self.store.set_popover_open(decode_node_id(node_id)?, open);
        Ok(())
    }

    /// Whether a popover is showing. Removing it from the document hides it,
    /// and the auto popovers above it.
    #[napi]
    pub fn is_popover_open(&self, node_id: i64) -> Result<bool> {
        Ok(self.store.is_popover_open(decode_node_id(node_id)?))
    }

    /// The top layer, bottom first, as node ids, each negated when the entry
    /// is a modal dialog (positive for a showing popover). Empty in a document
    /// that never showed either.
    #[napi]
    pub fn top_layer(&self) -> Vec<i64> {
        self.store
            .top_layer
            .iter()
            .map(|entry| {
                let id = encode_node_id(entry.id);
                if entry.modal {
                    -id
                } else {
                    id
                }
            })
            .collect()
    }

    /// The elements of the inclusive subtrees of `root_ids` that sequential focus
    /// navigation looks at, in tree order (see `DocumentStore::focus_scope_candidates`):
    /// one call instead of a walk over every element.
    #[napi]
    pub fn focus_scope_candidates(&mut self, root_ids: Vec<i64>, version: f64) -> Result<Vec<i64>> {
        let roots = root_ids
            .into_iter()
            .map(decode_node_id)
            .collect::<Result<Vec<_>>>()?;
        let mut out = Vec::new();
        self.flush_rendering(version, false);
        if let Some(engine) = self.stylo.as_ref() {
            self.store
                .focus_scope_candidates(&roots, |id| engine.scrolls_by_user(id), &mut out);
            return Ok(out.into_iter().map(encode_node_id).collect());
        }
        let _ = version;
        self.store
            .focus_scope_candidates(&roots, |_| false, &mut out);
        Ok(out.into_iter().map(encode_node_id).collect())
    }

    /// The focused node and the shadow hosts through which focus is retargeted.
    #[napi]
    pub fn set_selector_focus(&mut self, ids: Vec<i64>) -> Result<()> {
        let focus = ids.into_iter().map(decode_node_id).collect::<Result<_>>()?;
        self.store.set_selector_focus(focus);
        Ok(())
    }

    /// The elements `:active` matches: the active chain the runtime computed.
    #[napi]
    pub fn set_selector_active(&mut self, ids: Vec<i64>) -> Result<()> {
        let active = ids.into_iter().map(decode_node_id).collect::<Result<_>>()?;
        self.store.set_selector_active(active);
        Ok(())
    }

    /// The hover chain, shared by DOM selectors and computed styles.
    #[napi]
    pub fn set_selector_hover(&mut self, ids: Vec<i64>) -> Result<()> {
        let hover = ids.into_iter().map(decode_node_id).collect::<Result<_>>()?;
        self.store.set_selector_hover(hover);
        Ok(())
    }

    /// Sets the is value of a customized built-in element, which serialization
    /// writes as an `is` attribute when the element has none.
    #[napi]
    pub fn set_is_value(&mut self, node_id: i64, value: String) -> Result<()> {
        let id = decode_node_id(node_id)?;
        self.store.set_is_value(id, value);
        Ok(())
    }

    /// Records a custom element name defined in this document's registry, and
    /// whether its definition is form-associated (`:disabled`/`:enabled` apply).
    /// Elements created with it afterwards match `:defined`.
    #[napi]
    pub fn define_custom_element(&mut self, name: String, form_associated: Option<bool>) {
        self.store
            .define_custom_element(name, form_associated.unwrap_or(false));
    }

    /// Records that the element's custom element constructor threw, so
    /// `:defined` does not match it. Returns whether that changed.
    #[napi]
    pub fn set_custom_element_failed(&mut self, node_id: i64) -> Result<bool> {
        let id = decode_node_id(node_id)?;
        Ok(self.store.set_custom_element_failed(id))
    }

    /// Whether the node is inside a template element's contents, where
    /// custom elements are never upgraded.
    #[napi]
    pub fn is_in_template_contents(&self, node_id: i64) -> Result<bool> {
        Ok(self.store.is_in_template_contents(decode_node_id(node_id)?))
    }

    /// Mirrors the element's custom states (`ElementInternals.states`),
    /// which `:state()` matches.
    #[napi]
    pub fn set_custom_states(&mut self, node_id: i64, states: Vec<String>) -> Result<()> {
        let id = decode_node_id(node_id)?;
        self.store.set_custom_states(id, states);
        Ok(())
    }

    /// Records that the element's `xml:lang` attribute was set in the XML
    /// namespace (`setAttributeNS`), so `:lang()` reads it in an HTML document.
    #[napi]
    pub fn set_xml_lang_namespaced(&mut self, node_id: i64) -> Result<()> {
        self.store.set_xml_lang_namespaced(decode_node_id(node_id)?);
        Ok(())
    }

    /// Records that a custom element constructor ran for the element, so
    /// `:defined` matches it. Returns whether that changed.
    #[napi]
    pub fn set_custom_element_defined(&mut self, node_id: i64) -> Result<bool> {
        let id = decode_node_id(node_id)?;
        Ok(self.store.set_custom_element_defined(id))
    }

    /// `document.designMode`: whether it is "on".
    #[napi]
    pub fn set_design_mode(&mut self, on: bool) {
        self.store.set_design_mode(on);
    }

    /// The element `:target` matches, or null when the URL fragment indicates none.
    #[napi]
    pub fn set_selector_target(&mut self, id: Option<i64>) -> Result<()> {
        let target = id.map(decode_node_id).transpose()?;
        self.store.set_selector_target(target);
        Ok(())
    }
}
