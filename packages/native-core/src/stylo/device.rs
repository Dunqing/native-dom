//! The Stylo `Device` the engine styles for: a fixed viewport and font metrics.

use selectors::matching::QuirksMode;
use style::context::{RegisteredSpeculativePainter, RegisteredSpeculativePainters};
use style::device::servo::{FontMetricsProvider, MediaData};
use style::device::Device;
use style::font_metrics::FontMetrics;
use style::media_queries::MediaType;
use style::properties::style_structs::Font;
use style::properties::ComputedValues;
use style::queries::values::{
    PrefersColorScheme, PrefersContrast, PrefersReducedMotion, PrefersReducedTransparency,
};
use style::servo::media_features::PointerCapabilities;
use style::values::computed::font::{
    FontFamily, GenericFontFamily, QueryFontMetricsFlags, SingleFontFamily,
};
use style::values::computed::{CSSPixelLength, Length};
use style::Atom;

/// The three fonts this engine has metrics for, with no font files: Arial, Times New
/// Roman and Courier New, through their metric-compatible Liberation fonts. Layout
/// measures text with the same faces (`layout/text.rs`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Face {
    Sans,
    Serif,
    Mono,
}

impl Face {
    /// The face a font-family list resolves to: the first generic or known family.
    pub(crate) fn of(family: &FontFamily) -> Face {
        Self::of_with(family, |name| Self::of_name(name))
    }

    /// [`Face::of`], with `named` resolving a family name to the face it names (`None`
    /// for an unknown family), so a caller can memoize it.
    pub(crate) fn of_with(
        family: &FontFamily,
        mut named: impl FnMut(&Atom) -> Option<Face>,
    ) -> Face {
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
                    // An unknown family is usually not installed; the next one is tried.
                    if let Some(face) = named(&name.name) {
                        return face;
                    }
                }
            }
        }
        // Chromium's default standard font is Times New Roman.
        Face::Serif
    }

    /// The face a family name stands for, by substrings of its name.
    pub(crate) fn of_name(name: &str) -> Option<Face> {
        let name = name.to_ascii_lowercase();
        if name.contains("mono")
            || name.contains("courier")
            || name.contains("consolas")
            || name.contains("menlo")
            || name.contains("monaco")
            || name.contains("code")
        {
            return Some(Face::Mono);
        }
        if name.contains("times")
            || name.contains("georgia")
            || (name.contains("serif") && !name.contains("sans"))
        {
            return Some(Face::Serif);
        }
        if name.contains("arial")
            || name.contains("helvetica")
            || name.contains("sans")
            || name.contains("roboto")
            || name.contains("inter")
            || name.contains("system")
            || name.contains("segoe")
        {
            return Some(Face::Sans);
        }
        None
    }

    /// The advance of `0`, the x-height, the cap height and the ascent, in font units
    /// (2048 per em), as Chromium reports them for the Liberation fonts.
    fn units(self) -> [f32; 4] {
        match self {
            Face::Sans => [1139.0, 1082.0, 1409.0, 1854.0],
            Face::Serif => [1024.0, 940.0, 1341.0, 1825.0],
            Face::Mono => [1229.0, 1082.0, 1349.0, 1705.0],
        }
    }
}

/// Font metrics for `ch`, `ex`, `cap` and `ic`, from the face the font's family
/// resolves to.
#[derive(Debug)]
struct FixedFontMetrics {
    /// The `medium` size of the monospace generic: 13px in Chromium, 12px in Playwright's
    /// Firefox 157 on Linux. Read from the profile once per device, not per font.
    monospace_size: f32,
}

impl FontMetricsProvider for FixedFontMetrics {
    fn query_font_metrics(
        &self,
        _vertical: bool,
        font: &Font,
        base_size: CSSPixelLength,
        _flags: QueryFontMetricsFlags,
    ) -> FontMetrics {
        let [zero, x_height, cap_height, ascent] = Face::of(&font.font_family).units();
        // Chromium (FreeType) scales a font at its size truncated to 1/64 px.
        let size = (base_size.px() * 64.0 + 1e-3).floor() / 64.0;
        let length = |units: f32| Length::new(units * size / 2048.0);
        FontMetrics {
            x_height: Some(length(x_height)),
            zero_advance_measure: Some(length(zero)),
            cap_height: Some(length(cap_height)),
            // CJK fallback fonts are one em wide.
            ic_width: Some(base_size),
            ascent: length(ascent),
            script_percent_scale_down: None,
            script_script_percent_scale_down: None,
        }
    }

    fn base_size_for_generic(&self, generic: GenericFontFamily) -> Length {
        Length::new(if generic == GenericFontFamily::Monospace {
            self.monospace_size
        } else {
            16.0
        })
    }
}

pub(super) struct NoPainters;
impl RegisteredSpeculativePainters for NoPainters {
    fn get(&self, _name: &Atom) -> Option<&dyn RegisteredSpeculativePainter> {
        None
    }
}

pub(super) fn make_device(width: f32, height: f32) -> Device {
    make_device_for(width, height, MediaType::screen())
}

/// The device `make_device` makes, for another media type (matchMedia under a `print`
/// device setting).
pub(super) fn make_device_for(width: f32, height: f32, media_type: MediaType) -> Device {
    let size = euclid::Size2D::new(width, height);
    Device::new(
        ComputedValues::initial_values_with_font_override(Font::initial_values()),
        Box::new(FixedFontMetrics {
            monospace_size: if super::profile::is_chromium() {
                13.0
            } else {
                12.0
            },
        }),
        "Submit Query".into(),
        // Keep CSS random() stable when a viewport change rebuilds the device.
        (0, 0),
        MediaData {
            media_type,
            viewport_size: size,
            device_size: euclid::Size2D::new(width, height),
            device_pixel_ratio: euclid::Scale::new(1.0),
            quirks_mode: QuirksMode::NoQuirks,
            prefers_color_scheme: PrefersColorScheme::Light,
            prefers_contrast: PrefersContrast::NoPreference,
            prefers_reduced_motion: PrefersReducedMotion::NoPreference,
            prefers_reduced_transparency: PrefersReducedTransparency::NoPreference,
            primary_pointer_capabilities: PointerCapabilities::default(),
            all_pointer_capabilities: PointerCapabilities::default(),
        },
    )
}
