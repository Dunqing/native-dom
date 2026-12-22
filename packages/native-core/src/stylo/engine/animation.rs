//! The document timeline: CSS animations and transitions, Web Animations ticks and
//! their events.
//!
//! Stylo runs the animations; this file moves them along the timeline and fires their
//! events as Chromium does (CSS Animations 2, "Event dispatch"), which needs a little
//! state Stylo doesn't keep, in [`AnimationMarks`]:
//!
//! - An ended animation stays in its set, paused at its end. Stylo drops a `Finished`
//!   animation at the element's next restyle, which would lose `animation-fill-mode:
//!   forwards` and let a later update of the element's animations (a changed
//!   `animation-name` list, or changed `@keyframes`) start it again.
//! - Whether an animation's `animationstart` fired: an animation created paused in its
//!   active phase fires it at once, and Stylo marks every updated animation as new.

use crate::stylo::dom::Entry;
use crate::stylo::{is_connected, AnimationEvent, AnimationEventKind, StyleEngine};
use crate::{DocumentStore, NodeId};
use rustc_hash::FxHashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use style::animation::{
    Animation, AnimationSetKey, AnimationState, ElementAnimationSet, KeyframesIterationState,
    Transition,
};
use style::properties::longhands::animation_direction::computed_value::single_value::T as AnimationDirection;
use style::properties::longhands::animation_fill_mode::computed_value::single_value::T as FillMode;
use style::properties::{LonghandId, PropertyDeclarationId};
use style::selector_parser::PseudoElement;
use style::Atom;

/// What the engine knows of each CSS animation beyond Stylo's state, by set and name
/// (Stylo keeps one animation per name in a set).
#[derive(Default)]
pub(in crate::stylo) struct AnimationMarks(FxHashMap<AnimationSetKey, Vec<Mark>>);

struct Mark {
    name: Atom,
    /// Names the run, which a restart replaces (`next_run`).
    run: u32,
    /// Ended: its `animationend` fired. It is held as paused at the end of its last
    /// iteration, which started at this time.
    ended: Option<f64>,
}

/// A new run's id, never zero.
fn next_run() -> u32 {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    loop {
        let run = NEXT.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
        if run != 0 {
            return run;
        }
    }
}

impl AnimationMarks {
    fn get(&self, key: &AnimationSetKey, name: &Atom) -> Option<&Mark> {
        self.0.get(key)?.iter().find(|mark| mark.name == *name)
    }

    /// The animation's run since its start was delivered, zero before. An animation
    /// that `display: none` or `animation-name` dropped starts a new run.
    pub(in crate::stylo) fn run(&self, key: &AnimationSetKey, name: &Atom) -> u32 {
        self.get(key, name).map_or(0, |mark| mark.run)
    }

    /// The runs of every animation whose start was delivered.
    pub(in crate::stylo) fn runs(&self) -> impl Iterator<Item = u32> + '_ {
        self.0.values().flatten().map(|mark| mark.run)
    }

    pub(in crate::stylo) fn ended(&self, key: &AnimationSetKey, name: &Atom) -> Option<f64> {
        self.get(key, name)?.ended
    }

    /// Records that the animation's start was delivered.
    fn start(&mut self, key: &AnimationSetKey, name: &Atom) {
        let marks = self.0.entry(key.clone()).or_default();
        if !marks.iter().any(|mark| mark.name == *name) {
            marks.push(Mark {
                name: name.clone(),
                run: next_run(),
                ended: None,
            });
        }
    }

    /// Drops the set's marks, returning the names of its ended animations.
    pub(in crate::stylo) fn forget(&mut self, key: &AnimationSetKey) -> Vec<Atom> {
        self.0
            .remove(key)
            .into_iter()
            .flatten()
            .filter(|mark| mark.ended.is_some())
            .map(|mark| mark.name)
            .collect()
    }

    /// Forgets that the animation ended: script sought it back into its active interval.
    pub(in crate::stylo) fn unend(&mut self, key: &AnimationSetKey, name: &Atom) {
        if let Some(mark) = self
            .0
            .get_mut(key)
            .and_then(|marks| marks.iter_mut().find(|mark| mark.name == *name))
        {
            mark.ended = None;
        }
    }

    fn end(&mut self, key: &AnimationSetKey, name: &Atom, started_at: f64) {
        let marks = self.0.entry(key.clone()).or_default();
        match marks.iter_mut().find(|mark| mark.name == *name) {
            Some(mark) => mark.ended = Some(started_at),
            None => marks.push(Mark {
                name: name.clone(),
                run: next_run(),
                ended: Some(started_at),
            }),
        }
    }
}

/// The iteration the animation is in, counted from 0.
fn iteration(animation: &Animation) -> f64 {
    match animation.iteration_state {
        KeyframesIterationState::Finite(current, _)
        | KeyframesIterationState::Infinite(current) => current,
    }
}

/// The iteration count, infinite for `infinite`.
fn iterations(animation: &Animation) -> f64 {
    match animation.iteration_state {
        KeyframesIterationState::Finite(_, max) => max,
        KeyframesIterationState::Infinite(_) => f64::INFINITY,
    }
}

/// The active duration, in seconds.
pub(in crate::stylo) fn active_duration(animation: &Animation) -> f64 {
    let iterations = iterations(animation);
    if iterations == 0.0 {
        0.0
    } else {
        iterations * animation.duration
    }
}

/// When the first iteration starts on the timeline (after the delay).
fn first_iteration_start(animation: &Animation) -> f64 {
    animation.started_at - iteration(animation) * animation.duration
}

/// The `elapsedTime` of an `animationstart`: how far into its active duration a
/// negative delay starts it.
pub(in crate::stylo) fn start_elapsed(animation: &Animation) -> f64 {
    // `+ 0.0` turns the -0 of a zero delay into 0.
    (-animation.delay).clamp(0.0, active_duration(animation)) + 0.0
}

/// The `elapsedTime` of an `animationcancel`: its active time when canceled. A canceled
/// animation has lost its paused progress, so this counts from its start.
fn cancel_elapsed(animation: &Animation, now: f64) -> f64 {
    (now - first_iteration_start(animation)).clamp(0.0, active_duration(animation))
}

fn transition_start_elapsed(transition: &Transition) -> f64 {
    (-transition.delay).clamp(0.0, transition.property_animation.duration) + 0.0
}

pub(in crate::stylo) fn transition_name(transition: &Transition) -> String {
    transition
        .property_animation
        .property_id()
        .name()
        .into_owned()
}

/// The `elapsedTime` of a canceled transition's `transitioncancel` at `now`.
pub(in crate::stylo) fn transition_cancel_elapsed(transition: &Transition, now: f64) -> f64 {
    (now - transition.start_time).clamp(0.0, transition.property_animation.duration)
}

/// Removes the queued `animationstart` of the animation `name` on `target` (`pseudo`)
/// from the first of `pending` that has one, returning whether one did: an animation
/// canceled before a frame delivered its start fires neither event, as in Chromium.
pub(in crate::stylo) fn take_queued_start(
    pending: [Option<&mut Vec<AnimationEvent>>; 3],
    target: NodeId,
    pseudo: &Option<PseudoElement>,
    name: &str,
) -> bool {
    pending.into_iter().flatten().any(|events| {
        let queued = events.iter().position(|e| {
            e.kind == AnimationEventKind::AnimationStart
                && e.target == target
                && e.pseudo == *pseudo
                && *e.name == *name
        });
        queued.map(|index| events.remove(index)).is_some()
    })
}

/// Moves `animation` on by `n` whole iterations, as Stylo's private `iterate_by` does.
fn iterate(animation: &mut Animation, n: f64) {
    if n < 1.0 {
        return;
    }
    match &mut animation.iteration_state {
        KeyframesIterationState::Finite(current, _)
        | KeyframesIterationState::Infinite(current) => *current += n,
    }
    animation.started_at += animation.duration * n;
    if matches!(
        animation.direction,
        AnimationDirection::Alternate | AnimationDirection::AlternateReverse
    ) && n % 2.0 == 1.0
    {
        animation.current_direction = match animation.current_direction {
            AnimationDirection::Normal => AnimationDirection::Reverse,
            _ => AnimationDirection::Normal,
        };
    }
}

/// The whole iterations a running animation completed by `now`, up to its last one.
/// Stylo's `iterate_if_necessary` moves one iteration a call, so after a gap of several
/// an infinite animation would show a past iteration's end.
fn completed_iterations(animation: &Animation, now: f64) -> f64 {
    let passed = ((now - animation.started_at) / animation.duration).ceil() - 1.0;
    let remaining = iterations(animation) - iteration(animation);
    passed.min(remaining.ceil() - 1.0).max(0.0)
}

/// Holds `animation` at the end of its active duration: paused there, so that Stylo
/// keeps it and its fill applies (see the module comment).
fn hold_at_end(animation: &mut Animation) {
    let remaining = iterations(animation) - iteration(animation);
    animation.state = AnimationState::Paused(remaining.clamp(0.0, 1.0));
}

/// Moves a finite animation to its last iteration and holds it at its end, as
/// `finish()` does.
fn finish(animation: &mut Animation) {
    let last = (iterations(animation).ceil() - 1.0).max(0.0);
    iterate(animation, last - iteration(animation));
    hold_at_end(animation);
}

/// The local time of a CSS animation at `now`, counted from its creation, as its
/// `CSSAnimation`'s `currentTime` is (in seconds). `ended` is whether it ended.
pub(in crate::stylo) fn animation_local_time(animation: &Animation, now: f64, ended: bool) -> f64 {
    if ended {
        return animation.delay + active_duration(animation);
    }
    let into_iteration = match animation.state {
        AnimationState::Paused(progress) => progress * animation.duration,
        _ => now - animation.started_at,
    };
    animation.delay + iteration(animation) * animation.duration + into_iteration
}

/// Moves `animation` to local time `local` (seconds from its creation, within its
/// active interval or before it) at `now`, running on from there when `playing`, else
/// paused there. Returns whether it changed.
pub(in crate::stylo) fn seek_animation(
    animation: &mut Animation,
    local: f64,
    playing: bool,
    now: f64,
) -> bool {
    let active = local - animation.delay;
    let last = (iterations(animation).ceil() - 1.0).max(0.0);
    let (current, into) = if active < 0.0 || animation.duration <= 0.0 {
        (0.0, active.min(0.0))
    } else {
        let current = (active / animation.duration).floor().min(last);
        (current, active - current * animation.duration)
    };
    let direction = match animation.direction {
        AnimationDirection::Alternate if current % 2.0 == 1.0 => AnimationDirection::Reverse,
        AnimationDirection::AlternateReverse if current % 2.0 == 0.0 => AnimationDirection::Reverse,
        AnimationDirection::Alternate | AnimationDirection::AlternateReverse => {
            AnimationDirection::Normal
        }
        direction => direction,
    };
    let state = if !playing {
        let progress = if animation.duration > 0.0 {
            into / animation.duration
        } else {
            0.0
        };
        AnimationState::Paused(progress)
    } else if into < 0.0 || animation.state == AnimationState::Pending {
        // In its delay, or not started yet: the tick starts it and fires its start.
        AnimationState::Pending
    } else {
        AnimationState::Running
    };
    let started_at = if playing {
        now - into
    } else {
        animation.started_at
    };
    let unchanged = iteration(animation) == current
        && animation.current_direction == direction
        && animation.state == state
        && (started_at - animation.started_at).abs() < 1e-9;
    if unchanged {
        return false;
    }
    match &mut animation.iteration_state {
        KeyframesIterationState::Finite(c, _) | KeyframesIterationState::Infinite(c) => {
            *c = current
        }
    }
    animation.current_direction = direction;
    animation.state = state;
    animation.started_at = started_at;
    true
}

/// The entry of the element an animation set belongs to.
pub(in crate::stylo) fn set_entry<'a>(
    nodes: &'a [Option<Box<Entry>>],
    key: &AnimationSetKey,
) -> Option<&'a Entry> {
    nodes.get(key.node.0 - 1).and_then(|e| e.as_deref())
}

fn ticking(state: &AnimationState) -> bool {
    matches!(state, AnimationState::Pending | AnimationState::Running)
}

/// Whether a style was computed for the set's element (or pseudo-element) and it isn't
/// `display: none`. The traversal clears the styles of a `display: none` element's
/// descendants.
fn rendered(entry: &Entry, key: &AnimationSetKey) -> bool {
    let Some(data) = entry.el.as_deref().and_then(|sty| sty.element_data()) else {
        return false;
    };
    let Some(primary) = data.styles.get_primary() else {
        return false;
    };
    if primary.get_box().display.is_none() {
        return false;
    }
    match &key.pseudo_element {
        None => true,
        Some(pseudo) => data
            .styles
            .pseudos
            .get(pseudo)
            .is_some_and(|style| !style.get_box().display.is_none()),
    }
}

impl StyleEngine {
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
    pub(super) fn animating_layout(&self) -> bool {
        let sets = self.animations.sets.read();
        sets.values().any(|set| {
            set.animations.iter().any(|a| ticking(&a.state))
                || set.transitions.iter().any(|t| {
                    ticking(&t.state)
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
        self.needs_ticks || !self.next_frame_events.is_empty()
    }

    /// Whether a style change may start a transition or animation: some stylesheet or
    /// inline style mentions them, or one runs.
    pub fn may_animate(&self) -> bool {
        self.animating
            || self.sheet_capabilities & crate::document::link_mirror::SHEET_CAP_MAY_ANIMATE != 0
            || self.inline_may_animate
    }

    /// The animation and transition events found since the last call.
    #[cfg(test)]
    pub fn take_animation_events(&mut self) -> Vec<AnimationEvent> {
        std::mem::take(&mut self.animation_events)
    }

    /// One animation frame: restyles at the current time and returns the events due in
    /// it, as Chromium's "update animations and send events" step finds them before the
    /// frame's callbacks: the last frame's restyle's, then those that style reads and
    /// script found since, then those of this frame's timeline step. The transitions and
    /// animations that this frame's restyle starts or cancels are Chromium's style
    /// update after the callbacks: their events wait for the next frame.
    pub fn tick_frame(&mut self, store: &mut DocumentStore) -> Vec<AnimationEvent> {
        let mut due = std::mem::take(&mut self.next_frame_events);
        due.append(&mut self.animation_events);
        self.frame_events = Some(Vec::new());
        self.flush(store, 0.0);
        if let Some(mut stepped) = self.frame_events.take() {
            due.append(&mut stepped);
        }
        self.next_frame_events.append(&mut self.animation_events);
        due
    }

    /// Whether the last frame's restyle found events due in the next frame.
    pub fn has_next_frame_events(&self) -> bool {
        !self.next_frame_events.is_empty()
    }

    pub fn drop_next_frame_events(&mut self) {
        self.next_frame_events.clear();
    }

    /// Advances the running animations and transitions to `now` before a traversal, as
    /// Servo's script thread does: starts the ones whose delay ended, iterates and
    /// ends keyframe animations, finishes transitions, and marks their elements for
    /// restyling so the traversal applies their values at `now`. When the timeline
    /// hasn't moved since the last tick, nothing has changed, and only the sets of
    /// elements that left the document go.
    pub(super) fn tick_animations(&mut self, store: &DocumentStore) {
        let now = self.now;
        let moved = now != self.ticked_at;
        self.ticked_at = now;
        let mut animated = Vec::new();
        let mut events = Vec::new();
        let mut sets = self.animations.sets.write();
        for (key, set) in sets.iter_mut() {
            let entry = set_entry(&self.nodes, key).filter(|entry| is_connected(store, entry.id));
            let Some(entry) = entry else {
                // The element left the document: it is never restyled to cancel them.
                set.animations.clear();
                set.transitions.clear();
                continue;
            };
            // Paused and ended animations hold their values while time passes.
            if !moved || !set.needs_animation_ticks() {
                continue;
            }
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
                let was_pending = animation.state == AnimationState::Pending;
                if was_pending && animation.started_at <= now {
                    animation.state = AnimationState::Running;
                    self.marks.start(key, &animation.name);
                    event(
                        AnimationEventKind::AnimationStart,
                        animation.name.to_string(),
                        start_elapsed(animation),
                        animation.started_at,
                    );
                }
                if animation.state != AnimationState::Running {
                    continue;
                }
                let completed = completed_iterations(animation, now);
                iterate(animation, completed);
                if animation.has_ended(now) {
                    // Into the after phase: only `animationend`, even when iterations
                    // passed since the last tick.
                    let started_at = animation.started_at;
                    let end = first_iteration_start(animation) + active_duration(animation);
                    hold_at_end(animation);
                    self.marks.end(key, &animation.name, started_at);
                    event(
                        AnimationEventKind::AnimationEnd,
                        animation.name.to_string(),
                        active_duration(animation),
                        end,
                    );
                } else if completed >= 1.0 && !was_pending {
                    event(
                        AnimationEventKind::AnimationIteration,
                        animation.name.to_string(),
                        iteration(animation) * animation.duration,
                        animation.started_at,
                    );
                }
            }
            for transition in set.transitions.iter_mut() {
                if transition.state == AnimationState::Pending && transition.start_time <= now {
                    transition.state = AnimationState::Running;
                    event(
                        AnimationEventKind::TransitionStart,
                        transition_name(transition),
                        transition_start_elapsed(transition),
                        transition.start_time,
                    );
                }
                if transition.state == AnimationState::Running && transition.has_ended(now) {
                    transition.state = AnimationState::Finished;
                    event(
                        AnimationEventKind::TransitionEnd,
                        transition_name(transition),
                        transition.property_animation.duration,
                        transition.start_time + transition.property_animation.duration,
                    );
                }
            }
            animated.push(entry.id);
        }
        drop(sets);
        // By time, then in composite order: transitions before animations, as Chromium
        // sorts a frame's events.
        let animation_first = |event: &AnimationEvent| {
            !matches!(
                event.kind,
                AnimationEventKind::TransitionRun
                    | AnimationEventKind::TransitionStart
                    | AnimationEventKind::TransitionEnd
                    | AnimationEventKind::TransitionCancel
            )
        };
        events.sort_by(|(a_at, a), (b_at, b)| {
            a_at.total_cmp(b_at)
                .then(animation_first(a).cmp(&animation_first(b)))
                .then(a.target.index().cmp(&b.target.index()))
        });
        self.animation_events
            .extend(events.into_iter().map(|(_, event)| event));
        for id in animated {
            self.restyle_self(store, id);
        }
    }

    /// After a traversal: reports the transitions and animations it started
    /// (`transitionrun`, and `transitionstart` when they have no delay, as Chromium
    /// fires both in one frame) and the ones it canceled, then drops finished and
    /// canceled ones.
    pub(super) fn settle_animations(&mut self) {
        let now = self.now;
        let mut events = Vec::new();
        let pending_events = &mut self.animation_events;
        let mut stepped = self.frame_events.as_mut();
        let deferred = &mut self.next_frame_events;
        let marks = &mut self.marks;
        let mut sets = self.animations.sets.write();
        for (key, set) in sets.iter_mut() {
            let Some(entry) = set_entry(&self.nodes, key) else {
                continue;
            };
            let target = entry.id;
            // Only sets the traversal created, updated or canceled have something to
            // settle; most hold animations that just ran on.
            let touched = set
                .animations
                .iter()
                .any(|a| a.is_new || a.state == AnimationState::Canceled)
                || set
                    .transitions
                    .iter()
                    .any(|t| t.is_new || t.state == AnimationState::Canceled);
            if !touched {
                continue;
            }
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
                if transition.state == AnimationState::Canceled {
                    let elapsed = transition_cancel_elapsed(transition, now);
                    event(
                        AnimationEventKind::TransitionCancel,
                        transition_name(transition),
                        elapsed,
                    );
                } else if transition.is_new {
                    let elapsed = transition_start_elapsed(transition);
                    let name = transition_name(transition);
                    self.listed_transitions.forget(key, &name);
                    event(AnimationEventKind::TransitionRun, name, elapsed);
                    if transition.state == AnimationState::Pending && transition.start_time <= now {
                        transition.state = AnimationState::Running;
                        event(
                            AnimationEventKind::TransitionStart,
                            transition_name(transition),
                            elapsed,
                        );
                    }
                }
                transition.is_new = false;
            }
            for animation in set.animations.iter_mut() {
                let mark = marks.get(key, &animation.name);
                let started = mark.is_some();
                let ended = mark.and_then(|mark| mark.ended);
                if animation.state == AnimationState::Canceled {
                    // An ended animation leaves silently (from the after phase).
                    if ended.is_some() {
                        continue;
                    }
                    let pseudo = &key.pseudo_element;
                    let pending = [
                        Some(&mut *pending_events),
                        stepped.as_deref_mut(),
                        Some(&mut *deferred),
                    ];
                    if take_queued_start(pending, target, pseudo, &animation.name) {
                        continue;
                    }
                    event(
                        AnimationEventKind::AnimationCancel,
                        animation.name.to_string(),
                        cancel_elapsed(animation, now),
                    );
                    continue;
                }
                if let Some(started_at) = ended {
                    // An update of the element's animations rebuilt it from its style,
                    // which unpauses it: hold it at its end again.
                    if !matches!(animation.state, AnimationState::Paused(_)) {
                        animation.started_at = started_at;
                        hold_at_end(animation);
                    }
                } else if animation.is_new && !started {
                    let active = match animation.state {
                        AnimationState::Pending => animation.started_at <= now,
                        // Created paused: in its active phase unless still in its delay.
                        AnimationState::Paused(progress) => progress >= 0.0,
                        _ => false,
                    };
                    if active {
                        if animation.state == AnimationState::Pending {
                            animation.state = AnimationState::Running;
                        }
                        marks.start(key, &animation.name);
                        event(
                            AnimationEventKind::AnimationStart,
                            animation.name.to_string(),
                            start_elapsed(animation),
                        );
                    }
                }
                animation.is_new = false;
            }
            set.clear_canceled_animations();
            if let Some(set_marks) = marks.0.get_mut(key) {
                set_marks.retain(|mark| set.animations.iter().any(|a| a.name == mark.name));
            }
        }
        let mut finished = Vec::new();
        sets.retain(|key, set| {
            let keep = !set.is_empty();
            if !keep {
                finished.push(key.node);
                marks.0.remove(key);
            }
            keep
        });
        // A set can also leave without passing through here: the second pass restyles
        // an element that became display: none after `settle_first_pass` emptied its set, and
        // Stylo drops the empty set. Its ended marks must go with it, or the animation
        // Stylo starts when the element shows again would be held at its end.
        marks
            .0
            .retain(|key, set_marks| !set_marks.is_empty() && sets.contains_key(key));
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

    /// After a traversal's first pass, the changes to animations whose values that pass
    /// already applied, so that the second pass restyles their elements (returns
    /// whether it must run):
    ///
    /// - The animations and transitions of elements that aren't rendered are canceled,
    ///   as Servo does for nodes that leave the fragment tree. Their cancel events
    ///   follow in `settle_animations`.
    /// - Stylo cancels an animation that leaves `animation-name` after the cascade gave
    ///   the element its value, and doesn't recascade.
    /// - Animations created past their end (by a negative delay longer than their
    ///   active duration) start and end at once, as in Chromium. Stylo gives a pending
    ///   animation its end keyframe there, which is right only when it fills forwards.
    pub(super) fn settle_first_pass(&mut self, store: &DocumentStore) -> bool {
        let now = self.now;
        let mut restyle = Vec::new();
        let mut sets = self.animations.sets.write();
        for (key, set) in sets.iter_mut() {
            let Some(entry) = set_entry(&self.nodes, key) else {
                continue;
            };
            if !rendered(entry, key) {
                if !set.is_empty() {
                    cancel_unrendered(set, &self.marks, key);
                    // Inside a display: none subtree the element has no style to fix.
                    if entry
                        .el
                        .as_deref()
                        .is_some_and(|sty| sty.element_data().is_some())
                    {
                        restyle.push(entry.id);
                    }
                }
                continue;
            }
            if set
                .animations
                .iter()
                .any(|a| a.state == AnimationState::Canceled)
            {
                restyle.push(entry.id);
            }
            for animation in set.animations.iter_mut() {
                if !animation.is_new
                    || animation.state != AnimationState::Pending
                    || animation.started_at > now
                {
                    continue;
                }
                let remaining = iterations(animation) - iteration(animation);
                let progress = (now - animation.started_at) / animation.duration;
                if remaining > 1.0 || progress < remaining {
                    continue;
                }
                let started = self.marks.get(key, &animation.name).is_some();
                let mut event = |kind, elapsed| {
                    self.animation_events.push(AnimationEvent {
                        kind,
                        target: entry.id,
                        name: animation.name.to_string(),
                        elapsed,
                        pseudo: key.pseudo_element,
                    })
                };
                if !started {
                    event(AnimationEventKind::AnimationStart, start_elapsed(animation));
                }
                event(AnimationEventKind::AnimationEnd, active_duration(animation));
                self.marks.start(key, &animation.name);
                self.marks.end(key, &animation.name, animation.started_at);
                hold_at_end(animation);
                animation.is_new = false;
                if !fills_forwards(animation) {
                    restyle.push(entry.id);
                }
            }
        }
        drop(sets);
        restyle.dedup();
        for &id in &restyle {
            self.restyle_self(store, id);
        }
        !restyle.is_empty()
    }

    /// Whether a CSS animation ended and is held at its end (see the module comment).
    pub(in crate::stylo) fn animation_ended(&self, key: &AnimationSetKey, name: &Atom) -> bool {
        self.marks.ended(key, name).is_some()
    }

    /// Ends a CSS animation for `finish()`: its last iteration, held at its end.
    /// Returns whether its start had been delivered, false when `finish()` jumped over
    /// its delay. The caller checked that it is finite and hasn't ended.
    pub(in crate::stylo) fn finish_css_animation(
        marks: &mut AnimationMarks,
        key: &AnimationSetKey,
        animation: &mut Animation,
    ) -> bool {
        let started = marks.get(key, &animation.name).is_some();
        finish(animation);
        marks.end(key, &animation.name, animation.started_at);
        started
    }
}

/// Cancels the animations and transitions of an element that isn't rendered. The ones
/// Stylo just created, and ended ones, go silently, as Chromium never creates or keeps
/// them for an element without a box.
fn cancel_unrendered(set: &mut ElementAnimationSet, marks: &AnimationMarks, key: &AnimationSetKey) {
    set.animations.retain(|animation| {
        let mark = marks.get(key, &animation.name);
        let ended = mark.is_some_and(|mark| mark.ended.is_some());
        !(ended || animation.is_new && mark.is_none())
    });
    set.transitions.retain(|transition| !transition.is_new);
    set.cancel_all_animations();
}

/// Whether an ended animation still applies its end values.
pub(in crate::stylo) fn fills_forwards(animation: &Animation) -> bool {
    matches!(animation.fill_mode, FillMode::Forwards | FillMode::Both)
}

#[cfg(test)]
mod tests {
    use crate::stylo::{CssAnimationControl, CssAnimationState, StyleEngine};
    use crate::{parse_html_document, DocumentStore, NodeId};

    const KEYFRAMES: &str = "@keyframes w { from { width: 0px } to { width: 100px } } \
                             @keyframes h { from { height: 0px } to { height: 100px } } \
                             div { width: 40px; height: 40px }";

    struct Doc {
        store: DocumentStore,
        engine: StyleEngine,
    }

    impl Doc {
        fn new(html: &str, css: &str) -> Self {
            let mut doc = Doc {
                store: parse_html_document(html).unwrap(),
                engine: StyleEngine::new(1024, 768),
            };
            doc.engine
                .set_author_sheets(vec![format!("{KEYFRAMES} {css}")]);
            doc.flush();
            doc
        }

        fn id(&self, name: &str) -> NodeId {
            self.store
                .element_by_id(self.store.document_node(), name)
                .unwrap()
                .unwrap()
        }

        fn flush(&mut self) {
            self.engine.flush(&mut self.store, 0.0);
        }

        fn at(&mut self, seconds: f64) {
            self.engine.set_time(seconds);
            self.flush();
        }

        fn set(&mut self, id: &str, attribute: &str, value: &str) {
            let id = self.id(id);
            self.store.set_attribute(id, attribute, value).unwrap();
            self.flush();
        }

        fn value(&self, id: &str, property: &str) -> String {
            self.engine
                .value(&self.store, self.id(id), property)
                .unwrap()
        }

        /// The events since the last call, as `type:name:elapsed`.
        fn events(&mut self) -> Vec<String> {
            self.engine
                .take_animation_events()
                .into_iter()
                .map(|e| format!("{}:{}:{}", e.kind.event_type(), e.name, e.elapsed))
                .collect()
        }
    }

    #[test]
    fn typed_custom_transition_reverses_from_the_sampled_value() {
        let mut doc = Doc::new(
            "<div id=a><span id=b></span></div>",
            r#"@property --x { syntax: "<number>"; inherits: true; initial-value: 0 }
               #a { --x: var(--target, 0); --plain: 0; transition: --x 2s linear, --plain 2s linear }
               #a.go { --target: 100; --plain: 100 }
               #b { width: calc(var(--x) * 1px) }"#,
        );
        doc.set("a", "class", "go");
        assert_eq!(
            doc.events(),
            ["transitionrun:--x:0", "transitionstart:--x:0"]
        );
        assert_eq!(doc.value("a", "--plain"), "100");
        doc.at(0.5);
        assert_eq!(doc.value("a", "--x"), "25");
        assert_eq!(doc.value("b", "width"), "25px");
        doc.set("a", "class", "");
        assert_eq!(
            doc.events(),
            [
                "transitioncancel:--x:0.5",
                "transitionrun:--x:0",
                "transitionstart:--x:0"
            ]
        );
        doc.at(0.75);
        assert_eq!(doc.value("a", "--x"), "12.5");
        doc.at(1.0);
        assert_eq!(doc.value("a", "--x"), "0");
        assert_eq!(doc.events(), ["transitionend:--x:0.5"]);
    }

    #[test]
    fn non_interpolable_registered_values_jump_without_events() {
        let mut doc = Doc::new(
            "<div id=a></div>",
            r#"@property --x { syntax: "<number> | <color>"; inherits: false; initial-value: 0 }
               #a { transition: --x 1s }
               #a.go { --x: red }"#,
        );
        doc.set("a", "class", "go");
        assert_eq!(doc.value("a", "--x"), "rgb(255, 0, 0)");
        assert!(doc.events().is_empty());
    }

    #[test]
    fn an_ended_animation_keeps_its_fill_across_restyles() {
        let mut doc = Doc::new(
            "<div id=a></div>",
            "#a.go { animation: w 1s linear forwards } #a.x { color: red }",
        );
        doc.set("a", "class", "go");
        doc.at(2.0);
        assert_eq!(doc.events(), ["animationstart:w:0", "animationend:w:1"]);
        assert_eq!(doc.value("a", "width"), "100px");
        // The element's own restyle keeps the fill (Stylo drops finished animations).
        doc.set("a", "class", "go x");
        assert_eq!(doc.value("a", "width"), "100px");
        doc.set("a", "style", "height: 5px");
        doc.at(3.0);
        assert_eq!(doc.value("a", "width"), "100px");
        let listed = doc.engine.css_animations(&doc.store, |_| true);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].state, CssAnimationState::Finished);
        assert!(!doc.engine.animating());
        // Removing it from animation-name drops it without an animationcancel.
        doc.set("a", "class", "x");
        assert_eq!(doc.value("a", "width"), "40px");
        assert!(doc.events().is_empty());
        assert!(doc.engine.css_animations(&doc.store, |_| true).is_empty());
    }

    #[test]
    fn an_ended_animation_without_fill_is_listed_on_request_and_not_restarted() {
        let mut doc = Doc::new(
            "<div id=a></div>",
            // A new name goes first: Stylo starts no name after one it already has
            // (docs/design/stylo-servo-gaps.md).
            "#a.go { animation: w 1s linear } #a.two { animation: h 1s linear, w 1s linear }",
        );
        doc.set("a", "class", "go");
        doc.at(2.0);
        assert_eq!(doc.events(), ["animationstart:w:0", "animationend:w:1"]);
        assert_eq!(doc.value("a", "width"), "40px");
        // Not in effect, so listed only on request: the runtime cancels an object it
        // holds when the name or display: none drops the animation.
        assert!(doc.engine.css_animations(&doc.store, |_| false).is_empty());
        let a = doc.id("a");
        assert!(doc
            .engine
            .css_animations(&doc.store, |id| id != a)
            .is_empty());
        let listed = doc.engine.css_animations(&doc.store, |id| id == a);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].state, CssAnimationState::Finished);
        // A new animation-name list keeps the ended animation as it is.
        doc.set("a", "class", "two");
        assert_eq!(doc.events(), ["animationstart:h:0"]);
        assert_eq!(doc.value("a", "width"), "40px");
        assert_eq!(doc.value("a", "height"), "0px");
        doc.at(3.5);
        assert_eq!(doc.events(), ["animationend:h:1"]);
    }

    #[test]
    fn changed_keyframes_reach_animations() {
        let mut doc = Doc::new(
            "<div id=a></div><div id=b></div><div id=c></div>",
            "#a { animation: w 2s linear } #b { animation: later 1s linear } \
             #c { animation: h 1s linear forwards }",
        );
        assert_eq!(doc.events(), ["animationstart:w:0", "animationstart:h:0"]);
        doc.at(1.0);
        assert_eq!(doc.events(), ["animationend:h:1"]);
        assert_eq!(doc.value("a", "width"), "50px");
        // Keyframes added later start the animation that names them, and changed ones
        // apply to the running animation. The ended one keeps its end.
        doc.engine.set_author_sheets(vec![
            format!(
                "{KEYFRAMES} #a {{ animation: w 2s linear }} #b {{ animation: later 1s linear }} \
                 #c {{ animation: h 1s linear forwards }}"
            )
            .replace("to { width: 100px }", "to { width: 200px }"),
            "@keyframes later { to { height: 10px } }".to_owned(),
        ]);
        doc.flush();
        assert_eq!(doc.value("a", "width"), "100px");
        assert_eq!(doc.value("c", "height"), "100px");
        assert_eq!(doc.events(), ["animationstart:later:0"]);
        doc.at(2.5);
        assert_eq!(doc.events(), ["animationend:w:2", "animationend:later:1"]);
    }

    #[test]
    fn starting_style_only_supplies_a_missing_before_change_style() {
        let mut doc = Doc::new(
            "<div id=a></div><div id=b></div><div id=c></div><div id=d></div>",
            "div { opacity: 1; transition: opacity 1s linear } \
             @starting-style { #a { opacity: .25 } #b { opacity: .5 } \
                #c { opacity: 0; display: none } } \
             #b { opacity: 1 } #a.dim { opacity: 0 }",
        );
        // Lower source order loses on b. A hidden starting style on c and
        // the absence of a starting style on d must not start transitions.
        assert_eq!(doc.value("a", "opacity"), "0.25");
        for id in ["b", "c", "d"] {
            assert_eq!(doc.value(id, "opacity"), "1");
        }
        assert_eq!(
            doc.events(),
            ["transitionrun:opacity:0", "transitionstart:opacity:0"]
        );
        doc.at(0.5);
        assert_eq!(doc.value("a", "opacity"), "0.625");
        doc.at(1.0);
        assert_eq!(doc.events(), ["transitionend:opacity:1"]);
        // A subsequent visible change must start from 1, not .25.
        doc.set("a", "class", "dim");
        assert_eq!(doc.value("a", "opacity"), "1");
        doc.at(1.5);
        assert_eq!(doc.value("a", "opacity"), "0.5");
    }

    #[test]
    fn starting_style_compares_blockified_legend_displays() {
        let mut doc = Doc::new(
            "<legend id=a></legend><legend id=b></legend><legend id=c></legend><div id=d></div>",
            r#"legend, div { transition: display 1s step-end allow-discrete, opacity 1s linear }
               #b { display: inline-flex }
               @starting-style {
                   #a { display: inline; opacity: 0 }
                   #b { display: flex }
                   #c { display: inline-grid }
                   #d { display: inline }
               }"#,
        );
        assert_eq!(doc.value("a", "display"), "block");
        assert_eq!(doc.value("a", "opacity"), "0");
        assert_eq!(doc.value("c", "display"), "grid");
        assert_eq!(doc.value("d", "display"), "inline");
        assert_eq!(
            doc.events()
                .iter()
                .filter(|e| e.starts_with("transitionrun:display:"))
                .count(),
            2
        );
        doc.at(0.5);
        assert_eq!(doc.value("a", "opacity"), "0.5");
    }

    #[test]
    fn starting_style_cascades_on_each_reveal_and_propagates_to_children() {
        let mut doc = Doc::new(
            "<section id=p class=hide><div id=a><span id=b></span></div></section>",
            ".hide { display: none } #p { --start: red } \
             #a { color: blue; transition: color 1s linear; @starting-style { color: var(--start) } }",
        );
        assert!(doc.events().is_empty());
        for time in [0.0, 1.0] {
            doc.set("p", "class", "");
            assert_eq!(doc.value("a", "color"), "rgb(255, 0, 0)");
            assert_eq!(doc.value("b", "color"), "rgb(255, 0, 0)");
            assert_eq!(
                doc.events(),
                ["transitionrun:color:0", "transitionstart:color:0"]
            );
            doc.at(time + 1.0);
            assert_eq!(doc.value("b", "color"), "rgb(0, 0, 255)");
            assert_eq!(doc.events(), ["transitionend:color:1"]);
            doc.set("p", "class", "hide");
        }
    }

    #[test]
    fn display_none_cancels_animations_and_transitions() {
        let mut doc = Doc::new(
            "<section id=p><div id=a></div><div id=t></div></section><div id=n></div>",
            "#a { animation: w 1s linear } #t { opacity: 1; transition: opacity 1s linear } \
             #t.on { opacity: 0 } .hide { display: none } \
             #n.go { display: none; animation: w 1s linear }",
        );
        doc.set("t", "class", "on");
        assert_eq!(
            doc.events(),
            [
                "animationstart:w:0",
                "transitionrun:opacity:0",
                "transitionstart:opacity:0"
            ]
        );
        // An element that is display: none from the start runs no animation.
        doc.set("n", "class", "go");
        assert!(doc.events().is_empty());
        assert!(doc
            .engine
            .css_animations(&doc.store, |_| true)
            .iter()
            .all(|item| item.target != doc.id("n")));
        // An ancestor becoming display: none cancels them.
        doc.engine.set_time(0.25);
        doc.set("p", "class", "hide");
        assert_eq!(
            doc.events(),
            ["animationcancel:w:0.25", "transitioncancel:opacity:0.25"]
        );
        assert!(!doc.engine.animating());
        // Shown again, the animation starts over.
        doc.engine.set_time(0.5);
        doc.set("p", "class", "");
        assert_eq!(doc.events(), ["animationstart:w:0"]);
        doc.at(1.0);
        assert_eq!(doc.value("a", "width"), "50px");
        // The element itself becoming display: none.
        doc.set("a", "class", "hide");
        assert_eq!(doc.events(), ["animationcancel:w:0.5"]);
    }

    #[test]
    fn display_none_drops_ended_animations_so_they_restart() {
        let mut doc = Doc::new(
            "<section id=p><div id=a></div><div id=f></div></section>",
            "#a { animation: w 1s linear } #f { animation: h 1s linear forwards } \
             .hide { display: none }",
        );
        doc.at(2.0);
        assert_eq!(
            doc.events(),
            [
                "animationstart:w:0",
                "animationstart:h:0",
                "animationend:w:1",
                "animationend:h:1"
            ]
        );
        assert_eq!(doc.engine.css_animations(&doc.store, |_| true).len(), 2);
        let run = |doc: &mut Doc, name: &str| {
            let listed = doc.engine.css_animations(&doc.store, |_| true);
            listed
                .iter()
                .find(|item| item.name == name)
                .unwrap()
                .transition_id
        };
        let first = run(&mut doc, "h");
        assert_ne!(first, 0);
        // Hiding the element itself drops its ended animation silently; shown again,
        // it starts over (Chromium).
        doc.set("f", "class", "hide");
        assert!(doc.events().is_empty());
        let listed = doc.engine.css_animations(&doc.store, |_| true);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "w");
        doc.set("f", "class", "");
        assert_eq!(doc.events(), ["animationstart:h:0"]);
        assert_eq!(doc.value("f", "height"), "0px");
        // A new run, which the runtime gives a new object.
        let second = run(&mut doc, "h");
        assert!(second != 0 && second != first);
        // The old run no longer reaches it: script's calls on the old object fail.
        let f = doc.id("f");
        assert!(!doc.engine.is_css_animation_run(f, None, "h", first));
        assert!(doc.engine.is_css_animation_run(f, None, "h", second));
        assert!(doc.engine.is_css_animation_run(f, None, "h", 0));
        // The runtime finds the old run gone, so its held object goes idle.
        assert_eq!(
            doc.engine.gone_css_animation_runs(vec![first, second]),
            [first]
        );
        doc.at(4.0);
        assert_eq!(doc.events(), ["animationend:h:1"]);
        // So does hiding an ancestor, for both.
        doc.set("p", "class", "hide");
        assert!(doc.events().is_empty());
        assert!(doc.engine.css_animations(&doc.store, |_| true).is_empty());
        doc.set("p", "class", "");
        assert_eq!(doc.events(), ["animationstart:w:0", "animationstart:h:0"]);
        assert_eq!(doc.engine.css_animations(&doc.store, |_| true).len(), 2);
        assert_eq!(doc.value("a", "width"), "0px");
    }

    #[test]
    fn display_none_host_restarts_pseudo_animations() {
        let mut doc = Doc::new(
            "<section id=p><div id=a></div></section>",
            "#a::before { content: 'x'; display: block; animation: h 1s linear forwards } \
             #a::after { content: 'y'; display: block; animation: w 1s linear } \
             .hide { display: none } .hide.red { color: red }",
        );
        doc.at(2.0);
        assert_eq!(
            doc.events(),
            [
                "animationstart:h:0",
                "animationstart:w:0",
                "animationend:h:1",
                "animationend:w:1"
            ]
        );
        // Hiding the host drops the ended animations of its pseudo-elements, and a
        // restyle while it stays hidden starts none.
        doc.set("a", "class", "hide");
        doc.set("a", "class", "hide red");
        assert!(doc.events().is_empty());
        assert!(doc.engine.css_animations(&doc.store, |_| true).is_empty());
        // Shown again, both start over, as in Chromium: Stylo kept the pseudo-elements'
        // styles while the host was hidden, so they looked unchanged.
        doc.set("a", "class", "");
        assert_eq!(doc.events(), ["animationstart:h:0", "animationstart:w:0"]);
        assert_eq!(doc.engine.css_animations(&doc.store, |_| true).len(), 2);
        let a = doc.id("a");
        let value = |pseudo, property| doc.engine.pseudo_value(&doc.store, a, pseudo, property);
        assert_eq!(value("::before", "height").unwrap(), "0px");
        assert_eq!(value("::after", "width").unwrap(), "0px");
        // Running ones are canceled and start over too.
        doc.at(2.5);
        doc.set("a", "class", "hide");
        assert_eq!(
            doc.events(),
            ["animationcancel:h:0.5", "animationcancel:w:0.5"]
        );
        doc.set("a", "class", "");
        assert_eq!(doc.events(), ["animationstart:h:0", "animationstart:w:0"]);
    }

    #[test]
    fn events_have_their_elapsed_times() {
        let mut doc = Doc::new(
            "<div id=a></div><div id=b></div><div id=t></div>",
            "#a.go { animation: w 1s linear -0.25s 3 } #b.go { animation: w 1s linear -5s } \
             #t { opacity: 1; transition: opacity 1s linear -0.25s } #t.on { opacity: 0 }",
        );
        doc.set("a", "class", "go");
        doc.set("b", "class", "go");
        doc.set("t", "class", "on");
        // Created past its end, the second starts and ends at once.
        assert_eq!(
            doc.events(),
            [
                "animationstart:w:0.25",
                "animationstart:w:1",
                "animationend:w:1",
                "transitionrun:opacity:0.25",
                "transitionstart:opacity:0.25"
            ]
        );
        assert_eq!(doc.value("b", "width"), "40px");
        doc.at(0.75);
        assert_eq!(doc.events(), ["transitionend:opacity:1"]);
        // Canceled while running: its active time.
        doc.set("a", "class", "");
        assert_eq!(doc.events(), ["animationcancel:w:1"]);
    }

    #[test]
    fn an_animation_created_paused_starts_once() {
        let mut doc = Doc::new(
            "<div id=a></div>",
            "#a.go { animation: w 1s linear paused } #a.go.run { animation-play-state: running }",
        );
        doc.set("a", "class", "go");
        assert_eq!(doc.events(), ["animationstart:w:0"]);
        doc.at(1.0);
        doc.set("a", "class", "go run");
        doc.at(1.5);
        assert_eq!(doc.value("a", "width"), "50px");
        doc.set("a", "class", "go");
        doc.set("a", "class", "go run");
        doc.at(2.5);
        assert_eq!(doc.events(), ["animationend:w:1"]);
    }

    #[test]
    fn a_gap_of_several_iterations_lands_in_the_right_one() {
        let mut doc = Doc::new(
            "<div id=a></div>",
            "#a.go { animation: w 1s linear infinite alternate }",
        );
        doc.set("a", "class", "go");
        doc.events();
        // 5.25 s: the sixth iteration, which runs in reverse.
        doc.at(5.25);
        assert_eq!(doc.value("a", "width"), "75px");
        assert_eq!(doc.events(), ["animationiteration:w:5"]);
        doc.at(6.5);
        assert_eq!(doc.value("a", "width"), "50px");
    }

    #[test]
    fn time_that_did_not_move_fires_and_changes_nothing() {
        let mut doc = Doc::new(
            "<div id=a></div><div id=b></div>",
            "#a { animation: w 1s linear infinite } #b.x { color: red }",
        );
        doc.at(0.25);
        doc.events();
        for class in ["x", "", "x"] {
            doc.set("b", "class", class);
            assert_eq!(doc.value("a", "width"), "25px");
        }
        assert!(doc.events().is_empty());
    }

    #[test]
    fn script_timing_holds_and_moves_animations_and_transitions() {
        let mut doc = Doc::new(
            "<div id=a></div><div id=b></div>",
            "#a.go { animation: w 1s linear 2 alternate } \
             #b { transition: height 1s linear } #b.go { height: 100px }",
        );
        doc.set("a", "class", "go");
        doc.set("b", "class", "go");
        doc.at(0.25);
        doc.events();
        let (a, b) = (doc.id("a"), doc.id("b"));
        // Paused at 0.25 while time passes, then sought into the alternate iteration.
        assert!(doc
            .engine
            .hold_css_animation(&doc.store, a, None, None, "w", 0.25, 0.25, 0.0));
        doc.at(0.5);
        assert_eq!(doc.value("a", "width"), "25px");
        assert!(doc
            .engine
            .hold_css_animation(&doc.store, a, None, None, "w", 1.25, 0.5, 0.0));
        doc.flush();
        assert_eq!(doc.value("a", "width"), "75px");
        // At twice the speed from 1.5: the end at 2 comes at 0.75, with its event.
        assert!(doc
            .engine
            .hold_css_animation(&doc.store, a, None, None, "w", 1.5, 0.5, 2.0));
        doc.at(0.6);
        assert_eq!(doc.value("a", "width"), "30px");
        doc.at(0.8);
        assert_eq!(doc.events(), ["animationend:w:2"]);
        assert_eq!(doc.value("a", "width"), "40px");
        // The transition, known by its creation time, is held halfway, then runs on.
        let created = doc.engine.css_animations(&doc.store, |_| true)[0].created;
        assert!(!doc.engine.hold_css_animation(
            &doc.store,
            b,
            None,
            Some(9.0),
            "height",
            0.5,
            0.8,
            0.0
        ));
        assert!(doc.engine.hold_css_animation(
            &doc.store,
            b,
            None,
            Some(created),
            "height",
            0.5,
            0.8,
            0.0
        ));
        doc.at(1.5);
        // From 40px.
        assert_eq!(doc.value("b", "height"), "70px");
        // It still lists with the creation time script knows it by.
        let listed = doc.engine.css_animations(&doc.store, |_| true);
        assert_eq!(listed[0].created, created);
        assert_eq!(listed[0].state, CssAnimationState::Paused(0.5));
        assert!(doc.engine.hold_css_animation(
            &doc.store,
            b,
            None,
            Some(created),
            "height",
            0.5,
            1.5,
            1.0
        ));
        doc.at(1.75);
        assert_eq!(doc.value("b", "height"), "85px");
        doc.at(2.25);
        assert_eq!(doc.events(), ["transitionend:height:1"]);
        assert_eq!(doc.value("b", "height"), "100px");
    }

    #[test]
    fn finish_ends_at_the_last_iteration_with_its_fill() {
        let mut doc = Doc::new(
            "<div id=a></div><div id=b></div><div id=c></div>",
            "#a.go { animation: w 1s linear forwards } \
             #b.go { animation: w 1s linear 3 alternate both } \
             #c.go { animation: w 1s linear 2s forwards }",
        );
        for id in ["a", "b", "c"] {
            doc.set(id, "class", "go");
        }
        doc.events();
        doc.at(0.25);
        for id in ["a", "b", "c"] {
            let target = doc.id(id);
            assert!(doc.engine.control_css_animation(
                &doc.store,
                target,
                None,
                None,
                "w",
                CssAnimationControl::Finish
            ));
        }
        doc.flush();
        assert_eq!(doc.value("a", "width"), "100px");
        // The third iteration runs forwards again.
        assert_eq!(doc.value("b", "width"), "100px");
        assert_eq!(doc.value("c", "width"), "100px");
        assert_eq!(
            doc.events(),
            [
                "animationend:w:1",
                "animationend:w:3",
                "animationstart:w:0",
                "animationend:w:1"
            ]
        );
        // Finished: finish() again does nothing, and a restyle keeps the fill.
        let a = doc.id("a");
        assert!(doc.engine.control_css_animation(
            &doc.store,
            a,
            None,
            None,
            "w",
            CssAnimationControl::Finish
        ));
        doc.set("a", "style", "color: red");
        assert_eq!(doc.value("a", "width"), "100px");
        assert!(doc.events().is_empty());
    }

    #[test]
    fn a_viewport_change_keeps_animations_and_transitions() {
        let mut doc = Doc::new(
            "<div id=a></div><div id=t></div>",
            "#a { animation: w 1s linear } #t { opacity: 1; transition: opacity 1s linear } \
             #t.on { opacity: 0 } @media (max-width: 800px) { #a { height: 7px } }",
        );
        doc.set("t", "class", "on");
        doc.events();
        doc.engine.set_time(0.25);
        let store = &doc.store;
        doc.engine.set_viewport(store, 800, 600);
        doc.flush();
        assert_eq!(doc.value("a", "height"), "7px");
        assert_eq!(doc.value("a", "width"), "25px");
        assert_eq!(doc.value("t", "opacity"), "0.75");
        assert!(doc.events().is_empty());
        doc.at(1.5);
        // At one time, transitions' events come first, as in Chromium.
        assert_eq!(
            doc.events(),
            ["transitionend:opacity:1", "animationend:w:1"]
        );
    }
}
