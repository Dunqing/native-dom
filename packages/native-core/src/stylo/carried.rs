//! Properties Stylo's Servo build does not parse (it implements them for Gecko only)
//! that real test suites read, carried in custom properties so they cascade and
//! getComputedStyle reports them as Chromium does.
//!
//! Each carried longhand `name` lives in the custom property `--_nd-name`, registered
//! in the UA sheet with `@property` so it inherits (or not) like the real property and
//! Stylo computes its value. Declarations of the longhands and of the `scroll-margin`
//! and `scroll-padding` shorthands are rewritten to their carriers before Stylo parses
//! them, and CSSOM serialization turns the carriers back into the real names.
//!
//! The other Gecko-only properties are not carried: Stylo drops their declarations and
//! they compute to "" (see docs/design/stylo-servo-gaps.md).

use std::borrow::Cow;

/// The prefix of every carrier's name.
pub(super) const PREFIX: &str = "--_nd-";

/// A carried longhand: its name, the `@property` syntax and initial value of its
/// carrier, whether it inherits, and the value getComputedStyle reports when the
/// carrier holds no value (a carrier with the universal syntax has no initial value).
struct Carried {
    name: &'static str,
    syntax: &'static str,
    initial: Option<&'static str>,
    inherits: bool,
    computed_initial: &'static str,
}

const fn non_inherited(name: &'static str, syntax: &'static str, initial: &'static str) -> Carried {
    Carried {
        name,
        syntax,
        initial: Some(initial),
        inherits: false,
        computed_initial: initial,
    }
}

const CARRIED: &[Carried] = &[
    non_inherited("scroll-margin-top", "<length>", "0px"),
    non_inherited("scroll-margin-right", "<length>", "0px"),
    non_inherited("scroll-margin-bottom", "<length>", "0px"),
    non_inherited("scroll-margin-left", "<length>", "0px"),
    non_inherited("scroll-padding-top", "auto | <length-percentage>", "auto"),
    non_inherited("scroll-padding-right", "auto | <length-percentage>", "auto"),
    non_inherited(
        "scroll-padding-bottom",
        "auto | <length-percentage>",
        "auto",
    ),
    non_inherited("scroll-padding-left", "auto | <length-percentage>", "auto"),
    // The logical longhands, in `LOGICAL` order; see `Group`.
    non_inherited("scroll-margin-block-start", "<length>", "0px"),
    non_inherited("scroll-margin-block-end", "<length>", "0px"),
    non_inherited("scroll-margin-inline-start", "<length>", "0px"),
    non_inherited("scroll-margin-inline-end", "<length>", "0px"),
    non_inherited(
        "scroll-padding-block-start",
        "auto | <length-percentage>",
        "auto",
    ),
    non_inherited(
        "scroll-padding-block-end",
        "auto | <length-percentage>",
        "auto",
    ),
    non_inherited(
        "scroll-padding-inline-start",
        "auto | <length-percentage>",
        "auto",
    ),
    non_inherited(
        "scroll-padding-inline-end",
        "auto | <length-percentage>",
        "auto",
    ),
    // `stable both-edges` is two keywords, which no registered syntax but the universal
    // one accepts.
    Carried {
        name: "scrollbar-gutter",
        syntax: "*",
        initial: None,
        inherits: false,
        computed_initial: "auto",
    },
    non_inherited("content-visibility", "visible | auto | hidden", "visible"),
    // Chromium also accepts `auto` (its UA sheet gives textareas `resize: auto`), which
    // computes to `both`; see `computed`.
    non_inherited(
        "resize",
        "none | both | horizontal | vertical | block | inline | auto",
        "none",
    ),
    non_inherited("overflow-anchor", "auto | none", "auto"),
    non_inherited("field-sizing", "fixed | content", "fixed"),
    // One or two keywords (`x mandatory`, `start end`), which need the universal syntax.
    Carried {
        name: "scroll-snap-type",
        syntax: "*",
        initial: None,
        inherits: false,
        computed_initial: "none",
    },
    Carried {
        name: "scroll-snap-align",
        syntax: "*",
        initial: None,
        inherits: false,
        computed_initial: "none",
    },
    non_inherited("scroll-snap-stop", "normal | always", "normal"),
    // The keywords stay keywords in the carrier; `computed` gives their lengths.
    Carried {
        name: "-webkit-text-stroke-width",
        syntax: "<length> | thin | medium | thick",
        initial: Some("0px"),
        inherits: true,
        computed_initial: "0px",
    },
    // `auto` and a length are two components, which need the universal syntax; the
    // carrier keeps them as specified, so getComputedStyle doesn't resolve `em` or
    // `calc()` (see docs/design/stylo-servo-gaps.md).
    Carried {
        name: "contain-intrinsic-width",
        syntax: "*",
        initial: None,
        inherits: false,
        computed_initial: "none",
    },
    Carried {
        name: "contain-intrinsic-height",
        syntax: "*",
        initial: None,
        inherits: false,
        computed_initial: "none",
    },
    Carried {
        name: "contain-intrinsic-block-size",
        syntax: "*",
        initial: None,
        inherits: false,
        computed_initial: "none",
    },
    Carried {
        name: "contain-intrinsic-inline-size",
        syntax: "*",
        initial: None,
        inherits: false,
        computed_initial: "none",
    },
    // getComputedStyle clamps it to [0, 1]; see `computed`.
    non_inherited("stop-opacity", "<number>", "1"),
];

/// The carried shorthands and their longhands: the box sides in top, right, bottom,
/// left order, or a logical axis's start and end.
const SHORTHANDS: &[(&str, &[&str])] = &[
    (
        "scroll-margin",
        &[
            "scroll-margin-top",
            "scroll-margin-right",
            "scroll-margin-bottom",
            "scroll-margin-left",
        ],
    ),
    (
        "scroll-padding",
        &[
            "scroll-padding-top",
            "scroll-padding-right",
            "scroll-padding-bottom",
            "scroll-padding-left",
        ],
    ),
    (
        "scroll-margin-block",
        &["scroll-margin-block-start", "scroll-margin-block-end"],
    ),
    (
        "scroll-margin-inline",
        &["scroll-margin-inline-start", "scroll-margin-inline-end"],
    ),
    (
        "scroll-padding-block",
        &["scroll-padding-block-start", "scroll-padding-block-end"],
    ),
    (
        "scroll-padding-inline",
        &["scroll-padding-inline-start", "scroll-padding-inline-end"],
    ),
    (
        "contain-intrinsic-size",
        &["contain-intrinsic-width", "contain-intrinsic-height"],
    ),
];

/// The logical property groups: `scroll-margin-*` and `scroll-padding-*`, each four
/// physical longhands (`PHYSICAL`) and four logical ones (`LOGICAL`) that map to them
/// by the element's writing mode.
///
/// Which of a physical side and the logical side mapped to it applies is the cascade's
/// call: the later declaration wins, as in Chromium. A carrier per pair of sides holds
/// that: a declaration of a logical side sets `l` in its four pairs, one of a physical
/// side resets its four. getComputedStyle reads the pair of the side and its mapped
/// counterpart (see `computed_side`). The pairs are hidden from CSSOM.
const GROUPS: [&str; 2] = ["scroll-margin", "scroll-padding"];
const PHYSICAL: [&str; 4] = ["top", "right", "bottom", "left"];
const LOGICAL: [&str; 4] = ["block-start", "block-end", "inline-start", "inline-end"];

/// A side of a logical property group: a physical side (an index into `PHYSICAL`) or a
/// logical one (into `LOGICAL`).
#[derive(Clone, Copy)]
enum Side {
    Physical(usize),
    Logical(usize),
}

fn group_side(name: &str) -> Option<(&'static str, Side)> {
    GROUPS.iter().find_map(|group| {
        let side = name
            .get(..group.len())
            .filter(|prefix| prefix.eq_ignore_ascii_case(group))
            .and_then(|_| name[group.len()..].strip_prefix('-'))?;
        if let Some(at) = PHYSICAL.iter().position(|p| p.eq_ignore_ascii_case(side)) {
            Some((*group, Side::Physical(at)))
        } else {
            LOGICAL
                .iter()
                .position(|l| l.eq_ignore_ascii_case(side))
                .map(|at| (*group, Side::Logical(at)))
        }
    })
}

/// The carrier that says whether the logical side `logical` applies to the physical
/// side `physical` (`l`) or the physical declaration does (no value).
fn pair_carrier(group: &str, physical: usize, logical: usize) -> String {
    format!(
        "{PREFIX}{group}-{}--{}",
        PHYSICAL[physical], LOGICAL[logical]
    )
}

/// The pair carriers a declaration of the carried longhand `name` sets with it, and
/// their values: `l` for a logical side, `initial` (no value) for a physical one.
pub(super) fn precedence(name: &str) -> Vec<(String, &'static str)> {
    match group_side(name) {
        Some((group, Side::Physical(p))) => (0..4)
            .map(|l| (pair_carrier(group, p, l), "initial"))
            .collect(),
        Some((group, Side::Logical(l))) => {
            (0..4).map(|p| (pair_carrier(group, p, l), "l")).collect()
        }
        None => Vec::new(),
    }
}

/// Whether the custom property `custom` (`--…`) is a pair carrier.
pub(super) fn is_pair_carrier(custom: &str) -> bool {
    custom.strip_prefix("--").is_some_and(is_pair_carrier_name)
}

/// `is_pair_carrier` for a custom property's name without its `--`.
pub(super) fn is_pair_carrier_name(name: &str) -> bool {
    name.strip_prefix(&PREFIX[2..]).is_some_and(|rest| {
        rest.split_once("--").is_some_and(|(side, logical)| {
            LOGICAL.contains(&logical) && matches!(group_side(side), Some((_, Side::Physical(_))))
        })
    })
}

/// getComputedStyle's value of the carried longhand `name`. `mapped` gives the
/// physical side (an index into `PHYSICAL`) of each logical side under the element's
/// writing mode, and `read` a carrier's computed value. A physical side takes the value
/// of the logical side mapped to it when the cascade put that one later; a logical side
/// reports its physical side, as Chromium does.
pub(super) fn computed_side(
    name: &str,
    mapped: [usize; 4],
    read: &dyn Fn(&str) -> String,
) -> Option<String> {
    let physical = match group_side(name) {
        None => return computed(name, &read(&carrier(name))),
        Some((_, Side::Physical(p))) => p,
        Some((_, Side::Logical(l))) => mapped[l],
    };
    let (group, _) = group_side(name)?;
    let logical = mapped.iter().position(|p| *p == physical)?;
    let side = if read(&pair_carrier(group, physical, logical)).trim() == "l" {
        LOGICAL[logical]
    } else {
        PHYSICAL[physical]
    };
    let longhand = format!("{group}-{side}");
    computed(&longhand, &read(&carrier(&longhand)))
}

fn carried(name: &str) -> Option<&'static Carried> {
    CARRIED.iter().find(|c| c.name.eq_ignore_ascii_case(name))
}

fn shorthand(name: &str) -> Option<&'static [&'static str]> {
    SHORTHANDS
        .iter()
        .find(|(shorthand, _)| shorthand.eq_ignore_ascii_case(name))
        .map(|(_, longhands)| *longhands)
}

/// Whether `name` is a carried longhand or shorthand.
pub(super) fn is_carried(name: &str) -> bool {
    carried(name).is_some() || shorthand(name).is_some()
}

/// The carried longhands of `name` (itself, for a longhand).
pub(super) fn longhands(name: &str) -> Option<Vec<&'static str>> {
    if let Some(carried) = carried(name) {
        return Some(vec![carried.name]);
    }
    shorthand(name).map(|longhands| longhands.to_vec())
}

/// The carrier of the carried longhand `name`.
pub(super) fn carrier(name: &str) -> String {
    format!("{PREFIX}{name}")
}

/// The carried longhand a carrier named `--_nd-…` stands for.
pub(super) fn carried_name(custom: &str) -> Option<&'static str> {
    let name = custom.strip_prefix(PREFIX)?;
    carried(name).map(|c| c.name)
}

/// The top-level space-separated components of `value`, without comments.
fn components(value: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut parser = cssparser::Parser::new(value);
    loop {
        parser.skip_whitespace();
        let start = parser.position();
        let Ok(token) = parser.next() else {
            break;
        };
        if matches!(
            token,
            cssparser::Token::Function(_)
                | cssparser::Token::ParenthesisBlock
                | cssparser::Token::SquareBracketBlock
                | cssparser::Token::CurlyBracketBlock
        ) {
            let _ = parser.parse_nested_block(|nested| {
                while nested.next().is_ok() {}
                Ok::<(), cssparser::ParseError<()>>(())
            });
        }
        out.push(parser.slice_from(start));
    }
    out
}

/// Expands a declaration of a carried property into its longhands' values: the value
/// itself for a longhand, the box sides for a shorthand (`None` when it has more than
/// four components). A `var()` or CSS-wide keyword applies to every longhand.
pub(super) fn expand(name: &str, value: &str) -> Option<Vec<(&'static str, String)>> {
    let value = value.trim();
    if let Some(carried) = carried(name) {
        return Some(vec![(carried.name, normalize(carried.name, value)?)]);
    }
    let longhands = shorthand(name)?;
    if is_pending(value) || super::is_css_wide_keyword(value) {
        return Some(
            longhands
                .iter()
                .map(|longhand| (*longhand, value.to_owned()))
                .collect(),
        );
    }
    let parts = components(value);
    // `contain-intrinsic-size` gives each side as `auto` and what follows it, or one
    // component.
    let grouped: Vec<&str>;
    let parts = if longhands[0] == "contain-intrinsic-width" {
        let mut sides = Vec::new();
        let mut i = 0;
        while i < parts.len() {
            let side_end = if parts[i].eq_ignore_ascii_case("auto") {
                i + 2
            } else {
                i + 1
            };
            let last = parts.get(side_end - 1)?;
            let start = parts[i].as_ptr() as usize - value.as_ptr() as usize;
            let end = last.as_ptr() as usize - value.as_ptr() as usize + last.len();
            sides.push(&value[start..end]);
            i = side_end;
        }
        grouped = sides;
        &grouped
    } else {
        &parts
    };
    let sides: Vec<&str> = match (longhands.len(), parts.as_slice()) {
        (4, [a]) => vec![a, a, a, a],
        (4, [a, b]) => vec![a, b, a, b],
        (4, [a, b, c]) => vec![a, b, c, b],
        (4, [a, b, c, d]) => vec![a, b, c, d],
        (2, [a]) => vec![a, a],
        (2, [a, b]) => vec![a, b],
        _ => return None,
    };
    longhands
        .iter()
        .zip(sides)
        .map(|(longhand, side): (&&str, &str)| {
            // A CSS-wide keyword is valid only as the whole value.
            (!super::is_css_wide_keyword(side)).then_some(())?;
            Some((*longhand, normalize(longhand, side)?))
        })
        .collect()
}

/// Whether `value` holds a `var()` or `env()`, which makes it valid until substitution.
fn is_pending(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.windows(4).any(|w| {
        w[3] == b'(' && (w[..3].eq_ignore_ascii_case(b"var") || w[..3].eq_ignore_ascii_case(b"env"))
    })
}

/// The value of a declaration of the carried longhand `name` as Chromium keeps it, or
/// `None` when Chromium rejects the value (the declaration is dropped). Keywords are
/// lowercased, lengths serialized as Chromium does (`0px`, `calc(3px)`), and
/// `scroll-snap-type` and `scroll-snap-align` drop the components Chromium omits (the
/// default `proximity`, a repeated alignment).
fn normalize(name: &str, value: &str) -> Option<String> {
    if is_pending(value) || super::is_css_wide_keyword(value) {
        return Some(value.to_owned());
    }
    let words: Vec<String> = components(value)
        .into_iter()
        .map(str::to_ascii_lowercase)
        .collect();
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    let one_of = |keywords: &[&str]| match words.as_slice() {
        [word] if keywords.contains(word) => Some((*word).to_owned()),
        _ => None,
    };
    // A value of the longhand `stand_in`, which has the same grammar, as it serializes.
    let like = |stand_in: &str| super::declarations::canonical_value(stand_in, value);
    match name {
        _ if name.starts_with("scroll-margin-") => like("outline-offset"),
        _ if name.starts_with("scroll-padding-") => match words.as_slice() {
            ["auto"] => Some("auto".to_owned()),
            _ => like("padding-top"),
        },
        _ if name.starts_with("contain-intrinsic-") => {
            // `none`, a non-negative length, or either after `auto`.
            let (auto, rest) = match words.as_slice() {
                ["auto", _] => ("auto ", components(value)[1]),
                [_] => ("", value),
                _ => return None,
            };
            let rest = super::declarations::canonical_value("perspective", rest)?;
            Some(format!("{auto}{rest}"))
        }
        "stop-opacity" => like("opacity"),
        "scrollbar-gutter" => match words.as_slice() {
            ["auto"] => Some("auto".to_owned()),
            ["stable"] => Some("stable".to_owned()),
            ["stable", "both-edges"] | ["both-edges", "stable"] => {
                Some("stable both-edges".to_owned())
            }
            _ => None,
        },
        "content-visibility" => one_of(&["visible", "auto", "hidden"]),
        "resize" => one_of(&[
            "none",
            "both",
            "horizontal",
            "vertical",
            "block",
            "inline",
            "auto",
        ]),
        "overflow-anchor" => one_of(&["auto", "none"]),
        "field-sizing" => one_of(&["fixed", "content"]),
        "scroll-snap-stop" => one_of(&["normal", "always"]),
        "scroll-snap-type" => {
            const AXES: &[&str] = &["x", "y", "block", "inline", "both"];
            match words.as_slice() {
                ["none"] => Some("none".to_owned()),
                [axis] | [axis, "proximity"] if AXES.contains(axis) => Some((*axis).to_owned()),
                [axis, "mandatory"] if AXES.contains(axis) => Some(format!("{axis} mandatory")),
                _ => None,
            }
        }
        "scroll-snap-align" => {
            const ALIGNMENTS: &[&str] = &["none", "start", "end", "center"];
            match words.as_slice() {
                [a] if ALIGNMENTS.contains(a) => Some((*a).to_owned()),
                [a, b] if ALIGNMENTS.contains(a) && a == b => Some((*a).to_owned()),
                [a, b] if ALIGNMENTS.contains(a) && ALIGNMENTS.contains(b) => {
                    Some(format!("{a} {b}"))
                }
                _ => None,
            }
        }
        "-webkit-text-stroke-width" => match words.as_slice() {
            [keyword @ ("thin" | "medium" | "thick")] => Some((*keyword).to_owned()),
            _ => like("outline-width"),
        },
        _ => Some(value.to_owned()),
    }
}

/// A carried shorthand's value for its longhands' values (see `SHORTHANDS`), as
/// Chromium serializes the box and logical axis shorthands; `None` when one is empty.
pub(super) fn combine(values: &[String]) -> Option<String> {
    if values.iter().any(|value| value.is_empty()) {
        return None;
    }
    Some(match values {
        [value] => value.clone(),
        [start, end] if start == end => start.clone(),
        [start, end] => format!("{start} {end}"),
        [top, right, bottom, left] => combine_box([top, right, bottom, left]),
        _ => return None,
    })
}

/// The `scroll-margin` or `scroll-padding` value for four side values, as Chromium
/// serializes the box shorthands.
fn combine_box(sides: [&str; 4]) -> String {
    let [top, right, bottom, left] = sides;
    if left != right {
        format!("{top} {right} {bottom} {left}")
    } else if bottom != top {
        format!("{top} {right} {bottom}")
    } else if right != top {
        format!("{top} {right}")
    } else {
        top.to_owned()
    }
}

/// `@property` rules registering each carrier, for the UA sheet.
pub(super) fn registrations() -> String {
    let mut css = String::new();
    for carried in CARRIED {
        css.push_str(&format!(
            "@property {} {{ syntax: \"{}\"; inherits: {};{} }}\n",
            carrier(carried.name),
            carried.syntax,
            carried.inherits,
            carried
                .initial
                .map(|initial| format!(" initial-value: {initial};"))
                .unwrap_or_default()
        ));
    }
    for group in GROUPS {
        for physical in 0..4 {
            for logical in 0..4 {
                css.push_str(&format!(
                    "@property {} {{ syntax: \"*\"; inherits: false; }}\n",
                    pair_carrier(group, physical, logical)
                ));
            }
        }
    }
    // Chromium makes textareas resizable (getComputedStyle reports `resize: both`). The
    // rule lives here rather than in ua.css because only the carrier can hold it.
    css.push_str(&format!("textarea {{ {}: auto }}\n", carrier("resize")));
    css
}

/// What getComputedStyle reports for a carried longhand, given its carrier's computed
/// value.
pub(super) fn computed(name: &str, carrier_value: &str) -> Option<String> {
    let carried = carried(name)?;
    let value = carrier_value.trim();
    Some(if value.is_empty() {
        carried.computed_initial.to_owned()
    } else if carried.name == "resize" && value == "auto" {
        // Chromium computes its `resize: auto` to `both`.
        "both".to_owned()
    } else if carried.name == "stop-opacity" {
        // Chromium clamps the computed value to [0, 1].
        match value.parse::<f32>() {
            Ok(number) => super::profile::chromium::chromium_number(number.clamp(0.0, 1.0).into()),
            Err(_) => value.to_owned(),
        }
    } else if carried.name == "-webkit-text-stroke-width" {
        // The widths Chromium 158 reports for the keywords.
        match value {
            "thin" => "0.333333px",
            "medium" => "1px",
            "thick" => "1.66667px",
            _ => value,
        }
        .to_owned()
    } else {
        value.to_owned()
    })
}

/// The longhands getComputedStyle enumerates beyond Stylo's own.
pub(super) fn computed_names() -> impl Iterator<Item = &'static str> {
    CARRIED.iter().map(|c| c.name)
}

/// Finds the end of a declaration value starting at `start`: the `;` or `}` that ends
/// it outside parentheses, brackets and strings, the `)` that closes an enclosing
/// `@supports` condition, or the end of the text.
pub(super) fn value_end(css: &str, start: usize) -> usize {
    let bytes = css.as_bytes();
    let mut depth = 0usize;
    let mut i = start;
    while i < bytes.len() {
        match bytes[i] {
            b'"' | b'\'' => {
                i = string_end(bytes, i);
                continue;
            }
            b'\\' => i += 1,
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                i = comment_end(bytes, i);
                continue;
            }
            b'(' | b'[' => depth += 1,
            b')' | b']' if depth == 0 => return i,
            b')' | b']' => depth -= 1,
            b';' | b'}' | b'{' if depth == 0 => return i,
            _ => {}
        }
        i += 1;
    }
    bytes.len()
}

/// The index after the string that opens at `start`.
fn string_end(bytes: &[u8], start: usize) -> usize {
    let quote = bytes[start];
    let mut i = start + 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i += 1,
            b if b == quote || b == b'\n' => return i + 1,
            _ => {}
        }
        i += 1;
    }
    bytes.len()
}

/// The index after the comment that opens at `start`.
fn comment_end(bytes: &[u8], start: usize) -> usize {
    match bytes[start + 2..].windows(2).position(|w| w == b"*/") {
        Some(at) => start + 2 + at + 2,
        None => bytes.len(),
    }
}

/// `value_end` for a custom property's value, which may hold `{}` blocks: the `;` that
/// ends it outside blocks, parentheses and strings, the `}`, `]` or `)` that closes an
/// enclosing one, or the end of the text.
pub(super) fn custom_value_end(css: &str, start: usize) -> usize {
    let bytes = css.as_bytes();
    let mut depth = 0usize;
    let mut i = start;
    while i < bytes.len() {
        match bytes[i] {
            b'"' | b'\'' => {
                i = string_end(bytes, i);
                continue;
            }
            b'\\' => i += 1,
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                i = comment_end(bytes, i);
                continue;
            }
            b'(' | b'[' | b'{' => depth += 1,
            b')' | b']' | b'}' if depth == 0 => return i,
            b')' | b']' | b'}' => depth -= 1,
            b';' if depth == 0 => return i,
            _ => {}
        }
        i += 1;
    }
    bytes.len()
}

/// `text` without trailing whitespace and comments.
fn trim_end_comments(mut text: &str) -> &str {
    loop {
        text = text.trim_end();
        match text.strip_suffix("*/").and_then(|rest| rest.rfind("/*")) {
            Some(at) => text = &text[..at],
            None => return text,
        }
    }
}

/// A declaration's text after its colon, split into the value and whether it ends in
/// `!important`, which CSS lets whitespace and comments separate (`! important`).
fn split_priority(raw: &str) -> (&str, bool) {
    const IMPORTANT: &str = "important";
    let text = trim_end_comments(raw);
    let at = text.len().wrapping_sub(IMPORTANT.len());
    if text.is_char_boundary(at) && text[at..].eq_ignore_ascii_case(IMPORTANT) {
        if let Some(value) = trim_end_comments(&text[..at]).strip_suffix('!') {
            return (value.trim(), true);
        }
    }
    (raw.trim(), false)
}

/// Whether `css` contains one of `needles` (lowercase), ignoring ASCII case.
fn contains_any_ignoring_case(css: &str, needles: &[&str]) -> bool {
    if !css.bytes().any(|b| b.is_ascii_uppercase()) {
        return needles.iter().any(|needle| css.contains(needle));
    }
    if css.len() <= 512 {
        // An inline style: a lowercase copy on the stack.
        let mut buffer = [0u8; 512];
        let lower = &mut buffer[..css.len()];
        lower.copy_from_slice(css.as_bytes());
        lower.make_ascii_lowercase();
        // Lowercasing ASCII bytes keeps UTF-8 valid.
        let lower = std::str::from_utf8(lower).unwrap_or_default();
        return needles.iter().any(|needle| lower.contains(needle));
    }
    // Lowercase copies of chunks that overlap by the longest needle.
    const CHUNK: usize = 16 * 1024;
    let overlap = needles.iter().map(|needle| needle.len()).max().unwrap_or(0);
    let mut lower = String::with_capacity(CHUNK.min(css.len()) + overlap + 4);
    let mut start = 0;
    loop {
        let mut end = (start + CHUNK + overlap).min(css.len());
        while !css.is_char_boundary(end) {
            end += 1;
        }
        lower.clear();
        lower.push_str(&css[start..end]);
        lower.make_ascii_lowercase();
        if needles.iter().any(|needle| lower.contains(needle)) {
            return true;
        }
        if end == css.len() {
            return false;
        }
        start += CHUNK;
        while !css.is_char_boundary(start) {
            start += 1;
        }
    }
}

/// Where a declaration of `name` sits: in a declaration block (or a declaration list),
/// or in an `@supports` condition (`CSS.supports()`'s included).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Context {
    Block,
    Supports,
}

/// Calls `rewrite` with each declaration in `css` (a declaration list or a whole
/// stylesheet, or with `condition`, a bare supports condition such as
/// `not (resize: both)`) whose name `wants` accepts, and replaces the declaration,
/// value and `!important` included, with what it returns. `needles` (lowercase) is a
/// prefilter: text that contains none of them, in any case, is returned as it is.
/// `rewrite` gets the name, the value without `!important`, and the priority (`""` or
/// `" !important"`).
///
/// It is a scanner, not a parser, but it follows CSS syntax far enough that only
/// declarations count: a name starts a declaration only after `{` or `;` (or at the
/// start, or after `(` in an `@supports` prelude or an `@import`'s `supports()`), never
/// inside a string, comment, selector, url, function or custom property value, so
/// `[data-x="a;resize: both"]`, `content: "resize: both"` and `--x: {resize: both}` stay
/// as they are.
fn rewrite_declarations<'a>(
    css: &'a str,
    needles: &[&str],
    condition: bool,
    wants: impl Fn(&str) -> bool,
    mut rewrite: impl FnMut(&str, &str, &str, Context) -> Option<String>,
) -> Cow<'a, str> {
    if !contains_any_ignoring_case(css, needles) {
        return Cow::Borrowed(css);
    }
    let bytes = css.as_bytes();
    let ident_char = |b: u8| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b >= 0x80;
    let mut out = String::new();
    let mut copied = 0;
    let mut i = 0;
    // Whether a declaration may start here, and in which context.
    let mut start = (!condition).then_some(Context::Block);
    // Parentheses and brackets open in the current statement.
    let mut depth = 0usize;
    // Inside the prelude of an `@supports` rule (or a bare supports condition).
    let mut supports = condition;
    // Just after the name of a `supports(` function (in an `@import` prelude).
    let mut supports_function = false;
    while i < bytes.len() {
        let b = bytes[i];
        match b {
            b'"' | b'\'' => {
                i = string_end(bytes, i);
                start = None;
                continue;
            }
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                i = comment_end(bytes, i);
                continue;
            }
            b'\\' => {
                // An escape: skip the escaped character whole.
                i += 1;
                i += css[i..].chars().next().map_or(0, char::len_utf8);
                start = None;
                continue;
            }
            _ if b.is_ascii_whitespace() => {}
            b'{' | b'}' => {
                depth = 0;
                supports = false;
                start = Some(Context::Block);
            }
            b';' if depth == 0 => {
                supports = false;
                start = Some(Context::Block);
            }
            b'(' => {
                depth += 1;
                // `(name: value)` in a supports condition; a bare condition such as
                // `CSS.supports("(resize: both)")` starts with one.
                start = (supports
                    || std::mem::take(&mut supports_function)
                    || (depth == 1 && i == css.len() - css.trim_start().len()))
                .then_some(Context::Supports);
                if start.is_some() {
                    supports = true;
                }
            }
            b'[' => {
                depth += 1;
                start = None;
            }
            b')' | b']' => {
                depth = depth.saturating_sub(1);
                start = None;
            }
            b'@' if start == Some(Context::Block) && depth == 0 => {
                let end = bytes[i + 1..]
                    .iter()
                    .position(|&b| !ident_char(b))
                    .map_or(bytes.len(), |at| i + 1 + at);
                supports = css[i + 1..end].eq_ignore_ascii_case("supports");
                start = None;
                i = end;
                continue;
            }
            _ if ident_char(b) => {
                let name_start = i;
                let mut end = i;
                while end < bytes.len() && ident_char(bytes[end]) {
                    end += 1;
                }
                i = end;
                supports_function = bytes.get(end) == Some(&b'(')
                    && css[name_start..end].eq_ignore_ascii_case("supports");
                let Some(context) = start.take() else {
                    continue;
                };
                let name = &css[name_start..end];
                let mut colon = end;
                while colon < bytes.len() && bytes[colon].is_ascii_whitespace() {
                    colon += 1;
                }
                if bytes.get(colon) != Some(&b':') {
                    continue;
                }
                if name.starts_with("--") {
                    // A custom property's value is not CSS to rewrite, braces and all.
                    i = custom_value_end(css, colon + 1);
                    continue;
                }
                if !wants(name) {
                    continue;
                }
                let value_stop = value_end(css, colon + 1);
                let (value, important) = split_priority(&css[colon + 1..value_stop]);
                let important = if important { " !important" } else { "" };
                let Some(replacement) = rewrite(name, value, important, context) else {
                    continue;
                };
                out.push_str(&css[copied..name_start]);
                out.push_str(&replacement);
                copied = value_stop;
                i = value_stop;
                continue;
            }
            _ => start = None,
        }
        i += 1;
    }
    if copied == 0 {
        return Cow::Borrowed(css);
    }
    out.push_str(&css[copied..]);
    Cow::Owned(out)
}

/// Rewrites declarations Stylo's Servo build drops in `css` (a declaration list, a
/// whole stylesheet or a supports condition) into ones it keeps: those of carried
/// properties to declarations of their carriers, and the SVG `pointer-events` keywords
/// (see `super::carry_pointer_events`). Invalid values stay as they are, so Stylo drops
/// the declaration (or a supports condition on it fails) as Chromium does.
pub(super) fn carry(css: &str, condition: bool) -> Cow<'_, str> {
    const NEEDLES: &[&str] = &[
        // `scroll-margin`, `scroll-padding`, `scroll-snap`, `scrollbar-gutter`.
        "scroll",
        "content-visibility",
        "text-stroke-width",
        "resize",
        "overflow-anchor",
        "field-sizing",
        "contain-intrinsic",
        "stop-opacity",
        "pointer-events",
    ];
    let pointer_events = |name: &str| name.eq_ignore_ascii_case("pointer-events");
    rewrite_declarations(
        css,
        NEEDLES,
        condition,
        |name| is_carried(name) || pointer_events(name),
        |name, value, important, context| {
            if pointer_events(name) {
                let value = match components(value).as_slice() {
                    [keyword] => *keyword,
                    _ => value,
                };
                return super::carry_pointer_events(value, important, context);
            }
            let sides = expand(name, value)?;
            if context == Context::Supports {
                // The condition holds: name the property itself (a shorthand too), as
                // written, which `uncarry` turns back into the condition as written. A
                // custom property's declaration always holds.
                return Some(format!("{PREFIX}{name}: {value}"));
            }
            let mut declarations = String::new();
            for (longhand, side) in &sides {
                if !declarations.is_empty() {
                    declarations.push_str("; ");
                }
                declarations.push_str(&format!("{}: {side}{important}", carrier(longhand)));
            }
            for (longhand, _) in &sides {
                for (pair, value) in precedence(longhand) {
                    declarations.push_str(&format!("; {pair}: {value}{important}"));
                }
            }
            Some(declarations)
        },
    )
}

/// A carried longhand of a shorthand in the text `uncarry` writes.
struct CarriedSide {
    /// The index of its shorthand in `SHORTHANDS`, and its own in the shorthand's.
    shorthand: usize,
    side: usize,
    /// The range of its declaration, and of its value without the priority, in the
    /// output.
    declaration: std::ops::Range<usize>,
    value: std::ops::Range<usize>,
    important: bool,
}

/// Pending changes to one declaration block of the text `uncarry` writes, applied when
/// the block ends: the carried longhands of a shorthand (see `SHORTHANDS`) and the SVG
/// `pointer-events` keyword, whose positions in the output are known only by then.
#[derive(Default)]
struct BlockEdits {
    /// The carried longhands of a shorthand the block holds.
    sides: Vec<CarriedSide>,
    /// The value range of the block's `pointer-events` declaration.
    pointer_events: Option<std::ops::Range<usize>>,
    /// The SVG keyword the block's `pointer-events` carrier holds.
    keyword: Option<&'static str>,
    /// The edits, as (range, replacement): `None` removes the declaration in the range.
    edits: Vec<(std::ops::Range<usize>, Option<String>)>,
}

impl BlockEdits {
    /// Applies the block's edits to `out`, whose text from the block's start is final.
    fn finish(&mut self, out: &mut String) {
        if let (Some(keyword), Some(range)) = (self.keyword, self.pointer_events.clone()) {
            if &out[range.clone()] == "auto" {
                self.edits.push((range, Some(keyword.to_owned())));
            }
        }
        if self.sides.len() > 1 {
            self.fold(out);
        }
        self.edits
            .sort_by_key(|(range, _)| std::cmp::Reverse(range.start));
        for (range, replacement) in self.edits.drain(..) {
            match replacement {
                Some(text) => out.replace_range(range, &text),
                None => remove_declaration(out, range),
            }
        }
        self.sides.clear();
        self.pointer_events = None;
        self.keyword = None;
    }

    /// Folds the longhands of each shorthand the block holds whole, with one priority,
    /// into the shorthand, where its first longhand was (as CSSOM serializes a block).
    fn fold(&mut self, out: &str) {
        for (index, (shorthand, longhands)) in SHORTHANDS.iter().enumerate() {
            let mut found: [Option<usize>; 4] = [None; 4];
            for (at, side) in self.sides.iter().enumerate() {
                if side.shorthand == index {
                    found[side.side] = Some(at);
                }
            }
            let Some(found) = found[..longhands.len()]
                .iter()
                .copied()
                .collect::<Option<Vec<usize>>>()
            else {
                continue;
            };
            let important = self.sides[found[0]].important;
            if found
                .iter()
                .any(|at| self.sides[*at].important != important)
            {
                continue;
            }
            let values: Vec<String> = found
                .iter()
                .map(|at| out[self.sides[*at].value.clone()].to_owned())
                .collect();
            let Some(combined) = combine(&values) else {
                continue;
            };
            let first = *found
                .iter()
                .min_by_key(|at| self.sides[**at].declaration.start)
                .unwrap_or(&found[0]);
            let priority = if important { " !important" } else { "" };
            for at in &found {
                let range = self.sides[*at].declaration.clone();
                let replacement =
                    (*at == first).then(|| format!("{shorthand}: {combined}{priority};"));
                self.edits.push((range, replacement));
            }
        }
    }
}

/// Removes the declaration in `range` from `out`, with the space after it, or before it
/// when none follows.
fn remove_declaration(out: &mut String, range: std::ops::Range<usize>) {
    let (start, end) = if out.as_bytes().get(range.end) == Some(&b' ') {
        (range.start, range.end + 1)
    } else if range.start > 0 && out.as_bytes()[range.start - 1] == b' ' {
        (range.start - 1, range.end)
    } else {
        (range.start, range.end)
    };
    out.replace_range(start..end, "");
}

/// Turns the carrier declarations in serialized CSS (a declaration block, rules or a
/// supports condition) back into the declarations they carry, in one pass: carriers
/// take their property's name, the pair carriers and the `pointer-events` carrier go
/// (an SVG keyword replacing the `auto` Stylo holds), and the longhands of a carried
/// shorthand fold into it as CSSOM folds a shorthand's longhands.
pub(super) fn uncarry(css: String) -> String {
    if !css.contains(PREFIX) {
        return css;
    }
    let bytes = css.as_bytes();
    let ident_char = |b: u8| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b >= 0x80;
    let mut out = String::with_capacity(css.len());
    let mut block = BlockEdits::default();
    // Where a declaration may start, and whether it is in a supports condition.
    let mut start = Some(Context::Block);
    let mut copied = 0;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        match b {
            b'"' | b'\'' => {
                i = string_end(bytes, i);
                start = None;
                continue;
            }
            b'{' | b'}' => {
                out.push_str(&css[copied..i]);
                copied = i;
                block.finish(&mut out);
                start = Some(Context::Block);
            }
            b';' => start = Some(Context::Block),
            b'(' => start = Some(Context::Supports),
            _ if b.is_ascii_whitespace() => {}
            _ if ident_char(b) && start.is_some() => {
                let context = start.take().unwrap_or(Context::Block);
                let name_start = i;
                let mut end = i;
                while end < bytes.len() && ident_char(bytes[end]) {
                    end += 1;
                }
                i = end;
                let name = &css[name_start..end];
                if !css[end..].starts_with(": ") {
                    continue;
                }
                let value_start = end + 2;
                let carried = name.strip_prefix(PREFIX);
                let value_stop = if name.starts_with("--") && carried.is_none() {
                    custom_value_end(&css, value_start)
                } else {
                    value_end(&css, value_start)
                };
                let decl_end = if bytes.get(value_stop) == Some(&b';') {
                    value_stop + 1
                } else {
                    value_stop
                };
                let raw = &css[value_start..value_stop];
                let (value, important) = match raw.strip_suffix(" !important") {
                    Some(value) => (value, true),
                    None => (raw, false),
                };
                i = decl_end;
                // After the `;` that ends it, another declaration may start.
                start = (decl_end > value_stop).then_some(Context::Block);
                let Some(carried) = carried else {
                    if name == "pointer-events" && context == Context::Block {
                        let at = out.len() + (value_start - copied);
                        block.pointer_events = Some(at..at + value.len());
                    }
                    continue;
                };
                out.push_str(&css[copied..name_start]);
                copied = decl_end;
                let pair = is_pair_carrier(name);
                if context == Context::Block && (pair || carried == "pointer-events") {
                    if !pair {
                        block.keyword = SVG_POINTER_EVENTS
                            .iter()
                            .find(|keyword| **keyword == value)
                            .copied();
                    }
                    // Drop it, with the space after it (or before it, at the end).
                    if bytes.get(decl_end) == Some(&b' ') {
                        copied += 1;
                        i += 1;
                    } else if !matches!(bytes.get(decl_end), Some(b'}')) && out.ends_with(' ') {
                        out.pop();
                    }
                    continue;
                }
                let real = if carried.eq_ignore_ascii_case("pointer-events") {
                    "pointer-events"
                } else {
                    match carried_name(name).or_else(|| {
                        SHORTHANDS
                            .iter()
                            .find(|(shorthand, _)| shorthand.eq_ignore_ascii_case(carried))
                            .map(|(shorthand, _)| *shorthand)
                    }) {
                        Some(real) => real,
                        None => {
                            // Not a carrier: copy it as it is.
                            out.push_str(&css[name_start..decl_end]);
                            continue;
                        }
                    }
                };
                let at = out.len();
                // A supports condition keeps the name as written (see `carry`).
                out.push_str(if context == Context::Supports {
                    carried
                } else {
                    real
                });
                out.push_str(&css[end..decl_end]);
                if context == Context::Block {
                    let side = SHORTHANDS
                        .iter()
                        .enumerate()
                        .find_map(|(index, (_, longhands))| {
                            longhands
                                .iter()
                                .position(|longhand| *longhand == real)
                                .map(|side| (index, side))
                        });
                    if let Some((index, side)) = side {
                        let value_at = at + real.len() + 2;
                        block.sides.push(CarriedSide {
                            shorthand: index,
                            side,
                            declaration: at..out.len(),
                            value: value_at..value_at + value.len(),
                            important,
                        });
                    }
                }
                continue;
            }
            _ => start = None,
        }
        i += 1;
    }
    out.push_str(&css[copied..]);
    block.finish(&mut out);
    out
}

/// The SVG `pointer-events` keywords (see `super::is_svg_pointer_events_keyword`).
const SVG_POINTER_EVENTS: [&str; 9] = [
    "visiblepainted",
    "visiblefill",
    "visiblestroke",
    "visible",
    "painted",
    "fill",
    "stroke",
    "all",
    "bounding-box",
];

#[cfg(test)]
mod tests {
    use super::*;

    /// `carry` without the pair carriers (see `logical_sides_carry_their_precedence`).
    fn carry(css: &str) -> String {
        super::carry(css, false)
            .split("; ")
            .filter(|declaration| {
                !declaration
                    .split_once(':')
                    .is_some_and(|(name, _)| is_pair_carrier(name.trim()))
            })
            .collect::<Vec<_>>()
            .join("; ")
    }

    #[test]
    fn logical_sides_carry_their_precedence() {
        let pairs = |side: &str, value: &str| {
            LOGICAL
                .iter()
                .map(|logical| format!("--_nd-scroll-margin-{side}--{logical}: {value}"))
                .collect::<Vec<_>>()
                .join("; ")
        };
        assert_eq!(
            super::carry("scroll-margin-top: 4px", false),
            format!("--_nd-scroll-margin-top: 4px; {}", pairs("top", "initial"))
        );
        assert_eq!(
            super::carry("scroll-margin-inline: 1px 2px", false),
            "--_nd-scroll-margin-inline-start: 1px; --_nd-scroll-margin-inline-end: 2px; \
             --_nd-scroll-margin-top--inline-start: l; --_nd-scroll-margin-right--inline-start: l; \
             --_nd-scroll-margin-bottom--inline-start: l; --_nd-scroll-margin-left--inline-start: l; \
             --_nd-scroll-margin-top--inline-end: l; --_nd-scroll-margin-right--inline-end: l; \
             --_nd-scroll-margin-bottom--inline-end: l; --_nd-scroll-margin-left--inline-end: l"
        );
        // Serialization hides the pairs and combines a logical axis's sides.
        assert_eq!(
            uncarry(format!(
                "{}; --_nd-scroll-padding-block-start: 1px; --_nd-scroll-padding-block-end: 1px; {};",
                pairs("top", "initial"),
                pairs("left", "l")
            )),
            "scroll-padding-block: 1px;"
        );
        assert!(is_pair_carrier("--_nd-scroll-padding-left--inline-end"));
        assert!(!is_pair_carrier("--_nd-scroll-padding-inline-end"));
        assert!(!is_pair_carrier("--_nd-scroll-padding-left"));
        // A physical side reads its logical counterpart when that came later.
        let horizontal = [0, 2, 3, 1];
        let read = |pair_says: &'static str| {
            move |carrier: &str| match carrier {
                "--_nd-scroll-margin-top" => "7px".to_owned(),
                "--_nd-scroll-margin-block-start" => "5px".to_owned(),
                "--_nd-scroll-margin-top--block-start" => pair_says.to_owned(),
                _ => String::new(),
            }
        };
        for (pair_says, top) in [("l", "5px"), ("", "7px")] {
            for name in ["scroll-margin-top", "scroll-margin-block-start"] {
                assert_eq!(
                    computed_side(name, horizontal, &read(pair_says)).as_deref(),
                    Some(top)
                );
            }
        }
    }

    #[test]
    fn carries_and_uncarries_declarations() {
        assert_eq!(
            carry(".a { scroll-margin-top: 4px; color: red }"),
            ".a { --_nd-scroll-margin-top: 4px; color: red }"
        );
        assert_eq!(
            carry("scroll-padding: 1px 2px !important"),
            "--_nd-scroll-padding-top: 1px !important; --_nd-scroll-padding-right: 2px !important; \
             --_nd-scroll-padding-bottom: 1px !important; --_nd-scroll-padding-left: 2px !important"
        );
        // Not declarations: selectors, other properties, custom properties.
        let untouched = "a:content-visibility{x-scroll-margin-top:1px;--scroll-margin-top:2px}";
        assert_eq!(carry(untouched), untouched);
        assert_eq!(
            uncarry(
                "--_nd-scroll-margin-top: 1px; --_nd-scroll-margin-right: 2px; \
                 --_nd-scroll-margin-bottom: 1px; --_nd-scroll-margin-left: 2px; color: red;"
                    .to_owned()
            ),
            "scroll-margin: 1px 2px; color: red;"
        );
        assert_eq!(
            uncarry("--_nd-scrollbar-gutter: stable both-edges;".to_owned()),
            "scrollbar-gutter: stable both-edges;"
        );
        assert_eq!(
            carry("resize: none; scroll-snap-type: x mandatory"),
            "--_nd-resize: none; --_nd-scroll-snap-type: x mandatory"
        );
    }

    #[test]
    fn carries_only_declarations() {
        // A `;` and `name:` inside a string, an attribute selector, a url or a comment
        // don't start a declaration.
        for css in [
            r#"[data-x="a;resize: both"]{color:red}"#,
            r#"div::before{content:"resize: both"} div{color:red}"#,
            "div{background:url(a;resize:both)}",
            "div{/* ;resize: both */color:red}",
            r#"div{content:"\";resize: both"}"#,
        ] {
            assert_eq!(carry(css), css);
        }
        assert_eq!(
            carry("a{color:red;/* x */resize: both}"),
            "a{color:red;/* x */--_nd-resize: both}"
        );
        assert_eq!(
            carry(r#"[data-x="a;b"]{resize: both}"#),
            r#"[data-x="a;b"]{--_nd-resize: both}"#
        );
    }

    #[test]
    fn keeps_only_values_chromium_accepts() {
        // Invalid values stay, so Stylo drops the unknown declaration as Chromium drops
        // the invalid one.
        for css in [
            "scroll-snap-type: banana",
            "scrollbar-gutter: wat",
            "resize: sideways",
            "scroll-margin-top: 10%",
            "scroll-padding-top: -5px",
            "scroll-margin: inherit 2px",
            "scroll-snap-align: start start start",
        ] {
            assert_eq!(carry(css), css);
        }
        assert_eq!(
            carry("scroll-snap-type: X Mandatory; scroll-snap-type: y proximity"),
            "--_nd-scroll-snap-type: x mandatory; --_nd-scroll-snap-type: y"
        );
        assert_eq!(
            carry("scroll-snap-align: Start start; scrollbar-gutter: both-edges stable"),
            "--_nd-scroll-snap-align: start; --_nd-scrollbar-gutter: stable both-edges"
        );
        assert_eq!(carry("resize: var(--r)"), "--_nd-resize: var(--r)");
        assert_eq!(computed("resize", "auto").as_deref(), Some("both"));
    }

    #[test]
    fn carries_supports_conditions_that_hold() {
        assert_eq!(
            carry("@supports (resize: both) and (scroll-margin: 1px 2px) {p{color:red}}"),
            "@supports (--_nd-resize: both) and (--_nd-scroll-margin: 1px 2px) {p{color:red}}"
        );
        let invalid = "@supports (scroll-snap-type: banana) {p{color:red}}";
        assert_eq!(carry(invalid), invalid);
        assert_eq!(carry("(resize: both)"), "(--_nd-resize: both)");
        assert_eq!(
            uncarry("@supports (--_nd-resize: both) and (--_nd-scroll-margin: 1px 2px)".into()),
            "@supports (resize: both) and (scroll-margin: 1px 2px)"
        );
        // Not in a supports prelude: a media query's parentheses.
        let media = "@media (resize: both) {p{color:red}}";
        assert_eq!(carry(media), media);
        // An @import's supports() condition.
        assert_eq!(
            carry("@import url(a.css) supports(resize: both) screen;"),
            "@import url(a.css) supports(--_nd-resize: both) screen;"
        );
        // A bare condition whose first declaration isn't at its start.
        assert_eq!(super::carry("resize: both", true), "resize: both");
        assert_eq!(
            super::carry("not (resize: both)", true),
            "not (--_nd-resize: both)"
        );
        assert_eq!(
            super::carry("not (resize: both)", false),
            "not (resize: both)"
        );
    }

    #[test]
    fn combines_box_sides_like_chromium() {
        assert_eq!(combine_box(["1px", "1px", "1px", "1px"]), "1px");
        assert_eq!(combine_box(["1px", "2px", "1px", "2px"]), "1px 2px");
        assert_eq!(combine_box(["1px", "2px", "3px", "2px"]), "1px 2px 3px");
        assert_eq!(combine_box(["1px", "2px", "3px", "4px"]), "1px 2px 3px 4px");
    }
}
