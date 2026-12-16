/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#![no_std]

extern crate dtoa;

use core::fmt::Write;
use core::sync::atomic::{AtomicBool, Ordering};
use core::{fmt, str};

// native-dom patch: Chromium's number format, for the Chromium browser profile. Chromium
// serializes every CSS number as C's `%.6g` of a double: six significant digits, exact
// ties to even (`88.28125` -> `88.2812`), trailing zeros removed, and an exponent below
// 1e-4 or from 1e6 up (`1.5e-05`, `1.23457e+06`). This crate's own format, which
// Firefox uses, rounds the shortest decimal form half up (`88.2813`) and writes no
// exponent (`0.000015`, `1234570`). See native-dom's docs/design/browser-profiles.md,
// "Numbers, colors and alignment keywords".
static CHROMIUM: AtomicBool = AtomicBool::new(false);

/// Switches every later `write` to Chromium's format (native-dom patch). One profile
/// serves the whole process, so this is set once, before any style is serialized.
pub fn set_chromium(enabled: bool) {
    CHROMIUM.store(enabled, Ordering::Relaxed);
}

/// Format the given `value` into `dest` and return the notation it uses.
#[inline]
pub fn write<W: Write, V: Floating>(dest: &mut W, value: V) -> DtoaResult {
    Floating::write(value, dest)
}

/// Form of the formatted floating-point number.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub struct Notation {
    /// Whether it contains a decimal point.
    pub decimal_point: bool,
    /// Whether it uses E-notation.
    pub scientific: bool,
}

impl Notation {
    fn integer() -> Self {
        Notation {
            decimal_point: false,
            scientific: false,
        }
    }
}

/// Result of formatting the number.
pub type DtoaResult = Result<Notation, fmt::Error>;

pub trait Floating : dtoa::Float {
    fn write<W: Write>(self, dest: &mut W) -> DtoaResult;
}

impl Floating for f32 {
    fn write<W: Write>(self, dest: &mut W) -> DtoaResult {
        if CHROMIUM.load(Ordering::Relaxed) && self.is_finite() {
            // Stylo parses CSS numbers as f32, Chromium as double. The shortest decimal
            // form of the f32 is what the source said when it had at most six
            // significant digits (and for most seven-digit ones), so reading it back as a double gives Chromium's
            // value: `50.00005` is 50.0000496 as f32 (`50`) and 50.00005000000000166
            // as a double (`50.0001`, as Chromium 158 writes it).
            let mut buf = dtoa::Buffer::new();
            let value = buf.format_finite(self).parse().unwrap_or(self as f64);
            return write_chromium(dest, value);
        }
        write_with_prec(dest, self, 6)
    }
}

impl Floating for f64 {
    fn write<W: Write>(self, dest: &mut W) -> DtoaResult {
        if CHROMIUM.load(Ordering::Relaxed) && self.is_finite() {
            return write_chromium(dest, self);
        }
        write_with_prec(dest, self, 15)
    }
}

/// Writes `value` as C's `%.6g` (native-dom patch; see `set_chromium`). Zero, either
/// sign, is `0`. Rust's `{:.N}` and `{:.Ne}` round exact ties to even, as glibc does.
pub fn write_chromium<W: Write>(dest: &mut W, value: f64) -> DtoaResult {
    if value == 0.0 || !value.is_finite() {
        dest.write_str("0")?;
        return Ok(Notation::integer());
    }
    let mut buf = Scratch::new();
    // The exponent after rounding to six significant digits.
    write!(buf, "{:.5e}", value)?;
    let scientific = buf.as_str();
    let (mantissa, exponent) = scientific.split_once('e').unwrap_or((scientific, "0"));
    let exponent: i32 = exponent.parse().unwrap_or(0);
    if !(-4..6).contains(&exponent) {
        let sign = if exponent < 0 { '-' } else { '+' };
        let mantissa = trim_zeros(mantissa);
        write!(dest, "{}e{}{:02}", mantissa, sign, exponent.abs())?;
        return Ok(Notation {
            decimal_point: mantissa.contains('.'),
            scientific: true,
        });
    }
    let mut fixed = Scratch::new();
    let decimals = (5 - exponent) as usize;
    write!(fixed, "{:.*}", decimals, value)?;
    let text = trim_zeros(fixed.as_str());
    dest.write_str(text)?;
    Ok(Notation {
        decimal_point: text.contains('.'),
        scientific: false,
    })
}

fn trim_zeros(text: &str) -> &str {
    if text.contains('.') {
        text.trim_end_matches('0').trim_end_matches('.')
    } else {
        text
    }
}

/// A stack buffer for `write_chromium`. `%.6g` of a finite double is at most 13 bytes
/// (`-1.23457e+308`, `-0.000123457`).
struct Scratch {
    bytes: [u8; 32],
    len: usize,
}

impl Scratch {
    fn new() -> Self {
        Scratch { bytes: [0; 32], len: 0 }
    }

    fn as_str(&self) -> &str {
        // safety: only `write_str` fills the buffer, with whole UTF-8 strings.
        unsafe { str::from_utf8_unchecked(&self.bytes[..self.len]) }
    }
}

impl Write for Scratch {
    fn write_str(&mut self, s: &str) -> fmt::Result {
        let end = self.len + s.len();
        if end > self.bytes.len() {
            return Err(fmt::Error);
        }
        self.bytes[self.len..end].copy_from_slice(s.as_bytes());
        self.len = end;
        Ok(())
    }
}

fn write_with_prec<W, V>(dest: &mut W, value: V, prec: usize) -> DtoaResult
where
    W: Write,
    V: dtoa::Float
{
    let mut buf = dtoa::Buffer::new();
    let str = buf.format_finite(value);

    const SCRATCH_LEN: usize = core::mem::size_of::<dtoa::Buffer>() + 1;
    let mut scratch = [b'\0'; SCRATCH_LEN];
    debug_assert!(str.len() < SCRATCH_LEN);
    unsafe {
        core::ptr::copy_nonoverlapping(str.as_bytes().as_ptr(), scratch.as_mut_ptr().offset(1), str.len());
    }
    let (result, notation) = restrict_prec(&mut scratch[0..str.len() + 1], prec);
    dest.write_str(if cfg!(debug_assertions) {
        str::from_utf8(result).unwrap()
    } else {
        // safety: dtoa only generates ascii.
        unsafe { str::from_utf8_unchecked(result) }
    })?;
    Ok(notation)
}

fn restrict_prec(buf: &mut [u8], prec: usize) -> (&[u8], Notation) {
    let len = buf.len();
    // Put a leading zero to capture any carry.
    debug_assert!(buf[0] == b'\0', "Caller must prepare an empty byte for us");
    buf[0] = b'0';
    // Remove the sign for now. We will put it back at the end.
    let sign = match buf[1] {
        s @ b'+' | s @ b'-' => {
            buf[1] = b'0';
            Some(s)
        }
        _ => None,
    };
    // Locate dot, exponent, and the first significant digit.
    let mut pos_dot = None;
    let mut pos_exp = None;
    let mut prec_start = None;
    for i in 1..len {
        if buf[i] == b'.' {
            debug_assert!(pos_dot.is_none());
            pos_dot = Some(i);
        } else if buf[i] == b'e' {
            pos_exp = Some(i);
            // We don't change exponent part, so stop here.
            break;
        } else if prec_start.is_none() && buf[i] != b'0' {
            debug_assert!(buf[i] >= b'1' && buf[i] <= b'9');
            prec_start = Some(i);
        }
    }
    let prec_start = match prec_start {
        Some(i) => i,
        // If there is no non-zero digit at all, it is just zero.
        None => return (&buf[0..1], Notation::integer()),
    };
    // Coefficient part ends at 'e' or the length.
    let coeff_end = pos_exp.unwrap_or(len);
    // Decimal dot is effectively at the end of coefficient part if no
    // dot presents before that.
    let pos_dot = pos_dot.unwrap_or(coeff_end);
    // Find the end position of the number within the given precision.
    let prec_end = {
        let end = prec_start + prec;
        if pos_dot > prec_start && pos_dot <= end {
            end + 1
        } else {
            end
        }
    };
    let mut new_coeff_end = coeff_end;
    if prec_end < coeff_end {
        // Round to the given precision.
        let next_char = buf[prec_end];
        new_coeff_end = prec_end;
        if next_char >= b'5' {
            for i in (0..prec_end).rev() {
                if buf[i] == b'.' {
                    continue;
                }
                if buf[i] != b'9' {
                    buf[i] += 1;
                    new_coeff_end = i + 1;
                    break;
                }
                buf[i] = b'0';
            }
        }
    }
    if new_coeff_end < pos_dot {
        // If the precision isn't enough to reach the dot, set all digits
        // in-between to zero and keep the number until the dot.
        for i in new_coeff_end..pos_dot {
            buf[i] = b'0';
        }
        new_coeff_end = pos_dot;
    } else {
        // Strip any trailing zeros.
        for i in (0..new_coeff_end).rev() {
            if buf[i] != b'0' {
                if buf[i] == b'.' {
                    new_coeff_end = i;
                }
                break;
            }
            new_coeff_end = i;
        }
    }
    // Move exponent part if necessary.
    let real_end = if let Some(pos_exp) = pos_exp {
        let exp_len = len - pos_exp;
        if new_coeff_end != pos_exp {
            for i in 0..exp_len {
                buf[new_coeff_end + i] = buf[pos_exp + i];
            }
        }
        new_coeff_end + exp_len
    } else {
        new_coeff_end
    };
    // Add back the sign and strip the leading zero.
    let result = if let Some(sign) = sign {
        if buf[1] == b'0' && buf[2] != b'.' {
            buf[1] = sign;
            &buf[1..real_end]
        } else {
            debug_assert!(buf[0] == b'0');
            buf[0] = sign;
            &buf[0..real_end]
        }
    } else {
        if buf[0] == b'0' && buf[1] != b'.' {
            &buf[1..real_end]
        } else {
            &buf[0..real_end]
        }
    };
    // Generate the notation info.
    let notation = Notation {
        decimal_point: pos_dot < new_coeff_end,
        scientific: pos_exp.is_some(),
    };
    (result, notation)
}
