//! Browser profiles: the values and behavior that differ by browser
//! (docs/design/browser-profiles.md). The process's profile is fixed once
//! (`crate::browser_profile`); code that differs reads it here, outside per-node paths.

pub(super) mod chromium;
pub(super) mod firefox;

use std::sync::Once;

use crate::BrowserProfile;

/// Whether the process emulates Chromium: the Chromium serializations, resolved values
/// and parse rules apply only then (the Firefox profile keeps Stylo's, which are
/// Firefox's).
#[inline]
pub(in crate::stylo) fn is_chromium() -> bool {
    crate::browser_profile() == BrowserProfile::Chromium
}

/// The profile's UA style sheet. A process parses only its own profile's sheet.
pub(in crate::stylo) fn ua_css() -> &'static str {
    match crate::browser_profile() {
        BrowserProfile::Chromium => include_str!("../ua.css"),
        BrowserProfile::Firefox => include_str!("../ua-firefox.css"),
    }
}

/// Enables the Stylo features the profile's browser ships. Parsing depends on these, so
/// every parse (stylesheets, declarations, the engine) runs this first; the profile is
/// fixed by then.
pub(in crate::stylo) fn init_prefs() {
    static INIT: Once = Once::new();
    INIT.call_once(|| {
        stylo_static_prefs::set_pref!("layout.css.has-selector.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.nth-child-of.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.container-queries.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.at-scope.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.starting-style-at-rules.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.columns.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.contain.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.backdrop-filter.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-variations.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.masking.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.overscroll-behavior.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scroll-behavior.enabled", true);
        // @property, which both browsers support and the carriers of unsupported
        // properties use (see `carried`).
        stylo_static_prefs::set_pref!("layout.css.properties-and-values.enabled", true);
        // The legacy `word-break: break-word`, which both browsers parse, serialize and
        // compute as itself (Gecko enables it; the Servo build leaves it off).
        stylo_static_prefs::set_pref!("layout.css.word-break.break-word.enabled", true);
        // Properties both browsers ship that the Servo build leaves behind prefs. The prefs
        // still off, and why, are in docs/design/stylo-servo-gaps.md.
        stylo_static_prefs::set_pref!("layout.css.zoom.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-emphasis.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.counters.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.writing-mode.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.writing-mode.text-orientation.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-overflow.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.hyphens.enabled", true);
        // `content: "x" / "alt"`. Chromium parses it; libraries use an empty alternative
        // to keep an icon glyph out of the accessible name (t751: Trilium's heading arrows).
        stylo_static_prefs::set_pref!("layout.css.content.alt-text.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.webkit-text-fill-color.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-underline-position.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-combine-upright.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-autospace.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-box.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.text-decoration-inset.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.scrollbar-styling.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-synthesis.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-size-adjust.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.font-variant-emoji.enabled", true);
        // all-small-caps, petite-caps, all-petite-caps, unicase and titling-caps.
        stylo_static_prefs::set_pref!("layout.css.font-variant-caps.all-values.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.forced-color-adjust.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.math-properties.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.appearance.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.view-transitions.enabled", true);
        stylo_static_prefs::set_pref!("layout.css.motion-path.enabled", true);
        match crate::browser_profile() {
            BrowserProfile::Chromium => chromium::set_prefs(),
            BrowserProfile::Firefox => firefox::set_prefs(),
        }
    });
}
