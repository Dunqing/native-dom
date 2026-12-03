use super::*;

/// The deepest nesting of functional pseudo-classes (`:not(:is(...))`) a selector may
/// have. Both parsers, the matchers and the parsed tree's drop recurse once per level,
/// so thousands of levels overflow the native stack (a worker's sooner). Chromium has no
/// limit; past this one the selector is a SyntaxError, which only generated inputs reach.
const MAX_SELECTOR_NESTING: usize = 256;

pub fn parse_selector_list(selector: &str) -> Result<ParsedSelector, SelectorError> {
    if selector_nesting_exceeds(selector, MAX_SELECTOR_NESTING) {
        return Err(SelectorError::Unsupported(selector.to_owned()));
    }
    // The legacy representation can't carry attribute flags or name case.
    if selector.contains('[') && servo::requires_servo_attributes(selector) {
        return servo::Selector::parse(selector)
            .map(|parsed| ParsedSelector(SelectorEngine::Servo(parsed)))
            .ok_or_else(|| SelectorError::Unsupported(selector.to_owned()));
    }
    // Keep the cheap compiled path for the selectors it handles well. Route
    // structural tests with positional caches to Servo, which evaluates
    // them at the right point in the selector tree.
    if prefers_servo(selector) {
        if let Some(parsed) = servo::Selector::parse(selector) {
            return Ok(ParsedSelector(SelectorEngine::Servo(parsed)));
        }
    }
    match parse_selector(selector) {
        Ok(chains) => Ok(ParsedSelector(SelectorEngine::Indexed(
            chains,
            QuirksFallback::for_selector(selector),
        ))),
        Err(error) => servo::Selector::parse(selector)
            .map(|parsed| ParsedSelector(SelectorEngine::Servo(parsed)))
            .ok_or(error),
    }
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

fn prefers_servo(selector: &str) -> bool {
    [
        ":nth-",
        ":first-child",
        ":last-child",
        ":only-child",
        ":first-of-type",
        ":last-of-type",
        ":only-of-type",
        ":empty",
        ":any-link",
        ":checked",
        ":focus",
        ":hover",
        ":active",
        ":visited",
        ":defined",
    ]
    .iter()
    .any(|part| selector.contains(part))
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
    if selector.is_empty() {
        return Ok(apply_selector_suffixes(SimpleSelector::Universal, suffixes));
    }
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
    if selector.contains('#') || selector.contains('[') || selector.matches('.').count() > 1 {
        return parse_compound_selector(selector)
            .map(|selector| apply_selector_suffixes(selector, suffixes));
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
            selector @ (AttributeSelector::DashMatch { .. }
            | AttributeSelector::Prefix { .. }
            | AttributeSelector::Suffix { .. }
            | AttributeSelector::Substring { .. }) => SimpleSelector::Compound(CompoundSelector {
                tag: Some(tag),
                id: None,
                classes: Vec::new(),
                attributes: vec![selector],
                pseudos: Vec::new(),
                not_selectors: Vec::new(),
                any_selectors: Vec::new(),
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

    let mut suffixes = SelectorSuffixes::default();
    while index < selector.len() {
        if selector[index..].starts_with(":not(") {
            let (inner, next_index) = read_pseudo_function_argument(selector, index, ":not(")?;
            suffixes
                .not_selectors
                .extend(parse_simple_selector_group(inner, selector)?);
            index = next_index;
        } else if selector[index..].starts_with('[') {
            let end = find_attribute_selector_end(selector, index + 1)
                .ok_or_else(|| SelectorError::Unsupported(selector.to_string()))?;
            suffixes.attributes.push(parse_attribute_selector(
                &selector[index + 1..end],
                selector,
            )?);
            index = end + 1;
        } else if selector[index..].starts_with(":is(") {
            let (inner, next_index) = read_pseudo_function_argument(selector, index, ":is(")?;
            suffixes
                .any_selectors
                .extend(parse_simple_selector_group(inner, selector)?);
            index = next_index;
        } else if selector[index..].starts_with(":where(") {
            let (inner, next_index) = read_pseudo_function_argument(selector, index, ":where(")?;
            suffixes
                .any_selectors
                .extend(parse_simple_selector_group(inner, selector)?);
            index = next_index;
        } else if selector[index..].starts_with(":has(") {
            let (inner, next_index) = read_pseudo_function_argument(selector, index, ":has(")?;
            suffixes.pseudos.push(parse_has_selector(inner, selector)?);
            index = next_index;
        } else if selector[index..].starts_with(":nth-child(") {
            let (inner, next_index) =
                read_pseudo_function_argument(selector, index, ":nth-child(")?;
            suffixes
                .pseudos
                .push(PseudoClassSelector::NthChild(parse_nth_child_selector(
                    inner, selector,
                )?));
            index = next_index;
        } else if selector[index..].starts_with(":nth-last-child(") {
            let (inner, next_index) =
                read_pseudo_function_argument(selector, index, ":nth-last-child(")?;
            suffixes
                .pseudos
                .push(PseudoClassSelector::NthLastChild(parse_nth_child_selector(
                    inner, selector,
                )?));
            index = next_index;
        } else if selector[index..].starts_with(":nth-of-type(") {
            let (inner, next_index) =
                read_pseudo_function_argument(selector, index, ":nth-of-type(")?;
            suffixes
                .pseudos
                .push(PseudoClassSelector::NthOfType(parse_nth_child_pattern(
                    inner, selector,
                )?));
            index = next_index;
        } else if selector[index..].starts_with(":nth-last-of-type(") {
            let (inner, next_index) =
                read_pseudo_function_argument(selector, index, ":nth-last-of-type(")?;
            suffixes
                .pseudos
                .push(PseudoClassSelector::NthLastOfType(parse_nth_child_pattern(
                    inner, selector,
                )?));
            index = next_index;
        } else if selector[index..].starts_with(":first-child") {
            index += ":first-child".len();
            suffixes.pseudos.push(PseudoClassSelector::FirstChild);
        } else if selector[index..].starts_with(":last-child") {
            index += ":last-child".len();
            suffixes.pseudos.push(PseudoClassSelector::LastChild);
        } else if selector[index..].starts_with(":only-child") {
            index += ":only-child".len();
            suffixes.pseudos.push(PseudoClassSelector::OnlyChild);
        } else if selector[index..].starts_with(":first-of-type") {
            index += ":first-of-type".len();
            suffixes.pseudos.push(PseudoClassSelector::FirstOfType);
        } else if selector[index..].starts_with(":last-of-type") {
            index += ":last-of-type".len();
            suffixes.pseudos.push(PseudoClassSelector::LastOfType);
        } else if selector[index..].starts_with(":only-of-type") {
            index += ":only-of-type".len();
            suffixes.pseudos.push(PseudoClassSelector::OnlyOfType);
        } else if selector[index..].starts_with(":disabled") {
            index += ":disabled".len();
            suffixes.pseudos.push(PseudoClassSelector::Disabled);
        } else if selector[index..].starts_with(":root") {
            index += ":root".len();
            suffixes.pseudos.push(PseudoClassSelector::Root);
        } else if selector[index..].starts_with(":scope") {
            index += ":scope".len();
            suffixes.pseudos.push(PseudoClassSelector::Scope);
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

fn parse_simple_selector_group(
    selector_group: &str,
    full_selector: &str,
) -> Result<Vec<SimpleSelector>, SelectorError> {
    if selector_group.is_empty() {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }
    split_selector_groups(selector_group)?
        .into_iter()
        .map(parse_simple_selector)
        .collect()
}

fn parse_has_selector(
    inner: &str,
    full_selector: &str,
) -> Result<PseudoClassSelector, SelectorError> {
    let inner = inner.trim();
    // :has() may not nest. Servo rejects it, or drops it inside a forgiving :is().
    if inner.is_empty() || servo::contains_has(inner) {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }
    if let Some(relative_selector) = inner.strip_prefix('+') {
        return Ok(PseudoClassSelector::HasRelative {
            combinator: Combinator::AdjacentSibling,
            selector: Box::new(parse_simple_selector(relative_selector.trim())?),
        });
    }
    if let Some(relative_selector) = inner.strip_prefix('~') {
        return Ok(PseudoClassSelector::HasRelative {
            combinator: Combinator::GeneralSibling,
            selector: Box::new(parse_simple_selector(relative_selector.trim())?),
        });
    }
    if inner.starts_with('>') {
        return parse_selector_list(&format!(":scope {inner}"))
            .map(PseudoClassSelector::Has)
            .map_err(|_| SelectorError::Unsupported(full_selector.to_string()));
    }
    parse_selector_list(inner)
        .map(PseudoClassSelector::Has)
        .map_err(|_| SelectorError::Unsupported(full_selector.to_string()))
}

fn parse_nth_child_selector(
    value: &str,
    full_selector: &str,
) -> Result<NthChildSelector, SelectorError> {
    let (pattern, of_selector) = split_nth_child_of_selector(value);
    Ok(NthChildSelector {
        pattern: parse_nth_child_pattern(pattern, full_selector)?,
        of_selector: of_selector
            .map(parse_simple_selector)
            .transpose()
            .map_err(|_| SelectorError::Unsupported(full_selector.to_string()))?
            .map(Box::new),
    })
}

fn split_nth_child_of_selector(value: &str) -> (&str, Option<&str>) {
    let lower = value.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut index = 0;
    while let Some(relative) = lower[index..].find("of") {
        let of_index = index + relative;
        let before = of_index.checked_sub(1).and_then(|i| bytes.get(i)).copied();
        let after = bytes.get(of_index + 2).copied();
        if before.is_some_and(|byte| byte.is_ascii_whitespace())
            && after.is_some_and(|byte| byte.is_ascii_whitespace())
        {
            return (
                value[..of_index].trim(),
                Some(value[of_index + 2..].trim()).filter(|selector| !selector.is_empty()),
            );
        }
        index = of_index + 2;
    }
    (value, None)
}

fn parse_nth_child_pattern(
    value: &str,
    full_selector: &str,
) -> Result<NthChildPattern, SelectorError> {
    if !is_an_plus_b_spacing_valid(value) {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }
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

/// Whether the whitespace in an `An+B` value is where CSS Syntax allows it: not
/// inside `An` (`- n`, `2 n`) and not between the sign and the digits of a lone
/// `B` (`- 5`). Whitespace around the sign between `An` and `B` is allowed.
fn is_an_plus_b_spacing_valid(value: &str) -> bool {
    let value = value.trim_matches(|character: char| character.is_ascii_whitespace());
    let a_part = match value.find(['n', 'N']) {
        Some(n_index) => &value[..n_index],
        None => value,
    };
    !a_part.contains(|character: char| character.is_ascii_whitespace())
}

fn apply_selector_suffixes(selector: SimpleSelector, suffixes: SelectorSuffixes) -> SimpleSelector {
    if suffixes.is_empty() {
        return selector;
    }
    match selector {
        SimpleSelector::Compound(mut selector) => {
            selector.attributes.extend(suffixes.attributes);
            selector.not_selectors.extend(suffixes.not_selectors);
            selector.pseudos.extend(suffixes.pseudos);
            selector.any_selectors.extend(suffixes.any_selectors);
            SimpleSelector::Compound(selector)
        }
        SimpleSelector::Universal => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: suffixes.attributes,
            pseudos: suffixes.pseudos,
            not_selectors: suffixes.not_selectors,
            any_selectors: suffixes.any_selectors,
        }),
        SimpleSelector::Id(id) => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: Some(id),
            classes: Vec::new(),
            attributes: suffixes.attributes,
            pseudos: suffixes.pseudos,
            not_selectors: suffixes.not_selectors,
            any_selectors: suffixes.any_selectors,
        }),
        SimpleSelector::Class(class_name) => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: vec![class_name],
            attributes: suffixes.attributes,
            pseudos: suffixes.pseudos,
            not_selectors: suffixes.not_selectors,
            any_selectors: suffixes.any_selectors,
        }),
        SimpleSelector::Tag(tag) => SimpleSelector::Compound(CompoundSelector {
            tag: Some(tag),
            id: None,
            classes: Vec::new(),
            attributes: suffixes.attributes,
            pseudos: suffixes.pseudos,
            not_selectors: suffixes.not_selectors,
            any_selectors: suffixes.any_selectors,
        }),
        SimpleSelector::AttrExists(name) => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: {
                let mut attributes = vec![AttributeSelector::Exists(name)];
                attributes.extend(suffixes.attributes);
                attributes
            },
            pseudos: suffixes.pseudos,
            not_selectors: suffixes.not_selectors,
            any_selectors: suffixes.any_selectors,
        }),
        SimpleSelector::AttrEquals { name, value } => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: {
                let mut attributes = vec![AttributeSelector::Equals { name, value }];
                attributes.extend(suffixes.attributes);
                attributes
            },
            pseudos: suffixes.pseudos,
            not_selectors: suffixes.not_selectors,
            any_selectors: suffixes.any_selectors,
        }),
        SimpleSelector::AttrIncludes { name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: None,
                id: None,
                classes: Vec::new(),
                attributes: {
                    let mut attributes = vec![AttributeSelector::Includes { name, value }];
                    attributes.extend(suffixes.attributes);
                    attributes
                },
                pseudos: suffixes.pseudos,
                not_selectors: suffixes.not_selectors,
                any_selectors: suffixes.any_selectors,
            })
        }
        SimpleSelector::TagClass { tag, class_name } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: Some(tag),
                id: None,
                classes: vec![class_name],
                attributes: suffixes.attributes,
                pseudos: suffixes.pseudos,
                not_selectors: suffixes.not_selectors,
                any_selectors: suffixes.any_selectors,
            })
        }
        SimpleSelector::TagAttrExists { tag, name } => SimpleSelector::Compound(CompoundSelector {
            tag: Some(tag),
            id: None,
            classes: Vec::new(),
            attributes: {
                let mut attributes = vec![AttributeSelector::Exists(name)];
                attributes.extend(suffixes.attributes);
                attributes
            },
            pseudos: suffixes.pseudos,
            not_selectors: suffixes.not_selectors,
            any_selectors: suffixes.any_selectors,
        }),
        SimpleSelector::TagAttrEquals { tag, name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: Some(tag),
                id: None,
                classes: Vec::new(),
                attributes: {
                    let mut attributes = vec![AttributeSelector::Equals { name, value }];
                    attributes.extend(suffixes.attributes);
                    attributes
                },
                pseudos: suffixes.pseudos,
                not_selectors: suffixes.not_selectors,
                any_selectors: suffixes.any_selectors,
            })
        }
        SimpleSelector::TagAttrIncludes { tag, name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: Some(tag),
                id: None,
                classes: Vec::new(),
                attributes: {
                    let mut attributes = vec![AttributeSelector::Includes { name, value }];
                    attributes.extend(suffixes.attributes);
                    attributes
                },
                pseudos: suffixes.pseudos,
                not_selectors: suffixes.not_selectors,
                any_selectors: suffixes.any_selectors,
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
                let end = find_attribute_selector_end(selector, index + character.len_utf8())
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
        not_selectors: Vec::new(),
        any_selectors: Vec::new(),
    }))
}

fn find_attribute_selector_end(selector: &str, start: usize) -> Option<usize> {
    let mut index = start;
    let mut quote = None;
    while index < selector.len() {
        let character = selector[index..].chars().next()?;
        if character == '\\' {
            index += character.len_utf8();
            if index < selector.len() {
                index += selector[index..].chars().next()?.len_utf8();
            }
            continue;
        }
        match (quote, character) {
            (Some(current_quote), c) if c == current_quote => quote = None,
            (None, '"' | '\'') => quote = Some(character),
            (None, ']') => return Some(index),
            _ => {}
        }
        index += character.len_utf8();
    }
    None
}

fn read_name(selector: &str, index: usize) -> Option<(String, usize)> {
    let mut end = index;
    while end < selector.len() {
        let character = selector[end..].chars().next().unwrap();
        if character == '\\' {
            end += character.len_utf8();
            if end >= selector.len() {
                return None;
            }
            if selector[end..].chars().next().unwrap().is_ascii_hexdigit() {
                let mut digits = 0;
                while digits < 6
                    && end < selector.len()
                    && selector[end..].chars().next().unwrap().is_ascii_hexdigit()
                {
                    end += selector[end..].chars().next().unwrap().len_utf8();
                    digits += 1;
                }
                if end < selector.len()
                    && selector[end..]
                        .chars()
                        .next()
                        .unwrap()
                        .is_ascii_whitespace()
                {
                    end += selector[end..].chars().next().unwrap().len_utf8();
                }
            } else {
                end += selector[end..].chars().next().unwrap().len_utf8();
            }
            continue;
        }
        if matches!(character, '#' | '.' | '[' | ']') {
            break;
        }
        end += character.len_utf8();
    }
    let raw = &selector[index..end];
    (!raw.is_empty() && is_valid_identifier(raw)).then_some((unescape_identifier(raw), end))
}

fn parse_identifier(value: &str, full_selector: &str) -> Result<String, SelectorError> {
    non_empty(value, full_selector)?;
    if !is_valid_identifier(value) {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }
    Ok(unescape_identifier(value))
}

fn unescape_identifier(value: &str) -> String {
    let mut result = String::new();
    let mut characters = value.char_indices().peekable();
    while let Some((_, character)) = characters.next() {
        if character == '\\' {
            let mut hex = String::new();
            while hex.len() < 6 {
                let Some((_, next)) = characters.peek().copied() else {
                    break;
                };
                if !next.is_ascii_hexdigit() {
                    break;
                }
                hex.push(next);
                characters.next();
            }
            if !hex.is_empty() {
                if let Ok(codepoint) = u32::from_str_radix(&hex, 16) {
                    result.push(char::from_u32(codepoint).unwrap_or('\u{fffd}'));
                }
                if characters
                    .peek()
                    .is_some_and(|(_, next)| next.is_ascii_whitespace())
                {
                    characters.next();
                }
            } else if let Some((_, escaped)) = characters.next() {
                result.push(escaped);
            }
        } else {
            result.push(character);
        }
    }
    result
}

fn is_valid_identifier(value: &str) -> bool {
    let mut index = 0;
    let Some(first) = consume_identifier_character(value, &mut index) else {
        return false;
    };
    if !first.escaped
        && (first.character.is_ascii_digit() || !is_identifier_character(first.character))
    {
        return false;
    }
    while index < value.len() {
        let Some(character) = consume_identifier_character(value, &mut index) else {
            return false;
        };
        if !character.escaped && !is_identifier_character(character.character) {
            return false;
        }
    }
    true
}

fn is_identifier_character(character: char) -> bool {
    character == '-' || character == '_' || character.is_alphanumeric() || !character.is_ascii()
}

#[derive(Clone, Copy)]
struct IdentifierCharacter {
    character: char,
    escaped: bool,
}

fn consume_identifier_character(value: &str, index: &mut usize) -> Option<IdentifierCharacter> {
    let character = value[*index..].chars().next()?;
    if character != '\\' {
        *index += character.len_utf8();
        return Some(IdentifierCharacter {
            character,
            escaped: false,
        });
    }

    *index += character.len_utf8();
    if *index >= value.len() {
        return None;
    }
    let next = value[*index..].chars().next()?;
    if next.is_ascii_hexdigit() {
        let mut digits = 0;
        let mut hex = String::new();
        while digits < 6 && *index < value.len() {
            let digit = value[*index..].chars().next()?;
            if !digit.is_ascii_hexdigit() {
                break;
            }
            hex.push(digit);
            *index += digit.len_utf8();
            digits += 1;
        }
        if *index < value.len() {
            let maybe_space = value[*index..].chars().next()?;
            if maybe_space.is_ascii_whitespace() {
                *index += maybe_space.len_utf8();
            }
        }
        let character = u32::from_str_radix(&hex, 16)
            .ok()
            .and_then(char::from_u32)
            .unwrap_or('\u{fffd}');
        return Some(IdentifierCharacter {
            character,
            escaped: true,
        });
    }

    *index += next.len_utf8();
    Some(IdentifierCharacter {
        character: next,
        escaped: true,
    })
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
    if let Some((name, value)) = attr.split_once("|=") {
        return attr_with_value(name, value, full_selector, |name, value| {
            AttributeSelector::DashMatch { name, value }
        });
    }
    if let Some((name, value)) = attr.split_once('=') {
        return attr_with_value(name, value, full_selector, |name, value| {
            AttributeSelector::Equals { name, value }
        });
    }
    Ok(AttributeSelector::Exists(normalize_attribute_name(
        attr,
        full_selector,
    )?))
}

fn attr_with_value(
    name: &str,
    value: &str,
    full_selector: &str,
    build: impl FnOnce(AttrName, String) -> AttributeSelector,
) -> Result<AttributeSelector, SelectorError> {
    let name = name.trim();
    non_empty(name, full_selector)?;
    Ok(build(
        AttrName::new(normalize_attribute_name(name, full_selector)?),
        parse_attribute_value(value, full_selector)?,
    ))
}

fn normalize_attribute_name(name: &str, full_selector: &str) -> Result<String, SelectorError> {
    non_empty(name, full_selector)?;
    if !starts_like_identifier(name) {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }
    Ok(unescape_identifier(name).to_ascii_lowercase())
}

/// Whether `name` can start a CSS identifier: not a digit, and not a hyphen
/// followed by a digit, so `[1]` is not taken for an attribute selector.
fn starts_like_identifier(name: &str) -> bool {
    let mut characters = name.chars();
    match characters.next() {
        Some('-') => !matches!(characters.next(), Some(next) if next.is_ascii_digit()),
        Some(first) => !first.is_ascii_digit(),
        None => false,
    }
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

    let Some(end_quote) = value.rfind(quote).filter(|end| *end > 0) else {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    };
    let flag = value[end_quote + quote.len_utf8()..].trim();
    if !flag.is_empty() {
        return Err(SelectorError::Unsupported(full_selector.to_string()));
    }

    Ok(unescape_identifier(&value[quote.len_utf8()..end_quote]))
}

fn attribute_to_simple_selector(
    selector: AttributeSelector,
) -> Result<SimpleSelector, SelectorError> {
    Ok(match selector {
        AttributeSelector::Exists(name) => SimpleSelector::AttrExists(name),
        AttributeSelector::Equals { name, value } => SimpleSelector::AttrEquals { name, value },
        AttributeSelector::Includes { name, value } => SimpleSelector::AttrIncludes { name, value },
        AttributeSelector::DashMatch { name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: None,
                id: None,
                classes: Vec::new(),
                attributes: vec![AttributeSelector::DashMatch { name, value }],
                pseudos: Vec::new(),
                not_selectors: Vec::new(),
                any_selectors: Vec::new(),
            })
        }
        AttributeSelector::Prefix { name, value } => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: vec![AttributeSelector::Prefix { name, value }],
            pseudos: Vec::new(),
            not_selectors: Vec::new(),
            any_selectors: Vec::new(),
        }),
        AttributeSelector::Suffix { name, value } => SimpleSelector::Compound(CompoundSelector {
            tag: None,
            id: None,
            classes: Vec::new(),
            attributes: vec![AttributeSelector::Suffix { name, value }],
            pseudos: Vec::new(),
            not_selectors: Vec::new(),
            any_selectors: Vec::new(),
        }),
        AttributeSelector::Substring { name, value } => {
            SimpleSelector::Compound(CompoundSelector {
                tag: None,
                id: None,
                classes: Vec::new(),
                attributes: vec![AttributeSelector::Substring { name, value }],
                pseudos: Vec::new(),
                not_selectors: Vec::new(),
                any_selectors: Vec::new(),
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
