//! The N-API surface of the binding, by area. Every `#[napi]` item lives here; the modules
//! it calls into (`document`, `query`, `stylo`, `layout`) know nothing of N-API.
//!
//! napi-rs lists a class's members in `index.d.ts` in the order their `#[napi] impl` blocks
//! expand, so these modules keep the order `NativeDocument`'s members had in one file.
//
// rustfmt sorts adjacent `mod` items, so each stands alone.
mod lifetime;

mod layout;

mod style;

mod cssom;

mod document;

mod state;

mod tree;

mod query;

pub use cssom::{StyloDeclarations, StyloStyleSheet};
pub use document::{parse_html_document_native, InsertedNodes, NativeDocument, WindowNamedObjects};
pub use query::{
    compile_selector, release_selector, selector_specificity, FormControlNames,
    InsertedFormControlNames,
};
pub use state::{set_browser_profile, set_pattern_evaluator};
pub use style::{stylo_media_matches, stylo_media_text, stylo_set_media_settings, stylo_supports};

mod research;
