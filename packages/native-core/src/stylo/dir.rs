//! `:dir()` in stylesheets. Stylo's Servo build doesn't parse it (it is Gecko-only
//! there), so every rule that used it was dropped. Each `:dir(<ident>)` is rewritten
//! to the custom state `:state(--_nd-dir-<ident>)` before Stylo parses the text,
//! `dom.rs` matches that state with the element's directionality as `matches()` does
//! (`DocumentStore::element_is_rtl`), and CSSOM serialization turns it back.
//!
//! As in Chromium 158, the argument is any identifier, kept as written (`:dir(RTL)`
//! serializes as written), matched ignoring ASCII case, and an identifier other than
//! `ltr` and `rtl` matches nothing; anything else (`:dir()`, `:dir('rtl')`,
//! `:dir(rtl, ltr)`) stays as it is, so Stylo drops the rule as Chromium does. An
//! identifier with an escape is left as it is too (a gap: Chromium accepts it).
//! The state names `--_nd-dir-*` are reserved, like the `--_nd-` carrier properties.
//! No snapshot records a direction: `restyle_for_direction_change` restyles what a
//! direction change can reach.

use std::borrow::Cow;

use super::carried::{comment_end, string_end, value_end};

/// The prefix of the custom state that carries `:dir(<ident>)`.
const STATE_PREFIX: &str = "--_nd-dir-";
const CARRIER_OPEN: &str = ":state(--_nd-dir-";

/// Whether `css` may contain `:dir(` (ASCII case-insensitive).
fn mentions_dir(css: &str) -> bool {
    css.as_bytes()
        .windows(5)
        .any(|w| w[0] == b':' && w[4] == b'(' && w[1..4].eq_ignore_ascii_case(b"dir"))
}

fn is_name_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b >= 0x80
}

/// The end of the identifier at `start` if one starts there without escapes: a
/// name-start character, or `-` followed by a name-start character or `-`.
fn ident_end(bytes: &[u8], start: usize) -> Option<usize> {
    let starts_name = |b: u8| b.is_ascii_alphabetic() || b == b'_' || b >= 0x80;
    let first = *bytes.get(start)?;
    let valid = starts_name(first)
        || (first == b'-'
            && bytes
                .get(start + 1)
                .is_some_and(|&b| starts_name(b) || b == b'-'));
    if !valid {
        return None;
    }
    let mut end = start + 1;
    while end < bytes.len() && is_name_char(bytes[end]) {
        end += 1;
    }
    (bytes.get(end) != Some(&b'\\')).then_some(end)
}

fn skip_whitespace(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

/// `css` (a stylesheet, a rule, a selector list or a supports condition) with every
/// `:dir(<ident>)` outside strings, comments and custom property values rewritten to
/// its carrier.
pub(super) fn carry(css: &str) -> Cow<'_, str> {
    if !mentions_dir(css) {
        return Cow::Borrowed(css);
    }
    let bytes = css.as_bytes();
    let mut out = String::new();
    let mut copied = 0;
    let mut i = 0;
    // Whether a statement (a declaration or a rule) may start here.
    let mut statement_start = true;
    while i < bytes.len() {
        match bytes[i] {
            b'"' | b'\'' => {
                i = string_end(bytes, i);
                statement_start = false;
                continue;
            }
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                i = comment_end(bytes, i);
                continue;
            }
            b'\\' => {
                i += 1;
                i += css[i..].chars().next().map_or(0, char::len_utf8);
                statement_start = false;
                continue;
            }
            b if b.is_ascii_whitespace() => {}
            b'{' | b'}' | b';' => statement_start = true,
            b'-' if statement_start && bytes.get(i + 1) == Some(&b'-') => {
                // A custom property's declaration: its value is not CSS to rewrite.
                statement_start = false;
                let name_end = ident_end(bytes, i).unwrap_or(i + 2);
                let colon = skip_whitespace(bytes, name_end);
                if bytes.get(colon) == Some(&b':') {
                    i = value_end(css, colon + 1, true);
                    continue;
                }
                i = name_end;
                continue;
            }
            b'u' | b'U'
                if bytes
                    .get(i..i + 4)
                    .is_some_and(|w| w.eq_ignore_ascii_case(b"url("))
                    && (i == 0 || !is_name_char(bytes[i - 1])) =>
            {
                // An unquoted URL is one token: skip it whole. A quoted one is a string.
                statement_start = false;
                let start = skip_whitespace(bytes, i + 4);
                i = match bytes.get(start) {
                    Some(b'"' | b'\'') => start,
                    _ => bytes[start..]
                        .iter()
                        .position(|&b| b == b')')
                        .map_or(bytes.len(), |at| start + at + 1),
                };
                continue;
            }
            b':' => {
                statement_start = false;
                let open = i + 5;
                if bytes.get(i + 4) == Some(&b'(')
                    && bytes[i + 1..i + 4].eq_ignore_ascii_case(b"dir")
                    && (i == 0 || bytes[i - 1] != b':')
                {
                    let arg_start = skip_whitespace(bytes, open);
                    if let Some(arg_end) = ident_end(bytes, arg_start) {
                        let close = skip_whitespace(bytes, arg_end);
                        if bytes.get(close) == Some(&b')') {
                            out.push_str(&css[copied..i]);
                            out.push_str(CARRIER_OPEN);
                            out.push_str(&css[arg_start..arg_end]);
                            out.push(')');
                            copied = close + 1;
                            i = close + 1;
                            continue;
                        }
                    }
                }
            }
            _ => statement_start = false,
        }
        i += 1;
    }
    if copied == 0 {
        return Cow::Borrowed(css);
    }
    out.push_str(&css[copied..]);
    Cow::Owned(out)
}

/// Serialized CSS with each carrier `carry` adds turned back into the `:dir()` it
/// carries.
pub(super) fn uncarry(css: String) -> String {
    if !css.contains(CARRIER_OPEN) {
        return css;
    }
    let bytes = css.as_bytes();
    let mut out = String::with_capacity(css.len());
    let mut copied = 0;
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'"' | b'\'' => {
                i = string_end(bytes, i);
                continue;
            }
            b':' if css[i..].starts_with(CARRIER_OPEN) => {
                let arg_start = i + CARRIER_OPEN.len();
                if let Some(arg_end) = ident_end(bytes, arg_start) {
                    if bytes.get(arg_end) == Some(&b')') {
                        out.push_str(&css[copied..i]);
                        out.push_str(":dir(");
                        out.push_str(&css[arg_start..arg_end]);
                        out.push(')');
                        copied = arg_end + 1;
                        i = arg_end + 1;
                        continue;
                    }
                }
            }
            _ => {}
        }
        i += 1;
    }
    out.push_str(&css[copied..]);
    out
}

/// The `:dir()` argument a custom state carries, if it is a carrier.
pub(super) fn carried_argument(state: &str) -> Option<&str> {
    state.strip_prefix(STATE_PREFIX)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carries_dir_in_selectors_only() {
        assert_eq!(
            carry(":host(:dir(rtl)) svg { transform: rotate(90deg) } a:DIR( RTL ){}"),
            ":host(:state(--_nd-dir-rtl)) svg { transform: rotate(90deg) } \
             a:state(--_nd-dir-RTL){}"
        );
        // Strings, comments, custom property values and invalid arguments stay.
        for css in [
            "a { content: \":dir(rtl)\" }",
            "/* :dir(rtl) */ a {}",
            "a { --x: :dir(rtl); --y: { b:dir(ltr) {} } }",
            "a { background: url(x:dir(rtl).png) }",
            ":dir() {} :dir('rtl') {} :dir(rtl, ltr) {} :dir(1) {} :dir(r\\74l) {}",
        ] {
            assert_eq!(carry(css), css);
        }
        assert_eq!(
            carry("a { --x: :dir(rtl); & :dir(ltr) {} }"),
            "a { --x: :dir(rtl); & :state(--_nd-dir-ltr) {} }"
        );
    }

    #[test]
    fn uncarries_what_it_carries() {
        for css in [
            ":host(:dir(rtl)) svg { transform: rotate(90deg); }",
            "a:dir(RTL), :is(:dir(foo))::before { }",
        ] {
            assert_eq!(uncarry(carry(css).into_owned()), css);
        }
        let text = "a::before { content: \":state(--_nd-dir-rtl)\"; }";
        assert_eq!(uncarry(text.to_owned()), text);
    }
}
