/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

//! Write colors into CSS strings.

use super::{
    AbsoluteColor, ColorFlags, ColorSpace,
    parsing::{NumberOrAngleComponent, NumberOrPercentageComponent},
};
use crate::values::normalize;
use cssparser::color::{OPAQUE, clamp_unit_f32, serialize_color_alpha};
use std::fmt::{self, Write};
use style_traits::{CssWriter, ToCss};

/// A [`ModernComponent`] can serialize to `none`, `nan`, `infinity` and
/// floating point values.
struct ModernComponent<'a>(&'a Option<f32>);

impl<'a> ToCss for ModernComponent<'a> {
    fn to_css<W>(&self, dest: &mut CssWriter<W>) -> fmt::Result
    where
        W: fmt::Write,
    {
        if let Some(value) = self.0 {
            if value.is_finite() {
                if crate::is_chromium() {
                    return write_chromium_component(dest, *value);
                }
                value.to_css(dest)
            } else if value.is_nan() {
                dest.write_str("calc(NaN)")
            } else {
                debug_assert!(value.is_infinite());
                if value.is_sign_negative() {
                    dest.write_str("calc(-infinity)")
                } else {
                    dest.write_str("calc(infinity)")
                }
            }
        } else {
            dest.write_str("none")
        }
    }
}

// native-dom patch: Chromium 158 writes the components and alpha of color(), lab(), lch(),
// oklab() and oklch(), and of hsl() and hwb() with a `none` component, from their float
// values: six significant digits, exact ties away from zero (0.8828125 -> `0.882813`), fixed
// notation from 1e-6 up to below 1e6 with trailing decimal zeros removed (`0.000015`,
// `120000`), and otherwise an exponent with the zeros kept (`1.00000e-7`, `1.23457e+6`).
// Other CSS numbers use `%.6g` (vendored dtoa-short). See docs/design/browser-profiles.md,
// "Number format".
fn write_chromium_component<W: Write>(dest: &mut W, value: f32) -> fmt::Result {
    if value == 0.0 {
        return dest.write_char('0');
    }
    let mut value = f64::from(value);
    let mut buf = Scratch::new();
    write!(buf, "{:.5e}", value)?;
    if is_exact_tie(value, buf.exponent()) {
        // `{:.5e}` rounds exact ties to even. One f64 step away from zero is past the tie
        // and still rounds to the same neighbour, the one away from zero.
        value = f64::from_bits(value.to_bits() + 1);
        buf = Scratch::new();
        write!(buf, "{:.5e}", value)?;
    }
    let exponent = buf.exponent();
    if !(-6..6).contains(&exponent) {
        let mantissa = buf.as_str().split('e').next().unwrap_or_default();
        let sign = if exponent < 0 { '-' } else { '+' };
        return write!(dest, "{}e{}{}", mantissa, sign, exponent.abs());
    }
    let mut fixed = Scratch::new();
    write!(fixed, "{:.*}", (5 - exponent) as usize, value)?;
    let text = fixed.as_str();
    if text.contains('.') {
        dest.write_str(text.trim_end_matches('0').trim_end_matches('.'))
    } else {
        // Exponent 5: `{:.0}` writes an integer, whose zeros stay (`120000`).
        dest.write_str(text)
    }
}

/// The alpha of a color function in modern syntax: Chromium 158 writes it as a component
/// (`/ 0.882813`, `/ 1.00000e-7`); cssparser rounds it to two or three decimals (native-dom
/// patch).
fn write_modern_alpha<W: Write>(dest: &mut W, alpha: Option<f32>) -> fmt::Result {
    match alpha {
        Some(alpha) if crate::is_chromium() && alpha != OPAQUE => {
            dest.write_str(" / ")?;
            write_chromium_component(dest, alpha)
        },
        _ => serialize_color_alpha(dest, alpha, false),
    }
}

/// Whether `value` lies exactly halfway between two six-digit decimals whose first digit
/// is at 10^`exponent`, that is whether 2 * |value| * 10^p is an odd integer, p = 5 -
/// `exponent`. With |value| = odd * 2^(zeros + q), that product is odd * 5^p *
/// 2^(zeros + q + 1 + p).
fn is_exact_tie(value: f64, exponent: i32) -> bool {
    let bits = value.to_bits();
    let biased = ((bits >> 52) & 0x7ff) as i32;
    let fraction = bits & ((1 << 52) - 1);
    let (mantissa, q) = if biased == 0 {
        (fraction, -1074)
    } else {
        (fraction | 1 << 52, biased - 1075)
    };
    let zeros = mantissa.trailing_zeros() as i32;
    let odd = mantissa >> zeros;
    let p = 5 - exponent;
    if zeros + q + 1 + p != 0 {
        return false;
    }
    // For p >= 0, odd * 5^p is odd. For p < 0, odd / 5^-p must be an integer, odd as well.
    p >= 0 || 5u64.checked_pow((-p) as u32).is_some_and(|divisor| odd % divisor == 0)
}

/// A stack buffer for `write_chromium_component`, so writing a color component allocates no
/// heap string (f8922f5; not measured). Its longest text is 14 bytes (`-0.00000123457`).
struct Scratch {
    bytes: [u8; 32],
    len: usize,
}

impl Scratch {
    fn new() -> Self {
        Scratch {
            bytes: [0; 32],
            len: 0,
        }
    }

    fn as_str(&self) -> &str {
        std::str::from_utf8(&self.bytes[..self.len]).unwrap_or_default()
    }

    /// The decimal exponent of a `{:e}` text.
    fn exponent(&self) -> i32 {
        self.as_str()
            .split_once('e')
            .and_then(|(_, exponent)| exponent.parse().ok())
            .unwrap_or(0)
    }
}

impl Write for Scratch {
    fn write_str(&mut self, s: &str) -> fmt::Result {
        let end = self.len + s.len();
        let bytes = self.bytes.get_mut(self.len..end).ok_or(fmt::Error)?;
        bytes.copy_from_slice(s.as_bytes());
        self.len = end;
        Ok(())
    }
}

impl ToCss for NumberOrPercentageComponent {
    fn to_css<W>(&self, dest: &mut CssWriter<W>) -> fmt::Result
    where
        W: Write,
    {
        use crate::values::computed::Percentage;

        match self {
            Self::Number(number) => number.to_css(dest)?,
            Self::Percentage(percentage) => Percentage(*percentage).to_css(dest)?,
        }
        Ok(())
    }
}

impl ToCss for NumberOrAngleComponent {
    fn to_css<W>(&self, dest: &mut CssWriter<W>) -> fmt::Result
    where
        W: Write,
    {
        use crate::values::computed::Angle;

        match self {
            Self::Number(number) => number.to_css(dest)?,
            Self::Angle(degrees) => Angle::from_degrees(*degrees).to_css(dest)?,
        }
        Ok(())
    }
}

impl ToCss for AbsoluteColor {
    fn to_css<W>(&self, dest: &mut CssWriter<W>) -> fmt::Result
    where
        W: Write,
    {
        match self.color_space {
            ColorSpace::Srgb if self.flags.contains(ColorFlags::IS_LEGACY_SRGB) => {
                // The "none" keyword is not supported in the rgb/rgba legacy syntax.
                let has_alpha = self.alpha != OPAQUE;

                dest.write_str(if has_alpha { "rgba(" } else { "rgb(" })?;
                clamp_unit_f32(self.components.0).to_css(dest)?;
                dest.write_str(", ")?;
                clamp_unit_f32(self.components.1).to_css(dest)?;
                dest.write_str(", ")?;
                clamp_unit_f32(self.components.2).to_css(dest)?;

                // Legacy syntax does not allow none components.
                serialize_color_alpha(dest, Some(self.alpha), true)?;

                dest.write_char(')')
            },
            ColorSpace::Hsl | ColorSpace::Hwb => {
                if self.flags.intersects(ColorFlags::NONE_FLAGS) {
                    dest.write_str(if self.color_space == ColorSpace::Hsl {
                        "hsl("
                    } else {
                        "hwb("
                    })?;
                    ModernComponent(&self.c0()).to_css(dest)?;
                    for component in [self.c1(), self.c2()] {
                        dest.write_char(' ')?;
                        if let Some(value) = component {
                            if crate::is_chromium() && value.is_finite() {
                                write_chromium_component(dest, value)?;
                            } else {
                                value.to_css(dest)?;
                            }
                            dest.write_char('%')?;
                        } else {
                            dest.write_str("none")?;
                        }
                    }
                    write_modern_alpha(dest, self.alpha())?;
                    dest.write_char(')')
                } else if self.flags.contains(ColorFlags::IS_LEGACY_SRGB) {
                    self.into_srgb_legacy().to_css(dest)
                } else {
                    self.to_color_space(ColorSpace::Srgb).to_css(dest)
                }
            },
            ColorSpace::Oklab | ColorSpace::Lab | ColorSpace::Oklch | ColorSpace::Lch => {
                if let ColorSpace::Oklab | ColorSpace::Oklch = self.color_space {
                    dest.write_str("ok")?;
                }
                if let ColorSpace::Oklab | ColorSpace::Lab = self.color_space {
                    dest.write_str("lab(")?;
                } else {
                    dest.write_str("lch(")?;
                }
                ModernComponent(&self.c0()).to_css(dest)?;
                dest.write_char(' ')?;
                ModernComponent(&self.c1()).to_css(dest)?;
                dest.write_char(' ')?;
                ModernComponent(&self.c2()).to_css(dest)?;
                write_modern_alpha(dest, self.alpha())?;
                dest.write_char(')')
            },
            _ => {
                #[cfg(debug_assertions)]
                match self.color_space {
                    ColorSpace::Srgb => {
                        debug_assert!(
                            !self.flags.contains(ColorFlags::IS_LEGACY_SRGB),
                            "legacy srgb is not a color function"
                        );
                    },
                    ColorSpace::SrgbLinear
                    | ColorSpace::DisplayP3
                    | ColorSpace::DisplayP3Linear
                    | ColorSpace::A98Rgb
                    | ColorSpace::ProphotoRgb
                    | ColorSpace::Rec2020
                    | ColorSpace::XyzD50
                    | ColorSpace::XyzD65 => {
                        // These color spaces are allowed.
                    },
                    ColorSpace::Hsl
                    | ColorSpace::Hwb
                    | ColorSpace::Lab
                    | ColorSpace::Oklab
                    | ColorSpace::Lch
                    | ColorSpace::Oklch => {
                        unreachable!("other color spaces do not support color() syntax")
                    },
                };

                dest.write_str("color(")?;
                self.color_space.to_css(dest)?;
                dest.write_char(' ')?;
                ModernComponent(&self.c0()).to_css(dest)?;
                dest.write_char(' ')?;
                ModernComponent(&self.c1()).to_css(dest)?;
                dest.write_char(' ')?;
                ModernComponent(&self.c2()).to_css(dest)?;

                write_modern_alpha(dest, self.alpha())?;

                dest.write_char(')')
            },
        }
    }
}

impl AbsoluteColor {
    /// Write a string to `dest` that represents a color as an author would
    /// enter it.
    /// NOTE: The format of the output is NOT according to any specification,
    /// but makes assumptions about the best ways that authors would want to
    /// enter color values in style sheets, devtools, etc.
    pub fn write_author_preferred_value<W>(&self, dest: &mut CssWriter<W>) -> fmt::Result
    where
        W: Write,
    {
        macro_rules! precision {
            ($v:expr) => {{ ($v * 100.0).round() / 100.0 }};
        }
        macro_rules! number {
            ($c:expr) => {{
                if let Some(v) = $c.map(normalize) {
                    precision!(v).to_css(dest)?;
                } else {
                    write!(dest, "none")?;
                }
            }};
        }
        macro_rules! percentage {
            ($c:expr) => {{
                if let Some(v) = $c.map(normalize) {
                    precision!(v).to_css(dest)?;
                    dest.write_char('%')?;
                } else {
                    write!(dest, "none")?;
                }
            }};
        }
        macro_rules! unit_percentage {
            ($c:expr) => {{
                if let Some(v) = $c.map(normalize) {
                    precision!(v * 100.0).to_css(dest)?;
                    dest.write_char('%')?;
                } else {
                    write!(dest, "none")?;
                }
            }};
        }
        macro_rules! angle {
            ($c:expr) => {{
                if let Some(v) = $c.map(normalize) {
                    precision!(v).to_css(dest)?;
                    dest.write_str("deg")?;
                } else {
                    write!(dest, "none")?;
                }
            }};
        }

        match self.color_space {
            ColorSpace::Srgb => {
                write!(dest, "rgb(")?;
                unit_percentage!(self.c0());
                dest.write_char(' ')?;
                unit_percentage!(self.c1());
                dest.write_char(' ')?;
                unit_percentage!(self.c2());
                serialize_color_alpha(dest, self.alpha(), false)?;
                dest.write_char(')')
            },
            ColorSpace::Hsl | ColorSpace::Hwb => {
                dest.write_str(if self.color_space == ColorSpace::Hsl {
                    "hsl("
                } else {
                    "hwb("
                })?;
                angle!(self.c0());
                dest.write_char(' ')?;
                percentage!(self.c1());
                dest.write_char(' ')?;
                percentage!(self.c2());
                serialize_color_alpha(dest, self.alpha(), false)?;
                dest.write_char(')')
            },
            ColorSpace::Lab | ColorSpace::Oklab => {
                if self.color_space == ColorSpace::Oklab {
                    dest.write_str("ok")?;
                }
                dest.write_str("lab(")?;
                if self.color_space == ColorSpace::Lab {
                    percentage!(self.c0())
                } else {
                    unit_percentage!(self.c0())
                }
                dest.write_char(' ')?;
                number!(self.c1());
                dest.write_char(' ')?;
                number!(self.c2());
                serialize_color_alpha(dest, self.alpha(), false)?;
                dest.write_char(')')
            },
            ColorSpace::Lch | ColorSpace::Oklch => {
                if self.color_space == ColorSpace::Oklch {
                    dest.write_str("ok")?;
                }
                dest.write_str("lch(")?;
                number!(self.c0());
                dest.write_char(' ')?;
                number!(self.c1());
                dest.write_char(' ')?;
                angle!(self.c2());
                serialize_color_alpha(dest, self.alpha(), false)?;
                dest.write_char(')')
            },
            ColorSpace::SrgbLinear
            | ColorSpace::DisplayP3
            | ColorSpace::DisplayP3Linear
            | ColorSpace::A98Rgb
            | ColorSpace::ProphotoRgb
            | ColorSpace::Rec2020
            | ColorSpace::XyzD50
            | ColorSpace::XyzD65 => {
                dest.write_str("color(")?;
                self.color_space.to_css(dest)?;
                dest.write_char(' ')?;
                number!(self.c0());
                dest.write_char(' ')?;
                number!(self.c1());
                dest.write_char(' ')?;
                number!(self.c2());
                serialize_color_alpha(dest, self.alpha(), false)?;
                dest.write_char(')')
            },
        }
    }
}
