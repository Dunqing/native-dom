//! Media features Stylo's Servo build does not know, which it would turn into a
//! `not all` query, rewritten before Stylo parses a stylesheet.
//!
//! `prefers-reduced-motion` is rewritten to a `-moz-device-pixel-ratio` query that
//! always or never matches, as the device setting says, whose value names the original
//! feature so CSSOM serialization can restore it. The setting is read when the sheet is
//! parsed: sheets parsed before it changes keep the old result.

use std::borrow::Cow;
use std::cell::Cell;

/// The `prefers-reduced-motion` features `carry` rewrites, as Chromium serializes
/// them. Stylo's Servo build does not know the feature and turns a query that uses it
/// into `not all`.
const REDUCED_MOTION: [&str; 3] = [
    "(prefers-reduced-motion)",
    "(prefers-reduced-motion: reduce)",
    "(prefers-reduced-motion: no-preference)",
];

thread_local! {
    /// The device's `prefers-reduced-motion` setting (true for `reduce`), which the
    /// runtime sets from the window's settings before it parses stylesheets.
    static REDUCE_MOTION: Cell<bool> = const { Cell::new(false) };
}

pub fn set_prefers_reduced_motion(reduce: bool) {
    REDUCE_MOTION.with(|cell| cell.set(reduce));
}

/// The feature Stylo parses in place of `REDUCED_MOTION[form]`: a
/// `-moz-device-pixel-ratio` query that always matches (`<`) or never does (`:`),
/// whose value names the form so serialization can restore it.
fn reduced_motion_carrier(form: usize, matches: bool) -> String {
    let op = if matches { " <" } else { ":" };
    format!("(-moz-device-pixel-ratio{op} {})", 90001 + form)
}

/// Rewrites the `prefers-reduced-motion` features in a stylesheet's text to carriers
/// that match as the device setting does. The setting is read at parse time.
pub(super) fn carry(css: &str) -> Cow<'_, str> {
    const NAME: &str = "prefers-reduced-motion";
    let bytes = css.as_bytes();
    let reduce = REDUCE_MOTION.with(Cell::get);
    let mut out = String::new();
    let mut copied = 0;
    let mut search = 0;
    while let Some(found) = find_ascii_ci(&bytes[search..], NAME.as_bytes()) {
        let at = search + found;
        search = at + NAME.len();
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
            0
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
            if value.eq_ignore_ascii_case("reduce") {
                1
            } else if value.eq_ignore_ascii_case("no-preference") {
                2
            } else {
                continue;
            }
        } else {
            continue;
        };
        let matches = if form == 2 { !reduce } else { reduce };
        out.push_str(&css[copied..open]);
        out.push_str(&reduced_motion_carrier(form, matches));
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
    for (form, feature) in REDUCED_MOTION.iter().enumerate() {
        for matches in [false, true] {
            let carrier = reduced_motion_carrier(form, matches);
            if out.contains(&carrier) {
                out = out.replace(&carrier, feature);
            }
        }
    }
    out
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
