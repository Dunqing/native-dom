//! Reuses parsed documents when the same HTML is parsed again.
//!
//! Test suites often build many windows from identical markup. Parsing is
//! deterministic, so a repeated input can be served by cloning a document
//! parsed earlier, which takes a fraction of the time of parsing it again.
//! Every caller still receives its own store, so documents never share state.
//!
//! An input is cached only the second time it is seen, so inputs that never
//! repeat pay no clone. The cache is per thread and bounded both by entry
//! count and by the total length of the cached inputs.

use super::parse_html_document;
use crate::{DocumentStore, StoreError};
use rustc_hash::FxHasher;
use std::cell::RefCell;
use std::hash::{Hash, Hasher};

/// Inputs longer than this are always parsed.
const MAX_INPUT_LEN: usize = 64 * 1024;
const MAX_ENTRIES: usize = 16;
const MAX_TOTAL_INPUT_LEN: usize = 1024 * 1024;
/// How many recently missed inputs are remembered (by hash) to detect repeats.
const SEEN_LEN: usize = 64;

struct ParseCache {
    /// Most recently used first.
    entries: Vec<(Box<str>, DocumentStore)>,
    total_input_len: usize,
    seen: [u64; SEEN_LEN],
    next_seen: usize,
}

impl ParseCache {
    const fn new() -> Self {
        Self {
            entries: Vec::new(),
            total_input_len: 0,
            seen: [0; SEEN_LEN],
            next_seen: 0,
        }
    }

    fn get(&mut self, html: &str) -> Option<DocumentStore> {
        let index = self.entries.iter().position(|(key, _)| &**key == html)?;
        if index != 0 {
            let entry = self.entries.remove(index);
            self.entries.insert(0, entry);
        }
        Some(self.entries[0].1.clone())
    }

    /// Records a miss. Returns whether this input was missed recently too.
    fn note_miss(&mut self, html: &str) -> bool {
        let mut hasher = FxHasher::default();
        html.hash(&mut hasher);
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
        self.total_input_len += html.len();
        self.entries.insert(0, (html.into(), store));
        while self.entries.len() > MAX_ENTRIES || self.total_input_len > MAX_TOTAL_INPUT_LEN {
            let Some((key, _)) = self.entries.pop() else {
                break;
            };
            self.total_input_len -= key.len();
        }
    }
}

thread_local! {
    static PARSE_CACHE: RefCell<ParseCache> = const { RefCell::new(ParseCache::new()) };
}

/// Parses `html` like [`parse_html_document`], reusing an earlier parse of the same input.
pub fn parse_html_document_cached(html: &str) -> Result<DocumentStore, StoreError> {
    if html.len() > MAX_INPUT_LEN {
        return parse_html_document(html);
    }
    PARSE_CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        if let Some(store) = cache.get(html) {
            return Ok(store);
        }
        let repeated = cache.note_miss(html);
        let store = parse_html_document(html)?;
        if repeated {
            cache.insert(html, store.clone());
        }
        Ok(store)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::serialize_node;

    #[test]
    fn repeated_input_returns_an_independent_copy() {
        let html = "<p id=a class=x>one</p><!-- cache test -->";
        let parsed = (0..3)
            .map(|_| parse_html_document_cached(html).unwrap())
            .collect::<Vec<_>>();
        let expected = parse_html_document(html).unwrap();
        for store in &parsed {
            assert_eq!(
                serialize_node(store, store.document_node()).unwrap(),
                serialize_node(&expected, expected.document_node()).unwrap()
            );
        }

        let mut first = parse_html_document_cached(html).unwrap();
        let p = first.elements_by_id("a")[0];
        first.set_attribute(p, "id", "b").unwrap();
        let second = parse_html_document_cached(html).unwrap();
        assert_eq!(second.elements_by_id("a").len(), 1);
        assert!(second.elements_by_id("b").is_empty());
    }

    #[test]
    fn cache_stays_bounded() {
        for i in 0..(MAX_ENTRIES * 2) {
            let html = format!("<p>{i}</p>");
            parse_html_document_cached(&html).unwrap();
            parse_html_document_cached(&html).unwrap();
        }
        PARSE_CACHE.with(|cache| {
            let cache = cache.borrow();
            assert_eq!(cache.entries.len(), MAX_ENTRIES);
            assert_eq!(
                cache.total_input_len,
                cache
                    .entries
                    .iter()
                    .map(|(key, _)| key.len())
                    .sum::<usize>()
            );
        });
    }
}
