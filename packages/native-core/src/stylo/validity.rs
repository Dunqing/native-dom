//! Input values for constraint validation, after the HTML Standard and Chromium: value
//! sanitization, values as numbers (dates and times in milliseconds) and the valid email
//! address check.

use std::cell::RefCell;
use std::collections::HashMap;

use napi::bindgen_prelude::{FnArgs, Function, FunctionRef};

/// The HTML Standard's value sanitization for an input of type `kind`. `multiple` is the
/// email input's `multiple` attribute. Range values need the input's limits, so
/// `sanitize_range` sanitizes them; color values are returned as they are.
pub(super) fn sanitize(kind: &str, value: String, multiple: bool) -> String {
    let strip_newlines = |v: &str| v.replace(['\r', '\n'], "");
    match kind {
        "text" | "search" | "tel" | "password" => {
            if value.contains(['\r', '\n']) {
                strip_newlines(&value)
            } else {
                value
            }
        }
        "url" => trim_ascii_whitespace(&strip_newlines(&value)).to_owned(),
        "email" if multiple => strip_newlines(&value)
            .split(',')
            .map(trim_ascii_whitespace)
            .collect::<Vec<_>>()
            .join(","),
        "email" => trim_ascii_whitespace(&strip_newlines(&value)).to_owned(),
        "number" if !is_valid_number(&value) => String::new(),
        "date" if !is_valid_date(&value) => String::new(),
        "datetime-local" => normalize_date_time_local(&value).unwrap_or_default(),
        "month" if month_as_number(&value).is_none() => String::new(),
        "time" if !is_valid_time(&value) => String::new(),
        "week" if !is_valid_week(&value) => String::new(),
        _ => value,
    }
}

/// A range input's value sanitization, as Chromium's `StepRange::ClampValue` does it and
/// the runtime's `sanitizeRangeValue` mirrors: an invalid value becomes the midpoint, the
/// result is clamped to `min` and `max` (a `max` below `min` is `min`) and snapped to the
/// nearest step from `base` (`None`: `step=any`), rounding up on a tie. A range value is
/// therefore never out of range or off its step.
pub(super) fn sanitize_range(
    value: &str,
    min: f64,
    max: f64,
    step: Option<f64>,
    base: f64,
) -> String {
    const EPSILON: f64 = 1e-10;
    let max = max.max(min);
    let mut number = value_as_number("range", value)
        .unwrap_or(min + (max - min) / 2.0)
        .clamp(min, max);
    if let Some(step) = step {
        let mut snapped = base + ((number - base) / step + 0.5 + EPSILON).floor() * step;
        if snapped > max {
            snapped = base + ((max - base) / step + EPSILON).floor() * step;
        }
        if snapped < min {
            snapped = base + ((min - base) / step - EPSILON).ceil() * step;
        }
        // Like the runtime's `Number(snapped.toFixed(12))`: drops float noise such as
        // 0.30000000000000004.
        number = format!("{snapped:.12}").parse().unwrap_or(snapped);
    }
    // `-0` serializes as `0`, as in JavaScript.
    format!("{}", number + 0.0)
}

fn trim_ascii_whitespace(value: &str) -> &str {
    value.trim_matches(['\t', '\n', '\x0c', '\r', ' '])
}

/// A steppable type's allowed value step in value-as-number units: the `step` attribute
/// (`None` for `any`), else the default, as Chromium's StepRange rounds it: date, month
/// and week round the parsed step to a whole number of at least 1, time and
/// datetime-local the step in milliseconds.
pub(super) fn allowed_step(kind: &str, step: Option<&str>) -> Option<f64> {
    let (default_step, scale, _) = step_parameters(kind)?;
    if step.is_some_and(|s| s.trim().eq_ignore_ascii_case("any")) {
        return None;
    }
    let mut step = step
        .and_then(js_parse_float)
        .filter(|s| s.is_finite() && *s > 0.0)
        .unwrap_or(default_step);
    if matches!(kind, "date" | "month" | "week") {
        step = step.round().max(1.0);
    }
    step *= scale;
    if matches!(kind, "time" | "datetime-local") {
        step = step.round().max(1.0);
    }
    Some(step)
}

/// JavaScript's `parseFloat`: the longest leading decimal number.
pub(super) fn js_parse_float(value: &str) -> Option<f64> {
    let value = value.trim_start();
    let bytes = value.as_bytes();
    let mut end = usize::from(matches!(bytes.first(), Some(b'+' | b'-')));
    let mut longest = None;
    let mut seen_dot = false;
    while let Some(&b) = bytes.get(end) {
        if b.is_ascii_digit() {
            end += 1;
            longest = Some(end);
        } else if b == b'.' && !seen_dot {
            seen_dot = true;
            end += 1;
        } else {
            break;
        }
    }
    let mut longest = longest?;
    if matches!(bytes.get(longest), Some(b'e' | b'E')) {
        let mut exp = longest + 1;
        if matches!(bytes.get(exp), Some(b'+' | b'-')) {
            exp += 1;
        }
        let digits = bytes[exp..]
            .iter()
            .take_while(|b| b.is_ascii_digit())
            .count();
        if digits > 0 {
            longest = exp + digits;
        }
    }
    value[..longest].parse().ok()
}

/// Per steppable type: the default step, the scale from `step` units to value-as-number
/// units, and the default step base.
pub(super) fn step_parameters(kind: &str) -> Option<(f64, f64, f64)> {
    Some(match kind {
        "date" => (1.0, 86_400_000.0, 0.0),
        "datetime-local" | "time" => (60.0, 1000.0, 0.0),
        "month" | "number" | "range" => (1.0, 1.0, 0.0),
        // Monday, January 5, 1970.
        "week" => (1.0, 604_800_000.0, -259_200_000.0),
        _ => return None,
    })
}

/// The value as a number, for steppable types: dates and times in milliseconds since the
/// epoch (UTC), months since January 1970.
pub(super) fn value_as_number(kind: &str, value: &str) -> Option<f64> {
    if value.is_empty() {
        return None;
    }
    match kind {
        "number" | "range" => is_valid_number(value)
            .then(|| value.parse::<f64>().ok())
            .flatten(),
        "date" => {
            let (y, m, d) = parse_date(value)?;
            is_valid_date(value).then(|| utc(y, m - 1, d, 0.0))
        }
        "datetime-local" => {
            let (date, time) = value.split_once('T')?;
            let (y, m, d) = parse_date(date)?;
            Some(utc(y, m - 1, d, time_as_number(time)?))
        }
        "month" => month_as_number(value),
        "time" => time_as_number(value),
        "week" => {
            let (year, week) = parse_week(value)?;
            Some(iso_week_start(year, week))
        }
        _ => None,
    }
}

/// Digits only, at least `min` of them.
fn digits(value: &str, min: usize) -> Option<i64> {
    (value.len() >= min && value.bytes().all(|b| b.is_ascii_digit()))
        .then(|| value.parse().ok())
        .flatten()
}

/// `YYYY-MM-DD` (four or more year digits), not checked for a real date.
fn parse_date(value: &str) -> Option<(i64, i64, i64)> {
    let mut parts = value.rsplitn(3, '-');
    let d = parts.next()?;
    let m = parts.next()?;
    let y = parts.next()?;
    (d.len() == 2 && m.len() == 2).then_some(())?;
    Some((digits(y, 4)?, digits(m, 2)?, digits(d, 2)?))
}

/// The largest time a JavaScript Date holds, in milliseconds from the epoch.
const MAX_TIME: f64 = 8.64e15;

fn is_valid_date(value: &str) -> bool {
    let Some((y, m, d)) = parse_date(value) else {
        return false;
    };
    y >= 1
        && (1..=12).contains(&m)
        && d >= 1
        && d <= days_in_month(y, m)
        && utc(y, m - 1, d, 0.0).abs() <= MAX_TIME
}

fn is_leap_year(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

fn days_in_month(y: i64, m: i64) -> i64 {
    match m {
        2 if is_leap_year(y) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// Days from 1970-01-01 to the first of `month0` (0-based, normalized like Date.UTC).
fn days_from_civil(year: i64, month0: i64) -> i64 {
    let y = year + month0.div_euclid(12);
    let m = month0.rem_euclid(12) + 1;
    // Howard Hinnant's days_from_civil.
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Date.UTC without its mapping of years 0-99 onto 1900-1999; `ms` is the time of day.
fn utc(year: i64, month0: i64, day: i64, ms: f64) -> f64 {
    (days_from_civil(year, month0) + day - 1) as f64 * 86_400_000.0 + ms
}

/// `HH:MM`, `HH:MM:SS` or `HH:MM:SS.s{1,3}`, as hours, minutes, seconds and milliseconds.
fn parse_time(value: &str) -> Option<(i64, i64, i64, i64)> {
    let (hm, rest) = match value.get(5..) {
        Some(rest) if rest.is_empty() || rest.starts_with(':') => (&value[..5], rest),
        _ => return None,
    };
    let (h, m) = hm.split_once(':')?;
    let (h, m) = (digits(h, 2)?, digits(m, 2)?);
    if rest.is_empty() {
        return Some((h, m, 0, 0));
    }
    let rest = &rest[1..];
    let (s, fraction) = rest.split_once('.').unwrap_or((rest, ""));
    if s.len() != 2 {
        return None;
    }
    let s = digits(s, 2)?;
    let ms = if rest.contains('.') {
        if fraction.is_empty() || fraction.len() > 3 {
            return None;
        }
        digits(fraction, 1)? * 10i64.pow(3 - fraction.len() as u32)
    } else {
        0
    };
    Some((h, m, s, ms))
}

fn time_as_number(value: &str) -> Option<f64> {
    let (h, m, s, ms) = parse_time(value)?;
    Some((((h * 60 + m) * 60 + s) * 1000 + ms) as f64)
}

fn is_valid_time(value: &str) -> bool {
    parse_time(value).is_some_and(|(h, m, s, _)| h <= 23 && m <= 59 && s <= 59)
}

/// A valid local date and time, normalized: `T` separator, seconds and fraction dropped
/// when zero.
fn normalize_date_time_local(value: &str) -> Option<String> {
    let split = value.find(['T', ' '])?;
    let (date, time) = (&value[..split], &value[split + 1..]);
    if !is_valid_date(date) || !is_valid_time(time) {
        return None;
    }
    let (_, _, s, _) = parse_time(time)?;
    // Past the largest time a JavaScript Date holds (275760-09-13T00:00Z) is invalid, as
    // in Chromium.
    let (y, m, d) = parse_date(date)?;
    if utc(y, m - 1, d, time_as_number(time)?) > MAX_TIME {
        return None;
    }
    let mut out = format!("{date}T{}", &time[..5]);
    if time.len() > 5 {
        let fraction = time.get(9..).unwrap_or("").trim_end_matches('0');
        if s != 0 || !fraction.is_empty() {
            out.push_str(&time[5..8]);
            if !fraction.is_empty() {
                out.push('.');
                out.push_str(fraction);
            }
        }
    }
    Some(out)
}

fn month_as_number(value: &str) -> Option<f64> {
    let (y, m) = value.rsplit_once('-')?;
    let (y, m) = (
        digits(y, 4)?,
        (m.len() == 2).then(|| digits(m, 2)).flatten()?,
    );
    // A month starting past the largest time a JavaScript Date holds (275760-09) is
    // invalid, as in Chromium.
    (y >= 1 && (1..=12).contains(&m) && utc(y, m - 1, 1, 0.0) <= MAX_TIME)
        .then(|| ((y - 1970) * 12 + m - 1) as f64)
}

fn parse_week(value: &str) -> Option<(i64, i64)> {
    let (y, w) = value.rsplit_once("-W")?;
    Some((
        digits(y, 4)?,
        (w.len() == 2).then(|| digits(w, 2)).flatten()?,
    ))
}

/// Monday of ISO week `week` of `year`, in milliseconds.
fn iso_week_start(year: i64, week: i64) -> f64 {
    let jan4 = days_from_civil(year, 0) + 3;
    // 1970-01-01 was a Thursday; ISO weekday 1 (Monday) to 7 (Sunday).
    let weekday = (jan4 + 3).rem_euclid(7) + 1;
    (jan4 - weekday + 1 + (week - 1) * 7) as f64 * 86_400_000.0
}

fn iso_weeks_in_year(year: i64) -> i64 {
    let jan1 = (days_from_civil(year, 0) + 3).rem_euclid(7) + 1;
    if jan1 == 4 || (jan1 == 3 && is_leap_year(year)) {
        53
    } else {
        52
    }
}

fn is_valid_week(value: &str) -> bool {
    parse_week(value).is_some_and(|(y, w)| {
        y >= 1 && w >= 1 && w <= iso_weeks_in_year(y) && iso_week_start(y, w).abs() <= MAX_TIME
    })
}

/// A valid floating-point number, as the HTML Standard defines it, that is finite.
pub(super) fn is_valid_number(value: &str) -> bool {
    let bytes = value.as_bytes();
    let mut i = usize::from(bytes.first() == Some(&b'-'));
    let int_start = i;
    while bytes.get(i).is_some_and(u8::is_ascii_digit) {
        i += 1;
    }
    let int_digits = i - int_start;
    if bytes.get(i) == Some(&b'.') {
        i += 1;
        let start = i;
        while bytes.get(i).is_some_and(u8::is_ascii_digit) {
            i += 1;
        }
        if i == start {
            return false;
        }
    } else if int_digits == 0 {
        return false;
    }
    if matches!(bytes.get(i), Some(b'e' | b'E')) {
        i += 1;
        if matches!(bytes.get(i), Some(b'+' | b'-')) {
            i += 1;
        }
        let start = i;
        while bytes.get(i).is_some_and(u8::is_ascii_digit) {
            i += 1;
        }
        if i == start {
            return false;
        }
    }
    i == bytes.len() && value.parse::<f64>().is_ok_and(f64::is_finite)
}

/// A JavaScript `parseInt(value, 10)` that is a non-negative integer, as Chromium reads
/// `minlength` and `maxlength`.
pub(super) fn non_negative_integer(value: &str) -> Option<usize> {
    let value = trim_ascii_whitespace(value);
    let value = value.strip_prefix('+').unwrap_or(value);
    let end = value
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(value.len());
    value[..end].parse().ok()
}

/// Whether an `<input type=url>` value is a valid URL. Chromium checks it with KURL, which
/// accepts what the URL Standard does and also spaces in the host (GURL escapes them):
/// Chromium 158 finds `http://a b` and `http://ex ample.com` valid. Chromium-specific.
pub(super) fn is_valid_url(value: &str) -> bool {
    if url::Url::parse(value).is_ok() {
        return true;
    }
    let Some((scheme, rest)) = value.split_once("://") else {
        return false;
    };
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let (authority, tail) = rest.split_at(end);
    authority.contains(' ')
        && url::Url::parse(&format!("{scheme}://{}{tail}", authority.replace(' ', "x"))).is_ok()
}

/// The HTML Standard's valid email address. As in Chromium, a domain that isn't ASCII
/// is checked after its conversion to ASCII (IDNA, as `url` does for a host).
pub(super) fn is_valid_email(value: &str) -> bool {
    let Some((local, domain)) = value.split_once('@') else {
        return false;
    };
    let ascii;
    let domain = if domain.is_ascii() {
        domain
    } else {
        match url::Host::parse(domain) {
            Ok(url::Host::Domain(d)) => {
                ascii = d;
                ascii.as_str()
            }
            _ => return false,
        }
    };
    !local.is_empty()
        && local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".!#$%&'*+/=?^_`{|}~-".contains(&b))
        && domain.split('.').all(|label| {
            let bytes = label.as_bytes();
            !bytes.is_empty()
                && bytes.len() <= 63
                && bytes
                    .iter()
                    .all(|b| b.is_ascii_alphanumeric() || *b == b'-')
                && bytes[0] != b'-'
                && bytes[bytes.len() - 1] != b'-'
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_values_as_numbers() {
        assert_eq!(value_as_number("date", "1970-01-02"), Some(86_400_000.0));
        assert_eq!(value_as_number("date", "2019-02-29"), None);
        assert_eq!(value_as_number("month", "1970-02"), Some(1.0));
        assert_eq!(value_as_number("time", "01:00:01.5"), Some(3_601_500.0));
        assert_eq!(value_as_number("week", "1970-W02"), Some(345_600_000.0));
        assert_eq!(
            value_as_number("datetime-local", "1970-01-01T00:01"),
            Some(60_000.0)
        );
        assert_eq!(value_as_number("number", "1e3"), Some(1000.0));
        assert_eq!(value_as_number("number", "1."), None);
        assert!(is_valid_week("2020-W53"));
        assert!(!is_valid_week("2021-W53"));
    }

    #[test]
    fn sanitizes_values() {
        assert_eq!(sanitize("number", "abc".into(), false), "");
        assert_eq!(sanitize("email", " a@b , c@d".into(), true), "a@b,c@d");
        assert_eq!(
            sanitize("datetime-local", "2020-01-01 10:00:00.500".into(), false),
            "2020-01-01T10:00:00.5"
        );
        assert_eq!(sanitize("time", "24:00".into(), false), "");
        assert_eq!(sanitize_range("50", 0.0, 10.0, Some(1.0), 0.0), "10");
        assert_eq!(sanitize_range("-5", 0.0, 100.0, Some(1.0), 0.0), "0");
        assert_eq!(sanitize_range("4", 0.0, 10.0, Some(3.0), 0.0), "3");
        assert_eq!(sanitize_range("4.5", 0.0, 10.0, Some(3.0), 0.0), "6");
        assert_eq!(sanitize_range("10", 0.0, 10.0, Some(3.0), 0.0), "9");
        assert_eq!(sanitize_range("3", 5.0, 1.0, Some(1.0), 5.0), "5");
        assert_eq!(sanitize_range("abc", 0.0, 10.0, Some(1.0), 0.0), "5");
        assert_eq!(sanitize_range("0.3", 0.0, 1.0, Some(0.1), 0.0), "0.3");
        assert_eq!(sanitize_range("2.25", 0.0, 10.0, None, 0.0), "2.25");
        assert_eq!(sanitize_range("-5", -10.0, 0.0, Some(3.0), -10.0), "-4");
        // With no min attribute the value attribute is the step base (Chromium 158).
        assert_eq!(sanitize_range("4", 0.0, 10.0, Some(3.0), 4.0), "4");
        assert_eq!(sanitize_range("4.5", 0.0, 10.0, Some(3.0), 4.5), "4.5");
        assert_eq!(sanitize_range("0", 0.0, 10.0, Some(3.0), 4.0), "1");
        // Past the largest Date: sanitized to "" in Chromium 158.
        assert_eq!(sanitize("month", "275760-09".into(), false), "275760-09");
        assert_eq!(sanitize("month", "275760-10".into(), false), "");
        assert_eq!(
            sanitize("datetime-local", "275760-09-13T00:00".into(), false),
            "275760-09-13T00:00"
        );
        assert_eq!(
            sanitize("datetime-local", "275760-09-13T00:01".into(), false),
            ""
        );
        assert_eq!(sanitize("email", "a@b\nc,d@e".into(), true), "a@bc,d@e");
    }

    #[test]
    fn rounds_steps_as_chromium() {
        let day = 86_400_000.0;
        assert_eq!(allowed_step("date", Some("1.5")), Some(2.0 * day));
        assert_eq!(allowed_step("date", Some("0.4")), Some(day));
        assert_eq!(allowed_step("number", Some("0.4")), Some(0.4));
        assert_eq!(allowed_step("time", Some("0.0004")), Some(1.0));
        assert_eq!(allowed_step("time", Some("any")), None);
        assert_eq!(allowed_step("time", None), Some(60_000.0));
    }

    #[test]
    fn checks_email_addresses() {
        assert!(is_valid_email("a.b+c@ex-ample.com"));
        assert!(!is_valid_email("a b@example.com"));
        assert!(!is_valid_email("a@-b.com"));
        // Chromium checks the domain after converting it to ASCII (punycode).
        assert!(is_valid_email("a@bücher.de"));
        assert!(!is_valid_email("ä@b.de"));
    }

    #[test]
    fn checks_urls_as_chromium() {
        assert!(is_valid_url("http://a b"));
        assert!(is_valid_url("http://ex ample.com/x y"));
        assert!(!is_valid_url("not a url"));
        assert!(!is_valid_url("http://"));
    }
}

/// What the runtime's pattern evaluator answers for a `(pattern, value)` pair.
#[cfg_attr(test, allow(dead_code))] // Read only by the napi evaluator.
const PATTERN_MATCH: u32 = 0;
const PATTERN_MISMATCH: u32 = 1;
const PATTERN_INVALID: u32 = 2;

/// A cached pattern: whether it compiles, and its results by value.
#[derive(Default)]
struct CachedPattern {
    invalid: bool,
    mismatches: HashMap<Box<str>, bool>,
}

/// Bounds on the cache, so values typed one character at a time can't grow it forever.
const MAX_CACHED_PATTERNS: usize = 256;
const MAX_CACHED_VALUES: usize = 1024;

/// The runtime's pattern evaluator, called with a pattern and a value.
type PatternEvaluator = FunctionRef<FnArgs<(String, String)>, u32>;

thread_local! {
    /// The runtime's pattern evaluator: a JavaScript function `(pattern, value)` that
    /// returns 0 (match), 1 (mismatch) or 2 (invalid pattern), using V8's RegExp. The
    /// `napi_env` is the one it was registered from: every native call that reaches
    /// constraint validation comes from JavaScript on this thread, so it is live then.
    static PATTERN_EVALUATOR: RefCell<Option<(napi::sys::napi_env, PatternEvaluator)>> =
        const { RefCell::new(None) };
    /// Evaluator results by pattern and value, shared by every document on the thread.
    static PATTERN_CACHE: RefCell<HashMap<Box<str>, CachedPattern>> =
        RefCell::new(HashMap::new());
}

/// Registers the runtime's pattern evaluator for this thread (see `PATTERN_EVALUATOR`).
pub(crate) fn set_pattern_evaluator(
    env: napi::Env,
    evaluator: Function<FnArgs<(String, String)>, u32>,
) -> napi::Result<()> {
    let evaluator = evaluator.create_ref()?;
    drop(PATTERN_EVALUATOR.with(|e| e.replace(Some((env.raw(), evaluator)))));
    PATTERN_CACHE.with(|c| c.borrow_mut().clear());
    Ok(())
}

/// Whether `value` fails to match the `pattern` attribute `pattern`, as the HTML Standard
/// says: the pattern compiled with the `v` flag, anchored as `^(?:pattern)$`, and ignored
/// when it doesn't compile. The pattern is an ECMAScript regular expression, so the
/// runtime evaluates it with V8's RegExp, once per pattern and value: later checks read
/// the cache. Without an evaluator (native tests), nothing mismatches.
pub(super) fn pattern_mismatch(pattern: &str, value: &str) -> bool {
    let cached = PATTERN_CACHE.with(|c| {
        let cache = c.borrow();
        let entry = cache.get(pattern)?;
        if entry.invalid {
            return Some(false);
        }
        entry.mismatches.get(value).copied()
    });
    if let Some(mismatch) = cached {
        return mismatch;
    }
    let Some(answer) = evaluate_pattern(pattern, value) else {
        return false;
    };
    PATTERN_CACHE.with(|c| {
        let mut cache = c.borrow_mut();
        if cache.len() >= MAX_CACHED_PATTERNS && !cache.contains_key(pattern) {
            cache.clear();
        }
        let entry = cache.entry(pattern.into()).or_default();
        if answer == PATTERN_INVALID {
            entry.invalid = true;
            entry.mismatches.clear();
        } else {
            if entry.mismatches.len() >= MAX_CACHED_VALUES {
                entry.mismatches.clear();
            }
            entry
                .mismatches
                .insert(value.into(), answer == PATTERN_MISMATCH);
        }
    });
    answer == PATTERN_MISMATCH
}

/// Calls the runtime's evaluator; `None` without one, or when the call fails. Rust tests
/// have no evaluator, and their binary can't link the napi calls (no Node to resolve them).
#[cfg(test)]
fn evaluate_pattern(_pattern: &str, _value: &str) -> Option<u32> {
    None
}

#[cfg(not(test))]
fn evaluate_pattern(pattern: &str, value: &str) -> Option<u32> {
    PATTERN_EVALUATOR.with(|e| {
        let evaluator = e.borrow();
        let (raw_env, evaluator) = evaluator.as_ref()?;
        let env = napi::Env::from_raw(*raw_env);
        let answer = evaluator
            .borrow_back(&env)
            .and_then(|f| f.call((pattern.to_owned(), value.to_owned()).into()))
            .ok()?;
        matches!(answer, PATTERN_MATCH | PATTERN_MISMATCH | PATTERN_INVALID).then_some(answer)
    })
}
