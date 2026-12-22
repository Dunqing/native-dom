use super::servo::{Impl, PseudoClass};
use super::*;
use selectors::attr::{AttrSelectorOperator, ParsedCaseSensitivity};
use selectors::parser::{Combinator as ServoCombinator, Component, RelativeSelector, Selector};

/// The deepest nesting of functional pseudo-classes (`:not(:is(...))`) a selector may
/// have. The parser, the matchers and the parsed tree's drop recurse once per level,
/// so thousands of levels overflow the native stack (a worker's sooner). Chromium has no
/// limit; past this one the selector is a SyntaxError, which only generated inputs reach.
const MAX_SELECTOR_NESTING: usize = 256;

/// Parses a selector list for the DOM selector APIs.
///
/// Servo's parser is the only one: it decides what is valid, as Chromium does. The
/// parsed list is then translated into the indexed chains when every part of it is one
/// the hand matcher handles (type, id, class, attributes without flags, `:not()`,
/// `:is()` and `:where()` of compounds, `:has()` of one relative compound, `:root`,
/// `:scope`, `:disabled` and the four combinators), which match without building a
/// Servo matching context. Anything else keeps Servo's matcher. See
/// docs/design/selector-engine.md.
pub fn parse_selector_list(selector: &str) -> Result<ParsedSelector, SelectorError> {
    if selector
        .trim_matches(|character: char| character.is_ascii_whitespace())
        .is_empty()
    {
        return Err(SelectorError::Empty);
    }
    if selector_nesting_exceeds(selector, MAX_SELECTOR_NESTING) {
        return Err(SelectorError::Unsupported(selector.to_owned()));
    }
    let parsed = servo::Selector::parse(selector)
        .ok_or_else(|| SelectorError::Unsupported(selector.to_owned()))?;
    let mixed_case_type = parsed.has_mixed_case_type();
    Ok(ParsedSelector(
        match translate_list(parsed.list().slice()) {
            Some(chains) => {
                // Dropping the Servo list here keeps a cached selector small; quirks-mode
                // documents parse it again on first use.
                SelectorEngine::Indexed(
                    chains,
                    ServoFallback::for_selector(selector, mixed_case_type),
                )
            }
            None => SelectorEngine::Servo(parsed),
        },
    ))
}

/// Whether `selector` opens more than `limit` parentheses inside each other, outside
/// strings and escapes.
fn selector_nesting_exceeds(selector: &str, limit: usize) -> bool {
    let bytes = selector.as_bytes();
    if bytes.iter().filter(|&&byte| byte == b'(').count() <= limit {
        return false;
    }
    let (mut depth, mut index, mut quote) = (0usize, 0, None);
    while index < bytes.len() {
        match (bytes[index], quote) {
            (b'\\', _) => index += 1,
            (byte, Some(open)) if byte == open => quote = None,
            (_, Some(_)) => {}
            (byte @ (b'"' | b'\''), None) => quote = Some(byte),
            (b'(', None) => {
                depth += 1;
                if depth > limit {
                    return true;
                }
            }
            (b')', None) => depth = depth.saturating_sub(1),
            _ => {}
        }
        index += 1;
    }
    false
}

/// Where a compound sits, which limits what the hand matcher can take from it.
#[derive(Clone, Copy, PartialEq)]
enum Nesting {
    /// In the selector itself, or in a `:not()` or `:is()` of it.
    Outside,
    /// In the argument of `:has()`, where `:scope` is the query's scoping root rather
    /// than the anchor; the hand matcher only knows the anchor, so leave it to Servo.
    InHas,
}

fn translate_list(list: &[Selector<Impl>]) -> Option<Vec<SelectorChain>> {
    list.iter().map(translate_chain).collect()
}

fn translate_chain(selector: &Selector<Impl>) -> Option<SelectorChain> {
    let mut steps = Vec::new();
    let mut compound = Vec::new();
    let mut combinator = None;
    for component in selector.iter_raw_parse_order_from(0) {
        if let Component::Combinator(next) = component {
            steps.push(SelectorStep {
                combinator,
                selector: translate_compound(&compound, Nesting::Outside)?,
            });
            compound.clear();
            combinator = Some(translate_combinator(*next)?);
        } else {
            compound.push(component);
        }
    }
    steps.push(SelectorStep {
        combinator,
        selector: translate_compound(&compound, Nesting::Outside)?,
    });
    Some(steps)
}

fn translate_combinator(combinator: ServoCombinator) -> Option<Combinator> {
    Some(match combinator {
        ServoCombinator::Descendant => Combinator::Descendant,
        ServoCombinator::Child => Combinator::Child,
        ServoCombinator::NextSibling => Combinator::AdjacentSibling,
        ServoCombinator::LaterSibling => Combinator::GeneralSibling,
        ServoCombinator::PseudoElement
        | ServoCombinator::SlotAssignment
        | ServoCombinator::Part => return None,
    })
}

/// A selector of one compound, as in `:not(a.b)`; None when it has a combinator.
fn translate_single_compound(
    selector: &Selector<Impl>,
    nesting: Nesting,
) -> Option<SimpleSelector> {
    let compound = selector.iter_raw_parse_order_from(0).collect::<Vec<_>>();
    if compound
        .iter()
        .any(|component| matches!(component, Component::Combinator(_)))
    {
        return None;
    }
    translate_compound(&compound, nesting)
}

fn translate_compound(components: &[&Component<Impl>], nesting: Nesting) -> Option<SimpleSelector> {
    let mut compound = CompoundSelector::default();
    for component in components {
        match component {
            Component::ExplicitUniversalType | Component::ExplicitAnyNamespace => {}
            // The lowercased name; a name written with uppercase letters matches with
            // Servo outside HTML documents (`ServoFallback`).
            Component::LocalName(name) if compound.tag.is_none() => {
                compound.tag = Some(name.lower_name.0.clone());
            }
            Component::ID(id) if compound.id.is_none() => compound.id = Some(id.0.clone()),
            Component::Class(class) => compound.classes.push(class.0.clone()),
            Component::AttributeInNoNamespaceExists {
                local_name,
                local_name_lower,
            } if local_name == local_name_lower => compound
                .attributes
                .push(AttributeSelector::Exists(local_name.0.clone())),
            Component::AttributeInNoNamespace {
                local_name,
                operator,
                value,
                case_sensitivity,
            } => {
                let html_ascii_insensitive = match case_sensitivity {
                    ParsedCaseSensitivity::CaseSensitive => false,
                    ParsedCaseSensitivity::AsciiCaseInsensitiveIfInHtmlElementInHtmlDocument => {
                        true
                    }
                    ParsedCaseSensitivity::ExplicitCaseSensitive
                    | ParsedCaseSensitivity::AsciiCaseInsensitive => return None,
                };
                let name = AttrName {
                    local: local_name.0.clone(),
                    html_ascii_insensitive,
                };
                let value = value.0.clone();
                compound.attributes.push(match operator {
                    AttrSelectorOperator::Equal => AttributeSelector::Equals { name, value },
                    AttrSelectorOperator::Includes => AttributeSelector::Includes { name, value },
                    AttrSelectorOperator::DashMatch => AttributeSelector::DashMatch { name, value },
                    AttrSelectorOperator::Prefix => AttributeSelector::Prefix { name, value },
                    AttrSelectorOperator::Substring => AttributeSelector::Substring { name, value },
                    AttrSelectorOperator::Suffix => AttributeSelector::Suffix { name, value },
                });
            }
            Component::Negation(list) => {
                for selector in list.slice() {
                    compound
                        .not_selectors
                        .push(translate_single_compound(selector, nesting)?);
                }
            }
            // Each `:is()` is one group of alternatives; every group must match.
            Component::Is(list) | Component::Where(list) => {
                let group = list
                    .slice()
                    .iter()
                    .map(|selector| translate_single_compound(selector, nesting))
                    .collect::<Option<Vec<_>>>()?;
                compound.any_groups.push(group);
            }
            Component::Has(relatives) if nesting == Nesting::Outside => {
                let relatives = relatives
                    .iter()
                    .map(translate_relative)
                    .collect::<Option<Vec<_>>>()?;
                compound
                    .pseudos
                    .push(PseudoClassSelector::Has(relatives.into_boxed_slice()));
            }
            Component::Root => compound.pseudos.push(PseudoClassSelector::Root),
            Component::Scope if nesting == Nesting::Outside => {
                compound.pseudos.push(PseudoClassSelector::Scope)
            }
            Component::NonTSPseudoClass(PseudoClass::Disabled) => {
                compound.pseudos.push(PseudoClassSelector::Disabled)
            }
            _ => return None,
        }
    }
    Some(compound.into_simple_selector())
}

/// One relative selector of `:has()`: a combinator and one compound, as in
/// `:has(> .a)`. Longer ones (`:has(.a .b)`) are left to Servo.
fn translate_relative(relative: &RelativeSelector<Impl>) -> Option<RelativeStep> {
    let mut components = relative.selector.iter_raw_parse_order_from(0);
    if !matches!(components.next(), Some(Component::RelativeSelectorAnchor)) {
        return None;
    }
    let Some(Component::Combinator(combinator)) = components.next() else {
        return None;
    };
    let compound = components.collect::<Vec<_>>();
    if compound
        .iter()
        .any(|component| matches!(component, Component::Combinator(_)))
    {
        return None;
    }
    Some(RelativeStep {
        combinator: translate_combinator(*combinator)?,
        selector: translate_compound(&compound, Nesting::InHas)?,
    })
}

impl CompoundSelector {
    /// The narrowest [`SimpleSelector`] for this compound, so that the common shapes
    /// (`#id`, `.class`, `tag.class`, `[attr=value]`) match without the general walk.
    fn into_simple_selector(self) -> SimpleSelector {
        if !self.pseudos.is_empty() || !self.not_selectors.is_empty() || !self.any_groups.is_empty()
        {
            return SimpleSelector::Compound(self);
        }
        let Self {
            tag,
            id,
            mut classes,
            mut attributes,
            ..
        } = self;
        match (tag, id, classes.len(), attributes.len()) {
            (None, None, 0, 0) => SimpleSelector::Universal,
            (None, Some(id), 0, 0) => SimpleSelector::Id(id),
            (None, None, 1, 0) => SimpleSelector::Class(classes.pop().unwrap()),
            (Some(tag), None, 0, 0) => SimpleSelector::Tag(tag),
            (Some(tag), None, 1, 0) => SimpleSelector::TagClass {
                tag,
                class_name: classes.pop().unwrap(),
            },
            (tag, None, 0, 1) => {
                let attribute = attributes.pop().unwrap();
                match (tag, attribute) {
                    (None, AttributeSelector::Exists(name)) => SimpleSelector::AttrExists(name),
                    (None, AttributeSelector::Equals { name, value }) => {
                        SimpleSelector::AttrEquals { name, value }
                    }
                    (None, AttributeSelector::Includes { name, value }) => {
                        SimpleSelector::AttrIncludes { name, value }
                    }
                    (Some(tag), AttributeSelector::Exists(name)) => {
                        SimpleSelector::TagAttrExists { tag, name }
                    }
                    (Some(tag), AttributeSelector::Equals { name, value }) => {
                        SimpleSelector::TagAttrEquals { tag, name, value }
                    }
                    (Some(tag), AttributeSelector::Includes { name, value }) => {
                        SimpleSelector::TagAttrIncludes { tag, name, value }
                    }
                    (tag, attribute) => SimpleSelector::Compound(CompoundSelector {
                        tag,
                        attributes: vec![attribute],
                        ..CompoundSelector::default()
                    }),
                }
            }
            (tag, id, _, _) => SimpleSelector::Compound(CompoundSelector {
                tag,
                id,
                classes,
                attributes,
                ..CompoundSelector::default()
            }),
        }
    }
}
