//! The CSSOM classes: `StyloStyleSheet` and `StyloDeclarations`.

use napi_derive::napi;

use crate::napi_helpers::{decode_node_id, to_napi_error, StrArg};
use crate::stylo;
use crate::NativeDocument;

/// A CSSOM stylesheet held as a Stylo stylesheet. Rules are addressed by index path; see
/// `stylo::sheets`.
#[napi]
pub struct StyloStyleSheet {
    pub(super) inner: stylo::sheets::CssomSheet,
}

fn mutate_code(error: stylo::sheets::MutateError) -> i32 {
    match error {
        stylo::sheets::MutateError::Syntax => -1,
        stylo::sheets::MutateError::IndexSize => -2,
        stylo::sheets::MutateError::HierarchyRequest => -3,
        stylo::sheets::MutateError::InvalidState => -4,
    }
}

#[napi]
impl StyloStyleSheet {
    #[napi(constructor)]
    pub fn new(css: String) -> Self {
        Self {
            inner: stylo::sheets::CssomSheet::new(&css),
        }
    }

    #[napi]
    pub fn replace(&mut self, css: String) {
        self.inner.replace(&css);
    }

    /// `[href, mediaText, layerName, supportsText, "1" or "0"]` of the @import rule at
    /// `path` (the last says whether its supports condition holds), with null for a
    /// missing layer or supports condition; null when it is no @import rule.
    #[napi]
    pub fn import_info(&self, path: Vec<u32>) -> Option<Vec<Option<String>>> {
        let info = self.inner.import_info(&path)?;
        let applies = if info.applies { "1" } else { "0" }.to_owned();
        Some(vec![
            Some(info.href),
            Some(info.media),
            info.layer,
            info.supports,
            Some(applies),
        ])
    }

    #[napi]
    pub fn set_import_media(&mut self, path: Vec<u32>, text: String) -> bool {
        self.inner.set_import_media(&path, &text)
    }

    /// Sets the media list of the @media rule at `path`; false for another rule.
    #[napi]
    pub fn set_media_text(&mut self, path: Vec<u32>, text: String) -> bool {
        self.inner.set_media_text(&path, &text)
    }

    /// Sets the name of the @keyframes rule at `path`; false for another rule.
    #[napi]
    pub fn set_keyframes_name(&mut self, path: Vec<u32>, name: String) -> bool {
        self.inner.set_keyframes_name(&path, &name)
    }

    /// Sets the keyText of the keyframe at `path`; false when it doesn't parse.
    #[napi]
    pub fn set_key_text(&mut self, path: Vec<u32>, text: String) -> bool {
        self.inner.set_key_text(&path, &text)
    }

    /// The sheet of the @import rule at `path`, which the importing sheet cascades.
    #[napi]
    pub fn import_sheet(&self, path: Vec<u32>) -> Option<StyloStyleSheet> {
        Some(StyloStyleSheet {
            inner: self.inner.import_sheet(&path)?,
        })
    }

    /// The number of rules under `path` (top-level rules for `[]`), or -1.
    #[napi]
    pub fn rule_count(&self, path: Vec<u32>) -> i32 {
        self.inner.rule_count(&path)
    }

    #[napi]
    pub fn rule_kind(&self, path: Vec<u32>) -> String {
        self.inner.rule_kind(&path).to_owned()
    }

    /// `[kind, prelude, child rule count]` for the rule at `path`, in one call.
    #[napi]
    pub fn rule_info(&self, path: Vec<u32>) -> Vec<String> {
        vec![
            self.inner.rule_kind(&path).to_owned(),
            self.inner.rule_prelude(&path),
            self.inner.rule_count(&path).to_string(),
        ]
    }

    #[napi]
    pub fn rule_css_text(&self, path: Vec<u32>) -> String {
        self.inner.rule_css_text(&path)
    }

    #[napi]
    pub fn rule_prelude(&self, path: Vec<u32>) -> String {
        self.inner.rule_prelude(&path)
    }

    #[napi]
    pub fn set_selector_text(&mut self, path: Vec<u32>, text: String) -> bool {
        self.inner.set_selector_text(&path, &text)
    }

    /// The inserted rule's index, or -1 (SyntaxError), -2 (IndexSizeError), -3
    /// (HierarchyRequestError) or -4 (InvalidStateError).
    #[napi]
    pub fn insert_rule(&mut self, path: Vec<u32>, index: u32, text: String) -> i32 {
        match self.inner.insert_rule(&path, index, &text) {
            Ok(index) => index as i32,
            Err(error) => mutate_code(error),
        }
    }

    /// 0, or an error code as for `insert_rule`.
    #[napi]
    pub fn delete_rule(&mut self, path: Vec<u32>, index: u32) -> i32 {
        match self.inner.delete_rule(&path, index) {
            Ok(()) => 0,
            Err(error) => mutate_code(error),
        }
    }

    #[napi]
    pub fn append_keyframe(&mut self, path: Vec<u32>, text: String) -> bool {
        self.inner.append_keyframe(&path, &text)
    }

    #[napi]
    pub fn find_keyframe(&self, path: Vec<u32>, key: String) -> i32 {
        self.inner.find_keyframe(&path, &key)
    }

    #[napi]
    pub fn delete_keyframe(&mut self, path: Vec<u32>, index: u32) -> bool {
        self.inner.delete_keyframe(&path, index)
    }

    /// The declarations of the style rule or keyframe at `path`, shared with the sheet.
    #[napi]
    pub fn rule_style(&self, path: Vec<u32>) -> Option<StyloDeclarations> {
        self.inner
            .rule_block(&path)
            .map(|(block, style_rule)| StyloDeclarations {
                inner: stylo::declarations::Declarations::shared(
                    block,
                    self.inner.state().clone(),
                    style_rule,
                ),
            })
    }
}

/// A CSSOM declaration block (an inline style or a style rule's declarations) parsed and
/// serialized by Stylo.
#[napi]
pub struct StyloDeclarations {
    inner: stylo::declarations::Declarations,
}

#[napi]
impl StyloDeclarations {
    #[napi(constructor)]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Self {
        Self {
            inner: stylo::declarations::Declarations::new(),
        }
    }

    #[napi]
    pub fn set_css_text(&mut self, css: String) {
        self.inner.set_css_text(&css);
    }

    #[napi]
    pub fn css_text(&self) -> String {
        self.inner.css_text()
    }

    #[napi]
    pub fn get_property_value(&self, name: String) -> String {
        self.inner.property_value(&name)
    }

    #[napi]
    pub fn get_property_priority(&self, name: String) -> String {
        self.inner.property_priority(&name).to_owned()
    }

    /// Sets a non-empty value: -1 when the property or value is invalid, 0 when nothing
    /// changed, 1 when the declarations changed.
    #[napi]
    pub fn set_property(&mut self, name: String, value: String, important: bool) -> i32 {
        match self.inner.set_property(&name, &value, important) {
            stylo::declarations::SetResult::Invalid => -1,
            stylo::declarations::SetResult::Unchanged => 0,
            stylo::declarations::SetResult::Changed => 1,
        }
    }

    #[napi]
    pub fn remove_property(&mut self, name: String) -> String {
        self.inner.remove_property(&name)
    }

    /// `set_property` and, when the declarations changed, their new `css_text`, in one
    /// call for an inline style write: null when the value is invalid or changed nothing.
    #[napi]
    pub fn set_property_css_text(
        &mut self,
        #[napi(ts_arg_type = "string")] name: StrArg,
        #[napi(ts_arg_type = "string")] value: StrArg,
        important: bool,
    ) -> Option<String> {
        match self.inner.set_property(&name, &value, important) {
            stylo::declarations::SetResult::Changed => Some(self.inner.css_text()),
            _ => None,
        }
    }

    /// `set_property` directly onto an element's `"style"` attribute in `document`, avoiding
    /// a `css_text` JS string round-trip and a second N-API `setAttribute` call on the common
    /// inline-style fast path. Returns 0 when invalid/unchanged, 1 when written (document does
    /// not animate), 2 when written and the document may animate.
    #[napi]
    pub fn set_property_on_element(
        &mut self,
        document: &mut NativeDocument,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
        #[napi(ts_arg_type = "string")] value: StrArg,
        important: bool,
    ) -> napi::Result<u32> {
        let id = decode_node_id(element_id)?;
        match self.inner.set_property(&name, &value, important) {
            stylo::declarations::SetResult::Changed => {
                let css_text = self.inner.css_text();
                let created = document
                    .store
                    .attribute(id, "style")
                    .map_err(to_napi_error)?
                    .is_none();
                document
                    .store
                    .set_attribute(id, "style", &css_text)
                    .map_err(to_napi_error)?;
                if created {
                    document.store.note_style_attribute_unsynced(id);
                }
                Ok(if document.store.may_animate() { 2 } else { 1 })
            }
            _ => Ok(0),
        }
    }

    /// `set_property` with deferred `"style"` `css_text` serialization: updates the
    /// declaration block and marks the element's `"style"` attribute dirty in `document`
    /// with conservative `LinkMirror` flags, avoiding O(K^2) serialization across sequential
    /// inline style writes. Call `sync_style_attribute` before reading the `"style"` attribute
    /// or flushing Stylo.
    #[napi]
    pub fn set_property_deferred(
        &mut self,
        document: &mut NativeDocument,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
        #[napi(ts_arg_type = "string")] value: StrArg,
        important: bool,
    ) -> napi::Result<u32> {
        let id = decode_node_id(element_id)?;
        match self.inner.set_property(&name, &value, important) {
            stylo::declarations::SetResult::Changed => {
                let may_animate = document
                    .store
                    .note_deferred_style_property(id, &name, &value)
                    .map_err(to_napi_error)?;
                Ok(if may_animate { 2 } else { 1 })
            }
            _ => Ok(0),
        }
    }

    /// `remove_property` with deferred `"style"` `css_text` serialization: returns `None`
    /// when nothing was removed, or `Some(previous)` when removed and marked dirty in `document`.
    #[napi]
    pub fn remove_property_deferred(
        &mut self,
        document: &mut NativeDocument,
        element_id: i64,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> napi::Result<Option<String>> {
        let id = decode_node_id(element_id)?;
        let length = self.inner.length();
        let previous = self.inner.remove_property(&name);
        if self.inner.length() == length {
            return Ok(None);
        }
        document
            .store
            .note_deferred_style_property(id, &name, "")
            .map_err(to_napi_error)?;
        Ok(Some(previous))
    }

    /// `remove_property` without serializing `css_text` (for deferred/isolated elements):
    /// returns `None` when nothing was removed, else `Some(previous)`.
    #[napi]
    pub fn remove_property_if_present(
        &mut self,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> Option<String> {
        let length = self.inner.length();
        let previous = self.inner.remove_property(&name);
        if self.inner.length() == length {
            None
        } else {
            Some(previous)
        }
    }

    /// Serializes this declaration block once in Rust and writes it into `element_id`'s
    /// `"style"` attribute slot without crossing N-API with a JS string.
    #[napi]
    pub fn sync_style_attribute(
        &self,
        document: &mut NativeDocument,
        element_id: i64,
    ) -> napi::Result<()> {
        let id = decode_node_id(element_id)?;
        let css_text = self.inner.css_text();
        document
            .store
            .sync_deferred_style_attribute(id, &css_text)
            .map_err(to_napi_error)?;
        // The style engine takes this block instead of parsing the text again.
        document
            .store
            .parsed_inline_styles
            .offer(id, css_text, || self.inner.to_block());
        Ok(())
    }

    /// `set_attribute(element_id, "style", css_text)` with this block's text serialized in
    /// Rust, for an element whose inline style was written while it was detached and that
    /// is being inserted. The style engine's next sync of the element takes a copy of the
    /// block instead of parsing the text again (`ParsedInlineStyles`). Before this
    /// (1cef0d0), the runtime read `cssText` into a JS string and passed it back to
    /// `set_attribute`, and the engine parsed it again: 0.57 s of tldraw-ui's 17.62 s
    /// (t729).
    #[napi]
    pub fn write_style_attribute(
        &self,
        document: &mut NativeDocument,
        element_id: i64,
    ) -> napi::Result<()> {
        let id = decode_node_id(element_id)?;
        let css_text = self.inner.css_text();
        document
            .store
            .set_attribute(id, "style", &css_text)
            .map_err(to_napi_error)?;
        document
            .store
            .parsed_inline_styles
            .offer(id, css_text, || self.inner.to_block());
        Ok(())
    }

    /// `remove_property` in one call for an inline style: `[removed value]` when nothing
    /// was removed, else `[removed value, new css_text]`.
    #[napi]
    pub fn remove_property_css_text(
        &mut self,
        #[napi(ts_arg_type = "string")] name: StrArg,
    ) -> Vec<String> {
        let length = self.inner.length();
        let previous = self.inner.remove_property(&name);
        if self.inner.length() == length {
            vec![previous]
        } else {
            vec![previous, self.inner.css_text()]
        }
    }

    #[napi]
    pub fn length(&self) -> u32 {
        self.inner.length() as u32
    }

    #[napi]
    pub fn item(&self, index: u32) -> String {
        self.inner.item(index as usize)
    }
}
