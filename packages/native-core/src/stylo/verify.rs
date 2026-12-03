//! The style verify mode: after each flush, re-sync the whole document and restyle it
//! from scratch, and panic where the incremental flush left an element's styles different
//! (`NATIVE_DOM_STYLE_VERIFY=1`; always on in the Rust tests). It checks that the style log,
//! the snapshots and the restyle hints the flush relied on found everything that changed.

use std::sync::atomic::Ordering;

use style::context::SharedStyleContext;
use style::data::ElementStyles;
use style::global_style_data::GLOBAL_STYLE_DATA;
use style::properties::animated_properties::AnimationValue;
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
        let may_animate: Vec<bool> = before
            .iter()
            .map(|(id, _)| {
                self.styled(*id)
                    .is_some_and(|sty| sty.may_have_animations.load(Ordering::Relaxed))
            })
            .collect();
        let focus_within = super::focus_within_set(store);
        self.verify_changed = Some(Vec::new());
        self.sync_subtree(store, root, &focus_within);
        let stateful: Vec<NodeId> = self.stateful.iter().copied().collect();
        for id in stateful {
            if super::is_connected(store, id) {
                self.sync_node(store, id, &focus_within);
            }
        }
        let missed = self.verify_changed.take().unwrap_or_default();
        let missed_sync = !missed.is_empty() || !self.snapshots.is_empty();
        if missed_sync {
            // Report the elements whose synced inputs were stale, then restyle anyway so
            // the style comparison below names what that changed.
            eprintln!(
                "native-dom style verify: a full sync found {} changes the style log missed: {}",
                missed.len(),
                missed
                    .iter()
                    .take(20)
                    .map(|id| describe(store, *id))
                    .collect::<Vec<_>>()
                    .join(", ")
            );
        }
        self.restyle_subtree(store, root);
        let animations = self.full_traversal(store, root);
        let after: Vec<Option<ElementStyles>> = before
            .iter()
            .map(|(id, _)| self.element_styles(*id))
            .collect();
        let mut mismatches = Vec::new();
        // Elements only one of the two styled: the flush left one unstyled (the full
        // restyle would otherwise repair it unseen), or kept styles the full restyle
        // drops.
        for (id, _) in self.styled_elements(store) {
            if !before.iter().any(|(b, _)| *b == id) {
                mismatches.push((id, vec!["styled only by the full restyle".to_owned()]));
            }
        }
        for ((id, old), new) in before.iter().zip(after) {
            let Some(new) = new else {
                mismatches.push((
                    *id,
                    vec!["styled only by the incremental restyle".to_owned()],
                ));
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
        // The CSS animations and transitions each element runs: the full restyle ran
        // into a copy, which starts what the flush should have started and cancels
        // what it should have cancelled.
        let running = |set: &style::animation::DocumentAnimationSet| {
            let mut out: Vec<(usize, String)> = set
                .sets
                .read()
                .iter()
                .flat_map(|(key, set)| {
                    let animations = set
                        .animations
                        .iter()
                        .filter(|a| a.state != style::animation::AnimationState::Canceled)
                        .map(|a| format!("animation {}", a.name));
                    let transitions = set
                        .transitions
                        .iter()
                        .filter(|t| t.state != style::animation::AnimationState::Canceled)
                        .map(|t| format!("transition {:?}", t.property_animation.property_id()));
                    animations
                        .chain(transitions)
                        .map(|name| (key.node.0 - 1, format!("{name} ({:?})", key.pseudo_element)))
                        .collect::<Vec<_>>()
                })
                .collect();
            out.sort();
            out
        };
        let (incremental, full) = (running(&self.animations), running(&animations));
        if incremental != full {
            mismatches.push((
                root,
                vec![format!(
                    "animations only incremental: {:?}; only full: {:?}",
                    incremental
                        .iter()
                        .filter(|a| !full.contains(a))
                        .collect::<Vec<_>>(),
                    full.iter()
                        .filter(|a| !incremental.contains(a))
                        .collect::<Vec<_>>()
                )],
            ));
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
            eprintln!("native-dom style verify: on (first flush: {compared} elements)");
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
        (entry.id == id).then_some(entry.el.as_deref()?)
    }

    fn element_styles(&self, id: NodeId) -> Option<ElementStyles> {
        let entry = self.nodes.get(id.index())?.as_deref()?;
        if entry.id != id {
            return None;
        }
        let data = entry.el.as_deref()?.element_data()?;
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

    /// A copy of the document's animation sets.
    fn copy_animations(&self) -> style::animation::DocumentAnimationSet {
        let copy = style::animation::DocumentAnimationSet::default();
        {
            let mut out = copy.sets.write();
            for (key, set) in self.animations.sets.read().iter() {
                out.insert(
                    key.clone(),
                    style::animation::ElementAnimationSet {
                        animations: set.animations.clone(),
                        transitions: set.transitions.clone(),
                        dirty: set.dirty,
                    },
                );
            }
        }
        copy
    }

    /// Restyles whatever the hints and dirty bits mark, with no snapshots, into a copy of
    /// the animation sets, which it returns.
    fn full_traversal(
        &mut self,
        store: &DocumentStore,
        root: NodeId,
    ) -> style::animation::DocumentAnimationSet {
        let animations = self.copy_animations();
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
                // A copy of the running animations and transitions, so the restyle applies
                // their values but starts and cancels nothing the page sees.
                animations: animations.clone(),
                current_time_for_animations: self.now,
                snapshot_map: &self.snapshots,
                registered_speculative_painters: &NoPainters,
            };
            let token = RecalcStyle::pre_traverse(root_el, &context);
            if token.should_traverse() {
                // Every element has a hint until this traversal stamps it, so no sibling
                // is offered to the sharing cache and the stamp only has to be constant.
                let traversal = RecalcStyle {
                    context,
                    stamp: u32::MAX,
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
        style::thread_state::exit(style::thread_state::ThreadState::LAYOUT);
        animations
    }
}

/// Whether Stylo counts the two values of `pid` the same though they serialize
/// differently: the same color in two color spaces, which an interpolated color can be.
/// Stylo then sees no change and leaves what inherits it with the earlier serialization
/// (docs/design/stylo-servo-gaps.md).
fn stylo_equal(old: &ComputedValues, new: &ComputedValues, pid: &PropertyId) -> bool {
    let Some(id) = pid.longhand_id() else {
        return false;
    };
    // A logical property's computed value is its physical property's.
    let id = style::properties::PropertyDeclarationId::Longhand(id.to_physical(new.writing_mode));
    match (
        AnimationValue::from_computed_values(id, old),
        AnimationValue::from_computed_values(id, new),
    ) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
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
        if a != b && !stylo_equal(old, new, &pid) {
            out.push(format!("{name}: {a} -> {b}"));
        }
    }
    if old.custom_properties() != new.custom_properties() {
        let text = |s: &ComputedValues| -> String {
            format!("{:?}", s.custom_properties())
                .chars()
                .take(300)
                .collect()
        };
        out.push(format!("custom properties: {} -> {}", text(old), text(new)));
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
