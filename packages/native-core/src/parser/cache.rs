//! Reuses parsed documents when the same HTML is parsed again.
//!
//! Test suites often build many windows from identical markup. Parsing is
//! deterministic, so a repeated input can be served by cloning a document
//! parsed earlier, which takes a fraction of the time of parsing it again.
//! Every caller still receives its own store, so documents never share state.
//!
//! An input is cached only the second time it is seen, so inputs that never
//! repeat pay no clone. The cache is per thread and bounded both by entry
//! count and by what the cached documents hold (`MAX_TOTAL_HELD_BYTES`).

use super::parse_html_document_with_scripting;
use crate::{DocumentStore, StoreError};
use rustc_hash::FxHasher;
use std::cell::RefCell;
use std::hash::{Hash, Hasher};

/// Inputs longer than this are always parsed.
const MAX_INPUT_LEN: usize = 64 * 1024;
const MAX_ENTRIES: usize = 16;
/// What the cached inputs and documents may hold together, per thread. Bounding input
/// bytes alone let 1 MB of markup keep about 22 MB of stores, more for node-dense markup;
/// a typical test fixture holds tens of KB, so 16 of them still fit.
const MAX_TOTAL_HELD_BYTES: usize = 4 * 1024 * 1024;
/// How many recently missed inputs are remembered (by hash) to detect repeats.
const SEEN_LEN: usize = 64;

struct ParseCache {
    /// Most recently used first.
    entries: Vec<(Box<str>, DocumentStore, usize)>,
    /// The inputs' lengths plus the documents' `approximate_heap_bytes`.
    total_held_bytes: usize,
    seen: [u64; SEEN_LEN],
    next_seen: usize,
}

impl ParseCache {
    const fn new() -> Self {
        Self {
            entries: Vec::new(),
            total_held_bytes: 0,
            seen: [0; SEEN_LEN],
            next_seen: 0,
        }
    }

    /// A document parsed from `html` with the scripting flag `scripting`, which is part of
    /// the key: it changes how `<noscript>` parses.
    fn get(&mut self, html: &str, scripting: bool) -> Option<DocumentStore> {
        let index = self
            .entries
            .iter()
            .position(|(key, store, _)| &**key == html && store.scripting == scripting)?;
        if index != 0 {
            let entry = self.entries.remove(index);
            self.entries.insert(0, entry);
        }
        Some(self.entries[0].1.clone())
    }

    /// Records a miss. Returns whether this input was missed recently too.
    fn note_miss(&mut self, html: &str, scripting: bool) -> bool {
        let mut hasher = FxHasher::default();
        html.hash(&mut hasher);
        scripting.hash(&mut hasher);
        // Zero marks an empty slot.
        let hash = hasher.finish() | 1;
        if self.seen.contains(&hash) {
            return true;
        }
        self.seen[self.next_seen] = hash;
        self.next_seen = (self.next_seen + 1) % SEEN_LEN;
        false
    }

    fn insert(&mut self, html: &str, store: DocumentStore) {
        let held = html.len() + store.approximate_heap_bytes();
        if held > MAX_TOTAL_HELD_BYTES {
            return;
        }
        self.total_held_bytes += held;
        self.entries.insert(0, (html.into(), store, held));
        while self.entries.len() > MAX_ENTRIES || self.total_held_bytes > MAX_TOTAL_HELD_BYTES {
            let Some((.., held)) = self.entries.pop() else {
                break;
            };
            self.total_held_bytes -= held;
        }
    }
}

thread_local! {
    static PARSE_CACHE: RefCell<ParseCache> = const { RefCell::new(ParseCache::new()) };
}

/// Parses `html` like [`parse_html_document_with_scripting`], reusing an earlier parse of
/// the same input with the same scripting flag.
pub fn parse_html_document_cached(
    html: &str,
    scripting: bool,
) -> Result<DocumentStore, StoreError> {
    if html.len() > MAX_INPUT_LEN {
        return parse_html_document_with_scripting(html, scripting);
    }
    PARSE_CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        if let Some(store) = cache.get(html, scripting) {
            return Ok(store);
        }
        let repeated = cache.note_miss(html, scripting);
        let store = parse_html_document_with_scripting(html, scripting)?;
        if repeated {
            cache.insert(html, store.clone());
        }
        Ok(store)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{parse_html_document, serialize_node};

    #[test]
    fn repeated_input_returns_an_independent_copy() {
        let html = "<p id=a class=x>one</p><!-- cache test -->";
        let parsed = (0..3)
            .map(|_| parse_html_document_cached(html, true).unwrap())
            .collect::<Vec<_>>();
        let expected = parse_html_document(html).unwrap();
        for store in &parsed {
            assert_eq!(
                serialize_node(store, store.document_node()).unwrap(),
                serialize_node(&expected, expected.document_node()).unwrap()
            );
        }

        let mut first = parse_html_document_cached(html, true).unwrap();
        let p = first.elements_by_id("a")[0];
        first.set_attribute(p, "id", "b").unwrap();
        let second = parse_html_document_cached(html, true).unwrap();
        assert_eq!(second.elements_by_id("a").len(), 1);
        assert!(second.elements_by_id("b").is_empty());
    }

    #[test]
    fn the_scripting_flag_is_part_of_the_key() {
        let html = "<body><noscript><p>cache</p></noscript>";
        for _ in 0..2 {
            let scripted = parse_html_document_cached(html, true).unwrap();
            let inert = parse_html_document_cached(html, false).unwrap();
            assert_eq!(
                serialize_node(&scripted, scripted.body()).unwrap(),
                "<body><noscript><p>cache</p></noscript></body>"
            );
            // Parsed as text with scripting on, as markup without it.
            let noscript = |store: &DocumentStore| store.children(store.body()).unwrap()[0];
            let first = |store: &DocumentStore| store.children(noscript(store)).unwrap()[0];
            assert!(matches!(
                scripted.node(first(&scripted)).unwrap().kind,
                crate::NodeKind::Text(_)
            ));
            assert!(inert.is_element_named(first(&inert), "p"));
            assert!(!inert.scripting);
        }
    }

    #[test]
    fn cache_stays_bounded() {
        for i in 0..(MAX_ENTRIES * 2) {
            let html = format!("<p>{i}</p>");
            parse_html_document_cached(&html, true).unwrap();
            parse_html_document_cached(&html, true).unwrap();
        }
        PARSE_CACHE.with(|cache| {
            let cache = cache.borrow();
            assert_eq!(cache.entries.len(), MAX_ENTRIES);
            assert_eq!(
                cache.total_held_bytes,
                cache.entries.iter().map(|(.., held)| held).sum::<usize>()
            );
        });
    }

    #[test]
    fn cache_is_bounded_by_what_the_documents_hold() {
        // 16 node-dense inputs under the input length limit: about 9,000 nodes each,
        // which held about 74 MB per thread when only input bytes were counted.
        for i in 0..MAX_ENTRIES {
            let html = format!("<!--{i}-->{}", "<b></b>".repeat(9100));
            assert!(html.len() <= MAX_INPUT_LEN);
            parse_html_document_cached(&html, true).unwrap();
            parse_html_document_cached(&html, true).unwrap();
        }
        PARSE_CACHE.with(|cache| {
            let cache = cache.borrow();
            assert!(!cache.entries.is_empty());
            assert!(cache.entries.len() < MAX_ENTRIES);
            assert!(cache.total_held_bytes <= MAX_TOTAL_HELD_BYTES);
            // The estimate covers the arena at least.
            for (_, store, held) in &cache.entries {
                assert!(*held >= store.arena_len() * 80);
            }
        });
    }
}
