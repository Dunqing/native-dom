//! CSSOM stylesheets held as Stylo stylesheets, which the style engine cascades directly.
//!
//! The runtime's CSSStyleSheet, CSSRule and CSSRuleList objects read and edit these:
//! rules are addressed by their index path from the sheet's rule list (through grouping
//! rules, and into a @keyframes rule's keyframes), and `rule.style` shares the rule's
//! declaration block. Edits happen in place, so the engine only has to rebuild its
//! cascade data instead of reparsing text.

use cssparser::SourceLocation;
use selectors::matching::QuirksMode;
use style::media_queries::MediaList;
use style::properties::{PropertyDeclaration, PropertyDeclarationBlock};
use style::selector_parser::SelectorParser;
use style::servo_arc::Arc;
use style::shared_lock::{Locked, SharedRwLock, SharedRwLockReadGuard, ToCssWithGuard};
use style::stylesheets::import_rule::{ImportLayer, ImportSheet, ImportSupportsCondition};
use style::stylesheets::keyframes_rule::{Keyframe, KeyframeSelectors};
use style::stylesheets::{
    AllowImportRules, CssRule, CssRuleType, CssRuleTypes, CssRules, NestedDeclarationsRule, Origin,
    RulesMutateError, Stylesheet, StylesheetContents, UrlExtraData,
};
use style::stylesheets::{ImportRule, StylesheetLoader};
use style::values::CssUrl;
use style_traits::{CssStringWriter, ToCss};

use super::declarations::important_before_normal;
use super::profile::chromium::{
    chromium_rule_text, font_families_need_normalizing, may_reject_selectors,
    normalize_family_name, normalize_font_families, rejects_selectors,
};
use super::{carry_unsupported, uncarry_unsupported, url_data};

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

/// Rewrites `block` as Chromium's parser leaves a block: font family names in
/// Chromium's syntax, and the important declarations after the normal ones.
fn normalize_block(block: &Arc<Locked<PropertyDeclarationBlock>>, lock: &SharedRwLock) {
    let (fonts, order) = {
        let guard = lock.read();
        let pdb = block.read_with(&guard);
        let fonts = pdb
            .declarations()
            .iter()
            .any(font_families_need_normalizing);
        // An important declaration before a normal one, in more than two (see
        // `important_last`).
        let customs = || {
            pdb.declarations()
                .iter()
                .all(|declaration| matches!(declaration, PropertyDeclaration::Custom(_)))
        };
        let order =
            (pdb.len() > 2 || (pdb.len() == 2 && customs())) && important_before_normal(pdb);
        (fonts, order)
    };
    if !fonts && !order {
        return;
    }
    let mut guard = lock.write();
    let pdb = block.write_with(&mut guard);
    if fonts {
        let mut normalized = PropertyDeclarationBlock::new();
        for (declaration, importance) in pdb.declaration_importance_iter() {
            let mut declaration: PropertyDeclaration = declaration.clone();
            normalize_font_families(&mut declaration);
            normalized.push(declaration, importance);
        }
        *pdb = normalized;
    }
    if order {
        super::declarations::important_last(pdb, usize::MAX);
    }
}

/// Normalizes every declaration block under `rules` (see `normalize_block`), and the
/// family names of `@font-face` rules.
fn normalize_rule_blocks(rules: &[CssRule], lock: &SharedRwLock) {
    let mut blocks = Vec::new();
    let mut font_faces = Vec::new();
    {
        let guard = lock.read();
        let mut stack: Vec<CssRule> = rules.to_vec();
        while let Some(rule) = stack.pop() {
            match &rule {
                CssRule::Style(r) => blocks.push(r.read_with(&guard).block.clone()),
                CssRule::NestedDeclarations(r) => blocks.push(r.read_with(&guard).block.clone()),
                CssRule::PositionTry(r) => blocks.push(r.read_with(&guard).block.clone()),
                CssRule::Keyframes(r) => {
                    for keyframe in &r.read_with(&guard).keyframes {
                        blocks.push(keyframe.read_with(&guard).block.clone());
                    }
                }
                CssRule::FontFace(r) => font_faces.push(r.clone()),
                _ => {}
            }
            if let Some(children) = child_rules(&rule, &guard) {
                stack.extend(children.read_with(&guard).0.iter().cloned());
            }
        }
    }
    for block in blocks {
        normalize_block(&block, lock);
    }
    if !font_faces.is_empty() {
        let mut guard = lock.write();
        for rule in font_faces {
            if let Some(family) = &mut rule.write_with(&mut guard).descriptors.font_family {
                normalize_family_name(family);
            }
        }
    }
}

/// Stylesheet text with the media features and declarations Stylo's Servo build drops
/// rewritten into ones it keeps.
fn carry_sheet(css: &str) -> std::borrow::Cow<'_, str> {
    match super::media::carry(css) {
        std::borrow::Cow::Borrowed(_) => carry_unsupported(css),
        std::borrow::Cow::Owned(media) => {
            std::borrow::Cow::Owned(carry_unsupported(&media).into_owned())
        }
    }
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
        Some(&ImportLoader),
        None,
        QuirksMode::NoQuirks,
        AllowImportRules::Yes,
        None,
    )
}

/// Parsed sheet contents shared between the CSSOM sheets of the process whose text is
/// the same, as Chromium shares a StyleSheetContents between documents: test files
/// that each get a new Window load the same framework CSS again, and parsing it is
/// most of a large sheet's memory (Vuetify's 694 KB of CSS parses to 5 MB) and time.
/// The cache is process-wide because Vitest's threads pool runs each test file on a
/// new thread. Each thread has its own lock (`lock`), so cached contents are cloned
/// under Stylo's read-only lock, which any thread's guard can read and none can write
/// (Gecko keeps its shared UA sheets the same way).
///
/// The text is the whole key because the other parse inputs are the same for every
/// sheet: the about:blank URL data, the author origin, no-quirks mode and the
/// process-wide prefs. A sheet keeps its own `Stylesheet` (media list, disabled flag,
/// segments), and deep-clones the contents before its first edit, or before handing
/// out a rule's declarations, so a CSSOM change never reaches another document.
/// Sheets with `@import` rules aren't shared: the runtime loads text into their
/// imported sheets.
///
/// Short texts are shared too, as Chromium caches a document's inline sheets by text
/// whatever their size: CSS-in-JS libraries write a `<style>` per rule, and test
/// utilities that flush them between tests write the same rules again (MUI's suite
/// parsed each text about five times per test file).
///
/// Parsing rewrites the media features that follow the device settings as the parsing
/// thread's settings say (`media.rs`), so there is one map per combination of them:
/// `entries[media_settings()]`.
struct ContentsCache {
    entries: [rustc_hash::FxHashMap<Box<str>, CachedContents>; super::media::SETTINGS],
    /// Advanced on every lookup, to evict the entries no sheet has used for longest.
    clock: u64,
    /// The cost (`entry_cost`) of the entries added since the last eviction pass. A pass
    /// walks every entry, so it runs once this reaches `EVICT_EVERY`, not on every miss.
    added_since_evict: usize,
}

struct CachedContents {
    contents: Arc<StylesheetContents>,
    flags: RuleFlags,
    used: u64,
}

/// Entries no sheet holds are kept while their estimated memory (`entry_cost`) totals at
/// most this, so that the next test file finds them; the oldest go first beyond it.
const UNUSED_BUDGET: usize = 2 * 1024 * 1024;
/// How much newly cached memory (`entry_cost`) triggers an eviction pass.
const EVICT_EVERY: usize = UNUSED_BUDGET / 4;

/// The memory an entry's key text and parsed contents take per byte of text: VS Code's
/// product sheets, 3.66 MB of text, held 22 MB in the cache.
const BYTES_PER_TEXT_BYTE: usize = 6;

/// What an entry counts against the budget: its estimated memory, plus a fixed amount
/// for the allocations every parsed sheet makes, which dominate a short one's memory.
/// Counting the text alone let unused entries keep about six times the budget.
fn entry_cost(text: &str) -> usize {
    text.len() * BYTES_PER_TEXT_BYTE + 256
}

static CONTENTS: std::sync::Mutex<ContentsCache> = std::sync::Mutex::new(ContentsCache {
    entries: [const { rustc_hash::FxHashMap::with_hasher(rustc_hash::FxBuildHasher) };
        super::media::SETTINGS],
    clock: 0,
    added_since_evict: 0,
});

fn cache() -> std::sync::MutexGuard<'static, ContentsCache> {
    CONTENTS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl ContentsCache {
    /// Advances the clock for a lookup and returns its stamp.
    fn tick(&mut self) -> u64 {
        self.clock += 1;
        self.clock
    }

    fn evict_unused(&mut self) {
        self.added_since_evict = 0;
        let mut unused: Vec<(u64, usize)> = self
            .entries
            .iter()
            .flatten()
            .filter(|(_, entry)| entry.contents.is_unique())
            .map(|(text, entry)| (entry.used, entry_cost(text)))
            .collect();
        let mut total: usize = unused.iter().map(|&(_, len)| len).sum();
        if total <= UNUSED_BUDGET {
            return;
        }
        // Every lookup gets its own stamp, so the oldest entries are those up to a cutoff.
        unused.sort_unstable();
        let mut cutoff = 0;
        for (used, len) in unused {
            if total <= UNUSED_BUDGET {
                break;
            }
            cutoff = used;
            total -= len;
        }
        for entries in &mut self.entries {
            entries.retain(|_, entry| entry.used > cutoff || !entry.contents.is_unique());
        }
    }
}

fn parse_normalized(css: &str, lock: &SharedRwLock) -> (Arc<StylesheetContents>, RuleFlags) {
    let contents = parse_contents(&carry_sheet(css), url_data(), lock);
    if may_reject_selectors(css) {
        drop_rejected_style_rules(&contents.rules, lock);
    }
    let rules = {
        let guard = lock.read();
        contents.rules.read_with(&guard).0.clone()
    };
    normalize_rule_blocks(&rules, lock);
    let flags = RuleFlags::of(&rules, &lock.read());
    (contents, flags)
}

/// Drops the style rules under `rules` whose selectors Chromium rejects at parse time
/// (`profile::chromium::rejects_selectors`), as an invalid selector drops its rule.
fn drop_rejected_style_rules(rules: &Arc<Locked<CssRules>>, lock: &SharedRwLock) {
    let (children, rejected) = {
        let guard = lock.read();
        let list = &rules.read_with(&guard).0;
        let rejected: Vec<usize> = list
            .iter()
            .enumerate()
            .filter(|(_, rule)| {
                matches!(rule, CssRule::Style(style) if rejects_selectors(&style.read_with(&guard).selectors))
            })
            .map(|(index, _)| index)
            .collect();
        let children: Vec<_> = list
            .iter()
            .enumerate()
            .filter(|(index, _)| !rejected.contains(index))
            .filter_map(|(_, rule)| child_rules(rule, &guard))
            .collect();
        (children, rejected)
    };
    if !rejected.is_empty() {
        let mut guard = lock.write();
        let list = &mut rules.write_with(&mut guard).0;
        for index in rejected.into_iter().rev() {
            list.remove(index);
        }
    }
    for child in &children {
        drop_rejected_style_rules(child, lock);
    }
}

/// Puts the declarations of the nested-declarations rules under `rules` under the
/// read-only lock. Stylo's deep clone of a nested-declarations rule keeps its block
/// (`CssRule::deep_clone_with_lock` clones the rule instead of deep-cloning it), so
/// without this a read-only clone would still hold blocks under this thread's lock,
/// and another thread's flush would panic reading them.
fn rewrap_nested_declarations(rules: &Arc<Locked<CssRules>>, lock: &SharedRwLock) {
    let read_only = SharedRwLock::read_only();
    let (children, rewrapped) = {
        let guard = lock.read();
        let list = &rules.read_with(&guard).0;
        let children: Vec<_> = list
            .iter()
            .filter_map(|rule| match rule {
                CssRule::AppearanceBase(rule) => Some(rule.rules.clone()),
                _ => child_rules(rule, &guard),
            })
            .collect();
        let rewrapped: Vec<_> = list
            .iter()
            .enumerate()
            .filter_map(|(index, rule)| {
                let CssRule::NestedDeclarations(rule) = rule else {
                    return None;
                };
                let rule = rule.read_with(&guard);
                let block = rule.block.read_with(&guard).clone();
                let rule = NestedDeclarationsRule {
                    block: Arc::new(read_only.wrap(block)),
                    source_location: rule.source_location,
                };
                Some((
                    index,
                    CssRule::NestedDeclarations(Arc::new(lock.wrap(rule))),
                ))
            })
            .collect();
        (children, rewrapped)
    };
    if !rewrapped.is_empty() {
        let mut guard = lock.write();
        let list = &mut rules.write_with(&mut guard).0;
        for (index, rule) in rewrapped {
            list[index] = rule;
        }
    }
    for child in &children {
        rewrap_nested_declarations(child, lock);
    }
}

/// Whether `contents` has an `@import` rule, which can only come first.
fn has_import_rule(contents: &StylesheetContents, lock: &SharedRwLock) -> bool {
    let guard = lock.read();
    contents
        .rules
        .read_with(&guard)
        .0
        .iter()
        .any(|rule| matches!(rule, CssRule::Import(_)))
}

/// Parsed, font-normalized contents for `css`, their flags, and whether they are shared.
fn contents_for(css: &str, lock: &SharedRwLock) -> (Arc<StylesheetContents>, RuleFlags, bool) {
    let parse = || parse_normalized(css, lock);
    if css.is_empty() || css.contains("@import") {
        let (contents, flags) = parse();
        return (contents, flags, false);
    }
    let setting = usize::from(super::media::media_settings());
    {
        let mut cache = cache();
        let clock = cache.tick();
        if let Some(entry) = cache.entries[setting].get_mut(css) {
            entry.used = clock;
            return (entry.contents.clone(), entry.flags, true);
        }
    }
    // Parsed outside the cache's mutex, so other threads aren't held up.
    let (contents, flags) = {
        let (parsed, flags) = parse();
        // `@IMPORT` or `@\69mport` gets past the text check above. An imported sheet
        // stays under this thread's lock, so its contents can't be shared.
        if has_import_rule(&parsed, lock) {
            return (parsed, flags, false);
        }
        rewrap_nested_declarations(&parsed.rules, lock);
        let guard = lock.read();
        (
            parsed.deep_clone(&SharedRwLock::read_only(), None, &guard),
            flags,
        )
    };
    let mut cache = cache();
    let clock = cache.tick();
    let entry = cache.entries[setting]
        .entry(css.into())
        .or_insert(CachedContents {
            contents,
            flags,
            used: clock,
        });
    entry.used = clock;
    let contents = entry.contents.clone();
    let flags = entry.flags;
    cache.added_since_evict += entry_cost(css);
    if cache.added_since_evict >= EVICT_EVERY {
        cache.evict_unused();
    }
    (contents, flags, true)
}

/// A media list from CSSOM text (`mediaText`), with the media features the Servo build
/// lacks carried as `media.rs` does for sheet text.
fn parse_media_list(text: &str) -> MediaList {
    super::media::parse_media_list(text, super::media::media_settings())
}

/// Gives each `@import` rule an empty sheet holding its media list. The runtime loads
/// the imported text (data: and file: URLs, as for `<link>`) into it afterwards.
/// Constructed sheets can't import; the runtime strips or rejects their @import rules.
struct ImportLoader;

impl StylesheetLoader for ImportLoader {
    fn request_stylesheet(
        &self,
        url: CssUrl,
        location: SourceLocation,
        lock: &SharedRwLock,
        media: Arc<Locked<MediaList>>,
        supports: Option<ImportSupportsCondition>,
        layer: ImportLayer,
    ) -> Arc<Locked<ImportRule>> {
        let sheet = Stylesheet {
            contents: lock.wrap(parse_contents("", url_data(), lock)),
            shared_lock: lock.clone(),
            media,
            disabled: Default::default(),
        };
        Arc::new(lock.wrap(ImportRule {
            url,
            stylesheet: ImportSheet::new(Arc::new(sheet)),
            supports,
            layer,
            source_location: location,
        }))
    }
}

/// What the engine needs to know of a sheet's rules beyond the cascade data: whether a
/// selector uses `:has()`, which needs broader invalidation, whether the rules may
/// declare transitions or animations, and which fast-path properties they may touch.
#[derive(Clone, Copy, Default)]
struct RuleFlags {
    relative_selectors: bool,
    capabilities: u32,
}

impl RuleFlags {
    /// Computes flags directly from the parsed `CssRule` AST so comments, selector text,
    /// dropped vendor properties (`-ms-overflow-style`, `-webkit-overflow-scrolling`),
    /// dropped pseudo-element rules (`::-webkit-scrollbar { display: none }`), and
    /// pseudo-element-only declarations (`::before { display: block }`) do not set
    /// false-positive document capabilities.
    fn of(rules: &[CssRule], guard: &SharedRwLockReadGuard) -> Self {
        let mut out = Self::default();
        collect_rule_flags(rules, guard, true, &mut out);
        out
    }
}

/// Finds a `:has()` in a selector, at any depth (`:is(:has(…))` too).
struct HasFinder(bool);

impl selectors::visitor::SelectorVisitor for HasFinder {
    type Impl = style::selector_parser::SelectorImpl;

    fn visit_simple_selector(
        &mut self,
        component: &selectors::parser::Component<Self::Impl>,
    ) -> bool {
        if matches!(component, selectors::parser::Component::Has(_)) {
            self.0 = true;
        }
        !self.0
    }
}

/// Whether a selector of `list` uses `:has()`. Taken from the parsed selectors rather
/// than the text, which can write it in any case or with escapes (`:HAS(`, `:\68 as(`).
fn selectors_use_has(list: &selectors::SelectorList<style::selector_parser::SelectorImpl>) -> bool {
    let mut finder = HasFinder(false);
    list.slice().iter().any(|selector| {
        selector.visit(&mut finder);
        finder.0
    })
}

/// Walks parsed `CssRule`s in a single pass to collect `:has()`, animation capability, and
/// `SHEET_CAP_*` flags for non-pseudo element rules (plus animations on any pseudo-element rule).
fn collect_rule_flags(
    rules: &[CssRule],
    guard: &SharedRwLockReadGuard,
    in_element_rule: bool,
    out: &mut RuleFlags,
) {
    use crate::document::link_mirror::SHEET_CAP_MAY_ANIMATE;
    for rule in rules {
        match rule {
            CssRule::Style(style) => {
                let style = style.read_with(guard);
                if !out.relative_selectors && selectors_use_has(&style.selectors) {
                    out.relative_selectors = true;
                }
                let has_el = style
                    .selectors
                    .slice()
                    .iter()
                    .any(|s| !s.has_pseudo_element());
                let caps = super::declarations::block_capabilities(style.block.read_with(guard));
                out.capabilities |= if has_el {
                    caps
                } else {
                    caps & SHEET_CAP_MAY_ANIMATE
                };
                if let Some(children) = &style.rules {
                    collect_rule_flags(&children.read_with(guard).0, guard, has_el, out);
                }
            }
            CssRule::NestedDeclarations(nested) => {
                let caps = super::declarations::block_capabilities(
                    nested.read_with(guard).block.read_with(guard),
                );
                out.capabilities |= if in_element_rule {
                    caps
                } else {
                    caps & SHEET_CAP_MAY_ANIMATE
                };
            }
            CssRule::StartingStyle(start) => {
                out.capabilities |= crate::document::link_mirror::SHEET_CAP_STARTING_STYLE;
                collect_rule_flags(&start.rules.read_with(guard).0, guard, in_element_rule, out);
            }
            CssRule::Keyframes(_) => {
                out.capabilities |= SHEET_CAP_MAY_ANIMATE;
            }
            CssRule::Import(import) => {
                if let Some(sheet) = import.read_with(guard).stylesheet.as_sheet() {
                    let imported_rules = &sheet.contents.read_with(guard).rules.read_with(guard).0;
                    collect_rule_flags(imported_rules, guard, true, out);
                }
            }
            CssRule::Scope(scope) => {
                if !out.relative_selectors
                    && scope
                        .bounds
                        .start
                        .iter()
                        .chain(&scope.bounds.end)
                        .any(selectors_use_has)
                {
                    out.relative_selectors = true;
                }
                collect_rule_flags(&scope.rules.read_with(guard).0, guard, in_element_rule, out);
            }
            _ => {
                if let Some(children) = child_rules(rule, guard) {
                    collect_rule_flags(&children.read_with(guard).0, guard, in_element_rule, out);
                }
            }
        }
    }
}

/// Whether `sheet` has a `@keyframes` rule, at any depth.
pub(super) fn has_keyframes(sheet: &Stylesheet, guard: &SharedRwLockReadGuard) -> bool {
    fn any(rules: &[CssRule], guard: &SharedRwLockReadGuard) -> bool {
        rules.iter().any(|rule| {
            matches!(rule, CssRule::Keyframes(_))
                || child_rules(rule, guard)
                    .is_some_and(|children| any(&children.read_with(guard).0, guard))
        })
    }
    any(
        &sheet.contents.read_with(guard).rules.read_with(guard).0,
        guard,
    )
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
    /// Bumped by changes to a style rule's declarations only. The cascade data points
    /// at the declaration blocks rather than copying them, so these need a restyle but
    /// no rebuild.
    pub declarations: std::cell::Cell<u64>,
    /// Whether the sheet's contents were cloned (`CssomSheet::unshare`) since the last
    /// bump: the engine's cascade data then points at the blocks of the shared
    /// contents, and a declaration edit needs a rebuild.
    stale_blocks: std::cell::Cell<bool>,
    /// Whether a selector parsed into the sheet used `:has()`, which needs broader
    /// invalidation (sticky until the sheet is replaced).
    pub has_relative_selectors: std::cell::Cell<bool>,
    /// Conservative bitmask (`SHEET_CAP_*`) of property families declared in this sheet.
    pub capabilities: std::cell::Cell<u32>,
    /// The sheet, while its contents are still shared with other sheets of the same text
    /// and must be cloned before an edit (`ContentsCache`, `unshare`).
    shared_contents: std::cell::RefCell<Option<Arc<Stylesheet>>>,
    /// The blocks `CssomSheet::rule_block` handed out while the contents were shared:
    /// `unshare` points each one still held at its clone.
    handed_out: std::cell::RefCell<Vec<std::rc::Weak<BlockSlot>>>,
    /// The Stylo sheets the engine cascades for this sheet, in order: the sheet itself,
    /// or after rules were inserted at its end, a sheet of the rules before them followed
    /// by sheets of the inserted rules. Stylo adds an appended sheet to its cascade data
    /// incrementally but rebuilds everything when a sheet changes, so CSS-in-JS
    /// libraries that insert rule after rule stay linear. Rules appended while no engine
    /// holds the last sheet join it, so a run of inserts between two style reads costs
    /// one sheet. Any other change to the rule list goes back to the sheet itself.
    pub segments: std::cell::RefCell<Vec<Arc<Stylesheet>>>,
}

/// A rule's declaration block as `CssomSheet::rule_block` hands it out: until the
/// sheet's contents stop being shared, the block of the shared contents, which
/// `SheetState::unshare` replaces with its clone.
pub type BlockSlot = std::cell::RefCell<Arc<Locked<PropertyDeclarationBlock>>>;

/// The declaration blocks under `rules` that `CssomSheet::rule_block` hands out, in
/// order, nested rules and keyframes included.
fn collect_blocks(
    rules: &Arc<Locked<CssRules>>,
    guard: &SharedRwLockReadGuard,
    out: &mut Vec<Arc<Locked<PropertyDeclarationBlock>>>,
) {
    for rule in rules.read_with(guard).0.iter() {
        match rule {
            CssRule::Style(r) => out.push(r.read_with(guard).block.clone()),
            CssRule::Page(r) => out.push(r.read_with(guard).block.clone()),
            CssRule::Keyframes(r) => out.extend(
                r.read_with(guard)
                    .keyframes
                    .iter()
                    .map(|keyframe| keyframe.read_with(guard).block.clone()),
            ),
            _ => {}
        }
        if let Some(children) = child_rules(rule, guard) {
            collect_blocks(&children, guard, out);
        }
    }
}

impl SheetState {
    /// Gives the sheet contents of its own before they are edited (see
    /// `CssomSheet::rule_block`). The clone cascades the same, so the engine needn't
    /// rebuild until an edit: an edit to the rules bumps the generation anyway, and the
    /// first declaration edit does too (`stale_blocks`), since the engine's cascade data
    /// still points at the shared blocks.
    pub fn unshare(&self) {
        let Some(sheet) = self.shared_contents.take() else {
            return;
        };
        let lock = &sheet.shared_lock;
        let guard = lock.read();
        let shared = sheet.contents.read_with(&guard).clone();
        let clone = shared.deep_clone(lock, None, &guard);
        let held: Vec<_> = self
            .handed_out
            .take()
            .iter()
            .filter_map(std::rc::Weak::upgrade)
            .collect();
        if !held.is_empty() {
            // The clone has the shared contents' structure: match blocks by position.
            let mut blocks = Vec::new();
            collect_blocks(&shared.rules, &guard, &mut blocks);
            let at: std::collections::HashMap<_, _> = blocks
                .iter()
                .enumerate()
                .map(|(index, block)| (&**block as *const Locked<_>, index))
                .collect();
            let mut clones = Vec::with_capacity(blocks.len());
            collect_blocks(&clone.rules, &guard, &mut clones);
            debug_assert_eq!(blocks.len(), clones.len());
            for slot in held {
                let index = at.get(&(&**slot.borrow() as *const Locked<_>)).copied();
                if let Some(block) = index.and_then(|index| clones.get(index)) {
                    *slot.borrow_mut() = block.clone();
                }
            }
        }
        drop(guard);
        *sheet.contents.write_with(&mut lock.write()) = clone;
        self.stale_blocks.set(true);
    }

    pub fn bump(&self) {
        self.generation.set(self.generation.get() + 1);
        self.stale_blocks.set(false);
    }

    /// Records a style rule's changed declarations and their `SHEET_CAP_*` bits.
    pub fn note_declarations(&self, caps: u32) {
        if caps != 0 {
            self.capabilities.set(self.capabilities.get() | caps);
        }
        if self.stale_blocks.get() {
            self.bump();
        } else {
            self.declarations.set(self.declarations.get() + 1);
        }
    }

    fn note(&self, flags: RuleFlags) {
        if flags.relative_selectors {
            self.has_relative_selectors.set(true);
        }
        if flags.capabilities != 0 {
            self.capabilities
                .set(self.capabilities.get() | flags.capabilities);
        }
    }
}

/// An @import rule's CSSOM fields.
pub struct ImportInfo {
    pub href: String,
    pub media: String,
    /// None without a layer; empty for an anonymous layer.
    pub layer: Option<String>,
    /// None without a supports condition.
    pub supports: Option<String>,
    /// False when the supports condition is false: the rule exposes no sheet then.
    pub applies: bool,
}

/// A CSSOM stylesheet.
pub struct CssomSheet {
    sheet: Arc<Stylesheet>,
    state: std::rc::Rc<SheetState>,
    /// An @import rule's sheet: it shares the state of the sheet the engine cascades,
    /// which reaches its rules through the import, so it has no segments of its own.
    imported: bool,
}

impl CssomSheet {
    pub fn new(css: &str) -> Self {
        let lock = lock();
        let (contents, flags, shared) = contents_for(css, &lock);
        let sheet = Stylesheet {
            contents: lock.wrap(contents),
            shared_lock: lock.clone(),
            media: Arc::new(lock.wrap(MediaList::empty())),
            disabled: Default::default(),
        };
        let sheet = Arc::new(sheet);
        let state = SheetState::default();
        state.segments.replace(vec![sheet.clone()]);
        if shared {
            state.shared_contents.replace(Some(sheet.clone()));
        }
        let sheet = Self {
            sheet,
            state: std::rc::Rc::new(state),
            imported: false,
        };
        sheet.state.note(flags);
        sheet
    }

    /// Gives the sheet contents of its own before they are edited (`SheetState::unshare`).
    fn unshare(&self) {
        // An imported sheet's contents are the importing sheet's, which isn't shared.
        if !self.imported {
            self.state.unshare();
        }
    }

    pub fn state(&self) -> &std::rc::Rc<SheetState> {
        &self.state
    }

    fn lock(&self) -> &SharedRwLock {
        &self.sheet.shared_lock
    }

    /// Makes the engine cascade the sheet itself again.
    fn unsegment(&self) {
        if self.imported {
            return;
        }
        let mut segments = self.state.segments.borrow_mut();
        if segments.len() != 1 || !Arc::ptr_eq(&segments[0], &self.sheet) {
            *segments = vec![self.sheet.clone()];
        }
    }

    /// A Stylo sheet of `rules` (shared with this sheet) for the engine.
    fn segment(&self, rules: Vec<CssRule>) -> Arc<Stylesheet> {
        thread_local! {
            // Segments have no media list of their own, so they share an empty one.
            static NO_MEDIA: Arc<Locked<MediaList>> = Arc::new(lock().wrap(MediaList::empty()));
        }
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
            media: NO_MEDIA.with(Clone::clone),
            disabled: Default::default(),
        })
    }

    /// Records that `rule` was inserted at the end of the sheet's rule list.
    fn segment_appended(&self, rule: CssRule) {
        let mut segments = self.state.segments.borrow_mut();
        if segments.len() == 1 && Arc::ptr_eq(&segments[0], &self.sheet) {
            let before = {
                let guard = self.lock().read();
                let list = self.top_rules(&guard);
                let rules = &list.read_with(&guard).0;
                rules[..rules.len() - 1].to_vec()
            };
            *segments = vec![self.segment(before), self.segment(vec![rule])];
            return;
        }
        // No engine has taken the last segment while only this list holds it: the rule
        // joins it, and an engine adds the whole segment when it next takes the list.
        if let Some(last) = segments.last_mut().filter(|last| last.is_unique()) {
            let lock = self.lock();
            let mut guard = lock.write();
            let rules = last.contents.write_with(&mut guard).rules.clone();
            rules.write_with(&mut guard).0.push(rule);
            return;
        }
        segments.push(self.segment(vec![rule]));
    }

    fn top_rules(&self, guard: &SharedRwLockReadGuard) -> Arc<Locked<CssRules>> {
        self.sheet.contents.read_with(guard).rules.clone()
    }

    /// CSSOM replaceSync: the sheet keeps its identity, with new rules.
    pub fn replace(&mut self, css: &str) {
        // An imported sheet's contents are the importing sheet's, which isn't shared.
        let (contents, flags, shared) = if self.imported {
            let (contents, flags) = parse_normalized(css, self.lock());
            (contents, flags, false)
        } else {
            contents_for(css, self.lock())
        };
        if !self.imported {
            self.state
                .shared_contents
                .replace(shared.then(|| self.sheet.clone()));
            self.state.handed_out.take();
            // The flags of an imported sheet are the importing sheet's too, so they only
            // ever turn on.
            self.state.has_relative_selectors.set(false);
            self.state.capabilities.set(0);
        }
        {
            let mut guard = self.lock().write();
            *self.sheet.contents.write_with(&mut guard) = contents;
        }
        self.unsegment();
        self.state.note(flags);
        self.state.bump();
    }

    /// The @import rule at `path`.
    fn import_rule(
        &self,
        path: &[u32],
        guard: &SharedRwLockReadGuard,
    ) -> Option<Arc<Locked<ImportRule>>> {
        match self.resolve(path, guard)? {
            RuleRef::Rule(CssRule::Import(rule)) => Some(rule),
            _ => None,
        }
    }

    /// The sheet of the @import rule at `path`.
    fn import_stylesheet(&self, path: &[u32]) -> Option<Arc<Stylesheet>> {
        let guard = self.lock().read();
        let rule = self.import_rule(path, &guard)?;
        let sheet = rule.read_with(&guard).stylesheet.as_sheet()?.clone();
        Some(sheet)
    }

    /// The CSSOM fields of the @import rule at `path`.
    pub fn import_info(&self, path: &[u32]) -> Option<ImportInfo> {
        let guard = self.lock().read();
        let rule = self.import_rule(path, &guard)?;
        let rule = rule.read_with(&guard);
        let media = rule
            .stylesheet
            .media(&guard)
            .map(|media| super::media::uncarry(media.to_css_string()))
            .unwrap_or_default();
        let layer = match &rule.layer {
            ImportLayer::None => None,
            ImportLayer::Anonymous => Some(String::new()),
            ImportLayer::Named(name) => Some(name.to_css_string()),
        };
        let supports = rule
            .supports
            .as_ref()
            .map(|supports| uncarry_unsupported(supports.condition.to_css_string()));
        let applies = rule
            .supports
            .as_ref()
            .is_none_or(|supports| supports.enabled);
        Some(ImportInfo {
            href: import_href(&rule.url),
            media,
            layer,
            supports,
            applies,
        })
    }

    /// Sets the media list of the @import rule at `path`.
    pub fn set_import_media(&mut self, path: &[u32], text: &str) -> bool {
        self.unshare();
        let Some(sheet) = self.import_stylesheet(path) else {
            return false;
        };
        let media = parse_media_list(text);
        {
            let mut guard = self.lock().write();
            *sheet.media.write_with(&mut guard) = media;
        }
        self.state.bump();
        true
    }

    /// Sets the media list of the @media rule at `path` (its `media.mediaText`).
    pub fn set_media_text(&mut self, path: &[u32], text: &str) -> bool {
        self.unshare();
        let media = {
            let guard = self.lock().read();
            let Some(RuleRef::Rule(CssRule::Media(rule))) = self.resolve(path, &guard) else {
                return false;
            };
            rule.media_queries.clone()
        };
        let list = parse_media_list(text);
        {
            let mut guard = self.lock().write();
            *media.write_with(&mut guard) = list;
        }
        self.state.bump();
        true
    }

    /// Sets the name of the @keyframes rule at `path`. Any string is a name, as in
    /// Chromium.
    pub fn set_keyframes_name(&mut self, path: &[u32], name: &str) -> bool {
        self.unshare();
        let guard = self.lock().read();
        let Some(RuleRef::Rule(CssRule::Keyframes(rule))) = self.resolve(path, &guard) else {
            return false;
        };
        drop(guard);
        let mut guard = self.lock().write();
        rule.write_with(&mut guard).name = style::values::KeyframesName::from_ident(name);
        drop(guard);
        self.state.bump();
        true
    }

    /// Sets the keyText of the keyframe at `path`; false when it doesn't parse as a
    /// keyframe selector list (nothing changes).
    pub fn set_key_text(&mut self, path: &[u32], text: &str) -> bool {
        let mut parser = cssparser::Parser::new(text);
        let Ok(selector) = parser.parse_entirely(KeyframeSelectors::parse) else {
            return false;
        };
        self.unshare();
        let guard = self.lock().read();
        let Some(RuleRef::Keyframe(keyframe)) = self.resolve(path, &guard) else {
            return false;
        };
        drop(guard);
        let mut guard = self.lock().write();
        keyframe.write_with(&mut guard).selector = selector;
        drop(guard);
        self.state.bump();
        true
    }

    /// The sheet of the @import rule at `path`, for its CSSOM edits and for loading it.
    pub fn import_sheet(&self, path: &[u32]) -> Option<CssomSheet> {
        let sheet = self.import_stylesheet(path)?;
        Some(CssomSheet {
            sheet,
            state: self.state.clone(),
            imported: true,
        })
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
        chromium_rule_text(super::media::uncarry(uncarry_unsupported(css)))
    }

    /// A style rule's selectorText, a keyframe's keyText, a @keyframes or @layer rule's
    /// name, or a condition rule's conditionText.
    pub fn rule_prelude(&self, path: &[u32]) -> String {
        let guard = self.lock().read();
        match self.resolve(path, &guard) {
            Some(RuleRef::Rule(rule)) => match &rule {
                CssRule::Style(r) => super::uncarry_selectors(cssparser::ToCss::to_css_string(
                    &r.read_with(&guard).selectors,
                )),
                CssRule::Media(r) => {
                    super::media::uncarry(r.media_queries.read_with(&guard).to_css_string())
                }
                CssRule::Supports(r) => uncarry_unsupported(r.condition.to_css_string()),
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
                    let bounds = css
                        .strip_prefix("@scope")
                        .and_then(|rest| rest.split_once(" {"))
                        .map(|(bounds, _)| bounds.trim().to_owned())
                        .unwrap_or_default();
                    super::uncarry_selectors(bounds)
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
        self.unshare();
        let (rule, contents, relative) = {
            let guard = self.lock().read();
            let Some(RuleRef::Rule(CssRule::Style(rule))) = self.resolve(path, &guard) else {
                return false;
            };
            // As Stylo parses the rule: relative to the closest style or @scope rule
            // around it, which adds the implicit `&` (or `:scope`).
            let relative = path
                .split_last()
                .and_then(|(_, parent)| self.list_at(parent, &guard))
                .and_then(|(.., relative)| relative);
            (
                rule,
                self.sheet.contents.read_with(&guard).clone(),
                relative,
            )
        };
        let relative = match relative {
            Some(CssRuleType::Style) => selectors::parser::ParseRelative::ForNesting,
            Some(CssRuleType::Scope) => selectors::parser::ParseRelative::ForScope,
            _ => selectors::parser::ParseRelative::No,
        };
        let parser = SelectorParser {
            stylesheet_origin: Origin::Author,
            namespaces: &contents.namespaces,
            url_data: &contents.url_data,
            for_supports_rule: false,
        };
        let text = super::carry_selectors(text);
        let mut input = cssparser::Parser::new(&text);
        let Ok(selectors) = selectors::SelectorList::parse(&parser, &mut input, relative) else {
            return false;
        };
        if input.expect_exhausted().is_err() || rejects_selectors(&selectors) {
            return false;
        }
        let mut noted = RuleFlags {
            relative_selectors: selectors_use_has(&selectors),
            capabilities: 0,
        };
        // Changing a previously pseudo-element-only rule's selector to match elements
        // activates its declarations' capabilities for non-pseudo element reads.
        if selectors.slice().iter().any(|s| !s.has_pseudo_element()) {
            let guard = self.lock().read();
            let style = rule.read_with(&guard);
            noted.capabilities |=
                super::declarations::block_capabilities(style.block.read_with(&guard));
            if let Some(children) = &style.rules {
                collect_rule_flags(&children.read_with(&guard).0, &guard, true, &mut noted);
            }
        }
        self.state.note(noted);
        {
            let mut guard = self.lock().write();
            rule.write_with(&mut guard).selectors = selectors;
        }
        self.state.bump();
        true
    }

    /// CSSOM insertRule into the rule list at `path`.
    pub fn insert_rule(
        &mut self,
        path: &[u32],
        index: u32,
        text: &str,
    ) -> Result<u32, MutateError> {
        self.unshare();
        let lock = self.lock().clone();
        let carried = carry_sheet(text);
        // A style rule takes nested rules (CSSStyleRule.insertRule) without having any.
        let without_rules = {
            let guard = lock.read();
            match self.resolve(path, &guard) {
                Some(RuleRef::Rule(CssRule::Style(style)))
                    if style.read_with(&guard).rules.is_none() =>
                {
                    Some(style)
                }
                _ => None,
            }
        };
        if let Some(style) = without_rules {
            let rules = CssRules::new(Vec::new(), &lock);
            style.write_with(&mut lock.write()).rules = Some(rules);
        }
        let may_reject = may_reject_selectors(text);
        let (rules, rule) = {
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
                    Some(&ImportLoader),
                    AllowImportRules::Yes,
                )
                .map_err(MutateError::from)?;
            if may_reject
                && matches!(&rule, CssRule::Style(style) if rejects_selectors(&style.read_with(&guard).selectors))
            {
                return Err(MutateError::Syntax);
            }
            (rules, rule)
        };
        if may_reject {
            // A statement of its own, so the read guard is gone before the write below.
            let children = child_rules(&rule, &lock.read());
            if let Some(children) = children {
                drop_rejected_style_rules(&children, &lock);
            }
        }
        normalize_rule_blocks(std::slice::from_ref(&rule), &lock);
        self.state
            .note(RuleFlags::of(std::slice::from_ref(&rule), &lock.read()));
        let appended = {
            let mut guard = lock.write();
            let list = &mut rules.write_with(&mut guard).0;
            list.insert(index as usize, rule.clone());
            !self.imported && path.is_empty() && index as usize == list.len() - 1
        };
        if appended {
            // The engine adds the new rule's segment to its cascade data.
            self.segment_appended(rule);
        } else {
            if path.is_empty() {
                self.unsegment();
            }
            self.state.bump();
        }
        Ok(index)
    }

    /// CSSOM deleteRule from the rule list at `path`.
    pub fn delete_rule(&mut self, path: &[u32], index: u32) -> Result<(), MutateError> {
        self.unshare();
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
        self.unshare();
        let lock = self.lock().clone();
        let (keyframes, keyframe) = {
            let guard = lock.read();
            let Some(RuleRef::Rule(CssRule::Keyframes(keyframes))) = self.resolve(path, &guard)
            else {
                return false;
            };
            let contents = self.sheet.contents.read_with(&guard).clone();
            match Keyframe::parse(&carry_unsupported(text), &contents, &lock) {
                Ok(keyframe) => (keyframes, keyframe),
                Err(_) => return false,
            }
        };
        let block = {
            let guard = lock.read();
            keyframe.read_with(&guard).block.clone()
        };
        normalize_block(&block, &lock);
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
        self.unshare();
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

    /// The declaration block of the style rule, page rule or keyframe at `path`, and
    /// whether it is a style rule's: the cascade data points at a style rule's block,
    /// so its edits need a restyle but no rebuild (`SheetState::declarations`), where
    /// it copies a keyframe's. The contents stay shared until a write through it
    /// (`Declarations::write_back`), so reading `rule.style` copies nothing.
    pub fn rule_block(&self, path: &[u32]) -> Option<(std::rc::Rc<BlockSlot>, bool)> {
        let guard = self.lock().read();
        let (block, style_rule) = match self.resolve(path, &guard)? {
            RuleRef::Rule(CssRule::Style(rule)) => (rule.read_with(&guard).block.clone(), true),
            RuleRef::Rule(CssRule::Page(rule)) => (rule.read_with(&guard).block.clone(), false),
            RuleRef::Keyframe(keyframe) => (keyframe.read_with(&guard).block.clone(), false),
            RuleRef::Rule(_) => return None,
        };
        let slot = std::rc::Rc::new(std::cell::RefCell::new(block));
        if !self.imported && self.state.shared_contents.borrow().is_some() {
            let mut handed_out = self.state.handed_out.borrow_mut();
            // Drop the entries of blocks no longer held before the list grows.
            if handed_out.len() == handed_out.capacity() {
                handed_out.retain(|held| held.strong_count() > 0);
            }
            handed_out.push(std::rc::Rc::downgrade(&slot));
        }
        Some((slot, style_rule))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::link_mirror::SHEET_CAP_MAY_ANIMATE;

    #[test]
    fn serializes_rules_like_chromium() {
        let sheet = CssomSheet::new(
            "a { RESIZE: both; scroll-margin-top: 0; Pointer-Events: ALL } \
             b { --scroll-margin-top: 2px; scroll-margin: 4px } \
             c { scroll-padding: 4px } d { scroll-padding: 1px 2px 3px } \
             e { resize: both ! important } \
             f { color: red !important; width: 1px; top: 0 } g { color: red !important; width: 1px } \
             h { --a: 1 !important; --b: 2 } \
             i { transform-origin: center; perspective-origin: 1px 2px } \
             j { .k {} font-family: 'Helvetica Neue', 'sans-serif', 'Arial' } \
             @font-face { font-family: \"My Font\" } \
             @supports (RESIZE: both) { l { color: red } }",
        );
        let texts: Vec<String> = (0..sheet.rule_count(&[]) as u32)
            .map(|i| sheet.rule_css_text(&[i]).replace('\n', ""))
            .collect();
        assert_eq!(
            texts,
            [
                "a { resize: both; scroll-margin-top: 0px; pointer-events: all; }",
                "b { --scroll-margin-top: 2px; scroll-margin: 4px; }",
                "c { scroll-padding: 4px; }",
                "d { scroll-padding: 1px 2px 3px; }",
                "e { resize: both !important; }",
                "f { width: 1px; top: 0px; color: red !important; }",
                "g { color: red !important; width: 1px; }",
                "h { --b: 2; --a: 1 !important; }",
                "i { transform-origin: center center; perspective-origin: 1px 2px; }",
                "j {  & .k { }  font-family: \"Helvetica Neue\", \"sans-serif\", Arial;}",
                "@font-face { font-family: \"My Font\"; }",
                "@supports (RESIZE: both) {  l { color: red; }}",
            ]
        );
    }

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

        let carried = CssomSheet::new(".u { scroll-margin: 4px; color: red }");
        assert_eq!(
            carried.rule_css_text(&[0]),
            ".u { scroll-margin: 4px; color: red; }",
            "carried Gecko-only declarations serialize under their own names"
        );

        let segments = |sheet: &CssomSheet| sheet.state().segments.borrow().len();
        let mut appended = CssomSheet::new(".a { color: red }");
        assert_eq!(segments(&appended), 1);
        appended.insert_rule(&[], 1, ".b { color: blue }").unwrap();
        appended.insert_rule(&[], 2, ".c { color: green }").unwrap();
        assert_eq!(
            segments(&appended),
            2,
            "the rules before, then the appended rules, which no engine has taken"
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

    /// `:dir()` reaches Stylo carried in a custom state; CSSOM shows it as written,
    /// as Chromium 158 does, and rejects the arguments Chromium rejects.
    #[test]
    fn serializes_dir_pseudo_classes_as_written() {
        let mut sheet = CssomSheet::new(
            ":host(:dir(rtl)) svg { transform: rotate(90deg) } a:DIR( RTL ) {} \
             b:dir('rtl') {} @scope (:dir(ltr)) { c {} }",
        );
        assert_eq!(
            sheet.rule_count(&[]),
            3,
            "the rule with a string argument is dropped"
        );
        assert_eq!(sheet.rule_prelude(&[0]), ":host(:dir(rtl)) svg");
        assert_eq!(
            sheet.rule_css_text(&[0]),
            ":host(:dir(rtl)) svg { transform: rotate(90deg); }"
        );
        assert_eq!(sheet.rule_prelude(&[1]), "a:dir(RTL)");
        assert_eq!(sheet.rule_prelude(&[2]), "(:dir(ltr))");
        assert!(sheet.set_selector_text(&[1], ":is(:dir(foo))::before"));
        assert_eq!(sheet.rule_prelude(&[1]), ":is(:dir(foo))::before");
        assert!(!sheet.set_selector_text(&[1], ":dir(rtl, ltr)"));
        assert_eq!(
            sheet.insert_rule(&[], 0, "p:dir(ltr) { color: red }"),
            Ok(0)
        );
        assert_eq!(sheet.rule_css_text(&[0]), "p:dir(ltr) { color: red; }");
    }

    #[test]
    fn nested_selector_text_parses_relative_to_its_parent() {
        let mut sheet = CssomSheet::new(
            ".a { .b { color: red } @media all { .m {} } } @supports (pointer-events: all) {}",
        );
        assert_eq!(sheet.rule_prelude(&[0, 0]), "& .b");
        assert!(sheet.set_selector_text(&[0, 0], ".c"));
        assert_eq!(sheet.rule_prelude(&[0, 0]), "& .c");
        assert!(sheet.set_selector_text(&[0, 0], "> .c"));
        assert_eq!(sheet.rule_prelude(&[0, 0]), "& > .c");
        // Under a nested group rule too.
        assert!(sheet.set_selector_text(&[0, 1, 0], ".n"));
        assert_eq!(sheet.rule_prelude(&[0, 1, 0]), "& .n");
        // A top-level rule takes no leading combinator.
        assert!(!sheet.set_selector_text(&[0], "> .x"));
        assert_eq!(sheet.rule_prelude(&[1]), "(pointer-events: all)");
    }

    #[test]
    fn a_style_rule_without_nested_rules_takes_one() {
        let mut sheet =
            CssomSheet::new("@import url(x.css) supports(resize: both); .a { color: red }");
        assert_eq!(sheet.rule_count(&[1]), -1);
        assert_eq!(sheet.insert_rule(&[1], 0, "& .n { color: blue }"), Ok(0));
        assert_eq!(sheet.rule_count(&[1]), 1);
        assert_eq!(
            sheet.rule_css_text(&[1]),
            ".a {\n  color: red;\n  & .n { color: blue; }\n}"
        );
        assert_eq!(
            sheet.import_info(&[0]).unwrap().supports.as_deref(),
            Some("resize: both")
        );
    }

    #[test]
    fn an_import_rule_reports_its_url_as_written() {
        // Relative URLs don't resolve against about:blank; the runtime resolves them.
        let sheet = CssomSheet::new(
            r##"@import url("dir/b.css?x"); @import "../c\2e css"; @import "data:text/css,p{}";
            @import "#x"; @import "HTTP://Host/a b.css";"##,
        );
        let href = |index: u32| sheet.import_info(&[index]).unwrap().href;
        assert_eq!(href(0), "dir/b.css?x");
        assert_eq!(href(1), "../c.css");
        assert_eq!(href(2), "data:text/css,p{}");
        assert_eq!(href(3), "#x");
        assert_eq!(href(4), "HTTP://Host/a b.css");
    }

    #[test]
    fn reading_a_rule_block_keeps_the_contents_shared() {
        use super::super::declarations::Declarations;
        let css = long_css("read");
        let a = CssomSheet::new(&css);
        let mut b = CssomSheet::new(&css);
        let (block, style_rule) = b.rule_block(&[0]).unwrap();
        let mut style = Declarations::shared(block, b.state().clone(), style_rule);
        assert_eq!(style.property_value("color"), "red");
        let (keyframe, _) = b.rule_block(&[1, 0]).unwrap();
        let mut keyframe = Declarations::shared(keyframe, b.state().clone(), false);
        assert!(
            Arc::ptr_eq(&contents(&a), &contents(&b)),
            "reading declarations copies nothing"
        );
        // Another edit unshares; the blocks handed out follow the clone.
        b.insert_rule(&[], 0, ".first {}").unwrap();
        assert!(!Arc::ptr_eq(&contents(&a), &contents(&b)));
        style.set_property("color", "blue", false);
        keyframe.set_property("opacity", "0.5", false);
        assert!(b.rule_css_text(&[1]).contains("color: blue"));
        assert!(b.rule_css_text(&[2]).contains("opacity: 0.5"));
        assert!(a.rule_css_text(&[0]).contains("color: red"));
        assert!(a.rule_css_text(&[1]).contains("opacity: 0;"));

        // A write unshares by itself.
        let c = CssomSheet::new(&css);
        let (block, style_rule) = c.rule_block(&[0]).unwrap();
        let mut style = Declarations::shared(block, c.state().clone(), style_rule);
        assert!(Arc::ptr_eq(&contents(&a), &contents(&c)));
        style.set_property("color", "green", false);
        assert!(!Arc::ptr_eq(&contents(&a), &contents(&c)));
        assert!(c.rule_css_text(&[0]).contains("color: green"));
        assert!(a.rule_css_text(&[0]).contains("color: red"));
    }

    #[test]
    fn rule_declarations_copy_their_block_only_when_written() {
        use super::super::declarations::{Declarations, SetResult};
        let sheet = CssomSheet::new(".a { color: red; margin: 1px }");
        let (block, style_rule) = sheet.rule_block(&[0]).unwrap();
        let mut style = Declarations::shared(block, sheet.state().clone(), style_rule);
        assert_eq!(style.property_value("color"), "red");
        assert_eq!(style.length(), 5);
        assert!(!style.has_copy(), "reads copy nothing");
        // Reads follow writes made through another object for the same rule.
        let (block, _) = sheet.rule_block(&[0]).unwrap();
        let mut other = Declarations::shared(block, sheet.state().clone(), style_rule);
        other.set_property("color", "blue", false);
        assert!(other.has_copy());
        assert_eq!(style.property_value("color"), "blue");
        // An invalid value writes nothing.
        assert_eq!(
            style.set_property("color", "nope", false),
            SetResult::Invalid
        );
        assert!(!style.has_copy());
        style.remove_property("margin");
        assert!(style.has_copy());
        assert_eq!(sheet.rule_css_text(&[0]), ".a { color: blue; }");
    }

    fn contents(sheet: &CssomSheet) -> Arc<StylesheetContents> {
        let guard = sheet.lock().read();
        sheet.sheet.contents.read_with(&guard).clone()
    }

    /// CSS at least 1 KB long, unique to `tag`.
    fn long_css(tag: &str) -> String {
        let mut css = format!(".{tag} {{ color: red; font-family: 'Arial' }} ");
        css += "@keyframes k { from { opacity: 0 } to { opacity: 1 } } ";
        // Nested declarations after a nested rule, which Stylo's deep clone shares.
        css += &format!(
            "@layer l {{ @media all {{ .{tag}-n {{ color: red; & b {{ top: 0 }} margin: 1px; }} }} }} "
        );
        while css.len() < 1024 {
            css += &format!(".{tag}-{} {{ margin: 1px }} ", css.len());
        }
        css
    }

    #[test]
    fn sheets_of_the_same_text_share_contents_until_edited() {
        let css = long_css("share");
        let a = CssomSheet::new(&css);
        let mut b = CssomSheet::new("");
        b.replace(&css);
        assert!(Arc::ptr_eq(&contents(&a), &contents(&b)));
        assert!(!Arc::ptr_eq(&a.sheet, &b.sheet), "each keeps its own sheet");
        assert!(
            Arc::ptr_eq(
                &contents(&CssomSheet::new(".x {}")),
                &contents(&CssomSheet::new(".x {}"))
            ),
            "short texts are shared too"
        );
        let import = format!("@import url(data:text/css,p{{}}); {css}");
        assert!(!Arc::ptr_eq(
            &contents(&CssomSheet::new(&import)),
            &contents(&CssomSheet::new(&import))
        ));

        let first = a.rule_css_text(&[0]);
        assert_eq!(
            first, ".share { color: red; font-family: Arial; }",
            "shared contents are font-normalized once"
        );
        let edits: [&dyn Fn(&mut CssomSheet); 6] = [
            &|s| assert_eq!(s.insert_rule(&[], 0, "p {}"), Ok(0)),
            &|s| s.delete_rule(&[], 0).unwrap(),
            &|s| assert!(s.set_selector_text(&[0], "q")),
            &|s| assert!(s.append_keyframe(&[1], "50% { opacity: 0.5 }")),
            &|s| assert!(s.delete_keyframe(&[1], 0)),
            &|s| {
                let (block, style_rule) = s.rule_block(&[0]).unwrap();
                let mut style = super::super::declarations::Declarations::shared(
                    block,
                    s.state().clone(),
                    style_rule,
                );
                style.set_property("color", "blue", false);
            },
        ];
        for edit in edits {
            let mut edited = CssomSheet::new(&css);
            edit(&mut edited);
            assert!(!Arc::ptr_eq(&contents(&a), &contents(&edited)));
            assert_eq!(a.rule_css_text(&[0]), first);
            assert_eq!(a.rule_count(&[]), b.rule_count(&[]));
            assert_eq!(a.rule_count(&[1]), 2);
        }
        assert!(Arc::ptr_eq(&contents(&a), &contents(&b)));
        b.replace(".other {}");
        assert_eq!(a.rule_css_text(&[0]), first);
    }

    #[test]
    fn unused_shared_contents_are_evicted_past_the_budget() {
        let count = |css: &str| cache().entries[0].contains_key(css);
        let held = CssomSheet::new(&long_css("held"));
        let first = long_css("evict-0");
        drop(CssomSheet::new(&first));
        assert!(count(&first), "kept for the next document");
        let mut n = 1;
        while count(&first) {
            drop(CssomSheet::new(&long_css(&format!("evict-{n}"))));
            n += 1;
            assert!(n < 10_000);
        }
        assert!(n * entry_cost(&first) > UNUSED_BUDGET / 2);
        assert!(count(&long_css("held")), "a held entry stays");
        drop(held);
    }

    #[test]
    fn sheets_with_import_rules_in_any_spelling_are_not_shared() {
        // The text check sees only `@import`; the rest are found after parsing. A shared
        // imported sheet stayed under the first thread's lock, and reading it on another
        // thread aborted the process.
        for at in ["@import", "@IMPORT", "@Import", "@\\69mport"] {
            let css = format!("{at} url(\"data:text/css,p{{}}\"); .x {{ color: red }} /* {at} */");
            let first = CssomSheet::new(&css);
            assert!(first.import_info(&[0]).is_some(), "{at}: an import rule");
            assert!(
                !Arc::ptr_eq(&contents(&first), &contents(&CssomSheet::new(&css))),
                "{at}"
            );
            std::thread::spawn(move || {
                let sheet = CssomSheet::new(&css);
                assert!(sheet.import_info(&[0]).is_some(), "{at}");
                let mut imported = sheet.import_sheet(&[0]).unwrap();
                imported.replace("p { color: blue }");
                assert_eq!(sheet.rule_css_text(&[1]), ".x { color: red; }");
            })
            .join()
            .unwrap();
            drop(first);
        }
    }

    #[test]
    fn threads_share_contents_and_style_from_them() {
        let css = long_css("threads");
        let held = CssomSheet::new(&css);
        let results: Vec<_> = (0..4)
            .map(|i| {
                let css = css.clone();
                std::thread::spawn(move || {
                    let mut store = crate::parse_html_document(
                        "<p class='threads threads-n'>a</p><p class=threads-x>b</p>",
                    )
                    .unwrap();
                    let p = store.node(store.document_element()).unwrap().last_child;
                    let p = store.node(p.unwrap()).unwrap().first_child.unwrap();
                    let mut sheet = CssomSheet::new(&css);
                    let shared = cache().entries[0]
                        .get(css.as_str())
                        .map(|e| e.contents.clone());
                    assert!(Arc::ptr_eq(&contents(&sheet), &shared.unwrap()));
                    let mut engine = super::super::StyleEngine::new(1024, 768);
                    engine.set_author_stylesheets(vec![super::super::sheet_handle(&sheet)], 0);
                    engine.flush(&mut store, 0.0);
                    let before = engine.value(&store, p, "color");
                    assert_eq!(
                        engine.value(&store, p, "margin-top").as_deref(),
                        Some("1px")
                    );
                    if i % 2 == 0 {
                        // An edit on this thread clones the contents onto its own lock.
                        assert!(sheet.set_selector_text(&[0], "p"));
                        engine.flush(&mut store, 0.0);
                    }
                    (before, engine.value(&store, p, "color"))
                })
            })
            .collect();
        for (i, result) in results.into_iter().enumerate() {
            let (before, after) = result.join().unwrap();
            assert_eq!(before.as_deref(), Some("rgb(255, 0, 0)"), "{i}");
            assert_eq!(after, before, "{i}");
        }
        assert_eq!(held.rule_prelude(&[0]), ".threads");
    }

    /// A document of `html` styled by `sheet`, and its first element with id `a`.
    fn styled(
        html: &str,
        sheet: &CssomSheet,
    ) -> (
        crate::DocumentStore,
        super::super::StyleEngine,
        crate::NodeId,
    ) {
        let mut store = crate::parse_html_document(html).unwrap();
        let a = store.elements_by_id("a")[0];
        let mut engine = super::super::StyleEngine::new(1024, 768);
        engine.set_author_stylesheets(vec![super::super::sheet_handle(sheet)], 0);
        engine.flush(&mut store, 0.0);
        (store, engine, a)
    }

    /// Gives the engine the sheet again after an edit, as the runtime does, and flushes.
    fn repush(engine: &mut super::super::StyleEngine, store: &mut crate::DocumentStore) {
        engine.set_author_stylesheets(Vec::new(), 1);
        engine.flush(store, 0.0);
    }

    #[test]
    fn appended_rules_join_the_last_segment_until_an_engine_takes_it() {
        let segments = |sheet: &CssomSheet| sheet.state().segments.borrow().len();
        let mut sheet = CssomSheet::new(".a { color: red }");
        let (mut store, mut engine, a) = styled("<p id=a class='a b c d'>x</p>", &sheet);
        for (index, rule) in [".b { color: blue }", ".c { margin-top: 1px }"]
            .into_iter()
            .enumerate()
        {
            sheet.insert_rule(&[], index as u32 + 1, rule).unwrap();
        }
        assert_eq!(
            segments(&sheet),
            2,
            "the rules before, then both appended rules"
        );
        repush(&mut engine, &mut store);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(0, 0, 255)")
        );
        assert_eq!(
            engine.value(&store, a, "margin-top").as_deref(),
            Some("1px")
        );
        // The engine holds the last segment now, so the next rule starts another.
        sheet.insert_rule(&[], 3, ".d { color: green }").unwrap();
        assert_eq!(segments(&sheet), 3);
        repush(&mut engine, &mut store);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(0, 128, 0)")
        );
        sheet.insert_rule(&[], 4, ".a { margin-top: 2px }").unwrap();
        assert_eq!(segments(&sheet), 4);
        sheet.insert_rule(&[], 5, ".a { color: black }").unwrap();
        assert_eq!(
            segments(&sheet),
            4,
            "joins the segment the engine hasn't taken"
        );
        repush(&mut engine, &mut store);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(0, 0, 0)")
        );
        assert_eq!(
            engine.value(&store, a, "margin-top").as_deref(),
            Some("2px")
        );
        assert_eq!(sheet.rule_count(&[]), 6);
    }

    #[test]
    fn flags_come_from_selectors_and_case_insensitive_text() {
        let flags = |css: &str| {
            let sheet = CssomSheet::new(css);
            (
                sheet.state().has_relative_selectors.get(),
                sheet.state().capabilities.get() & SHEET_CAP_MAY_ANIMATE != 0,
            )
        };
        assert_eq!(flags(".p:HAS(.c) { color: red }"), (true, false));
        assert_eq!(flags(".p:\\68 as(.c) { color: red }"), (true, false));
        assert_eq!(flags(":is(.x, .p:has(> .c)) { color: red }"), (true, false));
        assert_eq!(
            flags("@media all { .p { & .q:has(.c) { top: 0 } } }"),
            (true, false)
        );
        assert_eq!(flags(".p { content: ':has(' }"), (false, false));
        assert_eq!(flags(".p { TRANSITION: opacity 1s }"), (false, true));
        assert_eq!(
            flags("@KEYFRAMES k {} .p { Animation: k 1s }"),
            (false, true)
        );
        assert_eq!(flags(".p { color: red }"), (false, false));

        let mut sheet = CssomSheet::new(".p { color: red }");
        assert!(sheet.set_selector_text(&[0], ".p:HAS(.c)"));
        assert!(sheet.state().has_relative_selectors.get());
        let mut sheet = CssomSheet::new(".p { color: red }");
        sheet
            .insert_rule(&[], 1, ".q:Has(.c) { TRANSITION: top 1s }")
            .unwrap();
        assert!(sheet.state().has_relative_selectors.get());
        assert_ne!(sheet.state().capabilities.get() & SHEET_CAP_MAY_ANIMATE, 0);
        sheet.replace(".p {}");
        assert!(!sheet.state().has_relative_selectors.get());
        assert_eq!(sheet.state().capabilities.get() & SHEET_CAP_MAY_ANIMATE, 0);
    }

    #[test]
    fn a_style_rule_declaration_edit_restyles_without_a_rebuild() {
        let sheet = CssomSheet::new("#a { opacity: 1 } #a { color: red }");
        let (mut store, mut engine, a) = styled("<p id=a>x</p>", &sheet);
        let generation = sheet.state().generation.get();
        let _ = sheet.rule_block(&[1]).unwrap();
        assert_eq!(
            sheet.state().generation.get(),
            generation,
            "handing out a rule's declarations unshares the sheet without a rebuild"
        );
        let edit = |path: &[u32], name: &str, value: &str, important: bool| {
            let (block, style_rule) = sheet.rule_block(path).unwrap();
            assert!(style_rule);
            let mut style = super::super::declarations::Declarations::shared(
                block,
                sheet.state().clone(),
                style_rule,
            );
            style.set_property(name, value, important);
        };
        edit(&[1], "color", "blue", false);
        repush(&mut engine, &mut store);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(0, 0, 255)")
        );
        // The first edit followed giving the sheet contents of its own: it rebuilt once.
        let generation = sheet.state().generation.get();
        edit(&[1], "color", "red", false);
        repush(&mut engine, &mut store);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(255, 0, 0)")
        );
        // An earlier rule's declaration that turns important wins over the later rule.
        edit(&[0], "color", "green", true);
        repush(&mut engine, &mut store);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(0, 128, 0)")
        );
        assert_eq!(sheet.state().generation.get(), generation, "no rebuild");
        assert_eq!(sheet.state().capabilities.get() & SHEET_CAP_MAY_ANIMATE, 0);
        edit(&[0], "transition", "opacity 1s", false);
        assert!(
            sheet.state().capabilities.get() & SHEET_CAP_MAY_ANIMATE != 0,
            "a transition set through rule.style can start one"
        );

        // A keyframe's declarations are copied into the cascade data: they rebuild it.
        let keyframes = CssomSheet::new("@keyframes k { from { opacity: 0 } }");
        let (block, style_rule) = keyframes.rule_block(&[0, 0]).unwrap();
        assert!(!style_rule);
        let generation = keyframes.state().generation.get();
        super::super::declarations::Declarations::shared(block, keyframes.state().clone(), false)
            .set_property("opacity", "0.5", false);
        assert_ne!(keyframes.state().generation.get(), generation);
    }

    #[test]
    fn media_text_keyframes_name_and_key_text_reach_the_cascade() {
        let mut sheet = CssomSheet::new(
            "@media screen { #a { color: red } } \
             @keyframes grow { 0% { width: 100px } 100% { width: 200px } } \
             @keyframes other { 0% { height: 100px } 100% { height: 200px } }",
        );
        let (mut store, mut engine, a) = styled("<p id=a>x</p>", &sheet);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(255, 0, 0)")
        );
        assert!(sheet.set_media_text(&[0], "print"));
        assert_eq!(sheet.rule_prelude(&[0]), "print");
        repush(&mut engine, &mut store);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(0, 0, 0)")
        );
        assert!(sheet.set_media_text(&[0], "print, (min-width:0px)"));
        assert_eq!(sheet.rule_prelude(&[0]), "print, (min-width: 0px)");
        repush(&mut engine, &mut store);
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(255, 0, 0)")
        );
        assert!(!sheet.set_media_text(&[1], "print"), "not a @media rule");

        assert!(sheet.set_key_text(&[1, 1], "50%"));
        assert_eq!(sheet.rule_prelude(&[1, 1]), "50%");
        assert!(sheet.set_key_text(&[1, 0], "from, 10%"));
        assert_eq!(sheet.rule_prelude(&[1, 0]), "0%, 10%");
        let before = sheet.state().generation.get();
        assert!(!sheet.set_key_text(&[1, 0], "nope"));
        assert!(!sheet.set_key_text(&[1, 0], "50% junk"));
        assert_eq!(sheet.rule_prelude(&[1, 0]), "0%, 10%");
        assert_eq!(
            sheet.state().generation.get(),
            before,
            "a failed edit changes nothing"
        );

        assert!(sheet.set_keyframes_name(&[2], "renamed"));
        assert_eq!(sheet.rule_prelude(&[2]), "renamed");
        assert!(
            !sheet.set_keyframes_name(&[0], "x"),
            "not a @keyframes rule"
        );
    }

    #[test]
    fn ast_sheet_capabilities_ignore_pseudo_element_display_and_track_selector_mutations() {
        // SelectViewport-style sheet: unknown vendor properties + `::-webkit-scrollbar { display: none }`
        // must not disable element fast paths document-wide.
        let viewport = CssomSheet::new(
            "[data-reka-select-viewport]{scrollbar-width:none;-ms-overflow-style:none;-webkit-overflow-scrolling:touch;} \
             [data-reka-select-viewport]::-webkit-scrollbar{display:none;}",
        );
        assert_eq!(viewport.state().capabilities.get(), 0);

        // Pseudo-element-only rules skip non-animation caps, but still record animation caps.
        let pseudo_anim = CssomSheet::new(
            ".a::before { display: none; overflow: hidden; } .b::after { animation: spin 1s; }",
        );
        assert_eq!(
            pseudo_anim.state().capabilities.get(),
            crate::document::link_mirror::SHEET_CAP_MAY_ANIMATE
        );

        // Mutating a pseudo-element rule's selector to match normal elements records its block caps.
        let mut mutated = CssomSheet::new(".a::before { display: none; }");
        assert_eq!(mutated.state().capabilities.get(), 0);
        assert!(mutated.set_selector_text(&[0], ".a"));
        assert_ne!(
            mutated.state().capabilities.get() & crate::document::link_mirror::SHEET_CAP_MAY_HIDE,
            0
        );

        // Carried properties (`content-visibility`, `scrollbar-gutter`) and logical overflow
        // longhands are tracked from parsed declarations.
        let carried = CssomSheet::new(
            ".a { content-visibility: hidden; scrollbar-gutter: stable; overflow-block: hidden; }",
        );
        let caps = carried.state().capabilities.get();
        assert_ne!(caps & crate::document::link_mirror::SHEET_CAP_MAY_HIDE, 0);
        assert_ne!(
            caps & crate::document::link_mirror::SHEET_CAP_MAY_BOX_MISC,
            0
        );
        assert_ne!(
            caps & crate::document::link_mirror::SHEET_CAP_MAY_OVERFLOW,
            0
        );
    }
}

/// The URL an @import rule names, as written, as Chromium's `CSSImportRule.href` gives it.
/// Sheets parse against about:blank (`url_data`), where `CssUrl::as_str` is empty for a relative
/// URL and `about:blank#x` for a fragment; the runtime resolves the written URL against the
/// importing sheet's (cssom.ts, `loadImport`). An empty href resolved to the sheet itself, so a
/// relative @import loaded its own sheet, 16 levels deep.
fn import_href(url: &CssUrl) -> String {
    let css = style_traits::ToCss::to_css_string(url);
    let mut input = cssparser::Parser::new(&css);
    input
        .expect_url()
        .map(|written| written.as_ref().to_owned())
        .unwrap_or_else(|_| url.as_str().to_owned())
}
