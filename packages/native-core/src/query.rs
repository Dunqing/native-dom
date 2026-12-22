use crate::document::TreeOrder;
use crate::{DocumentStore, ElementData, ElementNamespace, NodeId, NodeKind, StoreError};
use selectors::attr::{AttrSelectorOperator, CaseSensitivity};
use std::{cmp::Ordering, fmt};

mod compiled;
mod parser;
mod servo;
mod specificity;
pub use compiled::{SelectorHandle, SelectorRegistry};
pub use parser::parse_selector_list;
pub use specificity::selector_specificity;

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum SelectorError {
    Empty,
    Unsupported(String),
    Store(StoreError),
    TooManyCompiledSelectors,
}

impl fmt::Display for SelectorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Empty => write!(f, "selector cannot be empty"),
            Self::Unsupported(selector) => write!(f, "unsupported selector `{selector}`"),
            Self::Store(error) => write!(f, "{error}"),
            Self::TooManyCompiledSelectors => write!(f, "too many compiled selectors"),
        }
    }
}

impl std::error::Error for SelectorError {}

impl From<StoreError> for SelectorError {
    fn from(value: StoreError) -> Self {
        Self::Store(value)
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
enum SimpleSelector {
    Universal,
    Id(String),
    Class(String),
    Tag(String),
    TagClass {
        tag: String,
        class_name: String,
    },
    AttrExists(String),
    AttrEquals {
        name: AttrName,
        value: String,
    },
    AttrIncludes {
        name: AttrName,
        value: String,
    },
    Compound(CompoundSelector),
    TagAttrExists {
        tag: String,
        name: String,
    },
    TagAttrEquals {
        tag: String,
        name: AttrName,
        value: String,
    },
    TagAttrIncludes {
        tag: String,
        name: AttrName,
        value: String,
    },
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct CompoundSelector {
    tag: Option<String>,
    id: Option<String>,
    classes: Vec<String>,
    attributes: Vec<AttributeSelector>,
    pseudos: Vec<PseudoClassSelector>,
    not_selectors: Vec<SimpleSelector>,
    /// One group per `:is()` or `:where()`: each group must have a match.
    any_groups: Vec<Vec<SimpleSelector>>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
enum AttributeSelector {
    Exists(String),
    Equals { name: AttrName, value: String },
    Includes { name: AttrName, value: String },
    DashMatch { name: AttrName, value: String },
    Prefix { name: AttrName, value: String },
    Suffix { name: AttrName, value: String },
    Substring { name: AttrName, value: String },
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct AttrName {
    local: String,
    /// The HTML attributes whose values match ignoring ASCII case on HTML elements.
    html_ascii_insensitive: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
enum PseudoClassSelector {
    Disabled,
    /// `:has()` of relative selectors made of one combinator and one compound.
    Has(Box<[RelativeStep]>),
    Root,
    Scope,
}

/// A relative selector in `:has()`, such as `> .a`.
#[derive(Clone, Debug, Eq, PartialEq)]
struct RelativeStep {
    combinator: Combinator,
    selector: SimpleSelector,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Combinator {
    Descendant,
    Child,
    AdjacentSibling,
    GeneralSibling,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct SelectorStep {
    combinator: Option<Combinator>,
    selector: SimpleSelector,
}

type SelectorChain = Vec<SelectorStep>;

/// A selector list parsed once and reused for any number of queries.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ParsedSelector(SelectorEngine);

#[derive(Clone, Debug, Eq, PartialEq)]
enum SelectorEngine {
    /// The compiled chains, and the Servo selector some documents match with instead:
    /// quirks-mode documents for a selector with class or ID selectors, which match
    /// case-insensitively there (the chains and the id and class indexes don't), and
    /// documents other than HTML for a type selector written with uppercase letters,
    /// which matches as written there (the chains keep only the lowercased name).
    Indexed(Vec<SelectorChain>, Option<Box<ServoFallback>>),
    Servo(servo::Selector),
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct ServoFallback {
    source: Box<str>,
    /// Whether a type selector has an uppercase letter.
    mixed_case_type: bool,
    servo: std::cell::OnceCell<Option<servo::Selector>>,
}

impl ServoFallback {
    fn for_selector(source: &str, mixed_case_type: bool) -> Option<Box<Self>> {
        (mixed_case_type || source.contains('.') || source.contains('#')).then(|| {
            Box::new(Self {
                source: source.into(),
                mixed_case_type,
                servo: std::cell::OnceCell::new(),
            })
        })
    }

    fn applies(&self, store: &DocumentStore) -> bool {
        store.quirks_mode || (self.mixed_case_type && !store.is_html_document)
    }
}

enum Engine<'a> {
    Indexed(&'a [SelectorChain]),
    Servo(&'a servo::Selector),
}

impl ParsedSelector {
    /// The engine that matches in `store`'s document.
    fn engine(&self, store: &DocumentStore) -> Engine<'_> {
        match &self.0 {
            SelectorEngine::Indexed(chains, Some(fallback)) if fallback.applies(store) => {
                match fallback
                    .servo
                    .get_or_init(|| servo::Selector::parse(&fallback.source))
                {
                    Some(selector) => Engine::Servo(selector),
                    None => Engine::Indexed(chains),
                }
            }
            SelectorEngine::Indexed(chains, _) => Engine::Indexed(chains),
            SelectorEngine::Servo(selector) => Engine::Servo(selector),
        }
    }
}

/// A slot that holds one query result in caller-owned storage.
pub trait NodeIdSlot: Copy {
    fn from_node_id(id: NodeId) -> Self;
    fn to_node_id(self) -> NodeId;
}

impl NodeIdSlot for NodeId {
    fn from_node_id(id: NodeId) -> Self {
        id
    }

    fn to_node_id(self) -> NodeId {
        self
    }
}

/// The JavaScript number for a node id ([`NodeId::to_js_number`]): the value the N-API
/// layer returns for ids, so JavaScript reads the same numbers from either.
impl NodeIdSlot for f64 {
    fn from_node_id(id: NodeId) -> Self {
        id.to_js_number() as f64
    }

    fn to_node_id(self) -> NodeId {
        NodeId::from_js_number(self as u64)
    }
}

pub fn query_selector(
    store: &DocumentStore,
    root: NodeId,
    selector: &str,
) -> Result<Option<NodeId>, SelectorError> {
    let parsed = parse_selector_list(selector)?;
    query_selector_first(store, root, &parsed)
}

/// The first descendant of `root` in tree order that matches, without allocating.
pub fn query_selector_first(
    store: &DocumentStore,
    root: NodeId,
    parsed: &ParsedSelector,
) -> Result<Option<NodeId>, SelectorError> {
    store.node(root)?;
    match parsed.engine(store) {
        Engine::Indexed(chains) => {
            let candidates = chain_candidates(store, chains);
            first_match(store, root, candidates, &mut |id, list| {
                matches_chains_from(store, id, chains, list, root)
            })
        }
        Engine::Servo(selector) => selector.with_matcher(store, root, |matches| {
            let candidates = selector.candidates(store).map(Candidates::One);
            first_match(store, root, candidates, &mut |id, _| matches(id))
        }),
    }
}

/// Index lists that hold every element a selector list can match: for each selector,
/// the shortest of the id, class and type lists its rightmost compound names. The
/// lists are in insertion order, not tree order, and hold detached elements too.
#[derive(Clone, Copy)]
enum Candidates<'a> {
    One(&'a [NodeId]),
    /// The list for the rightmost compound of a chain with combinators.
    Rightmost(&'a [NodeId]),
    /// One list per chain, in the list's order, looked up again on each use so that
    /// a query allocates nothing.
    Chains(&'a DocumentStore, &'a [SelectorChain]),
}

impl<'a> Candidates<'a> {
    fn lists(self) -> impl Iterator<Item = &'a [NodeId]> {
        let (one, chains) = match self {
            Self::One(list) | Self::Rightmost(list) => (Some(list), None),
            Self::Chains(store, chains) => (
                None,
                Some(
                    chains
                        .iter()
                        .map(move |chain| rightmost_candidates(store, chain).unwrap_or_default()),
                ),
            ),
        };
        one.into_iter().chain(chains.into_iter().flatten())
    }

    fn len(self) -> usize {
        self.lists().map(<[NodeId]>::len).sum()
    }

    /// How many nodes the subtree needs before the index is worth using. A single
    /// compound's list costs little more than a walk; a chain's or a list's adds a
    /// walk whenever its matches come out of tree order, so it has to be selective.
    /// `len` is [`Self::len`], which a caller has usually computed already.
    fn walk_limit(self, len: usize) -> usize {
        match self {
            Self::One(_) => len,
            Self::Rightmost(_) | Self::Chains(..) => len.saturating_mul(8),
        }
    }
}

/// A match test for the query functions. `list` is None for a node found by walking
/// the tree, which must match any selector of the list; for an index candidate it is
/// the position of the list it came from, and the candidate must match that selector
/// and none before it, so a node that two selectors match is reported once.
/// Generic rather than `dyn`, so a walk inlines the test for each node.
trait QueryMatch: FnMut(NodeId, Option<usize>) -> bool {}
impl<F: FnMut(NodeId, Option<usize>) -> bool> QueryMatch for F {}

/// The first descendant of `root` in tree order that `matches`.
fn first_match(
    store: &DocumentStore,
    root: NodeId,
    candidates: Option<Candidates<'_>>,
    matches: &mut impl QueryMatch,
) -> Result<Option<NodeId>, SelectorError> {
    let mut walk = Walk::new(store, root)?;
    let Some(candidates) = candidates else {
        return walk.first(store, usize::MAX, matches);
    };
    let len = candidates.len();
    if len == 0 {
        return Ok(None);
    }
    // To know which candidate comes first in tree order, the index has to visit all
    // of them, while a walk usually meets a match within a few nodes. The walk tries
    // an eighth of what the index costs first, so a selector that matches nothing
    // pays little for it.
    let limit = candidates.walk_limit(len);
    let tried = limit.min(32 + limit / 8);
    if let Some(found) = walk.first(store, tried, matches)? {
        return Ok(Some(found));
    }
    if walk.is_done() {
        return Ok(None);
    }
    // A subtree smaller than the index (a fragment a script is building, often)
    // costs less to walk to the end.
    let mut ahead = walk;
    if !index_can_pay_off(store, limit) || !ahead.skip(store, limit - tried)? {
        return walk.first(store, usize::MAX, matches);
    }
    let mut inside = DescendantFilter::new(root);
    let (mut first, mut last) = (None, None);
    let mut direction = None;
    'lists: for (list_index, list) in candidates.lists().enumerate() {
        for &id in list {
            if !inside.contains(store, id)? || !matches(id, Some(list_index)) {
                continue;
            }
            // Insertion order is usually tree order, or its reverse when rows are
            // inserted in front of each other. Comparing consecutive matches confirms
            // either at about the cost of one walk over the siblings they span, where
            // comparing each with the earliest so far would cost the distance between
            // them every time.
            if let Some(last) = last {
                let next = match store.compare_tree_order(last, id) {
                    Ok(Ordering::Less) => TreeOrder::Ascending,
                    Ok(Ordering::Greater) => TreeOrder::Descending,
                    _ => TreeOrder::Mixed,
                };
                if next == TreeOrder::Mixed || direction.is_some_and(|direction| direction != next)
                {
                    direction = Some(TreeOrder::Mixed);
                    break 'lists;
                }
                direction = Some(next);
            } else {
                first = Some(id);
            }
            last = Some(id);
        }
    }
    match direction {
        None | Some(TreeOrder::Ascending) => Ok(first),
        Some(TreeOrder::Descending) => Ok(last),
        // A script reordered the matches, or a selector list joined several lists.
        Some(TreeOrder::Mixed) => walk.first(store, usize::MAX, matches),
    }
}

/// A walk over the descendants of `root` in tree order that can stop and resume.
#[derive(Clone, Copy)]
struct Walk {
    root: NodeId,
    next: Option<NodeId>,
}

impl Walk {
    fn new(store: &DocumentStore, root: NodeId) -> Result<Self, SelectorError> {
        Ok(Self {
            root,
            next: store.node(root)?.first_child,
        })
    }

    fn is_done(&self) -> bool {
        self.next.is_none()
    }

    fn advance(&mut self, store: &DocumentStore) -> Result<Option<NodeId>, SelectorError> {
        let Some(id) = self.next else {
            return Ok(None);
        };
        self.next = match store.node(id)?.first_child {
            Some(child) => Some(child),
            None => store.next_skipping_children(self.root, id)?,
        };
        Ok(Some(id))
    }

    /// The first of the next `limit` nodes that matches.
    fn first(
        &mut self,
        store: &DocumentStore,
        limit: usize,
        matches: &mut impl QueryMatch,
    ) -> Result<Option<NodeId>, SelectorError> {
        for _ in 0..limit {
            match self.advance(store)? {
                Some(id) if matches(id, None) => return Ok(Some(id)),
                Some(_) => {}
                None => break,
            }
        }
        Ok(None)
    }

    /// Skips `count` nodes; false when the subtree ends first.
    fn skip(&mut self, store: &DocumentStore, count: usize) -> Result<bool, SelectorError> {
        for _ in 0..count {
            if self.advance(store)?.is_none() {
                return Ok(false);
            }
        }
        Ok(true)
    }
}

/// Whether any subtree can have `limit` nodes: the store's live slots bound every
/// subtree, so a smaller store skips the walk that counts the subtree.
fn index_can_pay_off(store: &DocumentStore, limit: usize) -> bool {
    store.live_slot_count() > limit
}

/// Answers whether nodes are descendants of `root`, remembering a few ancestors that
/// earlier answers found inside it, so a candidate that shares a parent or grandparent
/// with an earlier one stops there instead of walking to the root: index candidates
/// are often siblings, and deep trees made each check cost their depth.
struct DescendantFilter {
    root: NodeId,
    inside: [Option<NodeId>; 4],
}

impl DescendantFilter {
    fn new(root: NodeId) -> Self {
        Self {
            root,
            inside: [None; 4],
        }
    }

    fn contains(&mut self, store: &DocumentStore, id: NodeId) -> Result<bool, SelectorError> {
        let mut walked = [None; 4];
        let mut steps = 0;
        let mut current = store.node(id)?.parent;
        while let Some(ancestor) = current {
            if ancestor == self.root || self.inside.contains(&Some(ancestor)) {
                // Keep the nearest ancestors walked, then the older entries.
                if steps > 0 {
                    let kept = steps.min(walked.len());
                    let mut inside = walked;
                    inside[kept..].copy_from_slice(&self.inside[..walked.len() - kept]);
                    self.inside = inside;
                }
                return Ok(true);
            }
            if let Some(slot) = walked.get_mut(steps) {
                *slot = Some(ancestor);
            }
            steps += 1;
            current = store.node(ancestor)?.parent;
        }
        Ok(false)
    }
}

pub fn matches_selector(
    store: &DocumentStore,
    id: NodeId,
    selector: &str,
) -> Result<bool, SelectorError> {
    store.node(id)?;
    let parsed = parse_selector_list(selector)?;
    Ok(matches_selector_with_parsed(store, id, &parsed))
}

pub fn matches_selector_with_parsed(
    store: &DocumentStore,
    id: NodeId,
    parsed: &ParsedSelector,
) -> bool {
    match parsed.engine(store) {
        Engine::Indexed(chains) => matches_selector_chains(store, id, chains, Some(id)),
        Engine::Servo(selector) => selector.with_matcher(store, id, |matches| matches(id)),
    }
}

pub fn closest(
    store: &DocumentStore,
    id: NodeId,
    selector: &str,
) -> Result<Option<NodeId>, SelectorError> {
    store.node(id)?;
    let parsed = parse_selector_list(selector)?;
    closest_with_parsed(store, id, &parsed)
}

pub fn closest_with_parsed(
    store: &DocumentStore,
    id: NodeId,
    parsed: &ParsedSelector,
) -> Result<Option<NodeId>, SelectorError> {
    store.node(id)?;
    match parsed.engine(store) {
        Engine::Indexed(chains) => closest_matching(store, id, &mut |candidate| {
            matches_selector_chains(store, candidate, chains, Some(id))
        }),
        Engine::Servo(selector) => {
            selector.with_matcher(store, id, |matches| closest_matching(store, id, matches))
        }
    }
}

fn closest_matching(
    store: &DocumentStore,
    id: NodeId,
    matches: &mut dyn FnMut(NodeId) -> bool,
) -> Result<Option<NodeId>, SelectorError> {
    let mut current = Some(id);
    while let Some(current_id) = current {
        let node = store.node(current_id)?;
        if matches!(node.kind, NodeKind::Element(_)) && matches(current_id) {
            return Ok(Some(current_id));
        }
        current = node.parent;
    }
    Ok(None)
}

pub fn query_selector_all(
    store: &DocumentStore,
    root: NodeId,
    selector: &str,
) -> Result<Vec<NodeId>, SelectorError> {
    let parsed = parse_selector_list(selector)?;
    query_selector_all_with_parsed(store, root, &parsed)
}

pub(crate) fn query_selector_all_with_parsed(
    store: &DocumentStore,
    root: NodeId,
    parsed: &ParsedSelector,
) -> Result<Vec<NodeId>, SelectorError> {
    let mut result = Vec::new();
    if !for_each_match(store, root, parsed, true, &mut |id| result.push(id))? {
        store.sort_descendants_in_tree_order(root, &mut result);
    }
    Ok(result)
}

/// Writes the descendants of `root` that match into `out` in tree order and
/// returns how many matched, without allocating.
///
/// Only a count no greater than `out.len()` means `out[..count]` holds the
/// complete result. A larger count leaves `out` unspecified: retry with at
/// least `count` slots, which visits the tree again.
pub fn query_selector_all_into<T: NodeIdSlot>(
    store: &DocumentStore,
    root: NodeId,
    parsed: &ParsedSelector,
    out: &mut [T],
) -> Result<usize, SelectorError> {
    let (count, in_tree_order) = fill_matches(store, root, parsed, true, out)?;
    if !in_tree_order && count <= out.len() {
        match store.tree_order_of(out[..count].iter().map(|slot| slot.to_node_id())) {
            TreeOrder::Ascending => return Ok(count),
            // Rows inserted in front of each other (insertBefore the first child).
            TreeOrder::Descending => {
                out[..count].reverse();
                return Ok(count);
            }
            TreeOrder::Mixed => {}
        }
        // A script moved candidates out of insertion order, or a selector list joined
        // several index lists. Sorting would compare siblings at the cost of their
        // distance for every comparison, so walk the tree instead, which writes the
        // same matches in tree order.
        let (walked, _) = fill_matches(store, root, parsed, false, out)?;
        debug_assert_eq!(walked, count, "index candidates are reported once");
    }
    Ok(count)
}

fn fill_matches<T: NodeIdSlot>(
    store: &DocumentStore,
    root: NodeId,
    parsed: &ParsedSelector,
    use_index: bool,
    out: &mut [T],
) -> Result<(usize, bool), SelectorError> {
    let mut count = 0;
    let in_tree_order = for_each_match(store, root, parsed, use_index, &mut |id| {
        if let Some(slot) = out.get_mut(count) {
            *slot = T::from_node_id(id);
        }
        count += 1;
    })?;
    Ok((count, in_tree_order))
}

/// Calls `emit` once for each matching descendant of `root`. Returns whether the
/// matches arrived in tree order; index candidates arrive in insertion order.
fn for_each_match(
    store: &DocumentStore,
    root: NodeId,
    parsed: &ParsedSelector,
    use_index: bool,
    emit: &mut impl FnMut(NodeId),
) -> Result<bool, SelectorError> {
    store.node(root)?;
    match parsed.engine(store) {
        Engine::Indexed(chains) => {
            let candidates = chain_candidates(store, chains).filter(|_| use_index);
            visit_matches(store, root, candidates, emit, &mut |id, list| {
                matches_chains_from(store, id, chains, list, root)
            })
        }
        Engine::Servo(selector) => selector.with_matcher(store, root, |matches| {
            let candidates = selector
                .candidates(store)
                .map(Candidates::One)
                .filter(|_| use_index);
            visit_matches(store, root, candidates, emit, &mut |id, _| matches(id))
        }),
    }
}

/// Calls `emit` for each descendant of `root` that `matches`, from the candidates
/// when the subtree has at least `walk_limit` nodes. Returns whether the matches
/// arrived in tree order.
fn visit_matches(
    store: &DocumentStore,
    root: NodeId,
    candidates: Option<Candidates<'_>>,
    emit: &mut impl FnMut(NodeId),
    matches: &mut impl QueryMatch,
) -> Result<bool, SelectorError> {
    if let Some(candidates) = candidates {
        let limit = candidates.walk_limit(candidates.len());
        if index_can_pay_off(store, limit) && !subtree_smaller_than(store, root, limit)? {
            let mut inside = DescendantFilter::new(root);
            for (list_index, list) in candidates.lists().enumerate() {
                for &id in list {
                    if inside.contains(store, id)? && matches(id, Some(list_index)) {
                        emit(id);
                    }
                }
            }
            return Ok(false);
        }
    }
    // The walk visits each node once, so a selector list needs no deduplication.
    visit_descendants(store, root, &mut |id| {
        if matches(id, None) {
            emit(id);
        }
        true
    })?;
    Ok(true)
}

/// The index lists for a selector list, when every selector's rightmost compound
/// names an id, a class or a type.
fn chain_candidates<'a>(
    store: &'a DocumentStore,
    chains: &'a [SelectorChain],
) -> Option<Candidates<'a>> {
    match chains {
        [chain] if chain.len() == 1 => rightmost_candidates(store, chain).map(Candidates::One),
        [chain] => rightmost_candidates(store, chain).map(Candidates::Rightmost),
        _ => chains
            .iter()
            .all(|chain| rightmost_candidates(store, chain).is_some())
            .then_some(Candidates::Chains(store, chains)),
    }
}

fn rightmost_candidates<'a>(
    store: &'a DocumentStore,
    chain: &SelectorChain,
) -> Option<&'a [NodeId]> {
    chain
        .last()
        .and_then(|step| indexed_candidate_slice(store, &step.selector))
}

/// Whether `id` matches the chains as [`QueryMatch`] defines it.
fn matches_chains_from(
    store: &DocumentStore,
    id: NodeId,
    chains: &[SelectorChain],
    list: Option<usize>,
    root: NodeId,
) -> bool {
    match list {
        None => matches_selector_chains(store, id, chains, Some(root)),
        Some(index) => {
            matches_selector_chain(store, id, &chains[index], Some(root))
                && !matches_selector_chains(store, id, &chains[..index], Some(root))
        }
    }
}

fn matches_selector_chains(
    store: &DocumentStore,
    id: NodeId,
    chains: &[SelectorChain],
    scope: Option<NodeId>,
) -> bool {
    chains
        .iter()
        .any(|chain| matches_selector_chain(store, id, chain, scope))
}

fn indexed_candidate_slice<'a>(
    store: &'a DocumentStore,
    selector: &SimpleSelector,
) -> Option<&'a [NodeId]> {
    match selector {
        SimpleSelector::Universal => None,
        SimpleSelector::Id(id) => Some(store.indexed_elements_by_id(id)),
        SimpleSelector::Class(class_name) => Some(store.indexed_elements_by_class(class_name)),
        SimpleSelector::Tag(tag) => Some(store.indexed_elements_by_tag_name(tag)),
        SimpleSelector::TagClass { tag, class_name } => Some(shorter(
            store.indexed_elements_by_tag_name(tag),
            store.indexed_elements_by_class(class_name),
        )),
        SimpleSelector::Compound(selector) => indexed_compound_candidate_slice(store, selector),
        SimpleSelector::TagAttrExists { tag, .. }
        | SimpleSelector::TagAttrEquals { tag, .. }
        | SimpleSelector::TagAttrIncludes { tag, .. } => {
            Some(store.indexed_elements_by_tag_name(tag))
        }
        SimpleSelector::AttrExists(_)
        | SimpleSelector::AttrEquals { .. }
        | SimpleSelector::AttrIncludes { .. } => None,
    }
}

/// The shortest of the id, class and type lists a compound names.
fn indexed_compound_candidate_slice<'a>(
    store: &'a DocumentStore,
    selector: &CompoundSelector,
) -> Option<&'a [NodeId]> {
    let id = selector
        .id
        .as_deref()
        .map(|id| store.indexed_elements_by_id(id));
    let tag = selector
        .tag
        .as_deref()
        .map(|tag| store.indexed_elements_by_tag_name(tag));
    let classes = selector
        .classes
        .iter()
        .map(|class_name| store.indexed_elements_by_class(class_name));
    id.into_iter().chain(tag).chain(classes).reduce(shorter)
}

fn shorter<'a>(left: &'a [NodeId], right: &'a [NodeId]) -> &'a [NodeId] {
    if right.len() < left.len() {
        right
    } else {
        left
    }
}

/// Whether `root` has at most `limit` descendants. The id, class and tag indexes hold
/// every element in the store, detached ones included, so a query on a small subtree (a
/// detached fragment a script is building, often) walks it rather than every candidate.
fn subtree_smaller_than(
    store: &DocumentStore,
    root: NodeId,
    limit: usize,
) -> Result<bool, SelectorError> {
    Ok(!Walk::new(store, root)?.skip(store, limit.saturating_add(1))?)
}

/// Visits the descendants of `root` in tree order until `visitor` returns false.
/// The walk follows parent and sibling links, so it needs no stack or recursion.
fn visit_descendants(
    store: &DocumentStore,
    root: NodeId,
    visitor: &mut impl FnMut(NodeId) -> bool,
) -> Result<(), SelectorError> {
    let mut walk = Walk::new(store, root)?;
    while let Some(id) = walk.advance(store)? {
        if !visitor(id) {
            break;
        }
    }
    Ok(())
}

fn matches_selector_chain(
    store: &DocumentStore,
    id: NodeId,
    chain: &SelectorChain,
    scope: Option<NodeId>,
) -> bool {
    matches_selector_chain_at(store, id, chain, chain.len() - 1, scope) == ChainMatch::Matched
}

/// The outcome of matching a chain from one of its steps, as in Servo's `selectors`
/// (and WebKit's `SelectorChecker`): a failure says how far right the caller has to
/// go before another element could help, so that `section div div span` with no
/// `<section>` doesn't retry every ancestor of every `div` on the way up.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum ChainMatch {
    Matched,
    /// No element at this position matches the rest; an earlier sibling might.
    RestartFromLaterSibling,
    /// No sibling helps; retry from the closest descendant combinator to the right.
    RestartFromDescendant,
    /// No ancestor helps either: the chain can't match this element.
    NotMatchedGlobally,
}

fn matches_selector_chain_at(
    store: &DocumentStore,
    id: NodeId,
    chain: &SelectorChain,
    index: usize,
    scope: Option<NodeId>,
) -> ChainMatch {
    let step = &chain[index];
    if !matches_simple_selector(store, id, &step.selector, scope) {
        return ChainMatch::RestartFromLaterSibling;
    }
    let Some(combinator) = step.combinator else {
        return ChainMatch::Matched;
    };
    if index == 0 {
        return ChainMatch::NotMatchedGlobally;
    }
    let next = |id: NodeId| match combinator {
        Combinator::Descendant | Combinator::Child => {
            store.node(id).ok().and_then(|node| node.parent)
        }
        Combinator::AdjacentSibling | Combinator::GeneralSibling => {
            previous_element_sibling(store, id)
        }
    };
    let mut current = next(id);
    while let Some(candidate) = current {
        let result = matches_selector_chain_at(store, candidate, chain, index - 1, scope);
        match (result, combinator) {
            (ChainMatch::Matched | ChainMatch::NotMatchedGlobally, _)
            | (_, Combinator::AdjacentSibling) => return result,
            (_, Combinator::Child) => return ChainMatch::RestartFromDescendant,
            (ChainMatch::RestartFromDescendant, Combinator::GeneralSibling) => return result,
            // A descendant combinator tries the next ancestor; a subsequent-sibling
            // combinator whose left side failed only here tries the next sibling.
            _ => {}
        }
        current = next(candidate);
    }
    match combinator {
        Combinator::Descendant | Combinator::Child => ChainMatch::NotMatchedGlobally,
        Combinator::AdjacentSibling | Combinator::GeneralSibling => {
            ChainMatch::RestartFromDescendant
        }
    }
}

/// Whether the `class` attribute value has `expected` as one of its tokens.
#[inline]
fn has_class_token(class_attr: Option<&str>, expected: &str) -> bool {
    class_attr.is_some_and(|class_attr| class_attr.split_ascii_whitespace().any(|c| c == expected))
}

fn previous_element_sibling(store: &DocumentStore, id: NodeId) -> Option<NodeId> {
    store.previous_element_sibling(id).ok().flatten()
}

fn next_element_sibling(store: &DocumentStore, id: NodeId) -> Option<NodeId> {
    store.next_element_sibling(id).ok().flatten()
}

fn matches_simple_selector(
    store: &DocumentStore,
    id: NodeId,
    selector: &SimpleSelector,
    scope: Option<NodeId>,
) -> bool {
    let Ok(node) = store.node(id) else {
        return false;
    };
    let NodeKind::Element(element) = &node.kind else {
        return false;
    };

    match selector {
        SimpleSelector::Universal => true,
        SimpleSelector::Id(expected) => element.attributes.get("id") == Some(expected),
        SimpleSelector::Class(expected) => {
            has_class_token(element.attributes.get("class"), expected)
        }
        SimpleSelector::Tag(expected) => matches_tag(store, id, element, expected),
        SimpleSelector::TagClass { tag, class_name } => {
            matches_tag(store, id, element, tag)
                && has_class_token(element.attributes.get("class"), class_name)
        }
        SimpleSelector::AttrExists(name) => selector_attribute(store, id, element, name).is_some(),
        SimpleSelector::AttrEquals { name, value } => {
            match_attr(store, id, element, name, value, AttrSelectorOperator::Equal)
        }
        SimpleSelector::AttrIncludes { name, value } => match_attr(
            store,
            id,
            element,
            name,
            value,
            AttrSelectorOperator::Includes,
        ),
        SimpleSelector::Compound(selector) => {
            selector
                .tag
                .as_ref()
                .is_none_or(|tag| matches_tag(store, id, element, tag))
                && selector
                    .id
                    .as_ref()
                    .is_none_or(|id| element.attributes.get("id") == Some(id))
                && (selector.classes.is_empty() || {
                    let class_attr = element.attributes.get("class");
                    selector
                        .classes
                        .iter()
                        .all(|expected| has_class_token(class_attr, expected))
                })
                && selector
                    .attributes
                    .iter()
                    .all(|selector| matches_attribute_selector(store, id, element, selector))
                && selector
                    .pseudos
                    .iter()
                    .all(|selector| matches_pseudo_class_selector(store, id, selector, scope))
                && selector
                    .not_selectors
                    .iter()
                    .all(|selector| !matches_simple_selector(store, id, selector, scope))
                && selector.any_groups.iter().all(|group| {
                    group
                        .iter()
                        .any(|selector| matches_simple_selector(store, id, selector, scope))
                })
        }
        SimpleSelector::TagAttrExists { tag, name } => {
            matches_tag(store, id, element, tag)
                && selector_attribute(store, id, element, name).is_some()
        }
        SimpleSelector::TagAttrEquals { tag, name, value } => {
            matches_tag(store, id, element, tag)
                && match_attr(store, id, element, name, value, AttrSelectorOperator::Equal)
        }
        SimpleSelector::TagAttrIncludes { tag, name, value } => {
            matches_tag(store, id, element, tag)
                && match_attr(
                    store,
                    id,
                    element,
                    name,
                    value,
                    AttrSelectorOperator::Includes,
                )
        }
    }
}

/// Whether `element` (node `id`) matches the type selector `tag`, which the chains keep
/// ASCII-lowercased. A type selector with an uppercase letter matches with Servo outside
/// HTML documents ([`ServoFallback`]), so `tag` is the name as written there.
#[inline]
fn matches_tag(store: &DocumentStore, id: NodeId, element: &ElementData, tag: &str) -> bool {
    element.local_name == *tag
        && ((store.is_html_document && store.element_names.is_empty())
            || matches_type_name(store, id, element, tag))
}

/// Whether `element` (node `id`) has the local name a type selector names. `name` is the
/// selector's name as Servo passes it: ASCII-lowercased for an HTML element in an HTML
/// document, as written otherwise. Chromium (`MatchesTagName`) compares the element's
/// local name exactly, except that an element outside the HTML namespace in an HTML
/// document compares ignoring ASCII case, as `clippath` matches <clipPath>. The store
/// keeps names ASCII-lowercased, so the exact comparison uses the name the element was
/// created with: an XML document's <Item> doesn't match `item`.
pub(super) fn matches_type_name(
    store: &DocumentStore,
    id: NodeId,
    element: &ElementData,
    name: &str,
) -> bool {
    element.local_name.as_str().eq_ignore_ascii_case(name)
        && ((store.is_html_document
            && (element.namespace != ElementNamespace::Html || store.element_names.is_empty()))
            || created_local_name(store, id, element) == name)
}

/// The local name `element` (node `id`) was created with. The store keeps names
/// ASCII-lowercased and records a created name that serializes differently in
/// `element_names`, with its prefix.
pub(super) fn created_local_name<'a>(
    store: &'a DocumentStore,
    id: NodeId,
    element: &'a ElementData,
) -> &'a str {
    match store.element_names.get(&id) {
        Some(name) => name
            .split_once(':')
            .map_or(name.as_str(), |(_, local)| local),
        None => crate::serializer::default_tag_name(element),
    }
}

fn matches_pseudo_class_selector(
    store: &DocumentStore,
    id: NodeId,
    selector: &PseudoClassSelector,
    scope: Option<NodeId>,
) -> bool {
    match selector {
        PseudoClassSelector::Disabled => element_matches_disabled(store, id),
        PseudoClassSelector::Has(relatives) => relatives
            .iter()
            .any(|relative| matches_relative_step(store, id, relative, scope)),
        PseudoClassSelector::Root => store
            .node(id)
            .is_ok_and(|node| node.parent == Some(store.document_node())),
        PseudoClassSelector::Scope => matches_query_scope(store, id, scope),
    }
}

// Document scopes to its document element; a fragment has no matching scope element.
fn matches_query_scope(store: &DocumentStore, id: NodeId, scope: Option<NodeId>) -> bool {
    store.node(id).is_ok_and(|node| {
        matches!(node.kind, NodeKind::Element(_))
            && (scope == Some(id) || (scope == Some(store.document_node()) && node.parent == scope))
    })
}

/// Whether an element related to the `:has()` anchor `id` by the step's combinator
/// matches its compound.
fn matches_relative_step(
    store: &DocumentStore,
    id: NodeId,
    relative: &RelativeStep,
    scope: Option<NodeId>,
) -> bool {
    let selector = &relative.selector;
    match relative.combinator {
        Combinator::AdjacentSibling => next_element_sibling(store, id)
            .is_some_and(|sibling| matches_simple_selector(store, sibling, selector, scope)),
        Combinator::GeneralSibling => {
            let mut current = next_element_sibling(store, id);
            while let Some(sibling) = current {
                if matches_simple_selector(store, sibling, selector, scope) {
                    return true;
                }
                current = next_element_sibling(store, sibling);
            }
            false
        }
        Combinator::Child => {
            let mut current = store.node(id).ok().and_then(|node| node.first_child);
            while let Some(child) = current {
                if matches_simple_selector(store, child, selector, scope) {
                    return true;
                }
                current = store.node(child).ok().and_then(|node| node.next_sibling);
            }
            false
        }
        Combinator::Descendant => {
            let mut found = false;
            let _ = visit_descendants(store, id, &mut |descendant| {
                found = matches_simple_selector(store, descendant, selector, scope);
                !found
            });
            found
        }
    }
}

/// Whether `element` is an HTML form control or form-associated custom element, the
/// elements `:enabled` and `:disabled` apply to in Chromium.
pub(crate) fn is_disableable_control(
    store: &DocumentStore,
    id: NodeId,
    element: &ElementData,
) -> bool {
    element.namespace == ElementNamespace::Html
        && match element.local_name.as_str() {
            "button" | "input" | "select" | "textarea" | "optgroup" | "option" | "fieldset" => true,
            local => local.contains('-') && store.is_form_associated_custom_element(id, local),
        }
}

/// `:disabled`. Only form controls and form-associated custom elements match, as in
/// Chromium: one is disabled by its own attribute, a disabled `<optgroup>` (options), a
/// disabled `<select>` (its options and optgroups) or a disabled `<fieldset>` ancestor
/// outside its first `<legend>`. A `<div
/// disabled>` does not match.
pub(crate) fn element_matches_disabled(store: &DocumentStore, id: NodeId) -> bool {
    control_disabled(store, id) == Some(true)
}

/// `:enabled`: a form control or form-associated custom element that is not disabled.
pub(crate) fn element_matches_enabled(store: &DocumentStore, id: NodeId) -> bool {
    control_disabled(store, id) == Some(false)
}

/// Whether `id` is disabled, or `None` when it isn't a control that can be.
fn control_disabled(store: &DocumentStore, id: NodeId) -> Option<bool> {
    let NodeKind::Element(element) = &store.node(id).ok()?.kind else {
        return None;
    };
    if !is_disableable_control(store, id, element) {
        return None;
    }
    Some(crate::stylo::forms::is_disabled(store, id))
}

/// The value of the attribute an attribute selector names. Chromium
/// (`AnyAttributeMatches`) compares names ignoring ASCII case on an element outside the
/// HTML namespace in an HTML document, as `[viewbox]` matches an SVG `viewBox`.
#[inline]
fn selector_attribute<'a>(
    store: &DocumentStore,
    id: NodeId,
    element: &'a ElementData,
    name: &str,
) -> Option<&'a str> {
    if name == "style" {
        store.observe_style_attribute(id);
    }
    match element.attributes.get(name) {
        Some(value) => Some(value),
        None if store.is_html_document && element.namespace != ElementNamespace::Html => {
            attribute_ignoring_case(element, name)
        }
        None => None,
    }
}

#[cold]
#[inline(never)]
fn attribute_ignoring_case<'a>(element: &'a ElementData, name: &str) -> Option<&'a str> {
    element
        .attributes
        .iter()
        .find_map(|(attribute, value)| attribute.eq_ignore_ascii_case(name).then_some(value))
}

fn matches_attribute_selector(
    store: &DocumentStore,
    id: NodeId,
    element: &ElementData,
    selector: &AttributeSelector,
) -> bool {
    match selector {
        AttributeSelector::Exists(name) => selector_attribute(store, id, element, name).is_some(),
        AttributeSelector::Equals { name, value } => {
            match_attr(store, id, element, name, value, AttrSelectorOperator::Equal)
        }
        AttributeSelector::Includes { name, value } => match_attr(
            store,
            id,
            element,
            name,
            value,
            AttrSelectorOperator::Includes,
        ),
        AttributeSelector::Prefix { name, value } => match_attr(
            store,
            id,
            element,
            name,
            value,
            AttrSelectorOperator::Prefix,
        ),
        AttributeSelector::Suffix { name, value } => match_attr(
            store,
            id,
            element,
            name,
            value,
            AttrSelectorOperator::Suffix,
        ),
        AttributeSelector::Substring { name, value } => match_attr(
            store,
            id,
            element,
            name,
            value,
            AttrSelectorOperator::Substring,
        ),
        AttributeSelector::DashMatch { name, value } => match_attr(
            store,
            id,
            element,
            name,
            value,
            AttrSelectorOperator::DashMatch,
        ),
    }
}

/// Whether the element's `name` attribute matches `expected` under `operator`. Every
/// caller passes a constant operator, so the exact comparison stays specialized; the
/// general evaluator is only needed when an HTML attribute allows an
/// ASCII-insensitive retry.
#[inline(always)]
fn match_attr(
    store: &DocumentStore,
    id: NodeId,
    element: &ElementData,
    name: &AttrName,
    expected: &str,
    operator: AttrSelectorOperator,
) -> bool {
    selector_attribute(store, id, element, &name.local).is_some_and(|actual| {
        let exact = match operator {
            AttrSelectorOperator::Equal => actual == expected,
            AttrSelectorOperator::Includes => {
                !expected.is_empty()
                    && actual
                        .split(selectors::attr::SELECTOR_WHITESPACE)
                        .any(|token| token == expected)
            }
            AttrSelectorOperator::Prefix => !expected.is_empty() && actual.starts_with(expected),
            AttrSelectorOperator::Suffix => !expected.is_empty() && actual.ends_with(expected),
            AttrSelectorOperator::Substring => !expected.is_empty() && actual.contains(expected),
            AttrSelectorOperator::DashMatch => {
                actual == expected
                    || actual
                        .strip_prefix(expected)
                        .is_some_and(|suffix| suffix.starts_with('-'))
            }
        };
        exact
            || (name.html_ascii_insensitive
                && matches_attr_insensitive(store, element, actual, expected, operator))
    })
}

#[cold]
#[inline(never)]
fn matches_attr_insensitive(
    store: &DocumentStore,
    element: &ElementData,
    actual: &str,
    expected: &str,
    operator: AttrSelectorOperator,
) -> bool {
    store.is_html_document
        && element.namespace == ElementNamespace::Html
        && operator.eval_str(actual, expected, CaseSensitivity::AsciiCaseInsensitive)
}

#[cfg(test)]
mod tests;
