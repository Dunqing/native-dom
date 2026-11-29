//! The style verify mode: after each flush, re-sync the whole document and restyle it
//! from scratch, and panic where the incremental flush left an element's styles different
//! (`NATIVE_DOM_STYLE_VERIFY=1`; always on in the Rust tests). It checks that the style log,
//! the snapshots and the restyle hints the flush relied on found everything that changed.

use std::sync::atomic::Ordering;

use style::context::SharedStyleContext;
use style::data::ElementStyles;
use style::global_style_data::GLOBAL_STYLE_DATA;
use style::properties::{ComputedValues, PropertyId};
use style::shared_lock::StylesheetGuards;
use style::traversal::DomTraversal;
use style::traversal_flags::TraversalFlags;

use super::dom::{Entry, SN};
use super::{carried, property_names, serialize_property, NoPainters, RecalcStyle, StyleEngine};
use crate::{DocumentStore, NodeId, NodeKind};

/// Whether flushes verify their result.
pub(super) fn enabled() -> bool {
    static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ENABLED.get_or_init(|| {
        cfg!(test) || std::env::var_os("NATIVE_DOM_STYLE_VERIFY").is_some_and(|v| v != "0")
    })
}

impl StyleEngine {
    /// Checks the flush that just ran: a full sync must find nothing the flush missed, and
    /// a full restyle must give every styled element the styles it already has.
    pub(super) fn verify_full(&mut self, store: &DocumentStore, root: NodeId) {
        let before = self.styled_elements(store);
        // A restyle processes animations again, which Stylo does not do idempotently (a
        // pseudo-element's transition drops out, a color's interpolation space changes), so
        // animated elements and what inherits from them are left out of the comparison.
        let animated: rustc_hash::FxHashSet<usize> = self
            .animations
            .sets
            .read()
            .keys()
            .map(|key| key.node.0 - 1)
            .chain(
                before
                    .iter()
                    .filter(|(id, _)| {
                        self.styled(*id)
                            .is_some_and(|sty| sty.web_effects.is_some())
                    })
                    .map(|(id, _)| id.index()),
            )
            .collect();
        let may_animate: Vec<bool> = before
            .iter()
            .map(|(id, _)| {
                self.styled(*id)
                    .is_some_and(|sty| sty.may_have_animations.load(Ordering::Relaxed))
            })
            .collect();
        let changes = self.sync_changes;
        let focus_within = super::focus_within_set(store);
        self.sync_subtree(store, root, &focus_within);
        let stateful: Vec<NodeId> = self.stateful.iter().copied().collect();
        for id in stateful {
            if super::is_connected(store, id) {
                self.sync_node(store, id, &focus_within);
            }
        }
        let missed_sync = self.sync_changes != changes || !self.snapshots.is_empty();
        if missed_sync {
            // Report the elements whose synced inputs were stale, then restyle anyway so
            // the style comparison below names what that changed.
            eprintln!(
                "native-dom style verify: a full sync found {} changes the style log missed",
                self.sync_changes - changes
            );
        }
        self.restyle_subtree(store, root);
        self.full_traversal(store, root);
        let after: Vec<Option<ElementStyles>> = before
            .iter()
            .map(|(id, _)| self.element_styles(*id))
            .collect();
        // Elements with animation or transition rules either way count as animated too.
        let mut animated = animated;
        for ((id, old), new) in before.iter().zip(&after) {
            if has_animation_rules(old) || new.as_ref().is_some_and(has_animation_rules) {
                animated.insert(id.index());
            }
        }
        let mut mismatches = Vec::new();
        let mut skipped = 0;
        for ((id, old), new) in before.iter().zip(after) {
            if self.inherits_animation(store, *id, &animated) {
                skipped += 1;
                continue;
            }
            let Some(new) = new else {
                continue;
            };
            let mut diff = diff_styles(old.primary(), new.primary());
            if !diff.is_empty() {
                diff.insert(0, self.rule_diff(old.primary(), new.primary()));
            }
            let pseudos = old
                .pseudos
                .as_array()
                .iter()
                .zip(new.pseudos.as_array().iter());
            for (i, (a, b)) in pseudos.enumerate() {
                match (a, b) {
                    (Some(a), Some(b)) => {
                        let d = diff_styles(a, b);
                        if !d.is_empty() {
                            diff.push(self.rule_diff(a, b));
                        }
                        diff.extend(d.into_iter().map(|d| format!("(pseudo {i}) {d}")))
                    }
                    (None, None) => {}
                    _ => diff.push(format!("(pseudo {i}) presence differs")),
                }
            }
            if !diff.is_empty() {
                mismatches.push((*id, diff));
            }
        }
        // Keep the incremental styles, so the verify mode leaves later flushes and layout's
        // reuse of unchanged styles as they would be without it.
        let compared = before.len();
        for ((id, old), may_animate) in before.into_iter().zip(may_animate) {
            if let Some(sty) = self.styled(id) {
                sty.may_have_animations
                    .store(may_animate, Ordering::Relaxed);
                if let Some(mut data) = sty.element_data_mut() {
                    data.styles = old;
                }
            }
        }
        static ANNOUNCED: std::sync::Once = std::sync::Once::new();
        ANNOUNCED.call_once(|| {
            eprintln!(
                "native-dom style verify: on (first flush: {compared} elements, {skipped} animated left out)"
            );
        });
        if missed_sync || !mismatches.is_empty() {
            for (id, diff) in mismatches.iter().take(20) {
                let sty = self.styled(*id);
                eprintln!(
                    "native-dom style verify: {} (state {:?}, may animate {:?}) differs from a full restyle: {}",
                    describe(store, *id),
                    sty.map(|s| s.state),
                    sty.map(|s| s.may_have_animations.load(Ordering::Relaxed)),
                    diff.join("; ")
                );
            }
            panic!(
                "native-dom style verify: incremental restyle differs from a full one ({} elements{})",
                mismatches.len(),
                if missed_sync { ", missed sync" } else { "" }
            );
        }
    }

    /// The rules only one of the two styles has, for the report.
    fn rule_diff(&self, old: &ComputedValues, new: &ComputedValues) -> String {
        let guard = self.shared.lock.read();
        let sources = |s: &ComputedValues| -> Vec<(usize, String)> {
            s.rules()
                .self_and_ancestors()
                .filter_map(|n| n.style_source())
                .map(|src| {
                    let p = &**src.get() as *const _ as usize;
                    (p, format!("{:?}", src.read(&guard).declarations()))
                })
                .collect()
        };
        let (a, b) = (sources(old), sources(new));
        let only = |x: &[(usize, String)], y: &[(usize, String)]| -> Vec<String> {
            x.iter()
                .filter(|(p, _)| !y.iter().any(|(q, _)| q == p))
                .map(|(_, d)| d.chars().take(300).collect())
                .collect()
        };
        format!(
            "rules only incremental: {:?}; only full: {:?}",
            only(&a, &b),
            only(&b, &a)
        )
    }

    fn styled(&self, id: NodeId) -> Option<&super::dom::StyNode> {
        let entry = self.nodes.get(id.index())?.as_deref()?;
        (entry.id == id).then_some(entry.el.as_ref()?)
    }

    /// Whether `id` or a flat-tree ancestor is animated.
    fn inherits_animation(
        &self,
        store: &DocumentStore,
        id: NodeId,
        animated: &rustc_hash::FxHashSet<usize>,
    ) -> bool {
        if animated.is_empty() {
            return false;
        }
        let mut node = Some(id);
        while let Some(n) = node {
            if animated.contains(&n.index()) {
                return true;
            }
            node = self.flat_parent(store, n);
        }
        false
    }

    fn element_styles(&self, id: NodeId) -> Option<ElementStyles> {
        let entry = self.nodes.get(id.index())?.as_deref()?;
        if entry.id != id {
            return None;
        }
        let data = entry.el.as_ref()?.element_data()?;
        data.styles.get_primary()?;
        Some(data.styles.clone())
    }

    /// The connected elements the traversal styled, with their styles.
    fn styled_elements(&self, store: &DocumentStore) -> Vec<(NodeId, ElementStyles)> {
        let mut out = Vec::new();
        for entry in self.nodes.iter().flatten() {
            let Entry {
                id, el: Some(_), ..
            } = **entry
            else {
                continue;
            };
            if !super::is_connected(store, id)
                || !matches!(store.node(id).map(|n| &n.kind), Ok(NodeKind::Element(_)))
            {
                continue;
            }
            if let Some(styles) = self.element_styles(id) {
                out.push((id, styles));
            }
        }
        out
    }

    /// Restyles whatever the hints and dirty bits mark, with no snapshots.
    fn full_traversal(&mut self, store: &DocumentStore, root: NodeId) {
        self.shared.store.set(store);
        self.shared.nodes.set(&self.nodes);
        self.shared.shadow.set(&*self.shadow);
        style::thread_state::enter(style::thread_state::ThreadState::LAYOUT);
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
                // A separate set, so the restyle starts and cancels nothing the page sees.
                animations: style::animation::DocumentAnimationSet::default(),
                current_time_for_animations: self.now,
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
        style::thread_state::exit(style::thread_state::ThreadState::LAYOUT);
    }
}

fn has_animation_rules(styles: &ElementStyles) -> bool {
    let animated = |s: &ComputedValues| {
        s.rules()
            .self_and_ancestors()
            .any(|n| n.cascade_level().is_animation())
    };
    styles.get_primary().is_some_and(|s| animated(s))
        || styles
            .pseudos
            .as_array()
            .iter()
            .flatten()
            .any(|s| animated(s))
}

/// The properties whose computed values differ, as `name: old -> new`.
fn diff_styles(old: &ComputedValues, new: &ComputedValues) -> Vec<String> {
    if std::ptr::eq(old, new) {
        return Vec::new();
    }
    let mut out = Vec::new();
    for name in property_names() {
        let Ok(pid) = PropertyId::parse_enabled_for_all_content(name) else {
            continue;
        };
        let (a, b) = (
            serialize_property(old, name, &pid),
            serialize_property(new, name, &pid),
        );
        if a != b {
            out.push(format!("{name}: {a} -> {b}"));
        }
    }
    for name in carried::computed_names() {
        let (a, b) = (
            StyleEngine::carried_value(old, name),
            StyleEngine::carried_value(new, name),
        );
        if a != b {
            out.push(format!("{name}: {a:?} -> {b:?}"));
        }
    }
    out
}

fn describe(store: &DocumentStore, id: NodeId) -> String {
    let Ok(node) = store.node(id) else {
        return format!("{id:?}");
    };
    let NodeKind::Element(element) = &node.kind else {
        return format!("{id:?}");
    };
    let mut out = format!("<{}", element.local_name);
    for (name, value) in element.attributes.iter() {
        if matches!(name, "id" | "class") {
            out.push_str(&format!(" {name}=\"{value}\""));
        }
    }
    out.push('>');
    out
}
