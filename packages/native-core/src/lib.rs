// Must match the target dependencies on `mimalloc-safe` in Cargo.toml. Tests and the
// `alloc-counter` build install their own counting allocators instead.
#[cfg(all(
    not(any(test, feature = "alloc-counter")),
    any(
        target_os = "macos",
        all(target_os = "linux", not(target_arch = "arm"))
    )
))]
#[global_allocator]
static ALLOC: mimalloc_safe::MiMalloc = mimalloc_safe::MiMalloc;

/// Returns memory the allocator holds for freed blocks to the OS now. mimalloc does it
/// lazily (pages freed in the last 10 ms wait, and only later allocator calls purge), so
/// after a large free with little allocation afterwards (a document emptied at the end of
/// a test) the process kept the memory. Forcing also purges the recent pages; it took
/// 0.5 ms after freeing 800,000 nodes.
pub(crate) fn release_freed_memory() {
    #[cfg(all(
        not(any(test, feature = "alloc-counter")),
        any(
            target_os = "macos",
            all(target_os = "linux", not(target_arch = "arm"))
        )
    ))]
    {
        unsafe extern "C" {
            fn mi_collect(force: bool);
        }
        // SAFETY: `mi_collect` takes no pointers and may be called at any time on a thread
        // that uses mimalloc, which the global allocator above makes this one.
        unsafe { mi_collect(true) };
    }
}

#[cfg(all(feature = "alloc-counter", not(test)))]
mod alloc_counter;
mod document;
#[cfg(feature = "layout")]
mod layout;
mod napi;
mod napi_helpers;
#[cfg(all(feature = "native-profiler", unix, not(test)))]
mod native_profiler;
mod node;
mod parser;
mod query;
mod serializer;
#[cfg(feature = "stylo")]
mod stylo;
mod v8_hints;

pub use document::{DocumentStore, StoreError};
pub use node::{
    AttributeList, DocumentTypeData, ElementData, ElementNamespace, NodeData, NodeId, NodeKind,
};
pub use parser::{
    create_html_fragment, insert_html_fragment, parse_html_document, parse_html_document_cached,
    parse_html_document_into, parse_html_document_with_scripting, parse_html_fragment,
    replace_with_html_fragment, set_html_fragment, FragmentContext,
};
pub use query::{
    closest, closest_with_parsed, matches_selector, matches_selector_with_parsed,
    parse_selector_list, query_selector, query_selector_all, query_selector_all_into,
    query_selector_first, NodeIdSlot, ParsedSelector, SelectorError, SelectorHandle,
    SelectorRegistry,
};
pub use serializer::{serialize_children, serialize_node, text_content};

pub use self::napi::{
    compile_selector, parse_html_document_native, release_selector, selector_specificity,
    set_browser_profile as set_browser_profile_native, set_pattern_evaluator, FormControlNames,
    InsertedFormControlNames, InsertedNodes, NativeDocument, WindowNamedObjects,
};
#[cfg(feature = "stylo")]
pub use self::napi::{
    stylo_media_matches, stylo_media_text, stylo_set_media_settings, stylo_supports,
    StyloDeclarations, StyloStyleSheet,
};

/// The browser a process emulates (docs/design/browser-profiles.md). Fixed per process: Stylo's
/// prefs are process-global and parsed sheet contents are shared across documents, so the
/// first window sets it and a window asking for another profile fails.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BrowserProfile {
    Chromium,
    Firefox,
}

impl BrowserProfile {
    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "chromium" => Some(Self::Chromium),
            "firefox" => Some(Self::Firefox),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Chromium => "chromium",
            Self::Firefox => "firefox",
        }
    }
}

static BROWSER_PROFILE: std::sync::OnceLock<BrowserProfile> = std::sync::OnceLock::new();

/// Fixes the process's profile. Returns the profile already fixed when it differs.
pub fn set_browser_profile(profile: BrowserProfile) -> Result<(), BrowserProfile> {
    let fixed = *BROWSER_PROFILE.get_or_init(|| profile);
    if fixed == profile {
        Ok(())
    } else {
        Err(fixed)
    }
}

/// The process's profile; Chromium, and fixed as Chromium, when no window chose one.
/// Read it where behavior differs by profile, outside per-node and per-attribute paths
/// (docs/design/performance.md).
pub fn browser_profile() -> BrowserProfile {
    *BROWSER_PROFILE.get_or_init(|| BrowserProfile::Chromium)
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod browser_profile_tests {
    use super::*;

    // Tests share one process, whose profile is Chromium.
    #[test]
    fn profile_is_fixed_per_process() {
        assert_eq!(set_browser_profile(BrowserProfile::Chromium), Ok(()));
        assert_eq!(set_browser_profile(BrowserProfile::Chromium), Ok(()));
        assert_eq!(browser_profile(), BrowserProfile::Chromium);
        assert_eq!(
            set_browser_profile(BrowserProfile::Firefox),
            Err(BrowserProfile::Chromium)
        );
        assert_eq!(
            BrowserProfile::from_name("firefox"),
            Some(BrowserProfile::Firefox)
        );
        assert_eq!(BrowserProfile::from_name("webkit"), None);
    }
}
#[cfg(test)]
mod zero_alloc_tests;
