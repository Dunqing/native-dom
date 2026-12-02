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

pub use document::{DocumentStore, StoreError};
pub use node::{
    AttributeList, DocumentTypeData, ElementData, ElementNamespace, NodeData, NodeId, NodeKind,
};
pub use parser::{
    create_html_fragment, insert_html_fragment, parse_html_document, parse_html_document_cached,
    parse_html_fragment, replace_with_html_fragment, set_html_fragment,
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
    set_pattern_evaluator, FormControlNames, InsertedFormControlNames, NativeDocument,
    WindowNamedObjects, WindowNamedProperties,
};
#[cfg(feature = "stylo")]
pub use self::napi::{
    stylo_set_prefers_reduced_motion, stylo_supports, StyloDeclarations, StyloStyleSheet,
};

#[cfg(test)]
mod tests;
#[cfg(test)]
mod zero_alloc_tests;
