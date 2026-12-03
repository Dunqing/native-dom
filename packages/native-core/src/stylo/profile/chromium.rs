//! The Chromium profile: Stylo prefs for the features Chromium ships, and the values
//! Chromium serializes or resolves differently from Stylo (Firefox).

use std::sync::Once;

use cssparser::Parser;
use style::properties::{ComputedValues, LonghandId, PropertyDeclarationId};
use style::properties::{PropertyDeclaration, ShorthandId};
use style::values::computed::font::{FamilyName, FontFamilyNameSyntax, SingleFontFamily};
use style::values::specified::font::FontFamily;

/// Enables the Stylo features Chromium has. Parsing depends on these, so every parse
/// (stylesheets, declarations, the engine) runs this first.
pub(in crate::stylo) fn init_prefs() {
    static INIT: Once = Once::new();
    INIT.call_once(|| {
        stylo_static_prefs::set_pref!("layout.css.has-selector.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.nth-child-of.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.container-queries.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.at-scope.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.starting-style-at-rules.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.columns.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.contain.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.backdrop-filter.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-variations.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.masking.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.overscroll-behavior.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scroll-behavior.enabled", true);
        // @property, which Chromium supports and the carriers of unsupported
        // properties use (see `carried`).
        stylo_static_prefs::set_pref!("layout.css.properties-and-values.enabled", true);
        // The legacy `word-break: break-word`, which Chromium parses, serializes and
        // computes as itself (Gecko enables it; the Servo build leaves it off).
        stylo_static_prefs::set_pref!("layout.css.word-break.break-word.enabled", true);
        // Properties Chromium ships that the Servo build leaves behind prefs. The prefs
        // still off, and why, are in docs/design/stylo-servo-gaps.md.
        stylo_static_prefs::set_pref!("layout.css.zoom.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-emphasis.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.counters.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.writing-mode.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.writing-mode.text-orientation.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-overflow.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.hyphens.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.webkit-text-fill-color.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-underline-position.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-combine-upright.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-autospace.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-box.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-decoration-inset.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.initial-letter.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scrollbar-styling.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-synthesis.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-size-adjust.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-variant-emoji.enabled", true);
        // all-small-caps, petite-caps, all-petite-caps, unicase and titling-caps.
        stylo_static_prefs::set_pref!("layout.css.font-variant-caps.all-values.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.forced-color-adjust.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.dominant-baseline.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.math-properties.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.appearance.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.view-transitions.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scroll-driven-animations.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.motion-path.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.corner-shape.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.flexbox-balance.enabled", true);
    });
}

/// The computed `transform` as Chromium serializes it: one `matrix()`, or `matrix3d()`
/// when the result is not 2D, with six significant digits. Percentages resolve against
/// `reference`, the unzoomed width and height of the layout box (see
/// `StyleEngine::transform_value`); without one, against the computed width and height
/// when they are lengths, else zero. `None` for `none`. Under `zoom` the matrix is
/// unzoomed, as Chromium reports it.
pub(in crate::stylo) fn chromium_transform(
    styles: &ComputedValues,
    reference: Option<(f32, f32)>,
) -> Option<String> {
    let transform = &styles.get_box().transform;
    if transform.0.is_empty() {
        return None;
    }
    let zoom = styles.effective_zoom.value();
    let pixels = |longhand: LonghandId| {
        styles
            .computed_value_to_string(PropertyDeclarationId::Longhand(longhand))
            .strip_suffix("px")
            .and_then(|n| n.parse::<f32>().ok())
            .unwrap_or(0.0)
    };
    let (width, height) =
        reference.unwrap_or_else(|| (pixels(LonghandId::Width), pixels(LonghandId::Height)));
    let reference = euclid::default::Rect::new(
        euclid::default::Point2D::new(
            style::values::computed::Length::new(0.0),
            style::values::computed::Length::new(0.0),
        ),
        euclid::default::Size2D::new(
            style::values::computed::Length::new(zoom * width),
            style::values::computed::Length::new(zoom * height),
        ),
    );
    use style::values::generics::transform::ToMatrix;
    let mut m = euclid::default::Transform3D::<f64>::identity();
    for operation in transform.0.iter() {
        let matrix = match chromium_rotation(operation) {
            Some(rotation) => rotation,
            None => operation.to_3d_matrix(Some(&reference)).ok()?,
        };
        m = matrix.then(&m);
    }
    // The transform's lengths are zoomed (the reference box above is too); scaling the
    // translation down and the perspective terms up undoes the zoom.
    if zoom != 1.0 {
        let zoom = zoom as f64;
        m.m41 /= zoom;
        m.m42 /= zoom;
        m.m43 /= zoom;
        m.m14 *= zoom;
        m.m24 *= zoom;
        m.m34 *= zoom;
    }
    // Chromium keeps the matrix in doubles; its layout values are floats already.
    let number = chromium_number;
    let values: Vec<String> = if m.is_2d() {
        [m.m11, m.m12, m.m21, m.m22, m.m41, m.m42]
            .into_iter()
            .map(number)
            .collect()
    } else {
        m.to_array().into_iter().map(number).collect()
    };
    let function = if m.is_2d() { "matrix" } else { "matrix3d" };
    Some(format!("{function}({})", values.join(", ")))
}

/// The matrix of a rotation as Chromium computes it, or `None` for another transform
/// function: in doubles, with the axis normalized in doubles, and exact sines and
/// cosines for multiples of 90 degrees (Chromium's SinCosDegrees), so `rotate(90deg)`
/// is `matrix(0, 1, -1, 0, 0, 0)` with no float noise.
fn chromium_rotation(
    operation: &style::values::computed::transform::TransformOperation,
) -> Option<euclid::default::Transform3D<f64>> {
    use style::values::generics::transform::TransformOperation as Op;
    let (x, y, z, angle) = match operation {
        Op::Rotate(angle) | Op::RotateZ(angle) => (0.0, 0.0, 1.0, angle),
        Op::RotateX(angle) => (1.0, 0.0, 0.0, angle),
        Op::RotateY(angle) => (0.0, 1.0, 0.0, angle),
        Op::Rotate3D(x, y, z, angle) => (*x as f64, *y as f64, *z as f64, angle),
        _ => return None,
    };
    let length = (x * x + y * y + z * z).sqrt();
    if length == 0.0 || !length.is_finite() {
        return Some(euclid::default::Transform3D::identity());
    }
    let (x, y, z) = (x / length, y / length, z / length);
    let (sin, cos) = sin_cos_degrees(angle.degrees() as f64);
    let c = 1.0 - cos;
    Some(euclid::default::Transform3D::new(
        cos + x * x * c,
        x * y * c + z * sin,
        x * z * c - y * sin,
        0.0,
        x * y * c - z * sin,
        cos + y * y * c,
        y * z * c + x * sin,
        0.0,
        x * z * c + y * sin,
        y * z * c - x * sin,
        cos + z * z * c,
        0.0,
        0.0,
        0.0,
        0.0,
        1.0,
    ))
}

/// The sine and cosine of an angle in degrees, exact for multiples of 90 degrees, as
/// Chromium's SinCosDegrees.
pub(in crate::stylo) fn sin_cos_degrees(degrees: f64) -> (f64, f64) {
    if degrees.is_finite() && degrees % 90.0 == 0.0 {
        return match (degrees / 90.0).rem_euclid(4.0) as i64 {
            0 => (0.0, 1.0),
            1 => (1.0, 0.0),
            2 => (0.0, -1.0),
            _ => (-1.0, 0.0),
        };
    }
    degrees.to_radians().sin_cos()
}

/// A number as Chromium serializes matrix components: C's `%.6g`, six significant
/// digits with trailing zeros removed, and an exponent below 1e-4 or from 1e6 up
/// (`1.74533e-09`, `1.23457e+06`).
pub(in crate::stylo) fn chromium_number(value: f64) -> String {
    if value == 0.0 || !value.is_finite() {
        return "0".to_owned();
    }
    // The exponent after rounding to six significant digits.
    let scientific = format!("{value:.5e}");
    let (mantissa, exponent) = scientific.split_once('e').unwrap_or((&scientific, "0"));
    let exponent: i32 = exponent.parse().unwrap_or(0);
    let trim = |text: &str| -> String {
        if text.contains('.') {
            text.trim_end_matches('0').trim_end_matches('.').to_owned()
        } else {
            text.to_owned()
        }
    };
    if !(-4..6).contains(&exponent) {
        let sign = if exponent < 0 { '-' } else { '+' };
        return format!("{}e{sign}{:02}", trim(mantissa), exponent.abs());
    }
    let decimals = (5 - exponent) as usize;
    let text = trim(&format!("{value:.decimals$}"));
    if text == "-0" {
        "0".to_owned()
    } else {
        text
    }
}

/// Chromium serializations that differ from Stylo's (Firefox's).
#[inline]
pub(in crate::stylo) fn patch_chromium(name: &str, css: String) -> String {
    match name {
        // Chromium quotes family names that contain spaces.
        "font-family" => quote_font_families(&css),
        // Chromium names the legacy alignment keywords -webkit-left/center/right.
        "text-align" => match css.strip_prefix("-moz-") {
            Some(keyword) => format!("-webkit-{keyword}"),
            None => css,
        },
        _ => css,
    }
}

/// The `font` shorthand with its family list quoted as Chromium quotes `font-family`. The
/// list ends the shorthand, after the size, so only that suffix is quoted: the rest has
/// no family names, and splitting the whole text on ", " would quote across them.
#[inline]
pub(in crate::stylo) fn chromium_font_shorthand(styles: &ComputedValues, css: String) -> String {
    let families =
        styles.computed_value_to_string(PropertyDeclarationId::Longhand(LonghandId::FontFamily));
    match css.strip_suffix(families.as_str()) {
        Some(head) if !families.is_empty() => format!("{head}{}", quote_font_families(&families)),
        _ => css,
    }
}

fn quote_font_families(css: &str) -> String {
    const GENERIC: [&str; 10] = [
        "serif",
        "sans-serif",
        "monospace",
        "cursive",
        "fantasy",
        "system-ui",
        "math",
        "emoji",
        "fangsong",
        "ui-monospace",
    ];
    css.split(", ")
        .map(|family| {
            if family.contains(' ') && !family.starts_with('"') && !GENERIC.contains(&family) {
                format!("\"{family}\"")
            } else {
                family.to_owned()
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// Whether `name` serializes as a single CSS identifier.
fn is_identifier(name: &str) -> bool {
    let mut parser = Parser::new(name);
    matches!(parser.next_including_whitespace(), Ok(cssparser::Token::Ident(ident)) if &**ident == name)
        && parser.is_exhausted()
}

/// Rewrites font family names to the syntax Chromium serializes them in.
#[inline]
pub(in crate::stylo) fn normalize_font_families(declaration: &mut PropertyDeclaration) {
    let PropertyDeclaration::FontFamily(FontFamily::Values(list)) = declaration else {
        return;
    };
    let wanted = |name: &FamilyName| {
        if is_identifier(&name.name) {
            FontFamilyNameSyntax::Identifiers
        } else {
            FontFamilyNameSyntax::Quoted
        }
    };
    if list.iter().all(|family| match family {
        SingleFontFamily::FamilyName(name) => name.syntax == wanted(name),
        SingleFontFamily::Generic(_) => true,
    }) {
        return;
    }
    let families: Vec<SingleFontFamily> = list
        .iter()
        .map(|family| match family {
            SingleFontFamily::FamilyName(name) => SingleFontFamily::FamilyName(FamilyName {
                name: name.name.clone(),
                syntax: wanted(name),
            }),
            generic => generic.clone(),
        })
        .collect();
    list.list = style::ArcSlice::from_iter(families.into_iter());
}

/// Chromium's order for the longhands a shorthand expands to, where it differs from
/// Stylo's (`item()` lists them in this order).
#[inline]
pub(in crate::stylo) fn chromium_longhand_rank(
    shorthand: ShorthandId,
    longhand: LonghandId,
) -> Option<usize> {
    use LonghandId as L;
    const BORDER: [LonghandId; 17] = [
        L::BorderTopWidth,
        L::BorderRightWidth,
        L::BorderBottomWidth,
        L::BorderLeftWidth,
        L::BorderTopStyle,
        L::BorderRightStyle,
        L::BorderBottomStyle,
        L::BorderLeftStyle,
        L::BorderTopColor,
        L::BorderRightColor,
        L::BorderBottomColor,
        L::BorderLeftColor,
        L::BorderImageSource,
        L::BorderImageSlice,
        L::BorderImageWidth,
        L::BorderImageOutset,
        L::BorderImageRepeat,
    ];
    match shorthand {
        ShorthandId::Border | ShorthandId::BorderImage => {
            BORDER.iter().position(|l| *l == longhand)
        }
        _ => None,
    }
}

/// Whether `text` may hold a selector Chromium rejects (`rejects_selectors`), a cheap
/// test before walking parsed rules.
pub(in crate::stylo) fn may_reject_selectors(text: &str) -> bool {
    if crate::browser_profile() != crate::BrowserProfile::Chromium {
        return false;
    }
    let lower = text.to_ascii_lowercase();
    lower.contains(":host(") && lower.contains(":has(")
}

/// Whether Chromium 158 rejects `selectors` at parse time where Stylo accepts them:
/// `:has()` inside `:host()` (`CSS.supports("selector(:host(:has(a)))")` is false and
/// the rule is dropped). Stylo matches such a selector on a full restyle and never
/// invalidates it, so its result depended on what else changed. Firefox, whose engine
/// Stylo is, accepts it: only the Chromium profile rejects it.
pub(in crate::stylo) fn rejects_selectors(
    selectors: &selectors::SelectorList<style::selector_parser::SelectorImpl>,
) -> bool {
    if crate::browser_profile() != crate::BrowserProfile::Chromium {
        return false;
    }
    use selectors::parser::Component;
    type Selector = selectors::parser::Selector<style::selector_parser::SelectorImpl>;
    fn has_has(selector: &Selector) -> bool {
        selector
            .iter_raw_match_order()
            .any(|component| match component {
                Component::Has(_) => true,
                Component::Is(list) | Component::Where(list) | Component::Negation(list) => {
                    list.slice().iter().any(has_has)
                }
                Component::Host(Some(inner)) => has_has(inner),
                _ => false,
            })
    }
    fn host_has(selector: &Selector) -> bool {
        selector
            .iter_raw_match_order()
            .any(|component| match component {
                Component::Host(Some(inner)) => has_has(inner),
                Component::Is(list) | Component::Where(list) | Component::Negation(list) => {
                    list.slice().iter().any(host_has)
                }
                _ => false,
            })
    }
    selectors.slice().iter().any(host_has)
}
