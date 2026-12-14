//! Style: queued sheets, computed values, animations and `CSS.supports`.

use napi::bindgen_prelude::Result;
use napi_derive::napi;

use crate::napi_helpers::{decode_node_id, encode_node_id, NodeIdBuffer, StrArg};
use crate::stylo;
use style::selector_parser::PseudoElement;

use super::cssom::StyloStyleSheet;
use super::document::NativeDocument;

/// How many of the latest timeline times `stylo_ms` reads back exactly.
const STYLO_TIMES_KEPT: usize = 16;

/// A timeline time in seconds, as native-core keeps it, in milliseconds: the runtime's
/// own milliseconds when `stylo_set_animation_time` set it lately, since `ms / 1000 *
/// 1000` isn't always `ms` (an animation created at `ms` would read a hold time of
/// 2e-13 ms, not 0), else the product.
fn stylo_ms(times: &std::collections::VecDeque<(f64, f64)>, seconds: f64) -> f64 {
    times
        .iter()
        .rev()
        .find(|(kept, _)| *kept == seconds)
        .map_or(seconds * 1000.0, |(_, ms)| *ms)
}

/// `CSS.supports(conditionText)` and `CSS.supports(property, value)`, as Stylo's
/// `@supports` evaluates them.
#[napi]
pub fn stylo_supports(condition_or_property: String, value: Option<String>) -> bool {
    stylo::declarations::supports(&condition_or_property, value.as_deref())
}

/// The serialization of an SVG length attribute's math function (`calc(10px + 5px)` as
/// `calc(15px)`), as Chromium's `SVGLength.valueAsString` reports it; `null` when `text`
/// isn't a length, a percentage or a number.
#[napi]
pub fn stylo_serialize_svg_length(text: String) -> Option<String> {
    stylo::declarations::serialize_svg_length(&text)
}

#[napi]
impl NativeDocument {
    /// Queues a CSSOM sheet for the next `stylo_apply_sheets` or
    /// `stylo_apply_shadow_sheets`.
    #[napi]
    pub fn stylo_queue_sheet(&mut self, sheet: &StyloStyleSheet) {
        self.stylo_queued_sheets
            .push(stylo::sheet_handle(&sheet.inner));
    }

    /// Makes the document's author stylesheets its first `keep` current ones followed by
    /// the queued sheets.
    #[napi]
    pub fn stylo_apply_sheets(&mut self, width: u32, height: u32, keep: u32) {
        let sheets = std::mem::take(&mut self.stylo_queued_sheets);
        let (may_animate, caps) = {
            let engine = self.stylo_engine(width, height);
            engine.set_author_stylesheets(sheets, keep as usize);
            (engine.may_animate(), engine.sheet_capabilities())
        };
        if may_animate {
            self.store.note_may_animate();
        }
        self.store
            .set_sheet_capabilities(caps | crate::document::link_mirror::SHEET_CAP_SYNCED);
    }

    /// Makes the queued sheets the stylesheets of shadow root `root_id`.
    #[napi]
    pub fn stylo_apply_shadow_sheets(&mut self, root_id: i64) -> Result<()> {
        let root = decode_node_id(root_id)?;
        let sheets = std::mem::take(&mut self.stylo_queued_sheets);
        let mut may_animate = false;
        if let Some(engine) = self.stylo.as_mut() {
            engine.set_shadow_stylesheets(root, sheets);
            may_animate = engine.may_animate();
        }
        if may_animate {
            self.store.note_may_animate();
        }
        Ok(())
    }

    /// A value that changes whenever an attribute of a sheet owner (style, link, base or
    /// meta element) changes.
    #[napi]
    pub fn stylo_sheet_owner_attributes(&self) -> f64 {
        self.store.sheet_owner_attributes() as f64
    }

    /// The trees (the document or shadow roots, by node id) whose sheet owners changed
    /// since the last call; empty when none did.
    #[napi]
    pub fn stylo_sheet_owner_changes(&mut self) -> Vec<f64> {
        self.store
            .sheet_owner_changes()
            .into_iter()
            .map(|root| encode_node_id(root) as f64)
            .collect()
    }

    /// Sets the document timeline's time, in milliseconds, that CSS animations and
    /// transitions run on. The next computed-style read or animation tick applies it.
    #[napi]
    pub fn stylo_set_animation_time(&mut self, time: f64) {
        let seconds = time / 1000.0;
        if seconds > self.stylo_time || self.stylo_times_ms.is_empty() {
            if self.stylo_times_ms.len() == STYLO_TIMES_KEPT {
                self.stylo_times_ms.pop_front();
            }
            self.stylo_times_ms.push_back((seconds, time));
        }
        self.stylo_time = self.stylo_time.max(seconds);
        if let Some(engine) = self.stylo.as_mut() {
            engine.set_time(self.stylo_time);
        }
    }

    /// One animation frame: restyles for the current animation time and returns the CSS
    /// animation and transition events due in it, as `[type, element id, animation name
    /// or property, elapsed seconds, pseudo-element, ...]`. The events of what its
    /// restyle started or canceled are due in the next frame; when nothing `observed`
    /// this frame's, they go (no listener can see them, and a later one mustn't).
    #[napi]
    pub fn stylo_tick_animations(&mut self, observed: bool) -> Vec<String> {
        let Some(engine) = self.stylo.as_mut() else {
            return Vec::new();
        };
        let due = engine.tick_frame(&mut self.store);
        if !observed {
            engine.drop_next_frame_events();
        }
        let mut out = Vec::new();
        for event in due {
            out.push(event.kind.event_type().to_owned());
            out.push(encode_node_id(event.target).to_string());
            out.push(event.name);
            // Stylo times are f32: print the f32 so 0.2 stays 0.2.
            out.push((event.elapsed as f32).to_string());
            out.push(
                event
                    .pseudo
                    .map(|pseudo| cssparser::ToCss::to_css_string(&pseudo))
                    .unwrap_or_default(),
            );
        }
        out
    }

    /// Registers Web Animations effect `id`: its easing, its composite operation, and
    /// its keyframes as `[computed offset, easing, composite, declarations, ...]`.
    /// Returns false when the easing does not parse.
    #[napi]
    pub fn stylo_set_web_effect(
        &mut self,
        id: u32,
        easing: String,
        composite: String,
        keyframes: Vec<String>,
    ) -> bool {
        let Some(engine) = self.stylo.as_mut() else {
            return false;
        };
        let mut fields = keyframes.into_iter();
        let mut keyframes = Vec::with_capacity(fields.len() / 4);
        while let (Some(offset), Some(easing), Some(composite), Some(declarations)) =
            (fields.next(), fields.next(), fields.next(), fields.next())
        {
            keyframes.push((
                offset.parse().unwrap_or(0.0),
                easing,
                composite,
                declarations,
            ));
        }
        engine.set_web_effect(id, &easing, &composite, keyframes)
    }

    /// Sets the Web Animations effects in effect, in composite order, as the first
    /// `length` numbers of `effects`: `[element id, effect id, directed progress, before
    /// phase (0 or 1), pseudo-element (0 none, 1 ::before, 2 ::after, 3 ::marker), ...]`,
    /// forgetting the registered effects not among them. The runtime reuses one
    /// `Float64Array` for them, so a sync allocates no array. Returns 0 when nothing
    /// changed, 1 when something did, and 2 when an effect is not registered (nothing
    /// changes then).
    #[napi]
    pub fn stylo_set_web_animations(
        &mut self,
        #[napi(ts_arg_type = "Float64Array")] mut effects: NodeIdBuffer,
        length: u32,
    ) -> Result<u32> {
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(0);
        };
        let effects = effects.slots(0, length)?;
        let mut active = Vec::with_capacity(effects.len() / 5);
        for e in effects.as_chunks::<5>().0 {
            active.push(stylo::ActiveEffect {
                target: decode_node_id(e[0] as i64)?,
                effect: e[1] as u32,
                progress: e[2],
                before: e[3] != 0.0,
                pseudo: match e[4] as u32 {
                    1 => Some(PseudoElement::Before),
                    2 => Some(PseudoElement::After),
                    3 => Some(PseudoElement::Marker),
                    _ => None,
                },
            });
        }
        Ok(engine.set_web_animations(active))
    }

    /// The values Web Animations effect `effect` gives `element_id`, composited over the
    /// effects below it, as declarations, after a flush (`Animation.commitStyles()`).
    /// `null` when the element is not in the styled document tree.
    #[napi]
    pub fn stylo_web_effect_values(
        &mut self,
        element_id: i64,
        effect: u32,
        version: f64,
    ) -> Result<Option<String>> {
        let id = decode_node_id(element_id)?;
        let Some((engine, _)) = self.flushed_stylo(version) else {
            return Ok(None);
        };
        Ok(Some(engine.web_effect_values(id, effect)))
    }

    /// Whether CSS animations or transitions are running or waiting to start.
    #[napi]
    pub fn stylo_animating(&self) -> bool {
        self.stylo.as_ref().is_some_and(|engine| engine.animating())
    }

    /// Whether the last animation frame's restyle found events due in the next frame.
    #[napi]
    pub fn stylo_has_next_frame_events(&self) -> bool {
        self.stylo
            .as_ref()
            .is_some_and(|engine| engine.has_next_frame_events())
    }

    /// Whether animation frames are needed to fire CSS animation or transition events.
    #[napi]
    pub fn stylo_needs_animation_ticks(&self) -> bool {
        self.stylo
            .as_ref()
            .is_some_and(|engine| engine.needs_ticks())
    }

    /// Whether a style change may start a CSS animation or transition.
    #[napi]
    pub fn stylo_may_animate(&self) -> bool {
        self.stylo
            .as_ref()
            .is_some_and(|engine| engine.may_animate())
    }

    /// Restyles for the current animation time and lists the CSS animations and
    /// transitions of connected elements, as `[kind ("animation" or "transition"),
    /// element id, pseudo-element, name or property, creation time, delay, duration,
    /// iterations ("Infinity" for infinite), direction, fill, state ("running",
    /// "paused" or "finished"), paused local time, ...]`, times in milliseconds. Their
    /// events wait for the next `styloTickAnimations()`.
    #[napi]
    pub fn stylo_css_animations(&mut self) -> Vec<String> {
        let times = self.stylo_times_ms.clone();
        let Some((engine, store)) = self.flushed_stylo(0.0) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for item in engine.css_animations(store) {
            let (state, paused) = match item.state {
                stylo::CssAnimationState::Running => ("running", 0.0),
                stylo::CssAnimationState::Paused(time) => ("paused", time),
                stylo::CssAnimationState::Finished => ("finished", 0.0),
            };
            out.push(
                if item.transition {
                    "transition"
                } else {
                    "animation"
                }
                .to_owned(),
            );
            out.push(encode_node_id(item.target).to_string());
            out.push(
                item.pseudo
                    .map(|pseudo| cssparser::ToCss::to_css_string(&pseudo))
                    .unwrap_or_default(),
            );
            out.push(item.name);
            out.push(stylo_ms(&times, item.created).to_string());
            // Stylo keeps delays and durations as f32: go through the f32's shortest
            // form, so 0.1 s reads 100 ms.
            for time in [item.delay, item.duration] {
                let seconds: f64 = (time as f32).to_string().parse().unwrap_or(time);
                out.push((seconds * 1000.0).to_string());
            }
            out.push(if item.iterations.is_infinite() {
                "Infinity".to_owned()
            } else {
                item.iterations.to_string()
            });
            out.push(item.direction);
            out.push(item.fill);
            out.push(state.to_owned());
            out.push((paused * 1000.0).to_string());
        }
        out
    }

    /// Finishes (`finish` true) or cancels a CSS animation of `element_id` (by name)
    /// or a transition (by property and creation time in milliseconds), as
    /// `Animation.finish()` and `cancel()` do. Returns false when there is none.
    #[napi]
    pub fn stylo_control_css_animation(
        &mut self,
        element_id: i64,
        pseudo: String,
        transition: bool,
        name: String,
        created: f64,
        finish: bool,
    ) -> Result<bool> {
        let target = decode_node_id(element_id)?;
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(false);
        };
        let Some(pseudo) = optional_pseudo_element(&pseudo) else {
            return Ok(false);
        };
        let control = if finish {
            stylo::CssAnimationControl::Finish
        } else {
            stylo::CssAnimationControl::Cancel
        };
        Ok(engine.control_css_animation(
            &self.store,
            target,
            pseudo,
            transition.then_some(created / 1000.0),
            &name,
            control,
        ))
    }

    /// Holds a CSS animation of `element_id` (by name) or a transition (by property and
    /// creation time in milliseconds) at local time `local` at timeline time `at`
    /// (milliseconds), moving at `rate` from there, as script's `pause()`, `play()`,
    /// `reverse()`, seeks and playback rates set it. Returns false when there is none.
    #[napi]
    #[allow(clippy::too_many_arguments)]
    pub fn stylo_hold_css_animation(
        &mut self,
        element_id: i64,
        pseudo: String,
        transition: bool,
        name: String,
        created: f64,
        local: f64,
        at: f64,
        rate: f64,
    ) -> Result<bool> {
        let target = decode_node_id(element_id)?;
        let Some(engine) = self.stylo.as_mut() else {
            return Ok(false);
        };
        let Some(pseudo) = optional_pseudo_element(&pseudo) else {
            return Ok(false);
        };
        Ok(engine.hold_css_animation(
            &self.store,
            target,
            pseudo,
            transition.then_some(created / 1000.0),
            &name,
            local / 1000.0,
            at / 1000.0,
            rate,
        ))
    }

    /// Spike: the computed value of `property` on `element_id`, computed by Stylo after
    /// syncing with the store unless `version` was synced already. `null` means the
    /// element is not in the styled document tree, so the runtime falls back.
    #[napi]
    pub fn stylo_computed_value(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] property: StrArg,
        version: f64,
        #[napi(ts_arg_type = "string | undefined | null")] pseudo: Option<StrArg>,
    ) -> Result<Option<String>> {
        let id = decode_node_id(element_id)?;
        let Some((engine, store)) = self.flushed_stylo(version) else {
            return Ok(None);
        };
        Ok(match pseudo.as_deref() {
            Some(pseudo) => engine.pseudo_value(store, id, pseudo, &property),
            None => engine.value(store, id, &property),
        })
    }

    /// getComputedStyle's `transform` with percentages resolved against a `width` by
    /// `height` layout box (see `StyleEngine::transform_value`). `null` as for
    /// [`Self::stylo_computed_value`].
    #[napi]
    pub fn stylo_transform(
        &mut self,
        element_id: i64,
        version: f64,
        width: f64,
        height: f64,
    ) -> Result<Option<String>> {
        let id = decode_node_id(element_id)?;
        let Some((engine, store)) = self.flushed_stylo(version) else {
            return Ok(None);
        };
        Ok(engine.transform_value(store, id, width as f32, height as f32))
    }

    /// An SVG length attribute's value in CSS pixels, resolved against the computed style
    /// of `element_id` (see `StyleEngine::resolve_length`), percentages against `basis`.
    /// `null` when the element isn't in the styled tree or `text` isn't a length.
    #[napi]
    pub fn stylo_resolve_length(
        &mut self,
        element_id: i64,
        version: f64,
        #[napi(ts_arg_type = "string")] text: StrArg,
        basis: f64,
    ) -> Result<Option<f64>> {
        let id = decode_node_id(element_id)?;
        let Some((engine, store)) = self.flushed_stylo(version) else {
            return Ok(None);
        };
        Ok(engine
            .resolve_length(store, id, &text, basis as f32)
            .map(f64::from))
    }

    /// [`Self::stylo_computed_value`] for several properties in one call: `properties`
    /// is their names separated by spaces, and the values come back in that order,
    /// separated by NUL (which CSS input never keeps: parsing replaces it with U+FFFD).
    /// One string costs less to return than an array of them.
    #[napi]
    pub fn stylo_computed_values(
        &mut self,
        element_id: i64,
        #[napi(ts_arg_type = "string")] properties: StrArg,
        version: f64,
        #[napi(ts_arg_type = "string | undefined | null")] pseudo: Option<StrArg>,
    ) -> Result<Option<String>> {
        let id = decode_node_id(element_id)?;
        let Some((engine, store)) = self.flushed_stylo(version) else {
            return Ok(None);
        };
        let mut values = String::new();
        for (index, property) in properties.split(' ').enumerate() {
            let value = match pseudo.as_deref() {
                Some(pseudo) => engine.pseudo_value(store, id, pseudo, property),
                None => engine.value(store, id, property),
            };
            let Some(value) = value else {
                return Ok(None);
            };
            if index > 0 {
                values.push('\0');
            }
            values.push_str(&value);
        }
        Ok(Some(values))
    }

    /// checkVisibility()'s style checks, walking the flat tree natively (see
    /// `StyleEngine::check_visibility`). `flags`: 1 checks display (no layout boxes), 2
    /// opacity, 4 visibility.
    #[napi]
    pub fn stylo_check_visibility(
        &mut self,
        element_id: i64,
        version: f64,
        flags: u32,
    ) -> Result<bool> {
        let id = decode_node_id(element_id)?;
        let Some((engine, store)) = self.flushed_stylo(version) else {
            return Ok(true);
        };
        Ok(engine.check_visibility(store, id, flags & 1 != 0, flags & 2 != 0, flags & 4 != 0))
    }

    /// Whether the element's box contains absolutely positioned boxes without being
    /// positioned (see `StyleEngine::contains_absolutes`), for offsetParent.
    #[napi]
    pub fn stylo_contains_absolutes(&mut self, element_id: i64, version: f64) -> Result<bool> {
        let id = decode_node_id(element_id)?;
        let Some((engine, store)) = self.flushed_stylo(version) else {
            return Ok(false);
        };
        Ok(engine.contains_absolutes(store, id))
    }

    /// Spike: every longhand of `element_id` as `[name, value, ...]`.
    #[napi]
    pub fn stylo_computed_all(
        &mut self,
        element_id: i64,
        version: f64,
        pseudo: Option<String>,
    ) -> Result<Option<Vec<String>>> {
        let id = decode_node_id(element_id)?;
        let Some((engine, store)) = self.flushed_stylo(version) else {
            return Ok(None);
        };
        Ok(match pseudo.as_deref() {
            Some(pseudo) => engine.pseudo_all_values(store, id, pseudo),
            None => engine.all_values(store, id),
        })
    }

    /// Spike: `[flushes, sync ms, traversal ms, restyles, slot assignments]`.
    #[napi]
    pub fn stylo_stats(&self) -> Vec<f64> {
        self.stylo.as_ref().map_or_else(Vec::new, |e| {
            vec![
                e.stats.flushes as f64,
                e.stats.sync_ns as f64 / 1e6,
                e.stats.traverse_ns as f64 / 1e6,
                e.stats.restyles as f64,
                e.stats.slot_assignments as f64,
            ]
        })
    }
}

impl NativeDocument {
    /// The style engine after a flush at `version`, with the store it styles; `None`
    /// before the engine is created.
    fn flushed_stylo(
        &mut self,
        version: f64,
    ) -> Option<(&mut stylo::StyleEngine, &crate::DocumentStore)> {
        let engine = self.stylo.as_mut()?;
        engine.flush(&mut self.store, version);
        Some((engine, &self.store))
    }

    /// The document's style engine for a `width` x `height` viewport. A new one starts
    /// at the timeline's time, and a viewport change keeps it, with its animations.
    pub(super) fn stylo_engine(&mut self, width: u32, height: u32) -> &mut stylo::StyleEngine {
        let store = &self.store;
        let time = self.stylo_time;
        let engine = self.stylo.get_or_insert_with(|| {
            let mut engine = Box::new(stylo::StyleEngine::new(width, height));
            engine.set_page_color_scheme(store, store.page_color_scheme_dark);
            engine.set_time(time);
            engine
        });
        engine.set_viewport(store, width, height);
        engine
    }
}

/// Sets the device settings the media features Stylo's Servo build lacks follow, for
/// the stylesheets parsed after it on this thread: a sum of 1 for
/// `prefers-reduced-motion: reduce`, 2 for `prefers-color-scheme: dark` and 4 for
/// `forced-colors: active`.
#[napi]
pub fn stylo_set_media_settings(settings: u32) {
    stylo::set_media_settings(settings as u8);
}

/// A media query list as Chromium serializes it (`MediaQueryList.media`).
#[napi]
pub fn stylo_media_text(text: String) -> String {
    stylo::media_text(&text)
}

/// Whether a media query list matches a window's device: its viewport, its media type
/// (`print`, else `screen`) and its settings (as for `styloSetMediaSettings`).
#[napi]
pub fn stylo_media_matches(
    text: String,
    width: u32,
    height: u32,
    print: bool,
    settings: u32,
) -> bool {
    stylo::media_matches(
        &text,
        stylo::MediaDevice {
            width,
            height,
            print,
            settings: settings as u8,
        },
    )
}

/// A pseudo-element argument: `Some(None)` for the empty string (the element itself),
/// `None` when it doesn't parse.
fn optional_pseudo_element(text: &str) -> Option<Option<PseudoElement>> {
    if text.is_empty() {
        Some(None)
    } else {
        stylo::pseudo_element(text).map(Some)
    }
}
