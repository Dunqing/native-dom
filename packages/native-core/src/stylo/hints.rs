//! Presentational hints: the style legacy HTML attributes (`bgcolor`, `width`,
//! `cellpadding`, ...) and SVG presentation attributes (`fill`, `stroke-width`, ...) map
//! to, cascaded below author styles.
//! <https://html.spec.whatwg.org/multipage/rendering.html#presentational-hints>
//!
//! Adapted from Blitz's `blitz-dom/src/stylo/presentational_hints.rs` and `svg_attrs.rs`
//! (MIT OR Apache-2.0). Not mapped: the SVG `transform` attribute, which needs an SVG
//! transform-list parser.

use cssparser::Parser;
use html5ever::{ns, LocalName, Namespace};
use rustc_hash::{FxHashMap, FxHasher};
use selectors::matching::QuirksMode;
use std::hash::{Hash, Hasher};
use style::parser::ParserContext;
use style::properties::{
    Importance, PropertyDeclaration, PropertyDeclarationBlock, PropertyId,
    SourcePropertyDeclaration,
};
use style::servo_arc::Arc;
use style::shared_lock::{Locked, SharedRwLock};
use style::stylesheets::{CssRuleType, Origin, UrlExtraData};
use style::values::generics::{length::Size, NonNegative};
use style::values::specified::svg::DProperty;
use style::values::specified::svg_path::SVGPathData;
use style::values::specified::{Color, LengthPercentage, Margin, NoCalcLength, NoCalcPercentage};
use style_traits::ParsingMode;

fn px(px: f32) -> LengthPercentage {
    LengthPercentage::Length(NoCalcLength::from_px(px))
}

fn size(length: LengthPercentage) -> Size<NonNegative<LengthPercentage>> {
    Size::LengthPercentage(NonNegative(length))
}

/// The HTML rules for parsing non-negative integers.
fn parse_pixels(value: &str) -> Option<u32> {
    style::servo::attr::parse_unsigned_integer(value.chars()).ok()
}

/// The HTML rules for parsing dimension values; `ignoring_zero` drops a zero.
fn parse_dimension(value: &str, ignoring_zero: bool) -> Option<LengthPercentage> {
    use style::servo::attr::{parse_length, parse_nonzero_length, LengthOrPercentageOrAuto};
    let parsed = if ignoring_zero {
        parse_nonzero_length(value)
    } else {
        parse_length(value)
    };
    match parsed {
        LengthOrPercentageOrAuto::Length(length) => Some(px(length.to_f32_px())),
        LengthOrPercentageOrAuto::Percentage(fraction) => Some(LengthPercentage::Percentage(
            NoCalcPercentage::new(fraction),
        )),
        LengthOrPercentageOrAuto::Auto => None,
    }
}

/// The rules for parsing a legacy font size (1 to 7, absolute or relative to 3).
fn parse_legacy_font_size(value: &str) -> Option<u8> {
    use style::str::{read_numbers, HTML_SPACE_CHARACTERS};
    let mut chars = value
        .trim_start_matches(HTML_SPACE_CHARACTERS)
        .chars()
        .peekable();
    let sign = chars.next_if(|&c| matches!(c, '+' | '-'));
    let number = match read_numbers(chars) {
        (Some(number), _) => number,
        (None, 0) => return None,
        (None, _) => i64::MAX,
    };
    let size = match sign {
        Some('+') => number.saturating_add(3),
        Some('-') => 3 - number,
        _ => number,
    };
    Some(size.clamp(1, 7) as u8)
}

fn parse_declaration(
    property: &str,
    value: &str,
    url: &UrlExtraData,
    mode: ParsingMode,
    out: &mut SourcePropertyDeclaration,
) {
    let mut context = ParserContext::new(
        Origin::Author,
        url,
        Some(CssRuleType::Style),
        mode,
        QuirksMode::NoQuirks,
        Default::default(),
        None,
        None,
        Default::default(),
    );
    let Ok(property_id) = PropertyId::parse(property, &context) else {
        return;
    };
    let mut parser = Parser::new(value);
    if PropertyDeclaration::parse_into(out, property_id, &mut context, &mut parser).is_err() {
        out.declarations.clear();
    }
}

/// SVG presentation attributes that map to a CSS property of the same name on
/// element `tag` (lowercased, as the store keeps names).
/// <https://svgwg.org/svg2-draft/styling.html#PresentationAttributes>, as Chromium maps
/// them (`white-space` and `font-size-adjust` aren't); the ones naming properties Stylo
/// parses only for Gecko are left out.
fn is_svg_presentation_attribute(tag: &str, name: &str) -> bool {
    match name {
        "alignment-baseline" | "baseline-shift" | "clip-path" | "color" | "cursor"
        | "direction" | "display" | "dominant-baseline" | "fill-opacity" | "fill-rule"
        | "filter" | "font-family" | "font-size" | "font-stretch" | "font-style"
        | "font-variant" | "font-weight" | "image-rendering" | "letter-spacing" | "mask"
        | "mask-type" | "opacity" | "overflow" | "pointer-events" | "stroke"
        | "stroke-dasharray" | "stroke-dashoffset" | "stroke-linecap" | "stroke-linejoin"
        | "stroke-miterlimit" | "stroke-opacity" | "stroke-width" | "text-decoration"
        | "text-overflow" | "text-rendering" | "transform-origin" | "unicode-bidi"
        | "visibility" | "word-spacing" | "writing-mode" => true,
        "fill" => !matches!(
            tag,
            "animate" | "animatemotion" | "animatetransform" | "set"
        ),
        "cx" | "cy" => matches!(tag, "circle" | "ellipse"),
        "r" => tag == "circle",
        "rx" | "ry" => matches!(tag, "ellipse" | "rect"),
        "x" | "y" | "width" | "height" => {
            matches!(tag, "rect" | "image" | "foreignobject" | "svg")
        }
        "d" => tag == "path",
        _ => false,
    }
}

/// The SVG root's `width`/`height`: any CSS length-percentage, unitless meaning px.
fn parse_svg_size(value: &str) -> Option<LengthPercentage> {
    let value = value.trim();
    if let Some(number) = value.strip_suffix('%') {
        let val: f32 = number.trim().parse().ok()?;
        return (val >= 0.0)
            .then(|| LengthPercentage::Percentage(NoCalcPercentage::new(val / 100.0)));
    }
    let number_len = value
        .trim_end_matches(|c: char| c.is_ascii_alphabetic())
        .len();
    let (number, unit) = value.split_at(number_len);
    let val: f32 = number.trim().parse().ok().filter(|v| *v >= 0.0)?;
    let length = if unit.is_empty() {
        NoCalcLength::from_px(val)
    } else {
        NoCalcLength::parse_dimension_with_flags(ParsingMode::DEFAULT, false, val, unit).ok()?
    };
    Some(LengthPercentage::Length(length))
}

/// Collects hint declarations, from typed values or CSS text.
struct Hints<'u> {
    block: PropertyDeclarationBlock,
    scratch: SourcePropertyDeclaration,
    url: &'u UrlExtraData,
}

impl Hints<'_> {
    fn add(&mut self, declaration: PropertyDeclaration) {
        self.block.push(declaration, Importance::Normal);
    }

    fn css_with(&mut self, property: &str, value: &str, mode: ParsingMode) {
        parse_declaration(property, value, self.url, mode, &mut self.scratch);
        for declaration in self.scratch.drain().declarations {
            self.block.push(declaration, Importance::Normal);
        }
    }

    fn css(&mut self, property: &str, value: &str) {
        self.css_with(property, value, ParsingMode::DEFAULT);
    }

    fn length(&mut self, property: &str, length: LengthPercentage) {
        let declaration = match property {
            "width" => PropertyDeclaration::Width(size(length)),
            "height" => PropertyDeclaration::Height(size(length)),
            "margin-left" => PropertyDeclaration::MarginLeft(Margin::LengthPercentage(length)),
            "margin-right" => PropertyDeclaration::MarginRight(Margin::LengthPercentage(length)),
            "margin-top" => PropertyDeclaration::MarginTop(Margin::LengthPercentage(length)),
            "margin-bottom" => PropertyDeclaration::MarginBottom(Margin::LengthPercentage(length)),
            _ => unreachable!("not a hint length property: {property}"),
        };
        self.add(declaration);
    }

    fn legacy_color(&mut self, properties: &[&str], value: &str) {
        let Ok(color) = style::servo::attr::parse_legacy_color(value) else {
            return;
        };
        for property in properties {
            let color = Color::from_absolute_color(color);
            let declaration = match *property {
                "color" => {
                    PropertyDeclaration::Color(style::values::specified::ColorPropertyValue(color))
                }
                "background-color" => PropertyDeclaration::BackgroundColor(color),
                "border-color" => {
                    self.add(PropertyDeclaration::BorderTopColor(color.clone()));
                    self.add(PropertyDeclaration::BorderRightColor(color.clone()));
                    self.add(PropertyDeclaration::BorderBottomColor(color.clone()));
                    PropertyDeclaration::BorderLeftColor(color)
                }
                _ => unreachable!("not a hint color property: {property}"),
            };
            self.add(declaration);
        }
    }

    fn url(&mut self, property: &str, value: &str) {
        let mut quoted = String::new();
        if cssparser::serialize_string(value.trim(), &mut quoted).is_ok() {
            self.css(property, &format!("url({quoted})"));
        }
    }

    fn finish(self) -> Option<PropertyDeclarationBlock> {
        (!self.block.is_empty()).then_some(self.block)
    }
}

fn find_attr<'a>(attrs: &'a [(LocalName, String)], name: &str) -> Option<&'a str> {
    attrs
        .iter()
        .find(|(n, _)| &**n == name)
        .map(|(_, v)| v.as_str())
}

fn eq(value: &str, keyword: &str) -> bool {
    value.eq_ignore_ascii_case(keyword)
}

/// `align` on `div`, `p` and table parts: `-webkit-` keywords for left, right and center.
fn legacy_block_align(hints: &mut Hints, value: &str, table_part: bool) {
    let keyword = if eq(value, "center") || eq(value, "middle") {
        "-webkit-center"
    } else if eq(value, "left") {
        "-webkit-left"
    } else if eq(value, "right") {
        "-webkit-right"
    } else if table_part && eq(value, "absmiddle") {
        "center"
    } else {
        value
    };
    hints.css("text-align", keyword);
}

/// `align` on images and embedded content: float and vertical-align.
fn replaced_align(hints: &mut Hints, value: &str) {
    if eq(value, "left") || eq(value, "right") {
        hints.css("float", &value.to_ascii_lowercase());
        hints.css("vertical-align", "top");
        return;
    }
    let vertical = if eq(value, "absmiddle") || eq(value, "abscenter") {
        "middle"
    } else if eq(value, "absbottom") {
        "bottom"
    } else if eq(value, "top") {
        "top"
    } else if eq(value, "bottom") || eq(value, "baseline") {
        "baseline"
    } else if eq(value, "texttop") {
        "text-top"
    } else {
        // Chromium maps center and middle to -webkit-baseline-middle, which Stylo
        // parses only for Gecko.
        return;
    };
    hints.css("vertical-align", vertical);
}

/// The sides (top, right, bottom, left) a table's `frame` value shows, or `None` for an
/// invalid value.
fn frame_sides(value: &str) -> Option<[bool; 4]> {
    let value = value.to_ascii_lowercase();
    Some(match value.as_str() {
        "void" => [false; 4],
        "above" => [true, false, false, false],
        "below" => [false, false, true, false],
        "hsides" => [true, false, true, false],
        "lhs" => [false, false, false, true],
        "rhs" => [false, true, false, false],
        "vsides" => [false, true, false, true],
        "box" | "border" => [true; 4],
        _ => return None,
    })
}

/// The borders a table gives its cells, as Chromium decides them from `rules`, `border`
/// and `bordercolor`.
fn cell_borders(hints: &mut Hints, attrs: &[(LocalName, String)], has_border: bool) {
    let attr = |name| find_attr(attrs, name);
    let rules = attr("rules").map(str::to_ascii_lowercase);
    let (sides, style): (&[&str], &str) = match rules.as_deref() {
        Some("all") => (&["top", "right", "bottom", "left"], "solid"),
        Some("cols") => (&["right", "left"], "solid"),
        Some("rows") => (&["top", "bottom"], "solid"),
        Some(_) => return,
        None if !has_border => return,
        None if attr("bordercolor").is_some() => (&["top", "right", "bottom", "left"], "solid"),
        None => (&["top", "right", "bottom", "left"], "inset"),
    };
    for side in sides {
        hints.css(&format!("border-{side}-width"), "1px");
        hints.css(&format!("border-{side}-style"), style);
    }
    // Cells take the table's bordercolor; otherwise their border color is inherited.
    match attr("bordercolor") {
        Some(color) if style::servo::attr::parse_legacy_color(color).is_ok() => {
            hints.legacy_color(&["border-color"], color);
        }
        _ => {
            for side in sides {
                hints.css(&format!("border-{side}-color"), "inherit");
            }
        }
    }
}

/// An element's hint declarations, and for a table the declarations (padding from
/// `cellpadding`, borders from `border` and `rules`) it gives its cells. Empty blocks are
/// `None`.
fn compute(
    local: &LocalName,
    namespace: &Namespace,
    attrs: &[(LocalName, String)],
    url: &UrlExtraData,
) -> (
    Option<PropertyDeclarationBlock>,
    Option<PropertyDeclarationBlock>,
) {
    let new_hints = || Hints {
        block: PropertyDeclarationBlock::new(),
        scratch: SourcePropertyDeclaration::default(),
        url,
    };
    let mut hints = new_hints();
    let attr = |name| find_attr(attrs, name);
    let tag = &**local;
    if *namespace == ns!(svg) {
        svg_hints(&mut hints, tag, attrs);
        return (hints.finish(), None);
    }
    if *namespace != ns!(html) {
        return (None, None);
    }
    let is_image_input = tag == "input" && attr("type").is_some_and(|t| eq(t, "image"));
    let is_table_part = matches!(
        tag,
        "td" | "th" | "tr" | "thead" | "tbody" | "tfoot" | "col" | "colgroup"
    );
    // `<canvas>` isn't among them: its width and height attributes set its natural size
    // and give it an aspect ratio only (HTML's rendering section, Chromium's
    // `HTMLCanvasElement`).
    let is_embedded = is_image_input
        || matches!(
            tag,
            "iframe" | "embed" | "video" | "object" | "img" | "marquee"
        );
    // A table's border attribute: a non-negative integer, 1 when it isn't one (Chromium's
    // `ParseBorderWidthAttribute`).
    let table_border = (tag == "table")
        .then(|| attr("border"))
        .flatten()
        .map(|value| parse_pixels(value).unwrap_or(1));
    // A valid frame value styles the table's border sides itself (Chromium).
    let table_frame = (tag == "table")
        .then(|| attr("frame"))
        .flatten()
        .and_then(frame_sides);

    if let Some(ratio) = attribute_aspect_ratio(tag, is_image_input, attrs) {
        hints.css("aspect-ratio", &ratio);
    }

    for (name, value) in attrs {
        let name = &**name;
        let value = value.as_str();
        match name {
            "align" => match tag {
                "div" | "p" => legacy_block_align(&mut hints, value, false),
                _ if is_table_part => legacy_block_align(&mut hints, value, true),
                "caption" => {
                    if eq(value, "top") || eq(value, "bottom") {
                        hints.css("caption-side", &value.to_ascii_lowercase());
                    }
                }
                "img" | "iframe" | "object" | "embed" => replaced_align(&mut hints, value),
                "input" => {
                    if is_image_input {
                        replaced_align(&mut hints, value);
                    }
                }
                "table" => {
                    if eq(value, "left") || eq(value, "right") {
                        hints.css("float", &value.to_ascii_lowercase());
                    } else if eq(value, "center") {
                        hints.css("margin-left", "auto");
                        hints.css("margin-right", "auto");
                    }
                }
                "legend" => {
                    hints.css(
                        "text-align",
                        if eq(value, "middle") { "center" } else { value },
                    );
                    for keyword in ["left", "right", "center"] {
                        if eq(value, keyword) {
                            hints.css("justify-self", keyword);
                        }
                    }
                }
                "hr" => {
                    let (left, right) = if eq(value, "left") {
                        ("0", "auto")
                    } else if eq(value, "right") {
                        ("auto", "0")
                    } else {
                        ("auto", "auto")
                    };
                    hints.css("margin-left", left);
                    hints.css("margin-right", right);
                }
                _ => hints.css(
                    "text-align",
                    if eq(value, "middle") { "center" } else { value },
                ),
            },
            "valign"
                if matches!(
                    tag,
                    "thead" | "tbody" | "tfoot" | "tr" | "td" | "th" | "col" | "colgroup"
                ) =>
            {
                let keyword = value.to_ascii_lowercase();
                if matches!(keyword.as_str(), "top" | "middle" | "bottom" | "baseline") {
                    hints.css("vertical-align", &keyword);
                }
            }
            "width" | "height" => {
                let maps = if name == "width" {
                    is_embedded || matches!(tag, "table" | "col" | "colgroup" | "td" | "th" | "hr")
                } else {
                    is_embedded
                        || matches!(
                            tag,
                            "table" | "thead" | "tbody" | "tfoot" | "tr" | "td" | "th"
                        )
                };
                if maps {
                    let ignoring_zero =
                        matches!(tag, "td" | "th") || (name == "width" && tag == "table");
                    if let Some(length) = parse_dimension(value, ignoring_zero) {
                        hints.length(name, length);
                    }
                }
            }
            "hspace" | "vspace"
                if is_image_input || matches!(tag, "embed" | "img" | "object" | "marquee") =>
            {
                if let Some(length) = parse_dimension(value, false) {
                    let sides = if name == "hspace" {
                        ["margin-left", "margin-right"]
                    } else {
                        ["margin-top", "margin-bottom"]
                    };
                    for side in sides {
                        hints.length(side, length.clone());
                    }
                }
            }
            "border" if is_image_input || matches!(tag, "img" | "object") => {
                let width = parse_pixels(value).unwrap_or(0);
                hints.css("border-width", &format!("{width}px"));
                hints.css("border-style", "solid");
            }
            "border" if tag == "table" => {
                let width = table_border.unwrap_or(0);
                hints.css("border-width", &format!("{width}px"));
                if width > 0 && attr("bordercolor").is_none() && table_frame.is_none() {
                    hints.css("border-style", "outset");
                }
            }
            "frame" if tag == "table" => {
                if let Some(sides) = table_frame {
                    hints.css("border-width", "thin");
                    for (side, shown) in ["top", "right", "bottom", "left"].iter().zip(sides) {
                        let style = if shown { "solid" } else { "hidden" };
                        hints.css(&format!("border-{side}-style"), style);
                    }
                }
            }
            "bordercolor" if tag == "table" => {
                hints.legacy_color(&["border-color"], value);
                if table_border.is_some_and(|w| w > 0) && table_frame.is_none() {
                    hints.css("border-style", "solid");
                }
            }
            "frameborder" if tag == "iframe" => {
                let number: String = value
                    .trim_start()
                    .chars()
                    .take_while(char::is_ascii_digit)
                    .collect();
                if number.parse::<u32>().unwrap_or(0) == 0 {
                    hints.css("border-width", "0px");
                }
            }
            "color" if tag == "font" => hints.legacy_color(&["color"], value),
            "face" if tag == "font" => hints.css("font-family", value),
            "size" if tag == "font" => {
                if let Some(size) = parse_legacy_font_size(value) {
                    hints.add(PropertyDeclaration::FontSize(
                        style::values::specified::FontSize::from_html_size(size),
                    ));
                }
            }
            "color" if tag == "hr" => {
                hints.css("border-style", "solid");
                hints.legacy_color(&["border-color", "background-color"], value);
            }
            "noshade" if tag == "hr" && attr("color").is_none() => {
                hints.css("border-style", "solid");
                hints.css("border-color", "gray");
                hints.css("background-color", "gray");
            }
            "size" if tag == "hr" => {
                // Chromium: anything but an integer above 1 is 0.
                let size = parse_pixels(value).unwrap_or(0);
                if size <= 1 {
                    hints.css("border-bottom-width", "0px");
                } else {
                    hints.length("height", px((size - 2) as f32));
                }
            }
            "marginwidth" | "marginheight" | "leftmargin" | "topmargin" if tag == "body" => {
                if let Some(margin) = parse_pixels(value) {
                    // Chromium maps leftmargin like marginwidth, topmargin like marginheight.
                    let sides = match name {
                        "marginwidth" | "leftmargin" => ["margin-left", "margin-right"],
                        _ => ["margin-top", "margin-bottom"],
                    };
                    for side in sides {
                        hints.length(side, px(margin as f32));
                    }
                }
            }
            "text" if tag == "body" => hints.legacy_color(&["color"], value),
            "background" if tag == "body" || tag == "table" || is_table_part => {
                if !value.trim().is_empty() {
                    hints.url("background-image", value);
                }
            }
            "cellspacing" if tag == "table" => {
                if let Some(spacing) = parse_pixels(value) {
                    hints.css("border-spacing", &format!("{spacing}px"));
                }
            }
            "bgcolor" if matches!(tag, "body" | "table" | "marquee") || is_table_part => {
                hints.legacy_color(&["background-color"], value);
            }
            "nowrap" if matches!(tag, "td" | "th") => hints.css("text-wrap-mode", "nowrap"),
            "wrap" if tag == "pre" => hints.css("text-wrap-mode", "wrap"),
            "wrap" if tag == "textarea" && eq(value, "off") => {
                hints.css("text-wrap-mode", "nowrap");
                hints.css("overflow-wrap", "normal");
            }
            "type" if matches!(tag, "ol" | "ul" | "li") => {
                // Case matters for the ordinal types and not for the bullet types; ol
                // takes only ordinal types and ul only bullets, as in Chromium.
                let ordinal = match value {
                    "1" => "decimal",
                    "a" => "lower-alpha",
                    "A" => "upper-alpha",
                    "i" => "lower-roman",
                    "I" => "upper-roman",
                    _ => "",
                };
                let bullet = ["disc", "circle", "square", "none"]
                    .into_iter()
                    .find(|k| eq(value, k))
                    .unwrap_or("");
                let keyword = match tag {
                    "ol" => ordinal,
                    "ul" => bullet,
                    _ if ordinal.is_empty() => bullet,
                    _ => ordinal,
                };
                if !keyword.is_empty() {
                    hints.css("list-style-type", keyword);
                }
            }
            "clear" if tag == "br" => {
                let keyword = if eq(value, "all") || eq(value, "both") {
                    "both"
                } else if eq(value, "left") {
                    "left"
                } else if eq(value, "right") {
                    "right"
                } else {
                    ""
                };
                if !keyword.is_empty() {
                    hints.css("clear", keyword);
                }
            }
            // Chromium; it also sets `-webkit-line-break: after-white-space`, which
            // Stylo doesn't parse.
            "contenteditable" => {
                let plaintext = eq(value, "plaintext-only");
                if value.is_empty() || eq(value, "true") || plaintext {
                    hints.css("overflow-wrap", "break-word");
                    if plaintext {
                        hints.css("white-space-collapse", "preserve");
                    }
                }
            }
            "draggable" if eq(value, "true") => hints.css("user-select", "none"),
            _ => {}
        }
    }
    let mut cell = new_hints();
    if tag == "table" {
        if let Some(padding) = attr("cellpadding").and_then(parse_pixels) {
            cell.css("padding", &format!("{padding}px"));
        }
        cell_borders(&mut cell, attrs, table_border.is_some_and(|w| w > 0));
    }
    (hints.finish(), cell.finish())
}

/// The `aspect-ratio: auto w / h` hint the width and height attributes give an `<img>`,
/// `<video>`, `<input type=image>` (both absolute lengths, as the rules for parsing
/// dimension values read them) or `<canvas>` (both non-negative integers), as Chromium's
/// `ApplyAspectRatioToStyle` and `ApplyIntegerAspectRatioToStyle` map them. A zero side
/// still maps; the degenerate ratio behaves as `auto`.
fn attribute_aspect_ratio(
    tag: &str,
    is_image_input: bool,
    attrs: &[(LocalName, String)],
) -> Option<String> {
    let (width, height) = (find_attr(attrs, "width")?, find_attr(attrs, "height")?);
    let (width, height) = if tag == "canvas" {
        (parse_pixels(width)? as f32, parse_pixels(height)? as f32)
    } else if is_image_input || matches!(tag, "img" | "video") {
        use style::servo::attr::{parse_length, LengthOrPercentageOrAuto};
        let absolute = |value| match parse_length(value) {
            LengthOrPercentageOrAuto::Length(length) => Some(length.to_f32_px()),
            _ => None,
        };
        (absolute(width)?, absolute(height)?)
    } else {
        return None;
    };
    Some(format!("auto {width} / {height}"))
}

fn svg_hints(hints: &mut Hints, tag: &str, attrs: &[(LocalName, String)]) {
    for (name, value) in attrs {
        let name = &**name;
        let value = value.as_str();
        if tag == "svg" && matches!(name, "width" | "height") {
            if let Some(length) = parse_svg_size(value) {
                hints.length(name, length);
            }
        } else if name == "d" && tag == "path" {
            // Chromium: the path up to the first error, with relative commands made
            // absolute; none when nothing parses.
            let (path, _) = SVGPathData::parse_bytes(value.as_bytes());
            hints.add(PropertyDeclaration::D(if path.commands().is_empty() {
                DProperty::None
            } else {
                DProperty::Path(path.normalize(false))
            }));
        } else if is_svg_presentation_attribute(tag, name) {
            hints.css_with(name, value, ParsingMode::ALLOW_UNITLESS_LENGTH);
        }
    }
}

/// Whether the attribute `name` can add to the hints of an element named `tag` in the HTML
/// (`svg` false) or SVG namespace: a superset of the attributes `compute` reads, so
/// the hints are a function of the element's name and these attributes alone.
pub(super) fn is_hint_attr(tag: &str, svg: bool, name: &str) -> bool {
    if svg {
        return (tag == "svg" && matches!(name, "width" | "height"))
            || is_svg_presentation_attribute(tag, name);
    }
    match name {
        "align" | "valign" | "width" | "height" | "hspace" | "vspace" | "border"
        | "bordercolor" | "frameborder" | "color" | "face" | "size" | "noshade" | "marginwidth"
        | "marginheight" | "leftmargin" | "topmargin" | "text" | "background" | "cellspacing"
        | "cellpadding" | "rules" | "bgcolor" | "nowrap" | "wrap" | "frame" | "contenteditable"
        | "draggable" => true,
        "type" => matches!(tag, "ol" | "ul" | "li" | "input"),
        "clear" => tag == "br",
        _ => false,
    }
}

/// One element's hint blocks, as shared Stylo declaration blocks.
pub(super) type HintBlocks = (
    Option<Arc<Locked<PropertyDeclarationBlock>>>,
    Option<Arc<Locked<PropertyDeclarationBlock>>>,
);

struct CachedHints {
    local: LocalName,
    namespace: Namespace,
    attrs: Box<[(LocalName, Box<str>)]>,
    blocks: HintBlocks,
}

/// Interned hint blocks, keyed by the element's name and its hint attributes, so equal
/// elements get the same `Arc`s: Stylo's style sharing compares hints by pointer
/// (`sharing/checks.rs`, `have_same_presentational_hints`), and a block per element
/// kept every hinted element from sharing its computed values.
#[derive(Default)]
pub(super) struct HintCache {
    buckets: FxHashMap<u64, Vec<CachedHints>>,
    len: usize,
    prune_at: usize,
}

impl HintCache {
    /// The hint blocks of an element named `local` in `namespace` with `attrs`.
    pub(super) fn blocks(
        &mut self,
        local: &LocalName,
        namespace: &Namespace,
        attrs: &[(LocalName, String)],
        lock: &SharedRwLock,
        url: &UrlExtraData,
    ) -> HintBlocks {
        let svg = *namespace == ns!(svg);
        if !svg && *namespace != ns!(html) {
            return (None, None);
        }
        let tag = &**local;
        let relevant = |(name, _): &&(LocalName, String)| is_hint_attr(tag, svg, name);
        if !attrs.iter().any(|attr| relevant(&attr)) {
            return (None, None);
        }
        let mut hasher = FxHasher::default();
        local.hash(&mut hasher);
        namespace.hash(&mut hasher);
        for (name, value) in attrs.iter().filter(relevant) {
            name.hash(&mut hasher);
            value.hash(&mut hasher);
        }
        let key = hasher.finish();
        if let Some(found) = self.buckets.get(&key).and_then(|bucket| {
            bucket.iter().find(|cached| {
                cached.local == *local
                    && cached.namespace == *namespace
                    && cached
                        .attrs
                        .iter()
                        .map(|(n, v)| (n, &**v))
                        .eq(attrs.iter().filter(relevant).map(|(n, v)| (n, v.as_str())))
            })
        }) {
            return found.blocks.clone();
        }
        let (hints, cell) = compute(local, namespace, attrs, url);
        let blocks: HintBlocks = (
            hints.map(|block| Arc::new(lock.wrap(block))),
            cell.map(|block| Arc::new(lock.wrap(block))),
        );
        if self.len >= self.prune_at {
            self.prune();
        }
        self.buckets.entry(key).or_default().push(CachedHints {
            local: local.clone(),
            namespace: namespace.clone(),
            attrs: attrs
                .iter()
                .filter(relevant)
                .map(|(n, v)| (n.clone(), Box::from(v.as_str())))
                .collect(),
            blocks: blocks.clone(),
        });
        self.len += 1;
        blocks
    }

    /// Drops the entries no element or rule node holds any more, then lets the cache
    /// double before the next pass.
    fn prune(&mut self) {
        let unused = |block: &Option<Arc<_>>| block.as_ref().is_none_or(Arc::is_unique);
        self.buckets.retain(|_, bucket| {
            bucket.retain(|cached| !(unused(&cached.blocks.0) && unused(&cached.blocks.1)));
            !bucket.is_empty()
        });
        self.len = self.buckets.values().map(Vec::len).sum();
        self.prune_at = (self.len * 2).max(1024);
    }
}
