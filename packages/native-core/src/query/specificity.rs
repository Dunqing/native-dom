//! Selector specificity per Selectors Level 4, computed by Servo's
//! `selectors` crate for the style cascade.
//!
//! The cascade needs a specificity for every selector a stylesheet holds,
//! including ones the query engine does not support, such as `:hover` or
//! `::placeholder`. This parser therefore accepts any pseudo-class or
//! pseudo-element name and any namespace prefix; only the specificity of
//! the result is used.

use super::servo::{Atom, AttrValue};
use cssparser::{Parser as CssParser, ToCss};
use selectors::parser::{ParseRelative, SelectorParseErrorKind};
use selectors::{SelectorImpl, SelectorList};
use std::fmt;

#[derive(Clone, Debug, Eq, PartialEq)]
struct AnyPseudoClass;
impl ToCss for AnyPseudoClass {
    fn to_css<W: fmt::Write>(&self, _dest: &mut W) -> fmt::Result {
        Ok(())
    }
}
impl selectors::parser::NonTSPseudoClass for AnyPseudoClass {
    fn is_active_or_hover(&self) -> bool {
        false
    }
    // Lets a pseudo-class follow a pseudo-element, as in
    // `::-webkit-scrollbar-thumb:hover`.
    fn is_user_action_state(&self) -> bool {
        true
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct AnyPseudoElement;
impl ToCss for AnyPseudoElement {
    fn to_css<W: fmt::Write>(&self, _dest: &mut W) -> fmt::Result {
        Ok(())
    }
}
impl selectors::parser::PseudoElement for AnyPseudoElement {
    // `::-webkit-scrollbar:hover` and `::slotted(x)::before` are valid.
    fn accepts_state_pseudo_classes(&self) -> bool {
        true
    }
    fn valid_after_slotted(&self) -> bool {
        true
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct SpecificityImpl;
impl SelectorImpl for SpecificityImpl {
    type ExtraMatchingData<'a> = ();
    type AttrValue = AttrValue;
    type Identifier = Atom;
    type LocalName = Atom;
    type NamespaceUrl = Atom;
    type NamespacePrefix = Atom;
    type BorrowedLocalName = str;
    type BorrowedNamespaceUrl = str;
    type NonTSPseudoClass = AnyPseudoClass;
    type PseudoElement = AnyPseudoElement;
}

use selectors::parser::SelectorParseError as ParseError;

fn skip_arguments<'i>(arguments: &mut CssParser<'i>) {
    while arguments.next().is_ok() {}
}

struct SpecificityParser;
impl<'i> selectors::Parser<'i> for SpecificityParser {
    type Impl = SpecificityImpl;
    type Error = SelectorParseErrorKind;
    fn parse_slotted(&self) -> bool {
        true
    }
    fn parse_part(&self) -> bool {
        true
    }
    fn parse_nth_child_of(&self) -> bool {
        true
    }
    fn parse_is_and_where(&self) -> bool {
        true
    }
    fn parse_has(&self) -> bool {
        true
    }
    fn parse_host(&self) -> bool {
        true
    }
    fn parse_non_ts_pseudo_class(&self, _name: &str) -> Result<AnyPseudoClass, ParseError> {
        Ok(AnyPseudoClass)
    }
    fn parse_non_ts_functional_pseudo_class(
        &self,
        _name: &str,
        arguments: &mut CssParser<'i>,
        _after_part: bool,
    ) -> Result<AnyPseudoClass, ParseError> {
        skip_arguments(arguments);
        Ok(AnyPseudoClass)
    }
    fn parse_pseudo_element(&self, _name: &str) -> Result<AnyPseudoElement, ParseError> {
        Ok(AnyPseudoElement)
    }
    fn parse_functional_pseudo_element(
        &self,
        _name: &str,
        arguments: &mut CssParser<'i>,
    ) -> Result<AnyPseudoElement, ParseError> {
        skip_arguments(arguments);
        Ok(AnyPseudoElement)
    }
    fn namespace_for_prefix(&self, prefix: &Atom) -> Option<Atom> {
        Some(prefix.clone())
    }
}

/// The specificity of the most specific complex selector in `source`,
/// packed as `ids << 20 | classes << 10 | types` with each count capped at
/// 1023, so packed values compare as specificities do. `None` when
/// `source` is not a selector list.
pub fn selector_specificity(source: &str) -> Option<u32> {
    let list = SelectorList::parse(
        &SpecificityParser,
        &mut CssParser::new(source),
        ParseRelative::No,
    )
    .ok()?;
    list.slice()
        .iter()
        .map(|selector| selector.specificity())
        .max()
}
