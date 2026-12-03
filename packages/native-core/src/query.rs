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

#[derive(Clone, Debug, Eq, PartialEq)]
struct CompoundSelector {
    tag: Option<String>,
    id: Option<String>,
    classes: Vec<String>,
    attributes: Vec<AttributeSelector>,
    pseudos: Vec<PseudoClassSelector>,
    not_selectors: Vec<SimpleSelector>,
    any_selectors: Vec<SimpleSelector>,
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
    html_ascii_insensitive: bool,
}

impl AttrName {
    fn new(local: String) -> Self {
        let html_ascii_insensitive = is_ascii_case_insensitive_html_attribute(&local);
        Self {
            local,
            html_ascii_insensitive,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
enum PseudoClassSelector {
    Disabled,
    FirstChild,
    FirstOfType,
    Has(ParsedSelector),
    HasRelative {
        combinator: Combinator,
        selector: Box<SimpleSelector>,
    },
    LastChild,
    LastOfType,
    NthChild(NthChildSelector),
    NthLastChild(NthChildSelector),
    NthLastOfType(NthChildPattern),
    NthOfType(NthChildPattern),
    OnlyChild,
    OnlyOfType,
    Root,
    Scope,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct NthChildPattern {
    step: i32,
    offset: i32,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct NthChildSelector {
    pattern: NthChildPattern,
    of_selector: Option<Box<SimpleSelector>>,
}

impl NthChildPattern {
    fn matches(&self, position: usize) -> bool {
        // In i64, `position - offset` can't overflow and `i32::MIN % -1` can't trap.
        let position = position as i64;
        let (step, offset) = (i64::from(self.step), i64::from(self.offset));
        if step == 0 {
            return position == offset;
        }

        let delta = position - offset;
        if step > 0 {
            delta >= 0 && delta % step == 0
        } else {
            delta <= 0 && delta % step == 0
        }
    }
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct SelectorSuffixes {
    attributes: Vec<AttributeSelector>,
    not_selectors: Vec<SimpleSelector>,
    pseudos: Vec<PseudoClassSelector>,
    any_selectors: Vec<SimpleSelector>,
}

impl SelectorSuffixes {
    fn is_empty(&self) -> bool {
        self.attributes.is_empty()
            && self.not_selectors.is_empty()
            && self.pseudos.is_empty()
            && self.any_selectors.is_empty()
    }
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
    /// The compiled chains, and for a selector with class or ID selectors the Servo
    /// selector quirks-mode documents match with instead: there they match
    /// case-insensitively, which the chains and the id and class indexes don't.
    Indexed(Vec<SelectorChain>, Option<Box<QuirksFallback>>),
    Servo(servo::Selector),
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct QuirksFallback {
    source: Box<str>,
    servo: std::cell::OnceCell<Option<servo::Selector>>,
}

impl QuirksFallback {
    fn for_selector(source: &str) -> Option<Box<Self>> {
        (source.contains('.') || source.contains('#')).then(|| {
            Box::new(Self {
                source: source.into(),
                servo: std::cell::OnceCell::new(),
            })
        })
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
            SelectorEngine::Indexed(chains, Some(fallback)) if store.quirks_mode => {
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
    let chains = match parsed.engine(store) {
        Engine::Indexed(chains) => chains,
        Engine::Servo(selector) => {
            let mut found = None;
            visit_servo_matches(store, root, selector, &mut |id, ordered| {
                if found
                    .is_none_or(|first| store.compare_tree_order(id, first) == Ok(Ordering::Less))
                {
                    found = Some(id);
                }
                !ordered
            })?;
            return Ok(found);
        }
    };
    if let Some((candidates, selector)) =
        indexed_single_step(store, chains).filter(|(candidates, _)| {
            !subtree_smaller_than(store, root, candidates.len()).unwrap_or(false)
        })
    {
        // Index order is insertion order, so keep the earliest match in tree order.
        // While the candidates seen so far ascend in tree order, a later one can
        // never precede the current match; comparing neighbours keeps that check
        // cheap, where comparing each candidate with the match would cost the
        // distance between them.
        let mut first = None;
        let mut previous = None;
        let mut ascending = true;
        for id in candidates.iter().copied() {
            if ascending {
                if let Some(previous) = previous {
                    ascending = store.compare_tree_order(previous, id) == Ok(Ordering::Less);
                }
                previous = Some(id);
            }
            if !store.is_descendant_of(id, root)?
                || !matches_simple_selector(store, id, selector, Some(root))
            {
                continue;
            }
            if first.is_none_or(|current| {
                !ascending && store.compare_tree_order(id, current) == Ok(Ordering::Less)
            }) {
                first = Some(id);
            }
        }
        return Ok(first);
    }

    let mut found = None;
    visit_descendants(store, root, &mut |id| {
        if matches_selector_chains(store, id, chains, Some(root)) {
            found = Some(id);
            return false;
        }
        true
    })?;
    Ok(found)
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
    if !for_each_match(store, root, parsed, &mut |id| result.push(id))? {
        store.sort_nodes_in_tree_order(&mut result);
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
    let mut count = 0;
    let in_tree_order = for_each_match(store, root, parsed, &mut |id| {
        if let Some(slot) = out.get_mut(count) {
            *slot = T::from_node_id(id);
        }
        count += 1;
    })?;
    if !in_tree_order && count <= out.len() {
        out[..count].sort_unstable_by(|left, right| {
            store
                .compare_tree_order(left.to_node_id(), right.to_node_id())
                .unwrap_or(Ordering::Equal)
        });
    }
    Ok(count)
}

/// Calls `emit` once for each matching descendant of `root`. Returns whether the
/// matches arrived in tree order; index candidates arrive in insertion order.
fn for_each_match(
    store: &DocumentStore,
    root: NodeId,
    parsed: &ParsedSelector,
    emit: &mut impl FnMut(NodeId),
) -> Result<bool, SelectorError> {
    store.node(root)?;
    let chains = match parsed.engine(store) {
        Engine::Indexed(chains) => chains,
        Engine::Servo(selector) => {
            return visit_servo_matches(store, root, selector, &mut |id, _| {
                emit(id);
                true
            });
        }
    };
    if let Some((candidates, selector)) =
        indexed_single_step(store, chains).filter(|(candidates, _)| {
            !subtree_smaller_than(store, root, candidates.len()).unwrap_or(false)
        })
    {
        for id in candidates.iter().copied() {
            if store.is_descendant_of(id, root)?
                && matches_simple_selector(store, id, selector, Some(root))
            {
                emit(id);
            }
        }
        return Ok(false);
    }

    // The walk visits each node once, so a selector list needs no deduplication.
    visit_descendants(store, root, &mut |id| {
        if matches_selector_chains(store, id, chains, Some(root)) {
            emit(id);
        }
        true
    })?;
    Ok(true)
}

fn visit_servo_matches(
    store: &DocumentStore,
    root: NodeId,
    selector: &servo::Selector,
    visit: &mut impl FnMut(NodeId, bool) -> bool,
) -> Result<bool, SelectorError> {
    selector.with_matcher(store, root, |matches| {
        if let Some(candidates) = selector.candidates(store).filter(|candidates| {
            !subtree_smaller_than(store, root, candidates.len()).unwrap_or(false)
        }) {
            for &id in candidates {
                if store.is_descendant_of(id, root)? && matches(id) && !visit(id, false) {
                    break;
                }
            }
            Ok(false)
        } else {
            visit_descendants(store, root, &mut |id| !matches(id) || visit(id, true))?;
            Ok(true)
        }
    })
}

/// The index candidates for a selector made of one simple selector.
fn indexed_single_step<'store, 'selector>(
    store: &'store DocumentStore,
    chains: &'selector [SelectorChain],
) -> Option<(&'store [NodeId], &'selector SimpleSelector)> {
    let [chain] = chains else {
        return None;
    };
    let [step] = chain.as_slice() else {
        return None;
    };
    indexed_candidate_slice(store, &step.selector).map(|candidates| (candidates, &step.selector))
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
        SimpleSelector::TagClass { tag, .. } => Some(store.indexed_elements_by_tag_name(tag)),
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

fn indexed_compound_candidate_slice<'a>(
    store: &'a DocumentStore,
    selector: &CompoundSelector,
) -> Option<&'a [NodeId]> {
    if let Some(id) = &selector.id {
        return Some(store.indexed_elements_by_id(id));
    }
    if let Some(tag) = &selector.tag {
        return Some(store.indexed_elements_by_tag_name(tag));
    }
    selector
        .classes
        .first()
        .map(|class_name| store.indexed_elements_by_class(class_name))
}

/// Visits the descendants of `root` in tree order until `visitor` returns false.
/// The walk follows parent and sibling links, so it needs no stack or recursion.
/// Whether `root` has fewer than `limit` descendants. The id, class and tag indexes hold
/// every element in the store, detached ones included, so a query on a small subtree (a
/// detached fragment a script is building, often) walks it rather than every candidate.
fn subtree_smaller_than(
    store: &DocumentStore,
    root: NodeId,
    limit: usize,
) -> Result<bool, SelectorError> {
    let mut remaining = limit;
    let mut smaller = true;
    visit_descendants(store, root, &mut |_| {
        if remaining == 0 {
            smaller = false;
            return false;
        }
        remaining -= 1;
        true
    })?;
    Ok(smaller)
}

fn visit_descendants(
    store: &DocumentStore,
    root: NodeId,
    visitor: &mut impl FnMut(NodeId) -> bool,
) -> Result<(), SelectorError> {
    let mut current = store.node(root)?.first_child;
    while let Some(id) = current {
        if !visitor(id) {
            return Ok(());
        }
        let node = store.node(id)?;
        current = match node.first_child {
            Some(child) => Some(child),
            None => next_outside_subtree(store, root, id)?,
        };
    }
    Ok(())
}

/// The node after `id`'s subtree in tree order, staying within `root`.
fn next_outside_subtree(
    store: &DocumentStore,
    root: NodeId,
    mut id: NodeId,
) -> Result<Option<NodeId>, SelectorError> {
    loop {
        let node = store.node(id)?;
        if let Some(next) = node.next_sibling {
            return Ok(Some(next));
        }
        match node.parent {
            Some(parent) if parent != root => id = parent,
            _ => return Ok(None),
        }
    }
}

fn matches_selector_chain(
    store: &DocumentStore,
    id: NodeId,
    chain: &SelectorChain,
    scope: Option<NodeId>,
) -> bool {
    matches_selector_chain_at(store, id, chain, chain.len() - 1, scope)
}

fn matches_selector_chain_at(
    store: &DocumentStore,
    id: NodeId,
    chain: &SelectorChain,
    index: usize,
    scope: Option<NodeId>,
) -> bool {
    let step = &chain[index];
    if !matches_simple_selector(store, id, &step.selector, scope) {
        return false;
    }
    let Some(combinator) = step.combinator else {
        return true;
    };
    if index == 0 {
        return false;
    }

    match combinator {
        Combinator::Descendant => {
            let mut current = store.node(id).ok().and_then(|node| node.parent);
            while let Some(parent) = current {
                if matches_selector_chain_at(store, parent, chain, index - 1, scope) {
                    return true;
                }
                current = store.node(parent).ok().and_then(|node| node.parent);
            }
            false
        }
        Combinator::Child => store
            .node(id)
            .ok()
            .and_then(|node| node.parent)
            .is_some_and(|parent| {
                matches_selector_chain_at(store, parent, chain, index - 1, scope)
            }),
        Combinator::AdjacentSibling => previous_element_sibling(store, id).is_some_and(|sibling| {
            matches_selector_chain_at(store, sibling, chain, index - 1, scope)
        }),
        Combinator::GeneralSibling => {
            let mut current = previous_element_sibling(store, id);
            while let Some(sibling) = current {
                if matches_selector_chain_at(store, sibling, chain, index - 1, scope) {
                    return true;
                }
                current = previous_element_sibling(store, sibling);
            }
            false
        }
    }
}

fn previous_element_sibling(store: &DocumentStore, id: NodeId) -> Option<NodeId> {
    let mut current = store.node(id).ok()?.previous_sibling;
    while let Some(sibling) = current {
        let node = store.node(sibling).ok()?;
        if matches!(node.kind, NodeKind::Element(_)) {
            return Some(sibling);
        }
        current = node.previous_sibling;
    }
    None
}

fn next_element_sibling(store: &DocumentStore, id: NodeId) -> Option<NodeId> {
    let mut current = store.node(id).ok()?.next_sibling;
    while let Some(sibling) = current {
        let node = store.node(sibling).ok()?;
        if matches!(node.kind, NodeKind::Element(_)) {
            return Some(sibling);
        }
        current = node.next_sibling;
    }
    None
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
        SimpleSelector::Class(expected) => element
            .attributes
            .get("class")
            .is_some_and(|class_attr| class_attr.split_ascii_whitespace().any(|c| c == expected)),
        SimpleSelector::Tag(expected) => element.local_name == *expected,
        SimpleSelector::TagClass { tag, class_name } => {
            element.local_name == *tag
                && element.attributes.get("class").is_some_and(|class_attr| {
                    class_attr
                        .split_ascii_whitespace()
                        .any(|class| class == class_name)
                })
        }
        SimpleSelector::AttrExists(name) => element.attributes.contains_key(name),
        SimpleSelector::AttrEquals { name, value } => match_equal(store, element, name, value),
        SimpleSelector::AttrIncludes { name, value } => match_includes(store, element, name, value),
        SimpleSelector::Compound(selector) => {
            selector
                .tag
                .as_ref()
                .is_none_or(|tag| element.local_name == *tag)
                && selector
                    .id
                    .as_ref()
                    .is_none_or(|id| element.attributes.get("id") == Some(id))
                && selector.classes.iter().all(|expected| {
                    element.attributes.get("class").is_some_and(|class_attr| {
                        class_attr
                            .split_ascii_whitespace()
                            .any(|class| class == expected)
                    })
                })
                && selector
                    .attributes
                    .iter()
                    .all(|selector| matches_attribute_selector(store, element, selector))
                && selector
                    .pseudos
                    .iter()
                    .all(|selector| matches_pseudo_class_selector(store, id, selector, scope))
                && selector
                    .not_selectors
                    .iter()
                    .all(|selector| !matches_simple_selector(store, id, selector, scope))
                && (selector.any_selectors.is_empty()
                    || selector
                        .any_selectors
                        .iter()
                        .any(|selector| matches_simple_selector(store, id, selector, scope)))
        }
        SimpleSelector::TagAttrExists { tag, name } => {
            element.local_name == *tag && element.attributes.contains_key(name)
        }
        SimpleSelector::TagAttrEquals { tag, name, value } => {
            element.local_name == *tag && match_equal(store, element, name, value)
        }
        SimpleSelector::TagAttrIncludes { tag, name, value } => {
            element.local_name == *tag && match_includes(store, element, name, value)
        }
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
        PseudoClassSelector::FirstChild => element_sibling_position(store, id) == Some(1),
        PseudoClassSelector::FirstOfType => element_type_position(store, id) == Some(1),
        PseudoClassSelector::Has(parsed) => query_selector_first(store, id, parsed)
            .ok()
            .flatten()
            .is_some(),
        PseudoClassSelector::HasRelative {
            combinator,
            selector,
        } => matches_relative_has_selector(store, id, *combinator, selector, scope),
        PseudoClassSelector::LastChild => is_last_element_child(store, id),
        PseudoClassSelector::LastOfType => is_last_element_of_type(store, id),
        PseudoClassSelector::NthChild(selector) => {
            element_sibling_position_matching(store, id, selector.of_selector.as_deref(), scope)
                .is_some_and(|position| selector.pattern.matches(position))
        }
        PseudoClassSelector::NthLastChild(selector) => element_sibling_reverse_position_matching(
            store,
            id,
            selector.of_selector.as_deref(),
            scope,
        )
        .is_some_and(|position| selector.pattern.matches(position)),
        PseudoClassSelector::NthLastOfType(pattern) => element_type_reverse_position(store, id)
            .is_some_and(|position| pattern.matches(position)),
        PseudoClassSelector::NthOfType(pattern) => {
            element_type_position(store, id).is_some_and(|position| pattern.matches(position))
        }
        PseudoClassSelector::OnlyChild => {
            element_sibling_position(store, id) == Some(1) && is_last_element_child(store, id)
        }
        PseudoClassSelector::OnlyOfType => {
            element_type_position(store, id) == Some(1) && is_last_element_of_type(store, id)
        }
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

fn matches_relative_has_selector(
    store: &DocumentStore,
    id: NodeId,
    combinator: Combinator,
    selector: &SimpleSelector,
    scope: Option<NodeId>,
) -> bool {
    match combinator {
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
        Combinator::Child | Combinator::Descendant => false,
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
    let Ok(node) = store.node(id) else {
        return false;
    };
    let NodeKind::Element(element) = &node.kind else {
        return false;
    };
    if !is_disableable_control(store, id, element) {
        return false;
    }
    #[cfg(feature = "stylo")]
    {
        crate::stylo::forms::is_disabled(store, id)
    }
    #[cfg(not(feature = "stylo"))]
    {
        element.attributes.contains_key("disabled")
    }
}

/// `:enabled`: a form control or form-associated custom element that is not disabled.
pub(crate) fn element_matches_enabled(store: &DocumentStore, id: NodeId) -> bool {
    let Ok(node) = store.node(id) else {
        return false;
    };
    let NodeKind::Element(element) = &node.kind else {
        return false;
    };
    is_disableable_control(store, id, element) && !element_matches_disabled(store, id)
}

fn element_sibling_position(store: &DocumentStore, id: NodeId) -> Option<usize> {
    element_sibling_position_matching(store, id, None, None)
}

fn element_sibling_position_matching(
    store: &DocumentStore,
    id: NodeId,
    selector: Option<&SimpleSelector>,
    scope: Option<NodeId>,
) -> Option<usize> {
    let parent = store.node(id).ok()?.parent?;
    let mut current = store.node(parent).ok()?.first_child;
    let mut position = 0;
    while let Some(current_id) = current {
        let node = store.node(current_id).ok()?;
        if matches!(node.kind, NodeKind::Element(_))
            && selector
                .is_none_or(|selector| matches_simple_selector(store, current_id, selector, scope))
        {
            position += 1;
            if current_id == id {
                return Some(position);
            }
        }
        current = node.next_sibling;
    }
    None
}

fn element_sibling_reverse_position_matching(
    store: &DocumentStore,
    id: NodeId,
    selector: Option<&SimpleSelector>,
    scope: Option<NodeId>,
) -> Option<usize> {
    let parent = store.node(id).ok()?.parent?;
    let mut current = store.node(parent).ok()?.last_child;
    let mut position = 0;
    while let Some(current_id) = current {
        let node = store.node(current_id).ok()?;
        if matches!(node.kind, NodeKind::Element(_))
            && selector
                .is_none_or(|selector| matches_simple_selector(store, current_id, selector, scope))
        {
            position += 1;
            if current_id == id {
                return Some(position);
            }
        }
        current = node.previous_sibling;
    }
    None
}

fn element_type_position(store: &DocumentStore, id: NodeId) -> Option<usize> {
    let tag_name = element_local_name(store, id)?;
    let parent = store.node(id).ok()?.parent?;
    let mut current = store.node(parent).ok()?.first_child;
    let mut position = 0;
    while let Some(current_id) = current {
        let node = store.node(current_id).ok()?;
        if let NodeKind::Element(element) = &node.kind {
            if *element.local_name == *tag_name {
                position += 1;
                if current_id == id {
                    return Some(position);
                }
            }
        }
        current = node.next_sibling;
    }
    None
}

fn element_type_reverse_position(store: &DocumentStore, id: NodeId) -> Option<usize> {
    let tag_name = element_local_name(store, id)?;
    let parent = store.node(id).ok()?.parent?;
    let mut current = store.node(parent).ok()?.last_child;
    let mut position = 0;
    while let Some(current_id) = current {
        let node = store.node(current_id).ok()?;
        if let NodeKind::Element(element) = &node.kind {
            if *element.local_name == *tag_name {
                position += 1;
                if current_id == id {
                    return Some(position);
                }
            }
        }
        current = node.previous_sibling;
    }
    None
}

fn is_last_element_child(store: &DocumentStore, id: NodeId) -> bool {
    let Some(parent) = store.node(id).ok().and_then(|node| node.parent) else {
        return false;
    };
    let mut current = store.node(parent).ok().and_then(|node| node.first_child);
    let mut last_element = None;
    while let Some(current_id) = current {
        let Ok(node) = store.node(current_id) else {
            return false;
        };
        if matches!(node.kind, NodeKind::Element(_)) {
            last_element = Some(current_id);
        }
        current = node.next_sibling;
    }
    last_element == Some(id)
}

fn is_last_element_of_type(store: &DocumentStore, id: NodeId) -> bool {
    let Some(tag_name) = element_local_name(store, id) else {
        return false;
    };
    let Some(parent) = store.node(id).ok().and_then(|node| node.parent) else {
        return false;
    };
    let mut current = store.node(parent).ok().and_then(|node| node.first_child);
    let mut last_element = None;
    while let Some(current_id) = current {
        let Ok(node) = store.node(current_id) else {
            return false;
        };
        if let NodeKind::Element(element) = &node.kind {
            if *element.local_name == *tag_name {
                last_element = Some(current_id);
            }
        }
        current = node.next_sibling;
    }
    last_element == Some(id)
}

fn element_local_name(store: &DocumentStore, id: NodeId) -> Option<&str> {
    match &store.node(id).ok()?.kind {
        NodeKind::Element(element) => Some(&element.local_name),
        _ => None,
    }
}

fn matches_attribute_selector(
    store: &DocumentStore,
    element: &ElementData,
    selector: &AttributeSelector,
) -> bool {
    match selector {
        AttributeSelector::Exists(name) => element.attributes.contains_key(name),
        AttributeSelector::DashMatch { name, value } if name.local == "class" => {
            !value.is_empty()
                && element.attributes.get(&name.local).is_some_and(|actual| {
                    actual.split_ascii_whitespace().any(|token| {
                        AttrSelectorOperator::DashMatch.eval_str(
                            token,
                            value,
                            CaseSensitivity::CaseSensitive,
                        )
                    })
                })
        }
        AttributeSelector::Equals { name, value } => match_equal(store, element, name, value),
        AttributeSelector::Includes { name, value } => match_includes(store, element, name, value),
        AttributeSelector::Prefix { name, value } => match_prefix(store, element, name, value),
        AttributeSelector::Suffix { name, value } => match_suffix(store, element, name, value),
        AttributeSelector::Substring { name, value } => {
            match_substring(store, element, name, value)
        }
        AttributeSelector::DashMatch { name, value } => match_dash(store, element, name, value),
    }
}

// Keep exact comparisons specialized; the general evaluator is only needed
// when an HTML attribute allows an ASCII-insensitive retry.
#[inline]
fn match_equal(
    store: &DocumentStore,
    element: &ElementData,
    name: &AttrName,
    expected: &str,
) -> bool {
    element.attributes.get(&name.local).is_some_and(|actual| {
        (actual == expected)
            || (name.html_ascii_insensitive
                && matches_attr_insensitive(
                    store,
                    element,
                    actual,
                    expected,
                    AttrSelectorOperator::Equal,
                ))
    })
}

#[inline]
fn match_includes(
    store: &DocumentStore,
    element: &ElementData,
    name: &AttrName,
    expected: &str,
) -> bool {
    element.attributes.get(&name.local).is_some_and(|actual| {
        (!expected.is_empty()
            && actual
                .split(selectors::attr::SELECTOR_WHITESPACE)
                .any(|token| token == expected))
            || (name.html_ascii_insensitive
                && matches_attr_insensitive(
                    store,
                    element,
                    actual,
                    expected,
                    AttrSelectorOperator::Includes,
                ))
    })
}

#[inline]
fn match_prefix(
    store: &DocumentStore,
    element: &ElementData,
    name: &AttrName,
    expected: &str,
) -> bool {
    element.attributes.get(&name.local).is_some_and(|actual| {
        (!expected.is_empty() && actual.starts_with(expected))
            || (name.html_ascii_insensitive
                && matches_attr_insensitive(
                    store,
                    element,
                    actual,
                    expected,
                    AttrSelectorOperator::Prefix,
                ))
    })
}

#[inline]
fn match_suffix(
    store: &DocumentStore,
    element: &ElementData,
    name: &AttrName,
    expected: &str,
) -> bool {
    element.attributes.get(&name.local).is_some_and(|actual| {
        (!expected.is_empty() && actual.ends_with(expected))
            || (name.html_ascii_insensitive
                && matches_attr_insensitive(
                    store,
                    element,
                    actual,
                    expected,
                    AttrSelectorOperator::Suffix,
                ))
    })
}

#[inline]
fn match_substring(
    store: &DocumentStore,
    element: &ElementData,
    name: &AttrName,
    expected: &str,
) -> bool {
    element.attributes.get(&name.local).is_some_and(|actual| {
        (!expected.is_empty() && actual.contains(expected))
            || (name.html_ascii_insensitive
                && matches_attr_insensitive(
                    store,
                    element,
                    actual,
                    expected,
                    AttrSelectorOperator::Substring,
                ))
    })
}

#[inline]
fn match_dash(
    store: &DocumentStore,
    element: &ElementData,
    name: &AttrName,
    expected: &str,
) -> bool {
    element.attributes.get(&name.local).is_some_and(|actual| {
        (actual == expected
            || actual
                .strip_prefix(expected)
                .is_some_and(|suffix| suffix.starts_with('-')))
            || (name.html_ascii_insensitive
                && matches_attr_insensitive(
                    store,
                    element,
                    actual,
                    expected,
                    AttrSelectorOperator::DashMatch,
                ))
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

// https://html.spec.whatwg.org/multipage/#selectors — the same list used by Servo.
fn is_ascii_case_insensitive_html_attribute(name: &str) -> bool {
    matches!(
        name,
        "accept"
            | "accept-charset"
            | "align"
            | "alink"
            | "axis"
            | "bgcolor"
            | "charset"
            | "checked"
            | "clear"
            | "codetype"
            | "color"
            | "compact"
            | "declare"
            | "defer"
            | "dir"
            | "direction"
            | "disabled"
            | "enctype"
            | "face"
            | "frame"
            | "hreflang"
            | "http-equiv"
            | "lang"
            | "language"
            | "link"
            | "media"
            | "method"
            | "multiple"
            | "nohref"
            | "noresize"
            | "noshade"
            | "nowrap"
            | "readonly"
            | "rel"
            | "rev"
            | "rules"
            | "scope"
            | "scrolling"
            | "selected"
            | "shape"
            | "target"
            | "text"
            | "type"
            | "valign"
            | "valuetype"
            | "vlink"
    )
}

#[cfg(test)]
mod tests;
