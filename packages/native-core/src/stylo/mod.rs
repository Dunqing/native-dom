//! getComputedStyle computed by Stylo over the native `DocumentStore`.
//!
//! The runtime pushes the document's author stylesheets as text and asks for one
//! property at a time. Before answering, `flush` syncs a side table of per-element
//! style state with the store (attributes, element state, children), records Stylo
//! snapshots for what changed so Stylo's invalidation can compute restyle hints, and
//! runs Stylo's sequential traversal.

mod carried;
mod css_animations;
pub mod declarations;
pub(crate) mod device;
mod dir;
mod dom;
mod effects;
mod engine;
pub(crate) mod forms;
mod hints;
mod layout_changes;
mod media;
mod profile;
mod serialize;
pub mod sheets;
mod state;
mod traversal;
mod validity;
mod verify;

#[cfg(test)]
mod fuzz_tests;
#[cfg(test)]
mod tests;

pub use css_animations::{CssAnimationControl, CssAnimationState};

pub use effects::ActiveEffect;
pub use engine::StyleEngine;
pub use layout_changes::LayoutChanges;
#[cfg(test)]
pub use media::set_prefers_reduced_motion;
pub use media::{
    media_matches, media_text, page_color_scheme_is_dark, set_media_settings, MediaDevice,
};
pub(crate) use state::ParsedInlineStyles;

use crate::{DocumentStore, ElementNamespace, NodeId};
use device::NoPainters;
use html5ever::{ns, Namespace};
use profile::init_prefs;
use selectors::matching::QuirksMode;
use serialize::{property_names, serialize_property};
use state::focus_within_set;
use style::selector_parser::PseudoElement;
use style::servo_arc::Arc;
use style::stylesheets::Stylesheet;
use traversal::RecalcStyle;

/// Tables, internal table boxes and non-atomic inlines cannot provide size
/// containment, either to layout or to descendants resolving container units.
pub(crate) fn supports_size_containment(display: &style::values::specified::Display) -> bool {
    use style::values::specified::box_::DisplayInside;
    !display.is_inline_flow()
        && matches!(
            display.inside(),
            DisplayInside::Flow
                | DisplayInside::FlowRoot
                | DisplayInside::Flex
                | DisplayInside::Grid
                | DisplayInside::GridLanes
        )
}

struct Synced {
    added: Vec<NodeId>,
    /// An attribute that descendants' styles or states read changed (lang, dir,
    /// contenteditable, a table's cellpadding, border or rules).
    affects_descendants: bool,
    /// The element's directionality, as `:dir()` reads it, may have changed with
    /// its own and its descendants' (a `dir` attribute, an `<input>`'s `type`).
    direction_changed: bool,
}

/// Whether `id` is in the document, counting shadow trees whose host is.
#[inline]
fn is_connected(store: &DocumentStore, id: NodeId) -> bool {
    let document = store.document_node();
    let mut current = Some(id);
    while let Some(c) = current {
        if c == document {
            return true;
        }
        current = store
            .node(c)
            .ok()
            .and_then(|n| n.parent)
            .or_else(|| store.shadow_host_of(c));
    }
    false
}

/// The URL data every sheet and declaration block parses with, made once per thread.
use declarations::url_data;

/// The document's quirks mode for selector matching and CSS parsing. The store records
/// only full quirks mode; limited quirks mode changes neither.
pub(crate) fn quirks_mode(store: &DocumentStore) -> QuirksMode {
    if store.quirks_mode {
        QuirksMode::Quirks
    } else {
        QuirksMode::NoQuirks
    }
}

/// A CSS animation or transition event, for the runtime to fire at `target` (or its
/// `pseudo` element).
#[derive(Clone, Debug, PartialEq)]
pub struct AnimationEvent {
    pub kind: AnimationEventKind,
    pub target: NodeId,
    /// The animation's name, or the transition's property.
    pub name: String,
    /// The event's `elapsedTime`, in seconds.
    pub elapsed: f64,
    pub pseudo: Option<style::selector_parser::PseudoElement>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AnimationEventKind {
    AnimationStart,
    AnimationIteration,
    AnimationEnd,
    AnimationCancel,
    TransitionRun,
    TransitionStart,
    TransitionEnd,
    TransitionCancel,
}

impl AnimationEventKind {
    /// The DOM event type.
    pub fn event_type(self) -> &'static str {
        match self {
            Self::AnimationStart => "animationstart",
            Self::AnimationIteration => "animationiteration",
            Self::AnimationEnd => "animationend",
            Self::AnimationCancel => "animationcancel",
            Self::TransitionRun => "transitionrun",
            Self::TransitionStart => "transitionstart",
            Self::TransitionEnd => "transitionend",
            Self::TransitionCancel => "transitioncancel",
        }
    }
}

/// A CSSOM sheet as the engine cascades it.
pub type SheetHandle = std::rc::Rc<sheets::SheetState>;

/// An author CSSOM sheet the engine cascades: its segments and generation as of the
/// last build.
struct EngineSheet {
    state: SheetHandle,
    segments: Vec<Arc<Stylesheet>>,
    seen: u64,
    seen_declarations: u64,
}

impl EngineSheet {
    fn of(state: SheetHandle) -> Self {
        let segments = state.segments.borrow().clone();
        Self {
            segments,
            seen: state.generation.get(),
            seen_declarations: state.declarations.get(),
            state,
        }
    }
}

pub fn sheet_handle(sheet: &sheets::CssomSheet) -> SheetHandle {
    sheet.state().clone()
}

#[inline]
fn namespace(ns: ElementNamespace) -> Namespace {
    match ns {
        ElementNamespace::Html => ns!(html),
        ElementNamespace::Svg => ns!(svg),
        ElementNamespace::MathMl => ns!(mathml),
        ElementNamespace::Other => ns!(),
    }
}

/// Rewrites what Stylo's Servo build drops into what it keeps: SVG `pointer-events`
/// keywords (`carry_pointer_events`), the carried Gecko-only properties (`carried`)
/// and `:dir()` (`dir`). `uncarry_unsupported` reverses it for serialization.
pub(super) fn carry_unsupported(css: &str) -> std::borrow::Cow<'_, str> {
    with_dir_carried(css, |css| carried::carry(css, false))
}

/// `carry` applied to `css` after its `:dir()` pseudo-classes are carried (`dir`).
fn with_dir_carried(
    css: &str,
    carry: impl for<'a> Fn(&'a str) -> std::borrow::Cow<'a, str>,
) -> std::borrow::Cow<'_, str> {
    match dir::carry(css) {
        std::borrow::Cow::Borrowed(css) => carry(css),
        std::borrow::Cow::Owned(dir) => std::borrow::Cow::Owned(carry(&dir).into_owned()),
    }
}

/// `carry_unsupported` for a bare supports condition (`CSS.supports(condition)`), whose
/// declarations are conditions wherever they start.
pub(super) fn carry_unsupported_condition(css: &str) -> std::borrow::Cow<'_, str> {
    with_dir_carried(css, |css| carried::carry(css, true))
}

/// Serialized CSS with the carriers `carry_unsupported` adds turned back into the
/// declarations they carry.
pub(super) fn uncarry_unsupported(css: String) -> String {
    dir::uncarry(carried::uncarry(css))
}

/// A selector list's text with its `:dir()` pseudo-classes carried (see `dir`).
pub(super) fn carry_selectors(css: &str) -> std::borrow::Cow<'_, str> {
    dir::carry(css)
}

/// Serialized selectors with the `:dir()` carriers turned back.
pub(super) fn uncarry_selectors(css: String) -> String {
    dir::uncarry(css)
}

/// The custom property that carries each `pointer-events` keyword; see
/// `carry_pointer_events`.
pub(super) const POINTER_EVENTS_CARRIER: &str = "--_nd-pointer-events";

/// Whether `value` is a CSS-wide keyword (ASCII case-insensitive).
pub(super) fn is_css_wide_keyword(value: &str) -> bool {
    ["inherit", "initial", "unset", "revert", "revert-layer"]
        .iter()
        .any(|keyword| value.eq_ignore_ascii_case(keyword))
}

/// Whether `keyword` (lowercase) is one of the SVG `pointer-events` keywords that
/// Chromium accepts on any element and Stylo's Servo build doesn't parse.
pub(super) fn is_svg_pointer_events_keyword(keyword: &str) -> bool {
    matches!(
        keyword,
        "visiblepainted"
            | "visiblefill"
            | "visiblestroke"
            | "visible"
            | "painted"
            | "fill"
            | "stroke"
            | "all"
            | "bounding-box"
    )
}

/// Stylo built for Servo parses only `auto` and `none` for `pointer-events`, and drops
/// declarations of the SVG keywords (`all`, `visiblePainted`, ...) that Chromium accepts
/// on any element. Rewrites a declaration of `value` so Stylo sees `auto` for those (how
/// Chromium hit-tests them on HTML elements) and carries the keyword in a custom
/// property, which cascades and inherits as `pointer-events` does and is what
/// getComputedStyle reports. `auto` and the CSS-wide keywords set the carrier too, so
/// they override an inherited SVG keyword; `none` needs none, since readers take Stylo's
/// `none` over the carrier. In a supports condition the keyword holds, as in Chromium: it
/// becomes a condition on the carrier, which `carried::uncarry` turns back. `None` keeps
/// the declaration as it is.
pub(in crate::stylo) fn carry_pointer_events(
    value: &str,
    important: &str,
    context: carried::Context,
) -> Option<String> {
    const NAME: &str = "pointer-events";
    let keyword = value.to_ascii_lowercase();
    let svg = is_svg_pointer_events_keyword(&keyword);
    if context == carried::Context::Supports {
        // Stylo answers for `auto`, `none` and the CSS-wide keywords itself.
        return svg.then(|| format!("{POINTER_EVENTS_CARRIER}: {value}"));
    }
    let stylo_value = if svg {
        "auto"
    } else if keyword == "auto" || is_css_wide_keyword(&keyword) {
        value
    } else {
        // `none`, or a value Stylo rejects (as Chromium does), or `var()`.
        return None;
    };
    Some(format!(
        "{NAME}: {stylo_value}{important}; {POINTER_EVENTS_CARRIER}: {keyword}{important}"
    ))
}

/// The pseudo-element getComputedStyle's `pseudoElt` names, or `None` when it names none
/// (the declaration is then empty). Parsed as CSS, as Chromium does: escapes count,
/// names are ASCII case-insensitive, and nothing may follow the name, not even
/// whitespace. One colon is enough only for the legacy pseudo-elements. The runtime
/// handles an argument that doesn't start with a colon (Chromium's legacy names
/// without one, `chromiumPseudoEltWithoutColon`), passing the rest on unchanged.
pub(crate) fn pseudo_element(text: &str) -> Option<PseudoElement> {
    use cssparser::Token;
    let mut parser = cssparser::Parser::new(text);
    if !matches!(parser.next_including_whitespace(), Ok(Token::Colon)) {
        return None;
    }
    let mut double = false;
    let name = loop {
        match parser.next_including_whitespace() {
            Ok(Token::Colon) if !double => double = true,
            Ok(Token::Ident(name)) => break name.to_ascii_lowercase(),
            _ => return None,
        }
    };
    if parser.next_including_whitespace().is_ok() {
        return None;
    }
    let legacy = matches!(
        name.as_str(),
        "before" | "after" | "first-line" | "first-letter"
    );
    if !double && !legacy {
        return None;
    }
    Some(match name.as_str() {
        "before" => PseudoElement::Before,
        "after" => PseudoElement::After,
        "first-line" => PseudoElement::FirstLine,
        "first-letter" => PseudoElement::FirstLetter,
        "selection" => PseudoElement::Selection,
        "marker" => PseudoElement::Marker,
        "placeholder" => PseudoElement::Placeholder,
        "backdrop" => PseudoElement::Backdrop,
        "file-selector-button" => PseudoElement::FileSelectorButton,
        "details-content" => PseudoElement::DetailsContent,
        _ => return None,
    })
}
