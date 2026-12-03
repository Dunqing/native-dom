//! A deterministic font model: no font files, only the advance widths of the printable
//! ASCII characters in Arial, Times New Roman and Courier New (measured from their
//! metric-compatible Liberation fonts) and their vertical metrics. Other characters get
//! an average advance, CJK and other wide characters one em.

use style::properties::ComputedValues;
use style::values::computed::font::{GenericFontFamily, LineHeight, SingleFontFamily};

#[path = "font_tables.rs"]
mod font_tables;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Face {
    Sans,
    Serif,
    Mono,
}

/// The metrics of one font at one size, in CSS px.
#[derive(Clone, Copy, Debug)]
pub(crate) struct FontMetrics {
    pub face: Face,
    pub bold: bool,
    pub size: f32,
    /// Rounded as Chromium rounds the font's ascent, descent and line gap.
    pub ascent: f32,
    pub descent: f32,
    pub line_gap: f32,
    pub x_height: f32,
    pub letter_spacing: f32,
    pub word_spacing: f32,
}

impl FontMetrics {
    pub(crate) fn from_style(style: &ComputedValues) -> Self {
        let font = style.get_font();
        let size = font.font_size.computed_size().px();
        let face = face_of(style);
        let bold = font.font_weight.value() >= 600.0;
        // ascent, descent and line gap in em (units per em 2048).
        let (ascent, descent, gap) = match face {
            Face::Sans => (1854.0 / 2048.0, 434.0 / 2048.0, 67.0 / 2048.0),
            Face::Serif => (1825.0 / 2048.0, 443.0 / 2048.0, 87.0 / 2048.0),
            Face::Mono => (1705.0 / 2048.0, 615.0 / 2048.0, 0.0),
        };
        let x_height = match face {
            Face::Serif => 0.459,
            _ => 0.519,
        };
        let inherited = style.get_inherited_text();
        let letter_spacing = inherited
            .letter_spacing
            .0
            .resolve(style::values::computed::Length::new(size))
            .px();
        let word_spacing = inherited
            .word_spacing
            .resolve(style::values::computed::Length::new(size))
            .px();
        Self {
            face,
            bold,
            size,
            ascent: (ascent * size).round(),
            descent: (descent * size).round(),
            line_gap: (gap * size).round(),
            x_height: x_height * size,
            letter_spacing,
            word_spacing,
        }
    }

    /// The height of the font's content area: ascent plus descent.
    pub(crate) fn content_height(&self) -> f32 {
        self.ascent + self.descent
    }

    pub(crate) fn normal_line_height(&self) -> f32 {
        self.ascent + self.descent + self.line_gap
    }

    /// The advance of `c`, from its width in font units (2048 per em), as Chromium scales
    /// unhinted advances.
    pub(crate) fn advance(&self, c: char) -> f32 {
        let units = match self.face {
            Face::Mono => {
                if is_wide(c) {
                    2048
                } else {
                    1229
                }
            }
            face => {
                let code = c as u32;
                if (0x20..0x7f).contains(&code) {
                    let table = match (face, self.bold) {
                        (Face::Serif, false) => &font_tables::SERIF,
                        (Face::Serif, true) => &font_tables::SERIF_BOLD,
                        (_, false) => &font_tables::SANS,
                        (_, true) => &font_tables::SANS_BOLD,
                    };
                    table[(code - 0x20) as usize]
                } else if c == '\u{a0}' {
                    if face == Face::Serif {
                        512
                    } else {
                        569
                    }
                } else if is_wide(c) {
                    2048
                } else if is_zero_width(c) {
                    0
                } else if face == Face::Serif {
                    1024
                } else {
                    1139
                }
            }
        };
        units as f32 * self.size / 2048.0
    }

    /// The advance of `text`, with letter spacing after every character, unrounded.
    pub(crate) fn advance_of(&self, text: &str) -> f32 {
        let mut width = 0.0;
        for c in text.chars() {
            width += self.advance(c) + self.letter_spacing;
            if c == ' ' {
                width += self.word_spacing;
            }
        }
        width
    }

    /// The advance of `text` in Chromium's 1/64 px layout units, rounded up as Chromium
    /// sizes a run of shaped text.
    pub(crate) fn measure(&self, text: &str) -> f32 {
        ceil_unit(self.advance_of(text))
    }
}

/// Rounds a run of text's advance up to Chromium's layout unit, 1/64 px
/// (`LayoutUnit::FromFloatCeil`), allowing for float error.
pub(crate) fn ceil_unit(width: f32) -> f32 {
    (width * 64.0 - 0.01).ceil() / 64.0
}

/// Snaps to Chromium's layout unit, 1/64 px.
pub(crate) fn snap(value: f32) -> f32 {
    (value * 64.0).round() / 64.0
}

/// The used line height of `style`, for the font metrics `font` of the same style.
pub(crate) fn line_height(style: &ComputedValues, font: &FontMetrics) -> f32 {
    match style.get_font().line_height {
        LineHeight::Normal => font.normal_line_height(),
        LineHeight::Number(number) => snap(number.0 * font.size),
        LineHeight::Length(length) => snap(length.0.px()),
    }
}

fn face_of(style: &ComputedValues) -> Face {
    let family = &style.get_font().font_family;
    for single in family.families.iter() {
        match single {
            SingleFontFamily::Generic(generic) => {
                return match generic {
                    GenericFontFamily::Monospace => Face::Mono,
                    GenericFontFamily::Serif => Face::Serif,
                    _ => Face::Sans,
                };
            }
            SingleFontFamily::FamilyName(name) => {
                let name = name.name.to_ascii_lowercase();
                if name.contains("mono")
                    || name.contains("courier")
                    || name.contains("consolas")
                    || name.contains("menlo")
                    || name.contains("monaco")
                    || name.contains("code")
                {
                    return Face::Mono;
                }
                if name.contains("times")
                    || name.contains("georgia")
                    || (name.contains("serif") && !name.contains("sans"))
                {
                    return Face::Serif;
                }
                if name.contains("arial")
                    || name.contains("helvetica")
                    || name.contains("sans")
                    || name.contains("roboto")
                    || name.contains("inter")
                    || name.contains("system")
                    || name.contains("segoe")
                {
                    return Face::Sans;
                }
                // An unknown family is usually not installed; the next one is tried.
            }
        }
    }
    // Chromium's default standard font is Times New Roman.
    Face::Serif
}

fn is_wide(c: char) -> bool {
    matches!(c as u32,
        0x1100..=0x115F
        | 0x2E80..=0x303E
        | 0x3041..=0x33FF
        | 0x3400..=0x4DBF
        | 0x4E00..=0x9FFF
        | 0xA000..=0xA4CF
        | 0xAC00..=0xD7A3
        | 0xF900..=0xFAFF
        | 0xFE30..=0xFE4F
        | 0xFF00..=0xFF60
        | 0xFFE0..=0xFFE6
        | 0x1F300..=0x1F64F
        | 0x1F900..=0x1F9FF
        | 0x20000..=0x3FFFD)
}

fn is_zero_width(c: char) -> bool {
    matches!(c as u32, 0x200B..=0x200F | 0x2060..=0x2064 | 0xFEFF | 0x0300..=0x036F)
}

/// Whether `c` (a CJK ideograph or kana) allows a line break on either side.
pub(crate) fn breaks_around(c: char) -> bool {
    is_wide(c) && !matches!(c as u32, 0xFF00..=0xFF60 | 0x3000..=0x303E)
}
