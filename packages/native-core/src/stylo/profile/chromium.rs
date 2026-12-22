//! The Chromium profile: Stylo prefs for the features Chromium ships, and the values
//! Chromium serializes or resolves differently from Stylo (Firefox).

use cssparser::Parser;
use style::properties::{ComputedValues, LonghandId, PropertyDeclarationId};
use style::properties::{PropertyDeclaration, ShorthandId};
use style::values::computed::font::{FamilyName, FontFamilyNameSyntax, SingleFontFamily};
use style::values::specified::font::FontFamily;

/// Enables the Stylo features Chromium ships and Firefox 157 doesn't; the features both
/// ship are in `profile::init_prefs`.
pub(super) fn set_prefs() {
    stylo_static_prefs::set_pref!("layout.css.initial-letter.enabled", true);
    stylo_static_prefs::set_pref!("layout.css.scroll-driven-animations.enabled", true);
    stylo_static_prefs::set_pref!("layout.css.corner-shape.enabled", true);
    stylo_static_prefs::set_pref!("layout.css.flexbox-balance.enabled", true);
    // Chromium's `%.6g` numbers (vendored dtoa-short), and its percentages and f64
    // HSL/HWB conversion (vendored Stylo). See browser-profiles.md, "Numbers, colors and
    // alignment keywords".
    dtoa_short::set_chromium(true);
    style::set_chromium(true);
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
    let values: Vec<String> = if m.is_2d() {
        [m.m11, m.m12, m.m21, m.m22, m.m41, m.m42]
            .into_iter()
            .map(chromium_number)
            .collect()
    } else {
        m.to_array().into_iter().map(chromium_number).collect()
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

/// A number as Chromium serializes CSS numbers: C's `%.6g`, six significant digits with
/// trailing zeros removed, and an exponent below 1e-4 or from 1e6 up (`1.74533e-09`,
/// `1.23457e+06`). The vendored dtoa-short writes it, and writes every number Stylo
/// serializes the same way in the Chromium profile.
pub(in crate::stylo) fn chromium_number(value: f64) -> String {
    let mut text = String::new();
    let _ = dtoa_short::write_chromium(&mut text, value);
    text
}

/// Chromium serializes every resolved background component, including defaults.
/// List lengths can differ when longhands were set individually. A missing component
/// takes its initial value, and only the last layer includes the color.
pub(in crate::stylo) fn chromium_background(declarations: &[PropertyDeclaration]) -> String {
    use style::properties::shorthands::background::LonghandsToSerialize;
    use style_traits::{CssWriter, ToCss};

    let bg = LonghandsToSerialize::from_iter(declarations.iter()).unwrap();
    let layers = [
        bg.background_image.0.len(),
        bg.background_repeat.0.len(),
        bg.background_attachment.0.len(),
        bg.background_position_x.0.len(),
        bg.background_position_y.0.len(),
        bg.background_size.0.len(),
        bg.background_origin.0.len(),
        bg.background_clip.0.len(),
    ]
    .into_iter()
    .max()
    .unwrap();
    let mut css = String::new();
    for i in 0..layers {
        if i != 0 {
            css.push_str(", ");
        }
        if i + 1 == layers {
            let _ = bg.background_color.to_css(&mut CssWriter::new(&mut css));
            css.push(' ');
        }
        macro_rules! component {
            ($field:ident, $initial:literal, $separator:literal) => {
                if let Some(value) = bg.$field.0.get(i) {
                    let _ = value.to_css(&mut CssWriter::new(&mut css));
                } else {
                    css.push_str($initial);
                }
                css.push_str($separator);
            };
        }
        component!(background_image, "none", " ");
        component!(background_repeat, "repeat", " ");
        component!(background_attachment, "scroll", " ");
        component!(background_position_x, "0%", " ");
        component!(background_position_y, "0%", " / ");
        component!(background_size, "auto", " ");
        component!(background_origin, "padding-box", " ");
        component!(background_clip, "border-box", "");
    }
    css
}

/// Whether Chromium resolves `shorthand` as [`chromium_border`] writes it.
pub(in crate::stylo) fn is_border_shorthand(shorthand: ShorthandId) -> bool {
    use ShorthandId::*;
    matches!(
        shorthand,
        Border
            | BorderTop
            | BorderRight
            | BorderBottom
            | BorderLeft
            | BorderBlock
            | BorderBlockStart
            | BorderBlockEnd
            | BorderInline
            | BorderInlineStart
            | BorderInlineEnd
            | Outline
    )
}

/// A resolved border or outline shorthand as Chromium writes it: width, style and color,
/// each of them, `none` included (`0px none rgb(0, 0, 0)`), or "" when its sides differ.
/// Stylo writes the shortest specified form, which leaves out an initial style and puts
/// `outline`'s color first, and its `border-block` and `border-inline` ignore the end
/// side. Chromium leaves `border`'s border-image longhands out.
pub(in crate::stylo) fn chromium_border(declarations: &[PropertyDeclaration]) -> String {
    let mut out = String::new();
    let mut value = String::new();
    for (i, suffix) in ["-width", "-style", "-color"].into_iter().enumerate() {
        let mut sides = declarations.iter().filter(|declaration| {
            let name = declaration.id().name();
            name.ends_with(suffix) && !name.starts_with("border-image")
        });
        let Some(first) = sides.next() else {
            return String::new();
        };
        if i != 0 {
            out.push(' ');
        }
        let start = out.len();
        let _ = first.to_css(&mut out);
        for side in sides {
            value.clear();
            let _ = side.to_css(&mut value);
            if value != out[start..] {
                return String::new();
            }
        }
    }
    out
}

/// Chromium serializations that differ from Stylo's (Firefox's).
#[inline]
pub(in crate::stylo) fn patch_chromium(name: &str, css: String) -> String {
    if !super::is_chromium() {
        return css;
    }
    match name {
        // Chromium quotes family names that contain spaces.
        "font-family" => quote_font_families(&css),
        // Chromium names the legacy alignment keywords -webkit-left/center/right.
        "text-align" => match css.strip_prefix("-moz-") {
            Some(keyword) => format!("-webkit-{keyword}"),
            None => css,
        },
        // Chromium 158 computes `flex-start` and `flex-end` as `flow-start` and `flow-end`
        // in the alignment properties, `safe` and `unsafe` forms included; specified
        // values keep them. Stylo computes them as specified, as the spec does.
        "justify-content" | "align-content" | "justify-items" | "align-items" | "justify-self"
        | "align-self" | "place-content" | "place-items" | "place-self"
            if css.contains("flex-") =>
        {
            css.replace("flex-start", "flow-start")
                .replace("flex-end", "flow-end")
        }
        _ => css,
    }
}

/// The `font` shorthand with its family list quoted as Chromium quotes `font-family`. The
/// list ends the shorthand, after the size, so only that suffix is quoted: the rest has
/// no family names, and splitting the whole text on ", " would quote across them.
#[inline]
pub(in crate::stylo) fn chromium_font_shorthand(styles: &ComputedValues, css: String) -> String {
    if !super::is_chromium() {
        return css;
    }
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

/// Whether the family name `name` reads as something else unquoted: a generic family
/// Chromium 158 parses as one, a CSS-wide keyword or `default`. Chromium keeps such names
/// quoted (`"sans-serif"` is a
/// family of that name, `sans-serif` the generic).
fn is_reserved_family_name(name: &str) -> bool {
    [
        "serif",
        "sans-serif",
        "monospace",
        "cursive",
        "fantasy",
        "system-ui",
        "math",
        "inherit",
        "initial",
        "unset",
        "revert",
        "revert-layer",
        "revert-rule",
        "default",
    ]
    .iter()
    .any(|reserved| name.eq_ignore_ascii_case(reserved))
}

/// The syntax Chromium serializes the family name `name` in: an identifier when it is
/// one and doesn't read as something else, else a string.
fn wanted_syntax(name: &FamilyName) -> FontFamilyNameSyntax {
    if is_identifier(&name.name) && !is_reserved_family_name(&name.name) {
        FontFamilyNameSyntax::Identifiers
    } else {
        FontFamilyNameSyntax::Quoted
    }
}

/// Whether `normalize_font_families` would change `declaration`.
#[inline]
pub(in crate::stylo) fn font_families_need_normalizing(declaration: &PropertyDeclaration) -> bool {
    if !super::is_chromium() {
        return false;
    }
    let PropertyDeclaration::FontFamily(FontFamily::Values(list)) = declaration else {
        return false;
    };
    list.iter().any(|family| match family {
        SingleFontFamily::FamilyName(name) => name.syntax != wanted_syntax(name),
        SingleFontFamily::Generic(_) => false,
    })
}

/// Rewrites an `@font-face` rule's family name to the syntax Chromium serializes it in.
pub(in crate::stylo) fn normalize_family_name(name: &mut FamilyName) {
    if !super::is_chromium() {
        return;
    }
    name.syntax = wanted_syntax(name);
}

/// Serialized rules with a zero z offset of `transform-origin` left out. Chromium keeps
/// the offset only when the source gave it, which a stylesheet's parsed block doesn't
/// record, and nearly every source leaves it out (an inline style knows; see
/// `Declarations::transform_origin_without_depth`).
pub(in crate::stylo) fn chromium_rule_text(css: String) -> String {
    if !super::is_chromium() {
        return css;
    }
    const NAME: &str = "transform-origin: ";
    if !css.contains(NAME) {
        return css;
    }
    let mut out = String::with_capacity(css.len());
    let mut rest = css.as_str();
    while let Some(at) = rest.find(NAME) {
        let value_start = at + NAME.len();
        let value_end = rest[value_start..]
            .find([';', '}'])
            .map_or(rest.len(), |len| value_start + len);
        let value = &rest[value_start..value_end];
        let (value, priority) = match value.strip_suffix(" !important") {
            Some(value) => (value, " !important"),
            None => (value, ""),
        };
        out.push_str(&rest[..value_start]);
        match value.strip_suffix(" 0px") {
            // Three components: two positions and the offset.
            Some(position) if position.contains(' ') => out.push_str(position),
            _ => out.push_str(value),
        }
        out.push_str(priority);
        rest = &rest[value_end..];
    }
    out.push_str(rest);
    out
}

/// Rewrites font family names to the syntax Chromium serializes them in.
#[inline]
pub(in crate::stylo) fn normalize_font_families(declaration: &mut PropertyDeclaration) {
    if !font_families_need_normalizing(declaration) {
        return;
    }
    let PropertyDeclaration::FontFamily(FontFamily::Values(list)) = declaration else {
        return;
    };
    let families: Vec<SingleFontFamily> = list
        .iter()
        .map(|family| match family {
            SingleFontFamily::FamilyName(name) => SingleFontFamily::FamilyName(FamilyName {
                name: name.name.clone(),
                syntax: wanted_syntax(name),
            }),
            generic => generic.clone(),
        })
        .collect();
    list.list = style::ArcSlice::from_iter(families.into_iter());
}

/// Chromium's order for the longhands a shorthand expands to, where it differs from
/// Stylo's (`item()` lists them in this order), by Stylo's longhand names. Measured in
/// Chromium 158 with a value that isn't a CSS-wide keyword (`initial` expands in another
/// order there).
fn chromium_longhand_order(shorthand: ShorthandId) -> Option<&'static [&'static str]> {
    const BORDER: &[&str] = &[
        "border-top-width",
        "border-right-width",
        "border-bottom-width",
        "border-left-width",
        "border-top-style",
        "border-right-style",
        "border-bottom-style",
        "border-left-style",
        "border-top-color",
        "border-right-color",
        "border-bottom-color",
        "border-left-color",
        "border-image-source",
        "border-image-slice",
        "border-image-width",
        "border-image-outset",
        "border-image-repeat",
    ];
    Some(match shorthand {
        ShorthandId::Border | ShorthandId::BorderImage => BORDER,
        ShorthandId::BorderBlock => &[
            "border-block-start-width",
            "border-block-end-width",
            "border-block-start-style",
            "border-block-end-style",
            "border-block-start-color",
            "border-block-end-color",
        ],
        ShorthandId::BorderInline => &[
            "border-inline-start-width",
            "border-inline-end-width",
            "border-inline-start-style",
            "border-inline-end-style",
            "border-inline-start-color",
            "border-inline-end-color",
        ],
        ShorthandId::Background => &[
            "background-image",
            "background-position-x",
            "background-position-y",
            "background-size",
            "background-repeat",
            "background-attachment",
            "background-origin",
            "background-clip",
            "background-color",
        ],
        ShorthandId::Mask => &[
            "mask-image",
            "mask-position-x",
            "mask-position-y",
            "mask-size",
            "mask-repeat",
            "mask-origin",
            "mask-clip",
            "mask-composite",
            "mask-mode",
        ],
        ShorthandId::Transition => &[
            "transition-behavior",
            "transition-duration",
            "transition-timing-function",
            "transition-delay",
            "transition-property",
        ],
        ShorthandId::Animation => &[
            "animation-duration",
            "animation-timing-function",
            "animation-delay",
            "animation-iteration-count",
            "animation-direction",
            "animation-fill-mode",
            "animation-play-state",
            "animation-name",
            "animation-timeline",
            "animation-range-start",
            "animation-range-end",
        ],
        ShorthandId::TextDecoration => &[
            "text-decoration-line",
            "text-decoration-thickness",
            "text-decoration-style",
            "text-decoration-color",
        ],
        // Chromium's font-stretch is Stylo's font-width.
        ShorthandId::Font => &[
            "font-style",
            "font-variant-caps",
            "font-variant-ligatures",
            "font-variant-numeric",
            "font-variant-east-asian",
            "font-variant-alternates",
            "font-size-adjust",
            "font-language-override",
            "font-kerning",
            "font-optical-sizing",
            "font-feature-settings",
            "font-variation-settings",
            "font-variant-position",
            "font-variant-emoji",
            "font-weight",
            "font-width",
            "font-size",
            "line-height",
            "font-family",
        ],
        ShorthandId::FontVariant => &[
            "font-variant-ligatures",
            "font-variant-numeric",
            "font-variant-east-asian",
            "font-variant-caps",
            "font-variant-alternates",
            "font-variant-position",
            "font-variant-emoji",
        ],
        ShorthandId::GridArea => &[
            "grid-row-start",
            "grid-column-start",
            "grid-row-end",
            "grid-column-end",
        ],
        ShorthandId::Grid => &[
            "grid-template-rows",
            "grid-template-columns",
            "grid-template-areas",
            "grid-auto-flow",
            "grid-auto-columns",
            "grid-auto-rows",
        ],
        ShorthandId::WhiteSpace => &["white-space-collapse", "text-wrap-mode"],
        _ => return None,
    })
}

/// Sorts `declarations`, the longhands `shorthand` expanded to, into Chromium's order
/// (see `chromium_longhand_order`), keeping the order of longhands it doesn't list.
/// Ranks are looked up once per declaration and the permutation applied in place,
/// without allocating: a comparison sort that looks up ranks cost about 1 us for `font`.
pub(in crate::stylo) fn sort_longhands_like_chromium(
    shorthand: ShorthandId,
    declarations: &mut [PropertyDeclaration],
) {
    if !super::is_chromium() {
        return;
    }
    const MAX: usize = 64;
    let Some(ranks) = chromium_longhand_ranks(shorthand) else {
        return;
    };
    let rank = |declaration: &PropertyDeclaration| match declaration.id() {
        PropertyDeclarationId::Longhand(longhand) => ranks[longhand as usize],
        PropertyDeclarationId::Custom(_) => u8::MAX,
    };
    let count = declarations.len();
    if count > MAX {
        declarations.sort_by_key(rank);
        return;
    }
    // (rank, original position) for each position of the sorted order.
    let mut order = [(0u8, 0u8); MAX];
    for (at, declaration) in declarations.iter().enumerate() {
        order[at] = (rank(declaration), at as u8);
    }
    let order = &mut order[..count];
    order.sort_unstable();
    // Position `at` takes the declaration from `order[at].1`: follow each cycle.
    let mut placed = [false; MAX];
    for start in 0..count {
        let mut at = start;
        while !placed[at] {
            placed[at] = true;
            let from = order[at].1 as usize;
            if from == start {
                break;
            }
            declarations.swap(at, from);
            at = from;
        }
    }
}

/// For `shorthand`, each longhand's rank in Chromium's order indexed by its id
/// (`u8::MAX` when the order doesn't list it), or `None` when Stylo's order is
/// Chromium's.
fn chromium_longhand_ranks(shorthand: ShorthandId) -> Option<&'static [u8]> {
    chromium_longhand_order(shorthand)?;
    const ORDERED: [ShorthandId; 14] = [
        ShorthandId::Border,
        ShorthandId::BorderImage,
        ShorthandId::BorderBlock,
        ShorthandId::BorderInline,
        ShorthandId::Background,
        ShorthandId::Mask,
        ShorthandId::Transition,
        ShorthandId::Animation,
        ShorthandId::TextDecoration,
        ShorthandId::Font,
        ShorthandId::FontVariant,
        ShorthandId::GridArea,
        ShorthandId::Grid,
        ShorthandId::WhiteSpace,
    ];
    // For each shorthand, each longhand's rank indexed by its id (`u8::MAX` when the
    // order doesn't list it): sorting a shorthand's longhands looks ranks up often.
    static RANKS: std::sync::OnceLock<Vec<(ShorthandId, Vec<u8>)>> = std::sync::OnceLock::new();
    let ranks = RANKS.get_or_init(|| {
        ORDERED
            .iter()
            .filter_map(|shorthand| {
                let names = chromium_longhand_order(*shorthand)?;
                let mut ranks = vec![u8::MAX; style::properties::property_counts::LONGHANDS];
                for (rank, name) in names.iter().enumerate() {
                    if let Ok(style::properties::PropertyId::NonCustom(id)) =
                        style::properties::PropertyId::parse_enabled_for_all_content(name)
                    {
                        if let Some(longhand) = id.as_longhand() {
                            ranks[longhand as usize] = rank as u8;
                        }
                    }
                }
                Some((*shorthand, ranks))
            })
            .collect()
    });
    ranks
        .iter()
        .find(|(ordered, _)| *ordered == shorthand)
        .map(|(_, ranks)| ranks.as_slice())
}

/// Whether `text` may hold a selector Chromium rejects (`rejects_selectors`), a cheap
/// test before walking parsed rules.
pub(in crate::stylo) fn may_reject_selectors(text: &str) -> bool {
    if !super::is_chromium() {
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
    if !super::is_chromium() {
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

/// The `scale()`, `translate()` and `skew()` functions of a `transform` value as
/// written whose second argument Stylo leaves out: bit `i` is set when the `i`-th of
/// these functions has two arguments and the second equals the first (`scale`) or is
/// zero (`translate`, `skew`). Chromium keeps the arguments as written (`scale(1, 1)`,
/// `translate(1px, 0px)`), so `chromium_transform_arguments` puts it back.
pub(in crate::stylo) fn transform_two_arguments(value: &str) -> u32 {
    if !super::is_chromium() {
        return 0;
    }
    // A byte scan, not the tokenizer: it runs on every `transform` write, and only plain
    // numbers matter (`calc()` and `var()` arguments are left as they are).
    let named = |function: &str| value.contains(function);
    if !value.contains(',')
        || !(named("scale")
            || named("translate")
            || named("skew")
            || value.bytes().any(|b| b.is_ascii_uppercase()))
    {
        return 0;
    }
    let bytes = value.as_bytes();
    let mut bits = 0u32;
    let mut index = 0;
    let mut at = 0;
    while let Some(open) = bytes[at..].iter().position(|b| *b == b'(').map(|i| at + i) {
        let name_start = bytes[..open]
            .iter()
            .rposition(|b| !(b.is_ascii_alphanumeric() || *b == b'-'))
            .map_or(0, |i| i + 1);
        let name = &value[name_start..open];
        let mut depth = 0usize;
        let close = bytes[open..]
            .iter()
            .position(|b| {
                match b {
                    b'(' => depth += 1,
                    b')' => depth -= 1,
                    _ => {}
                }
                depth == 0
            })
            .map_or(bytes.len(), |i| open + i);
        at = close.min(bytes.len() - 1) + 1;
        let kind = ["scale", "translate", "skew"]
            .into_iter()
            .find(|function| name.eq_ignore_ascii_case(function));
        let Some(kind) = kind else {
            continue;
        };
        let arguments = &value[open + 1..close.min(value.len())];
        let dropped = match arguments.split_once(',') {
            // Most second arguments are neither zero nor the first: tell from the text
            // before parsing numbers.
            Some((x, y))
                if !y.contains(',')
                    && !arguments.contains('(')
                    && match kind {
                        "scale" => true,
                        _ => matches!(
                            y.trim().trim_start_matches(['+', '-']).as_bytes().first(),
                            Some(b'0' | b'.')
                        ),
                    } =>
            {
                if kind == "scale" && x.trim() == y.trim() {
                    plain_number(x).is_some_and(|(_, unit)| unit.is_empty() || unit == "%")
                } else {
                    match (plain_number(x), plain_number(y)) {
                        (Some((x, x_unit)), Some((y, y_unit))) => match kind {
                            "scale" => {
                                let factor = |value: f64, unit: &str| match unit {
                                    "" => Some(value),
                                    "%" => Some(value / 100.0),
                                    _ => None,
                                };
                                factor(x, x_unit).is_some()
                                    && factor(x, x_unit) == factor(y, y_unit)
                            }
                            _ => y == 0.0 && y_unit != "%",
                        },
                        _ => false,
                    }
                }
            }
            _ => false,
        };
        if dropped && index < 32 {
            bits |= 1 << index;
        }
        index += 1;
    }
    bits
}

/// A number and its unit (`""`, `"%"` or a dimension), as CSS writes them, or `None`.
fn plain_number(text: &str) -> Option<(f64, &str)> {
    let text = text.trim();
    let bytes = text.as_bytes();
    let mut end = 0;
    if matches!(bytes.first(), Some(b'+' | b'-')) {
        end += 1;
    }
    let digits = |from: usize| {
        from + bytes[from..]
            .iter()
            .take_while(|b| b.is_ascii_digit())
            .count()
    };
    end = digits(end);
    if bytes.get(end) == Some(&b'.') {
        end = digits(end + 1);
    }
    // An exponent only when digits follow it (`1e3`, not the `e` of `1em`).
    if matches!(bytes.get(end), Some(b'e' | b'E')) {
        let sign = usize::from(matches!(bytes.get(end + 1), Some(b'+' | b'-')));
        let exponent_end = digits(end + 1 + sign);
        if exponent_end > end + 1 + sign {
            end = exponent_end;
        }
    }
    let number = text[..end].parse::<f64>().ok()?;
    let unit = &text[end..];
    unit.bytes()
        .all(|b| b.is_ascii_alphabetic() || b == b'%')
        .then_some((number, unit))
}

/// Stylo's serialization of a `transform` with the second argument of each
/// two-argument `scale()`, `translate()` and `skew()` the source had (see
/// `transform_two_arguments`), as Chromium serializes it. `None` when nothing changes.
pub(in crate::stylo) fn chromium_transform_arguments(
    stylo: &str,
    two_arguments: u32,
) -> Option<String> {
    if two_arguments == 0 {
        return None;
    }
    let mut out = String::with_capacity(stylo.len() + 8);
    let mut copied = 0;
    let mut index = 0;
    let mut at = 0;
    while let Some(open) = stylo[at..].find('(').map(|i| at + i) {
        // Bytes, not chars: `+ 1` past a non-ASCII char would land inside it.
        let name_start = stylo.as_bytes()[..open]
            .iter()
            .rposition(|b| !(b.is_ascii_alphanumeric() || *b == b'-'))
            .map_or(0, |i| i + 1);
        let name = &stylo[name_start..open];
        // The `)` that closes it.
        let mut depth = 0usize;
        let close = stylo[open..]
            .bytes()
            .position(|b| {
                match b {
                    b'(' => depth += 1,
                    b')' => depth -= 1,
                    _ => {}
                }
                depth == 0
            })
            .map_or(stylo.len(), |i| open + i);
        at = close;
        let second = match name {
            "scale" => None,
            "translate" => Some("0px"),
            "skew" => Some("0deg"),
            _ => continue,
        };
        let wanted = index < 32 && two_arguments & (1 << index) != 0;
        index += 1;
        let argument = &stylo[open + 1..close];
        if !wanted || argument.contains(',') || close == stylo.len() {
            continue;
        }
        out.push_str(&stylo[copied..close]);
        out.push_str(", ");
        out.push_str(second.unwrap_or(argument));
        copied = close;
    }
    if copied == 0 {
        return None;
    }
    out.push_str(&stylo[copied..]);
    Some(out)
}

/// The items of an SVG length value (`stroke-width`, `stroke-dashoffset`,
/// `stroke-dasharray`) written as unitless numbers: bit `i` for the `i`-th item. Stylo's
/// Servo build parses them as pixels and serializes `2px`; Chromium keeps `2` (see
/// `chromium_unitless`).
pub(in crate::stylo) fn unitless_items(value: &str) -> u32 {
    if !super::is_chromium() {
        return 0;
    }
    let mut bits = 0u32;
    let mut index = 0;
    let mut parser = Parser::new(value);
    while let Ok(token) = parser.next() {
        match token {
            cssparser::Token::Comma => continue,
            cssparser::Token::Number { .. } if index < 32 => bits |= 1 << index,
            cssparser::Token::Function(_) => {
                let _ = parser.parse_nested_block(|nested| {
                    while nested.next().is_ok() {}
                    Ok::<(), cssparser::ParseError<()>>(())
                });
            }
            _ => {}
        }
        index += 1;
    }
    bits
}

/// Stylo's serialization of an SVG length value with the items the source gave as
/// unitless numbers (see `unitless_items`) without their `px`, as Chromium serializes
/// them. `None` when nothing changes.
pub(in crate::stylo) fn chromium_unitless(stylo: &str, unitless: u32) -> Option<String> {
    if unitless == 0 || !stylo.contains("px") {
        return None;
    }
    let out: Vec<&str> = stylo
        .split(", ")
        .enumerate()
        .map(|(i, item)| match item.strip_suffix("px") {
            Some(number) if i < 32 && unitless & (1 << i) != 0 => number,
            _ => item,
        })
        .collect();
    Some(out.join(", "))
}
