//! Spike: getComputedStyle computed by Stylo over the native `DocumentStore`.
//!
//! The runtime pushes the document's author stylesheets as text and asks for one
//! property at a time. Before answering, `flush` syncs a side table of per-element
//! style state with the store (attributes, element state, children), records Stylo
//! snapshots for what changed so Stylo's invalidation can compute restyle hints, and
//! runs Stylo's sequential traversal. Shadow trees are not supported.

mod dom;

use std::sync::atomic::Ordering;
use std::sync::Once;

use html5ever::{local_name, ns, LocalName, Namespace};
use selectors::matching::QuirksMode;
use style::animation::DocumentAnimationSet;
use style::attr::{AttrIdentifier, AttrValue};
use style::context::{
    RegisteredSpeculativePainter, RegisteredSpeculativePainters, SharedStyleContext, StyleContext,
    ThreadLocalStyleContext,
};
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
    ComputedValues, NonCustomPropertyId, PropertyDeclaration, PropertyId, ShorthandId,
};
use style::queries::values::PrefersColorScheme;
use style::selector_parser::{ServoElementSnapshot, SnapshotMap};
use style::servo::media_features::PointerCapabilities;
use style::servo_arc::Arc;
use style::shared_lock::{SharedRwLock, StylesheetGuards};
use style::stylesheets::{
    AllowImportRules, CssRuleType, DocumentStyleSheet, Origin, Stylesheet, UrlExtraData,
};
use style::stylist::{RuleInclusion, Stylist};
use style::thread_state::{self, ThreadState};
use style::traversal::{recalc_style_at, resolve_style, DomTraversal};
use style::traversal_flags::TraversalFlags;
use style::values::computed::font::{GenericFontFamily, QueryFontMetricsFlags};
use style::values::computed::{CSSPixelLength, Length};
use style::values::{resolved, GenericAtomIdent};
use style::Atom;
use style_traits::CssStringWriter;
use stylo_dom::ElementState;

use crate::{DocumentStore, ElementNamespace, NodeId, NodeKind};
use dom::{Entry, Shared, StyNode, SN};

const UA_CSS: &str = include_str!("ua.css");

fn init_prefs() {
    static INIT: Once = Once::new();
    INIT.call_once(|| {
        stylo_static_prefs::set_pref!("layout.css.has-selector.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.columns.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.contain.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.backdrop-filter.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-variations.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.masking.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.overscroll-behavior.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scroll-behavior.enabled", true);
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

fn url_data() -> UrlExtraData {
    UrlExtraData(Arc::new(url::Url::parse("about:blank").unwrap()))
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
    author_sheets: Vec<DocumentStyleSheet>,
    nodes: Vec<Option<Box<Entry>>>,
    snapshots: SnapshotMap,
    animations: DocumentAnimationSet,
    synced_version: Option<f64>,
    /// Elements whose state had FOCUS_WITHIN set on the last sync.
    pub stats: EngineStats,
}

#[derive(Default, Clone, Copy, Debug)]
pub struct EngineStats {
    pub flushes: u64,
    pub sync_ns: u64,
    pub traverse_ns: u64,
}

impl StyleEngine {
    pub fn new(width: u32, height: u32) -> Self {
        init_prefs();
        let lock = SharedRwLock::new();
        let url = url_data();
        let mut stylist = Stylist::new(
            make_device(width as f32, height as f32),
            QuirksMode::NoQuirks,
        );
        let ua = Stylesheet::from_str(
            UA_CSS,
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
                lock,
            }),
            stylist,
            url,
            viewport: (width, height),
            author_sources: Vec::new(),
            author_sheets: Vec::new(),
            nodes: Vec::new(),
            snapshots: SnapshotMap::new(),
            animations: DocumentAnimationSet::default(),
            synced_version: None,
            stats: EngineStats::default(),
        }
    }

    pub fn viewport(&self) -> (u32, u32) {
        self.viewport
    }

    /// Replaces the author stylesheets if their text changed.
    pub fn set_author_sheets(&mut self, sources: Vec<String>) {
        if sources == self.author_sources {
            return;
        }
        let guard = self.shared.lock.read();
        for sheet in self.author_sheets.drain(..) {
            self.stylist.remove_stylesheet(sheet, &guard);
        }
        for css in &sources {
            let sheet = Stylesheet::from_str(
                css,
                self.url.clone(),
                Origin::Author,
                Arc::new(self.shared.lock.wrap(MediaList::empty())),
                self.shared.lock.clone(),
                None,
                None,
                QuirksMode::NoQuirks,
                AllowImportRules::No,
            );
            let sheet = DocumentStyleSheet(Arc::new(sheet));
            self.stylist.append_stylesheet(sheet.clone(), &guard);
            self.author_sheets.push(sheet);
        }
        drop(guard);
        self.author_sources = sources;
        self.synced_version = None;
    }

    /// Brings styles up to date with the store unless `version` was already synced.
    pub fn flush(&mut self, store: &DocumentStore, version: f64) {
        if self.synced_version == Some(version) {
            return;
        }
        self.stats.flushes += 1;
        let start = std::time::Instant::now();
        let root = store.document_element();
        if !matches!(store.node(root).map(|n| &n.kind), Ok(NodeKind::Element(_))) {
            self.synced_version = Some(version);
            return;
        }
        self.sync(store, root);
        let synced = std::time::Instant::now();
        self.stats.sync_ns += (synced - start).as_nanos() as u64;

        self.shared.store.set(store);
        self.shared.nodes.set(&self.nodes);
        thread_state::enter(ThreadState::LAYOUT);
        {
            let guard = self.shared.lock.read();
            let guards = StylesheetGuards::same(&guard);
            let root_el = SN(self.nodes[root.index()].as_deref().unwrap());
            self.stylist
                .flush(&guards)
                .process_style(root_el, Some(&self.snapshots));
            let context = SharedStyleContext {
                traversal_flags: TraversalFlags::empty(),
                stylist: &self.stylist,
                options: GLOBAL_STYLE_DATA.options.clone(),
                guards,
                visited_styles_enabled: false,
                animations: self.animations.clone(),
                current_time_for_animations: 0.0,
                snapshot_map: &self.snapshots,
                registered_speculative_painters: &NoPainters,
            };
            let token = RecalcStyle::pre_traverse(root_el, &context);
            if token.should_traverse() {
                let traversal = RecalcStyle { context };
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
        thread_state::exit(ThreadState::LAYOUT);
        self.stats.traverse_ns += synced.elapsed().as_nanos() as u64;
        self.synced_version = Some(version);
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

    fn sync(&mut self, store: &DocumentStore, root: NodeId) {
        let focus_within = focus_within_set(store);
        self.ensure_entry(store.document_node());
        let mut stack = vec![root];
        while let Some(id) = stack.pop() {
            let Ok(node) = store.node(id) else { continue };
            let NodeKind::Element(element) = &node.kind else {
                self.ensure_entry(id);
                continue;
            };
            let index = id.index();
            if self.nodes.len() <= index {
                self.nodes.resize_with(index + 1, || None);
            }
            let local = LocalName::from(element.local_name.as_str());
            let ns = namespace(element.namespace);
            let mut children = Vec::new();
            let mut child = node.first_child;
            while let Some(c) = child {
                children.push(c);
                child = store.node(c).ok().and_then(|n| n.next_sibling);
            }
            let attrs: Vec<(LocalName, String)> = element
                .attributes
                .iter()
                .map(|(n, v)| (LocalName::from(n), v.to_owned()))
                .collect();
            let state = element_state(store, id, &local, &ns, &attrs, &focus_within);

            let fresh = match self.nodes[index].as_deref() {
                Some(Entry {
                    id: existing,
                    el: Some(sty),
                    ..
                }) => *existing != id || sty.local != local,
                _ => true,
            };
            let mut dirty = false;
            if fresh {
                let mut sty = StyNode::new(local, ns);
                apply_attrs(&mut sty, attrs, &self.shared.lock, &self.url);
                sty.state = state;
                sty.children = children.clone();
                self.nodes[index] = Some(Box::new(Entry {
                    id,
                    shared: &*self.shared,
                    el: Some(sty),
                }));
                dirty = true;
            } else {
                let sty = self.nodes[index].as_mut().unwrap().el.as_mut().unwrap();
                let attrs_changed = sty.attrs != attrs;
                let state_changed = sty.state != state;
                if (attrs_changed || state_changed) && sty.is_styled() {
                    let snapshot = ServoElementSnapshot {
                        state: Some(sty.state),
                        attrs: attrs_changed.then(|| snapshot_attrs(&sty.attrs)),
                        changed_attrs: if attrs_changed {
                            changed_attr_names(&sty.attrs, &attrs)
                        } else {
                            Vec::new()
                        },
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
                    let style_of = |list: &[(LocalName, String)]| {
                        list.iter()
                            .find(|(n, _)| *n == local_name!("style"))
                            .map(|(_, v)| v.clone())
                    };
                    let style_changed = style_of(&sty.attrs) != style_of(&attrs);
                    apply_attrs(sty, attrs, &self.shared.lock, &self.url);
                    // Snapshots only drive selector invalidation; a new style attribute
                    // needs its own hint, as in Servo.
                    if style_changed {
                        if let Some(mut data) = sty.element_data_mut() {
                            data.hint.insert(RestyleHint::RESTYLE_STYLE_ATTRIBUTE);
                        }
                        dirty = true;
                    }
                }
                sty.state = state;
                if sty.children != children {
                    if let Some(mut data) = sty.element_data_mut() {
                        data.hint.insert(RestyleHint::restyle_subtree());
                    }
                    sty.children = children.clone();
                    sty.dirty_descendants.store(true, Ordering::Relaxed);
                    dirty = true;
                }
            }
            if dirty {
                self.mark_ancestors_dirty(store, id);
            }
            for c in children.into_iter().rev() {
                stack.push(c);
            }
        }
    }

    fn mark_ancestors_dirty(&self, store: &DocumentStore, id: NodeId) {
        let mut parent = store.node(id).ok().and_then(|n| n.parent);
        while let Some(p) = parent {
            if let Some(Some(Entry {
                id, el: Some(sty), ..
            })) = self.nodes.get(p.index()).map(|e| e.as_deref())
            {
                if *id == p {
                    sty.dirty_descendants.store(true, Ordering::Relaxed);
                }
            }
            parent = store.node(p).ok().and_then(|n| n.parent);
        }
    }

    fn styled(&self, store: &DocumentStore, id: NodeId) -> Option<Arc<ComputedValues>> {
        let entry = self.nodes.get(id.index())?.as_deref()?;
        if entry.id != id {
            return None;
        }
        let sty = entry.el.as_ref()?;
        self.shared.store.set(store);
        self.shared.nodes.set(&self.nodes);
        if let Some(primary) = sty
            .element_data()
            .and_then(|d| d.styles.get_primary().cloned())
        {
            return Some(primary);
        }
        // Not styled by the traversal: inside a display:none subtree. Resolve on demand.
        thread_state::enter(ThreadState::LAYOUT);
        let guard = self.shared.lock.read();
        let shared = SharedStyleContext {
            traversal_flags: TraversalFlags::empty(),
            stylist: &self.stylist,
            options: GLOBAL_STYLE_DATA.options.clone(),
            guards: StylesheetGuards::same(&guard),
            visited_styles_enabled: false,
            animations: self.animations.clone(),
            current_time_for_animations: 0.0,
            snapshot_map: &self.snapshots,
            registered_speculative_painters: &NoPainters,
        };
        let styles = {
            let mut thread_local = ThreadLocalStyleContext::new();
            let mut context = StyleContext {
                shared: &shared,
                thread_local: &mut thread_local,
            };
            resolve_style(&mut context, SN(entry), RuleInclusion::All, None, None)
        };
        drop(guard);
        thread_state::exit(ThreadState::LAYOUT);
        Some(styles.primary().clone())
    }

    /// The resolved value of `property` for an element synced by the last flush, or
    /// `None` when the element is not in the styled tree.
    pub fn value(&self, store: &DocumentStore, id: NodeId, property: &str) -> Option<String> {
        let styles = self.styled(store, id)?;
        let Ok(property_id) = PropertyId::parse_enabled_for_all_content(property) else {
            return Some(String::new());
        };
        Some(serialize_property(&styles, property, &property_id))
    }

    /// Every enabled longhand and its value, as `[name, value, name, value, ...]`.
    pub fn all_values(&self, store: &DocumentStore, id: NodeId) -> Option<Vec<String>> {
        let styles = self.styled(store, id)?;
        let mut out = Vec::new();
        for name in property_names() {
            if let Ok(pid) = PropertyId::parse_enabled_for_all_content(name) {
                out.push((*name).to_owned());
                out.push(serialize_property(&styles, name, &pid));
            }
        }
        Some(out)
    }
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
) {
    sty.id = None;
    sty.classes.clear();
    sty.style_attr = None;
    for (name, value) in &attrs {
        if *name == local_name!("id") {
            sty.id = Some(Atom::from(value.as_str()));
        } else if *name == local_name!("class") {
            sty.classes = value.split_ascii_whitespace().map(Atom::from).collect();
        } else if *name == local_name!("style") {
            let block =
                parse_style_attribute(value, url, None, QuirksMode::NoQuirks, CssRuleType::Style);
            sty.style_attr = Some(Arc::new(lock.wrap(block)));
        }
    }
    sty.attrs = attrs;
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
    attrs: &[(LocalName, String)],
    focus_within: &[NodeId],
) -> ElementState {
    let mut state = ElementState::empty();
    let attr = |name: &str| {
        attrs
            .iter()
            .find(|(n, _)| &**n == name)
            .map(|(_, v)| v.as_str())
    };
    if *ns != ns!(html) {
        return state;
    }
    if store.selector_focus_matches(id) {
        state |= ElementState::FOCUS;
    }
    if focus_within.contains(&id) {
        state |= ElementState::FOCUS_WITHIN;
    }
    let form_control = matches!(
        &**local,
        "button" | "input" | "select" | "textarea" | "optgroup" | "option" | "fieldset"
    );
    if form_control {
        state |= if attr("disabled").is_some() {
            ElementState::DISABLED
        } else {
            ElementState::ENABLED
        };
    }
    if *local == local_name!("input") {
        let kind = attr("type").unwrap_or("");
        if (kind.eq_ignore_ascii_case("checkbox") || kind.eq_ignore_ascii_case("radio"))
            && store
                .selector_form_state(id)
                .checked
                .unwrap_or_else(|| attr("checked").is_some())
        {
            state |= ElementState::CHECKED;
        }
    }
    if *local == local_name!("option")
        && store
            .selector_form_state(id)
            .selected
            .unwrap_or_else(|| attr("selected").is_some())
    {
        state |= ElementState::CHECKED;
    }
    if matches!(&**local, "a" | "area") && attr("href").is_some() {
        state |= ElementState::UNVISITED;
    }
    if matches!(&**local, "details" | "dialog") && attr("open").is_some() {
        state |= ElementState::OPEN;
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

fn serialize_property(styles: &ComputedValues, name: &str, property_id: &PropertyId) -> String {
    let css = match property_id.as_shorthand() {
        Ok(shorthand) => serialize_shorthand(styles, shorthand),
        Err(declaration_id) => styles.computed_value_to_string(declaration_id),
    };
    patch_chromium(name, css)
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
        "font-family" | "font" => quote_font_families(&css),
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
}

impl<'dom> DomTraversal<SN<'dom>> for RecalcStyle<'_> {
    fn process_preorder<F: FnMut(SN<'dom>)>(
        &self,
        context: &mut StyleContext<SN<'dom>>,
        node: SN<'dom>,
        note_child: F,
    ) {
        if let Some(el) = node.as_element() {
            let mut data = unsafe { el.ensure_data() };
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
