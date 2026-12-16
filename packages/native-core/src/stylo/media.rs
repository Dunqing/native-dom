//! Media queries: features rewritten before Stylo parses them, and matchMedia.
//!
//! Stylo's Servo build lacks most media features Chromium has (`forced-colors`,
//! `scripting`, `color`, ...), and turns a query that names one into `not all`.
//! It knows `prefers-color-scheme`, but reads it from the device's color
//! scheme, which the engine sets to the page's used color scheme
//! (`page_color_scheme_is_dark`). So inside media query lists (the preludes of
//! `@media`, `@import` and `@custom-media`, and CSSOM and matchMedia text) each of these
//! features is rewritten to a `-moz-device-pixel-ratio` query that always or never
//! matches, as the feature does here, and whose value names the original text so CSSOM
//! serialization can restore it. Text anywhere else (custom property values, strings,
//! selectors, comments) is left alone.
//!
//! The features that follow the window's device settings (`prefers-reduced-motion`,
//! `prefers-color-scheme`, `forced-colors`, and `pointer`, `hover`, `any-pointer` and
//! `any-hover`, which Stylo knows but reads from device fields native-core leaves at
//! their defaults) match as the thread's settings say when
//! the text is parsed, so sheets parsed before the settings change keep the old result.
//! The others have the constant values of Chromium 158 on a desktop screen.

use std::borrow::Cow;
use std::cell::{Cell, RefCell};
use std::sync::Mutex;

use selectors::matching::QuirksMode;
use style::device::Device;
use style::media_queries::{MediaList, MediaType};
use style::properties::{LonghandId, PropertyDeclaration, PropertyId, SourcePropertyDeclaration};
use style::stylesheets::{CssRuleType, CustomMediaEvaluator, Origin};
use style::values::specified::color::ColorSchemeFlags;
use style_traits::ToCss;

/// A device setting bit: `prefers-reduced-motion: reduce`.
pub const REDUCE_MOTION: u8 = 1;
/// A device setting bit: `prefers-color-scheme: dark`.
pub const DARK: u8 = 2;
/// A device setting bit: `forced-colors: active`.
pub const FORCED_COLORS: u8 = 4;
/// A device setting bit: the primary pointer is coarse and can't hover (`pointer:
/// coarse`, `hover: none`, the same for `any-pointer` and `any-hover`), as Chromium 158
/// reports under CDP's `Emulation.setTouchEmulationEnabled`.
pub const POINTER_COARSE: u8 = 8;
/// A device setting bit: no pointer (`pointer: none`, `hover: none`), as headless
/// Chromium 158 reports after touch emulation is turned off again. Neither pointer bit is
/// a fine pointer that can hover, the desktop default.
pub const POINTER_NONE: u8 = 16;
/// How many combinations of the setting bits there are.
pub(super) const SETTINGS: usize = 32;

thread_local! {
    /// The device settings (`REDUCE_MOTION` | `DARK` | `FORCED_COLORS` | a pointer bit) the runtime sets
    /// from the window's settings before it parses stylesheets.
    static DEVICE_SETTINGS: Cell<u8> = const { Cell::new(0) };
}

/// Sets this thread's device settings, which parsing bakes into a sheet.
pub fn set_media_settings(settings: u8) {
    DEVICE_SETTINGS.with(|cell| cell.set(settings & (SETTINGS as u8 - 1)));
}

/// Sets this thread's `prefers-reduced-motion` setting, keeping the others.
#[cfg(test)]
pub fn set_prefers_reduced_motion(reduce: bool) {
    let others = media_settings() & !REDUCE_MOTION;
    set_media_settings(others | if reduce { REDUCE_MOTION } else { 0 });
}

/// This thread's device settings, which parsing bakes into a sheet.
pub(super) fn media_settings() -> u8 {
    DEVICE_SETTINGS.with(Cell::get)
}

/// The values a carried feature takes.
enum Values {
    /// Discrete keywords, and the one that matches for the given settings.
    Keywords(&'static [&'static str], fn(u8) -> &'static str),
    /// An integer, and whether it is a range feature (`min-`/`max-` prefixes and
    /// comparisons).
    Integer(u32, bool),
}

/// The carried features, as Chromium 158 on a desktop screen reports them, apart from
/// the settings (Chromium-specific: a Firefox profile differs in which it supports).
/// Features Chromium lacks too (`inverted-colors`, `prefers-reduced-data`) stay
/// unknown, as in Chromium.
const FEATURES: [(&str, Values); 21] = [
    (
        "prefers-reduced-motion",
        Values::Keywords(&["no-preference", "reduce"], |s| {
            if s & REDUCE_MOTION != 0 {
                "reduce"
            } else {
                "no-preference"
            }
        }),
    ),
    (
        "prefers-color-scheme",
        Values::Keywords(&["light", "dark"], |s| {
            if s & DARK != 0 {
                "dark"
            } else {
                "light"
            }
        }),
    ),
    (
        "forced-colors",
        Values::Keywords(&["none", "active"], |s| {
            if s & FORCED_COLORS != 0 {
                "active"
            } else {
                "none"
            }
        }),
    ),
    (
        "pointer",
        Values::Keywords(&["none", "coarse", "fine"], pointer),
    ),
    (
        "any-pointer",
        Values::Keywords(&["none", "coarse", "fine"], pointer),
    ),
    ("hover", Values::Keywords(&["none", "hover"], hover)),
    ("any-hover", Values::Keywords(&["none", "hover"], hover)),
    (
        "display-mode",
        Values::Keywords(
            &[
                "browser",
                "fullscreen",
                "standalone",
                "minimal-ui",
                "window-controls-overlay",
                "picture-in-picture",
                "tabbed",
                "unframed",
            ],
            |_| "browser",
        ),
    ),
    (
        "scripting",
        Values::Keywords(&["none", "initial-only", "enabled"], |_| "enabled"),
    ),
    (
        "update",
        Values::Keywords(&["none", "slow", "fast"], |_| "fast"),
    ),
    (
        "color-gamut",
        Values::Keywords(&["srgb", "p3", "rec2020"], |_| "srgb"),
    ),
    (
        "dynamic-range",
        Values::Keywords(&["standard", "high"], |_| "standard"),
    ),
    (
        "overflow-block",
        Values::Keywords(&["none", "scroll", "paged"], |_| "scroll"),
    ),
    (
        "overflow-inline",
        Values::Keywords(&["none", "scroll"], |_| "scroll"),
    ),
    (
        "device-posture",
        Values::Keywords(&["continuous", "folded"], |_| "continuous"),
    ),
    ("color", Values::Integer(8, true)),
    ("color-index", Values::Integer(0, true)),
    ("monochrome", Values::Integer(0, true)),
    ("grid", Values::Integer(0, false)),
    ("horizontal-viewport-segments", Values::Integer(1, true)),
    ("vertical-viewport-segments", Values::Integer(1, true)),
];

/// The `pointer` and `any-pointer` value for the settings: emulation leaves one pointer,
/// so both report it.
fn pointer(settings: u8) -> &'static str {
    if settings & POINTER_NONE != 0 {
        "none"
    } else if settings & POINTER_COARSE != 0 {
        "coarse"
    } else {
        "fine"
    }
}

/// The `hover` and `any-hover` value for the settings.
fn hover(settings: u8) -> &'static str {
    if settings & (POINTER_COARSE | POINTER_NONE) != 0 {
        "none"
    } else {
        "hover"
    }
}

/// The carriers' values start here; a carrier's value less this is the index of its
/// feature text in `TEXTS`.
const CARRIER_BASE: u32 = 90001;
/// At most this many distinct feature texts are carried; later ones stay unknown.
const MAX_TEXTS: usize = 1 << 16;
const CARRIER: &str = "(-moz-device-pixel-ratio";

/// The feature texts carriers stand for, as Chromium serializes them. Global, as
/// parsed sheet contents are shared between threads.
static TEXTS: Mutex<Option<Texts>> = Mutex::new(None);

/// The carried texts by id, and the id of each.
type Texts = (Vec<Box<str>>, rustc_hash::FxHashMap<Box<str>, u32>);

fn intern(text: String) -> Option<u32> {
    let mut texts = TEXTS.lock().unwrap_or_else(|e| e.into_inner());
    let (list, index) = texts.get_or_insert_with(Default::default);
    if let Some(&id) = index.get(text.as_str()) {
        return Some(id);
    }
    if list.len() >= MAX_TEXTS {
        return None;
    }
    let id = list.len() as u32;
    let text: Box<str> = text.into();
    list.push(text.clone());
    index.insert(text, id);
    Some(id)
}

fn text_of(id: u32) -> Option<Box<str>> {
    let texts = TEXTS.lock().unwrap_or_else(|e| e.into_inner());
    texts.as_ref()?.0.get(id as usize).cloned()
}

/// Rewrites the carried features in the media query lists of a stylesheet's text (the
/// preludes of `@media`, `@import` and `@custom-media`) to carriers that match as the
/// device does.
pub(super) fn carry(css: &str) -> Cow<'_, str> {
    let settings = media_settings();
    let bytes = css.as_bytes();
    let mut out = Rewriter::new(css);
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'/' if bytes.get(i + 1) == Some(&b'*') => i = skip_comment(bytes, i),
            b'"' | b'\'' => i = skip_string(bytes, i),
            b'\\' => i += 2,
            b'@' => {
                let start = i + 1;
                let mut end = start;
                while end < bytes.len() && is_name_byte(bytes[end]) {
                    end += 1;
                }
                let name = &css[start..end];
                i = end;
                if ["media", "import", "custom-media"]
                    .iter()
                    .any(|n| name.eq_ignore_ascii_case(n))
                {
                    i = prelude_end(bytes, end);
                    carry_list(&mut out, end, i, settings);
                }
            }
            _ => i += 1,
        }
    }
    out.finish()
}

/// Rewrites the carried features in a media query list's text (`mediaText`, matchMedia)
/// as `settings` say.
fn carry_media_list(text: &str, settings: u8) -> Cow<'_, str> {
    let mut out = Rewriter::new(text);
    carry_list(&mut out, 0, text.len(), settings);
    out.finish()
}

/// A copy of the text with some ranges replaced, made only once one is.
struct Rewriter<'a> {
    text: &'a str,
    out: String,
    copied: usize,
}

impl<'a> Rewriter<'a> {
    fn new(text: &'a str) -> Self {
        Rewriter {
            text,
            out: String::new(),
            copied: 0,
        }
    }

    fn replace(&mut self, start: usize, end: usize, with: &str) {
        self.out.push_str(&self.text[self.copied..start]);
        self.out.push_str(with);
        self.copied = end;
    }

    fn finish(mut self) -> Cow<'a, str> {
        if self.copied == 0 {
            return Cow::Borrowed(self.text);
        }
        self.out.push_str(&self.text[self.copied..]);
        Cow::Owned(self.out)
    }
}

/// The end of the at-rule prelude starting at `i`: its `{` or `;` outside parentheses,
/// strings and comments.
fn prelude_end(bytes: &[u8], mut i: usize) -> usize {
    let mut depth = 0usize;
    while i < bytes.len() {
        match bytes[i] {
            b'/' if bytes.get(i + 1) == Some(&b'*') => i = skip_comment(bytes, i),
            b'"' | b'\'' => i = skip_string(bytes, i),
            b'\\' => i += 2,
            b'(' | b'[' => {
                depth += 1;
                i += 1;
            }
            b')' | b']' => {
                depth = depth.saturating_sub(1);
                i += 1;
            }
            b'{' | b';' if depth == 0 => return i,
            // A block or the end of the enclosing one ends the prelude too.
            b'}' if depth == 0 => return i,
            _ => i += 1,
        }
    }
    bytes.len().min(i)
}

/// Rewrites the carried features in `out.text[start..end]`, a media query list.
fn carry_list(out: &mut Rewriter, start: usize, end: usize, settings: u8) {
    let bytes = &out.text.as_bytes()[..end];
    let mut i = start;
    while i < end {
        match bytes[i] {
            b'/' if bytes.get(i + 1) == Some(&b'*') => i = skip_comment(bytes, i),
            b'"' | b'\'' => i = skip_string(bytes, i),
            b'\\' => i += 2,
            b'(' => match parse_feature(bytes, i, settings) {
                Some((close, text, matches)) => {
                    if let Some(id) = intern(text) {
                        out.replace(i, close + 1, &carrier(id, matches));
                    }
                    i = close + 1;
                }
                None => i += 1,
            },
            _ => i += 1,
        }
    }
}

/// The feature Stylo parses in place of the carried text `id`: a
/// `-moz-device-pixel-ratio` query that always matches (`<`) or never does (`:`).
fn carrier(id: u32, matches: bool) -> String {
    let op = if matches { " <" } else { ":" };
    format!("{CARRIER}{op} {})", CARRIER_BASE + id)
}

/// A comparison in a range query.
#[derive(Clone, Copy, PartialEq)]
enum Op {
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
}

impl Op {
    fn as_str(self) -> &'static str {
        match self {
            Op::Lt => "<",
            Op::Le => "<=",
            Op::Gt => ">",
            Op::Ge => ">=",
            Op::Eq => "=",
        }
    }

    fn holds(self, left: u32, right: u32) -> bool {
        match self {
            Op::Lt => left < right,
            Op::Le => left <= right,
            Op::Gt => left > right,
            Op::Ge => left >= right,
            Op::Eq => left == right,
        }
    }

    fn flip(self) -> Op {
        match self {
            Op::Lt => Op::Gt,
            Op::Le => Op::Ge,
            Op::Gt => Op::Lt,
            Op::Ge => Op::Le,
            Op::Eq => Op::Eq,
        }
    }

    fn is_less(self) -> bool {
        matches!(self, Op::Lt | Op::Le)
    }

    fn is_greater(self) -> bool {
        matches!(self, Op::Gt | Op::Ge)
    }
}

/// A carried feature in parentheses at `open`: the index of its `)`, its text as
/// Chromium serializes it, and whether it matches. None when the parentheses hold
/// something else.
fn parse_feature(bytes: &[u8], open: usize, settings: u8) -> Option<(usize, String, bool)> {
    let mut i = skip_ws(bytes, open + 1);
    if bytes.get(i).is_some_and(u8::is_ascii_digit) {
        // `(value op name)` or `(value op name op value)`.
        let (left, next) = parse_integer(bytes, i)?;
        let (op, next) = parse_op(bytes, skip_ws(bytes, next))?;
        let (name, next) = parse_name(bytes, skip_ws(bytes, next))?;
        let (value, ranges) = integer_feature(&name)?;
        if !ranges {
            return None;
        }
        i = skip_ws(bytes, next);
        let mut text = format!("({left} {} {name}", op.as_str());
        let mut matches = op.holds(left, value);
        if bytes.get(i) != Some(&b')') {
            let (op2, next) = parse_op(bytes, i)?;
            let (right, next) = parse_integer(bytes, skip_ws(bytes, next))?;
            if !(op.is_less() && op2.is_less() || op.is_greater() && op2.is_greater()) {
                return None;
            }
            text.push_str(&format!(" {} {right}", op2.as_str()));
            matches &= op2.holds(value, right);
            i = skip_ws(bytes, next);
        }
        if bytes.get(i) != Some(&b')') {
            return None;
        }
        text.push(')');
        return Some((i, text, matches));
    }
    let (name, next) = parse_name(bytes, i)?;
    i = skip_ws(bytes, next);
    let (prefix, base) = match name.strip_prefix("min-").or(name.strip_prefix("max-")) {
        Some(base) => (Some(&name[..3]), base),
        None => (None, name.as_str()),
    };
    let values = &FEATURES.iter().find(|(n, _)| *n == base)?.1;
    match bytes.get(i)? {
        b')' if prefix.is_none() => {
            let matches = match values {
                Values::Keywords(_, current) => {
                    !matches!(current(settings), "none" | "no-preference")
                }
                Values::Integer(value, _) => *value != 0,
            };
            Some((i, format!("({name})"), matches))
        }
        b':' => {
            i = skip_ws(bytes, i + 1);
            let (text, matches, next) = match values {
                Values::Keywords(keywords, current) if prefix.is_none() => {
                    let (value, next) = parse_name(bytes, i)?;
                    if !keywords.contains(&value.as_str()) {
                        return None;
                    }
                    let matches = value == current(settings);
                    (value, matches, next)
                }
                Values::Integer(actual, ranges) if prefix.is_none() || *ranges => {
                    let (value, next) = parse_integer(bytes, i)?;
                    let matches = match prefix {
                        Some("min") => *actual >= value,
                        Some(_) => *actual <= value,
                        None => *actual == value,
                    };
                    (value.to_string(), matches, next)
                }
                _ => return None,
            };
            i = skip_ws(bytes, next);
            (bytes.get(i) == Some(&b')')).then(|| (i, format!("({name}: {text})"), matches))
        }
        _ => {
            // `(name op value)`.
            let Values::Integer(actual, true) = values else {
                return None;
            };
            if prefix.is_some() {
                return None;
            }
            let (op, next) = parse_op(bytes, i)?;
            let (value, next) = parse_integer(bytes, skip_ws(bytes, next))?;
            i = skip_ws(bytes, next);
            let matches = op.flip().holds(value, *actual);
            (bytes.get(i) == Some(&b')'))
                .then(|| (i, format!("({name} {} {value})", op.as_str()), matches))
        }
    }
}

fn parse_name(bytes: &[u8], start: usize) -> Option<(String, usize)> {
    let mut end = start;
    while end < bytes.len() && is_name_byte(bytes[end]) {
        end += 1;
    }
    if end == start || bytes[start].is_ascii_digit() {
        return None;
    }
    let name = std::str::from_utf8(&bytes[start..end]).ok()?;
    Some((name.to_ascii_lowercase(), end))
}

fn parse_integer(bytes: &[u8], start: usize) -> Option<(u32, usize)> {
    let mut end = start;
    while end < bytes.len() && bytes[end].is_ascii_digit() {
        end += 1;
    }
    // Not an integer: a dimension, a decimal or an exponent.
    if end == start
        || bytes
            .get(end)
            .is_some_and(|b| is_name_byte(*b) || *b == b'.')
    {
        return None;
    }
    let value = std::str::from_utf8(&bytes[start..end]).ok()?.parse().ok()?;
    Some((value, end))
}

fn parse_op(bytes: &[u8], i: usize) -> Option<(Op, usize)> {
    let eq = bytes.get(i + 1) == Some(&b'=');
    match (bytes.get(i)?, eq) {
        (b'<', true) => Some((Op::Le, i + 2)),
        (b'<', false) => Some((Op::Lt, i + 1)),
        (b'>', true) => Some((Op::Ge, i + 2)),
        (b'>', false) => Some((Op::Gt, i + 1)),
        (b'=', _) => Some((Op::Eq, i + 1)),
        _ => None,
    }
}

/// The value of a carried integer feature, and whether it is a range feature.
fn integer_feature(name: &str) -> Option<(u32, bool)> {
    match FEATURES.iter().find(|(n, _)| *n == name)?.1 {
        Values::Integer(value, ranges) => Some((value, ranges)),
        Values::Keywords(..) => None,
    }
}

/// Serialized CSS with the carriers `carry` adds turned back into features.
pub(super) fn uncarry(css: String) -> String {
    if !css.contains(CARRIER) {
        return css;
    }
    let mut out = String::with_capacity(css.len());
    let mut rest = css.as_str();
    while let Some(at) = rest.find(CARRIER) {
        out.push_str(&rest[..at]);
        let after = &rest[at + CARRIER.len()..];
        let value = after
            .strip_prefix(" < ")
            .or_else(|| after.strip_prefix(": "))
            .and_then(|v| v.split_once(')'))
            .and_then(|(number, tail)| Some((number.parse::<u32>().ok()?, tail)))
            .and_then(|(number, tail)| Some((text_of(number.checked_sub(CARRIER_BASE)?)?, tail)));
        match value {
            Some((text, tail)) => {
                out.push_str(&text);
                rest = tail;
            }
            None => {
                out.push_str(CARRIER);
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// A media query list from CSSOM or matchMedia text, with the carried features matching
/// as `settings` say.
pub(super) fn parse_media_list(text: &str, settings: u8) -> MediaList {
    let carried = carry_media_list(text, settings);
    let url = super::url_data();
    let mut context = style::parser::ParserContext::new(
        Origin::Author,
        &url,
        Some(CssRuleType::Media),
        style_traits::ParsingMode::DEFAULT,
        QuirksMode::NoQuirks,
        Default::default(),
        None,
        None,
        Default::default(),
    );
    let mut input = cssparser::Parser::new(&carried);
    MediaList::parse(&mut context, &mut input)
}

/// A media query list's text as Chromium serializes it (`MediaQueryList.media`).
pub fn media_text(text: &str) -> String {
    uncarry(parse_media_list(text, 0).to_css_string())
}

/// What matchMedia evaluates a query against: the device the window's sheets are
/// styled for (`device::make_device`), with the window's media type and settings.
#[derive(Clone, Copy, PartialEq)]
pub struct MediaDevice {
    pub width: u32,
    pub height: u32,
    pub print: bool,
    pub settings: u8,
}

type DeviceKey = (u32, u32, bool);

/// Whether the media query list `text` matches `device` (`MediaQueryList.matches`).
pub fn media_matches(text: &str, device: MediaDevice) -> bool {
    thread_local! {
        /// The device last evaluated against, by its width, height and `print`.
        static DEVICE: RefCell<Option<(DeviceKey, Device)>> = const { RefCell::new(None) };
    }
    let list = parse_media_list(text, device.settings);
    let key = (device.width, device.height, device.print);
    DEVICE.with(|cell| {
        let mut cached = cell.borrow_mut();
        if cached.as_ref().is_none_or(|(k, _)| *k != key) {
            let media_type = if device.print {
                MediaType::print()
            } else {
                MediaType::screen()
            };
            let made = super::device::make_device_for(
                device.width as f32,
                device.height as f32,
                media_type,
            );
            *cached = Some((key, made));
        }
        let (_, made) = cached.as_ref().expect("set above");
        list.evaluate(
            made,
            QuirksMode::NoQuirks,
            &mut CustomMediaEvaluator::none(),
        )
    })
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

fn is_name_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b >= 0x80
}

fn skip_ws(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

/// The index after the comment starting at `i` (`/*`), or the end.
fn skip_comment(bytes: &[u8], i: usize) -> usize {
    bytes[i + 2..]
        .windows(2)
        .position(|w| w == b"*/")
        .map_or(bytes.len(), |at| i + 2 + at + 2)
}

/// The index after the string starting at `i`, which ends at its quote, an unescaped
/// newline, or the end.
fn skip_string(bytes: &[u8], i: usize) -> usize {
    let quote = bytes[i];
    let mut j = i + 1;
    while j < bytes.len() {
        match bytes[j] {
            b'\\' => j += 2,
            b'\n' => return j,
            b if b == quote => return j + 1,
            _ => j += 1,
        }
    }
    bytes.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    const DESKTOP: MediaDevice = MediaDevice {
        width: 1280,
        height: 720,
        print: false,
        settings: 0,
    };

    #[test]
    fn carries_features_only_in_media_query_lists() {
        // t251 cssom case 4: custom properties, strings, attribute selectors, comments.
        let css = ":root{--q:(prefers-color-scheme: dark); --r: (prefers-reduced-motion: reduce)} \
                   #a::before{content:\"(prefers-reduced-motion: reduce)\"} \
                   [data-x=\"(prefers-color-scheme: light)\"]{color: red} \
                   /* @media (prefers-reduced-motion) */ .b{--c:(color)}";
        assert!(matches!(carry(css), Cow::Borrowed(_)));

        let css = "@MEDIA (forced-colors: none) { a { --x: (color) } \
                   @media (color) { b {} } } \
                   @import url(\"(color).css\") (scripting: enabled); \
                   @custom-media --m (update: fast); \
                   @supports (color: red) { c {} }";
        let carried = carry(css);
        for kept in ["--x: (color)", "\"(color).css\"", "@supports (color: red)"] {
            assert!(carried.contains(kept), "{carried}");
        }
        for gone in ["(forced-colors", "@media (color)", "(scripting", "(update"] {
            assert!(!carried.contains(gone), "{carried}");
        }
        assert_eq!(uncarry(carried.into_owned()), css);
    }

    #[test]
    fn match_media_matches_chromium() {
        // Chromium 158 on a 1280x720 desktop viewport: t251 C9's sheet queries and t255's
        // matchMedia probes.
        let cases = [
            ("", true),
            ("all", true),
            ("tv", false),
            ("not print", true),
            ("(min-width: 100px) or (max-width: 50px)", true),
            ("(not (max-width: 50px))", true),
            ("((min-width: 100px))", true),
            ("(min-width: 0)", true),
            ("(min-width: 1in)", true),
            ("(min-width: calc(100px + 1em))", true),
            ("(min-width: 80em)", true),
            ("(min-width: 81em)", false),
            ("(min-width: 1280.01px)", false),
            ("(aspect-ratio > 1/1)", true),
            ("(any-hover: hover)", true),
            ("(resolution: 1dppx)", true),
            ("(-webkit-min-device-pixel-ratio: 1)", true),
            ("(min-device-width: 100px)", true),
            ("(prefers-color-scheme: light)", true),
            ("(prefers-color-scheme: dark)", false),
            ("(prefers-color-scheme)", true),
            ("(prefers-reduced-motion)", false),
            ("(prefers-reduced-motion: no-preference)", true),
            ("(forced-colors: none)", true),
            ("(forced-colors: active)", false),
            ("not (forced-colors: active)", true),
            ("(forced-colors)", false),
            ("(prefers-contrast)", false),
            ("(prefers-contrast: no-preference)", true),
            ("(prefers-contrast: more)", false),
            ("(prefers-reduced-transparency)", false),
            ("(prefers-reduced-transparency: reduce)", false),
            ("(prefers-reduced-transparency: no-preference)", true),
            ("(display-mode: browser)", true),
            ("(display-mode: standalone)", false),
            ("(display-mode: unframed)", false),
            ("not all and (display-mode: unframed)", true),
            ("(scripting: enabled)", true),
            ("(scripting: none)", false),
            ("(update: fast)", true),
            ("(color)", true),
            ("(min-color: 8)", true),
            ("(color > 8)", false),
            ("(4 < color <= 8)", true),
            ("(color-gamut: srgb)", true),
            ("(color-gamut: p3)", false),
            ("(dynamic-range: standard)", true),
            ("(dynamic-range: high)", false),
            ("(overflow-block: scroll)", true),
            ("(overflow-inline: scroll)", true),
            ("(grid: 0)", true),
            ("(grid)", false),
            ("(monochrome)", false),
            ("(monochrome: 0)", true),
            ("(horizontal-viewport-segments: 1)", true),
            ("(device-posture: continuous)", true),
            ("(inverted-colors: none)", false),
            ("(prefers-reduced-data: no-preference)", false),
            ("(scan: progressive)", false),
            ("(bogus)", false),
            ("(prefers-reduced-motion) or (hover: hover)", true),
            ("(min-width: 100px) and (hover: hover)", true),
        ];
        for (query, want) in cases {
            assert_eq!(media_matches(query, DESKTOP), want, "{query}");
        }
    }

    #[test]
    fn match_media_follows_the_device() {
        let print = MediaDevice {
            print: true,
            settings: DARK | REDUCE_MOTION | FORCED_COLORS,
            ..DESKTOP
        };
        for (query, want) in [
            ("print and (prefers-color-scheme: dark)", true),
            ("screen", false),
            ("(prefers-reduced-motion: reduce)", true),
            ("(forced-colors)", true),
            ("(max-width: 1279px)", false),
        ] {
            assert_eq!(media_matches(query, print), want, "{query}");
        }
        let narrow = MediaDevice {
            width: 500,
            ..DESKTOP
        };
        assert!(media_matches("(max-width: 1279px)", narrow));
    }

    #[test]
    fn pointer_and_hover_follow_the_pointer_bits() {
        // Chromium 158 headless: the default, under Emulation.setTouchEmulationEnabled
        // and after turning it off again.
        let queries = [
            "(pointer: fine)",
            "(pointer: coarse)",
            "(pointer)",
            "(any-pointer: coarse)",
            "(hover: hover)",
            "(hover)",
            "(any-hover: none)",
        ];
        for (settings, want) in [
            (0, [true, false, true, false, true, true, false]),
            (
                POINTER_COARSE,
                [false, true, true, true, false, false, true],
            ),
            (
                POINTER_NONE,
                [false, false, false, false, false, false, true],
            ),
        ] {
            let device = MediaDevice {
                settings,
                ..DESKTOP
            };
            for (query, want) in queries.iter().zip(want) {
                assert_eq!(media_matches(query, device), want, "{settings} {query}");
            }
        }
        assert_eq!(media_text("(ANY-HOVER:None)"), "(any-hover: none)");
    }

    #[test]
    fn media_text_serializes_as_chromium() {
        for (text, want) in [
            ("", ""),
            ("tv", "tv"),
            ("(MIN-WIDTH:100PX)", "(min-width: 100px)"),
            ("(aspect-ratio: 16/9)", "(aspect-ratio: 16 / 9)"),
            ("screen and", "not all"),
            ("@media screen", "not all"),
            (", screen", "not all, screen"),
            ("(min-width: 100px", "(min-width: 100px)"),
            ("(FORCED-COLORS:None)", "(forced-colors: none)"),
            ("not (Forced-Colors: active)", "not (forced-colors: active)"),
            ("(MIN-COLOR:08)", "(min-color: 8)"),
            ("(4<color<=8)", "(4 < color <= 8)"),
            (
                "(prefers-reduced-motion) or (scripting)",
                "(prefers-reduced-motion) or (scripting)",
            ),
            ("(bogus: 1)", "(bogus: 1)"),
        ] {
            assert_eq!(media_text(text), want, "{text}");
        }
    }

    #[test]
    fn sheets_follow_the_thread_settings() {
        let css = "@media (prefers-color-scheme: dark) and (forced-colors: active) {}";
        set_media_settings(DARK | FORCED_COLORS);
        let dark = carry(css).into_owned();
        set_media_settings(0);
        let light = carry(css).into_owned();
        assert_ne!(dark, light);
        assert_eq!(uncarry(dark), css);
        assert_eq!(uncarry(light), css);
    }
}
