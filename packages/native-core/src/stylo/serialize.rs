//! getComputedStyle serialization: the property list, resolved values and shorthands.

use crate::stylo::forms;
use crate::stylo::profile::chromium::{
    chromium_font_shorthand, chromium_number, chromium_transform, patch_chromium,
};
use crate::stylo::POINTER_EVENTS_CARRIER;
use crate::{DocumentStore, NodeId};
use style::properties::{
    ComputedValues, NonCustomPropertyId, PropertyDeclaration, PropertyDeclarationId, PropertyId,
    ShorthandId,
};
use style::values::resolved;
use style_traits::CssStringWriter;

pub(super) fn property_names() -> &'static [&'static str] {
    static NAMES: std::sync::OnceLock<Vec<&'static str>> = std::sync::OnceLock::new();
    NAMES.get_or_init(|| {
        let mut names: Vec<&'static str> = NonCustomPropertyId::iter()
            .filter_map(|id| id.as_longhand())
            .map(|longhand| longhand.name())
            .filter(|name| PropertyId::parse_enabled_for_all_content(name).is_ok())
            // Chromium 158 doesn't list these two among the computed style's properties.
            // The profile is fixed per process, so the cached list holds.
            .filter(|name| !(super::profile::is_chromium() && matches!(*name, "page" | "size")))
            .collect();
        names.sort_unstable();
        names
    })
}

/// getComputedStyle's `overflow` (or a longhand of it) for an HTML textarea, or `None`
/// for another element or property. Chromium's style adjuster computes a textarea's
/// `visible` as `auto` on each axis, and Stylo's Servo build has no such adjustment.
/// Layout makes the same adjustment itself (`layout/replaced.rs`). Firefox has no such
/// adjustment (its UA sheet gives textareas no overflow), so the Firefox profile reports
/// the computed value.
pub(super) fn textarea_overflow(
    store: &DocumentStore,
    id: NodeId,
    styles: &ComputedValues,
    property: &str,
) -> Option<String> {
    use style::computed_values::overflow_x::T as Overflow;
    if !matches!(
        property,
        "overflow" | "overflow-x" | "overflow-y" | "overflow-inline" | "overflow-block"
    ) || !super::profile::is_chromium()
        || !forms::is(store, id, "textarea")
    {
        return None;
    }
    let adjust = |o: Overflow| {
        if o == Overflow::Visible {
            Overflow::Auto
        } else {
            o
        }
    };
    // Stylo has already made a visible axis next to a scrolling one auto.
    let x = adjust(*styles.get_box().get_overflow_x());
    let y = adjust(*styles.get_box().get_overflow_y());
    let keyword = |o: Overflow| match o {
        Overflow::Visible => "visible",
        Overflow::Hidden => "hidden",
        Overflow::Scroll => "scroll",
        Overflow::Auto => "auto",
        Overflow::Clip => "clip",
    };
    let vertical = styles.writing_mode.is_vertical();
    Some(match property {
        "overflow-x" => keyword(x).to_owned(),
        "overflow-y" => keyword(y).to_owned(),
        "overflow-inline" => keyword(if vertical { y } else { x }).to_owned(),
        "overflow-block" => keyword(if vertical { x } else { y }).to_owned(),
        _ if x == y => keyword(x).to_owned(),
        _ => format!("{} {}", keyword(x), keyword(y)),
    })
}

#[inline]
pub(super) fn serialize_property(
    styles: &ComputedValues,
    name: &str,
    property_id: &PropertyId,
) -> String {
    // The carrier holds the SVG keyword, unless Stylo's `none` (which has no carrier)
    // overrides an inherited one.
    if name == "pointer-events"
        && styles.get_inherited_ui().pointer_events
            != style::computed_values::pointer_events::T::None
    {
        let carried = styles.computed_value_to_string(PropertyDeclarationId::Custom(
            &style::custom_properties::Name::from(&POINTER_EVENTS_CARRIER[2..]),
        ));
        let carried = carried.trim();
        if !carried.is_empty() && !super::is_css_wide_keyword(carried) {
            return carried.to_owned();
        }
    }
    if name == "transform" {
        if let Some(matrix) = chromium_transform(styles, None) {
            return matrix;
        }
    }
    // Chromium 158 keeps `size` in style rules but computes no value for it, and computes
    // `page-break-inside` for `break-inside: avoid-page` as `avoid`, where it serializes
    // the declaration as "" (Stylo writes "" for the latter).
    if (name == "size" || name == "page-break-inside") && super::profile::is_chromium() {
        if name == "size" {
            return String::new();
        }
        if styles.get_column().break_inside == style::computed_values::break_inside::T::AvoidPage {
            return "avoid".to_owned();
        }
    }
    let css = match property_id.as_shorthand() {
        Ok(shorthand) => serialize_shorthand(styles, shorthand),
        Err(declaration_id) => styles.computed_value_to_string(declaration_id),
    };
    if name == "line-height" && !styles.effective_zoom.is_one() {
        return unzoom_pixels(styles, css);
    }
    if name == "font" {
        return chromium_font_shorthand(styles, css);
    }
    patch_chromium(name, unresolve_fragment_urls(css))
}

/// Writes fragment-only `url()` values as they were given. The Servo build resolves a
/// computed `url()` against the sheet's URL data, about:blank, so `url(#c)` would read
/// `url("about:blank#c")`; Chromium and Firefox keep a fragment-only URL as written
/// (CSS Values, "local URL"). Other relative URLs can't resolve against about:blank
/// and stay as written already (`docs/design/stylo-servo-gaps.md`).
fn unresolve_fragment_urls(css: String) -> String {
    const RESOLVED: &str = "url(\"about:blank#";
    if !css.contains(RESOLVED) {
        return css;
    }
    css.replace(RESOLVED, "url(\"#")
}

/// A `<length>` in pixels divided by the effective zoom. Stylo computes lengths zoomed,
/// as Chromium does, and unzooms them for getComputedStyle, but the Servo build's
/// resolved `line-height` skips that step. The quotient is serialized as any length is
/// (six significant digits), so 31px at zoom 1.1 reads 31px, not 30.999998px.
fn unzoom_pixels(styles: &ComputedValues, css: String) -> String {
    match css.strip_suffix("px").and_then(|n| n.parse::<f32>().ok()) {
        Some(px) => {
            let px = styles.effective_zoom.unzoom(px);
            if crate::stylo::profile::is_chromium() {
                format!("{}px", chromium_number(px as f64))
            } else {
                style_traits::ToCss::to_css_string(&style::values::computed::CSSPixelLength::new(
                    px,
                ))
            }
        }
        None => css,
    }
}

fn serialize_shorthand(styles: &ComputedValues, shorthand: ShorthandId) -> String {
    if shorthand == ShorthandId::All {
        return String::new();
    }
    let declarations: Vec<PropertyDeclaration> = shorthand
        .longhands()
        .map(|longhand| {
            let mut context = resolved::Context {
                style: styles,
                for_property: PropertyId::NonCustom(longhand.into()),
                current_longhand: Some(longhand),
            };
            styles.computed_or_resolved_declaration(longhand, Some(&mut context))
        })
        .collect();
    if shorthand == ShorthandId::Background && super::profile::is_chromium() {
        return super::profile::chromium::chromium_background(&declarations);
    }
    if super::profile::is_chromium() && super::profile::chromium::is_border_shorthand(shorthand) {
        return super::profile::chromium::chromium_border(&declarations);
    }
    let refs: Vec<&PropertyDeclaration> = declarations.iter().collect();
    let mut css = CssStringWriter::new();
    let _ = shorthand.longhands_to_css(&refs, &mut css);
    css
}
