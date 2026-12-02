//! The document timeline: CSS animations and transitions, Web Animations ticks and
//! their events.

use crate::stylo::{is_connected, AnimationEvent, AnimationEventKind, StyleEngine};
use crate::DocumentStore;
use std::sync::atomic::Ordering;
use style::animation::{AnimationState, KeyframesIterationState};
use style::invalidation::element::restyle_hints::RestyleHint;
use style::properties::{LonghandId, PropertyDeclarationId};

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
    pub(super) fn tick_animations(&mut self, store: &DocumentStore) {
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
    pub(super) fn settle_animations(&mut self) {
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
}
