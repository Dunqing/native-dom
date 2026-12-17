//! `StyleEngine`: author and shadow sheets, flushing (sync, invalidation, restyle) and
//! the read API. Its methods are split by area into the submodules.

use crate::document::StyleChange;
use crate::stylo::device::{make_device, NoPainters};
use crate::stylo::dom::{Entry, ShadowState, Shared, StyNode, SN};
use crate::stylo::profile::init_prefs;
#[cfg(test)]
use crate::stylo::sheet_handle;
use crate::stylo::state::focus_within_set;
use crate::stylo::traversal::RecalcStyle;
use crate::stylo::{carried, effects, forms, profile, sheets, verify};
use crate::stylo::{is_connected, quirks_mode, url_data, AnimationEvent, EngineSheet, SheetHandle};
use crate::{DocumentStore, NodeId, NodeKind};
use selectors::matching::QuirksMode;
use std::sync::atomic::Ordering;
use style::animation::DocumentAnimationSet;
use style::context::SharedStyleContext;
use style::global_style_data::GLOBAL_STYLE_DATA;
use style::media_queries::MediaList;
use style::queries::values::PrefersColorScheme;
use style::selector_parser::SnapshotMap;
use style::servo_arc::Arc;
use style::shared_lock::StylesheetGuards;
use style::stylesheets::{AllowImportRules, DocumentStyleSheet, Origin, Stylesheet, UrlExtraData};
use style::stylist::Stylist;
use style::thread_state::{self, ThreadState};
use style::traversal::DomTraversal;
use style::traversal_flags::TraversalFlags;
use style::Atom;

pub(super) mod animation;
mod invalidation;
mod sync;
mod values;

pub struct StyleEngine {
    pub(super) shared: Box<Shared>,
    pub(super) stylist: Stylist,
    url: UrlExtraData,
    /// Interned presentational hint blocks (`hints::HintCache`).
    hint_cache: crate::stylo::hints::HintCache,
    viewport: (u32, u32),
    author_sources: Vec<String>,
    author_sheets: Vec<EngineSheet>,
    /// The Stylo sheets the stylist has for `author_sheets`, in order.
    author_segments: Vec<DocumentStyleSheet>,
    pub(super) nodes: Vec<Option<Box<Entry>>>,
    pub(super) snapshots: SnapshotMap,
    pub(super) animations: DocumentAnimationSet,
    /// Web Animations effects, which the runtime times (`effects.rs`).
    pub(super) web_effects: effects::WebEffects,
    /// The document timeline's time in seconds, which CSS animations and transitions
    /// run on (see `set_time`).
    pub(super) now: f64,
    /// Whether animations or transitions are running, so time passing restyles.
    pub(super) animating: bool,
    /// Whether a running transition or finite animation has events still to fire.
    pub(super) needs_ticks: bool,
    /// Whether time passed since the last flush while `animating`.
    pub(super) time_dirty: bool,
    /// The timeline time of the last animation tick (`tick_animations`).
    ticked_at: f64,
    /// What Stylo's animation state doesn't keep (`engine/animation.rs`).
    pub(super) marks: animation::AnimationMarks,
    /// The CSS animations and transitions script controls (`css_animations.rs`).
    pub(super) script_timings: Vec<super::css_animations::ScriptTiming>,
    /// Stable identities for the last getAnimations() listing, independent of start times.
    pub(super) listed_transitions: super::css_animations::ListedTransitions,
    /// Whether an inline style mentions transitions or animations.
    inline_may_animate: bool,
    /// Animation and transition events the flushes found, for the runtime to fire.
    pub(super) animation_events: Vec<AnimationEvent>,
    /// While an animation frame restyles (`tick_frame`): the events of its timeline
    /// step, which are due in this frame.
    frame_events: Option<Vec<AnimationEvent>>,
    /// The events of the last frame's restyle (transitions and animations it started or
    /// canceled), which are due in the next frame.
    pub(super) next_frame_events: Vec<AnimationEvent>,
    epoch: Option<u64>,
    cascade_dirty: bool,
    /// Whether a style rule's declarations changed in place: the document restyles
    /// with the cascade data it has (`SheetState::declarations`).
    restyle_document: bool,
    /// Whether the rules changed since the last flush, which may have changed
    /// `@keyframes` rules: the next traversal then updates running CSS animations from
    /// them, as Gecko's does after a CSSOM edit.
    rules_changed: bool,
    /// Whether a sheet uses `:has()`, which child-list changes must then invalidate.
    sheets_have_relative_selectors: bool,
    /// Whether a shadow root's sheets ever used `:has()`.
    shadow_have_relative_selectors: bool,
    /// Conservative OR of `SheetState::capabilities` across active author sheets.
    sheet_capabilities: u32,
    shadow_sheet_capabilities: u32,
    /// Styled elements whose child lists changed since the last flush, with their old
    /// children, for `:has()` invalidation.
    child_lists: Vec<(NodeId, Vec<NodeId>)>,
    /// Elements whose custom states changed since the last flush, with the states
    /// added or removed, for `:has()` invalidation.
    custom_states_changed: Vec<(NodeId, Vec<Atom>)>,
    pub(super) shadow: Box<ShadowState>,
    /// The elements that matched `:focus-within` at the last flush.
    focus_within: Vec<NodeId>,
    /// Elements with form states that depend on other elements.
    pub(super) stateful: rustc_hash::FxHashSet<NodeId>,
    /// The lookups form states share, valid for one flush's sync (see `FormCache`).
    pub(super) form_cache: forms::FormCache,
    /// How many syncs found an element that can change other elements' form states by
    /// entering a tree (`forms::groups_with_others`).
    pub(super) group_members_synced: u64,
    /// Element children that syncs found removed while `stateful` was not empty, for
    /// `forget_removed_stateful`.
    pub(super) removed_children: Vec<NodeId>,
    /// Children that syncs found had left their parent, whose entries the end of the
    /// flush drops if they are still out of the document (`forget_left_trees`).
    pub(super) left_children: Vec<NodeId>,
    /// How many flushes recomputed every form state, which tests check.
    form_sweeps: u64,
    shadow_sources: rustc_hash::FxHashMap<NodeId, Vec<String>>,
    /// The sheets last given to each shadow root, with the generations they had, so the
    /// same sheets given again change nothing (`set_shadow_stylesheets`).
    shadow_sheets: rustc_hash::FxHashMap<NodeId, Vec<EngineSheet>>,
    /// The connected shadow hosts at the last slot assignment (`connected_hosts`).
    shadow_connected_hosts: (usize, u64),
    /// The store's `slot_attribute_changes` at the last slot assignment.
    shadow_slot_attributes: u64,
    /// Shadow roots whose stylesheets changed since the last flush.
    shadow_sheets_changed: Vec<NodeId>,
    /// How many syncs found an element's inputs changed, which the verify mode checks.
    pub(super) sync_changes: u64,
    /// While the verify mode re-syncs, the elements whose inputs it found changed.
    pub(super) verify_changed: Option<Vec<NodeId>>,
    /// The flush each element was last synced in, indexed by node index, so a flush
    /// syncs an element the style log names several times only once.
    synced_in: Vec<u32>,
    flush_count: u32,
    /// The other half of the style log's change buffer (`flush`).
    change_scratch: Vec<StyleChange>,
    /// Parents whose direct `Entry` child/sibling pointers need refreshing before traversal.
    pub(super) relink_parents: Vec<NodeId>,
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
    /// Flushes that rebuilt slot assignment (`assign_slots`).
    pub slot_assignments: u64,
}

impl StyleEngine {
    /// The entry of the node `id`, unless its slot is free or a newer node reuses it.
    #[inline]
    pub(in crate::stylo) fn entry(&self, id: NodeId) -> Option<&Entry> {
        self.nodes
            .get(id.index())?
            .as_deref()
            .filter(|e| e.id == id)
    }

    /// Mutable reference to the entry of `id`, unless its slot is free or reused.
    #[inline]
    pub(in crate::stylo) fn entry_mut(&mut self, id: NodeId) -> Option<&mut Entry> {
        self.nodes
            .get_mut(id.index())?
            .as_deref_mut()
            .filter(|e| e.id == id)
    }

    /// The shared context Stylo styles with, outside a traversal.
    pub(in crate::stylo) fn style_context<'a>(
        &'a self,
        guards: StylesheetGuards<'a>,
    ) -> SharedStyleContext<'a> {
        SharedStyleContext {
            traversal_flags: TraversalFlags::empty(),
            stylist: &self.stylist,
            options: GLOBAL_STYLE_DATA.options.clone(),
            guards,
            visited_styles_enabled: false,
            animations: self.animations.clone(),
            current_time_for_animations: self.now,
            snapshot_map: &self.snapshots,
            registered_speculative_painters: &NoPainters,
        }
    }

    /// The style node of the element `id` (`entry`).
    #[inline]
    pub(in crate::stylo) fn sty(&self, id: NodeId) -> Option<&StyNode> {
        self.entry(id)?.el.as_deref()
    }

    /// How many flushes recomputed every form state.
    #[cfg(test)]
    pub(in crate::stylo) fn form_sweeps(&self) -> u64 {
        self.form_sweeps
    }

    /// Whether the next flush needs the entries of removed nodes: `:has()` invalidation
    /// compares a changed child list with the old children it synced. A full restyle
    /// (the style log overflowed) doesn't.
    pub fn needs_removed_entries(&self, store: &DocumentStore) -> bool {
        self.sheets_have_relative_selectors
            && !store.style_log.overflowed
            && !store.style_log.changes.is_empty()
    }

    /// Drops the entries of nodes the store freed, whose slots new nodes may take, and
    /// their CSS animations and transitions, which are keyed by slot.
    pub fn forget_slots(&mut self, slots: &[u32]) {
        {
            let mut sets = self.animations.sets.write();
            if !sets.is_empty() {
                let freed: rustc_hash::FxHashSet<usize> =
                    slots.iter().map(|&slot| slot as usize + 1).collect();
                sets.retain(|key, _| !freed.contains(&key.node.0));
            }
        }
        for &slot in slots {
            let index = slot as usize;
            if let Some(old_id) = self.nodes.get(index).and_then(|e| e.as_ref()).map(|e| e.id) {
                self.unlink_entry_before_drop(old_id);
                self.nodes[index] = None;
            }
            if let Some(synced) = self.synced_in.get_mut(index) {
                *synced = 0;
            }
        }
        // A freed shadow root's cascade data: the runtime pushes sheets (or none) for every
        // root it styles, and nothing else drops them.
        if !self.shadow.styles.is_empty() {
            let freed: rustc_hash::FxHashSet<u32> = slots.iter().copied().collect();
            let is_freed = |root: &NodeId| freed.contains(&(root.index() as u32));
            self.shadow.styles.retain(|root, _| !is_freed(root));
            self.shadow_sources.retain(|root, _| !is_freed(root));
            self.shadow_sheets.retain(|root, _| !is_freed(root));
        }
    }

    pub fn new(width: u32, height: u32) -> Self {
        thread_local! {
            // The UA sheet, parsed once per thread (the lock and URL data it uses are
            // per thread too) and shared by every document's stylist, which never changes
            // it. A sheet parsed per document also missed Stylo's UA cascade data cache,
            // which matches sheets by pointer, so each document built the UA cascade data
            // again. Sharing it took the runtime's sheet push from 0.49 to 0.05 s of CPU on
            // base-ui-solid and from 0.83 to 0.05 s on Element Web under realmPool (t832,
            // profiles at 04343e1, release bindings).
            // The cache keys on the sheets and the device's media query results, not on the
            // quirks mode (a FIXME in Stylo's `CascadeDataCache::lookup`), so documents in
            // quirks and no-quirks mode share one entry. That holds while the UA sheets have
            // no class or ID selectors, the only part the quirks mode changes (case-insensitive
            // matching): neither `ua.css` nor `ua-firefox.css` has one.
            static UA_SHEET: DocumentStyleSheet = {
                let lock = sheets::lock();
                let ua_css = format!("{}\n{}", profile::ua_css(), carried::registrations());
                DocumentStyleSheet(Arc::new(Stylesheet::from_str(
                    &ua_css,
                    url_data(),
                    Origin::UserAgent,
                    Arc::new(lock.wrap(MediaList::empty())),
                    lock.clone(),
                    None,
                    None,
                    QuirksMode::NoQuirks,
                    AllowImportRules::No,
                )))
            };
        }
        init_prefs();
        let lock = sheets::lock();
        let url = url_data();
        let mut stylist = Stylist::new(
            make_device(width as f32, height as f32),
            QuirksMode::NoQuirks,
        );
        stylist.append_stylesheet(UA_SHEET.with(Clone::clone), &lock.read());
        Self {
            shared: Box::new(Shared {
                containers: Default::default(),
                entering: Default::default(),
                store: std::cell::Cell::new(std::ptr::null()),
                nodes: std::cell::Cell::new(std::ptr::null()),
                shadow: std::cell::Cell::new(std::ptr::null()),
                lock,
                removed: std::cell::Cell::new(std::ptr::null()),
                counted_parents: Default::default(),
                shadow_children_counted: std::cell::Cell::new(false),
                has_nth_of: std::cell::Cell::new(false),
                layout_changes: Default::default(),
            }),
            stylist,
            url,
            hint_cache: Default::default(),
            viewport: (width, height),
            author_sources: Vec::new(),
            author_sheets: Vec::new(),
            author_segments: Vec::new(),
            nodes: Vec::new(),
            snapshots: SnapshotMap::new(),
            animations: DocumentAnimationSet::default(),
            web_effects: effects::WebEffects::default(),
            now: 0.0,
            ticked_at: f64::NAN,
            marks: Default::default(),
            script_timings: Vec::new(),
            listed_transitions: Default::default(),
            animating: false,
            needs_ticks: false,
            time_dirty: false,
            inline_may_animate: false,
            animation_events: Vec::new(),
            frame_events: None,
            next_frame_events: Vec::new(),
            epoch: None,
            cascade_dirty: true,
            restyle_document: false,
            rules_changed: false,
            sheets_have_relative_selectors: false,
            shadow_have_relative_selectors: false,
            sheet_capabilities: 0,
            shadow_sheet_capabilities: 0,
            child_lists: Vec::new(),
            custom_states_changed: Vec::new(),
            shadow: Box::default(),
            stateful: rustc_hash::FxHashSet::default(),
            form_cache: forms::FormCache::default(),
            group_members_synced: 0,
            removed_children: Vec::new(),
            left_children: Vec::new(),
            form_sweeps: 0,
            focus_within: Vec::new(),
            shadow_sources: rustc_hash::FxHashMap::default(),
            shadow_sheets: rustc_hash::FxHashMap::default(),
            shadow_connected_hosts: (0, 0),
            shadow_slot_attributes: 0,
            shadow_sheets_changed: Vec::new(),
            sync_changes: 0,
            verify_changed: None,
            synced_in: Vec::new(),
            flush_count: 0,
            change_scratch: Vec::new(),
            relink_parents: Vec::new(),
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
        self.cascade_dirty = true;
    }

    /// Resizes the viewport: media queries and viewport units follow, and the elements,
    /// their running animations and transitions, and the timeline stay, as in a browser
    /// window that is resized.
    pub fn set_viewport(&mut self, store: &DocumentStore, width: u32, height: u32) {
        if self.viewport == (width, height) {
            return;
        }
        self.viewport = (width, height);
        let mut device = make_device(width as f32, height as f32);
        device.set_color_scheme(self.stylist.device().color_scheme());
        let guard = self.shared.lock.read();
        self.stylist
            .set_device(device, &StylesheetGuards::same(&guard));
        self.stylist
            .force_stylesheet_origins_dirty(style::stylesheets::OriginSet::all());
        for styles in self.shadow.styles.values_mut() {
            styles.stylesheets.force_dirty();
            styles.flush(&mut self.stylist, &guard);
        }
        drop(guard);
        self.restyle_subtree(store, store.document_element());
        self.cascade_dirty = true;
    }

    /// Makes the author stylesheets the first `keep` current CSSOM sheets followed by
    /// `added`. CSSOM sheets change in place: a kept sheet may have new rules.
    pub fn set_author_stylesheets(&mut self, added: Vec<SheetHandle>, keep: usize) {
        let keep = keep.min(self.author_sheets.len());
        let content_changed = self.author_sheets[..keep]
            .iter()
            .any(|sheet| sheet.state.generation.get() != sheet.seen);
        let declarations_changed = self.author_sheets[..keep]
            .iter()
            .any(|sheet| sheet.state.declarations.get() != sheet.seen_declarations);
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
            if declarations_changed {
                // The cascade data points at the edited blocks: restyle, don't rebuild.
                self.update_sheet_capabilities(&wanted);
                self.restyle_document = true;
                self.cascade_dirty = true;
            }
            self.author_sheets = wanted;
            return;
        }
        let guard = self.shared.lock.read();
        if extends {
            // Appended sheets go into the cascade data incrementally. Running animations
            // only need updating when the new rules include @keyframes.
            self.rules_changed |= content_changed
                || wanted_flat[current.len()..]
                    .iter()
                    .any(|sheet| sheets::has_keyframes(sheet, &guard));
            for sheet in &wanted_flat[current.len()..] {
                let sheet = DocumentStyleSheet((*sheet).clone());
                self.stylist.append_stylesheet(sheet.clone(), &guard);
                self.author_segments.push(sheet);
            }
        } else {
            self.rules_changed = true;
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
        self.sheets_have_relative_selectors = self.shadow_have_relative_selectors
            || wanted
                .iter()
                .any(|sheet| sheet.state.has_relative_selectors.get());
        self.update_sheet_capabilities(&wanted);
        self.author_sheets = wanted;
        self.author_sources.clear();
        self.cascade_dirty = true;
    }

    fn update_sheet_capabilities(&mut self, sheets: &[EngineSheet]) {
        self.sheet_capabilities = sheets
            .iter()
            .fold(self.shadow_sheet_capabilities, |caps, sheet| {
                caps | sheet.state.capabilities.get()
            });
    }

    /// Conservative capability bitmask (`SHEET_CAP_*`) of active author stylesheets.
    pub fn sheet_capabilities(&self) -> u32 {
        self.sheet_capabilities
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

    /// Replaces the stylesheets of the shadow root `root` with CSSOM sheets. The same
    /// sheets as last time, unchanged since, change nothing: the runtime gives a root its
    /// sheets again whenever it can't tell they are the same.
    pub fn set_shadow_stylesheets(&mut self, root: NodeId, sheets: Vec<SheetHandle>) {
        let unchanged = self.shadow_sheets.get(&root).is_some_and(|have| {
            have.len() == sheets.len()
                && have.iter().zip(&sheets).all(|(have, state)| {
                    std::rc::Rc::ptr_eq(&have.state, state)
                        && have.seen == state.generation.get()
                        && have.seen_declarations == state.declarations.get()
                        && have.segments.len() == state.segments.borrow().len()
                        && have
                            .segments
                            .iter()
                            .zip(state.segments.borrow().iter())
                            .all(|(a, b)| Arc::ptr_eq(a, b))
                })
        });
        if unchanged && self.shadow.styles.contains_key(&root) {
            return;
        }
        self.shadow_sheets
            .insert(root, sheets.iter().cloned().map(EngineSheet::of).collect());
        let guard = self.shared.lock.read();
        let mut styles = style::author_styles::AuthorStyles::new();
        for state in sheets {
            if state.has_relative_selectors.get() {
                self.sheets_have_relative_selectors = true;
                self.shadow_have_relative_selectors = true;
            }
            let caps = state.capabilities.get();
            if caps != 0 {
                self.sheet_capabilities |= caps;
                self.shadow_sheet_capabilities |= caps;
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
        self.cascade_dirty = true;
        self.rules_changed = true;
    }

    pub(crate) fn finish_container_layout(&mut self) {
        self.shared.entering.get_mut().clear();
    }

    pub(crate) fn queried_container_count(&mut self) -> usize {
        self.shared.containers.get_mut().len()
    }

    /// Invalidate only subtrees whose queried content box changed. Stylo selects
    /// the axes and merges partial results with those of outer containers.
    pub(crate) fn update_containers(
        &mut self,
        store: &DocumentStore,
        layout: &crate::layout::LayoutEngine,
    ) -> bool {
        let mut changed = false;
        self.shared.containers.borrow_mut().retain(|&id, old| {
            let Some(size) = layout.container_size(id) else {
                return false;
            };
            if *old != size {
                *old = size;
                self.restyle_subtree(store, id);
                changed = true;
            }
            true
        });
        self.cascade_dirty |= changed;
        changed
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
            self.cascade_dirty = true;
            self.epoch = None;
        }
        let full = overflowed || self.epoch != Some(store.style_log.epoch);
        // Layout reads child lists, text, attributes and control state besides styles.
        // State changes (focus, hover, the top layer) reach it only through styles,
        // which the traversal records.
        {
            let mut layout = self.shared.layout_changes.borrow_mut();
            if full {
                layout.note_all();
            } else if !layout.all {
                // Hosts whose children were recorded in this flush.
                let mut hosts: Vec<NodeId> = Vec::new();
                for change in &changes {
                    match *change {
                        StyleChange::State(_) => {}
                        StyleChange::Attributes(id)
                        | StyleChange::FormState(id)
                        | StyleChange::Control(id) => layout.note(id),
                        StyleChange::Children(id) => {
                            layout.note(id);
                            // A host's children are its slots' in the flat tree: the
                            // changed child (text whose data changed) is one of them.
                            // Once per host, as a flush can hold one entry per append.
                            if store.shadow_root_of(id).is_some() && !hosts.contains(&id) {
                                hosts.push(id);
                                let mut child = store.node(id).ok().and_then(|n| n.first_child);
                                while let Some(c) = child {
                                    layout.note(c);
                                    child = store.node(c).ok().and_then(|n| n.next_sibling);
                                }
                            }
                        }
                    }
                }
            }
        }
        if !full
            && changes.is_empty()
            && !self.cascade_dirty
            && !self.time_dirty
            && !self.web_effects.dirty
        {
            self.change_scratch = changes;
            return;
        }
        if full
            || self.cascade_dirty
            || self.web_effects.dirty
            || !self.shadow_sheets_changed.is_empty()
            || (self.time_dirty && self.animating_layout())
        {
            self.stats.restyles += 1;
        }
        self.time_dirty = false;
        self.epoch = Some(store.style_log.epoch);
        self.cascade_dirty = false;
        let store = &*store;
        self.stats.flushes += 1;
        self.flush_count = self.flush_count.wrapping_add(1);
        if self.flush_count == 0 {
            self.synced_in.fill(0);
            self.flush_count = 1;
        }
        let root = store.document_element();
        if !matches!(store.node(root).map(|n| &n.kind), Ok(NodeKind::Element(_))) {
            return;
        }
        if std::mem::take(&mut self.restyle_document) {
            self.restyle_subtree(store, root);
        }
        let focus_within = focus_within_set(store);
        // Slots first: the sync walks flat parents (`mark_ancestors_dirty`), and last
        // flush's assignment can make them a cycle once a slotted node moved (it can
        // now wrap its former host).
        let slots_moved = if self.slots_may_have_changed(store, &changes, full) {
            self.assign_slots(store)
        } else {
            Vec::new()
        };
        // A slot's assigned nodes are its children in the flat tree, which layout builds
        // from. Its restyle below can keep its style pointer.
        {
            let mut layout = self.shared.layout_changes.borrow_mut();
            for &node in &slots_moved {
                layout.note(node);
            }
        }
        // The lookups shared by form states are made afresh for this flush's store.
        self.form_cache = forms::FormCache::default();
        let mut form_changed = false;
        let mut entered = false;
        let mut controls = Vec::new();
        if full {
            self.ensure_entry(store, store.document_node());
            self.relink_parents.push(store.document_node());
            self.sync_subtree(store, root, &focus_within);
            self.removed_children.clear();
            self.stateful.retain(|id| is_connected(store, *id));
        } else {
            let any_children_change = changes
                .iter()
                .any(|change| matches!(change, StyleChange::Children(_)));
            form_changed = changes.iter().any(|change| match *change {
                // A class, style, data-* or aria-* attribute changes no form state.
                StyleChange::Attributes(id) => {
                    self.form_attributes_changed(store, id)
                        && (self.stateful.contains(&id) || forms::in_form_context(store, id))
                }
                StyleChange::FormState(id) | StyleChange::Children(id) => {
                    self.stateful.contains(&id) || forms::in_form_context(store, id)
                }
                // Focus, `:active`, `:target` and the like change no element's form
                // state: the element's own sync below reads its states afresh. Counting
                // them made every focus() resync every form control in the document.
                StyleChange::State(_) => false,
                // A control's own state reaches only the validity of its form owner and
                // fieldsets, which are resynced below.
                StyleChange::Control(_) => false,
            });
            for change in changes.drain(..) {
                let (StyleChange::Attributes(id)
                | StyleChange::State(id)
                | StyleChange::FormState(id)
                | StyleChange::Control(id)
                | StyleChange::Children(id)) = change;
                if matches!(change, StyleChange::Control(_)) {
                    controls.push(id);
                }
                // A sync reads the store as it is now, so syncing an element again in
                // the same flush finds nothing new.
                if self.synced_in.get(id.index()) == Some(&self.flush_count)
                    || !is_connected(store, id)
                {
                    continue;
                }
                let synced = self.sync_node(store, id, &focus_within, any_children_change);
                // Elements synced below `id` from here on entered its tree (or are
                // resynced with it), unlike `id` itself.
                let group_members = self.group_members_synced;
                match synced {
                    Some(synced) => {
                        if synced.direction_changed {
                            self.restyle_for_direction_change(store, id);
                        }
                        if synced.affects_descendants {
                            self.sync_subtree(store, id, &focus_within);
                            self.restyle_subtree(store, id);
                        } else {
                            // Children added since the last flush (`sync_node` dropped
                            // the styles of those that were styled somewhere else).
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
                            self.ensure_entry(store, id);
                            self.relink_parents.push(id);
                            self.sync_subtree(store, root, &focus_within);
                        } else if let Some(host) = store.shadow_host_of(id) {
                            // A shadow root's children changed: resync its tree and
                            // restyle the host's flat subtree.
                            self.relink_parents.push(id);
                            self.sync_subtree(store, id, &focus_within);
                            self.restyle_subtree(store, host);
                        }
                    }
                    None => {}
                }
                entered |= self.group_members_synced != group_members;
            }
        }
        changes.clear();
        self.change_scratch = changes;
        // The form owners and fieldsets whose validity read a changed control's.
        if !form_changed {
            for control in controls {
                if !is_connected(store, control) {
                    continue;
                }
                for id in forms::validity_dependents(store, control) {
                    if self.synced_in.get(id.index()) != Some(&self.flush_count)
                        && is_connected(store, id)
                    {
                        self.sync_node(store, id, &focus_within, false);
                    }
                }
            }
        }
        // A named radio, a form or an element with a `form` attribute that entered or left
        // a tree through a parent outside any form changes the states of its radio group
        // or its form, which no logged change named.
        if entered {
            form_changed = true;
        }
        if !self.removed_children.is_empty() && self.forget_removed_stateful(store) {
            form_changed = true;
        }
        // Focus moves log their elements, but a focused element moved to another parent
        // (or under one that moved) changes `:focus-within` for ancestors nothing logged.
        if !full && focus_within != self.focus_within {
            let changed: Vec<NodeId> = focus_within
                .iter()
                .filter(|id| !self.focus_within.contains(id))
                .chain(
                    self.focus_within
                        .iter()
                        .filter(|id| !focus_within.contains(id)),
                )
                .copied()
                .collect();
            for id in changed {
                if self.synced_in.get(id.index()) != Some(&self.flush_count)
                    && is_connected(store, id)
                {
                    self.sync_node(store, id, &focus_within, false);
                }
            }
        }
        // Form states depend on other elements (fieldsets, radio groups, a form's
        // controls, a select's options), so recompute them all after any change that can
        // change them; `form_cache` makes each shared lookup once.
        if form_changed {
            self.form_sweeps += 1;
            let stateful: Vec<NodeId> = self.stateful.iter().copied().collect();
            for id in stateful {
                if self.synced_in.get(id.index()) == Some(&self.flush_count) {
                    continue;
                }
                if is_connected(store, id) {
                    self.sync_node(store, id, &focus_within, false);
                } else {
                    self.stateful.remove(&id);
                }
            }
        }
        self.form_cache = forms::FormCache::default();
        self.focus_within = focus_within;
        for root in std::mem::take(&mut self.shadow_sheets_changed) {
            if let Some(host) = store.shadow_host_of(root) {
                self.restyle_subtree(store, host);
            }
        }
        for node in slots_moved {
            if is_connected(store, node) {
                self.restyle_subtree(store, node);
            }
        }
        self.refresh_entry_links(store);
        #[cfg(debug_assertions)]
        self.debug_assert_links_match(store);

        self.shared.store.set(store);
        self.shared.nodes.set(&self.nodes);
        self.shared.shadow.set(&*self.shadow);
        thread_state::enter(ThreadState::LAYOUT);
        self.apply_script_timings(store);
        if self.frame_events.is_some() {
            // A frame's restyle: what the tree's changes started or canceled so far waits
            // for the next frame; the timeline's step is due in this one.
            self.next_frame_events.append(&mut self.animation_events);
            self.tick_animations(store);
            let stepped = std::mem::take(&mut self.animation_events);
            self.frame_events.get_or_insert_default().extend(stepped);
        } else {
            self.tick_animations(store);
        }
        self.apply_web_effects_before_traversal(store);
        let traversal_flags = if std::mem::take(&mut self.rules_changed) {
            TraversalFlags::ForCSSRuleChanges
        } else {
            TraversalFlags::empty()
        };
        let child_lists = std::mem::take(&mut self.child_lists);
        let custom_states_changed = std::mem::take(&mut self.custom_states_changed);
        // A second pass restyles elements whose Web Animations keyframes had to be
        // computed against the base style the first one gave them.
        for pass in 0..2 {
            // Both run: `|`, not `||`.
            if pass == 1
                && !(self.apply_web_effects_after_traversal(store)
                    | self.settle_first_pass(store)
                    | self.apply_script_timings(store))
            {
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
            if pass == 0
                && (self.shared.has_nth_of.get() || self.shared.shadow_children_counted.get())
            {
                self.invalidate_nth_of_siblings(store);
            }
            let context = SharedStyleContext {
                // The second pass restyles elements whose animations the first one
                // updated.
                traversal_flags: if pass == 0 {
                    traversal_flags
                } else {
                    TraversalFlags::empty()
                },
                ..self.style_context(guards)
            };
            let token = RecalcStyle::pre_traverse(root_el, &context);
            if token.should_traverse() {
                let traversal = RecalcStyle {
                    has_provisional_styles: !self.shared.entering.borrow().is_empty(),
                    starting_style: self.sheet_capabilities
                        & crate::document::link_mirror::SHEET_CAP_STARTING_STYLE
                        != 0,
                    context,
                    stamp: self.flush_count.wrapping_mul(2).wrapping_add(pass),
                    notes_layout: true,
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
        self.apply_pseudo_web_effects();
        self.settle_animations();
        thread_state::exit(ThreadState::LAYOUT);
        if !self.left_children.is_empty() {
            self.forget_left_trees(store);
        }
        // Rule nodes no style uses any more wait on the rule tree's free list until a
        // collection, as Servo's layout does after each restyle; without one, every node
        // the document ever matched stayed, with the declarations it holds (old `style`
        // attributes, rules of removed sheets). Nothing else uses the tree now: the
        // traversal is sequential and done.
        self.stylist.rule_tree().maybe_gc();
        if verify::enabled() {
            self.verify_full(store, root);
            self.form_cache = forms::FormCache::default();
        }
    }
}
