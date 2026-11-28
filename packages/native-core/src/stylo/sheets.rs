//! CSSOM stylesheets held as Stylo stylesheets, which the style engine cascades directly.
//!
//! The runtime's CSSStyleSheet, CSSRule and CSSRuleList objects read and edit these:
//! rules are addressed by their index path from the sheet's rule list (through grouping
//! rules, and into a @keyframes rule's keyframes), and `rule.style` shares the rule's
//! declaration block. Edits happen in place, so the engine only has to rebuild its
//! cascade data instead of reparsing text.

use selectors::matching::QuirksMode;
use style::media_queries::MediaList;
use style::properties::{PropertyDeclaration, PropertyDeclarationBlock};
use style::selector_parser::SelectorParser;
use style::servo_arc::Arc;
use style::shared_lock::{Locked, SharedRwLock, SharedRwLockReadGuard, ToCssWithGuard};
use style::stylesheets::keyframes_rule::Keyframe;
use style::stylesheets::{
    AllowImportRules, CssRule, CssRuleType, CssRuleTypes, CssRules, Origin, RulesMutateError,
    Stylesheet, StylesheetContents, UrlExtraData,
};
use style_traits::{CssStringWriter, ToCss};

use super::declarations::normalize_font_families;
use super::{carry_svg_pointer_events, url_data, POINTER_EVENTS_CARRIER};

thread_local! {
    static LOCK: SharedRwLock = SharedRwLock::new();
}

/// The lock of every CSSOM stylesheet and style engine on this thread; Stylo requires
/// one lock for all the author sheets a stylist cascades.
pub fn lock() -> SharedRwLock {
    super::init_prefs();
    LOCK.with(Clone::clone)
}

/// A rule an index path names.
enum RuleRef {
    Rule(CssRule),
    Keyframe(Arc<Locked<Keyframe>>),
}

/// The child rule list of `rule`, if it has one.
fn child_rules(rule: &CssRule, guard: &SharedRwLockReadGuard) -> Option<Arc<Locked<CssRules>>> {
    Some(match rule {
        CssRule::Media(r) => r.rules.clone(),
        CssRule::Supports(r) => r.rules.clone(),
        CssRule::Container(r) => r.rules.clone(),
        CssRule::LayerBlock(r) => r.rules.clone(),
        CssRule::Scope(r) => r.rules.clone(),
        CssRule::StartingStyle(r) => r.rules.clone(),
        CssRule::Document(r) => r.rules.clone(),
        CssRule::Style(r) => r.read_with(guard).rules.clone()?,
        CssRule::Page(r) => r.read_with(guard).rules.clone(),
        _ => return None,
    })
}

/// The CSSOM kind of a rule, as the runtime names its rule classes.
fn rule_kind(rule: &CssRule) -> &'static str {
    match rule {
        CssRule::Style(_) => "style",
        CssRule::Namespace(_) => "namespace",
        CssRule::Import(_) => "import",
        CssRule::Media(_) => "media",
        CssRule::CustomMedia(_) => "custom-media",
        CssRule::Container(_) => "container",
        CssRule::FontFace(_) => "font-face",
        CssRule::FontFeatureValues(_) => "font-feature-values",
        CssRule::FontPaletteValues(_) => "font-palette-values",
        CssRule::CounterStyle(_) => "counter-style",
        CssRule::Keyframes(_) => "keyframes",
        CssRule::Margin(_) => "margin",
        CssRule::Supports(_) => "supports",
        CssRule::Page(_) => "page",
        CssRule::Property(_) => "property",
        CssRule::Document(_) => "document",
        CssRule::LayerBlock(_) => "layer-block",
        CssRule::LayerStatement(_) => "layer-statement",
        CssRule::Scope(_) => "scope",
        CssRule::StartingStyle(_) => "starting-style",
        CssRule::AppearanceBase(_) => "appearance-base",
        CssRule::PositionTry(_) => "position-try",
        CssRule::NestedDeclarations(_) => "nested-declarations",
        CssRule::ViewTransition(_) => "view-transition",
    }
}

/// Removes the pointer-events carrier `carry_svg_pointer_events` adds, restoring the
/// SVG keyword it carries.
pub(super) fn uncarry_svg_pointer_events(css: String) -> String {
    if !css.contains(POINTER_EVENTS_CARRIER) {
        return css;
    }
    let marker = format!(" {POINTER_EVENTS_CARRIER}: ");
    let mut out = css;
    while let Some(at) = out.find(&marker) {
        let value_start = at + marker.len();
        let Some(len) = out[value_start..].find(';') else {
            break;
        };
        let value = out[value_start..value_start + len].to_owned();
        out.replace_range(at..value_start + len + 1, "");
        let keyword = value.trim_end_matches(" !important").to_owned();
        if !matches!(
            keyword.as_str(),
            "auto" | "none" | "inherit" | "initial" | "unset" | "revert" | "revert-layer"
        ) {
            if let Some(declared) = out[..at].rfind("pointer-events: auto") {
                let start = declared + "pointer-events: ".len();
                out.replace_range(start..start + "auto".len(), &keyword);
            }
        }
    }
    out
}

/// Rewrites font family names in `block` to Chromium's syntax.
fn normalize_block_fonts(block: &Arc<Locked<PropertyDeclarationBlock>>, lock: &SharedRwLock) {
    let needs = {
        let guard = lock.read();
        block
            .read_with(&guard)
            .declarations()
            .iter()
            .any(|declaration| {
                let mut copy = declaration.clone();
                normalize_font_families(&mut copy);
                copy != *declaration
            })
    };
    if !needs {
        return;
    }
    let mut guard = lock.write();
    let pdb = block.write_with(&mut guard);
    let mut normalized = PropertyDeclarationBlock::new();
    for (declaration, importance) in pdb.declaration_importance_iter() {
        let mut declaration: PropertyDeclaration = declaration.clone();
        normalize_font_families(&mut declaration);
        normalized.push(declaration, importance);
    }
    *pdb = normalized;
}

/// Normalizes font family syntax in every declaration block under `rules`.
fn normalize_rule_fonts(rules: &[CssRule], lock: &SharedRwLock) {
    let mut blocks = Vec::new();
    let mut lists = Vec::new();
    {
        let guard = lock.read();
        let mut stack: Vec<CssRule> = rules.to_vec();
        while let Some(rule) = stack.pop() {
            match &rule {
                CssRule::Style(r) => blocks.push(r.read_with(&guard).block.clone()),
                CssRule::Keyframes(r) => {
                    for keyframe in &r.read_with(&guard).keyframes {
                        blocks.push(keyframe.read_with(&guard).block.clone());
                    }
                }
                _ => {}
            }
            if let Some(children) = child_rules(&rule, &guard) {
                lists.push(children);
            }
            for list in lists.drain(..) {
                stack.extend(list.read_with(&guard).0.iter().cloned());
            }
        }
    }
    for block in blocks {
        normalize_block_fonts(&block, lock);
    }
}

/// Text rules were parsed from, indexed to turn cssparser's source locations into byte
/// offsets without rescanning it for every rule.
pub(super) struct SourceText {
    text: Box<str>,
    /// The byte offset where each line starts.
    line_starts: Vec<usize>,
    /// Whether the text is ASCII, so a UTF-16 column is a byte count.
    ascii: bool,
}

impl SourceText {
    fn new(text: &str) -> Self {
        let bytes = text.as_bytes();
        let mut line_starts = vec![0];
        let mut index = 0;
        while index < bytes.len() {
            match bytes[index] {
                b'\r' if bytes.get(index + 1) == Some(&b'\n') => {
                    index += 2;
                    line_starts.push(index);
                    continue;
                }
                b'\n' | b'\r' | b'\x0c' => line_starts.push(index + 1),
                _ => {}
            }
            index += 1;
        }
        Self {
            text: text.into(),
            line_starts,
            ascii: text.is_ascii(),
        }
    }

    /// The byte offset of `location`: a 0-based line and a 1-based column in UTF-16 code
    /// units, as cssparser reports them.
    fn byte_offset(&self, location: cssparser::SourceLocation) -> Option<usize> {
        let start = *self.line_starts.get(location.line as usize)?;
        let column = location.column.checked_sub(1)? as usize;
        if self.ascii {
            return (start + column <= self.text.len()).then_some(start + column);
        }
        let mut units = 0;
        for (index, character) in self.text[start..].char_indices() {
            if units >= column {
                return Some(start + index);
            }
            units += character.len_utf16();
        }
        (units >= column).then_some(self.text.len())
    }
}

/// The text inside the first `{}` block at or after `offset` in `text`.
fn block_body(text: &str, offset: usize) -> Option<&str> {
    let mut parser = cssparser::Parser::new(text.get(offset..)?);
    loop {
        if matches!(parser.next().ok()?, cssparser::Token::CurlyBracketBlock) {
            return parser
                .parse_nested_block(|block| {
                    let start = block.position();
                    while block.next_including_whitespace_and_comments().is_ok() {}
                    Ok::<&str, cssparser::ParseError<()>>(block.slice_from(start))
                })
                .ok();
        }
    }
}

/// The style rules under `rules` (as pointers to their locks), for the source registry.
fn style_rules(rules: &[CssRule], guard: &SharedRwLockReadGuard) -> Vec<usize> {
    let mut out = Vec::new();
    let mut stack: Vec<CssRule> = rules.to_vec();
    while let Some(rule) = stack.pop() {
        if let CssRule::Style(r) = &rule {
            out.push(r.heap_ptr() as usize);
        }
        if let Some(children) = child_rules(&rule, guard) {
            stack.extend(children.read_with(guard).0.iter().cloned());
        }
    }
    out
}

fn parse_contents(
    carried: &str,
    url: UrlExtraData,
    lock: &SharedRwLock,
) -> Arc<StylesheetContents> {
    StylesheetContents::from_str(
        carried,
        url,
        Origin::Author,
        lock,
        None,
        None,
        QuirksMode::NoQuirks,
        AllowImportRules::No,
        None,
    )
}

/// Whether CSS text may declare a transition or animation.
pub(super) fn mentions_animation(css: &str) -> bool {
    css.contains("transition") || css.contains("animation")
}

/// Why a CSSOM rule edit failed, as the DOMException the runtime throws.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MutateError {
    Syntax,
    IndexSize,
    HierarchyRequest,
    InvalidState,
}

impl From<RulesMutateError> for MutateError {
    fn from(error: RulesMutateError) -> Self {
        match error {
            RulesMutateError::Syntax => Self::Syntax,
            RulesMutateError::IndexSize => Self::IndexSize,
            RulesMutateError::HierarchyRequest => Self::HierarchyRequest,
            RulesMutateError::InvalidState => Self::InvalidState,
        }
    }
}

/// What the style engine cascades of a CSSOM sheet, shared with the sheet.
#[derive(Default)]
pub struct SheetState {
    /// Bumped by changes to the rules the segments hold (declarations, selectors, nested
    /// rules), which need the cascade data rebuilt though the segments stay the same.
    pub generation: std::cell::Cell<u64>,
    /// Whether any text parsed into the sheet used `:has(`, which needs broader
    /// invalidation (sticky until the sheet is replaced).
    pub has_relative_selectors: std::cell::Cell<bool>,
    /// Whether any text parsed into the sheet mentioned transitions or animations, so
    /// style changes may start some (sticky until the sheet is replaced).
    pub may_animate: std::cell::Cell<bool>,
    /// The Stylo sheets the engine cascades for this sheet, in order: the sheet itself,
    /// or after rules were inserted at its end, a sheet of the rules before them followed
    /// by one sheet per inserted rule. Stylo adds an appended sheet to its cascade data
    /// incrementally but rebuilds everything when a sheet changes, so CSS-in-JS
    /// libraries that insert rule after rule stay linear. Any other change to the rule
    /// list goes back to the sheet itself.
    pub segments: std::cell::RefCell<Vec<Arc<Stylesheet>>>,
}

impl SheetState {
    pub fn bump(&self) {
        self.generation.set(self.generation.get() + 1);
    }
}

/// A CSSOM stylesheet.
pub struct CssomSheet {
    sheet: Arc<Stylesheet>,
    state: std::rc::Rc<SheetState>,
    /// Whether any text parsed into the sheet used `:host-context(`, which the
    /// selectors crate does not parse.
    uses_host_context: bool,
    /// The (carried) text each style rule was parsed from, by rule.
    sources: rustc_hash::FxHashMap<usize, std::rc::Rc<SourceText>>,
}

impl CssomSheet {
    pub fn new(css: &str) -> Self {
        let lock = lock();
        let carried = carry_svg_pointer_events(css);
        let contents = parse_contents(&carried, url_data(), &lock);
        let sheet = Stylesheet {
            contents: lock.wrap(contents),
            shared_lock: lock.clone(),
            media: Arc::new(lock.wrap(MediaList::empty())),
            disabled: Default::default(),
        };
        let sheet = Arc::new(sheet);
        let state = SheetState::default();
        state.segments.replace(vec![sheet.clone()]);
        let mut sheet = Self {
            sheet,
            state: std::rc::Rc::new(state),
            uses_host_context: css.contains(":host-context("),
            sources: Default::default(),
        };
        sheet
            .state
            .has_relative_selectors
            .set(css.contains(":has("));
        sheet.state.may_animate.set(mentions_animation(css));
        sheet.register_all(std::rc::Rc::new(SourceText::new(&carried)));
        sheet.normalize_fonts();
        sheet
    }

    fn register_all(&mut self, text: std::rc::Rc<SourceText>) {
        let lock = self.lock().clone();
        let guard = lock.read();
        let rules = self.top_rules(&guard).read_with(&guard).0.clone();
        for rule in style_rules(&rules, &guard) {
            self.sources.insert(rule, text.clone());
        }
    }

    /// The declarations of the style rule at `path` as written (with SVG pointer-events
    /// carried), or "": the runtime reads the ones Stylo dropped from it.
    pub fn rule_body_source(&self, path: &[u32]) -> String {
        let guard = self.lock().read();
        let Some(RuleRef::Rule(CssRule::Style(rule))) = self.resolve(path, &guard) else {
            return String::new();
        };
        let Some(text) = self.sources.get(&(rule.heap_ptr() as usize)) else {
            return String::new();
        };
        let location = rule.read_with(&guard).source_location;
        text.byte_offset(location)
            .and_then(|offset| block_body(&text.text, offset))
            .unwrap_or_default()
            .to_owned()
    }

    pub fn state(&self) -> &std::rc::Rc<SheetState> {
        &self.state
    }

    pub fn uses_host_context(&self) -> bool {
        self.uses_host_context
    }

    /// Records a change made with `text`.
    fn note_text(&mut self, text: &str) {
        if text.contains(":has(") {
            self.state.has_relative_selectors.set(true);
        }
        if mentions_animation(text) {
            self.state.may_animate.set(true);
        }
        self.state.bump();
    }

    fn lock(&self) -> &SharedRwLock {
        &self.sheet.shared_lock
    }

    /// Makes the engine cascade the sheet itself again.
    fn unsegment(&self) {
        let mut segments = self.state.segments.borrow_mut();
        if segments.len() != 1 || !Arc::ptr_eq(&segments[0], &self.sheet) {
            *segments = vec![self.sheet.clone()];
        }
    }

    /// A Stylo sheet of `rules` (shared with this sheet) for the engine.
    fn segment(&self, rules: Vec<CssRule>) -> Arc<Stylesheet> {
        let lock = self.lock();
        let mut contents = parse_contents("", url_data(), lock);
        {
            let guard = lock.read();
            let parent = self.sheet.contents.read_with(&guard);
            let fresh = Arc::get_mut(&mut contents).expect("new contents are unshared");
            fresh.namespaces = parent.namespaces.clone();
            fresh.rules = CssRules::new(rules, lock);
        }
        Arc::new(Stylesheet {
            contents: lock.wrap(contents),
            shared_lock: lock.clone(),
            media: Arc::new(lock.wrap(MediaList::empty())),
            disabled: Default::default(),
        })
    }

    /// Records that `rule` was inserted at the end of the sheet's rule list.
    fn segment_appended(&self, rule: CssRule) {
        let before = {
            let guard = self.lock().read();
            let list = self.top_rules(&guard);
            let rules = &list.read_with(&guard).0;
            rules[..rules.len() - 1].to_vec()
        };
        let whole = {
            let segments = self.state.segments.borrow();
            segments.len() == 1 && Arc::ptr_eq(&segments[0], &self.sheet)
        };
        let mut added = Vec::new();
        if whole {
            added.push(self.segment(before));
        }
        added.push(self.segment(vec![rule]));
        let mut segments = self.state.segments.borrow_mut();
        if whole {
            segments.clear();
        }
        segments.extend(added);
    }

    fn normalize_fonts(&self) {
        let rules = {
            let guard = self.lock().read();
            self.top_rules(&guard).read_with(&guard).0.clone()
        };
        normalize_rule_fonts(&rules, self.lock());
    }

    fn top_rules(&self, guard: &SharedRwLockReadGuard) -> Arc<Locked<CssRules>> {
        self.sheet.contents.read_with(guard).rules.clone()
    }

    /// CSSOM replaceSync: the sheet keeps its identity, with new rules.
    pub fn replace(&mut self, css: &str) {
        let carried = carry_svg_pointer_events(css);
        let contents = parse_contents(&carried, url_data(), self.lock());
        {
            let mut guard = self.lock().write();
            *self.sheet.contents.write_with(&mut guard) = contents;
        }
        self.unsegment();
        self.state.has_relative_selectors.set(css.contains(":has("));
        self.state.may_animate.set(mentions_animation(css));
        self.state.bump();
        self.uses_host_context = css.contains(":host-context(");
        self.sources.clear();
        self.register_all(std::rc::Rc::new(SourceText::new(&carried)));
        self.normalize_fonts();
    }

    fn resolve(&self, path: &[u32], guard: &SharedRwLockReadGuard) -> Option<RuleRef> {
        let (&last, parents) = path.split_last()?;
        let mut rules = self.top_rules(guard);
        let mut parent: Option<CssRule> = None;
        for &index in parents {
            let rule = rules.read_with(guard).0.get(index as usize)?.clone();
            parent = Some(rule.clone());
            match child_rules(&rule, guard) {
                Some(children) => rules = children,
                None => {
                    // Only a @keyframes rule's keyframes lie under a non-grouping rule.
                    if !matches!(rule, CssRule::Keyframes(_)) {
                        return None;
                    }
                }
            }
        }
        if let Some(CssRule::Keyframes(keyframes)) = &parent {
            let keyframe = keyframes
                .read_with(guard)
                .keyframes
                .get(last as usize)?
                .clone();
            return Some(RuleRef::Keyframe(keyframe));
        }
        Some(RuleRef::Rule(
            rules.read_with(guard).0.get(last as usize)?.clone(),
        ))
    }

    /// The rule list at `path` (the sheet's for an empty path), with the context
    /// inserting into it needs: the types of the rules around it, and the type nested
    /// rules parse relative to.
    fn list_at(
        &self,
        path: &[u32],
        guard: &SharedRwLockReadGuard,
    ) -> Option<(Arc<Locked<CssRules>>, CssRuleTypes, Option<CssRuleType>)> {
        let mut rules = self.top_rules(guard);
        let mut containing = CssRuleTypes::default();
        let mut relative = None;
        for &index in path {
            let rule = rules.read_with(guard).0.get(index as usize)?.clone();
            containing.insert(rule.rule_type());
            if matches!(rule, CssRule::Style(_) | CssRule::Scope(_)) {
                relative = Some(rule.rule_type());
            }
            rules = child_rules(&rule, guard)?;
        }
        Some((rules, containing, relative))
    }

    /// The number of child rules at `path` (top-level rules for an empty path), or -1
    /// when that rule has no rule list.
    pub fn rule_count(&self, path: &[u32]) -> i32 {
        let guard = self.lock().read();
        if let Some(RuleRef::Rule(CssRule::Keyframes(keyframes))) = self.resolve(path, &guard) {
            return keyframes.read_with(&guard).keyframes.len() as i32;
        }
        match self.list_at(path, &guard) {
            Some((rules, ..)) => rules.read_with(&guard).0.len() as i32,
            None => -1,
        }
    }

    pub fn rule_kind(&self, path: &[u32]) -> &'static str {
        let guard = self.lock().read();
        match self.resolve(path, &guard) {
            Some(RuleRef::Rule(rule)) => rule_kind(&rule),
            Some(RuleRef::Keyframe(_)) => "keyframe",
            None => "",
        }
    }

    pub fn rule_css_text(&self, path: &[u32]) -> String {
        let guard = self.lock().read();
        let mut css = CssStringWriter::new();
        match self.resolve(path, &guard) {
            Some(RuleRef::Rule(rule)) => {
                let _ = rule.to_css(&guard, &mut css);
            }
            Some(RuleRef::Keyframe(keyframe)) => {
                let _ = keyframe.read_with(&guard).to_css(&guard, &mut css);
            }
            None => {}
        }
        uncarry_svg_pointer_events(css)
    }

    /// A style rule's selectorText, a keyframe's keyText, a @keyframes or @layer rule's
    /// name, or a condition rule's conditionText.
    pub fn rule_prelude(&self, path: &[u32]) -> String {
        let guard = self.lock().read();
        match self.resolve(path, &guard) {
            Some(RuleRef::Rule(rule)) => match &rule {
                CssRule::Style(r) => {
                    cssparser::ToCss::to_css_string(&r.read_with(&guard).selectors)
                }
                CssRule::Media(r) => r.media_queries.read_with(&guard).to_css_string(),
                CssRule::Supports(r) => r.condition.to_css_string(),
                CssRule::Container(r) => r.conditions.to_css_string(),
                CssRule::Keyframes(r) => r.read_with(&guard).name.to_css_string(),
                CssRule::LayerBlock(r) => r
                    .name
                    .as_ref()
                    .map(ToCss::to_css_string)
                    .unwrap_or_default(),
                CssRule::LayerStatement(r) => r
                    .names
                    .iter()
                    .map(ToCss::to_css_string)
                    .collect::<Vec<_>>()
                    .join(", "),
                CssRule::Scope(_) => {
                    // The bounds between `@scope` and the block.
                    let mut css = CssStringWriter::new();
                    let _ = rule.to_css(&guard, &mut css);
                    css.strip_prefix("@scope")
                        .and_then(|rest| rest.split_once(" {"))
                        .map(|(bounds, _)| bounds.trim().to_owned())
                        .unwrap_or_default()
                }
                _ => String::new(),
            },
            Some(RuleRef::Keyframe(keyframe)) => {
                keyframe.read_with(&guard).selector.to_css_string()
            }
            None => String::new(),
        }
    }

    /// Sets a style rule's selectorText; false when it doesn't parse (nothing changes).
    pub fn set_selector_text(&mut self, path: &[u32], text: &str) -> bool {
        let (rule, contents) = {
            let guard = self.lock().read();
            let Some(RuleRef::Rule(CssRule::Style(rule))) = self.resolve(path, &guard) else {
                return false;
            };
            (rule, self.sheet.contents.read_with(&guard).clone())
        };
        let parser = SelectorParser {
            stylesheet_origin: Origin::Author,
            namespaces: &contents.namespaces,
            url_data: &contents.url_data,
            for_supports_rule: false,
        };
        let mut input = cssparser::Parser::new(text);
        let Ok(selectors) = selectors::SelectorList::parse(
            &parser,
            &mut input,
            selectors::parser::ParseRelative::No,
        ) else {
            return false;
        };
        if input.expect_exhausted().is_err() {
            return false;
        }
        {
            let mut guard = self.lock().write();
            rule.write_with(&mut guard).selectors = selectors;
        }
        self.note_text(text);
        self.uses_host_context |= text.contains(":host-context(");
        true
    }

    /// CSSOM insertRule into the rule list at `path`.
    pub fn insert_rule(
        &mut self,
        path: &[u32],
        index: u32,
        text: &str,
    ) -> Result<u32, MutateError> {
        let lock = self.lock().clone();
        let carried = carry_svg_pointer_events(text);
        let source = std::rc::Rc::new(SourceText::new(&carried));
        let rule = {
            let guard = lock.read();
            let (rules, containing, relative) = self
                .list_at(path, &guard)
                .ok_or(MutateError::HierarchyRequest)?;
            let contents = self.sheet.contents.read_with(&guard).clone();
            let rule = rules
                .read_with(&guard)
                .parse_rule_for_insert(
                    &lock,
                    &carried,
                    &contents,
                    index as usize,
                    containing,
                    relative,
                    None,
                    AllowImportRules::No,
                )
                .map_err(MutateError::from)?;
            (rules, rule)
        };
        let (rules, rule) = rule;
        {
            let guard = lock.read();
            for style_rule in style_rules(std::slice::from_ref(&rule), &guard) {
                self.sources.insert(style_rule, source.clone());
            }
        }
        normalize_rule_fonts(std::slice::from_ref(&rule), &lock);
        let appended = {
            let mut guard = lock.write();
            let list = &mut rules.write_with(&mut guard).0;
            list.insert(index as usize, rule.clone());
            path.is_empty() && index as usize == list.len() - 1
        };
        if appended {
            // The engine cascades the new rule as a sheet of its own.
            self.segment_appended(rule);
            if text.contains(":has(") {
                self.state.has_relative_selectors.set(true);
            }
            if mentions_animation(text) {
                self.state.may_animate.set(true);
            }
        } else {
            if path.is_empty() {
                self.unsegment();
            }
            self.note_text(text);
        }
        self.uses_host_context |= text.contains(":host-context(");
        Ok(index)
    }

    /// CSSOM deleteRule from the rule list at `path`.
    pub fn delete_rule(&mut self, path: &[u32], index: u32) -> Result<(), MutateError> {
        let lock = self.lock().clone();
        let rules = {
            let guard = lock.read();
            self.list_at(path, &guard)
                .ok_or(MutateError::HierarchyRequest)?
                .0
        };
        let result = {
            let mut guard = lock.write();
            rules
                .write_with(&mut guard)
                .remove_rule(index as usize)
                .map_err(MutateError::from)
        };
        if path.is_empty() {
            self.unsegment();
        }
        self.state.bump();
        result
    }

    /// CSSKeyframesRule appendRule; false when the keyframe doesn't parse.
    pub fn append_keyframe(&mut self, path: &[u32], text: &str) -> bool {
        let lock = self.lock().clone();
        let (keyframes, keyframe) = {
            let guard = lock.read();
            let Some(RuleRef::Rule(CssRule::Keyframes(keyframes))) = self.resolve(path, &guard)
            else {
                return false;
            };
            let contents = self.sheet.contents.read_with(&guard).clone();
            match Keyframe::parse(&carry_svg_pointer_events(text), &contents, &lock) {
                Ok(keyframe) => (keyframes, keyframe),
                Err(_) => return false,
            }
        };
        let block = {
            let guard = lock.read();
            keyframe.read_with(&guard).block.clone()
        };
        normalize_block_fonts(&block, &lock);
        let mut guard = lock.write();
        keyframes.write_with(&mut guard).keyframes.push(keyframe);
        self.state.bump();
        true
    }

    /// The index of the last keyframe matching `key` (CSSKeyframesRule findRule), or -1.
    pub fn find_keyframe(&self, path: &[u32], key: &str) -> i32 {
        let guard = self.lock().read();
        let Some(RuleRef::Rule(CssRule::Keyframes(keyframes))) = self.resolve(path, &guard) else {
            return -1;
        };
        let found = keyframes.read_with(&guard).find_rule(&guard, key);
        found.map_or(-1, |index| index as i32)
    }

    /// Removes the keyframe at `index` of the @keyframes rule at `path`.
    pub fn delete_keyframe(&mut self, path: &[u32], index: u32) -> bool {
        let lock = self.lock().clone();
        let keyframes = {
            let guard = lock.read();
            let Some(RuleRef::Rule(CssRule::Keyframes(keyframes))) = self.resolve(path, &guard)
            else {
                return false;
            };
            keyframes
        };
        let mut guard = lock.write();
        let list = &mut keyframes.write_with(&mut guard).keyframes;
        if (index as usize) < list.len() {
            list.remove(index as usize);
            self.state.bump();
            true
        } else {
            false
        }
    }

    /// The declaration block of the style rule or keyframe at `path`.
    pub fn rule_block(&self, path: &[u32]) -> Option<Arc<Locked<PropertyDeclarationBlock>>> {
        let guard = self.lock().read();
        match self.resolve(path, &guard)? {
            RuleRef::Rule(CssRule::Style(rule)) => Some(rule.read_with(&guard).block.clone()),
            RuleRef::Rule(CssRule::Page(rule)) => Some(rule.read_with(&guard).block.clone()),
            RuleRef::Keyframe(keyframe) => Some(keyframe.read_with(&guard).block.clone()),
            RuleRef::Rule(_) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edits_rules_in_place() {
        let mut sheet = CssomSheet::new(
            "a>b { color: #f00; font-family: 'Arial', Helvetica Neue } @media (max-width:600px) { p { margin: 0 } } @keyframes spin { from { opacity: 0 } to { opacity: 1 } }",
        );
        assert_eq!(sheet.rule_count(&[]), 3);
        assert_eq!(sheet.rule_kind(&[0]), "style");
        assert_eq!(sheet.rule_prelude(&[0]), "a > b");
        assert_eq!(
            sheet.rule_css_text(&[0]),
            "a > b { color: rgb(255, 0, 0); font-family: Arial, \"Helvetica Neue\"; }"
        );
        assert_eq!(sheet.rule_kind(&[1]), "media");
        assert_eq!(sheet.rule_prelude(&[1]), "(max-width: 600px)");
        assert_eq!(sheet.rule_count(&[1]), 1);
        assert_eq!(sheet.rule_prelude(&[1, 0]), "p");
        assert_eq!(
            sheet.rule_body_source(&[1, 0]),
            " margin: 0 ",
            "a nested rule's declarations as written"
        );
        assert_eq!(sheet.rule_kind(&[2]), "keyframes");
        assert_eq!(sheet.rule_count(&[2]), 2);
        assert_eq!(sheet.rule_kind(&[2, 1]), "keyframe");
        assert_eq!(sheet.rule_prelude(&[2, 1]), "100%");

        assert_eq!(sheet.insert_rule(&[], 1, ".x { width: 1px }"), Ok(1));
        assert_eq!(sheet.rule_prelude(&[1]), ".x");
        assert_eq!(sheet.insert_rule(&[2], 0, "q { top: 0 }"), Ok(0));
        assert_eq!(sheet.rule_count(&[2]), 2);
        assert_eq!(
            sheet.insert_rule(&[], 0, "nope {"),
            Ok(0),
            "a rule missing its close brace still parses"
        );
        assert_eq!(sheet.insert_rule(&[], 0, "}}"), Err(MutateError::Syntax));
        assert_eq!(
            sheet.insert_rule(&[], 99, "a {}"),
            Err(MutateError::IndexSize)
        );
        // [nope, a > b, .x, @media, @keyframes]
        assert!(sheet.set_selector_text(&[2], "div   .y"));
        assert_eq!(sheet.rule_prelude(&[2]), "div .y");
        assert!(!sheet.set_selector_text(&[2], "!!"));
        sheet.delete_rule(&[], 0).unwrap();
        assert_eq!(sheet.rule_prelude(&[0]), "a > b");
        assert!(sheet.append_keyframe(&[3], "50% { opacity: 0.5 }"));
        assert_eq!(sheet.find_keyframe(&[3], "50%"), 2);
        assert!(sheet.delete_keyframe(&[3], 0));
        assert_eq!(sheet.rule_count(&[3]), 2);

        assert_eq!(sheet.rule_body_source(&[1]), " width: 1px ");
        assert_eq!(sheet.rule_body_source(&[2, 0]), " top: 0 ");
        let unicode =
            CssomSheet::new("/* é😀 */\r\n.é { a: 1 }\n.u { scroll-margin: 4px; color: red }");
        assert_eq!(unicode.rule_body_source(&[0]), " a: 1 ");
        assert_eq!(
            unicode.rule_body_source(&[1]),
            " scroll-margin: 4px; color: red "
        );

        let segments = |sheet: &CssomSheet| sheet.state().segments.borrow().len();
        let mut appended = CssomSheet::new(".a { color: red }");
        assert_eq!(segments(&appended), 1);
        appended.insert_rule(&[], 1, ".b { color: blue }").unwrap();
        appended.insert_rule(&[], 2, ".c { color: green }").unwrap();
        assert_eq!(
            segments(&appended),
            3,
            "the rules before, then one per appended rule"
        );
        assert_eq!(appended.rule_count(&[]), 3);
        appended.insert_rule(&[], 0, ".z {}").unwrap();
        assert_eq!(
            segments(&appended),
            1,
            "inserting elsewhere goes back to one sheet"
        );

        sheet.replace(".z { pointer-events: visiblePainted }");
        assert_eq!(sheet.rule_count(&[]), 1);
        assert_eq!(
            sheet.rule_css_text(&[0]),
            ".z { pointer-events: visiblepainted; }"
        );
    }
}
