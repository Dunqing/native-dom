//! The Stylo `Device` the engine styles for: a fixed viewport and font metrics.

use selectors::matching::QuirksMode;
use style::context::{RegisteredSpeculativePainter, RegisteredSpeculativePainters};
use style::device::servo::{FontMetricsProvider, MediaData};
use style::device::Device;
use style::font_metrics::FontMetrics;
use style::media_queries::MediaType;
use style::properties::style_structs::Font;
use style::properties::ComputedValues;
use style::queries::values::PrefersColorScheme;
use style::servo::media_features::PointerCapabilities;
use style::values::computed::font::{GenericFontFamily, QueryFontMetricsFlags};
use style::values::computed::{CSSPixelLength, Length};
use style::Atom;

#[derive(Debug)]
struct FixedFontMetrics;

impl FontMetricsProvider for FixedFontMetrics {
    fn query_font_metrics(
        &self,
        _vertical: bool,
        _font: &Font,
        base_size: CSSPixelLength,
        _flags: QueryFontMetricsFlags,
    ) -> FontMetrics {
        // No fonts: approximate the metrics Chromium's default sans-serif reports.
        FontMetrics {
            x_height: Some(base_size * 0.5),
            zero_advance_measure: Some(base_size * 0.5),
            cap_height: Some(base_size * 0.7),
            ic_width: Some(base_size),
            ascent: base_size * 0.8,
            script_percent_scale_down: None,
            script_script_percent_scale_down: None,
        }
    }

    fn base_size_for_generic(&self, generic: GenericFontFamily) -> Length {
        Length::new(if generic == GenericFontFamily::Monospace {
            13.0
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
        Box::new(FixedFontMetrics),
        "Submit Query".into(),
        MediaData {
            media_type,
            viewport_size: size,
            device_size: euclid::Size2D::new(width, height),
            device_pixel_ratio: euclid::Scale::new(1.0),
            quirks_mode: QuirksMode::NoQuirks,
            prefers_color_scheme: PrefersColorScheme::Light,
            primary_pointer_capabilities: PointerCapabilities::default(),
            all_pointer_capabilities: PointerCapabilities::default(),
        },
    )
}
