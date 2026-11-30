//! Media features rewritten before Stylo parses a stylesheet.
//!
//! `prefers-reduced-motion`, which Stylo's Servo build does not know (it would turn
//! the query into `not all`), and `prefers-color-scheme`, which Stylo reads from the
//! device's color scheme, are rewritten to a `-moz-device-pixel-ratio` query that
//! always or never matches, whose value names the original feature so CSSOM
//! serialization can restore it. `prefers-reduced-motion` matches as the device setting
//! says; the setting is read when the sheet is parsed, so sheets parsed before it
//! changes keep the old result. `prefers-color-scheme` matches the light preference
//! Chromium has by default: the device's color scheme is the page's used color scheme
//! for `color-scheme: normal` instead (`page_color_scheme_is_dark`).

use std::borrow::Cow;
use std::cell::Cell;

use style::properties::{LonghandId, PropertyDeclaration, PropertyId, SourcePropertyDeclaration};
use style::values::specified::color::ColorSchemeFlags;

/// The features `carry` rewrites, as Chromium serializes them, indexed by form.
const CARRIED: [&str; 6] = [
    "(prefers-reduced-motion)",
    "(prefers-reduced-motion: reduce)",
    "(prefers-reduced-motion: no-preference)",
    "(prefers-color-scheme)",
    "(prefers-color-scheme: light)",
    "(prefers-color-scheme: dark)",
];

/// Each carried feature's name, the form of its boolean query, and its values.
const FEATURES: [(&str, usize, [&str; 2]); 2] = [
    ("prefers-reduced-motion", 0, ["reduce", "no-preference"]),
    ("prefers-color-scheme", 3, ["light", "dark"]),
];

thread_local! {
    /// The device's `prefers-reduced-motion` setting (true for `reduce`), which the
    /// runtime sets from the window's settings before it parses stylesheets.
    static REDUCE_MOTION: Cell<bool> = const { Cell::new(false) };
}

pub fn set_prefers_reduced_motion(reduce: bool) {
    REDUCE_MOTION.with(|cell| cell.set(reduce));
}

/// This thread's `prefers-reduced-motion` setting, which parsing bakes into a sheet.
pub(super) fn prefers_reduced_motion() -> bool {
    REDUCE_MOTION.with(Cell::get)
}

/// Whether the carried feature `CARRIED[form]` matches.
fn form_matches(form: usize) -> bool {
    let reduce = prefers_reduced_motion();
    match form {
        0 | 1 => reduce,
        2 => !reduce,
        // A light preference: `(prefers-color-scheme)` and `light` match.
        3 | 4 => true,
        _ => false,
    }
}

/// The feature Stylo parses in place of `CARRIED[form]`: a `-moz-device-pixel-ratio`
/// query that always matches (`<`) or never does (`:`), whose value names the form so
/// serialization can restore it.
fn carrier(form: usize, matches: bool) -> String {
    let op = if matches { " <" } else { ":" };
    format!("(-moz-device-pixel-ratio{op} {})", 90001 + form)
}

/// Rewrites the carried features in a stylesheet's text to carriers that match as the
/// device does.
pub(super) fn carry(css: &str) -> Cow<'_, str> {
    let mut css = Cow::Borrowed(css);
    for (name, boolean, values) in FEATURES {
        if let Cow::Owned(carried) = carry_feature(&css, name, boolean, values) {
            css = Cow::Owned(carried);
        }
    }
    css
}

fn carry_feature<'a>(css: &'a str, name: &str, boolean: usize, values: [&str; 2]) -> Cow<'a, str> {
    let bytes = css.as_bytes();
    let mut out = String::new();
    let mut copied = 0;
    let mut search = 0;
    while let Some(found) = find_ascii_ci(&bytes[search..], name.as_bytes()) {
        let at = search + found;
        search = at + name.len();
        // `(` and optional whitespace before the name.
        let mut open = at;
        while open > 0 && bytes[open - 1].is_ascii_whitespace() {
            open -= 1;
        }
        if open == 0 || bytes[open - 1] != b'(' {
            continue;
        }
        open -= 1;
        // `)`, or `: value )`, after it.
        let mut i = skip_ws(bytes, search);
        let form = if bytes.get(i) == Some(&b')') {
            boolean
        } else if bytes.get(i) == Some(&b':') {
            i = skip_ws(bytes, i + 1);
            let start = i;
            while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'-') {
                i += 1;
            }
            let value = &css[start..i];
            i = skip_ws(bytes, i);
            if bytes.get(i) != Some(&b')') {
                continue;
            }
            match values.iter().position(|v| value.eq_ignore_ascii_case(v)) {
                Some(index) => boolean + 1 + index,
                None => continue,
            }
        } else {
            continue;
        };
        out.push_str(&css[copied..open]);
        out.push_str(&carrier(form, form_matches(form)));
        copied = i + 1;
        search = copied;
    }
    if copied == 0 {
        return Cow::Borrowed(css);
    }
    out.push_str(&css[copied..]);
    Cow::Owned(out)
}

/// Serialized CSS with the carriers `carry` adds turned back into features.
pub(super) fn uncarry(css: String) -> String {
    if !css.contains("(-moz-device-pixel-ratio") {
        return css;
    }
    let mut out = css;
    for (form, feature) in CARRIED.iter().enumerate() {
        for matches in [false, true] {
            let carrier = carrier(form, matches);
            if out.contains(&carrier) {
                out = out.replace(&carrier, feature);
            }
        }
    }
    out
}

/// Whether the page's color scheme, from the contents of the document's
/// `<meta name=color-scheme>` elements in tree order, is dark, as Chromium decides it:
/// the first content that parses as a `color-scheme` value applies, and with the light
/// preference it is dark only when it names `dark` and not `light`.
pub fn page_color_scheme_is_dark(contents: &[String]) -> bool {
    let id = PropertyId::NonCustom(LonghandId::ColorScheme.into());
    let url = super::declarations::url_data();
    for content in contents {
        let mut out = SourcePropertyDeclaration::default();
        let parsed = super::declarations::with_context(&url, |context| {
            let mut parser = cssparser::Parser::new(content.trim_matches(is_html_space));
            PropertyDeclaration::parse_into(&mut out, id.clone(), context, &mut parser).is_ok()
        });
        if !parsed {
            continue;
        }
        return match out.declarations.first() {
            Some(PropertyDeclaration::ColorScheme(scheme)) => {
                scheme.bits.contains(ColorSchemeFlags::DARK)
                    && !scheme.bits.contains(ColorSchemeFlags::LIGHT)
            }
            // A CSS-wide keyword: the page has no color scheme.
            _ => false,
        };
    }
    false
}

fn is_html_space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\x0c' | '\r')
}

fn skip_ws(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

fn find_ascii_ci(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window.eq_ignore_ascii_case(needle))
}
