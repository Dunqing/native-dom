//! Web Animations effects (`element.animate()`, `new KeyframeEffect()`), applied at
//! Stylo's animations cascade level as Chromium applies them.
//!
//! The runtime keeps the animations' timing and sends, before each flush, the directed
//! progress of every effect in effect (see `animations.ts`). Each element's keyframe
//! values are computed once against its base style, the style without these effects,
//! as Servo computes a CSS animation's keyframes (`ComputedKeyframe` in Stylo's
//! `servo/animation.rs`, which keeps them private): the keyframe's declarations go at
//! the animations level and the element is cascaded again. Each flush then
//! interpolates those values at the current progress, composites the effects in
//! order over the base value, and gives the element the result through
//! `TElement::animation_rule` (`dom.rs`), after the values of its CSS animations.
//!
//! The keyframe values depend on the base style, which the traversal computes, so a
//! flush applies the cached values before the traversal and checks them after it: when
//! the element's rules or its parent's style changed, it computes them again and
//! restyles the element once more. Pseudo-element targets are not supported.

use rustc_hash::FxHashMap;
use style::context::{CascadeInputs, SharedStyleContext, StyleContext, ThreadLocalStyleContext};
use style::dom::{TElement, TNode};
use style::invalidation::element::restyle_hints::RestyleHint;
use style::parser::Parse;
use style::properties::animated_properties::{AnimationValue, AnimationValueMap};
use style::properties::{
    ComputedValues, Importance, LonghandId, OwnedPropertyDeclarationId, PropertyDeclarationBlock,
    PropertyDeclarationId,
};
use style::rule_tree::{CascadeLevel, CascadeOrigin, RuleCascadeFlags, StrongRuleNode};
use style::servo_arc::Arc;
use style::shared_lock::StylesheetGuards;
use style::style_resolver::{
    PrimaryStyle, PseudoElementResolution, ResolvedStyle, StyleResolverForElement,
};
use style::stylesheets::layer_rule::LayerOrder;
use style::stylist::RuleInclusion;
use style::values::animated::{Animate, Procedure};
use style::values::computed::TimingFunction;
use style::values::generics::easing::{BeforeFlag, TimingKeyword};
use style::values::specified::TimingFunction as SpecifiedTimingFunction;

use style::selector_parser::PseudoElement;

use super::dom::{Entry, SN};
use super::{is_connected, StyleEngine};
use crate::{DocumentStore, NodeId};

/// A keyframe's or an effect's composite operation.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Composite {
    Replace,
    Add,
    Accumulate,
}

impl Composite {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "replace" => Some(Self::Replace),
            "add" => Some(Self::Add),
            "accumulate" => Some(Self::Accumulate),
            _ => None,
        }
    }
}

struct Keyframe {
    /// The computed keyframe offset.
    offset: f64,
    easing: TimingFunction,
    /// `None` for `auto`: the effect's composite operation.
    composite: Option<Composite>,
    block: PropertyDeclarationBlock,
}

/// A keyframe effect as the runtime registered it.
pub(super) struct Effect {
    keyframes: Vec<Keyframe>,
    easing: TimingFunction,
    composite: Composite,
}

/// An effect in effect on its target at this flush.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ActiveEffect {
    pub target: NodeId,
    pub effect: u32,
    /// The directed progress, before the effect's easing.
    pub progress: f64,
    /// Whether the animation is in its before phase, for step easings.
    pub before: bool,
    /// The pseudo-element the effect targets (`pseudoElement`), if any.
    pub pseudo: Option<PseudoElement>,
}

/// An animated property's keyframes in one effect: offset, keyframe index, value.
struct PropertyKeyframes {
    id: OwnedPropertyDeclarationId,
    frames: Vec<(f64, usize, AnimationValue)>,
}

/// An element's keyframe values, computed against its base style.
struct Computed {
    /// The element's rules without the animations level, and its parent's style, which
    /// the values were computed against.
    rules: StrongRuleNode,
    parent: usize,
    /// The effects, in composite order, and each one's animated properties.
    effects: Vec<(u32, Vec<PropertyKeyframes>)>,
    /// The base value of each animated property.
    underlying: AnimationValueMap,
    /// The values last given to the element.
    applied: Option<AnimationValueMap>,
}

/// A pseudo-element's keyframe values and the styles its values were applied to. Stylo
/// cascades pseudo-elements without the element's animation rule, so their effects'
/// values are set on the computed style the traversal gave them.
struct PseudoComputed {
    computed: Computed,
    /// The pseudo-element's style as the traversal computed it, and the one with the
    /// effects' values that replaced it.
    base: Arc<ComputedValues>,
    patched: Arc<ComputedValues>,
}

#[derive(Default)]
pub(super) struct WebEffects {
    effects: FxHashMap<u32, Effect>,
    active: Vec<ActiveEffect>,
    computed: FxHashMap<NodeId, Computed>,
    pseudo_computed: FxHashMap<(NodeId, PseudoElement), PseudoComputed>,
    /// Elements whose effects stopped applying since the last flush.
    removed: Vec<NodeId>,
    pub(super) dirty: bool,
}

fn linear() -> TimingFunction {
    TimingFunction::Keyword(TimingKeyword::Linear)
}

fn parse_easing(text: &str) -> Option<TimingFunction> {
    let url = super::declarations::url_data();
    super::declarations::with_context(&url, |context| {
        let mut parser = cssparser::Parser::new(text);
        parser
            .parse_entirely(|input| SpecifiedTimingFunction::parse(context, input))
            .ok()
            .map(|easing| easing.to_computed_value_without_context())
    })
}

/// The effect's output for one property at `progress` (the transformed progress),
/// composited over `underlying`: the effect value of a keyframe effect in Web
/// Animations, for one property.
fn property_value(
    keyframes: &[Keyframe],
    effect_composite: Composite,
    property: &PropertyKeyframes,
    underlying: &AnimationValue,
    progress: f64,
    before: BeforeFlag,
) -> AnimationValue {
    let before_flag = || match before {
        BeforeFlag::Set => BeforeFlag::Set,
        BeforeFlag::Unset => BeforeFlag::Unset,
    };
    let composite = |value: &AnimationValue, operation: Composite| {
        let procedure = match operation {
            Composite::Replace => return value.clone(),
            Composite::Add => Procedure::Add,
            Composite::Accumulate => Procedure::Accumulate { count: 1 },
        };
        underlying
            .animate(value, procedure)
            .unwrap_or_else(|()| value.clone())
    };
    // Property-specific keyframes, with the neutral (underlying) value at offsets 0 and 1
    // when no keyframe gives them: offset, easing, value.
    let linear = linear();
    let mut frames: Vec<(f64, &TimingFunction, AnimationValue)> =
        Vec::with_capacity(property.frames.len() + 2);
    if property.frames.first().is_none_or(|f| f.0 != 0.0) {
        frames.push((0.0, &linear, underlying.clone()));
    }
    for (offset, index, value) in &property.frames {
        let keyframe = &keyframes[*index];
        let operation = keyframe.composite.unwrap_or(effect_composite);
        frames.push((*offset, &keyframe.easing, composite(value, operation)));
    }
    if frames.last().is_none_or(|f| f.0 != 1.0) {
        frames.push((1.0, &linear, underlying.clone()));
    }
    if progress < 0.0 && frames.iter().filter(|f| f.0 == 0.0).count() > 1 {
        return frames[0].2.clone();
    }
    if progress >= 1.0 && frames.iter().filter(|f| f.0 == 1.0).count() > 1 {
        return frames[frames.len() - 1].2.clone();
    }
    let start = frames
        .iter()
        .rposition(|f| f.0 <= progress && f.0 < 1.0)
        .or_else(|| frames.iter().rposition(|f| f.0 == 0.0))
        .unwrap_or(0);
    let end = (start + 1).min(frames.len() - 1);
    let (start_offset, easing, from) = &frames[start];
    let (end_offset, _, to) = &frames[end];
    if end == start || end_offset == start_offset {
        return from.clone();
    }
    let local = (progress - start_offset) / (end_offset - start_offset);
    let local = easing.calculate_output(local, before_flag(), 1e-7);
    from.animate(to, Procedure::Interpolate { progress: local })
        .unwrap_or_else(|()| {
            if local < 0.5 {
                from.clone()
            } else {
                to.clone()
            }
        })
}

impl StyleEngine {
    /// Registers effect `id`'s keyframes, as `[offset, easing, composite, declarations]`
    /// with computed offsets in order, and its easing and composite operation. Returns
    /// false when the effect's easing does not parse.
    pub fn set_web_effect(
        &mut self,
        id: u32,
        easing: &str,
        composite: &str,
        keyframes: Vec<(f64, String, String, String)>,
    ) -> bool {
        let Some(easing) = parse_easing(easing) else {
            return false;
        };
        let keyframes = keyframes
            .into_iter()
            .map(|(offset, easing, composite, css)| {
                let mut declarations = super::declarations::Declarations::new();
                declarations.set_css_text(&css);
                Keyframe {
                    offset,
                    easing: parse_easing(&easing).unwrap_or_else(linear),
                    composite: Composite::parse(&composite),
                    block: declarations.into_block(),
                }
            })
            .collect();
        let effect = Effect {
            keyframes,
            easing,
            composite: Composite::parse(composite).unwrap_or(Composite::Replace),
        };
        let effects = &mut self.web_effects;
        effects.effects.insert(id, effect);
        effects
            .computed
            .retain(|_, computed| computed.effects.iter().all(|(effect, _)| *effect != id));
        effects.dirty = true;
        true
    }

    /// Sets the effects in effect, in composite order. Effects that are not among them
    /// are forgotten, so the runtime registers them again when they return. Returns 0
    /// when nothing changed, 1 when something did, and 2, changing nothing, when one of
    /// the effects is not registered.
    pub fn set_web_animations(&mut self, active: Vec<ActiveEffect>) -> u32 {
        let effects = &mut self.web_effects;
        if active
            .iter()
            .any(|a| !effects.effects.contains_key(&a.effect))
        {
            return 2;
        }
        if active == effects.active {
            return 0;
        }
        for previous in &effects.active {
            if previous.pseudo.is_none()
                && !active
                    .iter()
                    .any(|a| a.target == previous.target && a.pseudo.is_none())
            {
                effects.removed.push(previous.target);
            }
        }
        effects
            .effects
            .retain(|id, _| active.iter().any(|a| a.effect == *id));
        effects.active = active;
        effects.dirty = true;
        1
    }

    /// The elements with effects in effect, each with its effects in composite order.
    fn effect_targets(&self) -> Vec<(NodeId, Vec<ActiveEffect>)> {
        let mut targets: Vec<(NodeId, Vec<ActiveEffect>)> = Vec::new();
        for active in &self.web_effects.active {
            if active.pseudo.is_some() || !self.web_effects.effects.contains_key(&active.effect) {
                continue;
            }
            match targets
                .iter_mut()
                .find(|(target, _)| *target == active.target)
            {
                Some((_, list)) => list.push(*active),
                None => targets.push((active.target, vec![*active])),
            }
        }
        targets
    }

    fn effect_entry(&self, id: NodeId) -> Option<&Entry> {
        self.nodes
            .get(id.index())?
            .as_deref()
            .filter(|entry| entry.id == id && entry.el.is_some())
    }

    /// Gives `id` the animation values `map` (none for `None`) and marks it for restyle.
    ///
    /// Script animations don't start CSS transitions, as in Chromium, which compares base
    /// values: the element's current style, which the restyle takes as the transitions'
    /// before-change style, is given `before_change` (the effects' new values, and the
    /// base values of properties they stop animating), so the effects' own changes don't
    /// count as style changes. A base value that changed still transitions.
    fn apply_effect_values(
        &mut self,
        store: &DocumentStore,
        id: NodeId,
        map: Option<&AnimationValueMap>,
        before_change: &AnimationValueMap,
    ) {
        let block = map.map(|map| {
            Arc::new(
                self.shared
                    .lock
                    .wrap(PropertyDeclarationBlock::from_animation_value_map(map)),
            )
        });
        let Some(sty) = self
            .nodes
            .get_mut(id.index())
            .and_then(|e| e.as_deref_mut())
            .filter(|entry| entry.id == id)
            .and_then(|entry| entry.el.as_deref_mut())
        else {
            return;
        };
        sty.web_effects = block;
        if let Some(mut data) = sty.element_data_mut() {
            data.hint.insert(RestyleHint::RESTYLE_SELF);
            let transitions = data
                .styles
                .primary
                .as_ref()
                .is_some_and(|style| style.get_ui().specifies_transitions());
            if transitions && !before_change.is_empty() {
                let guard = self.shared.lock.read();
                let shared = SharedStyleContext {
                    traversal_flags: style::traversal_flags::TraversalFlags::empty(),
                    stylist: &self.stylist,
                    options: style::global_style_data::GLOBAL_STYLE_DATA.options.clone(),
                    guards: StylesheetGuards::same(&guard),
                    visited_styles_enabled: false,
                    animations: self.animations.clone(),
                    current_time_for_animations: self.now,
                    snapshot_map: &self.snapshots,
                    registered_speculative_painters: &super::NoPainters,
                };
                if let Some(primary) = data.styles.primary.as_mut() {
                    let style = Arc::make_mut(primary);
                    for value in before_change.values() {
                        value.set_in_style_for_servo(style, &shared);
                    }
                }
            }
        }
        self.mark_ancestors_dirty(store, id);
    }

    /// The values `computed`'s element is given as its before-change style when its
    /// effects' values become `map` (`apply_effect_values`).
    fn before_change_values(
        computed: &Computed,
        map: Option<&AnimationValueMap>,
    ) -> AnimationValueMap {
        let mut values = map.cloned().unwrap_or_default();
        for id in computed.applied.iter().flat_map(|applied| applied.keys()) {
            if !values.contains_key(id) {
                if let Some(base) = computed.underlying.get(id) {
                    values.insert(id.clone(), base.clone());
                }
            }
        }
        values
    }

    /// The values effect `effect` gives element `id` at the last flush, composited over
    /// the effects below it and the base value, as declarations (`width: 200px;
    /// opacity: 0.5;`): `Animation.commitStyles()` writes them to the inline style.
    pub fn web_effect_values(&self, id: NodeId, effect: u32) -> String {
        let mut css = String::new();
        let Some(computed) = self.web_effects.computed.get(&id) else {
            return css;
        };
        let Some(applied) = computed.applied.as_ref() else {
            return css;
        };
        let mut map = AnimationValueMap::default();
        for (_, properties) in computed.effects.iter().filter(|(e, _)| *e == effect) {
            for property in properties {
                if let Some(value) = applied.get(&property.id) {
                    map.insert(property.id.clone(), value.clone());
                }
            }
        }
        let _ = PropertyDeclarationBlock::from_animation_value_map(&map).to_css(&mut css);
        css
    }

    /// The values of `id`'s effects at their current progress, from its computed
    /// keyframe values.
    fn effect_values(&self, computed: &Computed, active: &[ActiveEffect]) -> AnimationValueMap {
        let mut map = AnimationValueMap::default();
        for (effect_id, properties) in &computed.effects {
            let Some(active) = active.iter().find(|a| a.effect == *effect_id) else {
                continue;
            };
            let Some(effect) = self.web_effects.effects.get(effect_id) else {
                continue;
            };
            let before = || {
                if active.before {
                    BeforeFlag::Set
                } else {
                    BeforeFlag::Unset
                }
            };
            let progress = effect
                .easing
                .calculate_output(active.progress, before(), 1e-7);
            for property in properties {
                let Some(underlying) = map
                    .get(&property.id)
                    .or_else(|| computed.underlying.get(&property.id))
                    .cloned()
                else {
                    continue;
                };
                let value = property_value(
                    &effect.keyframes,
                    effect.composite,
                    property,
                    &underlying,
                    progress,
                    before(),
                );
                map.insert(property.id.clone(), value);
            }
        }
        map
    }

    /// Before a traversal: applies the effects' values at the current progress from the
    /// keyframe values computed by earlier flushes, and removes the values of effects
    /// that ended.
    pub(super) fn apply_web_effects_before_traversal(&mut self, store: &DocumentStore) {
        if !self.web_effects.dirty {
            return;
        }
        self.web_effects.dirty = false;
        let targets = self.effect_targets();
        for id in std::mem::take(&mut self.web_effects.removed) {
            if targets.iter().any(|(target, _)| *target == id) {
                continue;
            }
            let before_change = self
                .web_effects
                .computed
                .remove(&id)
                .map(|computed| Self::before_change_values(&computed, None))
                .unwrap_or_default();
            self.apply_effect_values(store, id, None, &before_change);
        }
        for (id, active) in targets {
            if !is_connected(store, id) {
                continue;
            }
            let Some(computed) = self.web_effects.computed.get(&id) else {
                continue;
            };
            if computed
                .effects
                .iter()
                .map(|(effect, _)| *effect)
                .ne(active.iter().map(|a| a.effect))
            {
                continue;
            }
            let map = self.effect_values(computed, &active);
            if computed.applied.as_ref() != Some(&map) {
                let before_change = Self::before_change_values(computed, Some(&map));
                self.apply_effect_values(store, id, Some(&map), &before_change);
                if let Some(computed) = self.web_effects.computed.get_mut(&id) {
                    computed.applied = Some(map);
                }
            }
        }
    }

    /// After a traversal: computes the keyframe values of elements whose base style
    /// changed (or that have none yet) and applies their values. Returns whether an
    /// element needs restyling again.
    pub(super) fn apply_web_effects_after_traversal(&mut self, store: &DocumentStore) -> bool {
        let mut restyle = false;
        for (id, active) in self.effect_targets() {
            if !is_connected(store, id) {
                continue;
            }
            let Some(entry) = self.effect_entry(id) else {
                continue;
            };
            let Some(style) = entry
                .el
                .as_ref()
                .and_then(|sty| sty.element_data())
                .and_then(|data| data.styles.get_primary().cloned())
            else {
                continue;
            };
            let element = SN(entry);
            let parent = TElement::traversal_parent(&element)
                .and_then(|parent| {
                    parent
                        .0
                        .el
                        .as_ref()
                        .and_then(|sty| sty.element_data())
                        .and_then(|data| {
                            data.styles
                                .get_primary()
                                .map(|s| &**s as *const ComputedValues as usize)
                        })
                })
                .unwrap_or(0);
            let guard = self.shared.lock.read();
            let guards = StylesheetGuards::same(&guard);
            let level = CascadeLevel::new(CascadeOrigin::Animations);
            let mut important = false;
            let rules = self
                .stylist
                .rule_tree()
                .update_rule_at_level(
                    level,
                    LayerOrder::root(),
                    None,
                    style.rules(),
                    &guards,
                    &mut important,
                )
                .unwrap_or_else(|| style.rules().clone());
            let current = self.web_effects.computed.get(&id);
            let stale = current.is_none_or(|computed| {
                computed.rules != rules
                    || computed.parent != parent
                    || computed
                        .effects
                        .iter()
                        .map(|(effect, _)| *effect)
                        .ne(active.iter().map(|a| a.effect))
            });
            if stale {
                let applied = current.and_then(|c| c.applied.clone());
                let mut computed =
                    self.compute_keyframes(entry, &style, rules, &guards, &active, None);
                computed.parent = parent;
                computed.applied = applied;
                drop(guard);
                self.web_effects.computed.insert(id, computed);
            } else {
                drop(guard);
            }
            let computed = &self.web_effects.computed[&id];
            let map = self.effect_values(computed, &active);
            if computed.applied.as_ref() != Some(&map) {
                let before_change = Self::before_change_values(computed, Some(&map));
                self.apply_effect_values(store, id, Some(&map), &before_change);
                if let Some(computed) = self.web_effects.computed.get_mut(&id) {
                    computed.applied = Some(map);
                }
                restyle = true;
            }
        }
        restyle
    }

    /// Computes the keyframe values of `entry`'s effects against its base style: its
    /// `rules` without the animations level, plus its CSS animations.
    fn compute_keyframes(
        &self,
        entry: &Entry,
        style: &Arc<ComputedValues>,
        rules: StrongRuleNode,
        guards: &StylesheetGuards,
        active: &[ActiveEffect],
        pseudo: Option<(&PseudoElement, &Arc<ComputedValues>)>,
    ) -> Computed {
        let element = SN(entry);
        // Stylo runs CSS animations on the element and its eager pseudo-elements only.
        let pseudo_key = pseudo.map(|(pseudo, _)| *pseudo);
        let css_animations = (element
            .sty()
            .may_have_animations
            .load(std::sync::atomic::Ordering::Relaxed)
            && pseudo_key.as_ref().is_none_or(|p| p.is_eager()))
        .then(|| {
            let key = style::animation::AnimationSetKey::new(TNode::opaque(&element), pseudo_key);
            self.animations
                .get_animation_declarations(&key, self.now, &self.shared.lock)
        })
        .flatten();
        let shared = SharedStyleContext {
            traversal_flags: style::traversal_flags::TraversalFlags::empty(),
            stylist: &self.stylist,
            options: style::global_style_data::GLOBAL_STYLE_DATA.options.clone(),
            guards: guards.clone(),
            visited_styles_enabled: false,
            animations: self.animations.clone(),
            current_time_for_animations: self.now,
            snapshot_map: &self.snapshots,
            registered_speculative_painters: &super::NoPainters,
        };
        let mut thread_local = ThreadLocalStyleContext::new();
        thread_local.current_dom_depth = element.as_node().depth();
        let mut context = StyleContext {
            shared: &shared,
            thread_local: &mut thread_local,
        };
        let mut resolver = StyleResolverForElement::new(
            element,
            &mut context,
            RuleInclusion::All,
            PseudoElementResolution::IfApplicable,
        );
        let lock = &self.shared.lock;
        let originating = pseudo.map(|(_, primary)| PrimaryStyle {
            style: ResolvedStyle(primary.clone()),
            reused_via_rule_node: false,
        });
        // The style with `block` at the animations level.
        let mut cascade = |block: Option<PropertyDeclarationBlock>| -> Arc<ComputedValues> {
            let block = block.map(|block| Arc::new(lock.wrap(block)));
            let mut important = false;
            let node = shared
                .stylist
                .rule_tree()
                .update_rule_at_level(
                    CascadeLevel::new(CascadeOrigin::Animations),
                    LayerOrder::root(),
                    block.as_ref().map(|b| b.borrow_arc()),
                    &rules,
                    guards,
                    &mut important,
                )
                .unwrap_or_else(|| rules.clone());
            if node == *style.rules() {
                return style.clone();
            }
            let inputs = CascadeInputs {
                rules: Some(node),
                visited_rules: None,
                flags: style.flags.for_cascade_inputs(),
                included_cascade_flags: RuleCascadeFlags::empty(),
            };
            match pseudo {
                // Stylo's resolver cascades eager pseudo-elements only.
                Some((pseudo, primary)) if !pseudo.is_eager() => {
                    shared.stylist.compute_pseudo_element_style_with_inputs(
                        inputs,
                        pseudo,
                        guards,
                        Some(&**primary),
                        Some(element),
                    )
                }
                Some((pseudo, _)) => {
                    resolver
                        .cascade_style_and_visited_for_pseudo_with_default_parents(
                            inputs,
                            pseudo,
                            originating.as_ref().expect("set with the pseudo-element"),
                        )
                        .0
                }
                None => {
                    resolver
                        .cascade_style_and_visited_with_default_parents(inputs)
                        .0
                }
            }
        };
        let css_block = css_animations
            .as_ref()
            .map(|block| block.read_with(guards.author).clone());
        let base = cascade(css_block.clone());
        let writing_mode = base.writing_mode;
        let mut underlying = AnimationValueMap::default();
        let mut effects = Vec::with_capacity(active.len());
        for active in active {
            let Some(effect) = self.web_effects.effects.get(&active.effect) else {
                continue;
            };
            let mut properties: Vec<PropertyKeyframes> = Vec::new();
            for (index, keyframe) in effect.keyframes.iter().enumerate() {
                let mut block = css_block.clone().unwrap_or_default();
                let mut ids = Vec::new();
                for declaration in keyframe.block.normal_declaration_iter() {
                    if let PropertyDeclarationId::Longhand(id) = declaration.id() {
                        if id == LonghandId::Display || !id.is_animatable() {
                            continue;
                        }
                    }
                    let declaration = declaration.to_physical(writing_mode);
                    ids.push(declaration.id().to_owned());
                    block.push(declaration, Importance::Normal);
                }
                if ids.is_empty() {
                    continue;
                }
                let keyframe_style = cascade(Some(block));
                for id in ids {
                    let Some(value) =
                        AnimationValue::from_computed_values(id.as_borrowed(), &keyframe_style)
                    else {
                        continue;
                    };
                    if !underlying.contains_key(&id) {
                        let Some(base_value) =
                            AnimationValue::from_computed_values(id.as_borrowed(), &base)
                        else {
                            continue;
                        };
                        underlying.insert(id.clone(), base_value);
                    }
                    match properties.iter_mut().find(|p| p.id == id) {
                        Some(property) => property.frames.push((keyframe.offset, index, value)),
                        None => properties.push(PropertyKeyframes {
                            id,
                            frames: vec![(keyframe.offset, index, value)],
                        }),
                    }
                }
            }
            effects.push((active.effect, properties));
        }
        Computed {
            rules,
            parent: 0,
            effects,
            underlying,
            applied: None,
        }
    }

    /// After the traversals: gives pseudo-elements their effects' values, computing
    /// their keyframe values against the style the traversal gave them, and gives back
    /// the traversal's style to those whose effects ended.
    pub(super) fn apply_pseudo_web_effects(&mut self) {
        if self.web_effects.pseudo_computed.is_empty()
            && !self.web_effects.active.iter().any(|a| a.pseudo.is_some())
        {
            return;
        }
        let mut targets: Vec<((NodeId, PseudoElement), Vec<ActiveEffect>)> = Vec::new();
        for active in &self.web_effects.active {
            let Some(pseudo) = active.pseudo else {
                continue;
            };
            if !self.web_effects.effects.contains_key(&active.effect) {
                continue;
            }
            let key = (active.target, pseudo);
            match targets.iter_mut().find(|(target, _)| *target == key) {
                Some((_, list)) => list.push(*active),
                None => targets.push((key, vec![*active])),
            }
        }
        // Those that no longer have effects get the traversal's style back.
        let gone: Vec<_> = self
            .web_effects
            .pseudo_computed
            .keys()
            .filter(|key| !targets.iter().any(|(target, _)| target == *key))
            .copied()
            .collect();
        for key in gone {
            let Some(previous) = self.web_effects.pseudo_computed.remove(&key) else {
                continue;
            };
            if key.1.is_eager() {
                self.set_pseudo_style(key, &previous.patched, previous.base);
            }
        }
        for (key, active) in targets {
            let (id, pseudo) = key;
            let previous = self.web_effects.pseudo_computed.remove(&key);
            let Some(entry) = self.effect_entry(id) else {
                continue;
            };
            let Some(primary) = entry
                .el
                .as_ref()
                .and_then(|sty| sty.element_data())
                .and_then(|data| data.styles.get_primary().cloned())
            else {
                continue;
            };
            // The traversal keeps the eager pseudo-elements that generate a box; others
            // (::marker) are styled when read, and read the style computed here.
            let current = if pseudo.is_eager() {
                let stored = entry
                    .el
                    .as_ref()
                    .and_then(|sty| sty.element_data())
                    .and_then(|data| data.styles.pseudos.get(&pseudo).cloned());
                // No box for it (no `content`, or `display: none`): nothing to animate.
                let Some(stored) = stored else {
                    continue;
                };
                stored
            } else {
                let guard = self.shared.lock.read();
                let guards = StylesheetGuards::same(&guard);
                let style = self.stylist.lazily_compute_pseudo_element_style(
                    &guards,
                    SN(entry),
                    &pseudo,
                    RuleInclusion::All,
                    &primary,
                    false,
                    None,
                );
                let style = style.unwrap_or_else(|| {
                    let inputs = CascadeInputs {
                        rules: Some(self.stylist.rule_tree().root().clone()),
                        ..Default::default()
                    };
                    self.stylist.compute_pseudo_element_style_with_inputs(
                        inputs,
                        &pseudo,
                        &guards,
                        Some(&primary),
                        Some(SN(entry)),
                    )
                });
                drop(guard);
                style
            };
            // The traversal's style: the one it gave, or the one patched over.
            let base = match &previous {
                Some(previous) if Arc::ptr_eq(&previous.patched, &current) => previous.base.clone(),
                _ => current.clone(),
            };
            let guard = self.shared.lock.read();
            let guards = StylesheetGuards::same(&guard);
            let mut important = false;
            let rules = self
                .stylist
                .rule_tree()
                .update_rule_at_level(
                    CascadeLevel::new(CascadeOrigin::Animations),
                    LayerOrder::root(),
                    None,
                    base.rules(),
                    &guards,
                    &mut important,
                )
                .unwrap_or_else(|| base.rules().clone());
            let parent = &*primary as *const ComputedValues as usize;
            let mut computed = match previous {
                Some(previous)
                    if previous.computed.rules == rules
                        && previous.computed.parent == parent
                        && previous
                            .computed
                            .effects
                            .iter()
                            .map(|(effect, _)| *effect)
                            .eq(active.iter().map(|a| a.effect)) =>
                {
                    previous.computed
                }
                previous => {
                    let applied = previous.and_then(|p| p.computed.applied);
                    let mut computed = self.compute_keyframes(
                        entry,
                        &base,
                        rules,
                        &guards,
                        &active,
                        Some((&pseudo, &primary)),
                    );
                    computed.parent = parent;
                    computed.applied = applied;
                    computed
                }
            };
            let map = self.effect_values(&computed, &active);
            let patched = if Arc::ptr_eq(&base, &current) || computed.applied.as_ref() != Some(&map)
            {
                let shared = SharedStyleContext {
                    traversal_flags: style::traversal_flags::TraversalFlags::empty(),
                    stylist: &self.stylist,
                    options: style::global_style_data::GLOBAL_STYLE_DATA.options.clone(),
                    guards: guards.clone(),
                    visited_styles_enabled: false,
                    animations: self.animations.clone(),
                    current_time_for_animations: self.now,
                    snapshot_map: &self.snapshots,
                    registered_speculative_painters: &super::NoPainters,
                };
                let mut style = (*base).clone();
                for value in map.values() {
                    value.set_in_style_for_servo(&mut style, &shared);
                }
                Arc::new(style)
            } else {
                current.clone()
            };
            drop(guard);
            computed.applied = Some(map);
            if pseudo.is_eager() && !Arc::ptr_eq(&patched, &current) {
                self.set_pseudo_style(key, &current, patched.clone());
            }
            self.web_effects.pseudo_computed.insert(
                key,
                PseudoComputed {
                    computed,
                    base,
                    patched,
                },
            );
        }
    }

    /// The style of a pseudo-element Stylo styles when read (::marker) with its effects'
    /// values, as of the last flush.
    pub(super) fn lazy_pseudo_effect_style(
        &self,
        id: NodeId,
        pseudo: &PseudoElement,
    ) -> Option<Arc<ComputedValues>> {
        self.web_effects
            .pseudo_computed
            .get(&(id, *pseudo))
            .map(|computed| computed.patched.clone())
    }

    /// Replaces the style of `key`'s pseudo-element, if it is still `current`.
    fn set_pseudo_style(
        &self,
        key: (NodeId, PseudoElement),
        current: &Arc<ComputedValues>,
        style: Arc<ComputedValues>,
    ) {
        let Some(entry) = self.effect_entry(key.0) else {
            return;
        };
        let Some(mut data) = entry.el.as_ref().and_then(|sty| sty.element_data_mut()) else {
            return;
        };
        if data
            .styles
            .pseudos
            .get(&key.1)
            .is_some_and(|style| Arc::ptr_eq(style, current))
        {
            data.styles.pseudos.set(&key.1, style);
        }
    }
}
