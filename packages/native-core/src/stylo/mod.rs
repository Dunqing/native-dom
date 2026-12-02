//! Spike: getComputedStyle computed by Stylo over the native `DocumentStore`.
//!
//! The runtime pushes the document's author stylesheets as text and asks for one
//! property at a time. Before answering, `flush` syncs a side table of per-element
//! style state with the store (attributes, element state, children), records Stylo
//! snapshots for what changed so Stylo's invalidation can compute restyle hints, and
//! runs Stylo's sequential traversal. Shadow trees are not supported.

mod carried;
mod css_animations;
pub mod declarations;
mod dom;
mod effects;
pub(crate) mod forms;
mod hints;
mod media;
pub mod sheets;
mod validity;
mod verify;

pub use css_animations::{CssAnimationControl, CssAnimationState};

pub use effects::ActiveEffect;
pub use media::{page_color_scheme_is_dark, set_prefers_reduced_motion};

use std::sync::atomic::Ordering;
use std::sync::Once;

use html5ever::{local_name, ns, LocalName, Namespace};
use selectors::matching::QuirksMode;
use style::animation::{AnimationState, DocumentAnimationSet, KeyframesIterationState};
use style::attr::{AttrIdentifier, AttrValue};
use style::context::{
    RegisteredSpeculativePainter, RegisteredSpeculativePainters, SharedStyleContext, StyleContext,
    ThreadLocalStyleContext,
};
use style::data::RestyleKind;
use style::device::servo::{FontMetricsProvider, MediaData};
use style::device::Device;
use style::dom::{TElement, TNode};
use style::font_metrics::FontMetrics;
use style::global_style_data::GLOBAL_STYLE_DATA;
use style::invalidation::element::restyle_hints::RestyleHint;
use style::media_queries::{MediaList, MediaType};
use style::properties::declaration_block::parse_style_attribute;
use style::properties::style_structs::Font;
use style::properties::{
    ComputedValues, LonghandId, NonCustomPropertyId, PropertyDeclaration, PropertyDeclarationId,
    PropertyId, ShorthandId,
};
use style::queries::values::PrefersColorScheme;
use style::selector_parser::{PseudoElement, ServoElementSnapshot, SnapshotMap};
use style::servo::media_features::PointerCapabilities;
use style::servo_arc::Arc;
use style::shared_lock::{SharedRwLock, StylesheetGuards};
use style::style_resolver::{PrimaryStyle, ResolvedStyle};
use style::stylesheets::{
    AllowImportRules, CssRuleType, DocumentStyleSheet, Origin, Stylesheet, UrlExtraData,
};
use style::stylist::{RuleInclusion, Stylist};
use style::thread_state::{self, ThreadState};
use style::traversal::{recalc_style_at, resolve_style, DomTraversal};
use style::traversal_flags::TraversalFlags;
use style::values::computed::font::{GenericFontFamily, QueryFontMetricsFlags};
use style::values::computed::{CSSPixelLength, Length};
use style::values::{resolved, AtomIdent, GenericAtomIdent};
use style::Atom;
use style_traits::CssStringWriter;
use stylo_dom::ElementState;

use crate::document::StyleChange;
use crate::{DocumentStore, ElementNamespace, NodeId, NodeKind};

struct Synced {
    added: Vec<NodeId>,
    /// An attribute that descendants' styles or states read changed (lang, dir,
    /// contenteditable, a table's cellpadding, border or rules).
    affects_descendants: bool,
}

/// Whether `id` is in the document, counting shadow trees whose host is.
fn is_connected(store: &DocumentStore, id: NodeId) -> bool {
    let document = store.document_node();
    let mut current = Some(id);
    while let Some(c) = current {
        if c == document {
            return true;
        }
        current = store
            .node(c)
            .ok()
            .and_then(|n| n.parent)
            .or_else(|| store.shadow_host_of(c));
    }
    false
}
use dom::{Entry, ShadowState, Shared, StyNode, SN};

const UA_CSS: &str = include_str!("ua.css");

/// Enables the Stylo features Chromium has. Parsing depends on these, so every parse
/// (stylesheets, declarations, the engine) runs this first.
pub(super) fn init_prefs() {
    static INIT: Once = Once::new();
    INIT.call_once(|| {
        stylo_static_prefs::set_pref!("layout.css.has-selector.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.nth-child-of.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.container-queries.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.at-scope.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.starting-style-at-rules.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.columns.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.contain.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.backdrop-filter.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-variations.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.masking.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.overscroll-behavior.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scroll-behavior.enabled", true);
        // @property, which Chromium supports and the carriers of unsupported
        // properties use (see `carried`).
        stylo_static_prefs::set_pref!("layout.css.properties-and-values.enabled", true);
        // The legacy `word-break: break-word`, which Chromium parses, serializes and
        // computes as itself (Gecko enables it; the Servo build leaves it off).
        stylo_static_prefs::set_pref!("layout.css.word-break.break-word.enabled", true);
        // Properties Chromium ships that the Servo build leaves behind prefs. The prefs
        // still off, and why, are in docs/design/stylo-servo-gaps.md.
        stylo_static_prefs::set_pref!("layout.css.zoom.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-emphasis.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.counters.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.writing-mode.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.writing-mode.text-orientation.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-overflow.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.hyphens.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.webkit-text-fill-color.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-underline-position.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-combine-upright.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-autospace.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-box.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-decoration-inset.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.initial-letter.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scrollbar-styling.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-synthesis.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-size-adjust.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-variant-emoji.enabled", true);
        // all-small-caps, petite-caps, all-petite-caps, unicase and titling-caps.
        stylo_static_prefs::set_pref!("layout.css.font-variant-caps.all-values.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.forced-color-adjust.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.dominant-baseline.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.math-properties.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.appearance.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.view-transitions.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scroll-driven-animations.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.motion-path.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.corner-shape.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.flexbox-balance.enabled", true);
    });
}

#[derive(Debug)]
struct FixedFontMetrics;

impl FontMetricsProvider for FixedFontMetrics {
    fn query_font_metrics(
        &self,
        _vertical: bool,
        _font: &Font,
        base_size: CSSPixelLength,
        _flags: QueryFontMetricsFlags,
    ) -> FontMetrics {
        // No fonts: approximate the metrics Chromium's default sans-serif reports.
        FontMetrics {
            x_height: Some(base_size * 0.5),
            zero_advance_measure: Some(base_size * 0.5),
            cap_height: Some(base_size * 0.7),
            ic_width: Some(base_size),
            ascent: base_size * 0.8,
            script_percent_scale_down: None,
            script_script_percent_scale_down: None,
        }
    }

    fn base_size_for_generic(&self, generic: GenericFontFamily) -> Length {
        Length::new(if generic == GenericFontFamily::Monospace {
            13.0
        } else {
            16.0
        })
    }
}

struct NoPainters;
impl RegisteredSpeculativePainters for NoPainters {
    fn get(&self, _name: &Atom) -> Option<&dyn RegisteredSpeculativePainter> {
        None
    }
}

pub(super) fn url_data() -> UrlExtraData {
    UrlExtraData(Arc::new(url::Url::parse("about:blank").unwrap()))
}

/// The document's quirks mode for selector matching and CSS parsing. The store records
/// only full quirks mode; limited quirks mode changes neither.
pub(crate) fn quirks_mode(store: &DocumentStore) -> QuirksMode {
    if store.quirks_mode {
        QuirksMode::Quirks
    } else {
        QuirksMode::NoQuirks
    }
}

fn make_device(width: f32, height: f32) -> Device {
    let size = euclid::Size2D::new(width, height);
    Device::new(
        ComputedValues::initial_values_with_font_override(Font::initial_values()),
        Box::new(FixedFontMetrics),
        "Submit Query".into(),
        MediaData {
            media_type: MediaType::screen(),
            viewport_size: size,
            device_size: euclid::Size2D::new(width, height),
            device_pixel_ratio: euclid::Scale::new(1.0),
            quirks_mode: QuirksMode::NoQuirks,
            prefers_color_scheme: PrefersColorScheme::Light,
            primary_pointer_capabilities: PointerCapabilities::default(),
            all_pointer_capabilities: PointerCapabilities::default(),
        },
    )
}

pub struct StyleEngine {
    shared: Box<Shared>,
    stylist: Stylist,
    url: UrlExtraData,
    viewport: (u32, u32),
    author_sources: Vec<String>,
    author_sheets: Vec<EngineSheet>,
    /// The Stylo sheets the stylist has for `author_sheets`, in order.
    author_segments: Vec<DocumentStyleSheet>,
    nodes: Vec<Option<Box<Entry>>>,
    snapshots: SnapshotMap,
    animations: DocumentAnimationSet,
    /// Web Animations effects, which the runtime times (`effects.rs`).
    web_effects: effects::WebEffects,
    /// The document timeline's time in seconds, which CSS animations and transitions
    /// run on (see `set_time`).
    now: f64,
    /// Whether animations or transitions are running, so time passing restyles.
    animating: bool,
    /// Whether a running transition or finite animation has events still to fire.
    needs_ticks: bool,
    /// Whether time passed since the last flush while `animating`.
    time_dirty: bool,
    /// Whether the stylesheets or an inline style mention transitions or animations.
    sheets_may_animate: bool,
    inline_may_animate: bool,
    /// Animation and transition events the flushes found, for the runtime to fire.
    animation_events: Vec<AnimationEvent>,
    epoch: Option<u64>,
    sheets_dirty: bool,
    /// Whether a sheet uses `:has()`, which child-list changes must then invalidate.
    sheets_have_relative_selectors: bool,
    /// Styled elements whose child lists changed since the last flush, with their old
    /// children, for `:has()` invalidation.
    child_lists: Vec<(NodeId, Vec<NodeId>)>,
    /// Elements whose custom states changed since the last flush, with the states
    /// added or removed, for `:has()` invalidation.
    custom_states_changed: Vec<(NodeId, Vec<Atom>)>,
    shadow: Box<ShadowState>,
    /// Elements with form states that depend on other elements.
    stateful: rustc_hash::FxHashSet<NodeId>,
    shadow_sources: rustc_hash::FxHashMap<NodeId, Vec<String>>,
    /// Shadow roots whose stylesheets changed since the last flush.
    shadow_sheets_changed: Vec<NodeId>,
    /// How many syncs found an element's inputs changed, which the verify mode checks.
    sync_changes: u64,
    /// The flush each element was last synced in, indexed by node index, so a flush
    /// syncs an element the style log names several times only once.
    synced_in: Vec<u32>,
    flush_count: u32,
    /// The other half of the style log's change buffer (`flush`).
    change_scratch: Vec<StyleChange>,
    pub stats: EngineStats,
}

#[derive(Default, Clone, Copy, Debug)]
pub struct EngineStats {
    pub flushes: u64,
    /// Flushes that restyle for reasons the runtime's style version does not track:
    /// a full sync, sheet changes and animation time. Layout keys its cache on it with
    /// that version, so syncing an attribute no selector reads does not re-lay out.
    pub restyles: u64,
    pub sync_ns: u64,
    pub traverse_ns: u64,
}

impl StyleEngine {
    /// Whether the next flush needs the entries of removed nodes: `:has()` invalidation
    /// compares a changed child list with the old children it synced. A full restyle
    /// (the style log overflowed) doesn't.
    pub fn needs_removed_entries(&self, store: &DocumentStore) -> bool {
        self.sheets_have_relative_selectors
            && !store.style_log.overflowed
            && !store.style_log.changes.is_empty()
    }

    /// Drops the entries of nodes the store freed, whose slots new nodes may take.
    pub fn forget_slots(&mut self, slots: &[u32]) {
        for &slot in slots {
            let index = slot as usize;
            if let Some(entry) = self.nodes.get_mut(index) {
                *entry = None;
            }
            if let Some(synced) = self.synced_in.get_mut(index) {
                *synced = 0;
            }
        }
    }

    pub fn new(width: u32, height: u32) -> Self {
        init_prefs();
        let lock = sheets::lock();
        let url = url_data();
        let mut stylist = Stylist::new(
            make_device(width as f32, height as f32),
            QuirksMode::NoQuirks,
        );
        let ua_css = format!("{UA_CSS}\n{}", carried::registrations());
        let ua = Stylesheet::from_str(
            &ua_css,
            url.clone(),
            Origin::UserAgent,
            Arc::new(lock.wrap(MediaList::empty())),
            lock.clone(),
            None,
            None,
            QuirksMode::NoQuirks,
            AllowImportRules::No,
        );
        stylist.append_stylesheet(DocumentStyleSheet(Arc::new(ua)), &lock.read());
        Self {
            shared: Box::new(Shared {
                store: std::cell::Cell::new(std::ptr::null()),
                nodes: std::cell::Cell::new(std::ptr::null()),
                shadow: std::cell::Cell::new(std::ptr::null()),
                lock,
                removed: std::cell::Cell::new(std::ptr::null()),
            }),
            stylist,
            url,
            viewport: (width, height),
            author_sources: Vec::new(),
            author_sheets: Vec::new(),
            author_segments: Vec::new(),
            nodes: Vec::new(),
            snapshots: SnapshotMap::new(),
            animations: DocumentAnimationSet::default(),
            web_effects: effects::WebEffects::default(),
            now: 0.0,
            animating: false,
            needs_ticks: false,
            time_dirty: false,
            sheets_may_animate: false,
            inline_may_animate: false,
            animation_events: Vec::new(),
            epoch: None,
            sheets_dirty: true,
            sheets_have_relative_selectors: false,
            child_lists: Vec::new(),
            custom_states_changed: Vec::new(),
            shadow: Box::default(),
            stateful: rustc_hash::FxHashSet::default(),
            shadow_sources: rustc_hash::FxHashMap::default(),
            shadow_sheets_changed: Vec::new(),
            sync_changes: 0,
            synced_in: Vec::new(),
            flush_count: 0,
            change_scratch: Vec::new(),
            stats: EngineStats::default(),
        }
    }

    pub fn viewport(&self) -> (u32, u32) {
        self.viewport
    }

    /// Replaces the author stylesheets with sheets parsed from `sources`, if their text
    /// changed.
    /// For tests, which style from CSS text (the runtime pushes CSSOM sheets).
    #[cfg(test)]
    pub fn set_author_sheets(&mut self, sources: Vec<String>) {
        if sources == self.author_sources {
            return;
        }
        let sheets = sources
            .iter()
            .map(|css| sheets::CssomSheet::new(css))
            .collect::<Vec<_>>();
        self.set_author_stylesheets(sheets.iter().map(sheet_handle).collect(), 0);
        self.author_sources = sources;
    }

    /// Sets the page's used color scheme for `color-scheme: normal`, which Stylo reads
    /// from the device's color scheme (`media.rs` keeps `prefers-color-scheme` queries
    /// off it), and restyles the document when it changes: every element whose
    /// `color-scheme` is `normal` resolves system colors against it.
    pub fn set_page_color_scheme(&mut self, store: &DocumentStore, dark: bool) {
        let scheme = if dark {
            PrefersColorScheme::Dark
        } else {
            PrefersColorScheme::Light
        };
        if self.stylist.device().color_scheme() == scheme {
            return;
        }
        self.stylist.device_mut().set_color_scheme(scheme);
        self.restyle_subtree(store, store.document_element());
        self.sheets_dirty = true;
    }

    /// Makes the author stylesheets the first `keep` current CSSOM sheets followed by
    /// `added`. CSSOM sheets change in place: a kept sheet may have new rules.
    pub fn set_author_stylesheets(&mut self, added: Vec<SheetHandle>, keep: usize) {
        let keep = keep.min(self.author_sheets.len());
        let content_changed = self.author_sheets[..keep]
            .iter()
            .any(|sheet| sheet.state.generation.get() != sheet.seen);
        let mut wanted: Vec<EngineSheet> = self
            .author_sheets
            .drain(..)
            .take(keep)
            .map(|sheet| EngineSheet::of(sheet.state))
            .collect();
        wanted.extend(added.into_iter().map(EngineSheet::of));
        let wanted_flat: Vec<&Arc<Stylesheet>> =
            wanted.iter().flat_map(|sheet| &sheet.segments).collect();
        let current = &self.author_segments;
        let extends = wanted_flat.len() >= current.len()
            && current
                .iter()
                .zip(&wanted_flat)
                .all(|(have, want)| Arc::ptr_eq(&have.0, want));
        if extends && wanted_flat.len() == current.len() && !content_changed {
            self.author_sheets = wanted;
            return;
        }
        let guard = self.shared.lock.read();
        if extends {
            // Appended sheets go into the cascade data incrementally.
            for sheet in &wanted_flat[current.len()..] {
                let sheet = DocumentStyleSheet((*sheet).clone());
                self.stylist.append_stylesheet(sheet.clone(), &guard);
                self.author_segments.push(sheet);
            }
        } else {
            for sheet in self.author_segments.drain(..) {
                self.stylist.remove_stylesheet(sheet, &guard);
            }
            for sheet in &wanted_flat {
                let sheet = DocumentStyleSheet((*sheet).clone());
                self.stylist.append_stylesheet(sheet.clone(), &guard);
                self.author_segments.push(sheet);
            }
        }
        if content_changed {
            // Rules changed in place: rebuild the author cascade data, without the
            // invalidation scans that removing and re-adding the sheets would cost.
            self.stylist
                .force_stylesheet_origins_dirty(style::stylesheets::OriginSet::ORIGIN_AUTHOR);
        }
        drop(guard);
        self.sheets_have_relative_selectors = wanted
            .iter()
            .any(|sheet| sheet.state.has_relative_selectors.get());
        self.sheets_may_animate = wanted.iter().any(|sheet| sheet.state.may_animate.get());
        self.author_sheets = wanted;
        self.author_sources.clear();
        self.sheets_dirty = true;
    }

    /// Replaces the stylesheets of the shadow root `root` with sheets parsed from
    /// `sources`, if their text changed.
    /// For tests, which style from CSS text (the runtime pushes CSSOM sheets).
    #[cfg(test)]
    pub fn set_shadow_sheets(&mut self, root: NodeId, sources: Vec<String>) {
        if self.shadow_sources.get(&root) == Some(&sources) {
            return;
        }
        let sheets = sources
            .iter()
            .map(|css| sheets::CssomSheet::new(css))
            .collect::<Vec<_>>();
        self.set_shadow_stylesheets(root, sheets.iter().map(sheet_handle).collect());
        self.shadow_sources.insert(root, sources);
    }

    /// Replaces the stylesheets of the shadow root `root` with CSSOM sheets.
    pub fn set_shadow_stylesheets(&mut self, root: NodeId, sheets: Vec<SheetHandle>) {
        let guard = self.shared.lock.read();
        let mut styles = style::author_styles::AuthorStyles::new();
        for state in sheets {
            if state.has_relative_selectors.get() {
                self.sheets_have_relative_selectors = true;
            }
            if state.may_animate.get() {
                self.sheets_may_animate = true;
            }
            for sheet in state.segments.borrow().iter() {
                styles
                    .stylesheets
                    .append_stylesheet(DocumentStyleSheet(sheet.clone()), &guard);
            }
        }
        styles.flush(&mut self.stylist, &guard);
        drop(guard);
        self.shadow.styles.insert(root, styles);
        self.shadow_sources.remove(&root);
        self.shadow_sheets_changed.push(root);
        self.sheets_dirty = true;
    }

    /// Brings styles up to date with the store: re-syncs the nodes its style log names
    /// (or the whole document when the log cannot be trusted) and runs Stylo.
    pub fn flush(&mut self, store: &mut DocumentStore, _version: f64) {
        // The log's buffer and `change_scratch` swap places each flush, so neither
        // side allocates once both have grown.
        let mut changes = std::mem::replace(
            &mut store.style_log.changes,
            std::mem::take(&mut self.change_scratch),
        );
        let overflowed = std::mem::take(&mut store.style_log.overflowed);
        // The quirks mode changes the selector maps (case-insensitive classes and IDs)
        // and how style attributes parse. It changes only with the whole document (a new
        // parse or document.open()), so the synced entries go and the document re-syncs.
        let quirks = quirks_mode(store);
        if self.stylist.quirks_mode() != quirks {
            self.stylist.set_quirks_mode(quirks);
            self.nodes.clear();
            self.synced_in.clear();
            self.sheets_dirty = true;
            self.epoch = None;
        }
        let full = overflowed || self.epoch != Some(store.style_log.epoch);
        if !full
            && changes.is_empty()
            && !self.sheets_dirty
            && !self.time_dirty
            && !self.web_effects.dirty
        {
            self.change_scratch = changes;
            return;
        }
        if full
            || self.sheets_dirty
            || self.web_effects.dirty
            || !self.shadow_sheets_changed.is_empty()
            || (self.time_dirty && self.animating_layout())
        {
            self.stats.restyles += 1;
        }
        self.time_dirty = false;
        self.epoch = Some(store.style_log.epoch);
        self.sheets_dirty = false;
        let store = &*store;
        self.stats.flushes += 1;
        self.flush_count = self.flush_count.wrapping_add(1);
        if self.flush_count == 0 {
            self.synced_in.fill(0);
            self.flush_count = 1;
        }
        let start = std::time::Instant::now();
        let root = store.document_element();
        if !matches!(store.node(root).map(|n| &n.kind), Ok(NodeKind::Element(_))) {
            return;
        }
        let focus_within = focus_within_set(store);
        let mut form_changed = false;
        if full {
            self.ensure_entry(store.document_node());
            self.sync_subtree(store, root, &focus_within);
        } else {
            form_changed = changes.iter().any(|change| {
                let (StyleChange::Attributes(id)
                | StyleChange::State(id)
                | StyleChange::Children(id)) = *change;
                self.stateful.contains(&id) || forms::in_form_context(store, id)
            });
            for change in changes.drain(..) {
                let (StyleChange::Attributes(id)
                | StyleChange::State(id)
                | StyleChange::Children(id)) = change;
                // A sync reads the store as it is now, so syncing an element again in
                // the same flush finds nothing new.
                if self.synced_in.get(id.index()) == Some(&self.flush_count)
                    || !is_connected(store, id)
                {
                    continue;
                }
                match self.sync_node(store, id, &focus_within) {
                    Some(synced) => {
                        if synced.affects_descendants {
                            self.sync_subtree(store, id, &focus_within);
                            self.restyle_subtree(store, id);
                        } else {
                            // Children added since the last flush.
                            for child in synced.added {
                                self.sync_subtree(store, child, &focus_within);
                            }
                        }
                    }
                    None if matches!(change, StyleChange::Children(_)) => {
                        // The document or a shadow root, which sync_node does not mark.
                        if self.synced_in.len() <= id.index() {
                            self.synced_in.resize(id.index() + 1, 0);
                        }
                        self.synced_in[id.index()] = self.flush_count;
                        if store
                            .node(id)
                            .is_ok_and(|n| matches!(n.kind, NodeKind::Document))
                        {
                            self.sync_subtree(store, root, &focus_within);
                        } else if let Some(host) = store.shadow_host_of(id) {
                            // A shadow root's children changed: resync its tree and
                            // restyle the host's flat subtree.
                            self.sync_subtree(store, id, &focus_within);
                            self.restyle_subtree(store, host);
                        }
                    }
                    None => {}
                }
            }
        }
        changes.clear();
        self.change_scratch = changes;
        // Form states depend on other elements (fieldsets, radio groups, a form's
        // controls, a select's options), so recompute them all after any change.
        if form_changed {
            let stateful: Vec<NodeId> = self.stateful.iter().copied().collect();
            for id in stateful {
                if self.synced_in.get(id.index()) == Some(&self.flush_count) {
                    continue;
                }
                if is_connected(store, id) {
                    self.sync_node(store, id, &focus_within);
                } else {
                    self.stateful.remove(&id);
                }
            }
        }
        for root in std::mem::take(&mut self.shadow_sheets_changed) {
            if let Some(host) = store.shadow_host_of(root) {
                self.restyle_subtree(store, host);
            }
        }
        self.assign_slots(store);
        let synced = std::time::Instant::now();
        self.stats.sync_ns += (synced - start).as_nanos() as u64;

        self.shared.store.set(store);
        self.shared.nodes.set(&self.nodes);
        self.shared.shadow.set(&*self.shadow);
        thread_state::enter(ThreadState::LAYOUT);
        self.tick_animations(store);
        self.apply_web_effects_before_traversal(store);
        let child_lists = std::mem::take(&mut self.child_lists);
        let custom_states_changed = std::mem::take(&mut self.custom_states_changed);
        // A second pass restyles elements whose Web Animations keyframes had to be
        // computed against the base style the first one gave them.
        for pass in 0..2 {
            if pass == 1 && !self.apply_web_effects_after_traversal(store) {
                break;
            }
            let guard = self.shared.lock.read();
            let guards = StylesheetGuards::same(&guard);
            let root_el = SN(self.nodes[root.index()].as_deref().unwrap());
            self.stylist
                .flush(&guards)
                .process_style(root_el, Some(&self.snapshots));
            if pass == 0 && self.sheets_have_relative_selectors {
                self.invalidate_relative_selectors_for_child_lists(store, &child_lists);
                self.invalidate_relative_selectors_for_custom_states(&custom_states_changed);
                self.invalidate_relative_selectors();
            }
            let context = SharedStyleContext {
                traversal_flags: TraversalFlags::empty(),
                stylist: &self.stylist,
                options: GLOBAL_STYLE_DATA.options.clone(),
                guards,
                visited_styles_enabled: false,
                animations: self.animations.clone(),
                current_time_for_animations: self.now,
                snapshot_map: &self.snapshots,
                registered_speculative_painters: &NoPainters,
            };
            let token = RecalcStyle::pre_traverse(root_el, &context);
            if token.should_traverse() {
                let traversal = RecalcStyle {
                    context,
                    stamp: self.flush_count.wrapping_mul(2).wrapping_add(pass),
                };
                style::driver::traverse_dom(&traversal, token, None);
            }
        }
        for opaque in self.snapshots.keys() {
            if let Some(Some(Entry { el: Some(node), .. })) =
                self.nodes.get(opaque.0 - 1).map(|e| e.as_deref())
            {
                node.has_snapshot.store(false, Ordering::Relaxed);
            }
        }
        self.snapshots.clear();
        self.settle_animations();
        thread_state::exit(ThreadState::LAYOUT);
        self.stats.traverse_ns += synced.elapsed().as_nanos() as u64;
        if verify::enabled() {
            self.verify_full(store, root);
        }
    }

    /// Sets the document timeline's time, in seconds. Time only moves forward; when
    /// animations or transitions run, the next flush restyles their elements.
    pub fn set_time(&mut self, seconds: f64) {
        if seconds > self.now {
            self.now = seconds;
            self.time_dirty |= self.animating;
        }
    }

    /// Whether a running animation can move or resize a box: any keyframe animation, or a
    /// transition of a property outside the paint-only ones (colors, shadows, opacity,
    /// filters). Button hover and focus transitions then do not re-run layout per frame.
    fn animating_layout(&self) -> bool {
        let sets = self.animations.sets.read();
        sets.values().any(|set| {
            set.animations
                .iter()
                .any(|a| !matches!(a.state, AnimationState::Finished | AnimationState::Canceled))
                || set.transitions.iter().any(|t| {
                    !matches!(t.state, AnimationState::Finished | AnimationState::Canceled)
                        && !matches!(
                            t.property_animation.property_id(),
                            PropertyDeclarationId::Longhand(
                                LonghandId::Color
                                    | LonghandId::BackgroundColor
                                    | LonghandId::BorderTopColor
                                    | LonghandId::BorderRightColor
                                    | LonghandId::BorderBottomColor
                                    | LonghandId::BorderLeftColor
                                    | LonghandId::OutlineColor
                                    | LonghandId::BoxShadow
                                    | LonghandId::Opacity
                                    | LonghandId::Filter
                            )
                        )
                })
        })
    }

    /// Whether CSS animations or transitions are running or waiting to start.
    pub fn animating(&self) -> bool {
        self.animating
    }

    /// Whether animation frames are needed for events: a transition runs or waits, or a
    /// finite keyframe animation does. Infinite animations take their values on each
    /// read but fire no `animationiteration` without other restyles.
    pub fn needs_ticks(&self) -> bool {
        self.needs_ticks
    }

    /// Whether a style change may start a transition or animation: some stylesheet or
    /// inline style mentions them, or one runs.
    pub fn may_animate(&self) -> bool {
        self.animating || self.sheets_may_animate || self.inline_may_animate
    }

    /// The animation and transition events found since the last call.
    pub fn take_animation_events(&mut self) -> Vec<AnimationEvent> {
        std::mem::take(&mut self.animation_events)
    }

    /// Advances the running animations and transitions to `now` before a traversal, as
    /// Servo's script thread does: starts the ones whose delay ended, iterates and
    /// finishes keyframe animations, finishes transitions, and marks their elements for
    /// restyling so the traversal applies their values at `now`.
    fn tick_animations(&mut self, store: &DocumentStore) {
        let now = self.now;
        let mut animated = Vec::new();
        let mut events = Vec::new();
        let mut sets = self.animations.sets.write();
        for (key, set) in sets.iter_mut() {
            let entry = self
                .nodes
                .get(key.node.0 - 1)
                .and_then(|e| e.as_deref())
                .filter(|entry| is_connected(store, entry.id));
            let Some(entry) = entry else {
                // The element left the document: it is never restyled to cancel them.
                set.animations.clear();
                set.transitions.clear();
                continue;
            };
            // Each event with the time it happened, which orders the tick's events.
            let mut event = |kind, name: String, elapsed: f64, at: f64| {
                events.push((
                    at,
                    AnimationEvent {
                        kind,
                        target: entry.id,
                        name,
                        elapsed,
                        pseudo: key.pseudo_element,
                    },
                ))
            };
            for animation in set.animations.iter_mut() {
                if animation.state == AnimationState::Pending && animation.started_at <= now {
                    animation.state = AnimationState::Running;
                    event(
                        AnimationEventKind::AnimationStart,
                        animation.name.to_string(),
                        0.0,
                        animation.started_at,
                    );
                }
                if animation.iterate_if_necessary(now) {
                    let iteration = match animation.iteration_state {
                        KeyframesIterationState::Infinite(current)
                        | KeyframesIterationState::Finite(current, _) => current,
                    };
                    event(
                        AnimationEventKind::AnimationIteration,
                        animation.name.to_string(),
                        iteration * animation.duration,
                        animation.started_at,
                    );
                }
                if animation.state == AnimationState::Running && animation.has_ended(now) {
                    animation.state = AnimationState::Finished;
                    let iterations = match animation.iteration_state {
                        KeyframesIterationState::Finite(_, max) => max,
                        KeyframesIterationState::Infinite(current) => current,
                    };
                    event(
                        AnimationEventKind::AnimationEnd,
                        animation.name.to_string(),
                        iterations * animation.duration,
                        animation.started_at + animation.duration,
                    );
                }
            }
            for transition in set.transitions.iter_mut() {
                let name = transition
                    .property_animation
                    .property_id()
                    .name()
                    .into_owned();
                if transition.state == AnimationState::Pending && transition.start_time <= now {
                    transition.state = AnimationState::Running;
                    event(
                        AnimationEventKind::TransitionStart,
                        name.clone(),
                        0.0,
                        transition.start_time,
                    );
                }
                if transition.state == AnimationState::Running && transition.has_ended(now) {
                    transition.state = AnimationState::Finished;
                    event(
                        AnimationEventKind::TransitionEnd,
                        name,
                        transition.property_animation.duration,
                        transition.start_time + transition.property_animation.duration,
                    );
                }
            }
            animated.push(entry.id);
        }
        drop(sets);
        events.sort_by(|(a_at, a), (b_at, b)| {
            a_at.total_cmp(b_at)
                .then(a.target.index().cmp(&b.target.index()))
        });
        self.animation_events
            .extend(events.into_iter().map(|(_, event)| event));
        for id in animated {
            if let Some(sty) = self.nodes[id.index()]
                .as_ref()
                .and_then(|e| e.el.as_deref())
            {
                if let Some(mut data) = sty.element_data_mut() {
                    data.hint.insert(RestyleHint::RESTYLE_SELF);
                }
            }
            self.mark_ancestors_dirty(store, id);
        }
    }

    /// After a traversal: reports the transitions it started (`transitionrun`, and
    /// `transitionstart` when they have no delay, as Chromium fires both in one frame)
    /// and the animations and transitions it canceled, then drops finished ones.
    fn settle_animations(&mut self) {
        let now = self.now;
        let mut events = Vec::new();
        let pending_events = &mut self.animation_events;
        let mut sets = self.animations.sets.write();
        for (key, set) in sets.iter_mut() {
            let Some(target) = self
                .nodes
                .get(key.node.0 - 1)
                .and_then(|e| e.as_deref())
                .map(|entry| entry.id)
            else {
                continue;
            };
            let mut event = |kind, name: String, elapsed: f64| {
                events.push(AnimationEvent {
                    kind,
                    target,
                    name,
                    elapsed,
                    pseudo: key.pseudo_element,
                })
            };
            for transition in set.transitions.iter_mut() {
                let name = transition
                    .property_animation
                    .property_id()
                    .name()
                    .into_owned();
                if transition.state == AnimationState::Canceled {
                    let elapsed = (now - transition.start_time)
                        .clamp(0.0, transition.property_animation.duration);
                    event(AnimationEventKind::TransitionCancel, name, elapsed);
                } else if transition.is_new {
                    event(AnimationEventKind::TransitionRun, name.clone(), 0.0);
                    if transition.state == AnimationState::Pending && transition.start_time <= now {
                        transition.state = AnimationState::Running;
                        event(AnimationEventKind::TransitionStart, name, 0.0);
                    }
                }
                transition.is_new = false;
            }
            for animation in set.animations.iter_mut() {
                if animation.state == AnimationState::Canceled {
                    // Canceled before a frame delivered its start: Chromium fires
                    // neither event.
                    let queued = pending_events.iter().position(|e| {
                        e.kind == AnimationEventKind::AnimationStart
                            && e.target == target
                            && e.pseudo == key.pseudo_element
                            && *e.name == *animation.name
                    });
                    if let Some(index) = queued {
                        pending_events.remove(index);
                        continue;
                    }
                    event(
                        AnimationEventKind::AnimationCancel,
                        animation.name.to_string(),
                        0.0,
                    );
                } else if animation.is_new
                    && animation.state == AnimationState::Pending
                    && animation.started_at <= now
                {
                    animation.state = AnimationState::Running;
                    event(
                        AnimationEventKind::AnimationStart,
                        animation.name.to_string(),
                        0.0,
                    );
                }
                animation.is_new = false;
            }
            set.clear_canceled_animations();
        }
        let mut finished = Vec::new();
        sets.retain(|key, set| {
            let keep = !set.is_empty();
            if !keep {
                finished.push(key.node);
            }
            keep
        });
        for node in finished {
            if sets.keys().any(|key| key.node == node) {
                continue;
            }
            if let Some(sty) = self
                .nodes
                .get(node.0 - 1)
                .and_then(|e| e.as_deref())
                .and_then(|e| e.el.as_deref())
            {
                sty.may_have_animations.store(false, Ordering::Relaxed);
            }
        }
        self.animating = sets.values().any(|set| set.needs_animation_ticks());
        let ticking = |state: &AnimationState| {
            matches!(state, AnimationState::Pending | AnimationState::Running)
        };
        self.needs_ticks = sets.values().any(|set| {
            set.transitions.iter().any(|t| ticking(&t.state))
                || set.animations.iter().any(|a| {
                    ticking(&a.state)
                        && matches!(a.iteration_state, KeyframesIterationState::Finite(..))
                })
        });
        drop(sets);
        events.sort_by_key(|event| event.target.index());
        self.animation_events.extend(events);
    }

    /// Invalidates the subjects of `:has()` selectors whose arguments the changes recorded
    /// in snapshots may affect (an attribute on a descendant, say). Stylo's snapshot
    /// invalidation covers an element's own selectors, descendants and siblings; relative
    /// selectors are the embedder's to invalidate, as Gecko does.
    fn invalidate_relative_selectors(&self) {
        use style::invalidation::element::invalidator::SiblingTraversalMap;
        use style::invalidation::element::relative_selector::RelativeSelectorInvalidator;
        let quirks_mode = self.stylist.quirks_mode();
        let snapshots =
            style::invalidation::element::element_wrapper::Snapshots::new(&self.snapshots);
        for opaque in self.snapshots.keys() {
            let Some(Some(entry)) = self.nodes.get(opaque.0 - 1).map(|e| e.as_deref()) else {
                continue;
            };
            if entry.el.is_none() {
                continue;
            }
            let element = dom::SN(entry);
            let Some(snapshot) = self.snapshots.get(&element) else {
                continue;
            };
            let invalidator = RelativeSelectorInvalidator {
                element,
                quirks_mode,
                snapshots: Some(&snapshots),
                invalidated: dom::relative_selector_invalidated,
                sibling_traversal_map: SiblingTraversalMap::default(),
            };
            invalidator.invalidate_relative_selectors_for_this(
                &self.stylist,
                |element, scope, data, quirks_mode, collector| {
                    let map = data.relative_selector_invalidation_map();
                    for name in &snapshot.changed_attrs {
                        if let Some(dependencies) =
                            map.other_attribute_affecting_selectors.get(name)
                        {
                            for dependency in dependencies {
                                collector.add_dependency(dependency, *element, scope);
                            }
                        }
                    }
                    // The old and new ids and classes; dependencies whose compound did
                    // not change are dropped by the collector.
                    let old = |name: &str| {
                        snapshot.attrs.iter().flatten().find_map(|(ident, value)| {
                            (&*ident.local_name.0 == name).then_some(value)
                        })
                    };
                    let mut ids: Vec<Atom> = element.id().cloned().into_iter().collect();
                    if let Some(AttrValue::Atom(id)) = old("id") {
                        ids.push(id.clone());
                    }
                    for id in &ids {
                        if let Some(dependencies) = map.id_to_selector.get(id, quirks_mode) {
                            for dependency in dependencies {
                                collector.add_dependency(dependency, *element, scope);
                            }
                        }
                    }
                    let mut classes: Vec<Atom> = Vec::new();
                    element.each_class(|class| classes.push(class.0.clone()));
                    if let Some(AttrValue::TokenList(_, old_classes)) = old("class") {
                        classes.extend(old_classes.iter().cloned());
                    }
                    for class in &classes {
                        if let Some(dependencies) = map.class_to_selector.get(class, quirks_mode) {
                            for dependency in dependencies {
                                collector.add_dependency(dependency, *element, scope);
                            }
                        }
                    }
                    let changed_state = snapshot
                        .state
                        .map_or(ElementState::empty(), |old| old ^ element.state());
                    if !changed_state.is_empty() {
                        map.state_affecting_selectors.lookup_with_additional(
                            *element,
                            quirks_mode,
                            None,
                            &[],
                            changed_state,
                            |dependency| {
                                if dependency.state.intersects(changed_state) {
                                    collector.add_dependency(&dependency.dep, *element, scope);
                                }
                                true
                            },
                        );
                    }
                },
            );
        }
    }

    /// Invalidates the subjects of `:has()` selectors that elements inserted into or
    /// removed from `child_lists` may affect, along with the `:empty`, `:first-child`,
    /// `:last-child` and `:nth-*()` arguments the changes may flip. This follows Gecko's
    /// `RestyleManager` and its `Servo_StyleSet_MaybeInvalidateRelativeSelectorFor*`
    /// glue, run once per changed child list at flush time instead of per mutation.
    fn invalidate_relative_selectors_for_child_lists(
        &self,
        store: &DocumentStore,
        child_lists: &[(NodeId, Vec<NodeId>)],
    ) {
        use selectors::matching::ElementSelectorFlags as Flags;
        use selectors::Element as _;
        use style::invalidation::element::invalidation_map::TSStateForInvalidation as Ts;
        use style::invalidation::element::invalidator::SiblingTraversalMap;
        use style::invalidation::element::relative_selector::{
            DomMutationOperation, RelativeSelectorInvalidator,
        };
        if child_lists.is_empty() {
            return;
        }
        let stylist = &self.stylist;
        let quirks_mode = stylist.quirks_mode();
        let entry = |id: NodeId| -> Option<dom::SN<'_>> {
            store.node(id).ok()?;
            self.nodes
                .get(id.index())
                .and_then(|e| e.as_deref())
                .filter(|e| e.id == id)
                .map(dom::SN)
        };
        let element = |id: NodeId| entry(id).filter(|e| e.as_element().is_some());
        let invalidator = |element, sibling_traversal_map| RelativeSelectorInvalidator {
            element,
            quirks_mode,
            snapshots: None,
            invalidated: dom::relative_selector_invalidated,
            sibling_traversal_map,
        };
        let mutation = |e, map, subtree, inherited, operation| {
            invalidator(e, map).invalidate_relative_selectors_for_dom_mutation(
                subtree, stylist, inherited, operation,
            );
        };
        let inherit = |parent: Option<dom::SN<'_>>, prev: Option<dom::SN<'_>>| {
            let mut inherited = Flags::empty();
            if let Some(parent) = parent {
                inherited |= parent
                    .relative_selector_search_direction()
                    .intersection(Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_ANCESTOR);
            }
            if let Some(prev) = prev {
                inherited |= prev
                    .relative_selector_search_direction()
                    .intersection(Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_ANCESTOR_SIBLING);
            }
            inherited
        };
        let tree_structural = |e, state: Ts| {
            invalidator(e, SiblingTraversalMap::default()).invalidate_relative_selectors_for_this(
                stylist,
                |element, scope, data, quirks_mode, collector| {
                    data.relative_invalidation_map_attributes()
                        .ts_state_to_selector
                        .lookup_with_additional(
                            *element,
                            quirks_mode,
                            None,
                            &[],
                            ElementState::empty(),
                            |dependency| {
                                if dependency.state.intersects(state) {
                                    collector.add_dependency(&dependency.dep, *element, scope);
                                }
                                true
                            },
                        );
                },
            );
        };

        // What each list lost and gained. A kept element whose order changed counts as
        // removed and inserted again.
        let mut removed_links = rustc_hash::FxHashMap::default();
        let mut lists = Vec::with_capacity(child_lists.len());
        for (parent, old) in child_lists {
            let Some(parent_el) = element(*parent) else {
                continue;
            };
            let new = &parent_el.sty().children;
            let new_set: rustc_hash::FxHashSet<NodeId> = new.iter().copied().collect();
            let old_set: rustc_hash::FxHashSet<NodeId> = old.iter().copied().collect();
            let reordered = !old
                .iter()
                .filter(|c| new_set.contains(c))
                .eq(new.iter().filter(|c| old_set.contains(c)));
            let mut removed = Vec::new();
            for (i, &child) in old.iter().enumerate() {
                if reordered || !new_set.contains(&child) {
                    let alive = |id: &NodeId| store.node(*id).is_ok();
                    removed_links.insert(
                        child,
                        dom::OldLinks {
                            parent: *parent,
                            prev: i.checked_sub(1).map(|j| old[j]).filter(alive),
                            next: old.get(i + 1).copied().filter(alive),
                        },
                    );
                    removed.push(child);
                }
            }
            let inserted: Vec<NodeId> = new
                .iter()
                .copied()
                .filter(|c| reordered || !old_set.contains(c))
                .collect();
            lists.push((parent_el, old, removed, inserted));
        }

        // Removals, with each removed node back in its old place.
        self.shared.removed.set(&removed_links);
        for (_, _, removed, _) in &lists {
            for &id in removed {
                let Some(e) = element(id) else {
                    continue;
                };
                let search_direction = e.relative_selector_search_direction();
                if search_direction.is_empty() {
                    continue;
                }
                let (prev, next) = (e.prev_sibling_element(), e.next_sibling_element());
                let inherited = inherit(selectors::Element::parent_element(&e), prev);
                if inherited.is_empty() {
                    continue;
                }
                if let Some(next) = next {
                    // The removed element may have been the one the search matched, so
                    // the next sibling continues the search path.
                    next.apply_selector_flags(search_direction);
                }
                if let (Some(prev), Some(next)) = (prev, next) {
                    let map =
                        SiblingTraversalMap::new(prev, prev.prev_sibling_element(), Some(next));
                    mutation(
                        prev,
                        map,
                        false,
                        Flags::empty(),
                        DomMutationOperation::SideEffectPrevSibling,
                    );
                    let map =
                        SiblingTraversalMap::new(next, Some(prev), next.next_sibling_element());
                    mutation(
                        next,
                        map,
                        false,
                        Flags::empty(),
                        DomMutationOperation::SideEffectNextSibling,
                    );
                }
                let map = SiblingTraversalMap::default();
                mutation(e, map, true, inherited, DomMutationOperation::Remove);
            }
        }
        self.shared.removed.set(std::ptr::null());

        for (parent, old, _, inserted) in &lists {
            for &id in inserted {
                let Some(e) = element(id) else {
                    continue;
                };
                let inherited = inherit(
                    selectors::Element::parent_element(&e),
                    e.prev_sibling_element(),
                );
                if inherited.is_empty() {
                    continue;
                }
                if let (Some(prev), Some(next)) =
                    (e.prev_sibling_element(), e.next_sibling_element())
                {
                    if !prev.relative_selector_search_direction().is_empty() {
                        // The inserted element may bridge a gap in a sibling search path.
                        e.apply_selector_flags(Flags::RELATIVE_SELECTOR_SEARCH_DIRECTION_SIBLING);
                        // Pretend the inserted element is not there.
                        let map =
                            SiblingTraversalMap::new(prev, prev.prev_sibling_element(), Some(next));
                        mutation(
                            prev,
                            map,
                            false,
                            Flags::empty(),
                            DomMutationOperation::SideEffectPrevSibling,
                        );
                        let map =
                            SiblingTraversalMap::new(next, Some(prev), next.next_sibling_element());
                        mutation(
                            next,
                            map,
                            false,
                            Flags::empty(),
                            DomMutationOperation::SideEffectNextSibling,
                        );
                    }
                }
                mutation(
                    e,
                    SiblingTraversalMap::default(),
                    true,
                    inherited,
                    DomMutationOperation::Insert,
                );
            }

            // Tree-structural pseudo-classes in `:has()` arguments.
            let elements_of = |list: &[NodeId]| -> Vec<dom::SN<'_>> {
                list.iter().filter_map(|&c| element(c)).collect()
            };
            let old_elements: Vec<NodeId> = old
                .iter()
                .copied()
                .filter(|&c| element(c).is_some())
                .collect();
            let new_elements = elements_of(&parent.sty().children);
            if old_elements.is_empty() || new_elements.is_empty() {
                // Conservatively: text children are not compared.
                tree_structural(*parent, Ts::EMPTY);
            }
            let ids = |e: &dom::SN<'_>| e.0.id;
            let old_first = old_elements.first().copied();
            let old_last = old_elements.last().copied();
            let new_first = new_elements.first().map(ids);
            let new_last = new_elements.last().map(ids);
            if old_first != new_first {
                // The new edge element, and the old one if it is still a child.
                let old_first = old_first.filter(|e| parent.sty().children.contains(e));
                for e in [new_first, old_first]
                    .into_iter()
                    .flatten()
                    .filter_map(element)
                {
                    tree_structural(e, Ts::NTH_EDGE_FIRST);
                }
            }
            if old_last != new_last {
                // The new edge element, and the old one if it is still a child.
                let old_last = old_last.filter(|e| parent.sty().children.contains(e));
                for e in [new_last, old_last]
                    .into_iter()
                    .flatten()
                    .filter_map(element)
                {
                    tree_structural(e, Ts::NTH_EDGE_LAST);
                }
            }
            let flags =
                Flags::from_bits_retain(parent.sty().selector_flags.load(Ordering::Relaxed));
            if flags.intersects(Flags::HAS_SLOW_SELECTOR_NTH | Flags::HAS_SLOW_SELECTOR_NTH_OF) {
                for e in new_elements {
                    tree_structural(e, Ts::NTH);
                }
            }
        }
    }

    /// A styled element's style node.
    fn styled_element_mut(&mut self, id: NodeId) -> Option<&mut StyNode> {
        let entry = self.nodes.get_mut(id.index())?.as_deref_mut()?;
        if entry.id != id {
            return None;
        }
        entry.el.as_deref_mut().filter(|sty| sty.is_styled())
    }

    /// Invalidates the subjects of `:has()` selectors whose arguments test custom states
    /// that changed, as Gecko's `MaybeInvalidateRelativeSelectorCustomStateDependency`.
    fn invalidate_relative_selectors_for_custom_states(&self, changes: &[(NodeId, Vec<Atom>)]) {
        use style::invalidation::element::invalidator::SiblingTraversalMap;
        use style::invalidation::element::relative_selector::RelativeSelectorInvalidator;
        for (id, states) in changes {
            let Some(Some(entry)) = self.nodes.get(id.index()).map(|e| e.as_deref()) else {
                continue;
            };
            if entry.id != *id || entry.el.as_deref().is_none_or(|sty| !sty.is_styled()) {
                continue;
            }
            let invalidator = RelativeSelectorInvalidator {
                element: dom::SN(entry),
                quirks_mode: self.stylist.quirks_mode(),
                snapshots: None,
                invalidated: dom::relative_selector_invalidated,
                sibling_traversal_map: SiblingTraversalMap::default(),
            };
            invalidator.invalidate_relative_selectors_for_this(
                &self.stylist,
                |element, scope, data, _, collector| {
                    let map = data.relative_selector_invalidation_map();
                    for state in states {
                        if let Some(dependencies) = map
                            .custom_state_affecting_selectors
                            .get(AtomIdent::cast(state))
                        {
                            for dependency in dependencies {
                                collector.add_dependency(dependency, *element, scope);
                            }
                        }
                    }
                },
            );
        }
    }

    fn ensure_entry(&mut self, id: NodeId) {
        let index = id.index();
        if self.nodes.len() <= index {
            self.nodes.resize_with(index + 1, || None);
        }
        if self.nodes[index]
            .as_ref()
            .is_none_or(|e| e.id != id || e.el.is_some())
        {
            self.nodes[index] = Some(Box::new(Entry {
                id,
                shared: &*self.shared,
                el: None,
            }));
        }
    }

    /// Syncs `root` and everything below it.
    fn sync_subtree(&mut self, store: &DocumentStore, root: NodeId, focus_within: &[NodeId]) {
        let mut stack = vec![root];
        while let Some(id) = stack.pop() {
            match self.sync_node(store, id, focus_within) {
                Some(synced) => {
                    if synced.affects_descendants {
                        self.restyle_subtree(store, id);
                    }
                    let start = stack.len();
                    let mut child = store.node(id).ok().and_then(|n| n.first_child);
                    while let Some(c) = child {
                        stack.push(c);
                        child = store.node(c).ok().and_then(|n| n.next_sibling);
                    }
                    stack[start..].reverse();
                    if let Some(shadow_root) = store.shadow_root_of(id) {
                        stack.push(shadow_root);
                    }
                }
                None => {
                    self.ensure_entry(id);
                    if store.shadow_host_of(id).is_some() {
                        let mut child = store.node(id).ok().and_then(|n| n.first_child);
                        while let Some(c) = child {
                            stack.push(c);
                            child = store.node(c).ok().and_then(|n| n.next_sibling);
                        }
                    }
                }
            }
        }
    }

    /// Syncs one element's attributes, state and child list with the store, recording
    /// what Stylo needs to invalidate. Returns `None` for non-elements.
    fn sync_node(
        &mut self,
        store: &DocumentStore,
        id: NodeId,
        focus_within: &[NodeId],
    ) -> Option<Synced> {
        let node = store.node(id).ok()?;
        let NodeKind::Element(element) = &node.kind else {
            return None;
        };
        let index = id.index();
        if self.nodes.len() <= index {
            self.nodes.resize_with(index + 1, || None);
        }
        if self.synced_in.len() <= index {
            self.synced_in.resize(index + 1, 0);
        }
        self.synced_in[index] = self.flush_count;
        // Compare with the synced copy in place, and copy only what changed.
        let existing = match self.nodes[index].as_deref() {
            Some(Entry {
                id: existing,
                el: Some(sty),
                ..
            }) if *existing == id && sty.local == element.local_name => Some(sty),
            _ => None,
        };
        let fresh = existing.is_none();
        let children_changed = existing.is_none_or(|sty| {
            let mut synced = sty.children.iter();
            let mut child = node.first_child;
            while let Some(c) = child {
                if synced.next() != Some(&c) {
                    return true;
                }
                child = store.node(c).ok().and_then(|n| n.next_sibling);
            }
            synced.next().is_some()
        });
        let attrs_changed = existing.is_none_or(|sty| {
            sty.attrs.len() != element.attributes.len()
                || !sty
                    .attrs
                    .iter()
                    .zip(element.attributes.iter())
                    .all(|((a, av), (b, bv))| &**a == b && av == bv)
        });
        let custom_states_changed_any = existing.is_none_or(|sty| {
            let new = store.custom_states(id);
            sty.custom_states.len() != new.len()
                || !sty
                    .custom_states
                    .iter()
                    .zip(new)
                    .all(|(a, b)| &**a == b.as_str())
        });
        let local = match existing {
            Some(sty) => sty.local.clone(),
            None => element.local_name.clone(),
        };
        let ns = namespace(element.namespace);
        let children: Vec<NodeId> = if children_changed {
            let mut children = Vec::new();
            let mut child = node.first_child;
            while let Some(c) = child {
                children.push(c);
                child = store.node(c).ok().and_then(|n| n.next_sibling);
            }
            children
        } else {
            Vec::new()
        };
        // A value change keeps the names in order: update the synced copy in place
        // below instead of building a new list.
        let in_place = attrs_changed
            && existing.is_some_and(|sty| {
                sty.attrs.len() == element.attributes.len()
                    && sty
                        .attrs
                        .iter()
                        .zip(element.attributes.iter())
                        .all(|((a, _), (b, _))| &**a == b)
            });
        let attrs: Vec<(LocalName, String)> = if attrs_changed && !in_place {
            element
                .attributes
                .entries()
                .iter()
                .map(|attribute| (attribute.name.clone(), attribute.value.to_string()))
                .collect()
        } else {
            Vec::new()
        };
        if attrs_changed
            && !self.inline_may_animate
            && element
                .attributes
                .iter()
                .any(|(n, v)| n == "style" && sheets::mentions_animation(v))
        {
            self.inline_may_animate = true;
        }
        let state = element_state(store, id, &local, &ns, &element.attributes, focus_within);
        if ns == ns!(html)
            && (forms::has_dependent_state(&local)
                || forms::is_form_associated_custom_element(store, id, &local))
        {
            self.stateful.insert(id);
        }
        let mut affects_descendants = false;
        let custom_states: Vec<Atom> = if custom_states_changed_any {
            store
                .custom_states(id)
                .iter()
                .map(|state| Atom::from(state.as_str()))
                .collect()
        } else {
            Vec::new()
        };
        let mut dirty = false;
        let mut added;
        let mut custom_states_changed = Vec::new();
        if fresh {
            let mut sty = StyNode::new(local, ns);
            sty.containing_shadow = self.containing_shadow_of(store, node.parent);
            apply_attrs(
                &mut sty,
                attrs,
                &self.shared.lock,
                &self.url,
                quirks_mode(store),
            );
            sty.state = state;
            sty.custom_states = custom_states;
            sty.children = children.clone();
            sty.shadow_root = store.shadow_root_of(id);
            self.nodes[index] = Some(Box::new(Entry {
                id,
                shared: &*self.shared,
                el: Some(Box::new(sty)),
            }));
            added = children.clone();
            dirty = true;
        } else {
            let conservative_children = self.sheets_have_relative_selectors;
            let containing_shadow = self.containing_shadow_of(store, node.parent);
            let sty = self.nodes[index]
                .as_mut()
                .unwrap()
                .el
                .as_deref_mut()
                .unwrap();
            sty.containing_shadow = containing_shadow;
            let state_changed = sty.state != state;
            // An unstyled element (under `display: none`) can still match a `:has()`
            // argument, so it needs a snapshot when a sheet uses `:has()`.
            let changed = if !attrs_changed {
                Vec::new()
            } else if in_place {
                sty.attrs
                    .iter()
                    .zip(element.attributes.iter())
                    .filter(|((_, a), (_, b))| a != b)
                    .map(|((name, _), _)| GenericAtomIdent(name.clone()))
                    .collect()
            } else {
                changed_attr_names(&sty.attrs, &attrs)
            };
            let style_changed = changed.iter().any(|n| n.0 == local_name!("style"));
            affects_descendants = changed
                .iter()
                .any(|n| matches!(&*n.0, "lang" | "dir" | "contenteditable"));
            if (attrs_changed || state_changed) && (sty.is_styled() || conservative_children) {
                let snapshot = ServoElementSnapshot {
                    state: Some(sty.state),
                    attrs: attrs_changed.then(|| snapshot_attrs(&sty.attrs)),
                    changed_attrs: changed.clone(),
                    class_changed: attrs_changed,
                    id_changed: attrs_changed,
                    other_attributes_changed: attrs_changed,
                };
                self.snapshots
                    .insert(style::dom::OpaqueNode(index + 1), snapshot);
                sty.has_snapshot.store(true, Ordering::Relaxed);
                sty.snapshot_handled.store(false, Ordering::Relaxed);
                dirty = true;
            }
            if attrs_changed {
                let had_hints = sty.hints.is_some();
                let had_cell_style = sty.cell_style.is_some();
                if in_place {
                    for ((_, value), (_, new)) in
                        sty.attrs.iter_mut().zip(element.attributes.iter())
                    {
                        if value != new {
                            value.clear();
                            value.push_str(new);
                        }
                    }
                    derive_from_attrs(
                        sty,
                        Some(&changed),
                        &self.shared.lock,
                        &self.url,
                        quirks_mode(store),
                    );
                } else {
                    apply_attrs(sty, attrs, &self.shared.lock, &self.url, quirks_mode(store));
                }
                // Snapshots only drive selector invalidation; a new style attribute or
                // presentational attribute needs its own hint, as in Servo.
                if had_hints || sty.hints.is_some() {
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::RESTYLE_SELF);
                    }
                    dirty = true;
                }
                if had_cell_style || sty.cell_style.is_some() {
                    // The cells under this table cascade its padding.
                    affects_descendants = true;
                }
                if style_changed {
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::RESTYLE_STYLE_ATTRIBUTE);
                    }
                    dirty = true;
                }
            }
            sty.state = state;
            let shadow_root = store.shadow_root_of(id);
            let shadow_attached = sty.shadow_root != shadow_root;
            sty.shadow_root = shadow_root;
            if shadow_attached {
                if let Some(mut data) = sty.element_data_mut() {
                    data.hint.insert(RestyleHint::restyle_subtree());
                }
                sty.dirty_descendants.store(true, Ordering::Relaxed);
                dirty = true;
            }
            if custom_states_changed_any {
                if sty.is_styled() {
                    // Servo's snapshots do not record custom states, so restyle what
                    // `:state()` can reach outside `:has()`: the element, its
                    // descendants and its siblings (`:state(a) ~ b`, `:nth-child(of)`).
                    custom_states_changed = sty
                        .custom_states
                        .iter()
                        .filter(|s| !custom_states.contains(s))
                        .chain(
                            custom_states
                                .iter()
                                .filter(|s| !sty.custom_states.contains(s)),
                        )
                        .cloned()
                        .collect();
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::restyle_subtree());
                    }
                    dirty = true;
                }
                sty.custom_states = custom_states;
            }
            if children_changed {
                if conservative_children && sty.is_styled() {
                    self.child_lists.push((id, sty.children.clone()));
                }
                added = children
                    .iter()
                    .copied()
                    .filter(|c| !sty.children.contains(c))
                    .collect();
                // New children are styled because they have no data. Existing children
                // only need restyling when a selector depends on sibling position or
                // emptiness, which Stylo records as selector flags on this element.
                // `:has()` subjects the change affects are invalidated at flush time
                // (`invalidate_relative_selectors_for_child_lists`).
                let flags = selectors::matching::ElementSelectorFlags::from_bits_retain(
                    sty.selector_flags.load(Ordering::Relaxed),
                );
                if !flags.is_empty() {
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::restyle_subtree());
                    }
                }
                sty.children = children.clone();
                sty.dirty_descendants.store(true, Ordering::Relaxed);
                dirty = true;
            } else {
                added = Vec::new();
            }
            if shadow_attached {
                added.extend(shadow_root);
            }
        }
        if !custom_states_changed.is_empty() {
            if let Some(parent) = node.parent.and_then(|p| self.styled_element_mut(p)) {
                if let Some(mut data) = parent.element_data_mut() {
                    data.hint.insert(RestyleHint::restyle_subtree());
                }
                parent.dirty_descendants.store(true, Ordering::Relaxed);
            }
            if self.sheets_have_relative_selectors {
                self.custom_states_changed.push((id, custom_states_changed));
            }
        }
        if dirty {
            self.sync_changes += 1;
            self.mark_ancestors_dirty(store, id);
        }
        for c in &children {
            if !matches!(store.node(*c).map(|n| &n.kind), Ok(NodeKind::Element(_))) {
                self.ensure_entry(*c);
            }
        }
        Some(Synced {
            added,
            affects_descendants,
        })
    }

    /// The shadow root containing a node whose DOM parent is `parent`, from the
    /// parent's synced entry (parents sync before their children).
    fn containing_shadow_of(
        &self,
        store: &DocumentStore,
        parent: Option<NodeId>,
    ) -> Option<NodeId> {
        let parent = parent?;
        if store.shadow_host_of(parent).is_some() {
            return Some(parent);
        }
        match self.nodes.get(parent.index()).and_then(|e| e.as_deref()) {
            Some(Entry {
                id, el: Some(sty), ..
            }) if *id == parent => sty.containing_shadow,
            _ => None,
        }
    }

    /// The parent in the flat tree Stylo traverses: a slotted node's slot, a shadow
    /// root's host, otherwise the DOM parent.
    fn flat_parent(&self, store: &DocumentStore, id: NodeId) -> Option<NodeId> {
        if let Some(slot) = self.shadow.assigned.get(&id) {
            return Some(*slot);
        }
        let parent = store.node(id).ok()?.parent?;
        Some(store.shadow_host_of(parent).unwrap_or(parent))
    }

    fn mark_ancestors_dirty(&self, store: &DocumentStore, id: NodeId) {
        let mut parent = self.flat_parent(store, id);
        while let Some(p) = parent {
            if let Some(Some(Entry {
                id, el: Some(sty), ..
            })) = self.nodes.get(p.index()).map(|e| e.as_deref())
            {
                if *id == p {
                    sty.dirty_descendants.store(true, Ordering::Relaxed);
                }
            }
            parent = self.flat_parent(store, p);
        }
    }

    fn restyle_subtree(&self, store: &DocumentStore, id: NodeId) {
        if let Some(Some(Entry {
            id: entry_id,
            el: Some(sty),
            ..
        })) = self.nodes.get(id.index()).map(|e| e.as_deref())
        {
            if *entry_id == id {
                if let Some(mut data) = sty.element_data_mut() {
                    data.hint.insert(RestyleHint::restyle_subtree());
                }
                sty.dirty_descendants.store(true, Ordering::Relaxed);
            }
        }
        self.mark_ancestors_dirty(store, id);
    }

    /// Assigns each host's children to its shadow tree's slots by name, and restyles
    /// whatever moved. Manual slot assignment is not supported.
    fn assign_slots(&mut self, store: &DocumentStore) {
        let mut assigned = rustc_hash::FxHashMap::default();
        let mut slots: rustc_hash::FxHashMap<NodeId, Vec<NodeId>> =
            rustc_hash::FxHashMap::default();
        for (host, root) in store.shadow_hosts() {
            if !is_connected(store, host) {
                continue;
            }
            // Slots of this shadow tree in tree order (not descending into nested trees,
            // which are separate fragments), first slot per name.
            let mut by_name: Vec<(String, NodeId)> = Vec::new();
            let mut stack = vec![root];
            while let Some(id) = stack.pop() {
                let Ok(node) = store.node(id) else { continue };
                if let NodeKind::Element(element) = &node.kind {
                    if element.namespace == ElementNamespace::Html
                        && element.local_name == html5ever::local_name!("slot")
                    {
                        let name = element
                            .attributes
                            .get("name")
                            .map(str::to_owned)
                            .unwrap_or_default();
                        if !by_name.iter().any(|(n, _)| *n == name) {
                            by_name.push((name, id));
                        }
                        slots.entry(id).or_default();
                    }
                }
                let mut children = Vec::new();
                let mut child = node.first_child;
                while let Some(c) = child {
                    children.push(c);
                    child = store.node(c).ok().and_then(|n| n.next_sibling);
                }
                stack.extend(children.into_iter().rev());
            }
            let mut child = store.node(host).ok().and_then(|n| n.first_child);
            while let Some(c) = child {
                let node = store.node(c).unwrap();
                let name = match &node.kind {
                    NodeKind::Element(element) => Some(
                        element
                            .attributes
                            .get("slot")
                            .map(str::to_owned)
                            .unwrap_or_default(),
                    ),
                    NodeKind::Text(_) => Some(String::new()),
                    _ => None,
                };
                if let Some(slot) = name.and_then(|name| {
                    by_name
                        .iter()
                        .find(|(n, _)| *n == name)
                        .map(|(_, slot)| *slot)
                }) {
                    assigned.insert(c, slot);
                    slots.entry(slot).or_default().push(c);
                }
                child = node.next_sibling;
            }
        }
        let mut moved: Vec<NodeId> = Vec::new();
        for (node, slot) in &assigned {
            if self.shadow.assigned.get(node) != Some(slot) {
                moved.push(*node);
            }
        }
        for node in self.shadow.assigned.keys() {
            if !assigned.contains_key(node) {
                moved.push(*node);
            }
        }
        let changed_slots: Vec<NodeId> = slots
            .iter()
            .filter(|(slot, nodes)| self.shadow.slots.get(slot) != Some(nodes))
            .map(|(slot, _)| *slot)
            .collect();
        self.shadow.assigned = assigned;
        self.shadow.slots = slots;
        for node in moved.into_iter().chain(changed_slots) {
            if is_connected(store, node) {
                self.restyle_subtree(store, node);
            }
        }
    }

    /// Stylo's computed values for an element in the styled document tree, as of the last
    /// `flush`; `None` for non-elements and elements outside it. Elements inside
    /// `display: none` subtrees are resolved on demand. This is the read API for
    /// consumers such as layout; call `flush` first.
    pub fn computed_values(
        &self,
        store: &DocumentStore,
        id: NodeId,
    ) -> Option<Arc<ComputedValues>> {
        let entry = self.nodes.get(id.index())?.as_deref()?;
        if entry.id != id {
            return None;
        }
        let sty = entry.el.as_deref()?;
        self.shared.store.set(store);
        self.shared.nodes.set(&self.nodes);
        self.shared.shadow.set(&*self.shadow);
        if let Some(primary) = sty
            .element_data()
            .and_then(|d| d.styles.get_primary().cloned())
        {
            return Some(primary);
        }
        // Not styled by the traversal: inside a display:none subtree. Resolve on demand.
        Some(self.resolve_on_demand(entry, None).primary().clone())
    }

    /// Resolves the styles of `entry` (and of its unstyled ancestors) outside the
    /// traversal, with its eager pseudo-elements resolved even where they generate no
    /// box. `pseudo` only tells Stylo's debug checks why an already-styled element is
    /// resolved again.
    fn resolve_on_demand(
        &self,
        entry: &Entry,
        pseudo: Option<&PseudoElement>,
    ) -> style::data::ElementStyles {
        thread_state::enter(ThreadState::LAYOUT);
        let guard = self.shared.lock.read();
        let shared = SharedStyleContext {
            traversal_flags: TraversalFlags::empty(),
            stylist: &self.stylist,
            options: GLOBAL_STYLE_DATA.options.clone(),
            guards: StylesheetGuards::same(&guard),
            visited_styles_enabled: false,
            animations: self.animations.clone(),
            current_time_for_animations: self.now,
            snapshot_map: &self.snapshots,
            registered_speculative_painters: &NoPainters,
        };
        let styles = {
            let mut thread_local = ThreadLocalStyleContext::new();
            let mut context = StyleContext {
                shared: &shared,
                thread_local: &mut thread_local,
            };
            resolve_style(&mut context, SN(entry), RuleInclusion::All, pseudo, None)
        };
        drop(guard);
        thread_state::exit(ThreadState::LAYOUT);
        styles
    }

    /// The computed style of `id`'s `pseudo` pseudo-element, as getComputedStyle(element,
    /// pseudo) reports it whether or not the pseudo-element generates a box, or `None`
    /// when `id` has no style or `pseudo` names no pseudo-element.
    pub fn pseudo_computed_values(
        &self,
        store: &DocumentStore,
        id: NodeId,
        pseudo: &str,
    ) -> Option<Arc<ComputedValues>> {
        let pseudo = pseudo_element(pseudo)?;
        let originating = self.computed_values(store, id)?;
        let entry = self.nodes.get(id.index())?.as_deref()?;
        let matched = if pseudo.is_eager() {
            // The traversal keeps the eager pseudo-elements that generate a box, with their
            // running transitions and animations, which Chromium reports. Resolve the others.
            let stored = entry
                .el
                .as_ref()?
                .element_data()
                .and_then(|d| d.styles.pseudos.get(&pseudo).cloned());
            stored.or_else(|| {
                let styles = self.resolve_on_demand(entry, Some(&PseudoElement::Before));
                styles.pseudos.get(&pseudo).cloned()
            })
        } else {
            thread_state::enter(ThreadState::LAYOUT);
            let guard = self.shared.lock.read();
            let style = self.stylist.lazily_compute_pseudo_element_style(
                &StylesheetGuards::same(&guard),
                SN(entry),
                &pseudo,
                RuleInclusion::All,
                &originating,
                false,
                None,
            );
            drop(guard);
            thread_state::exit(ThreadState::LAYOUT);
            style
        };
        Some(matched.unwrap_or_else(|| self.unmatched_pseudo(entry, &pseudo, &originating)))
    }

    /// The style of a pseudo-element no rule matches: what it inherits.
    fn unmatched_pseudo(
        &self,
        entry: &Entry,
        pseudo: &PseudoElement,
        originating: &ComputedValues,
    ) -> Arc<ComputedValues> {
        thread_state::enter(ThreadState::LAYOUT);
        let guard = self.shared.lock.read();
        let inputs = style::context::CascadeInputs {
            rules: Some(self.stylist.rule_tree().root().clone()),
            ..Default::default()
        };
        let style = self.stylist.compute_pseudo_element_style_with_inputs(
            inputs,
            pseudo,
            &StylesheetGuards::same(&guard),
            Some(originating),
            Some(SN(entry)),
        );
        drop(guard);
        thread_state::exit(ThreadState::LAYOUT);
        style
    }

    /// checkVisibility()'s style checks for `id`, walking the flat tree in one call:
    /// false for `display: contents` on it or `display: none` on it or an ancestor (when
    /// `check_display`, i.e. without layout boxes), `content-visibility: hidden` on an
    /// ancestor, `opacity: 0` on it or an ancestor (when `check_opacity`), or a
    /// `visibility` other than visible on it (when `check_visibility`). Reads the values
    /// getComputedStyle reports, as the runtime's walk did.
    pub fn check_visibility(
        &self,
        store: &DocumentStore,
        id: NodeId,
        check_display: bool,
        check_opacity: bool,
        check_visibility: bool,
    ) -> bool {
        use style::values::computed::Display;
        // The typed values rule most elements out; a possible match is confirmed with the
        // serialized value, which is what the checks compare.
        let is = |element: NodeId, property: &str, expected: &str| {
            self.value(store, element, property).as_deref() == Some(expected)
        };
        let Some(own) = self.computed_values(store, id) else {
            return true;
        };
        // content-visibility is carried (see `carried`): its computed value is its
        // carrier's, trimmed.
        let content_visibility = carried::carrier("content-visibility");
        let content_visibility = PropertyDeclarationId::Custom(
            &style::custom_properties::Name::from(&content_visibility[2..]),
        );
        if check_display
            && own.get_box().display == Display::Contents
            && is(id, "display", "contents")
        {
            return false;
        }
        let mut current = Some(id);
        while let Some(element) = current {
            if !matches!(
                store.node(element).map(|n| &n.kind),
                Ok(NodeKind::Element(_))
            ) {
                break;
            }
            let Some(styles) = self.computed_values(store, element) else {
                break;
            };
            if check_display && styles.get_box().display.is_none() && is(element, "display", "none")
            {
                return false;
            }
            if element != id
                && styles
                    .computed_value_to_string(content_visibility)
                    .trim()
                    .eq("hidden")
            {
                return false;
            }
            if check_opacity && styles.get_effects().opacity <= 0.0 && is(element, "opacity", "0") {
                return false;
            }
            current = self.flat_parent(store, element);
        }
        if check_visibility {
            use style::computed_values::visibility::T as Visibility;
            if own.get_inherited_box().visibility != Visibility::Visible {
                let visibility = self.value(store, id, "visibility");
                return !matches!(visibility.as_deref(), Some("hidden" | "collapse"));
            }
        }
        true
    }

    /// getComputedStyle's value of `property` for `id`'s `pseudo` pseudo-element.
    pub fn pseudo_value(
        &self,
        store: &DocumentStore,
        id: NodeId,
        pseudo: &str,
        property: &str,
    ) -> Option<String> {
        let styles = self.pseudo_computed_values(store, id, pseudo)?;
        if let Some(value) = Self::carried_value(&styles, property) {
            return Some(value);
        }
        let Ok(property_id) = PropertyId::parse_enabled_for_all_content(property) else {
            return Some(String::new());
        };
        Some(serialize_property(&styles, property, &property_id))
    }

    /// Every enabled longhand of `id`'s `pseudo` pseudo-element and its value.
    pub fn pseudo_all_values(
        &self,
        store: &DocumentStore,
        id: NodeId,
        pseudo: &str,
    ) -> Option<Vec<String>> {
        let styles = self.pseudo_computed_values(store, id, pseudo)?;
        let mut out = Vec::new();
        for name in property_names() {
            if let Ok(pid) = PropertyId::parse_enabled_for_all_content(name) {
                out.push((*name).to_owned());
                out.push(serialize_property(&styles, name, &pid));
            }
        }
        for name in carried::computed_names() {
            out.push(name.to_owned());
            out.push(Self::carried_value(&styles, name).unwrap_or_default());
        }
        Some(out)
    }

    /// The children of `id` in the flat tree as of the last flush, as Stylo traverses
    /// it: a shadow host's shadow root children, a slot's assigned nodes (its own
    /// children when none are assigned), else its children. For layout.
    #[cfg(feature = "layout")]
    pub fn flat_children(&self, store: &DocumentStore, id: NodeId, out: &mut Vec<NodeId>) {
        let first = if let Some(root) = store.shadow_root_of(id) {
            store.node(root).ok().and_then(|n| n.first_child)
        } else {
            if let Some(assigned) = self.shadow.slots.get(&id).filter(|a| !a.is_empty()) {
                out.extend_from_slice(assigned);
                return;
            }
            store.node(id).ok().and_then(|n| n.first_child)
        };
        let mut child = first;
        while let Some(c) = child {
            out.push(c);
            child = store.node(c).ok().and_then(|n| n.next_sibling);
        }
    }

    /// The style of an anonymous block box whose parent box has `parent`'s style.
    #[cfg(feature = "layout")]
    pub fn anonymous_box_style(&self, parent: &ComputedValues) -> Arc<ComputedValues> {
        let guard = self.shared.lock.read();
        self.stylist.style_for_anonymous::<SN<'_>>(
            &StylesheetGuards::same(&guard),
            &style::selector_parser::PseudoElement::ServoAnonymousBox,
            parent,
        )
    }

    /// The resolved value of `property` for an element synced by the last flush, or
    /// `None` when the element is not in the styled tree.
    pub fn value(&self, store: &DocumentStore, id: NodeId, property: &str) -> Option<String> {
        let styles = self.computed_values(store, id)?;
        if let Some(value) = Self::carried_value(&styles, property) {
            return Some(value);
        }
        let Ok(property_id) = PropertyId::parse_enabled_for_all_content(property) else {
            return Some(String::new());
        };
        if let Some(value) = self.resolved_min_size(store, id, &styles, property) {
            return Some(value);
        }
        // `-webkit-user-select` is an alias, so it inherits as `user-select` does.
        if property_id.longhand_id() == Some(LonghandId::UserSelect) {
            return self.inherited_user_select(store, id);
        }
        if let Some(value) = textarea_overflow(store, id, &styles, property) {
            return Some(value);
        }
        Some(serialize_property(&styles, property, &property_id))
    }

    /// getComputedStyle's `transform` of an element whose layout box is `width` by
    /// `height` CSS pixels (its border box; zero for a box transforms don't apply to):
    /// Chromium resolves percentages against the box layout gives the element, not the
    /// computed width and height. `None` when the element is not in the styled tree.
    pub fn transform_value(
        &self,
        store: &DocumentStore,
        id: NodeId,
        width: f32,
        height: f32,
    ) -> Option<String> {
        let styles = self.computed_values(store, id)?;
        // Layout sizes are zoomed, as Stylo's computed lengths are.
        let zoom = styles.effective_zoom.value();
        Some(
            chromium_transform(&styles, Some((width / zoom, height / zoom)))
                .unwrap_or_else(|| "none".to_owned()),
        )
    }

    /// getComputedStyle's value of a carried property (see `carried`), or `None` for
    /// another property.
    fn carried_value(styles: &ComputedValues, property: &str) -> Option<String> {
        use style::logical_geometry::PhysicalSide;
        let longhands = carried::longhands(property)?;
        let index = |side: PhysicalSide| match side {
            PhysicalSide::Top => 0,
            PhysicalSide::Right => 1,
            PhysicalSide::Bottom => 2,
            PhysicalSide::Left => 3,
        };
        let mode = styles.writing_mode;
        let mapped = [
            index(mode.block_start_physical_side()),
            index(mode.block_end_physical_side()),
            index(mode.inline_start_physical_side()),
            index(mode.inline_end_physical_side()),
        ];
        let read = |carrier: &str| {
            styles.computed_value_to_string(PropertyDeclarationId::Custom(
                &style::custom_properties::Name::from(&carrier[2..]),
            ))
        };
        let values: Vec<String> = longhands
            .iter()
            .map(|longhand| carried::computed_side(longhand, mapped, &read).unwrap_or_default())
            .collect();
        Some(carried::combine(&values).unwrap_or_default())
    }

    /// Chromium inherits user-select and Stylo does not: an element whose rules don't
    /// declare it reports its flat-tree parent's value.
    fn inherited_user_select(&self, store: &DocumentStore, id: NodeId) -> Option<String> {
        let property = PropertyId::NonCustom(LonghandId::UserSelect.into());
        let declared = PropertyDeclarationId::Longhand(LonghandId::UserSelect);
        let guard = self.shared.lock.read();
        let mut current = Some(id);
        while let Some(element) = current {
            let Some(styles) = self.computed_values(store, element) else {
                break;
            };
            let declares = styles.rules.as_ref().is_some_and(|rules| {
                rules.self_and_ancestors().any(|node| {
                    node.style_source()
                        .is_some_and(|source| source.read(&guard).contains(declared))
                })
            });
            if declares {
                return Some(serialize_property(&styles, "user-select", &property));
            }
            current = self.flat_parent(store, element);
        }
        Some("auto".to_owned())
    }

    /// `min-width`/`min-height: auto` resolve to `0px` except on boxes with a preferred
    /// aspect ratio and on flex and grid items (CSSOM resolved values; as in Blitz).
    fn resolved_min_size(
        &self,
        store: &DocumentStore,
        id: NodeId,
        styles: &ComputedValues,
        property: &str,
    ) -> Option<String> {
        use style::values::generics::position::PreferredRatio;
        use style::values::specified::box_::DisplayInside;
        let position = styles.get_position();
        let is_auto = match property {
            "min-width" => position.min_width.is_auto(),
            "min-height" => position.min_height.is_auto(),
            _ => return None,
        };
        if !is_auto || !matches!(position.aspect_ratio.ratio, PreferredRatio::None) {
            return None;
        }
        let mut parent = store.node(id).ok()?.parent;
        while let Some(p) = parent {
            let Some(parent_styles) = self.computed_values(store, p) else {
                break;
            };
            let display = parent_styles.get_box().display;
            if display.is_contents() {
                parent = store.node(p).ok()?.parent;
                continue;
            }
            if matches!(display.inside(), DisplayInside::Flex | DisplayInside::Grid)
                && !styles.get_box().display.is_none()
            {
                return None;
            }
            break;
        }
        Some("0px".to_owned())
    }

    /// Every enabled longhand and its value, as `[name, value, name, value, ...]`.
    pub fn all_values(&self, store: &DocumentStore, id: NodeId) -> Option<Vec<String>> {
        let styles = self.computed_values(store, id)?;
        let mut out = Vec::new();
        for name in property_names() {
            if let Ok(pid) = PropertyId::parse_enabled_for_all_content(name) {
                out.push((*name).to_owned());
                out.push(if *name == "user-select" {
                    self.inherited_user_select(store, id).unwrap_or_default()
                } else if let Some(value) = textarea_overflow(store, id, &styles, name) {
                    value
                } else {
                    serialize_property(&styles, name, &pid)
                });
            }
        }
        for name in carried::computed_names() {
            out.push(name.to_owned());
            out.push(Self::carried_value(&styles, name).unwrap_or_default());
        }
        Some(out)
    }
}

/// A CSS animation or transition event, for the runtime to fire at `target` (or its
/// `pseudo` element).
#[derive(Clone, Debug, PartialEq)]
pub struct AnimationEvent {
    pub kind: AnimationEventKind,
    pub target: NodeId,
    /// The animation's name, or the transition's property.
    pub name: String,
    /// The event's `elapsedTime`, in seconds.
    pub elapsed: f64,
    pub pseudo: Option<style::selector_parser::PseudoElement>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AnimationEventKind {
    AnimationStart,
    AnimationIteration,
    AnimationEnd,
    AnimationCancel,
    TransitionRun,
    TransitionStart,
    TransitionEnd,
    TransitionCancel,
}

impl AnimationEventKind {
    /// The DOM event type.
    pub fn event_type(self) -> &'static str {
        match self {
            Self::AnimationStart => "animationstart",
            Self::AnimationIteration => "animationiteration",
            Self::AnimationEnd => "animationend",
            Self::AnimationCancel => "animationcancel",
            Self::TransitionRun => "transitionrun",
            Self::TransitionStart => "transitionstart",
            Self::TransitionEnd => "transitionend",
            Self::TransitionCancel => "transitioncancel",
        }
    }
}

/// A CSSOM sheet as the engine cascades it.
pub type SheetHandle = std::rc::Rc<sheets::SheetState>;

/// An author CSSOM sheet the engine cascades: its segments and generation as of the
/// last build.
struct EngineSheet {
    state: SheetHandle,
    segments: Vec<Arc<Stylesheet>>,
    seen: u64,
}

impl EngineSheet {
    fn of(state: SheetHandle) -> Self {
        let segments = state.segments.borrow().clone();
        Self {
            segments,
            seen: state.generation.get(),
            state,
        }
    }
}

pub fn sheet_handle(sheet: &sheets::CssomSheet) -> SheetHandle {
    sheet.state().clone()
}

fn namespace(ns: ElementNamespace) -> Namespace {
    match ns {
        ElementNamespace::Html => ns!(html),
        ElementNamespace::Svg => ns!(svg),
        ElementNamespace::MathMl => ns!(mathml),
        ElementNamespace::Other => ns!(),
    }
}

fn apply_attrs(
    sty: &mut StyNode,
    attrs: Vec<(LocalName, String)>,
    lock: &SharedRwLock,
    url: &UrlExtraData,
    quirks: QuirksMode,
) {
    sty.attrs = attrs;
    derive_from_attrs(sty, None, lock, url, quirks);
}

/// Recomputes what the engine derives from the synced attributes: presentational hints
/// always, and the id, classes and parsed `style` attribute when `changed` names them
/// (all of them for `None`).
fn derive_from_attrs(
    sty: &mut StyNode,
    changed: Option<&[style::LocalName]>,
    lock: &SharedRwLock,
    url: &UrlExtraData,
    quirks: QuirksMode,
) {
    fn value(sty: &StyNode, name: LocalName) -> Option<&str> {
        sty.attrs
            .iter()
            .find(|(n, _)| *n == name)
            .map(|(_, v)| v.as_str())
    }
    let redo = |name: LocalName| changed.is_none_or(|c| c.iter().any(|n| n.0 == name));
    let (hints, cell_style) = hints::compute(&sty.local, &sty.ns, &sty.attrs, url);
    sty.hints = hints.map(|block| Arc::new(lock.wrap(block)));
    sty.cell_style = cell_style.map(|block| Arc::new(lock.wrap(block)));
    if redo(local_name!("id")) {
        sty.id = value(sty, local_name!("id")).map(Atom::from);
    }
    if redo(local_name!("class")) {
        let mut classes = std::mem::take(&mut sty.classes);
        classes.clear();
        if let Some(value) = value(sty, local_name!("class")) {
            classes.extend(value.split_ascii_whitespace().map(Atom::from));
        }
        sty.classes = classes;
    }
    if redo(local_name!("style")) {
        sty.style_attr = value(sty, local_name!("style")).map(|value| {
            let block = parse_style_attribute(
                &carry_unsupported(value),
                url,
                None,
                quirks,
                CssRuleType::Style,
            );
            Arc::new(lock.wrap(block))
        });
    }
}

fn snapshot_attrs(attrs: &[(LocalName, String)]) -> Vec<(AttrIdentifier, AttrValue)> {
    attrs
        .iter()
        .map(|(name, value)| {
            let ident = AttrIdentifier {
                local_name: GenericAtomIdent(name.clone()),
                name: GenericAtomIdent(name.clone()),
                namespace: GenericAtomIdent(ns!()),
                prefix: None,
            };
            let value = if *name == local_name!("id") {
                AttrValue::Atom(Atom::from(value.as_str()))
            } else if *name == local_name!("class") {
                AttrValue::TokenList(
                    std::sync::OnceLock::from(value.clone()),
                    value.split_ascii_whitespace().map(Atom::from).collect(),
                )
            } else {
                AttrValue::String(value.clone())
            };
            (ident, value)
        })
        .collect()
}

fn changed_attr_names(
    old: &[(LocalName, String)],
    new: &[(LocalName, String)],
) -> Vec<style::LocalName> {
    let mut names: Vec<style::LocalName> = Vec::new();
    for (name, value) in old {
        if !new.iter().any(|(n, v)| n == name && v == value) {
            names.push(GenericAtomIdent(name.clone()));
        }
    }
    for (name, value) in new {
        if !old.iter().any(|(n, v)| n == name && v == value) && !names.iter().any(|n| n.0 == *name)
        {
            names.push(GenericAtomIdent(name.clone()));
        }
    }
    names
}

fn focus_within_set(store: &DocumentStore) -> Vec<NodeId> {
    let mut out = Vec::new();
    for id in store.selector_focus_ids() {
        let mut current = Some(id);
        while let Some(c) = current {
            out.push(c);
            current = store.node(c).ok().and_then(|n| n.parent);
        }
    }
    out
}

fn element_state(
    store: &DocumentStore,
    id: NodeId,
    local: &LocalName,
    ns: &Namespace,
    attrs: &crate::node::AttributeList,
    focus_within: &[NodeId],
) -> ElementState {
    let mut state = ElementState::empty();
    if store.element_is_defined(id) {
        state |= ElementState::DEFINED;
    }
    let attr = |name: &str| attrs.get(name);
    if *ns != ns!(html) {
        return state;
    }
    if store.selector_focus_matches(id) {
        state |= ElementState::FOCUS;
    }
    // `:focus-visible`, as a state so focus changes invalidate it.
    if store.selector_focus_visible_matches(id) {
        state |= ElementState::FOCUSRING;
    }
    if focus_within.contains(&id) {
        state |= ElementState::FOCUS_WITHIN;
    }
    state |= forms::form_states(store, id, local);
    if matches!(&**local, "a" | "area") && attr("href").is_some() {
        state |= ElementState::UNVISITED;
    }
    if matches!(&**local, "details" | "dialog") && attr("open").is_some() {
        state |= ElementState::OPEN;
    }
    if !store.top_layer.is_empty() {
        if store.is_modal(id) {
            state |= ElementState::MODAL;
        }
        if store.is_popover_open(id) {
            state |= ElementState::POPOVER_OPEN;
        }
    }
    state
}

fn property_names() -> &'static [&'static str] {
    static NAMES: std::sync::OnceLock<Vec<&'static str>> = std::sync::OnceLock::new();
    NAMES.get_or_init(|| {
        let mut names: Vec<&'static str> = NonCustomPropertyId::iter()
            .filter_map(|id| id.as_longhand())
            .map(|longhand| longhand.name())
            .filter(|name| PropertyId::parse_enabled_for_all_content(name).is_ok())
            .collect();
        names.sort_unstable();
        names
    })
}

/// Rewrites declarations Stylo's Servo build drops into ones it keeps: SVG
/// `pointer-events` keywords (`carry_svg_pointer_events`) and the carried Gecko-only
/// properties (`carried`). `uncarry_unsupported` reverses it for serialization.
pub(super) fn carry_unsupported(css: &str) -> std::borrow::Cow<'_, str> {
    match carried::carry(css) {
        std::borrow::Cow::Borrowed(_) => carry_svg_pointer_events(css),
        std::borrow::Cow::Owned(carried) => {
            std::borrow::Cow::Owned(carry_svg_pointer_events(&carried).into_owned())
        }
    }
}

/// Serialized CSS with the carriers `carry_unsupported` adds turned back into the
/// declarations they carry.
pub(super) fn uncarry_unsupported(css: String) -> String {
    carried::uncarry(sheets::uncarry_svg_pointer_events(css))
}

/// The custom property that carries each `pointer-events` keyword; see
/// `carry_svg_pointer_events`.
pub(super) const POINTER_EVENTS_CARRIER: &str = "--_nd-pointer-events";

/// Stylo built for Servo parses only `auto` and `none` for `pointer-events`, and drops
/// declarations of the SVG keywords (`all`, `visiblePainted`, ...) that Chromium accepts
/// on any element. Rewrites each keyword declaration so Stylo sees `auto` for those
/// (how Chromium hit-tests them on HTML elements) and carries the original keyword in a
/// custom property, which cascades and inherits as `pointer-events` does and is what
/// getComputedStyle reports.
pub(super) fn carry_svg_pointer_events(css: &str) -> std::borrow::Cow<'_, str> {
    const NAME: &str = "pointer-events";
    carried::rewrite_declarations(css, &[NAME], |name, value, important, context| {
        if !name.eq_ignore_ascii_case(NAME) || context == carried::Context::Supports {
            return None;
        }
        let keyword = value.to_ascii_lowercase();
        let stylo_value = match keyword.as_str() {
            "auto" | "none" | "inherit" | "initial" | "unset" | "revert" | "revert-layer" => {
                value.to_owned()
            }
            "visiblepainted" | "visiblefill" | "visiblestroke" | "visible" | "painted" | "fill"
            | "stroke" | "all" | "bounding-box" => "auto".to_owned(),
            _ => return None,
        };
        Some(format!(
            "{NAME}: {stylo_value}{important}; {POINTER_EVENTS_CARRIER}: {keyword}{important}"
        ))
    })
}

/// The pseudo-element getComputedStyle's `pseudoElt` names, or `None` when it names none
/// (the declaration is then empty). Parsed as CSS, as Chromium does: escapes count,
/// names are ASCII case-insensitive, and nothing may follow the name, not even
/// whitespace. One colon is enough only for the legacy pseudo-elements. The runtime
/// handles an argument that doesn't start with a colon (Chromium's legacy names
/// without one, `chromiumPseudoEltWithoutColon`), passing the rest on unchanged.
pub(crate) fn pseudo_element(text: &str) -> Option<PseudoElement> {
    use cssparser::Token;
    let mut parser = cssparser::Parser::new(text);
    if !matches!(parser.next_including_whitespace(), Ok(Token::Colon)) {
        return None;
    }
    let mut double = false;
    let name = loop {
        match parser.next_including_whitespace() {
            Ok(Token::Colon) if !double => double = true,
            Ok(Token::Ident(name)) => break name.to_ascii_lowercase(),
            _ => return None,
        }
    };
    if parser.next_including_whitespace().is_ok() {
        return None;
    }
    let legacy = matches!(
        name.as_str(),
        "before" | "after" | "first-line" | "first-letter"
    );
    if !double && !legacy {
        return None;
    }
    Some(match name.as_str() {
        "before" => PseudoElement::Before,
        "after" => PseudoElement::After,
        "first-line" => PseudoElement::FirstLine,
        "first-letter" => PseudoElement::FirstLetter,
        "selection" => PseudoElement::Selection,
        "marker" => PseudoElement::Marker,
        "placeholder" => PseudoElement::Placeholder,
        "backdrop" => PseudoElement::Backdrop,
        "file-selector-button" => PseudoElement::FileSelectorButton,
        "details-content" => PseudoElement::DetailsContent,
        _ => return None,
    })
}

/// getComputedStyle's `overflow` (or a longhand of it) for an HTML textarea, or `None`
/// for another element or property. Chromium's style adjuster computes a textarea's
/// `visible` as `auto` on each axis, and Stylo's Servo build has no such adjustment.
/// Layout makes the same adjustment itself (`layout/replaced.rs`).
fn textarea_overflow(
    store: &DocumentStore,
    id: NodeId,
    styles: &ComputedValues,
    property: &str,
) -> Option<String> {
    use style::computed_values::overflow_x::T as Overflow;
    if !matches!(
        property,
        "overflow" | "overflow-x" | "overflow-y" | "overflow-inline" | "overflow-block"
    ) || !forms::is(store, id, "textarea")
    {
        return None;
    }
    let adjust = |o: Overflow| {
        if o == Overflow::Visible {
            Overflow::Auto
        } else {
            o
        }
    };
    // Stylo has already made a visible axis next to a scrolling one auto.
    let x = adjust(*styles.get_box().get_overflow_x());
    let y = adjust(*styles.get_box().get_overflow_y());
    let keyword = |o: Overflow| match o {
        Overflow::Visible => "visible",
        Overflow::Hidden => "hidden",
        Overflow::Scroll => "scroll",
        Overflow::Auto => "auto",
        Overflow::Clip => "clip",
    };
    let vertical = styles.writing_mode.is_vertical();
    Some(match property {
        "overflow-x" => keyword(x).to_owned(),
        "overflow-y" => keyword(y).to_owned(),
        "overflow-inline" => keyword(if vertical { y } else { x }).to_owned(),
        "overflow-block" => keyword(if vertical { x } else { y }).to_owned(),
        _ if x == y => keyword(x).to_owned(),
        _ => format!("{} {}", keyword(x), keyword(y)),
    })
}

fn serialize_property(styles: &ComputedValues, name: &str, property_id: &PropertyId) -> String {
    if name == "pointer-events" {
        let carried = styles.computed_value_to_string(PropertyDeclarationId::Custom(
            &style::custom_properties::Name::from(&POINTER_EVENTS_CARRIER[2..]),
        ));
        let carried = carried.trim();
        if !carried.is_empty()
            && !matches!(
                carried,
                "inherit" | "initial" | "unset" | "revert" | "revert-layer"
            )
        {
            return carried.to_owned();
        }
    }
    if name == "transform" {
        if let Some(matrix) = chromium_transform(styles, None) {
            return matrix;
        }
    }
    let css = match property_id.as_shorthand() {
        Ok(shorthand) => serialize_shorthand(styles, shorthand),
        Err(declaration_id) => styles.computed_value_to_string(declaration_id),
    };
    if name == "line-height" && !styles.effective_zoom.is_one() {
        return unzoom_pixels(styles, css);
    }
    if name == "font" {
        return chromium_font_shorthand(styles, css);
    }
    patch_chromium(name, css)
}

/// A `<length>` in pixels divided by the effective zoom. Stylo computes lengths zoomed,
/// as Chromium does, and unzooms them for getComputedStyle, but the Servo build's
/// resolved `line-height` skips that step.
fn unzoom_pixels(styles: &ComputedValues, css: String) -> String {
    match css.strip_suffix("px").and_then(|n| n.parse::<f32>().ok()) {
        Some(px) => format!("{}px", styles.effective_zoom.unzoom(px)),
        None => css,
    }
}

/// The computed `transform` as Chromium serializes it: one `matrix()`, or `matrix3d()`
/// when the result is not 2D, with six significant digits. Percentages resolve against
/// `reference`, the unzoomed width and height of the layout box (see
/// `StyleEngine::transform_value`); without one, against the computed width and height
/// when they are lengths, else zero. `None` for `none`. Under `zoom` the matrix is
/// unzoomed, as Chromium reports it.
fn chromium_transform(styles: &ComputedValues, reference: Option<(f32, f32)>) -> Option<String> {
    let transform = &styles.get_box().transform;
    if transform.0.is_empty() {
        return None;
    }
    let zoom = styles.effective_zoom.value();
    let pixels = |longhand: LonghandId| {
        styles
            .computed_value_to_string(PropertyDeclarationId::Longhand(longhand))
            .strip_suffix("px")
            .and_then(|n| n.parse::<f32>().ok())
            .unwrap_or(0.0)
    };
    let (width, height) =
        reference.unwrap_or_else(|| (pixels(LonghandId::Width), pixels(LonghandId::Height)));
    let reference = euclid::default::Rect::new(
        euclid::default::Point2D::new(
            style::values::computed::Length::new(0.0),
            style::values::computed::Length::new(0.0),
        ),
        euclid::default::Size2D::new(
            style::values::computed::Length::new(zoom * width),
            style::values::computed::Length::new(zoom * height),
        ),
    );
    use style::values::generics::transform::ToMatrix;
    let mut m = euclid::default::Transform3D::<f64>::identity();
    for operation in transform.0.iter() {
        let matrix = match chromium_rotation(operation) {
            Some(rotation) => rotation,
            None => operation.to_3d_matrix(Some(&reference)).ok()?,
        };
        m = matrix.then(&m);
    }
    // The transform's lengths are zoomed (the reference box above is too); scaling the
    // translation down and the perspective terms up undoes the zoom.
    if zoom != 1.0 {
        let zoom = zoom as f64;
        m.m41 /= zoom;
        m.m42 /= zoom;
        m.m43 /= zoom;
        m.m14 *= zoom;
        m.m24 *= zoom;
        m.m34 *= zoom;
    }
    // Chromium keeps the matrix in doubles; its layout values are floats already.
    let number = chromium_number;
    let values: Vec<String> = if m.is_2d() {
        [m.m11, m.m12, m.m21, m.m22, m.m41, m.m42]
            .into_iter()
            .map(number)
            .collect()
    } else {
        m.to_array().into_iter().map(number).collect()
    };
    let function = if m.is_2d() { "matrix" } else { "matrix3d" };
    Some(format!("{function}({})", values.join(", ")))
}

/// The matrix of a rotation as Chromium computes it, or `None` for another transform
/// function: in doubles, with the axis normalized in doubles, and exact sines and
/// cosines for multiples of 90 degrees (Chromium's SinCosDegrees), so `rotate(90deg)`
/// is `matrix(0, 1, -1, 0, 0, 0)` with no float noise.
fn chromium_rotation(
    operation: &style::values::computed::transform::TransformOperation,
) -> Option<euclid::default::Transform3D<f64>> {
    use style::values::generics::transform::TransformOperation as Op;
    let (x, y, z, angle) = match operation {
        Op::Rotate(angle) | Op::RotateZ(angle) => (0.0, 0.0, 1.0, angle),
        Op::RotateX(angle) => (1.0, 0.0, 0.0, angle),
        Op::RotateY(angle) => (0.0, 1.0, 0.0, angle),
        Op::Rotate3D(x, y, z, angle) => (*x as f64, *y as f64, *z as f64, angle),
        _ => return None,
    };
    let length = (x * x + y * y + z * z).sqrt();
    if length == 0.0 || !length.is_finite() {
        return Some(euclid::default::Transform3D::identity());
    }
    let (x, y, z) = (x / length, y / length, z / length);
    let (sin, cos) = sin_cos_degrees(angle.degrees() as f64);
    let c = 1.0 - cos;
    Some(euclid::default::Transform3D::new(
        cos + x * x * c,
        x * y * c + z * sin,
        x * z * c - y * sin,
        0.0,
        x * y * c - z * sin,
        cos + y * y * c,
        y * z * c + x * sin,
        0.0,
        x * z * c + y * sin,
        y * z * c - x * sin,
        cos + z * z * c,
        0.0,
        0.0,
        0.0,
        0.0,
        1.0,
    ))
}

/// The sine and cosine of an angle in degrees, exact for multiples of 90 degrees, as
/// Chromium's SinCosDegrees.
fn sin_cos_degrees(degrees: f64) -> (f64, f64) {
    if degrees.is_finite() && degrees % 90.0 == 0.0 {
        return match (degrees / 90.0).rem_euclid(4.0) as i64 {
            0 => (0.0, 1.0),
            1 => (1.0, 0.0),
            2 => (0.0, -1.0),
            _ => (-1.0, 0.0),
        };
    }
    degrees.to_radians().sin_cos()
}

/// A number as Chromium serializes matrix components: C's `%.6g`, six significant
/// digits with trailing zeros removed, and an exponent below 1e-4 or from 1e6 up
/// (`1.74533e-09`, `1.23457e+06`).
fn chromium_number(value: f64) -> String {
    if value == 0.0 || !value.is_finite() {
        return "0".to_owned();
    }
    // The exponent after rounding to six significant digits.
    let scientific = format!("{value:.5e}");
    let (mantissa, exponent) = scientific.split_once('e').unwrap_or((&scientific, "0"));
    let exponent: i32 = exponent.parse().unwrap_or(0);
    let trim = |text: &str| -> String {
        if text.contains('.') {
            text.trim_end_matches('0').trim_end_matches('.').to_owned()
        } else {
            text.to_owned()
        }
    };
    if !(-4..6).contains(&exponent) {
        let sign = if exponent < 0 { '-' } else { '+' };
        return format!("{}e{sign}{:02}", trim(mantissa), exponent.abs());
    }
    let decimals = (5 - exponent) as usize;
    let text = trim(&format!("{value:.decimals$}"));
    if text == "-0" {
        "0".to_owned()
    } else {
        text
    }
}

fn serialize_shorthand(styles: &ComputedValues, shorthand: ShorthandId) -> String {
    if shorthand == ShorthandId::All {
        return String::new();
    }
    let declarations: Vec<PropertyDeclaration> = shorthand
        .longhands()
        .map(|longhand| {
            let mut context = resolved::Context {
                style: styles,
                for_property: PropertyId::NonCustom(longhand.into()),
                current_longhand: Some(longhand),
            };
            styles.computed_or_resolved_declaration(longhand, Some(&mut context))
        })
        .collect();
    let refs: Vec<&PropertyDeclaration> = declarations.iter().collect();
    let mut css = CssStringWriter::new();
    let _ = shorthand.longhands_to_css(&refs, &mut css);
    css
}

/// Chromium serializations that differ from Stylo's (Firefox's).
fn patch_chromium(name: &str, css: String) -> String {
    match name {
        // Chromium quotes family names that contain spaces.
        "font-family" => quote_font_families(&css),
        // Chromium names the legacy alignment keywords -webkit-left/center/right.
        "text-align" => match css.strip_prefix("-moz-") {
            Some(keyword) => format!("-webkit-{keyword}"),
            None => css,
        },
        _ => css,
    }
}

/// The `font` shorthand with its family list quoted as Chromium quotes `font-family`. The
/// list ends the shorthand, after the size, so only that suffix is quoted: the rest has
/// no family names, and splitting the whole text on ", " would quote across them.
fn chromium_font_shorthand(styles: &ComputedValues, css: String) -> String {
    let families =
        styles.computed_value_to_string(PropertyDeclarationId::Longhand(LonghandId::FontFamily));
    match css.strip_suffix(families.as_str()) {
        Some(head) if !families.is_empty() => format!("{head}{}", quote_font_families(&families)),
        _ => css,
    }
}

fn quote_font_families(css: &str) -> String {
    const GENERIC: [&str; 10] = [
        "serif",
        "sans-serif",
        "monospace",
        "cursive",
        "fantasy",
        "system-ui",
        "math",
        "emoji",
        "fangsong",
        "ui-monospace",
    ];
    css.split(", ")
        .map(|family| {
            if family.contains(' ') && !family.starts_with('"') && !GENERIC.contains(&family) {
                format!("\"{family}\"")
            } else {
                family.to_owned()
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

struct RecalcStyle<'a> {
    context: SharedStyleContext<'a>,
    /// Marks the elements this traversal has visited (`StyNode::traversed`).
    stamp: u32,
}

impl RecalcStyle<'_> {
    /// Offers Stylo's style sharing cache the styled siblings of an element about to be
    /// matched again, before `recalc_style_at` looks it up there.
    ///
    /// The cache only holds elements styled earlier in the same traversal. An incremental
    /// restyle of one element (an attribute or state change) visits none of its siblings,
    /// so the element would get a ComputedValues of its own (about 1.4 KB) even when a
    /// sibling has the same style, and keep it after it matches its siblings again.
    /// Stylo's candidate test decides whether sharing is valid, as for any candidate. A
    /// sibling is offered only while its style is current: no pending hint or unhandled
    /// snapshot (invalidation has set every hint at this depth before the traversal
    /// reaches it), and not visited by this traversal, which inserted it already.
    fn offer_siblings<'dom>(&self, context: &mut StyleContext<SN<'dom>>, el: SN<'dom>) {
        const PER_SIDE: usize = 2;
        // A visited previous sibling means a broad restyle: the traversal inserted it
        // already, and the siblings after this element still have hints.
        if selectors::Element::prev_sibling_element(&el)
            .is_some_and(|s| s.sty().traversed.load(Ordering::Relaxed) == self.stamp)
        {
            return;
        }
        let depth = context.thread_local.current_dom_depth;
        let parent = TElement::traversal_parent(&el);
        let mut offer = |candidate: SN<'dom>| {
            let sty = candidate.sty();
            if sty.traversed.load(Ordering::Relaxed) == self.stamp {
                return;
            }
            let Some(data) = sty.element_data() else {
                return;
            };
            let Some(style) = data.styles.get_primary() else {
                return;
            };
            if !data.hint.is_empty()
                || (candidate.has_snapshot() && !candidate.handled_snapshot())
                || TElement::traversal_parent(&candidate) != parent
            {
                return;
            }
            let primary = PrimaryStyle {
                style: ResolvedStyle(style.clone()),
                reused_via_rule_node: false,
            };
            context.thread_local.sharing_cache.insert_if_possible(
                &candidate,
                &primary,
                None,
                depth,
                context.shared,
            );
        };
        let walk = |from: Option<SN<'dom>>, next: fn(&SN<'dom>) -> Option<SN<'dom>>| {
            std::iter::successors(from, next).take(PER_SIDE)
        };
        let prev = |s: &SN<'dom>| selectors::Element::prev_sibling_element(s);
        let next = |s: &SN<'dom>| selectors::Element::next_sibling_element(s);
        for sibling in walk(prev(&el), prev).chain(walk(next(&el), next)) {
            offer(sibling);
        }
    }
}

impl<'dom> DomTraversal<SN<'dom>> for RecalcStyle<'_> {
    fn process_preorder<F: FnMut(SN<'dom>)>(
        &self,
        context: &mut StyleContext<SN<'dom>>,
        node: SN<'dom>,
        note_child: F,
    ) {
        if let Some(el) = node.as_element() {
            el.sty().traversed.store(self.stamp, Ordering::Relaxed);
            let mut data = unsafe { el.ensure_data() };
            if data.has_styles()
                && matches!(
                    data.restyle_kind(context.shared),
                    Some(RestyleKind::MatchAndCascade)
                )
            {
                self.offer_siblings(context, el);
            }
            recalc_style_at(self, context, el, &mut data, note_child);
            unsafe { el.unset_dirty_descendants() };
        }
    }

    fn needs_postorder_traversal() -> bool {
        false
    }

    fn process_postorder(&self, _context: &mut StyleContext<SN<'dom>>, _node: SN<'dom>) {
        unreachable!()
    }

    fn shared_context(&self) -> &SharedStyleContext<'_> {
        &self.context
    }
}

#[cfg(test)]
mod tests {
    use super::{CssAnimationControl, StyleEngine};
    use crate::{parse_html_document, DocumentStore, NodeId, NodeKind};

    #[test]
    fn serializes_matrix_numbers_as_chromium() {
        use super::{chromium_number, sin_cos_degrees};
        // C's `%.6g`, as Chromium 158 prints matrix() components.
        for (value, text) in [
            (0.0, "0"),
            (-0.0, "0"),
            (1.0, "1"),
            (0.7071067811865476, "0.707107"),
            (123456.7, "123457"),
            (999999.5, "1e+06"),
            (1234567.0, "1.23457e+06"),
            (0.0001234, "0.0001234"),
            (0.00001234, "1.234e-05"),
            (1.7453292519943295e-9, "1.74533e-09"),
            (-0.000001, "-1e-06"),
        ] {
            assert_eq!(chromium_number(value), text, "{value}");
        }
        assert_eq!(sin_cos_degrees(90.0), (1.0, 0.0));
        assert_eq!(sin_cos_degrees(-90.0), (-1.0, 0.0));
        assert_eq!(sin_cos_degrees(450.0), (1.0, 0.0));
    }

    const CSS: &str = "
        .a { color: rgb(1, 0, 0) } .a > .b { color: rgb(2, 0, 0) }
        li:nth-child(2n) { margin-left: 3px } p:empty { width: 4px }
        .x ~ .y { height: 5px } [data-on] span { padding-left: 6px }
        :focus { outline-width: 7px } div:has(> .z) { border-left-width: 8px; border-left-style: solid }";

    #[test]
    fn parses_pseudo_elt_as_css() {
        use super::{pseudo_element, PseudoElement};
        for text in [
            ":before",
            "::before",
            "::BEFORE",
            ":bef\\oRE",
            "::be/**/fore",
        ] {
            let parsed = pseudo_element(text);
            if text.contains("/**/") {
                assert_eq!(parsed, None, "{text:?}");
            } else {
                assert_eq!(parsed, Some(PseudoElement::Before), "{text:?}");
            }
        }
        assert_eq!(pseudo_element("::\\000041fter"), Some(PseudoElement::After));
        assert_eq!(pseudo_element("::marker"), Some(PseudoElement::Marker));
        for text in [
            "",
            "before",
            ":marker",
            ":backdrop",
            "::before ",
            "::before,",
            "::before,::after",
            "::before@after",
            "::\"before\"",
            "::before\u{0}",
            "::before-->",
            "::before0",
            ":::before",
            ": :before",
            "::before(test)",
            "::totallynotapseudo",
        ] {
            assert_eq!(pseudo_element(text), None, "{text:?}");
        }
    }

    fn elements(store: &DocumentStore) -> Vec<NodeId> {
        let mut out = Vec::new();
        let mut stack = vec![store.document_element()];
        while let Some(id) = stack.pop() {
            let node = store.node(id).unwrap();
            if matches!(node.kind, NodeKind::Element(_)) {
                out.push(id);
            }
            let mut child = node.first_child;
            while let Some(c) = child {
                stack.push(c);
                child = store.node(c).unwrap().next_sibling;
            }
        }
        out
    }

    const PROPS: [&str; 7] = [
        "color",
        "margin-left",
        "width",
        "height",
        "padding-left",
        "outline-width",
        "border-left-width",
    ];

    /// The incrementally maintained engine agrees with a fresh engine after each mutation.
    fn assert_matches_fresh(store: &mut DocumentStore, engine: &mut StyleEngine, step: &str) {
        assert_matches_fresh_with(store, engine, CSS, step);
    }

    fn assert_matches_fresh_with(
        store: &mut DocumentStore,
        engine: &mut StyleEngine,
        css: &str,
        step: &str,
    ) {
        engine.flush(store, 0.0);
        let mut fresh = StyleEngine::new(1024, 768);
        fresh.set_author_sheets(vec![css.to_owned()]);
        let mut copy = store.clone();
        fresh.flush(&mut copy, 0.0);
        for id in elements(store) {
            for prop in PROPS {
                assert_eq!(
                    engine.value(store, id, prop),
                    fresh.value(&copy, id, prop),
                    "{step}: {prop} of {id:?}"
                );
            }
        }
    }

    /// An element restyled alone shares its ComputedValues with a sibling of the same
    /// style instead of keeping one of its own (`RecalcStyle::offer_siblings`).
    #[test]
    fn incremental_restyle_shares_with_siblings() {
        let css = "li[aria-selected=true] { color: rgb(9, 0, 0) }";
        let mut store = parse_html_document(
            "<ul><li aria-selected=false>a</li><li aria-selected=true>b</li>\
             <li aria-selected=false>c</li></ul>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![css.to_owned()]);
        engine.flush(&mut store, 0.0);
        let items: Vec<NodeId> = elements(&store)
            .into_iter()
            .filter(|id| store.attribute(*id, "aria-selected").unwrap().is_some())
            .collect();
        let primary = |engine: &StyleEngine, id: NodeId| {
            let entry = engine.nodes[id.index()].as_deref().unwrap();
            let data = entry.el.as_deref().unwrap().element_data().unwrap();
            &**data.styles.primary() as *const style::properties::ComputedValues
        };
        let selected = |store: &DocumentStore, id: NodeId| {
            store.attribute(id, "aria-selected").unwrap() == Some("true")
        };
        let (on, off): (Vec<NodeId>, Vec<NodeId>) =
            items.into_iter().partition(|id| selected(&store, *id));
        let on = on[0];
        for id in off {
            store.set_attribute(id, "aria-selected", "true").unwrap();
            assert_matches_fresh_with(&mut store, &mut engine, css, "select");
            assert_eq!(
                engine.value(&store, id, "color"),
                engine.value(&store, on, "color")
            );
            assert_eq!(primary(&engine, id), primary(&engine, on), "{id:?} shares");
        }
    }

    /// Inserting and removing elements invalidates the `:has()` subjects they affect:
    /// ancestors, earlier siblings, and tree-structural pseudo-classes in the argument.
    #[test]
    fn has_invalidation_on_child_list_changes() {
        const HAS_CSS: &str = "
            .anc:has(.t) { color: rgb(1, 0, 0) } .sib:has(~ .t) { margin-left: 2px }
            .adj:has(+ .t) { width: 3px } .e:has(:empty) { height: 4px }
            .f:has(> .t:first-child) { padding-left: 5px }
            .n:has(> :nth-child(3)) { outline-width: 6px; outline-style: solid }
            .anc:has(.t) + .after { border-left-width: 7px; border-left-style: solid }";
        let mut store = parse_html_document(
            "<div class=anc id=anc><section><div id=deep></div></section></div><p class=after></p>\
             <div class=sib></div><div class=adj id=adj></div><div id=mid></div>\
             <div class='e f n' id=e><i>x</i><i>y</i></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![HAS_CSS.to_owned()]);
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "initial");
        let by_id = |store: &DocumentStore, id: &str| {
            store
                .element_by_id(store.document_node(), id)
                .unwrap()
                .unwrap()
        };
        let make_t = |store: &mut DocumentStore| {
            let t = store.create_element("div");
            store.set_attribute(t, "class", "t").unwrap();
            t
        };

        let deep = by_id(&store, "deep");
        let t = make_t(&mut store);
        store.append_child(deep, t).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "descendant inserted");
        store.remove_child(deep, t).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "descendant removed");

        let body = store.node(by_id(&store, "mid")).unwrap().parent.unwrap();
        let mid = by_id(&store, "mid");
        let t = make_t(&mut store);
        store.insert_before(body, t, Some(mid)).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "sibling inserted");
        store.remove_child(body, t).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "sibling removed");
        store.remove_child(body, mid).unwrap();
        let t = make_t(&mut store);
        store.append_child(body, t).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "later sibling appended");

        let e = by_id(&store, "e");
        let empty = store.create_element("b");
        store.append_child(e, empty).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "empty child appended");
        let first = store.node(e).unwrap().first_child.unwrap();
        let t = make_t(&mut store);
        store.insert_before(e, t, Some(first)).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "first child inserted");
        store.remove_child(e, t).unwrap();
        store.remove_child(e, empty).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "children removed");
    }

    /// A tree inserted into a later sibling's subtree, then a class changed inside it,
    /// as in WPT's has-in-adjacent-position.html.
    #[test]
    fn has_invalidation_in_inserted_sibling_subtree() {
        const HAS_CSS: &str = "div:has(~ div .test) + #subject { color: rgb(1, 0, 0) }";
        let mut store = parse_html_document(
            "<main><div id=prev><div><div></div></div></div><div id=subject></div>\
             <div id=next><div id=next_child><div></div></div></div></main>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![HAS_CSS.to_owned()]);
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "initial");
        let by_id = |store: &DocumentStore, id: &str| {
            store
                .element_by_id(store.document_node(), id)
                .unwrap()
                .unwrap()
        };
        let next = by_id(&store, "next");
        let new_element = store.create_element("div");
        let new_child = store.create_element("div");
        store.set_attribute(new_child, "class", "test").unwrap();
        store.append_child(new_element, new_child).unwrap();
        store.append_child(next, new_element).unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "tree inserted");
        store.set_attribute(new_child, "class", "").unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "class removed");
        store.set_attribute(new_child, "class", "test").unwrap();
        assert_matches_fresh_with(&mut store, &mut engine, HAS_CSS, "class added");
    }

    /// A state change matched through `:is()` with a never-matching alternative, as in
    /// WPT's is-where-pseudo-containing-hard-pseudo-and-never-matching.html.
    #[test]
    fn is_with_has_and_focus_within() {
        const IS_CSS: &str = ".c { color: rgb(1, 0, 0) }
            #s1:is(.c:has(.d):focus-within, .never) { color: rgb(2, 0, 0) }
            #s3:is(:nth-child(1 of .c):focus-within, .never) { color: rgb(3, 0, 0) }";
        let mut store = parse_html_document(
            "<div id=s1 class=c><div class=d></div><a id=a1 href=#>x</a></div>\
             <div><div id=s3 class=c><div class=d></div><a id=a3 href=#>x</a></div></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![IS_CSS.to_owned()]);
        assert_matches_fresh_with(&mut store, &mut engine, IS_CSS, "initial");
        for anchor in ["a1", "a3"] {
            let a = store
                .element_by_id(store.document_node(), anchor)
                .unwrap()
                .unwrap();
            store.set_selector_focus(vec![a]);
            assert_matches_fresh_with(&mut store, &mut engine, IS_CSS, "focused");
            store.set_selector_focus(Vec::new());
            assert_matches_fresh_with(&mut store, &mut engine, IS_CSS, "blurred");
        }
    }

    /// Custom states restyle what `:state()` reaches: the element, later siblings and
    /// `:nth-child(of)` among the siblings.
    #[test]
    fn custom_state_changes_restyle() {
        const STATE_CSS: &str = ":state(--a) { color: rgb(1, 0, 0) }
            :state(--a) + p { width: 2px }
            :nth-child(2 of :state(--a)) { height: 3px }";
        let mut store =
            parse_html_document("<x-a id=a></x-a><p></p><x-a id=b></x-a><p></p>").unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![STATE_CSS.to_owned()]);
        assert_matches_fresh_with(&mut store, &mut engine, STATE_CSS, "initial");
        let by_id = |store: &DocumentStore, id: &str| {
            store
                .element_by_id(store.document_node(), id)
                .unwrap()
                .unwrap()
        };
        let (a, b) = (by_id(&store, "a"), by_id(&store, "b"));
        store.set_custom_states(a, vec!["--a".into()]);
        assert_matches_fresh_with(&mut store, &mut engine, STATE_CSS, "first state");
        store.set_custom_states(b, vec!["--a".into()]);
        assert_matches_fresh_with(&mut store, &mut engine, STATE_CSS, "second state");
        assert_eq!(engine.value(&store, b, "height").as_deref(), Some("3px"));
        assert_eq!(
            engine.value(&store, a, "color").as_deref(),
            Some("rgb(1, 0, 0)")
        );
        store.set_custom_states(a, Vec::new());
        assert_matches_fresh_with(&mut store, &mut engine, STATE_CSS, "first cleared");
    }

    #[test]
    fn incremental_sync_matches_full_sync() {
        let mut store = parse_html_document(
            "<div class=a><span class=b>t</span><p></p><ul><li>1</li><li>2</li><li>3</li></ul>\
             <i class=x></i><i></i><i class=y></i><div id=h></div></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![CSS.to_owned()]);
        assert_matches_fresh(&mut store, &mut engine, "initial");

        let find = |store: &DocumentStore, tag: &str, nth: usize| {
            elements(store)
                .into_iter()
                .filter(|id| store.is_element_named(*id, tag))
                .nth(nth)
                .unwrap()
        };
        let div = find(&store, "div", 0);
        store.set_attribute(div, "class", "").unwrap();
        assert_matches_fresh(&mut store, &mut engine, "class removed");
        store.set_attribute(div, "class", "a").unwrap();
        store.set_attribute(div, "data-on", "").unwrap();
        assert_matches_fresh(&mut store, &mut engine, "attribute added");

        let ul = find(&store, "ul", 0);
        let first_li = find(&store, "li", 0);
        store.remove_child(ul, first_li).unwrap();
        assert_matches_fresh(&mut store, &mut engine, "li removed");
        store.append_child(ul, first_li).unwrap();
        assert_matches_fresh(&mut store, &mut engine, "li moved to end");

        let p = find(&store, "p", 0);
        let text = store.create_text("x");
        store.append_child(p, text).unwrap();
        assert_matches_fresh(&mut store, &mut engine, "p no longer empty");

        let detached = store.create_element("span");
        let inner = store.create_element("b");
        store.set_attribute(inner, "class", "z").unwrap();
        store.append_child(detached, inner).unwrap();
        let h = find(&store, "div", 1);
        store.append_child(h, detached).unwrap();
        assert_matches_fresh(&mut store, &mut engine, "subtree inserted");
        let z = elements(&store)
            .into_iter()
            .find(|id| store.is_element_named(*id, "b"))
            .unwrap();
        let hd = find(&store, "div", 1);
        store.append_child(hd, z).unwrap();
        assert_matches_fresh(&mut store, &mut engine, ":has child appended");

        let i_first = find(&store, "i", 0);
        store.set_attribute(i_first, "class", "").unwrap();
        assert_matches_fresh(&mut store, &mut engine, "sibling combinator source removed");

        let span = find(&store, "span", 0);
        store
            .set_attribute(span, "style", "color: rgb(9, 9, 9)")
            .unwrap();
        assert_matches_fresh(&mut store, &mut engine, "style attribute");

        store.set_selector_focus(vec![span]);
        assert_matches_fresh(&mut store, &mut engine, "focus moved");
        store.set_selector_focus(Vec::new());
        assert_matches_fresh(&mut store, &mut engine, "focus cleared");
    }

    #[test]
    fn restyles_when_presentational_attributes_change() {
        let mut store = parse_html_document("<table><tr><td>x</td></tr></table><img>").unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(Vec::new());
        engine.flush(&mut store, 0.0);
        let find = |store: &DocumentStore, tag: &str| {
            elements(store)
                .into_iter()
                .find(|id| store.is_element_named(*id, tag))
                .unwrap()
        };
        let (table, td, img) = (
            find(&store, "table"),
            find(&store, "td"),
            find(&store, "img"),
        );
        assert_eq!(
            engine.value(&store, td, "padding-top").as_deref(),
            Some("1px")
        );

        store.set_attribute(td, "bgcolor", "#abcdef").unwrap();
        store.set_attribute(img, "width", "40").unwrap();
        store.set_attribute(table, "cellpadding", "7").unwrap();
        store.set_attribute(table, "border", "1").unwrap();
        engine.flush(&mut store, 0.0);
        let value = |engine: &StyleEngine, store: &DocumentStore, id, prop| {
            engine.value(store, id, prop).unwrap()
        };
        assert_eq!(
            value(&engine, &store, td, "background-color"),
            "rgb(171, 205, 239)"
        );
        assert_eq!(value(&engine, &store, img, "width"), "40px");
        assert_eq!(value(&engine, &store, td, "padding-top"), "7px");
        assert_eq!(value(&engine, &store, td, "border-top-style"), "inset");

        store.remove_attribute(table, "cellpadding").unwrap();
        store.remove_attribute(td, "bgcolor").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(value(&engine, &store, td, "padding-top"), "1px");
        assert_eq!(
            value(&engine, &store, td, "background-color"),
            "rgba(0, 0, 0, 0)"
        );
    }

    #[test]
    fn min_size_auto_resolves_like_chromium() {
        let mut store = parse_html_document(
            "<div id=block><p></p></div><div style='display:flex'><span></span></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(Vec::new());
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let p = *all
            .iter()
            .find(|id| store.is_element_named(**id, "p"))
            .unwrap();
        let span = *all
            .iter()
            .find(|id| store.is_element_named(**id, "span"))
            .unwrap();
        assert_eq!(engine.value(&store, p, "min-width").as_deref(), Some("0px"));
        assert_eq!(
            engine.value(&store, span, "min-width").as_deref(),
            Some("auto")
        );
        assert_eq!(
            engine.value(&store, span, "min-height").as_deref(),
            Some("auto")
        );
    }

    #[test]
    fn styles_shadow_trees_through_slots() {
        let mut store = parse_html_document(
            "<div id=host><span id=a>a</span><span slot=named id=b>b</span><em>unslotted?</em></div>",
        )
        .unwrap();
        let all = elements(&store);
        let by_id = |store: &DocumentStore, id: &str| {
            elements(store)
                .into_iter()
                .find(|n| {
                    matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(id))
                })
                .unwrap()
        };
        let host = by_id(&store, "host");
        let _ = all;
        let root = store.create_document_fragment();
        let wrapper = store.create_element("p");
        store.set_attribute(wrapper, "class", "in").unwrap();
        let default_slot = store.create_element("slot");
        let named_slot = store.create_element("slot");
        store.set_attribute(named_slot, "name", "named").unwrap();
        store.append_child(wrapper, default_slot).unwrap();
        store.append_child(wrapper, named_slot).unwrap();
        store.append_child(root, wrapper).unwrap();
        store.attach_shadow_root(host, root).unwrap();

        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec!["span { margin-left: 1px }".to_owned()]);
        engine.set_shadow_sheets(
            root,
            vec![":host { color: rgb(1, 2, 3) } .in { height: 4px } \
                  ::slotted(span) { width: 5px } slot[name=named] { color: rgb(7, 8, 9) }"
                .to_owned()],
        );
        engine.flush(&mut store, 0.0);
        let a = by_id(&store, "a");
        let b = by_id(&store, "b");
        let value = |engine: &StyleEngine, store: &DocumentStore, id, p| {
            engine.value(store, id, p).unwrap_or_default()
        };
        assert_eq!(value(&engine, &store, host, "color"), "rgb(1, 2, 3)");
        assert_eq!(value(&engine, &store, wrapper, "height"), "4px");
        assert_eq!(value(&engine, &store, a, "width"), "5px");
        assert_eq!(value(&engine, &store, a, "margin-left"), "1px");
        // Slotted nodes inherit from their slot.
        assert_eq!(value(&engine, &store, a, "color"), "rgb(1, 2, 3)");
        assert_eq!(
            value(&engine, &store, named_slot, "color"),
            "rgb(7, 8, 9)",
            "named slot"
        );
        assert_eq!(
            engine.shadow.assigned.get(&b),
            Some(&named_slot),
            "b assigned"
        );
        assert_eq!(value(&engine, &store, b, "color"), "rgb(7, 8, 9)");

        // Reassigning a node restyles it.
        store.set_attribute(b, "slot", "").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(value(&engine, &store, b, "color"), "rgb(1, 2, 3)");

        // Changing the shadow sheets restyles the shadow tree.
        engine.set_shadow_sheets(root, vec![".in { height: 6px }".to_owned()]);
        engine.flush(&mut store, 0.0);
        assert_eq!(value(&engine, &store, wrapper, "height"), "6px");
        assert_eq!(value(&engine, &store, a, "width"), "auto");
    }

    #[test]
    fn reports_svg_pointer_events_keywords_like_chromium() {
        let mut store = parse_html_document(
            "<div id=a style='pointer-events: none'><input id=b style='pointer-events: ALL'>\
             <span id=c><b id=d></b></span></div><p id=e class=svg></p><p id=f class=svg></p>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            ".svg { pointer-events: visiblePainted !important } #f { pointer-events: none }"
                .to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let get = |name: &str| {
            let id = *all
                .iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap();
            engine.value(&store, id, "pointer-events").unwrap()
        };
        assert_eq!(get("a"), "none");
        assert_eq!(get("b"), "all");
        assert_eq!(get("c"), "none");
        assert_eq!(get("d"), "none");
        assert_eq!(get("e"), "visiblepainted");
        // `!important` on the class rule beats the id rule, as in the cascade.
        assert_eq!(get("f"), "visiblepainted");
        assert_eq!(
            super::carry_svg_pointer_events("a{--pointer-events:all;x-pointer-events:all}"),
            "a{--pointer-events:all;x-pointer-events:all}"
        );
    }

    #[test]
    fn restyles_has_subjects_when_their_arguments_change() {
        let mut store = parse_html_document(
            "<div class=card><span id=a></span><div id=box></div><i id=marker></i></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            ".card:has([data-selected]) #box { padding-left: 3px } \
             .card:has(.on) #box { padding-top: 4px } .card:has(:focus) #box { margin-top: 5px }"
                .to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let find = |store: &DocumentStore, name: &str| {
            elements(store)
                .into_iter()
                .find(|n| {
                    matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap()
        };
        let (bx, marker, a) = (
            find(&store, "box"),
            find(&store, "marker"),
            find(&store, "a"),
        );
        let value = |engine: &StyleEngine, store: &DocumentStore, prop| {
            engine.value(store, bx, prop).unwrap()
        };
        assert_eq!(value(&engine, &store, "padding-left"), "0px");

        store.set_attribute(marker, "data-selected", "").unwrap();
        store.set_attribute(a, "class", "on").unwrap();
        store.set_selector_focus(vec![marker]);
        engine.flush(&mut store, 0.0);
        assert_eq!(value(&engine, &store, "padding-left"), "3px");
        assert_eq!(value(&engine, &store, "padding-top"), "4px");
        assert_eq!(value(&engine, &store, "margin-top"), "5px");

        store.remove_attribute(marker, "data-selected").unwrap();
        store.set_attribute(a, "class", "").unwrap();
        store.set_selector_focus(Vec::new());
        engine.flush(&mut store, 0.0);
        assert_eq!(value(&engine, &store, "padding-left"), "0px");
        assert_eq!(value(&engine, &store, "padding-top"), "0px");
        assert_eq!(value(&engine, &store, "margin-top"), "0px");
    }

    #[test]
    fn inherits_user_select_like_chromium() {
        let mut store = parse_html_document(
            "<div id=a style='user-select: none'><span id=b></span><svg><g id=c></g></svg>\
             <i id=d style='user-select: text'><b id=e></b></i></div><p id=f></p>\
             <input id=g type=submit>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(Vec::new());
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let get = |name: &str| {
            let id = *all
                .iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap();
            engine.value(&store, id, "user-select").unwrap()
        };
        assert_eq!(get("b"), "none");
        assert_eq!(get("c"), "none");
        assert_eq!(get("e"), "text");
        assert_eq!(get("f"), "auto");
        assert_eq!(get("g"), "none");
        let alias = |name: &str| {
            let id = *all
                .iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap();
            engine.value(&store, id, "-webkit-user-select").unwrap()
        };
        assert_eq!(alias("b"), "none");
        assert_eq!(alias("e"), "text");
        assert_eq!(alias("f"), "auto");
    }

    /// Values Chromium 158 reports where the UA sheet had Servo's or Gecko's (A16).
    #[test]
    fn ua_sheet_follows_chromium() {
        let mut store = parse_html_document(
            "<a id=link href=#>x</a><mark id=mark>m</mark><img id=img usemap=#m>\
             <canvas id=canvas></canvas><input id=text><input id=check type=checkbox>\
             <input id=color type=color><progress id=progress></progress>\
             <select id=menu></select><select id=list multiple></select>\
             <marquee id=marquee>m</marquee><div id=popover popover></div>\
             <select><option id=option>o</option></select>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(Vec::new());
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let get = |name: &str, property: &str| {
            let id = *all
                .iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap();
            engine.value(&store, id, property).unwrap()
        };
        assert_eq!(get("link", "cursor"), "pointer");
        assert_eq!(get("mark", "background-color"), "rgb(255, 255, 0)");
        assert_eq!(get("img", "color"), "rgb(0, 0, 0)");
        assert_eq!(get("img", "overflow"), "clip");
        assert_eq!(get("canvas", "user-select"), "auto");
        assert_eq!(get("text", "overflow"), "clip");
        assert_eq!(get("check", "overflow"), "visible");
        assert_eq!(get("color", "inline-size"), "50px");
        assert_eq!(get("color", "block-size"), "27px");
        assert_eq!(get("progress", "inline-size"), "160px");
        assert_eq!(get("menu", "overflow"), "clip");
        assert_eq!(get("list", "overflow"), "hidden scroll");
        assert_eq!(get("list", "vertical-align"), "text-bottom");
        assert_eq!(get("marquee", "overflow"), "hidden");
        assert_eq!(get("popover", "position"), "fixed");
        assert_eq!(get("popover", "display"), "none");
        assert_eq!(get("option", "min-block-size"), "24px");
        assert_eq!(get("option", "padding-bottom"), "1px");
    }

    #[test]
    fn matches_defined_by_custom_element_state() {
        let mut store = parse_html_document(
            "<x-a id=a></x-a><button id=b is=x-b></button><svg><g id=c></g></svg><p id=d></p>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![":not(:defined) { width: 1px }".to_owned()]);
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let find = |store: &DocumentStore, name: &str| {
            *all.iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap()
        };
        let width = |engine: &StyleEngine, store: &DocumentStore, name: &str| {
            engine.value(store, find(store, name), "width").unwrap()
        };
        assert_eq!(width(&engine, &store, "a"), "1px");
        assert_eq!(width(&engine, &store, "b"), "1px");
        assert_eq!(width(&engine, &store, "c"), "auto");
        assert_eq!(width(&engine, &store, "d"), "auto");
        // A constructor ran for the element: it now matches :defined.
        let a = find(&store, "a");
        assert!(store.set_custom_element_defined(a));
        engine.flush(&mut store, 0.0);
        assert_eq!(width(&engine, &store, "a"), "auto");
        assert_eq!(width(&engine, &store, "b"), "1px");
    }

    #[test]
    fn restyles_modal_and_open_state_changes() {
        let mut store = parse_html_document(
            "<dialog id=a></dialog><dialog id=b></dialog><details id=c></details>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            "dialog { width: 1px } :modal { width: 2px } details:open { width: 3px }".to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let find = |store: &DocumentStore, name: &str| {
            *all.iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap()
        };
        let width = |engine: &StyleEngine, store: &DocumentStore, name: &str| {
            engine.value(store, find(store, name), "width").unwrap()
        };
        let (a, c) = (find(&store, "a"), find(&store, "c"));
        assert_eq!(width(&engine, &store, "c"), "auto");
        // showModal() on one of two sibling dialogs: the other must not
        // share its style.
        store.set_attribute(a, "open", "").unwrap();
        store.set_dialog_modal(a, true);
        store.set_attribute(c, "open", "").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(width(&engine, &store, "a"), "2px");
        assert_eq!(width(&engine, &store, "b"), "1px");
        assert_eq!(width(&engine, &store, "c"), "3px");
        // close()
        store.remove_attribute(a, "open").unwrap();
        store.set_dialog_modal(a, false);
        store.remove_attribute(c, "open").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(width(&engine, &store, "a"), "1px");
        assert_eq!(width(&engine, &store, "c"), "auto");
    }

    #[test]
    fn applies_web_animation_effects() {
        let mut store = parse_html_document(
            "<div id=a style='translate: -100px; width: 10px; color: red'><span id=c></span></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![".wide { width: 30px }".to_owned()]);
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let find = |name: &str| {
            *all.iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap()
        };
        let (a, c) = (find("a"), find("c"));
        let keyframes = |frames: &[(f64, &str)]| {
            frames
                .iter()
                .map(|(offset, css)| {
                    (
                        *offset,
                        "linear".to_owned(),
                        "auto".to_owned(),
                        css.to_string(),
                    )
                })
                .collect::<Vec<_>>()
        };
        assert!(engine.set_web_effect(
            1,
            "linear",
            "replace",
            keyframes(&[
                (0.0, "transform: none"),
                (1.0, "transform: translateX(100px)")
            ]),
        ));
        // Only `to`: the start is the underlying value, as in Web Animations.
        assert!(engine.set_web_effect(
            2,
            "linear",
            "replace",
            keyframes(&[(1.0, "width: 20px; color: blue")])
        ));
        let active = |progress: f64| {
            vec![
                super::ActiveEffect {
                    target: a,
                    effect: 1,
                    progress,
                    before: false,
                },
                super::ActiveEffect {
                    target: a,
                    effect: 2,
                    progress,
                    before: false,
                },
            ]
        };
        assert_eq!(engine.set_web_animations(active(0.25)), 1);
        engine.flush(&mut store, 0.0);
        assert_eq!(
            engine.value(&store, a, "transform").unwrap(),
            "matrix(1, 0, 0, 1, 25, 0)"
        );
        assert_eq!(engine.value(&store, a, "translate").unwrap(), "-100px");
        assert_eq!(engine.value(&store, a, "width").unwrap(), "12.5px");
        // Descendants inherit animated values.
        assert_eq!(engine.value(&store, c, "color").unwrap(), "rgb(191, 0, 64)");

        assert_eq!(engine.set_web_animations(active(0.5)), 1);
        engine.flush(&mut store, 0.0);
        assert_eq!(
            engine.value(&store, a, "transform").unwrap(),
            "matrix(1, 0, 0, 1, 50, 0)"
        );
        assert_eq!(engine.value(&store, a, "width").unwrap(), "15px");

        // A new base style moves the implicit start keyframe.
        store.set_attribute(a, "class", "wide").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.value(&store, a, "width").unwrap(), "15px");
        store
            .set_attribute(a, "style", "translate: -100px; width: 30px; color: red")
            .unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.value(&store, a, "width").unwrap(), "25px");

        assert_eq!(engine.set_web_animations(Vec::new()), 1);
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.value(&store, a, "transform").unwrap(), "none");
        assert_eq!(engine.value(&store, a, "width").unwrap(), "30px");
        assert_eq!(engine.value(&store, c, "color").unwrap(), "rgb(255, 0, 0)");
    }

    #[test]
    fn runs_css_transitions_and_animations_on_the_timeline() {
        let mut store = parse_html_document(
            "<div id=a style='width: 100px; transition: width 1s linear'></div><p id=b></p>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            "@keyframes grow { from { height: 0px } to { height: 100px } } \
             .anim { animation: grow 2s linear 2 }"
                .to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let find = |store: &DocumentStore, name: &str| {
            *all.iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap()
        };
        let (a, b) = (find(&store, "a"), find(&store, "b"));
        let value = |engine: &StyleEngine, store: &DocumentStore, id, property| {
            engine.value(store, id, property).unwrap()
        };
        let events = |engine: &mut StyleEngine| -> Vec<(&'static str, String, f64)> {
            engine
                .take_animation_events()
                .into_iter()
                .map(|e| (e.kind.event_type(), e.name, e.elapsed))
                .collect()
        };
        assert_eq!(value(&engine, &store, a, "width"), "100px");
        assert!(!engine.animating());

        store
            .set_attribute(a, "style", "width: 200px; transition: width 1s linear")
            .unwrap();
        store.set_attribute(b, "class", "anim").unwrap();
        engine.flush(&mut store, 1.0);
        assert!(engine.animating());
        assert_eq!(value(&engine, &store, a, "width"), "100px");
        assert_eq!(value(&engine, &store, b, "height"), "0px");
        assert_eq!(
            events(&mut engine),
            [
                ("transitionrun", "width".to_owned(), 0.0),
                ("transitionstart", "width".to_owned(), 0.0),
                ("animationstart", "grow".to_owned(), 0.0),
            ]
        );

        engine.set_time(0.5);
        engine.flush(&mut store, 1.0);
        assert_eq!(value(&engine, &store, a, "width"), "150px");
        assert_eq!(value(&engine, &store, b, "height"), "25px");
        assert!(events(&mut engine).is_empty());

        engine.set_time(2.5);
        engine.flush(&mut store, 1.0);
        assert_eq!(value(&engine, &store, a, "width"), "200px");
        assert_eq!(value(&engine, &store, b, "height"), "25px");
        assert_eq!(
            events(&mut engine),
            [
                ("transitionend", "width".to_owned(), 1.0),
                ("animationiteration", "grow".to_owned(), 2.0),
            ]
        );

        engine.set_time(4.5);
        engine.flush(&mut store, 1.0);
        assert_eq!(
            events(&mut engine),
            [("animationend", "grow".to_owned(), 4.0)]
        );
        assert!(!engine.animating());
        assert_eq!(value(&engine, &store, b, "height"), "auto");
    }

    #[test]
    fn reports_a_running_pseudo_element_transition() {
        let mut store = parse_html_document("<div id=a></div>").unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            "#a::before { content: 'x'; color: rgb(0, 0, 0); transition: color 1s linear } \
             #a.on::before { color: rgb(200, 100, 0) }"
                .to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let a = store
            .element_by_id(store.document_node(), "a")
            .unwrap()
            .unwrap();
        let before = |engine: &StyleEngine, store: &DocumentStore| {
            engine.pseudo_value(store, a, "::before", "color").unwrap()
        };
        store.set_attribute(a, "class", "on").unwrap();
        engine.flush(&mut store, 0.0);
        engine.set_time(0.5);
        engine.flush(&mut store, 0.0);
        // Chromium reports the transition's current value, as for the element itself.
        assert_eq!(before(&engine, &store), "rgb(100, 50, 0)");
        // A restyle of the originating element keeps the running transition.
        store.set_attribute(a, "style", "width: 10px").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(before(&engine, &store), "rgb(100, 50, 0)");
        engine.set_time(0.75);
        engine.flush(&mut store, 0.0);
        assert_eq!(before(&engine, &store), "rgb(150, 75, 0)");
        engine.set_time(2.0);
        engine.flush(&mut store, 0.0);
        assert_eq!(before(&engine, &store), "rgb(200, 100, 0)");
    }

    #[test]
    fn lists_finishes_and_cancels_css_transitions_and_animations() {
        let mut store = parse_html_document("<div id=a></div><div id=b></div>").unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            "#a { opacity: 0; transition: opacity 1s linear 0.5s } #a.on { opacity: 1 } \
             @keyframes fade { to { opacity: 0.5 } } \
             #b.on { animation: fade 2s linear 3 alternate forwards }"
                .to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let id = |store: &DocumentStore, name| {
            store
                .element_by_id(store.document_node(), name)
                .unwrap()
                .unwrap()
        };
        let (a, b) = (id(&store, "a"), id(&store, "b"));
        let kinds = |engine: &mut StyleEngine| -> Vec<&'static str> {
            engine
                .take_animation_events()
                .into_iter()
                .map(|e| e.kind.event_type())
                .collect()
        };
        engine.set_time(1.0);
        store.set_attribute(a, "class", "on").unwrap();
        store.set_attribute(b, "class", "on").unwrap();
        engine.flush(&mut store, 0.0);
        let mut listed = engine.css_animations(&store);
        listed.sort_by_key(|item| item.transition);
        assert_eq!(listed.len(), 2);
        let (animation, transition) = (&listed[0], &listed[1]);
        assert_eq!(
            (animation.target, animation.name.as_str(), animation.created),
            (b, "fade", 1.0)
        );
        assert_eq!(
            (
                animation.iterations,
                animation.direction.as_str(),
                animation.fill.as_str()
            ),
            (3.0, "alternate", "forwards")
        );
        assert_eq!(
            (
                transition.target,
                transition.name.as_str(),
                transition.created
            ),
            (a, "opacity", 1.0)
        );
        assert_eq!((transition.delay, transition.duration), (0.5, 1.0));
        assert_eq!(kinds(&mut engine), ["transitionrun", "animationstart"]);

        // finish() during the delay: the transition starts and ends, and the element
        // takes the end value.
        assert!(engine.control_css_animation(
            &store,
            a,
            None,
            Some(1.0),
            "opacity",
            CssAnimationControl::Finish
        ));
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.value(&store, a, "opacity").unwrap(), "1");
        assert_eq!(kinds(&mut engine), ["transitionstart", "transitionend"]);

        // cancel() applies the end value without starting another transition.
        store.set_attribute(a, "class", "").unwrap();
        engine.set_time(2.0);
        engine.flush(&mut store, 0.0);
        engine.set_time(2.75);
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.value(&store, a, "opacity").unwrap(), "0.75");
        assert!(engine.control_css_animation(
            &store,
            a,
            None,
            Some(2.0),
            "opacity",
            CssAnimationControl::Cancel
        ));
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.value(&store, a, "opacity").unwrap(), "0");
        assert!(engine
            .css_animations(&store)
            .iter()
            .all(|item| !item.transition));
        assert_eq!(
            kinds(&mut engine),
            ["transitionrun", "transitionstart", "transitioncancel"]
        );

        // finish() of an animation ends its last iteration.
        assert!(engine.control_css_animation(
            &store,
            b,
            None,
            None,
            "fade",
            CssAnimationControl::Finish
        ));
        engine.flush(&mut store, 0.0);
        assert_eq!(kinds(&mut engine), ["animationend"]);
        assert!(!engine.control_css_animation(
            &store,
            b,
            None,
            None,
            "missing",
            CssAnimationControl::Cancel
        ));
    }

    #[test]
    fn shares_no_web_animation_styles() {
        // #a fades through element.animate() while its sibling restyles in the same
        // traversal; the sibling must not take #a's animated opacity from the style
        // sharing cache.
        let mut store =
            parse_html_document("<div id=p><div id=a></div><div id=b></div></div>").unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![".x div { color: red }".to_owned()]);
        engine.flush(&mut store, 0.0);
        let by_id = |store: &DocumentStore, id: &str| {
            store
                .element_by_id(store.document_node(), id)
                .unwrap()
                .unwrap()
        };
        let (a, b, p) = (by_id(&store, "a"), by_id(&store, "b"), by_id(&store, "p"));
        let frames = [(0.0, "opacity: 1"), (1.0, "opacity: 0")]
            .iter()
            .map(|(offset, css)| {
                (
                    *offset,
                    "linear".to_owned(),
                    "auto".to_owned(),
                    css.to_string(),
                )
            })
            .collect();
        assert!(engine.set_web_effect(1, "linear", "replace", frames));
        let active = vec![super::ActiveEffect {
            target: a,
            effect: 1,
            progress: 0.25,
            before: false,
        }];
        assert_eq!(engine.set_web_animations(active), 1);
        engine.flush(&mut store, 0.0);
        store.set_attribute(p, "class", "x").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(engine.value(&store, a, "opacity").unwrap(), "0.75");
        assert_eq!(engine.value(&store, b, "opacity").unwrap(), "1");
    }

    #[test]
    fn shares_no_animated_pseudo_element_styles() {
        // #a's ::after transitions while its siblings restyle in the same traversal; the
        // style sharing cache must not hand them #a's animated ::after (the verify mode,
        // on in tests, restyles everything from scratch and catches it).
        let mut store = parse_html_document(
            "<div id=p><button id=a></button><button id=b></button><button></button></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            "button::after { content: ''; opacity: 0; transition: opacity 1s linear } \
             button.on::after { opacity: 0.25 } .x button { color: red }"
                .to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let by_id = |store: &DocumentStore, id: &str| {
            store
                .element_by_id(store.document_node(), id)
                .unwrap()
                .unwrap()
        };
        let (a, b, p) = (by_id(&store, "a"), by_id(&store, "b"), by_id(&store, "p"));
        store.set_attribute(a, "class", "on").unwrap();
        engine.flush(&mut store, 0.0);
        engine.set_time(2.0);
        engine.flush(&mut store, 0.0);
        store.set_attribute(a, "class", "").unwrap();
        engine.flush(&mut store, 0.0);
        engine.set_time(2.5);
        store.set_attribute(p, "class", "x").unwrap();
        engine.flush(&mut store, 0.0);
        let after = |id| {
            engine
                .pseudo_value(&store, id, "::after", "opacity")
                .unwrap()
        };
        assert_eq!(after(a), "0.125");
        assert_eq!(after(b), "0");
    }

    #[test]
    fn serializes_computed_transforms_as_chromium_matrices() {
        // Expected values recorded from Chromium.
        let cases = [
            ("none", "none"),
            ("translateY(-50px)", "matrix(1, 0, 0, 1, 0, -50)"),
            (
                "rotate(45deg)",
                "matrix(0.707107, 0.707107, -0.707107, 0.707107, 0, 0)",
            ),
            (
                "scale(1.5) translate(10.123456px, 3px)",
                "matrix(1.5, 0, 0, 1.5, 15.1852, 4.5)",
            ),
            ("translate(50%, 10px)", "matrix(1, 0, 0, 1, 100, 10)"),
            (
                "rotateX(30deg)",
                "matrix3d(1, 0, 0, 0, 0, 0.866025, 0.5, 0, 0, -0.5, 0.866025, 0, 0, 0, 0, 1)",
            ),
            (
                "translate3d(1px,2px,3px)",
                "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1)",
            ),
            ("skewX(10deg)", "matrix(1, 0, 0.176327, 1, 0, 0)"),
            ("translateZ(0)", "matrix(1, 0, 0, 1, 0, 0)"),
        ];
        let html: String = cases
            .iter()
            .enumerate()
            .map(|(i, (transform, _))| {
                format!("<div id=t{i} style='width: 200px; height: 100px; transform: {transform}'></div>")
            })
            .collect();
        let mut store = parse_html_document(&html).unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(Vec::new());
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        for (i, (transform, expected)) in cases.iter().enumerate() {
            let name = format!("t{i}");
            let id = *all
                .iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(&name))
                })
                .unwrap();
            assert_eq!(
                engine.value(&store, id, "transform").unwrap(),
                *expected,
                "{transform}"
            );
        }
    }

    #[test]
    fn computes_legacy_word_break_break_word() {
        // Chromium keeps `break-word` as the computed word-break.
        let mut store =
            parse_html_document("<div id=a style='word-break: break-word'></div>").unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(Vec::new());
        engine.flush(&mut store, 0.0);
        let a = elements(&store)
            .into_iter()
            .find(|n| {
                matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                    if e.attributes.get("id") == Some("a"))
            })
            .unwrap();
        assert_eq!(engine.value(&store, a, "word-break").unwrap(), "break-word");
    }

    #[test]
    fn styles_children_added_with_an_attribute_change() {
        let mut store = parse_html_document("<div id=a style='display: none'></div>").unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(Vec::new());
        engine.flush(&mut store, 0.0);
        let a = elements(&store)
            .into_iter()
            .find(|n| {
                matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                    if e.attributes.get("id") == Some("a"))
            })
            .unwrap();
        // The attribute and the child change before one flush.
        store
            .set_attribute(a, "style".to_owned(), "visibility: hidden".to_owned())
            .unwrap();
        let child = store.create_element("span");
        store.append_child(a, child).unwrap();
        engine.flush(&mut store, 1.0);
        assert_eq!(
            engine.value(&store, child, "visibility").as_deref(),
            Some("hidden")
        );
    }

    #[test]
    fn computes_carried_gecko_only_properties_like_chromium() {
        let mut store = parse_html_document(
            "<div id=a style='font-size: 10px; scroll-margin-top: 1em; scrollbar-gutter: stable; \
             -webkit-text-stroke-width: 2px'><p id=b></p></div>\
             <section id=c class=pad></section>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            ".pad { scroll-padding: 1px 2px; content-visibility: hidden }".to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let all = elements(&store);
        let get = |name: &str, property: &str| {
            let id = *all
                .iter()
                .find(|n| {
                    matches!(&store.node(**n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap();
            engine.value(&store, id, property).unwrap()
        };
        assert_eq!(get("a", "scroll-margin-top"), "10px");
        assert_eq!(get("a", "scroll-margin"), "10px 0px 0px");
        assert_eq!(get("a", "scrollbar-gutter"), "stable");
        // Not inherited, except -webkit-text-stroke-width.
        assert_eq!(get("b", "scroll-margin-top"), "0px");
        assert_eq!(get("b", "scrollbar-gutter"), "auto");
        assert_eq!(get("b", "-webkit-text-stroke-width"), "2px");
        assert_eq!(get("c", "scroll-padding-left"), "2px");
        assert_eq!(get("c", "scroll-padding"), "1px 2px");
        assert_eq!(get("c", "content-visibility"), "hidden");
        assert_eq!(get("b", "content-visibility"), "visible");
        assert_eq!(get("b", "scroll-padding-top"), "auto");
    }

    #[test]
    fn computes_form_states() {
        let mut store = parse_html_document(
            "<form id=f><fieldset id=fs><input id=a required placeholder=p>\
             <input id=r1 type=radio name=g><input id=r2 type=radio name=g></fieldset></form>\
             <div lang=fr-CA><p id=l>x</p></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            "input:invalid { margin-left: 1px } input:placeholder-shown { margin-top: 2px } \
             input:disabled { margin-right: 3px } input:indeterminate { margin-bottom: 4px } \
             form:invalid { padding-left: 5px } p:lang(fr) { padding-top: 6px }"
                .to_owned(),
        ]);
        let find = |store: &DocumentStore, name: &str| {
            elements(store)
                .into_iter()
                .find(|n| {
                    matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap()
        };
        let (a, r1, r2, f, fs) = (
            find(&store, "a"),
            find(&store, "r1"),
            find(&store, "r2"),
            find(&store, "f"),
            find(&store, "fs"),
        );
        let l = find(&store, "l");
        engine.flush(&mut store, 0.0);
        let v = |e: &StyleEngine, s: &DocumentStore, id, p| e.value(s, id, p).unwrap();
        assert_eq!(v(&engine, &store, a, "margin-left"), "1px");
        assert_eq!(v(&engine, &store, a, "margin-top"), "2px");
        assert_eq!(v(&engine, &store, r1, "margin-bottom"), "4px");
        assert_eq!(v(&engine, &store, f, "padding-left"), "5px");
        assert_eq!(v(&engine, &store, l, "padding-top"), "6px");

        // A dirty value mirrored from the runtime fills the input.
        store
            .set_control_state(
                a,
                crate::document::ControlState {
                    value: Some("x".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        // Checking another radio in the group clears both radios' indeterminate state.
        store
            .set_selector_form_state(
                r2,
                crate::document::SelectorFormState {
                    checked: Some(true),
                    ..Default::default()
                },
            )
            .unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(v(&engine, &store, a, "margin-left"), "0px");
        assert_eq!(v(&engine, &store, a, "margin-top"), "0px");
        assert_eq!(v(&engine, &store, f, "padding-left"), "0px");
        assert_eq!(v(&engine, &store, r1, "margin-bottom"), "0px");

        // Disabling the fieldset disables its controls.
        store.set_attribute(fs, "disabled", "").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(v(&engine, &store, a, "margin-right"), "3px");
    }

    /// Toggling a select's `disabled` restyles its options and optgroups, which match
    /// `:disabled` with it, as in Chromium.
    #[test]
    fn restyles_options_when_their_select_is_disabled() {
        let mut store = parse_html_document(
            "<select id=s disabled><option id=o1></option><optgroup id=og>\
             <option id=o2></option></optgroup></select>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            "option:disabled, optgroup:disabled { margin-left: 1px } \
             option:enabled, optgroup:enabled { margin-left: 2px }"
                .to_owned(),
        ]);
        let find = |name: &str| {
            elements(&store)
                .into_iter()
                .find(|n| {
                    matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(name))
                })
                .unwrap()
        };
        let ids = ["o1", "og", "o2"].map(find);
        let s = find("s");
        let margins = |e: &StyleEngine, store: &DocumentStore| {
            ids.map(|id| e.value(store, id, "margin-left").unwrap())
        };
        engine.flush(&mut store, 0.0);
        assert_eq!(margins(&engine, &store), ["1px"; 3]);
        store.remove_attribute(s, "disabled").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(margins(&engine, &store), ["2px"; 3]);
        store.set_attribute(s, "disabled", "").unwrap();
        engine.flush(&mut store, 0.0);
        assert_eq!(margins(&engine, &store), ["1px"; 3]);
    }

    #[test]
    fn page_color_scheme_resolves_normal_and_leaves_media_queries_light() {
        use super::page_color_scheme_is_dark as dark;
        let list = |items: &[&str]| items.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(!dark(&list(&[])));
        assert!(dark(&list(&["dark"])));
        assert!(dark(&list(&[" only dark\n"])));
        assert!(!dark(&list(&["light dark"])));
        assert!(!dark(&list(&["normal", "dark"])));
        // The first content that parses applies.
        assert!(dark(&list(&[
            "",
            "light,dark",
            ",,invalid",
            "dark",
            "light"
        ])));
        assert!(!dark(&list(&["dark; color: red"])));
        assert!(!dark(&list(&["inherit", "dark"])));

        let css = "@media (prefers-color-scheme: dark) { #n { width: 1px } } \
                   @media (prefers-color-scheme: light) { #n { height: 2px } } \
                   #n { color: CanvasText } #o { color-scheme: only light; color: CanvasText }";
        let mut store = parse_html_document("<div id=n></div><div id=o></div>").unwrap();
        let by_id = |store: &DocumentStore, id: &str| {
            elements(store)
                .into_iter()
                .find(|n| {
                    matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(id))
                })
                .unwrap()
        };
        let (n, o) = (by_id(&store, "n"), by_id(&store, "o"));
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![css.to_owned()]);
        engine.flush(&mut store, 0.0);
        let light = engine.value(&store, n, "color").unwrap();
        for dark in [true, false] {
            engine.set_page_color_scheme(&store, dark);
            engine.flush(&mut store, 0.0);
            let value = |id, p| engine.value(&store, id, p).unwrap_or_default();
            assert_eq!(value(n, "color") != light, dark);
            assert_eq!(value(n, "color-scheme"), "normal");
            assert_eq!(value(o, "color"), light);
            assert_eq!([value(n, "width"), value(n, "height")], ["auto", "2px"]);
        }
        let sheet = super::sheets::CssomSheet::new(css);
        assert_eq!(sheet.rule_prelude(&[0]), "(prefers-color-scheme: dark)");
        assert_eq!(sheet.rule_prelude(&[1]), "(prefers-color-scheme: light)");
    }

    #[test]
    fn prefers_reduced_motion_follows_the_device_setting() {
        let css = "@media (prefers-reduced-motion: reduce) { div { width: 1px } } \
                   @media (PREFERS-REDUCED-MOTION:no-preference) { div { height: 2px } } \
                   @media not (prefers-reduced-motion) { div { margin-left: 3px } }";
        for reduce in [false, true] {
            super::set_prefers_reduced_motion(reduce);
            let mut store = parse_html_document("<div id=d></div>").unwrap();
            let div = elements(&store)
                .into_iter()
                .find(|n| {
                    matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some("d"))
                })
                .unwrap();
            let mut engine = StyleEngine::new(1024, 768);
            engine.set_author_sheets(vec![css.to_owned()]);
            engine.flush(&mut store, 0.0);
            let value = |p| engine.value(&store, div, p).unwrap_or_default();
            let want = if reduce {
                ["1px", "auto", "0px"]
            } else {
                ["auto", "2px", "3px"]
            };
            let got = [value("width"), value("height"), value("margin-left")];
            assert_eq!(got, want.map(String::from), "{reduce}");

            let sheet = super::sheets::CssomSheet::new(css);
            assert_eq!(sheet.rule_prelude(&[0]), "(prefers-reduced-motion: reduce)");
            assert_eq!(
                sheet.rule_prelude(&[1]),
                "(prefers-reduced-motion: no-preference)"
            );
            assert_eq!(sheet.rule_prelude(&[2]), "not (prefers-reduced-motion)");
            assert!(sheet
                .rule_css_text(&[0])
                .starts_with("@media (prefers-reduced-motion: reduce) {"));
        }
        super::set_prefers_reduced_motion(false);
    }

    #[test]
    fn textarea_overflow_computes_visible_as_auto() {
        let mut store = parse_html_document(
            "<textarea id=a></textarea><textarea id=b style='overflow: visible'></textarea>\
             <textarea id=c style='overflow-y: hidden'></textarea>\
             <textarea id=d style='overflow-x: clip'></textarea><div id=e></div>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.flush(&mut store, 0.0);
        let by_id = |id: &str| {
            elements(&store)
                .into_iter()
                .find(|n| {
                    matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(id))
                })
                .unwrap()
        };
        let value = |id, p| engine.value(&store, by_id(id), p).unwrap_or_default();
        assert_eq!(value("a", "overflow"), "auto");
        assert_eq!(value("b", "overflow-x"), "auto");
        assert_eq!(value("c", "overflow"), "auto hidden");
        assert_eq!(value("c", "overflow-block"), "hidden");
        assert_eq!(value("d", "overflow"), "clip auto");
        assert_eq!(value("e", "overflow"), "visible");
    }

    #[test]
    fn pseudo_element_styles_resolve_whether_or_not_they_generate_a_box() {
        let mut store = parse_html_document(
            "<div id=a style='color: rgb(9, 9, 9)'></div><input id=b placeholder=p>\
             <ul><li id=c>x</li></ul>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.set_author_sheets(vec![
            "#a::before { content: 'x'; width: 1px } #a::after { height: 2px } \
             #b::placeholder { color: rgb(4, 5, 6) } #c::marker { color: rgb(7, 8, 9) }"
                .to_owned(),
        ]);
        engine.flush(&mut store, 0.0);
        let by_id = |id: &str| {
            elements(&store)
                .into_iter()
                .find(|n| {
                    matches!(&store.node(*n).unwrap().kind, NodeKind::Element(e)
                        if e.attributes.get("id") == Some(id))
                })
                .unwrap()
        };
        let value = |id, pseudo, p| engine.pseudo_value(&store, by_id(id), pseudo, p);
        let some = |v: &str| Some(v.to_owned());
        assert_eq!(value("a", "::before", "width"), some("1px"));
        assert_eq!(value("a", ":before", "content"), some("\"x\""));
        // A matched ::after without content, and an unmatched ::first-line, still have
        // styles: their rules and what they inherit.
        assert_eq!(value("a", "::AFTER", "height"), some("2px"));
        assert_eq!(value("a", "::after", "color"), some("rgb(9, 9, 9)"));
        assert_eq!(value("a", "::first-line", "color"), some("rgb(9, 9, 9)"));
        assert_eq!(value("b", "::placeholder", "color"), some("rgb(4, 5, 6)"));
        assert_eq!(value("c", "::marker", "color"), some("rgb(7, 8, 9)"));
        assert_eq!(value("a", "::nope", "color"), None);
    }
    /// The properties behind the Servo prefs `init_prefs` enables parse and compute, and
    /// getComputedStyle reports zoomed elements' lengths unzoomed, as Chromium does.
    #[test]
    fn chromium_prefs_and_zoom() {
        let mut store = parse_html_document(
            "<div id=outer style='zoom: 2'><div id=zoomed style='line-height: 1.5; \
             font-size: 10px; width: 20px; height: 10px; transform: translate(10px, 50%)'>\
             </div><p id=em style='line-height: 2em; font-size: 10px'></p></div>\
             <div id=emphasis style='text-emphasis: filled red'></div>\
             <div id=plain style='counter-reset: a 2; writing-mode: vertical-rl; margin-inline-start: 5px; text-overflow: ellipsis; \
             -webkit-text-fill-color: blue; scrollbar-width: thin; font-size-adjust: 0.5; \
             font-variant-caps: all-petite-caps'></div>\
             <input id=input><input id=hidden type=hidden><button id=button></button>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.flush(&mut store, 0.0);
        let value = |id: &str, property: &str| {
            let node = store
                .element_by_id(store.document_node(), id)
                .unwrap()
                .unwrap();
            engine.value(&store, node, property).unwrap()
        };
        assert_eq!(value("outer", "zoom"), "2");
        assert_eq!(value("zoomed", "zoom"), "1");
        assert_eq!(value("zoomed", "line-height"), "15px");
        assert_eq!(value("em", "line-height"), "20px");
        assert_eq!(value("zoomed", "width"), "20px");
        assert_eq!(value("zoomed", "transform"), "matrix(1, 0, 0, 1, 10, 5)");
        assert_eq!(value("plain", "zoom"), "1");
        assert_eq!(value("emphasis", "text-emphasis-style"), "circle");
        assert_eq!(value("emphasis", "text-emphasis-color"), "rgb(255, 0, 0)");
        assert_eq!(value("plain", "counter-reset"), "a 2");
        assert_eq!(value("plain", "writing-mode"), "vertical-rl");
        assert_eq!(value("plain", "margin-top"), "5px");
        assert_eq!(value("plain", "text-overflow"), "ellipsis");
        assert_eq!(value("plain", "-webkit-text-fill-color"), "rgb(0, 0, 255)");
        assert_eq!(value("plain", "scrollbar-width"), "thin");
        assert_eq!(value("plain", "font-size-adjust"), "0.5");
        assert_eq!(value("plain", "font-variant-caps"), "all-petite-caps");
        assert_eq!(value("input", "appearance"), "auto");
        assert_eq!(value("button", "appearance"), "auto");
        assert_eq!(value("hidden", "appearance"), "none");
        assert_eq!(value("plain", "appearance"), "none");
    }

    /// The computed `font` shorthand quotes family names with spaces, as `font-family`
    /// does in Chromium, not the whole value.
    #[test]
    fn font_shorthand_quotes_only_family_names() {
        let mut store = parse_html_document(
            "<!doctype html><p id=p></p><p id=list style=\"font: italic bold 12px/30px Georgia, \
             'Times New Roman', serif\"></p>",
        )
        .unwrap();
        let mut engine = StyleEngine::new(1024, 768);
        engine.flush(&mut store, 0.0);
        let value = |id: &str| {
            let node = store
                .element_by_id(store.document_node(), id)
                .unwrap()
                .unwrap();
            engine.value(&store, node, "font").unwrap()
        };
        assert_eq!(value("p"), "16px \"Times New Roman\"");
        assert_eq!(
            value("list"),
            "italic 700 12px / 30px Georgia, \"Times New Roman\", serif"
        );
    }

    /// Without a doctype the document is in quirks mode: class and ID selectors in style
    /// rules match case-insensitively, and a style attribute takes unitless lengths and
    /// hex colors without `#`, as in Chromium. A doctype turns both off.
    #[test]
    fn quirks_mode_applies_to_selectors_and_style_attributes() {
        let html = "<div id=p class=Foo style='margin-top: 7; color: ff0000'></div><div id=q class=Foo></div>";
        for (doctype, quirks) in [("", true), ("<!doctype html>", false)] {
            let mut store = parse_html_document(&format!("{doctype}{html}")).unwrap();
            let mut engine = StyleEngine::new(1024, 768);
            engine.set_author_sheets(vec![
                ".foo { color: rgb(0, 0, 255) } #Q { margin-left: 3px }".into(),
            ]);
            engine.flush(&mut store, 0.0);
            let value = |id: &str, property: &str| {
                let node = store
                    .element_by_id(store.document_node(), id)
                    .unwrap()
                    .unwrap();
                engine.value(&store, node, property).unwrap()
            };
            if quirks {
                assert_eq!(value("p", "margin-top"), "7px");
                assert_eq!(value("p", "color"), "rgb(255, 0, 0)");
                assert_eq!(value("q", "color"), "rgb(0, 0, 255)");
                assert_eq!(value("q", "margin-left"), "3px");
            } else {
                assert_eq!(value("p", "margin-top"), "0px");
                assert_eq!(value("p", "color"), "rgb(0, 0, 0)");
                assert_eq!(value("q", "color"), "rgb(0, 0, 0)");
                assert_eq!(value("q", "margin-left"), "0px");
            }
        }
    }

    #[test]
    fn css_supports_follows_what_parses() {
        use super::declarations::supports;
        for (condition, expected) in [
            ("(display: grid)", true),
            ("display: grid", true),
            ("(zoom: 2)", true),
            ("text-emphasis: filled", true),
            ("(color: nonsense)", false),
            ("(frobnicate: 1)", false),
            ("not (frobnicate: 1)", true),
            ("(display: grid) and (line-clamp: 2)", false),
            ("selector(:has(a))", true),
            ("selector(::-webkit-nope)", false),
            ("resize: both", true),
            ("display: grid; color: red", false),
            ("", false),
        ] {
            assert_eq!(supports(condition, None), expected, "{condition:?}");
        }
        for (property, value, expected) in [
            ("display", "grid", true),
            ("DISPLAY", "grid", true),
            ("display", "grid !important", false),
            ("display", "nonsense", false),
            ("display", "grid; color: red", false),
            ("zoom", "150%", true),
            ("appearance", "auto", true),
            ("--custom", "anything [here]", true),
            ("line-clamp", "2", false),
            ("ruby-position", "under", false),
            ("scroll-margin-top", "4px", true),
        ] {
            assert_eq!(
                supports(property, Some(value)),
                expected,
                "{property}: {value}"
            );
        }
    }
}
