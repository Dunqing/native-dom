//! CSS animations and transitions as Web Animations objects: the runtime's
//! `getAnimations()` lists them as `CSSAnimation` and `CSSTransition`, and their
//! `finish()` and `cancel()` reach the animations Stylo runs. See
//! docs/design/stylo-servo-gaps.md, "Web Animations".

use rustc_hash::{FxHashMap, FxHashSet};
use style::animation::{AnimationSetKey, AnimationState, KeyframesIterationState};
use style::dom::OpaqueNode;
use style::selector_parser::PseudoElement;
use style::Atom;
use style_traits::ToCss;

use super::engine::animation::{
    active_duration, animation_local_time, fills_forwards, seek_animation, set_entry, start_elapsed,
};
use super::{is_connected, AnimationEvent, AnimationEventKind, StyleEngine};
use crate::{DocumentStore, NodeId};

/// Only listed transitions need an identity. A flush may both rebase an
/// existing transition and replace it at exactly the same timestamp.
#[derive(Default)]
pub(super) struct ListedTransitions {
    next: u32,
    entries: FxHashMap<(AnimationSetKey, Atom), (u32, f64)>,
}

impl ListedTransitions {
    pub(super) fn forget(&mut self, key: &AnimationSetKey, name: &str) {
        if !self.entries.is_empty() {
            self.entries.remove(&(key.clone(), Atom::from(name)));
        }
    }
}

/// A CSS animation or transition on a connected element. Times are in seconds.
#[derive(Clone, Debug, PartialEq)]
pub struct CssAnimationInfo {
    pub target: NodeId,
    pub pseudo: Option<PseudoElement>,
    /// A transition rather than an animation.
    pub transition: bool,
    /// The animation's name or the transition's property.
    pub name: String,
    /// A transition's id, stable across pending start-time changes, or a CSS
    /// animation's run (`AnimationMarks::run`).
    pub transition_id: u32,
    /// Its timeline start before the delay.
    pub created: f64,
    pub delay: f64,
    pub duration: f64,
    /// The iteration count, infinite for `infinite`.
    pub iterations: f64,
    pub direction: String,
    pub fill: String,
    pub state: CssAnimationState,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum CssAnimationState {
    /// Waiting for its delay (Stylo's pending state) or running.
    Running,
    /// Paused by `animation-play-state`, at this local time in seconds.
    Paused(f64),
    Finished,
}

/// Script's timing of a CSS animation or transition it paused, played, sought or gave
/// a playback rate: native-core holds it at the local time this gives, whatever the
/// clock and its style say, as a `CSSAnimation` script controls no longer follows
/// `animation-play-state`.
#[derive(Clone, Debug)]
pub(super) struct ScriptTiming {
    key: AnimationSetKey,
    name: String,
    /// A transition's creation time before script took control.
    created: Option<f64>,
    /// Its creation time now: holding a transition moves its start.
    moved_created: f64,
    /// The local time (seconds) at timeline time `at`, moving at `rate` from there.
    local: f64,
    at: f64,
    rate: f64,
}

impl ScriptTiming {
    fn local_at(&self, now: f64) -> f64 {
        self.local + self.rate * (now - self.at)
    }
}

/// What script asked of a CSS animation or transition.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CssAnimationControl {
    Finish,
    Cancel,
}

impl StyleEngine {
    /// The CSS animations and transitions of connected elements and their
    /// pseudo-elements, as of the last flush. Canceled ones are left out, and so are
    /// ended animations that don't fill forwards, except those of elements `ended`
    /// accepts (their pseudo-elements' included).
    pub fn css_animations(
        &mut self,
        store: &DocumentStore,
        ended: impl Fn(NodeId) -> bool,
    ) -> Vec<CssAnimationInfo> {
        let previous = std::mem::take(&mut self.listed_transitions.entries);
        let sets = self.animations.sets.read();
        let mut out = Vec::new();
        for (key, set) in sets.iter() {
            let Some(target) = set_entry(&self.nodes, key)
                .map(|entry| entry.id)
                .filter(|id| is_connected(store, *id))
            else {
                continue;
            };
            for transition in &set.transitions {
                let state = match transition.state {
                    AnimationState::Canceled => continue,
                    AnimationState::Finished => CssAnimationState::Finished,
                    AnimationState::Paused(_) => CssAnimationState::Paused(
                        self.now - transition.start_time + transition.delay,
                    ),
                    _ => CssAnimationState::Running,
                };
                let name = transition
                    .property_animation
                    .property_id()
                    .name()
                    .into_owned();
                let created =
                    self.script_created(key, &name, transition.start_time - transition.delay);
                let identity = (key.clone(), Atom::from(name.as_str()));
                let id = previous
                    .get(&identity)
                    .map(|entry| entry.0)
                    .unwrap_or_else(|| {
                        self.listed_transitions.next = self.listed_transitions.next.wrapping_add(1);
                        self.listed_transitions.next
                    });
                self.listed_transitions
                    .entries
                    .insert(identity, (id, created));
                out.push(CssAnimationInfo {
                    target,
                    pseudo: key.pseudo_element,
                    transition: true,
                    transition_id: id,
                    name,
                    created,
                    delay: transition.delay,
                    duration: transition.property_animation.duration,
                    iterations: 1.0,
                    direction: "normal".to_owned(),
                    fill: "backwards".to_owned(),
                    state,
                });
            }
            for animation in &set.animations {
                let (current, iterations) = match animation.iteration_state {
                    KeyframesIterationState::Finite(current, max) => (current, max),
                    KeyframesIterationState::Infinite(current) => (current, f64::INFINITY),
                };
                // An ended animation is listed while it fills, as getAnimations() lists
                // the animations in effect. The runtime asks for the others of the
                // elements with live objects script got, to see which ended since the
                // last listing; it checks objects already held ended by their runs
                // (`gone_css_animation_runs`). Listing every ended animation took
                // element.getAnimations() with 1,000 of them from 20 us to 1.8 ms
                // (release, t920).
                let over = self.animation_ended(key, &animation.name);
                if over && !fills_forwards(animation) && !ended(target) {
                    continue;
                }
                let state = match animation.state {
                    AnimationState::Canceled => continue,
                    _ if over => CssAnimationState::Finished,
                    AnimationState::Finished => CssAnimationState::Finished,
                    // The progress counts from the current iteration.
                    AnimationState::Paused(progress) => CssAnimationState::Paused(
                        animation.delay + (current + progress) * animation.duration,
                    ),
                    _ => CssAnimationState::Running,
                };
                out.push(CssAnimationInfo {
                    target,
                    pseudo: key.pseudo_element,
                    transition: false,
                    transition_id: self.marks.run(key, &animation.name),
                    name: animation.name.to_string(),
                    // `started_at` is the start of the current iteration, after the delay.
                    created: animation.started_at - current * animation.duration - animation.delay,
                    delay: animation.delay,
                    duration: animation.duration,
                    iterations,
                    direction: animation.direction.to_css_string(),
                    fill: animation.fill_mode.to_css_string(),
                    state,
                });
            }
        }
        out
    }

    /// Resolve controls on listed objects even if a layout read moved their
    /// start since the last listing. A replacement invalidates the old ID.
    pub fn listed_transition_start(
        &self,
        target: NodeId,
        pseudo: Option<PseudoElement>,
        name: &str,
        id: u32,
    ) -> Option<f64> {
        let key = AnimationSetKey::new(OpaqueNode(target.index() + 1), pseudo);
        let &(listed, created) = self
            .listed_transitions
            .entries
            .get(&(key, Atom::from(name)))?;
        (listed == id).then_some(created)
    }

    /// Whether `run`, an animation's run as listed (`CssAnimationInfo::transition_id`),
    /// is still the run of `target`'s or its `pseudo` element's animation `name`. Zero,
    /// a run not yet delivered, matches any.
    pub fn is_css_animation_run(
        &self,
        target: NodeId,
        pseudo: Option<PseudoElement>,
        name: &str,
        run: u32,
    ) -> bool {
        let key = AnimationSetKey::new(OpaqueNode(target.index() + 1), pseudo);
        run == 0 || self.marks.run(&key, &Atom::from(name)) == run
    }

    /// Of `runs`, CSS animations' runs as listed (`CssAnimationInfo::transition_id`),
    /// the ones no animation has any longer: `animation-name`, `display: none` or the
    /// element's removal dropped them, or a restart replaced them.
    pub fn gone_css_animation_runs(&self, mut runs: Vec<u32>) -> Vec<u32> {
        if runs.is_empty() {
            return runs;
        }
        // Sized by the runs asked about, not by the document's animations.
        let mut gone: FxHashSet<u32> = runs.iter().copied().collect();
        for run in self.marks.runs() {
            if gone.remove(&run) && gone.is_empty() {
                break;
            }
        }
        runs.retain(|run| gone.contains(run));
        runs
    }

    /// Finishes or cancels a CSS animation (by name) or transition (by property, with
    /// `transition` its creation time) of `target` or its `pseudo` element, as
    /// `finish()` and `cancel()` do. Its end or cancel event comes with the next tick,
    /// and the next flush restyles the element. Returns false when there is none.
    pub fn control_css_animation(
        &mut self,
        store: &DocumentStore,
        target: NodeId,
        pseudo: Option<PseudoElement>,
        transition: Option<f64>,
        name: &str,
        control: CssAnimationControl,
    ) -> bool {
        let key = AnimationSetKey::new(OpaqueNode(target.index() + 1), pseudo);
        let transition = transition.map(|created| self.moved_created(&key, name, created));
        let mut event = None;
        let mut started = None;
        {
            let mut sets = self.animations.sets.write();
            let Some(set) = sets.get_mut(&key) else {
                return false;
            };
            if let Some(created) = transition {
                let Some(found) = set.transitions.iter_mut().find(|t| {
                    !matches!(t.state, AnimationState::Canceled | AnimationState::Finished)
                        && t.property_animation.property_id().name() == name
                        && (t.start_time - t.delay - created).abs() < 1e-9
                }) else {
                    return false;
                };
                match control {
                    // A finished transition no longer applies, so the element takes
                    // its after-change style; Stylo drops it on the restyle.
                    CssAnimationControl::Finish => {
                        // Still in its delay: it starts as it ends, as in Chromium.
                        if found.state == AnimationState::Pending {
                            started = Some(AnimationEvent {
                                kind: AnimationEventKind::TransitionStart,
                                target,
                                name: name.to_owned(),
                                elapsed: 0.0,
                                pseudo,
                            });
                        }
                        found.state = AnimationState::Finished;
                        event = Some((
                            AnimationEventKind::TransitionEnd,
                            found.property_animation.duration,
                        ));
                    }
                    // A canceled transition would leave the element's last style with
                    // its current value, and the restyle would start a new transition
                    // to the end value. Ending it as finished applies the end value
                    // without one, as Chromium does: Stylo keeps a completed transition
                    // to that value from starting again.
                    CssAnimationControl::Cancel => {
                        found.state = AnimationState::Finished;
                        let elapsed = (self.now - found.start_time)
                            .clamp(0.0, found.property_animation.duration);
                        event = Some((AnimationEventKind::TransitionCancel, elapsed));
                    }
                }
            } else {
                let Some(found) = set
                    .animations
                    .iter_mut()
                    .find(|a| a.state != AnimationState::Canceled && *a.name == *name)
                else {
                    return false;
                };
                match control {
                    CssAnimationControl::Finish => {
                        if self.marks.ended(&key, &found.name).is_some() {
                            return true;
                        }
                        if matches!(found.iteration_state, KeyframesIterationState::Infinite(_)) {
                            return false;
                        }
                        // It ends at its last iteration's end, where its fill applies;
                        // still in its delay, it starts as it ends.
                        if !Self::finish_css_animation(&mut self.marks, &key, found) {
                            started = Some(AnimationEvent {
                                kind: AnimationEventKind::AnimationStart,
                                target,
                                name: name.to_owned(),
                                elapsed: start_elapsed(found),
                                pseudo,
                            });
                        }
                        event = Some((AnimationEventKind::AnimationEnd, active_duration(found)));
                    }
                    CssAnimationControl::Cancel => found.state = AnimationState::Canceled,
                }
            }
        }
        self.animation_events.extend(started);
        if let Some((kind, elapsed)) = event {
            self.animation_events.push(AnimationEvent {
                kind,
                target,
                name: name.to_owned(),
                elapsed,
                pseudo,
            });
        }
        self.restyle_self(store, target);
        self.time_dirty = true;
        true
    }

    /// A style flush between rendering steps can create a transition long before
    /// the browser gets to present its first frame. Keep its local time at zero until then,
    /// preserving the delay. Only a transition whose run event is still waiting
    /// for delivery can be pending here. Those created by the previous frame's
    /// restyle have already been presented (their events are in next_frame_events).
    pub fn start_pending_transitions(&mut self, presented: f64) {
        if self.animation_events.is_empty() {
            return;
        }
        let mut sets = self.animations.sets.write();
        for event in &self.animation_events {
            if event.kind != AnimationEventKind::TransitionRun {
                continue;
            }
            let key = AnimationSetKey::new(OpaqueNode(event.target.index() + 1), event.pseudo);
            let Some(set) = sets.get_mut(&key) else {
                continue;
            };
            for t in &mut set.transitions {
                if !matches!(t.state, AnimationState::Pending | AnimationState::Running)
                    || t.property_animation.property_id().name() != event.name
                {
                    continue;
                }
                let created = t.start_time - t.delay;
                if created <= presented + 1e-9
                    || self.now - created < 1e-9
                    || self.script_timings.iter().any(|timing| {
                        timing.key == key
                            && timing.name == event.name
                            && timing.created.is_some()
                            && (timing.moved_created - created).abs() < 1e-9
                    })
                {
                    continue;
                }
                t.start_time = self.now + t.delay;
                let entries = &mut self.listed_transitions.entries;
                if !entries.is_empty() {
                    if let Some(entry) =
                        entries.get_mut(&(key.clone(), Atom::from(event.name.as_str())))
                    {
                        entry.1 = self.now;
                    }
                }
            }
        }
    }

    /// A held transition's original creation time, scoped to its own property.
    fn script_created(&self, key: &AnimationSetKey, name: &str, created: f64) -> f64 {
        self.script_timings
            .iter()
            .find(|t| {
                t.key == *key
                    && t.name == name
                    && t.created.is_some()
                    && (t.moved_created - created).abs() < 1e-9
            })
            .and_then(|t| t.created)
            .unwrap_or(created)
    }

    /// A held transition's current start before delay, from its original creation time.
    fn moved_created(&self, key: &AnimationSetKey, name: &str, created: f64) -> f64 {
        self.script_timings
            .iter()
            .find(|t| {
                t.key == *key
                    && t.name == name
                    && t.created.is_some_and(|c| (c - created).abs() < 1e-9)
            })
            .map_or(created, |t| t.moved_created)
    }

    /// Holds a CSS animation (by name) or transition (by property, with `transition`
    /// its creation time) of `target` or its `pseudo` element at local time `local`
    /// (seconds) at timeline time `at`, moving at `rate` from there (0 holds it still),
    /// as script's `pause()`, `play()`, `reverse()`, `currentTime` and `playbackRate`
    /// set it. Its end and the events on the way come from the ticks. Returns false
    /// when there is none.
    #[allow(clippy::too_many_arguments)]
    pub fn hold_css_animation(
        &mut self,
        store: &DocumentStore,
        target: NodeId,
        pseudo: Option<PseudoElement>,
        transition: Option<f64>,
        name: &str,
        local: f64,
        at: f64,
        rate: f64,
    ) -> bool {
        let key = AnimationSetKey::new(OpaqueNode(target.index() + 1), pseudo);
        let held_key = key.clone();
        let found = self.script_timings.iter().position(|t| {
            t.key == key
                && t.name == name
                && match (t.created, transition) {
                    (Some(a), Some(b)) => (a - b).abs() < 1e-9,
                    (None, None) => true,
                    _ => false,
                }
        });
        let timing = ScriptTiming {
            key,
            name: name.to_owned(),
            created: transition,
            moved_created: found
                .map(|index| self.script_timings[index].moved_created)
                .or(transition)
                .unwrap_or(0.0),
            local,
            at,
            rate,
        };
        match found {
            Some(index) => self.script_timings[index] = timing,
            None => self.script_timings.push(timing),
        }
        self.apply_script_timings(store);
        self.script_timings
            .iter()
            .any(|t| t.key == held_key && t.name == name)
    }

    /// Brings the held animations and transitions to their script timing at the
    /// current time, and drops the timing of those that went. Returns whether one
    /// changed, after marking its element for restyling.
    pub(super) fn apply_script_timings(&mut self, store: &DocumentStore) -> bool {
        if self.script_timings.is_empty() {
            return false;
        }
        let now = self.now;
        let mut changed = Vec::new();
        let mut timings = std::mem::take(&mut self.script_timings);
        {
            let mut sets = self.animations.sets.write();
            timings.retain_mut(|timing| {
                let Some(set) = sets.get_mut(&timing.key) else {
                    return false;
                };
                let Some(entry) = set_entry(&self.nodes, &timing.key) else {
                    return false;
                };
                let target = entry.id;
                let local = timing.local_at(now);
                let playing = timing.rate != 0.0;
                if timing.created.is_some() {
                    let Some(found) = set.transitions.iter_mut().find(|t| {
                        // A traversal may have replaced a held transition at exactly
                        // its moved start time. Script only controls the old one.
                        !t.is_new
                            && t.state != AnimationState::Canceled
                            && t.property_animation.property_id().name() == timing.name
                            && (t.start_time - t.delay - timing.moved_created).abs() < 1e-9
                    }) else {
                        return false;
                    };
                    if found.state == AnimationState::Finished {
                        return true;
                    }
                    let duration = found.property_animation.duration;
                    let local = local.clamp(0.0, (found.delay + duration).max(0.0));
                    let start_time = now - local + found.delay;
                    let state = if !playing {
                        AnimationState::Paused(0.0)
                    } else if found.state == AnimationState::Pending || start_time > now {
                        AnimationState::Pending
                    } else {
                        AnimationState::Running
                    };
                    if found.state != state || (found.start_time - start_time).abs() > 1e-9 {
                        found.start_time = start_time;
                        found.state = state;
                        timing.moved_created = start_time - found.delay;
                        changed.push(target);
                    }
                    return true;
                }
                let Some(found) = set
                    .animations
                    .iter_mut()
                    .find(|a| a.state != AnimationState::Canceled && *a.name == *timing.name)
                else {
                    return false;
                };
                let end = found.delay + active_duration(found);
                let local = local.max(0.0).min(end);
                let ended = self.marks.ended(&timing.key, &found.name).is_some();
                if ended {
                    if local >= end - 1e-9 {
                        return true;
                    }
                    self.marks.unend(&timing.key, &found.name);
                } else if (animation_local_time(found, now, false) - local).abs() < 1e-9
                    && matches!(found.state, AnimationState::Paused(_)) != playing
                {
                    return true;
                }
                if seek_animation(found, local, playing, now) || ended {
                    changed.push(target);
                }
                true
            });
        }
        self.script_timings = timings;
        for &id in &changed {
            self.restyle_self(store, id);
        }
        if !changed.is_empty() {
            self.time_dirty = true;
            self.animating = true;
            self.needs_ticks = true;
        }
        !changed.is_empty()
    }
}
