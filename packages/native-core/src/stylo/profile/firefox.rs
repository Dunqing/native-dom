//! The Firefox profile, matching Playwright's Firefox 157. Stylo is Firefox's style
//! engine, so the profile mostly keeps Stylo's own serializations and resolved values
//! where the Chromium profile patches them; what differs is here and in `ua-firefox.css`.

/// Enables the Stylo features Firefox 157 ships and Chromium doesn't; the features both
/// ship are in `profile::init_prefs`. None yet: the Servo build has no pref for the
/// Firefox-only features (`font-width`, `-moz-` aliases).
pub(super) fn set_prefs() {}
