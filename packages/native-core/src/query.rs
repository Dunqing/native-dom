use crate::{AttributeList, DocumentStore, NodeId, NodeKind, StoreError};
use std::{collections::HashSet, fmt};

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum SelectorError {
    Empty,
    Unsupported(String),
    Store(StoreError),
}

impl fmt::Display for SelectorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Empty => write!(f, "selector cannot be empty"),
            Self::Unsupported(selector) => write!(f, "unsupported selector `{selector}`"),
            Self::Store(error) => write!(f, "{error}"),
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
        name: String,
        value: String,
    },
    AttrIncludes {
        name: String,
        value: String,
    },
    Compound(CompoundSelector),
    TagAttrExists {
        tag: String,
        name: String,
    },
    TagAttrEquals {
        tag: String,
        name: String,
        value: String,
    },
    TagAttrIncludes {
        tag: String,
        name: String,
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
    not_selector: Option<Box<SimpleSelector>>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
enum AttributeSelector {
    Exists(String),
    Equals { name: String, value: String },
    Includes { name: String, value: String },
    Prefix { name: String, value: String },
    Suffix { name: String, value: String },
    Substring { name: String, value: String },
}

#[derive(Clone, Debug, Eq, PartialEq)]
enum PseudoClassSelector {
    FirstChild,
    LastChild,
    NthChild(NthChildPattern),
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct NthChildPattern {
    step: i32,
    offset: i32,
}

impl NthChildPattern {
    fn matches(&self, position: usize) -> bool {
        let position = position as i32;
        if self.step == 0 {
            return position == self.offset;
        }

        let delta = position - self.offset;
        if self.step > 0 {
            delta >= 0 && delta % self.step == 0
        } else {
            delta <= 0 && delta % self.step == 0
        }
    }
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct SelectorSuffixes {
    not_selector: Option<Box<SimpleSelector>>,
    pseudos: Vec<PseudoClassSelector>,
}

impl SelectorSuffixes {
    fn is_empty(&self) -> bool {
        self.not_selector.is_none() && self.pseudos.is_empty()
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

#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) struct ParsedSelector {
    chains: Vec<SelectorChain>,
}

pub(crate) fn parse_selector_list(selector: &str) -> Result<ParsedSelector, SelectorError> {
    Ok(ParsedSelector {
        chains: parse_selector(selector)?,
    })
}

pub fn query_selector(
    store: &DocumentStore,
    root: NodeId,
    selector: &str,
) -> Result<Option<NodeId>, SelectorError> {
    let parsed = parse_selector_list(selector)?;
    query_selector_with_parsed(store, root, &parsed)
}

pub(crate) fn query_selector_with_parsed(
    store: &DocumentStore,
    root: NodeId,
    parsed: &ParsedSelector,
) -> Result<Option<NodeId>, SelectorError> {
    if parsed.chains.len() == 1 && parsed.chains[0].len() == 1 {
        let simple_selector = &parsed.chains[0][0].selector;
        if let Some(candidates) = indexed_candidate_slice(store, simple_selector) {
            return Ok(candidates.iter().copied().find(|id| {
                store.is_descendant_of(*id, root).unwrap_or(false)
                    && matches_simple_selector(store, *id, simple_selector)
            }));
        }
    }

    let mut found = None;
    visit_descendants_until(store, root, &mut |id| {
        if matches_selector_chains(store, id, &parsed.chains) {
            found = Some(id);
            return Ok(false);
        }
        Ok(true)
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

pub(crate) fn matches_selector_with_parsed(
    store: &DocumentStore,
    id: NodeId,
    parsed: &ParsedSelector,
) -> bool {
    matches_selector_chains(store, id, &parsed.chains)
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

pub(crate) fn closest_with_parsed(
    store: &DocumentStore,
    id: NodeId,
    parsed: &ParsedSelector,
) -> Result<Option<NodeId>, SelectorError> {
    store.node(id)?;
    let mut current = Some(id);
    while let Some(current_id) = current {
        let node = store.node(current_id)?;
        if matches!(node.kind, NodeKind::Element(_))
            && matches_selector_chains(store, current_id, &parsed.chains)
        {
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
    if parsed.chains.len() == 1 {
        if parsed.chains[0].len() == 1 {
            let simple_selector = &parsed.chains[0][0].selector;
            if let Some(candidates) = indexed_candidate_slice(store, simple_selector) {
                let result = candidates
                    .iter()
                    .copied()
                    .filter(|id| {
                        store.is_descendant_of(*id, root).unwrap_or(false)
                            && matches_simple_selector(store, *id, simple_selector)
                    })
                    .collect::<Vec<_>>();
                return Ok(result);
            }
        }

        let chain = &parsed.chains[0];
        let mut result = Vec::new();
        visit_descendants(store, root, &mut |id| {
            if matches_selector_chain(store, id, chain) {
                result.push(id);
            }
            Ok(())
        })?;
        return Ok(result);
    }

    let mut result = Vec::new();
    let mut seen = HashSet::new();
    visit_descendants(store, root, &mut |id| {
        if matches_selector_chains(store, id, &parsed.chains) && seen.insert(id) {
            result.push(id);
        }
        Ok(())
    })?;
    Ok(result)
}

fn matches_selector_chains(store: &DocumentStore, id: NodeId, chains: &[SelectorChain]) -> bool {
    chains
        .iter()
        .any(|chain| matches_selector_chain(store, id, chain))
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

fn visit_descendants(
    store: &DocumentStore,
    root: NodeId,
    visitor: &mut impl FnMut(NodeId) -> Result<(), SelectorError>,
) -> Result<(), SelectorError> {
    let mut child = store.node(root)?.first_child;
    while let Some(child_id) = child {
        let next_child = store.node(child_id)?.next_sibling;
        visitor(child_id)?;
        visit_descendants(store, child_id, visitor)?;
        child = next_child;
    }
    Ok(())
}

fn visit_descendants_until(
    store: &DocumentStore,
    root: NodeId,
    visitor: &mut impl FnMut(NodeId) -> Result<bool, SelectorError>,
) -> Result<bool, SelectorError> {
    let mut child = store.node(root)?.first_child;
    while let Some(child_id) = child {
        let next_child = store.node(child_id)?.next_sibling;
        if !visitor(child_id)? {
            return Ok(false);
        }
        if !visit_descendants_until(store, child_id, visitor)? {
            return Ok(false);
        }
        child = next_child;
    }
    Ok(true)
}

fn matches_selector_chain(store: &DocumentStore, id: NodeId, chain: &SelectorChain) -> bool {
    matches_selector_chain_at(store, id, chain, chain.len() - 1)
}

fn matches_selector_chain_at(
    store: &DocumentStore,
    id: NodeId,
    chain: &SelectorChain,
    index: usize,
) -> bool {
    let step = &chain[index];
    if !matches_simple_selector(store, id, &step.selector) {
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
                if matches_selector_chain_at(store, parent, chain, index - 1) {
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
            .is_some_and(|parent| matches_selector_chain_at(store, parent, chain, index - 1)),
        Combinator::AdjacentSibling => previous_element_sibling(store, id)
            .is_some_and(|sibling| matches_selector_chain_at(store, sibling, chain, index - 1)),
        Combinator::GeneralSibling => {
            let mut current = previous_element_sibling(store, id);
            while let Some(sibling) = current {
                if matches_selector_chain_at(store, sibling, chain, index - 1) {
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

fn matches_simple_selector(store: &DocumentStore, id: NodeId, selector: &SimpleSelector) -> bool {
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
        SimpleSelector::AttrEquals { name, value } => element.attributes.get(name) == Some(value),
        SimpleSelector::AttrIncludes { name, value } => {
            !value.is_empty()
                && element
                    .attributes
                    .get(name)
                    .is_some_and(|attr| attr.split_ascii_whitespace().any(|token| token == value))
        }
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
                    .all(|selector| matches_attribute_selector(&element.attributes, selector))
                && selector
                    .pseudos
                    .iter()
                    .all(|selector| matches_pseudo_class_selector(store, id, selector))
                && selector
                    .not_selector
                    .as_ref()
                    .is_none_or(|selector| !matches_simple_selector(store, id, selector))
        }
        SimpleSelector::TagAttrExists { tag, name } => {
            element.local_name == *tag && element.attributes.contains_key(name)
        }
        SimpleSelector::TagAttrEquals { tag, name, value } => {
            element.local_name == *tag && element.attributes.get(name) == Some(value)
        }
        SimpleSelector::TagAttrIncludes { tag, name, value } => {
            element.local_name == *tag
                && !value.is_empty()
                && element
                    .attributes
                    .get(name)
                    .is_some_and(|attr| attr.split_ascii_whitespace().any(|token| token == value))
        }
    }
}

fn matches_pseudo_class_selector(
    store: &DocumentStore,
    id: NodeId,
    selector: &PseudoClassSelector,
) -> bool {
    match selector {
        PseudoClassSelector::FirstChild => element_sibling_position(store, id) == Some(1),
        PseudoClassSelector::LastChild => is_last_element_child(store, id),
        PseudoClassSelector::NthChild(pattern) => {
            element_sibling_position(store, id).is_some_and(|position| pattern.matches(position))
        }
    }
}

fn element_sibling_position(store: &DocumentStore, id: NodeId) -> Option<usize> {
    let parent = store.node(id).ok()?.parent?;
    let mut current = store.node(parent).ok()?.first_child;
    let mut position = 0;
    while let Some(current_id) = current {
        let node = store.node(current_id).ok()?;
        if matches!(node.kind, NodeKind::Element(_)) {
            position += 1;
            if current_id == id {
                return Some(position);
            }
        }
        current = node.next_sibling;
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

fn matches_attribute_selector(attributes: &AttributeList, selector: &AttributeSelector) -> bool {
    match selector {
        AttributeSelector::Exists(name) => attributes.contains_key(name),
        AttributeSelector::Equals { name, value } => attributes.get(name) == Some(value),
        AttributeSelector::Includes { name, value } => {
            !value.is_empty()
                && attributes
                    .get(name)
                    .is_some_and(|attr| attr.split_ascii_whitespace().any(|token| token == value))
        }
        AttributeSelector::Prefix { name, value } => attributes
            .get(name)
            .is_some_and(|attr| !value.is_empty() && attr.starts_with(value)),
        AttributeSelector::Suffix { name, value } => attributes
            .get(name)
            .is_some_and(|attr| !value.is_empty() && attr.ends_with(value)),
        AttributeSelector::Substring { name, value } => attributes
            .get(name)
            .is_some_and(|attr| !value.is_empty() && attr.contains(value)),
    }
}

fn parse_selector(selector: &str) -> Result<Vec<SelectorChain>, SelectorError> {
    let selector = selector.trim();
    if selector.is_empty() {
        return Err(SelectorError::Empty);
    }
    let mut groups = Vec::new();
    for group in split_selector_groups(selector)? {
        groups.push(parse_selector_chain(group)?);
    }
    Ok(groups)
}

fn split_selector_groups(selector: &str) -> Result<Vec<&str>, SelectorError> {
    let mut groups = Vec::new();
    let mut start = 0;
    let mut bracket_depth = 0;
    let mut paren_depth = 0;
    for (index, character) in selector.char_indices() {
        match character {
            '[' => bracket_depth += 1,
            ']' => bracket_depth -= 1,
            '(' => paren_depth += 1,
            ')' => paren_depth -= 1,
            ',' if bracket_depth == 0 && paren_depth == 0 => {
                let group = selector[start..index].trim();
                non_empty(group, selector)?;
                groups.push(group);
                start = index + character.len_utf8();
            }
            _ => {}
        }
        if bracket_depth < 0 || paren_depth < 0 {
            return Err(SelectorError::Unsupported(selector.to_string()));
        }
    }

    let group = selector[start..].trim();
    non_empty(group, selector)?;
    groups.push(group);
    Ok(groups)
}

fn parse_selector_chain(selector: &str) -> Result<SelectorChain, SelectorError> {
    let mut steps = Vec::new();
    let mut index = 0;
    let mut combinator = None;

    loop {
        skip_ascii_whitespace(selector, &mut index);
        if index >= selector.len() {
            break;
        }

        let start = index;
        let mut bracket_depth = 0;
        let mut paren_depth = 0;
        while index < selector.len() {
            let character = selector[index..].chars().next().unwrap();
            match character {
                '[' => bracket_depth += 1,
                ']' => bracket_depth -= 1,
                '(' if bracket_depth == 0 => paren_depth += 1,
                ')' if bracket_depth == 0 => paren_depth -= 1,
                '>' | '+' | '~' if bracket_depth == 0 && paren_depth == 0 => break,
                c if c.is_ascii_whitespace() && bracket_depth == 0 && paren_depth == 0 => break,
                _ => {}
            }
            if bracket_depth < 0 || paren_depth < 0 {
                return Err(SelectorError::Unsupported(selector.to_string()));
            }
            index += character.len_utf8();
        }

        let simple = selector[start..index].trim();
        non_empty(simple, selector)?;
        steps.push(SelectorStep {
            combinator,
            selector: parse_simple_selector(simple)?,
        });

        let saw_space = skip_ascii_whitespace(selector, &mut index);
        if index >= selector.len() {
            break;
        }

        let character = selector[index..].chars().next().unwrap();
        combinator = Some(match character {
            '>' => Combinator::Child,
            '+' => Combinator::AdjacentSibling,
            '~' => Combinator::GeneralSibling,
            _ if saw_space => Combinator::Descendant,
            _ => return Err(SelectorError::Unsupported(selector.to_string())),
        });
        if matches!(character, '>' | '+' | '~') {
            index += character.len_utf8();
        }
    }

    if steps.is_empty() {
        return Err(SelectorError::Empty);
    }
    if steps[0].combinator.is_some() {
        return Err(SelectorError::Unsupported(selector.to_string()));
    }
    Ok(steps)
}

fn skip_ascii_whitespace(selector: &str, index: &mut usize) -> bool {
    let mut skipped = false;
    while *index < selector.len() {
        let character = selector[*index..].chars().next().unwrap();
        if !character.is_ascii_whitespace() {
            break;
        }
        skipped = true;
        *index += character.len_utf8();
    }
    skipped
}

fn parse_simple_selector(selector: &str) -> Result<SimpleSelector, SelectorError> {
    let (selector, suffixes) = split_supported_suffixes(selector)?;
    if contains_unbracketed(selector, |character| {
        character == ':' || character == '>' || character == '+' || character.is_whitespace()
    }) {
        return Err(SelectorError::Unsupported(selector.to_string()));
    }
    if let Some(id) = selector.strip_prefix('#') {
        return parse_identifier(id, selector)
            .map(SimpleSelector::Id)
            .map(|selector| apply_selector_suffixes(selector, suffixes));
    }
    if selector == "*" {
        return Ok(apply_selector_suffixes(SimpleSelector::Universal, suffixes));
    }
    if let Some(class_name) = selector.strip_prefix('.') {
        return parse_identifier(class_name, selector)
            .map(SimpleSelector::Class)
            .map(|selector| apply_selector_suffixes(selector, suffixes));
    }
    if let Some(attr) = selector
        .strip_prefix('[')
        .or_else(|| selector.strip_prefix("*["))
        .and_then(|s| s.strip_suffix(']'))
    {
        if !attr.contains("][") {
            return attribute_to_simple_selector(parse_attribute_selector(attr, selector)?)
                .map(|selector| apply_selector_suffixes(selector, suffixes));
        }
    }
    if selector.contains('#') || selector.contains('[') || selector.matches('.').count() > 1 {
        return parse_compound_selector(selector)
            .map(|selector| apply_selector_suffixes(selector, suffixes));
    }
    if let Some((tag, attr)) = selector.split_once('[') {
        let attr = attr
            .strip_suffix(']')
            .ok_or_else(|| SelectorError::Unsupported(selector.to_string()))?;
        non_empty(tag, selector)?;
        let tag = tag.to_ascii_lowercase();
        let parsed = match parse_attribute_selector(attr, selector)? {
            AttributeSelector::Exists(name) => SimpleSelector::TagAttrExists { tag, name },
            AttributeSelector::Equals { name, value } => {
                SimpleSelector::TagAttrEquals { tag, name, value }
            }
            AttributeSelector::Includes { name, value } => {
                SimpleSelector::TagAttrIncludes { tag, name, value }
            }
            selector @ (AttributeSelector::Prefix { .. }
            | AttributeSelector::Suffix { .. }
            | AttributeSelector::Substring { .. }) => SimpleSelector::Compound(CompoundSelector {
                tag: Some(tag),
                id: None,
                classes: Vec::new(),
                attributes: vec![selector],
                pseudos: Vec::new(),
                not_selector: None,
            }),
        };
        return Ok(apply_selector_suffixes(parsed, suffixes));
    }
    if let Some((tag, class_name)) = selector.split_once('.') {
        non_empty(tag, selector)?;
        let class_name = parse_identifier(class_name, selector)?;
        return Ok(apply_selector_suffixes(
            SimpleSelector::TagClass {
                tag: tag.to_ascii_lowercase(),
                class_name,
            },
            suffixes,
        ));
    }

    parse_identifier(selector, selector)
        .map(|tag| SimpleSelector::Tag(tag.to_ascii_lowercase()))
        .map(|selector| apply_selector_suffixes(selector, suffixes))
}

fn contains_unbracketed(selector: &str, predicate: impl Fn(char) -> bool) -> bool {
    let mut bracket_depth = 0;
    let mut characters = selector.chars();
    while let Some(character) = characters.next() {
        match character {
            '\\' if bracket_depth == 0 => {
                characters.next();
            }
            '[' => bracket_depth += 1,
            ']' => bracket_depth -= 1,
            _ if bracket_depth == 0 && predicate(character) => return true,
            _ => {}
        }
    }
    false
}

fn split_supported_suffixes(selector: &str) -> Result<(&str, SelectorSuffixes), SelectorError> {
    let Some(mut index) = find_first_suffix(selector) else {
        return Ok((selector, SelectorSuffixes::default()));
    };
    let base = selector[..index].trim();
    non_empty(base, selector)?;

    let mut suffixes = SelectorSuffixes::default();
    while index < selector.len() {
        if selector[index..].starts_with(":not(") {
            let (inner, next_index) = read_pseudo_function_argument(selector, index, ":not(")?;
            if inner.is_empty() || contains_unbracketed(inner, |character| character == ',') {
                return Err(SelectorError::Unsupported(selector.to_string()));
            }
            if suffixes.not_selector.is_some() {
                return Err(SelectorError::Unsupported(selector.to_string()));
            }
            suffixes.not_selector = Some(Box::new(parse_simple_selector(inner)?));
            index = next_index;
        } else if selector[index..].starts_with(":nth-child(") {
            let (inner, next_index) =
                read_pseudo_function_argument(selector, index, ":nth-child(")?;
            suffixes
                .pseudos
                .push(PseudoClassSelector::NthChild(parse_nth_child_pattern(
                    inner, selector,
                )?));
            index = next_index;
        } else if selector[index..].starts_with(":first-child") {
            index += ":first-child".len();
            suffixes.pseudos.push(PseudoClassSelector::FirstChild);
        } else if selector[index..].starts_with(":last-child") {
            index += ":last-child".len();
            suffixes.pseudos.push(PseudoClassSelector::LastChild);
        } else {
            return Err(SelectorError::Unsupported(selector.to_string()));
        }
    }

    Ok((base, suffixes))
}

fn find_first_suffix(selector: &str) -> Option<usize> {
    let mut bracket_depth = 0;
    let mut index = 0;
    while index < selector.len() {
        let character = selector[index..].chars().next().unwrap();
        match character {
            '\\' if bracket_depth == 0 => {
                index += character.len_utf8();
                if index < selector.len() {
                    index += selector[index..].chars().next().unwrap().len_utf8();
                }
                continue;
            }
            '[' => bracket_depth += 1,
            ']' => bracket_depth -= 1,
            ':' if bracket_depth == 0 => return Some(index),
            _ => {}
        }
        index += character.len_utf8();
    }
    None
}

fn read_pseudo_function_argument<'a>(
    selector: &'a str,
    index: usize,
    prefix: &str,
) -> Result<(&'a str, usize), SelectorError> {
    let start = index + prefix.len();
    let mut depth = 1;
    let mut cursor = start;
    while cursor < selector.len() {
        let character = selector[cursor..].chars().next().unwrap();
        match character {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Ok((
                        selector[start..cursor].trim(),
                        cursor + character.len_utf8(),
                    ));
                }
            }
            _ => {}
        }
        cursor += character.len_utf8();
    }
    Err(SelectorError::Unsupported(selector.to_string()))
}

fn parse_nth_child_pattern(
    value: &str,
    full_selector: &str,
) -> Result<NthChildPattern, SelectorError> {
    let value = value
        .chars()
        .filter(|character| !character.is_ascii_whitespace())
        .collect::<String>()
        .to_ascii_lowercase();
    if value == "odd" {
        return Ok(NthChildPattern { step: 2, offset: 1 });
    }
    if value == "even" {
        return Ok(NthChildPattern { step: 2, offset: 0 });
    }
    if let Some(n_index) = value.find('n') {
        if value[n_index + 1..].contains('n') {
            return Err(SelectorError::Unsupported(full_selector.to_string()));
        }
        let step = match &value[..n_index] {
            "" | "+" => 1,
            "-" => -1,
            step => step
                .parse()
                .map_err(|_| SelectorError::Unsupported(full_selector.to_string()))?,
        };
        let offset = if n_index + 1 == value.len() {
            0
        } else {
            value[n_index + 1..]
                .parse()
                .map_err(|_| SelectorError::Unsupported(full_selector.to_string()))?
        };
        return Ok(NthChildPattern { step, offset });
    }

    let offset = value
        .parse()
        .map_err(|_| SelectorError::Unsupported(full_selector.to_string()))?;
    Ok(NthChildPattern { step: 0, offset })
}

fn apply_selector_suffixes(selector: SimpleSelector, suffixes: SelectorSuffixes) -> SimpleSelector {
    if suffixes.is_empty() {
        return selector;
    }
    match selector {
        SimpleSelector::Compound(mut selector) => {
            if suffixes.not_selector.is_some() {
                selector.not_selector = suffixes.not_selector;
            }
            selector.pseudos.extend(suffixes.pseudos);
            SimpleSelector::Compound(selector)
        }
        SimpleSelector::Universal => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: Vec::new(),
            pseudos: suffixes.pseudos,
            not_selector: suffixes.not_selector,
        }),
        SimpleSelector::Id(id) => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: Some(id),
            classes: Vec::new(),
            attributes: Vec::new(),
            pseudos: suffixes.pseudos,
            not_selector: suffixes.not_selector,
        }),
        SimpleSelector::Class(class_name) => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: vec![class_name],
            attributes: Vec::new(),
            pseudos: suffixes.pseudos,
            not_selector: suffixes.not_selector,
        }),
        SimpleSelector::Tag(tag) => SimpleSelector::Compound(CompoundSelector {
            tag: Some(tag),
            id: None,
            classes: Vec::new(),
            attributes: Vec::new(),
            pseudos: suffixes.pseudos,
            not_selector: suffixes.not_selector,
        }),
        SimpleSelector::AttrExists(name) => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: vec![AttributeSelector::Exists(name)],
            pseudos: suffixes.pseudos,
            not_selector: suffixes.not_selector,
        }),
        SimpleSelector::AttrEquals { name, value } => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: vec![AttributeSelector::Equals { name, value }],
            pseudos: suffixes.pseudos,
            not_selector: suffixes.not_selector,
        }),
        SimpleSelector::AttrIncludes { name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: None,
                id: None,
                classes: Vec::new(),
                attributes: vec![AttributeSelector::Includes { name, value }],
                pseudos: suffixes.pseudos,
                not_selector: suffixes.not_selector,
            })
        }
        SimpleSelector::TagClass { tag, class_name } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: Some(tag),
                id: None,
                classes: vec![class_name],
                attributes: Vec::new(),
                pseudos: suffixes.pseudos,
                not_selector: suffixes.not_selector,
            })
        }
        SimpleSelector::TagAttrExists { tag, name } => SimpleSelector::Compound(CompoundSelector {
            tag: Some(tag),
            id: None,
            classes: Vec::new(),
            attributes: vec![AttributeSelector::Exists(name)],
            pseudos: suffixes.pseudos,
            not_selector: suffixes.not_selector,
        }),
        SimpleSelector::TagAttrEquals { tag, name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: Some(tag),
                id: None,
                classes: Vec::new(),
                attributes: vec![AttributeSelector::Equals { name, value }],
                pseudos: suffixes.pseudos,
                not_selector: suffixes.not_selector,
            })
        }
        SimpleSelector::TagAttrIncludes { tag, name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: Some(tag),
                id: None,
                classes: Vec::new(),
                attributes: vec![AttributeSelector::Includes { name, value }],
                pseudos: suffixes.pseudos,
                not_selector: suffixes.not_selector,
            })
        }
    }
}

fn parse_compound_selector(selector: &str) -> Result<SimpleSelector, SelectorError> {
    let mut index = 0;
    let mut tag = None;
    let mut id = None;
    let mut classes = Vec::new();
    let mut attributes = Vec::new();

    if selector.starts_with('*') {
        index += 1;
    } else if let Some((name, next_index)) = read_name(selector, index) {
        tag = Some(name.to_ascii_lowercase());
        index = next_index;
    }

    while index < selector.len() {
        let character = selector[index..].chars().next().unwrap();
        match character {
            '#' => {
                index += character.len_utf8();
                let (name, next_index) = read_name(selector, index)
                    .ok_or_else(|| SelectorError::Unsupported(selector.to_string()))?;
                if id.replace(name).is_some() {
                    return Err(SelectorError::Unsupported(selector.to_string()));
                }
                index = next_index;
            }
            '.' => {
                index += character.len_utf8();
                let (name, next_index) = read_name(selector, index)
                    .ok_or_else(|| SelectorError::Unsupported(selector.to_string()))?;
                classes.push(name);
                index = next_index;
            }
            '[' => {
                let end = selector[index + character.len_utf8()..]
                    .find(']')
                    .map(|relative| index + character.len_utf8() + relative)
                    .ok_or_else(|| SelectorError::Unsupported(selector.to_string()))?;
                attributes.push(parse_attribute_selector(
                    &selector[index + character.len_utf8()..end],
                    selector,
                )?);
                index = end + 1;
            }
            _ => return Err(SelectorError::Unsupported(selector.to_string())),
        }
    }

    if tag.is_none() && id.is_none() && classes.is_empty() && attributes.is_empty() {
        return Err(SelectorError::Unsupported(selector.to_string()));
    }

    Ok(SimpleSelector::Compound(CompoundSelector {
        tag,
        id,
        classes,
        attributes,
        pseudos: Vec::new(),
        not_selector: None,
    }))
}

fn read_name(selector: &str, index: usize) -> Option<(String, usize)> {
    let mut end = index;
    let mut name = String::new();
    while end < selector.len() {
        let character = selector[end..].chars().next().unwrap();
        if character == '\\' {
            end += character.len_utf8();
            if end >= selector.len() {
                return None;
            }
            let escaped = selector[end..].chars().next().unwrap();
            name.push(escaped);
            end += escaped.len_utf8();
            continue;
        }
        if matches!(character, '#' | '.' | '[' | ']') {
            break;
        }
        name.push(character);
        end += character.len_utf8();
    }
    (!name.is_empty()).then_some((name, end))
}

fn parse_identifier(value: &str, full_selector: &str) -> Result<String, SelectorError> {
    non_empty(value, full_selector)?;
    Ok(unescape_identifier(value))
}

fn unescape_identifier(value: &str) -> String {
    let mut result = String::new();
    let mut characters = value.chars();
    while let Some(character) = characters.next() {
        if character == '\\' {
            if let Some(escaped) = characters.next() {
                result.push(escaped);
            }
        } else {
            result.push(character);
        }
    }
    result
}

fn parse_attribute_selector(
    attr: &str,
    full_selector: &str,
) -> Result<AttributeSelector, SelectorError> {
    if attr.is_empty() {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }
    if let Some((name, value)) = attr.split_once("^=") {
        return attr_with_value(name, value, full_selector, |name, value| {
            AttributeSelector::Prefix { name, value }
        });
    }
    if let Some((name, value)) = attr.split_once("$=") {
        return attr_with_value(name, value, full_selector, |name, value| {
            AttributeSelector::Suffix { name, value }
        });
    }
    if let Some((name, value)) = attr.split_once("*=") {
        return attr_with_value(name, value, full_selector, |name, value| {
            AttributeSelector::Substring { name, value }
        });
    }
    if let Some((name, value)) = attr.split_once("~=") {
        return attr_with_value(name, value, full_selector, |name, value| {
            AttributeSelector::Includes { name, value }
        });
    }
    if let Some((name, value)) = attr.split_once('=') {
        return attr_with_value(name, value, full_selector, |name, value| {
            AttributeSelector::Equals { name, value }
        });
    }
    Ok(AttributeSelector::Exists(attr.to_ascii_lowercase()))
}

fn attr_with_value(
    name: &str,
    value: &str,
    full_selector: &str,
    build: impl FnOnce(String, String) -> AttributeSelector,
) -> Result<AttributeSelector, SelectorError> {
    let name = name.trim();
    non_empty(name, full_selector)?;
    Ok(build(
        name.to_ascii_lowercase(),
        parse_attribute_value(value, full_selector)?,
    ))
}

fn parse_attribute_value(value: &str, full_selector: &str) -> Result<String, SelectorError> {
    let value = value.trim();
    if value.is_empty() {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }

    let Some(quote) = value
        .chars()
        .next()
        .filter(|character| matches!(character, '"' | '\''))
    else {
        return Ok(unescape_identifier(value));
    };

    if value.len() < quote.len_utf8() * 2 || !value.ends_with(quote) {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }

    Ok(unescape_identifier(
        &value[quote.len_utf8()..value.len() - quote.len_utf8()],
    ))
}

fn attribute_to_simple_selector(
    selector: AttributeSelector,
) -> Result<SimpleSelector, SelectorError> {
    Ok(match selector {
        AttributeSelector::Exists(name) => SimpleSelector::AttrExists(name),
        AttributeSelector::Equals { name, value } => SimpleSelector::AttrEquals { name, value },
        AttributeSelector::Includes { name, value } => SimpleSelector::AttrIncludes { name, value },
        AttributeSelector::Prefix { name, value } => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: vec![AttributeSelector::Prefix { name, value }],
            pseudos: Vec::new(),
            not_selector: None,
        }),
        AttributeSelector::Suffix { name, value } => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: vec![AttributeSelector::Suffix { name, value }],
            pseudos: Vec::new(),
            not_selector: None,
        }),
        AttributeSelector::Substring { name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: None,
                id: None,
                classes: Vec::new(),
                attributes: vec![AttributeSelector::Substring { name, value }],
                pseudos: Vec::new(),
                not_selector: None,
            })
        }
    })
}

fn non_empty<'a>(value: &'a str, full_selector: &str) -> Result<&'a str, SelectorError> {
    if value.is_empty() {
        Err(SelectorError::Unsupported(full_selector.to_string()))
    } else {
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::{closest, matches_selector, query_selector, query_selector_all, SelectorError};
    use crate::parse_html_document;

    #[test]
    fn matches_id_class_tag_and_attribute_fast_paths() {
        let store = parse_html_document(
            "<main><button id=save class='primary action' data-kind=submit>Save</button></main>",
        )
        .unwrap();
        let body = store.body();
        let button = query_selector(&store, body, "#save").unwrap().unwrap();

        assert_eq!(
            query_selector(&store, body, ".primary").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "button").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "button.action").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "[data-kind]").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "[data-kind=submit]").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "*[class~=primary]").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "button[data-kind=submit]").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "button#save").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "button.primary.action").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "button.primary[data-kind=submit]").unwrap(),
            Some(button)
        );
        let main = query_selector(&store, body, "main").unwrap().unwrap();
        assert_eq!(query_selector(&store, main, "*").unwrap(), Some(button));
    }

    #[test]
    fn matches_selector_and_closest_reuse_parsed_selector_chains() {
        let store = parse_html_document(
            "<main class=shell><section data-kind=panel><button id=save class='primary action'>Save</button></section></main>",
        )
        .unwrap();
        let body = store.body();
        let main = query_selector(&store, body, "main").unwrap().unwrap();
        let section = query_selector(&store, body, "section").unwrap().unwrap();
        let button = query_selector(&store, body, "#save").unwrap().unwrap();

        assert!(matches_selector(&store, button, "main > section button.primary").unwrap());
        assert!(matches_selector(&store, button, "a, button.action").unwrap());
        assert!(!matches_selector(&store, section, "button.primary").unwrap());
        assert_eq!(
            closest(&store, button, "[data-kind=panel], main").unwrap(),
            Some(section)
        );
        assert_eq!(closest(&store, button, ".shell").unwrap(), Some(main));
        assert_eq!(closest(&store, button, "aside").unwrap(), None);
    }

    #[test]
    fn matches_escaped_identifier_selectors() {
        let store = parse_html_document(
            "<main><button id='v-0:1' class='size:4'>Save</button><label for='v-0:1'>Save</label></main>",
        )
        .unwrap();
        let body = store.body();
        let button = query_selector(&store, body, "#v-0\\:1").unwrap().unwrap();

        assert_eq!(store.node_name(button).unwrap(), "BUTTON");
        assert_eq!(
            query_selector(&store, body, ".size\\:4").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "button#v-0\\:1").unwrap(),
            Some(button)
        );
        assert_eq!(
            query_selector(&store, body, "label[for=\"v-0\\:1\"]")
                .unwrap()
                .map(|id| store.node_name(id).unwrap()),
            Some("LABEL".to_string())
        );
        assert_eq!(
            query_selector(
                &store,
                body,
                "[aria-controls~=\"popup\"][role~=\"combobox\"]:not(select)"
            )
            .unwrap(),
            None
        );
    }

    #[test]
    fn matches_trailing_not_tag_selectors() {
        let store = parse_html_document(
            "<main><button id='trigger' role='combobox' aria-controls='popup list'></button><select id='native' role='combobox' aria-controls='popup'></select><div id='popup' role='listbox'></div></main>",
        )
        .unwrap();
        let body = store.body();
        let trigger = query_selector(&store, body, "#trigger").unwrap().unwrap();

        assert_eq!(
            query_selector(
                &store,
                body,
                "[aria-controls~=\"popup\"][role~=\"combobox\"]:not(select)"
            )
            .unwrap(),
            Some(trigger)
        );
    }

    #[test]
    fn matches_trailing_not_compound_selectors() {
        let store = parse_html_document(
            "<head><style data-emotion='css'></style><style data-emotion='css' data-s=''></style></head><body><div class='item blocked'></div><div class='item'></div></body>",
        )
        .unwrap();
        let head = store.head();
        let body = store.body();
        let style = query_selector(&store, head, "style[data-emotion]:not([data-s])")
            .unwrap()
            .unwrap();
        let item = query_selector(&store, body, ".item:not(.blocked)")
            .unwrap()
            .unwrap();

        assert_eq!(store.node_name(style).unwrap(), "STYLE");
        assert_eq!(store.node_name(item).unwrap(), "DIV");
        assert_eq!(
            store.get_attribute(item, "class").unwrap().as_deref(),
            Some("item")
        );
    }

    #[test]
    fn matches_attribute_operators() {
        let store = parse_html_document(
            "<main><a id=target class='item primary' href='https://example.test/page' data-id='row-42' title='Open details'></a><a id=other href='/local'></a></main>",
        )
        .unwrap();
        let body = store.body();
        let target = query_selector(&store, body, "#target").unwrap().unwrap();

        assert_eq!(
            query_selector(&store, body, "[href^='https://']").unwrap(),
            Some(target)
        );
        assert_eq!(
            query_selector(&store, body, "a[href$='/page']").unwrap(),
            Some(target)
        );
        assert_eq!(
            query_selector(&store, body, "a[title*=details]").unwrap(),
            Some(target)
        );
        assert_eq!(
            query_selector(&store, body, "a.item[data-id^=row]").unwrap(),
            Some(target)
        );
        assert_eq!(
            query_selector(&store, body, "a.item[href*='example.test']").unwrap(),
            Some(target)
        );
    }

    #[test]
    fn matches_quoted_empty_attribute_values() {
        let store = parse_html_document(
            "<main><div id=target data-v-app=''></div><div id=other data-v-app='mounted'></div></main>",
        )
        .unwrap();
        let body = store.body();
        let target = query_selector(&store, body, "#target").unwrap().unwrap();

        assert_eq!(
            query_selector(&store, body, "div[data-v-app=\"\"]").unwrap(),
            Some(target)
        );
        assert_eq!(
            query_selector(&store, body, "[data-v-app='']").unwrap(),
            Some(target)
        );
        assert_eq!(
            query_selector(&store, body, "div[data-v-app^=\"\"]").unwrap(),
            None
        );
        assert!(matches!(
            query_selector(&store, body, "div[data-v-app=]"),
            Err(SelectorError::Unsupported(_))
        ));
    }

    #[test]
    fn matches_child_position_pseudo_classes() {
        let store = parse_html_document(
            "<ul><li id=one></li><template></template><li id=two></li><li id=three></li></ul>",
        )
        .unwrap();
        let body = store.body();
        let one = query_selector(&store, body, "#one").unwrap().unwrap();
        let two = query_selector(&store, body, "#two").unwrap().unwrap();
        let three = query_selector(&store, body, "#three").unwrap().unwrap();

        assert_eq!(
            query_selector(&store, body, "li:nth-child(1)").unwrap(),
            Some(one)
        );
        assert_eq!(
            query_selector(&store, body, "li:nth-child(3)").unwrap(),
            Some(two)
        );
        assert_eq!(
            query_selector(&store, body, "li:nth-child(even)").unwrap(),
            Some(three)
        );
        assert_eq!(
            query_selector(&store, body, "li:first-child").unwrap(),
            Some(one)
        );
        assert_eq!(
            query_selector(&store, body, "li:last-child").unwrap(),
            Some(three)
        );
    }

    #[test]
    fn returns_results_in_tree_order() {
        let store =
            parse_html_document("<ul><li class=item>1</li><li><span class=item>2</span></li></ul>")
                .unwrap();

        let matches = query_selector_all(&store, store.body(), ".item").unwrap();

        assert_eq!(matches.len(), 2);
        assert_eq!(store.node_name(matches[0]).unwrap(), "LI");
        assert_eq!(store.node_name(matches[1]).unwrap(), "SPAN");
    }

    #[test]
    fn indexed_fast_paths_are_scoped_to_the_query_root() {
        let store = parse_html_document(
            "<main><section id=inside class=item></section></main><aside class=item></aside>",
        )
        .unwrap();
        let main = query_selector(&store, store.body(), "main")
            .unwrap()
            .unwrap();
        let matches = query_selector_all(&store, main, ".item").unwrap();

        assert_eq!(matches.len(), 1);
        assert_eq!(
            store.get_attribute(matches[0], "id").unwrap().as_deref(),
            Some("inside")
        );
    }

    #[test]
    fn matches_combinators_and_selector_groups() {
        let store = parse_html_document(
            "<main><section><p id=first class=item></p><span></span><p id=second class=item></p><em id=third></em></section><aside id=side></aside></main>",
        )
        .unwrap();
        let body = store.body();

        let first = query_selector(&store, body, "#first").unwrap().unwrap();
        let second = query_selector(&store, body, "#second").unwrap().unwrap();
        let third = query_selector(&store, body, "#third").unwrap().unwrap();
        let side = query_selector(&store, body, "#side").unwrap().unwrap();

        assert_eq!(
            query_selector_all(&store, body, "section .item").unwrap(),
            vec![first, second]
        );
        assert_eq!(
            query_selector_all(&store, body, "main > aside").unwrap(),
            vec![side]
        );
        assert_eq!(
            query_selector_all(&store, body, "span + p").unwrap(),
            vec![second]
        );
        assert_eq!(
            query_selector_all(&store, body, "p ~ em").unwrap(),
            vec![third]
        );
        assert_eq!(
            query_selector_all(&store, body, "#side, #first").unwrap(),
            vec![first, side]
        );
    }

    #[test]
    fn rejects_unsupported_pseudo_selectors() {
        let store = parse_html_document("<div><span></span></div>").unwrap();

        assert!(matches!(
            query_selector(&store, store.body(), "div:hover"),
            Err(SelectorError::Unsupported(_))
        ));
    }
}
