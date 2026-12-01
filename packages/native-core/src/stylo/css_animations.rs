//! CSS animations and transitions as Web Animations objects: the runtime's
//! `getAnimations()` lists them as `CSSAnimation` and `CSSTransition`, and their
//! `finish()` and `cancel()` reach the animations Stylo runs. See
//! docs/design/stylo-servo-gaps.md, "Web Animations".

use style::animation::{AnimationSetKey, AnimationState, KeyframesIterationState};
use style::dom::OpaqueNode;
use style::invalidation::element::restyle_hints::RestyleHint;
use style::properties::longhands::animation_direction::computed_value::single_value::T as AnimationDirection;
use style::selector_parser::PseudoElement;
use style_traits::ToCss;

use super::{is_connected, AnimationEvent, AnimationEventKind, StyleEngine};
use crate::{DocumentStore, NodeId};

/// A CSS animation or transition on a connected element. Times are in seconds.
#[derive(Clone, Debug, PartialEq)]
pub struct CssAnimationInfo {
    pub target: NodeId,
    pub pseudo: Option<PseudoElement>,
    /// A transition rather than an animation.
    pub transition: bool,
    /// The animation's name or the transition's property.
    pub name: String,
    /// When it was created on the timeline: its start time before the delay. A
    /// transition's never changes, which identifies it among the transitions of the
    /// same property.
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

/// What script asked of a CSS animation or transition.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CssAnimationControl {
    Finish,
    Cancel,
}

fn direction_name(direction: AnimationDirection) -> String {
    direction.to_css_string()
}

impl StyleEngine {
    /// The CSS animations and transitions of connected elements and their
    /// pseudo-elements, as of the last flush. Canceled ones are left out.
    pub fn css_animations(&self, store: &DocumentStore) -> Vec<CssAnimationInfo> {
        let sets = self.animations.sets.read();
        let mut out = Vec::new();
        for (key, set) in sets.iter() {
            let Some(target) = self
                .nodes
                .get(key.node.0 - 1)
                .and_then(|e| e.as_deref())
                .map(|entry| entry.id)
                .filter(|id| is_connected(store, *id))
            else {
                continue;
            };
            for transition in &set.transitions {
                let state = match transition.state {
                    AnimationState::Canceled => continue,
                    AnimationState::Finished => CssAnimationState::Finished,
                    _ => CssAnimationState::Running,
                };
                out.push(CssAnimationInfo {
                    target,
                    pseudo: key.pseudo_element,
                    transition: true,
                    name: transition
                        .property_animation
                        .property_id()
                        .name()
                        .into_owned(),
                    created: transition.start_time - transition.delay,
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
                let state = match animation.state {
                    AnimationState::Canceled => continue,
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
                    name: animation.name.to_string(),
                    // `started_at` is the start of the current iteration, after the delay.
                    created: animation.started_at - current * animation.duration - animation.delay,
                    delay: animation.delay,
                    duration: animation.duration,
                    iterations,
                    direction: direction_name(animation.direction),
                    fill: animation.fill_mode.to_css_string(),
                    state,
                });
            }
        }
        out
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
                        if found.state == AnimationState::Finished {
                            return true;
                        }
                        let KeyframesIterationState::Finite(_, max) = found.iteration_state else {
                            return false;
                        };
                        found.iteration_state = KeyframesIterationState::Finite(max, max);
                        found.state = AnimationState::Finished;
                        event = Some((AnimationEventKind::AnimationEnd, max * found.duration));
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
        if let Some(sty) = self
            .nodes
            .get(target.index())
            .and_then(|e| e.as_deref())
            .and_then(|e| e.el.as_deref())
        {
            if let Some(mut data) = sty.element_data_mut() {
                data.hint.insert(RestyleHint::RESTYLE_SELF);
            }
        }
        self.mark_ancestors_dirty(store, target);
        self.time_dirty = true;
        true
    }
}
