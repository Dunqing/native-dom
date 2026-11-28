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
    non_inherited(
        "resize",
        "none | both | horizontal | vertical | block | inline",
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
    Carried {
        name: "-webkit-text-stroke-width",
        syntax: "<length>",
        initial: Some("0px"),
        inherits: true,
        computed_initial: "0px",
    },
];

/// The carried shorthands and their longhands, in top, right, bottom, left order.
const SHORTHANDS: &[(&str, [&str; 4])] = &[
    (
        "scroll-margin",
        [
            "scroll-margin-top",
            "scroll-margin-right",
            "scroll-margin-bottom",
            "scroll-margin-left",
        ],
    ),
    (
        "scroll-padding",
        [
            "scroll-padding-top",
            "scroll-padding-right",
            "scroll-padding-bottom",
            "scroll-padding-left",
        ],
    ),
];

fn carried(name: &str) -> Option<&'static Carried> {
    CARRIED.iter().find(|c| c.name.eq_ignore_ascii_case(name))
}

fn shorthand(name: &str) -> Option<&'static [&'static str; 4]> {
    SHORTHANDS
        .iter()
        .find(|(shorthand, _)| shorthand.eq_ignore_ascii_case(name))
        .map(|(_, longhands)| longhands)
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

/// The top-level space-separated components of `value`.
fn components(value: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut depth = 0usize;
    let mut quote = None;
    let mut start = None;
    for (i, c) in value.char_indices() {
        match (quote, c) {
            (Some(q), _) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => {
                quote = Some(c);
                start.get_or_insert(i);
            }
            (None, '(') => {
                depth += 1;
                start.get_or_insert(i);
            }
            (None, ')') => depth = depth.saturating_sub(1),
            (None, c) if c.is_whitespace() && depth == 0 => {
                if let Some(s) = start.take() {
                    out.push(&value[s..i]);
                }
            }
            _ => {
                start.get_or_insert(i);
            }
        }
    }
    if let Some(s) = start {
        out.push(&value[s..]);
    }
    out
}

/// Expands a declaration of a carried property into its longhands' values: the value
/// itself for a longhand, the box sides for a shorthand (`None` when it has more than
/// four components). A `var()` or CSS-wide keyword applies to every longhand.
pub(super) fn expand(name: &str, value: &str) -> Option<Vec<(&'static str, String)>> {
    if let Some(carried) = carried(name) {
        return Some(vec![(carried.name, value.trim().to_owned())]);
    }
    let longhands = shorthand(name)?;
    let value = value.trim();
    let parts = components(value);
    let sides: [&str; 4] = if value.contains("var(") || parts.len() == 1 {
        [value; 4]
    } else {
        match parts.as_slice() {
            [a, b] => [a, b, a, b],
            [a, b, c] => [a, b, c, b],
            [a, b, c, d] => [a, b, c, d],
            _ => return None,
        }
    };
    Some(
        longhands
            .iter()
            .zip(sides)
            .map(|(longhand, side)| (*longhand, side.to_owned()))
            .collect(),
    )
}

/// The `scroll-margin` or `scroll-padding` value for four side values, as Chromium
/// serializes the box shorthands.
pub(super) fn combine_box(sides: [&str; 4]) -> String {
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
    css
}

/// What getComputedStyle reports for a carried longhand, given its carrier's computed
/// value.
pub(super) fn computed(name: &str, carrier_value: &str) -> Option<String> {
    let carried = carried(name)?;
    let value = carrier_value.trim();
    Some(if value.is_empty() {
        carried.computed_initial.to_owned()
    } else {
        value.to_owned()
    })
}

/// The longhands getComputedStyle enumerates beyond Stylo's own.
pub(super) fn computed_names() -> impl Iterator<Item = &'static str> {
    CARRIED.iter().map(|c| c.name)
}

/// Finds the end of a declaration value starting at `start`: the `;` or `}` that ends
/// it outside parentheses, brackets and strings, or the end of the text.
fn value_end(css: &str, start: usize) -> usize {
    let bytes = css.as_bytes();
    let mut depth = 0usize;
    let mut quote = None;
    let mut i = start;
    while i < bytes.len() {
        let b = bytes[i];
        match quote {
            Some(q) if b == q => quote = None,
            Some(_) if b == b'\\' => i += 1,
            Some(_) => {}
            None => match b {
                b'"' | b'\'' => quote = Some(b),
                b'(' | b'[' => depth += 1,
                b')' | b']' => depth = depth.saturating_sub(1),
                b';' | b'}' if depth == 0 => return i,
                b'{' if depth == 0 => return i,
                _ => {}
            },
        }
        i += 1;
    }
    bytes.len()
}

/// Rewrites declarations of carried properties in `css` (a declaration list or a whole
/// stylesheet) to declarations of their carriers.
pub(super) fn carry(css: &str) -> Cow<'_, str> {
    const NEEDLES: &[&str] = &[
        "scroll-margin",
        "scroll-padding",
        "scroll-snap",
        "scrollbar-gutter",
        "content-visibility",
        "text-stroke-width",
        "resize",
        "overflow-anchor",
        "field-sizing",
    ];
    if !NEEDLES.iter().any(|needle| css.contains(needle)) {
        return Cow::Borrowed(css);
    }
    let bytes = css.as_bytes();
    let ident_char = |b: u8| b.is_ascii_alphanumeric() || b == b'-' || b == b'_';
    let mut out = String::with_capacity(css.len() + 64);
    let mut copied = 0;
    let mut i = 0;
    while i < bytes.len() {
        // A property name starts after a delimiter and runs to the next non-ident byte.
        if !ident_char(bytes[i]) || (i > 0 && ident_char(bytes[i - 1])) {
            i += 1;
            continue;
        }
        let start = i;
        let mut end = i;
        while end < bytes.len() && ident_char(bytes[end]) {
            end += 1;
        }
        let name = &css[start..end];
        i = end;
        if !is_carried(name) || (start > 0 && bytes[start - 1] == b'-') {
            continue;
        }
        let mut colon = end;
        while colon < bytes.len() && bytes[colon].is_ascii_whitespace() {
            colon += 1;
        }
        if colon >= bytes.len() || bytes[colon] != b':' {
            continue;
        }
        // A selector such as `a:hover` also has a colon: only a name after `{` or `;`
        // (ignoring whitespace and comments) starts a declaration.
        let before = css[..start].trim_end();
        if !(before.ends_with('{')
            || before.ends_with(';')
            || before.is_empty()
            || before.ends_with("*/"))
        {
            continue;
        }
        let value_start = colon + 1;
        let value_stop = value_end(css, value_start);
        let raw = &css[value_start..value_stop];
        let (value, important) = match raw.to_ascii_lowercase().rfind("!important") {
            Some(at) => (raw[..at].trim(), " !important"),
            None => (raw.trim(), ""),
        };
        let Some(sides) = expand(name, value) else {
            continue;
        };
        out.push_str(&css[copied..start]);
        let declarations: Vec<String> = sides
            .iter()
            .map(|(longhand, side)| format!("{}: {side}{important}", carrier(longhand)))
            .collect();
        out.push_str(&declarations.join("; "));
        copied = value_stop;
        i = value_stop;
    }
    if copied == 0 {
        return Cow::Borrowed(css);
    }
    out.push_str(&css[copied..]);
    Cow::Owned(out)
}

/// Turns the carrier declarations in serialized CSS back into the carried properties,
/// combining all four sides of a box shorthand into it.
pub(super) fn uncarry(css: String) -> String {
    if !css.contains(PREFIX) {
        return css;
    }
    let mut out = css;
    for carried in CARRIED {
        let from = format!("{}: ", carrier(carried.name));
        if out.contains(&from) {
            out = out.replace(&from, &format!("{}: ", carried.name));
        }
    }
    for (shorthand, longhands) in SHORTHANDS {
        let first = format!("{}: ", longhands[0]);
        let Some(at) = out.find(&first) else {
            continue;
        };
        // The four sides, consecutive and with the same priority.
        let mut cursor = at;
        let mut values = Vec::new();
        let mut important = None;
        let mut matched = true;
        for longhand in longhands {
            let prefix = format!("{longhand}: ");
            if !out[cursor..].starts_with(&prefix) {
                matched = false;
                break;
            }
            let value_start = cursor + prefix.len();
            let Some(len) = out[value_start..].find(';') else {
                matched = false;
                break;
            };
            let raw = &out[value_start..value_start + len];
            let (value, is_important) = match raw.strip_suffix(" !important") {
                Some(value) => (value, true),
                None => (raw, false),
            };
            if *important.get_or_insert(is_important) != is_important {
                matched = false;
                break;
            }
            values.push(value.to_owned());
            cursor = value_start + len + 1;
            if out[cursor..].starts_with(' ') {
                cursor += 1;
            }
        }
        if !matched {
            continue;
        }
        let sides = [&*values[0], &*values[1], &*values[2], &*values[3]];
        let priority = if important == Some(true) {
            " !important"
        } else {
            ""
        };
        let combined = format!("{shorthand}: {}{priority};", combine_box(sides));
        let end = out[..cursor].trim_end().len();
        let trailing = if end < cursor { " " } else { "" };
        out.replace_range(at..cursor, &format!("{combined}{trailing}"));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn combines_box_sides_like_chromium() {
        assert_eq!(combine_box(["1px", "1px", "1px", "1px"]), "1px");
        assert_eq!(combine_box(["1px", "2px", "1px", "2px"]), "1px 2px");
        assert_eq!(combine_box(["1px", "2px", "3px", "2px"]), "1px 2px 3px");
        assert_eq!(combine_box(["1px", "2px", "3px", "4px"]), "1px 2px 3px 4px");
    }
}
