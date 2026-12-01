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
    let value = value.trim();
    if let Some(carried) = carried(name) {
        return Some(vec![(carried.name, normalize(carried.name, value)?)]);
    }
    let longhands = shorthand(name)?;
    if is_pending(value) || is_css_wide(value) {
        return Some(
            longhands
                .iter()
                .map(|longhand| (*longhand, value.to_owned()))
                .collect(),
        );
    }
    let parts = components(value);
    let sides: [&str; 4] = match parts.as_slice() {
        [a] => [a, a, a, a],
        [a, b] => [a, b, a, b],
        [a, b, c] => [a, b, c, b],
        [a, b, c, d] => [a, b, c, d],
        _ => return None,
    };
    longhands
        .iter()
        .zip(sides)
        .map(|(longhand, side)| {
            // A CSS-wide keyword is valid only as the whole value.
            (!is_css_wide(side)).then_some(())?;
            Some((*longhand, normalize(longhand, side)?))
        })
        .collect()
}

/// Whether `value` holds a `var()` or `env()`, which makes it valid until substitution.
fn is_pending(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    lower.contains("var(") || lower.contains("env(")
}

fn is_css_wide(value: &str) -> bool {
    ["inherit", "initial", "unset", "revert", "revert-layer"]
        .iter()
        .any(|keyword| value.eq_ignore_ascii_case(keyword))
}

/// The value of a declaration of the carried longhand `name` as Chromium keeps it, or
/// `None` when Chromium rejects the value (the declaration is dropped). Keywords are
/// lowercased, and `scroll-snap-type` and `scroll-snap-align` drop the components
/// Chromium omits (the default `proximity`, a repeated alignment).
fn normalize(name: &str, value: &str) -> Option<String> {
    if is_pending(value) || is_css_wide(value) {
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
    match name {
        "scroll-margin-top"
        | "scroll-margin-right"
        | "scroll-margin-bottom"
        | "scroll-margin-left" => super::declarations::parses_as_longhand("outline-offset", value)
            .then(|| value.to_owned()),
        "scroll-padding-top"
        | "scroll-padding-right"
        | "scroll-padding-bottom"
        | "scroll-padding-left" => {
            if value.eq_ignore_ascii_case("auto") {
                Some("auto".to_owned())
            } else {
                super::declarations::parses_as_longhand("padding-top", value)
                    .then(|| value.to_owned())
            }
        }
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
        "-webkit-text-stroke-width" => {
            super::declarations::parses_as_longhand("outline-width", value)
                .then(|| value.to_owned())
        }
        _ => Some(value.to_owned()),
    }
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
    // Chromium's UA sheet (html.css) makes textareas resizable. The rule lives here
    // rather than in ua.css because only the carrier can hold it.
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
fn value_end(css: &str, start: usize) -> usize {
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

/// Where a declaration of `name` sits: in a declaration block (or a declaration list),
/// or in an `@supports` condition (`CSS.supports()`'s included).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Context {
    Block,
    Supports,
}

/// Calls `rewrite` with each declaration in `css` (a declaration list, a whole
/// stylesheet or a supports condition) whose name contains one of `needles`, and
/// replaces the declaration, value and `!important` included, with what it returns.
/// `rewrite` gets the name, the value without `!important`, and the priority (`""` or
/// `" !important"`).
///
/// It is a scanner, not a parser, but it follows CSS syntax far enough that only
/// declarations count: a name starts a declaration only after `{` or `;` (or at the
/// start, or after `(` in an `@supports` prelude), never inside a string, comment,
/// selector, url or function, so `[data-x="a;resize: both"]` and `content: "resize:
/// both"` stay as they are.
pub(super) fn rewrite_declarations<'a>(
    css: &'a str,
    needles: &[&str],
    mut rewrite: impl FnMut(&str, &str, &str, Context) -> Option<String>,
) -> Cow<'a, str> {
    if !needles.iter().any(|needle| css.contains(needle)) {
        return Cow::Borrowed(css);
    }
    let bytes = css.as_bytes();
    let ident_char = |b: u8| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b >= 0x80;
    let mut out = String::new();
    let mut copied = 0;
    let mut i = 0;
    // Whether a declaration may start here, and in which context.
    let mut start = Some(Context::Block);
    // Parentheses and brackets open in the current statement.
    let mut depth = 0usize;
    // Inside the prelude of an `@supports` rule (or a bare supports condition).
    let mut supports = false;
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
                start = (supports || (depth == 1 && i == css.len() - css.trim_start().len()))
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
                let Some(context) = start.take() else {
                    continue;
                };
                let name = &css[name_start..end];
                if !needles.iter().any(|needle| name.contains(needle)) {
                    continue;
                }
                let mut colon = end;
                while colon < bytes.len() && bytes[colon].is_ascii_whitespace() {
                    colon += 1;
                }
                if bytes.get(colon) != Some(&b':') {
                    continue;
                }
                let value_stop = value_end(css, colon + 1);
                let raw = &css[colon + 1..value_stop];
                let (value, important) = match raw.to_ascii_lowercase().rfind("!important") {
                    Some(at) if raw[at + "!important".len()..].trim().is_empty() => {
                        (raw[..at].trim(), " !important")
                    }
                    _ => (raw.trim(), ""),
                };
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

/// Rewrites declarations of carried properties in `css` (a declaration list, a whole
/// stylesheet or a supports condition) to declarations of their carriers. Invalid
/// values stay as they are, so Stylo drops the declaration (or a supports condition
/// on it fails) as Chromium does.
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
    rewrite_declarations(css, NEEDLES, |name, value, important, context| {
        let sides = expand(name, value)?;
        if context == Context::Supports {
            // The condition holds: name the property itself (a shorthand too), which
            // `uncarry` turns back into the condition as written.
            return Some(format!("{}: {value}", carrier(&name.to_ascii_lowercase())));
        }
        let declarations: Vec<String> = sides
            .iter()
            .map(|(longhand, side)| format!("{}: {side}{important}", carrier(longhand)))
            .collect();
        Some(declarations.join("; "))
    })
}

/// Turns the carrier declarations in serialized CSS back into the carried properties,
/// combining all four sides of a box shorthand into it.
pub(super) fn uncarry(css: String) -> String {
    if !css.contains(PREFIX) {
        return css;
    }
    let mut out = css;
    // A supports condition names a shorthand's carrier (see `carry`).
    for (shorthand, _) in SHORTHANDS {
        let from = format!("{}: ", carrier(shorthand));
        if out.contains(&from) {
            out = out.replace(&from, &format!("{shorthand}: "));
        }
    }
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
    }

    #[test]
    fn combines_box_sides_like_chromium() {
        assert_eq!(combine_box(["1px", "1px", "1px", "1px"]), "1px");
        assert_eq!(combine_box(["1px", "2px", "1px", "2px"]), "1px 2px");
        assert_eq!(combine_box(["1px", "2px", "3px", "2px"]), "1px 2px 3px");
        assert_eq!(combine_box(["1px", "2px", "3px", "4px"]), "1px 2px 3px 4px");
    }
}
