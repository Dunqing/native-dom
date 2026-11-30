use crate::node::{ElementData, ElementNamespace};
use crate::{DocumentStore, NodeId, NodeKind};
use cssparser::{match_ignore_ascii_case, serialize_identifier, Parser as CssParser, ToCss};
use precomputed_hash::PrecomputedHash;
use rustc_hash::FxHashMap;
use selectors::attr::{AttrSelectorOperation, CaseSensitivity, NamespaceConstraint};
use selectors::bloom::BloomFilter;
use selectors::context::{
    MatchingContext, MatchingForInvalidation, MatchingMode, NeedsSelectorFlags, QuirksMode,
    SelectorCaches,
};
use selectors::matching::{matches_selector_list, ElementSelectorFlags};
use selectors::parser::{Component, ParseRelative, SelectorParseError, SelectorParseErrorKind};
use selectors::{Element, OpaqueElement, SelectorImpl, SelectorList};
use std::borrow::Borrow;
use std::fmt;
use std::hash::{BuildHasher, Hasher};

#[derive(Clone, Debug, Default, Eq, Hash, PartialEq)]
pub(super) struct Atom(String);
impl ToCss for Atom {
    fn to_css<W: fmt::Write>(&self, dest: &mut W) -> fmt::Result {
        serialize_identifier(&self.0, dest)
    }
}
impl<'a> From<&'a str> for Atom {
    fn from(value: &'a str) -> Self {
        Self(value.to_owned())
    }
}
impl Borrow<str> for Atom {
    fn borrow(&self) -> &str {
        &self.0
    }
}
impl PrecomputedHash for Atom {
    fn precomputed_hash(&self) -> u32 {
        let mut hasher = rustc_hash::FxBuildHasher.build_hasher();
        hasher.write(self.0.as_bytes());
        hasher.finish() as u32
    }
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub(super) struct AttrValue(String);
impl ToCss for AttrValue {
    fn to_css<W: fmt::Write>(&self, dest: &mut W) -> fmt::Result {
        cssparser::serialize_string(&self.0, dest)
    }
}
impl AsRef<str> for AttrValue {
    fn as_ref(&self) -> &str {
        &self.0
    }
}
impl<'a> From<&'a str> for AttrValue {
    fn from(value: &'a str) -> Self {
        Self(value.to_owned())
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
enum PseudoClass {
    Checked,
    Focus,
    FocusVisible,
    Target,
    Disabled,
    Enabled,
    Link,
    AnyLink,
    FocusWithin,
    Hover,
    Active,
    Visited,
    Defined,
    PopoverOpen,
    /// `:modal`: a dialog shown with `showModal()`.
    Modal,
    /// `:open`: an open `<details>` or `<dialog>`. native-dom models no
    /// `<select>` or `<input>` picker, so those never match.
    Open,
    /// `:lang(ident)`: Chromium takes one identifier, not a string or list.
    Lang(String),
    /// `:dir(ident)`: true for rtl, false for ltr, None for any other
    /// identifier, which never matches.
    Dir(Option<bool>),
    /// `:state(ident)`, compared case-sensitively.
    State(String),
    /// A form or editing state, matched as stylesheets match it.
    Form(FormPseudo),
    /// `:user-invalid`, `:user-valid`: there is no user interaction, so never.
    UserInvalid,
    UserValid,
    /// `:autofill` (and Chromium's `:-webkit-autofill`): nothing is autofilled.
    Autofill,
    WebkitAutofill,
    /// `:fullscreen`: the runtime has no Fullscreen API.
    Fullscreen,
    /// `:playing`, `:paused`: an audio or video element, as the runtime plays it.
    Playing,
    Paused,
}

/// The pseudo-classes for form and editing states, computed by `stylo::forms` for
/// stylesheets and selector APIs alike.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum FormPseudo {
    Required,
    Optional,
    ReadOnly,
    ReadWrite,
    PlaceholderShown,
    Indeterminate,
    Default,
    InRange,
    OutOfRange,
    Valid,
    Invalid,
}
impl FormPseudo {
    const ALL: [(&'static str, Self); 11] = [
        ("required", Self::Required),
        ("optional", Self::Optional),
        ("read-only", Self::ReadOnly),
        ("read-write", Self::ReadWrite),
        ("placeholder-shown", Self::PlaceholderShown),
        ("indeterminate", Self::Indeterminate),
        ("default", Self::Default),
        ("in-range", Self::InRange),
        ("out-of-range", Self::OutOfRange),
        ("valid", Self::Valid),
        ("invalid", Self::Invalid),
    ];
    fn name(self) -> &'static str {
        Self::ALL.iter().find(|(_, p)| *p == self).unwrap().0
    }
    #[cfg(feature = "stylo")]
    fn state(self) -> stylo_dom::ElementState {
        use stylo_dom::ElementState as S;
        match self {
            Self::Required => S::REQUIRED,
            Self::Optional => S::OPTIONAL_,
            Self::ReadOnly => S::READONLY,
            Self::ReadWrite => S::READWRITE,
            Self::PlaceholderShown => S::PLACEHOLDER_SHOWN,
            Self::Indeterminate => S::INDETERMINATE,
            Self::Default => S::DEFAULT,
            Self::InRange => S::INRANGE,
            Self::OutOfRange => S::OUTOFRANGE,
            Self::Valid => S::VALID,
            Self::Invalid => S::INVALID,
        }
    }
}
impl ToCss for PseudoClass {
    fn to_css<W: fmt::Write>(&self, dest: &mut W) -> fmt::Result {
        dest.write_str(match self {
            Self::Checked => ":checked",
            Self::Focus => ":focus",
            Self::FocusVisible => ":focus-visible",
            Self::Target => ":target",
            Self::Disabled => ":disabled",
            Self::Enabled => ":enabled",
            Self::Link => ":link",
            Self::AnyLink => ":any-link",
            Self::FocusWithin => ":focus-within",
            Self::Hover => ":hover",
            Self::Active => ":active",
            Self::Visited => ":visited",
            Self::Defined => ":defined",
            Self::PopoverOpen => ":popover-open",
            Self::Modal => ":modal",
            Self::Open => ":open",
            Self::Lang(range) => return functional_to_css(dest, ":lang(", range),
            Self::Dir(Some(true)) => ":dir(rtl)",
            Self::Dir(Some(false)) => ":dir(ltr)",
            Self::Dir(None) => ":dir(none)",
            Self::State(name) => return functional_to_css(dest, ":state(", name),
            Self::Form(form) => {
                return dest
                    .write_char(':')
                    .and_then(|()| dest.write_str(form.name()));
            }
            Self::UserInvalid => ":user-invalid",
            Self::UserValid => ":user-valid",
            Self::Autofill => ":autofill",
            Self::WebkitAutofill => ":-webkit-autofill",
            Self::Fullscreen => ":fullscreen",
            Self::Playing => ":playing",
            Self::Paused => ":paused",
        })
    }
}
fn functional_to_css<W: fmt::Write>(dest: &mut W, name: &str, argument: &str) -> fmt::Result {
    dest.write_str(name)?;
    serialize_identifier(argument, dest)?;
    dest.write_char(')')
}

impl selectors::parser::NonTSPseudoClass for PseudoClass {
    fn is_active_or_hover(&self) -> bool {
        matches!(self, Self::Hover | Self::Active)
    }
    fn is_user_action_state(&self) -> bool {
        matches!(
            self,
            Self::Hover | Self::Active | Self::Focus | Self::FocusWithin
        )
    }
}

/// The pseudo-elements Chromium parses. A query never matches one, as
/// pseudo-elements are not elements, but each must parse so that a valid
/// selector does not throw.
#[derive(Clone, Debug, Eq, PartialEq)]
enum PseudoElement {
    Before,
    After,
    Marker,
    /// Another tree-abiding or highlight pseudo-element, such as ::placeholder.
    Named(&'static str),
    /// Chromium: an unknown `-webkit-` pseudo-element parses and never matches.
    Webkit(Atom),
    /// A functional pseudo-element, such as ::highlight(name), and its
    /// argument as written.
    Functional(&'static str, String),
}
impl ToCss for PseudoElement {
    fn to_css<W: fmt::Write>(&self, dest: &mut W) -> fmt::Result {
        match self {
            Self::Before => dest.write_str("::before"),
            Self::After => dest.write_str("::after"),
            Self::Marker => dest.write_str("::marker"),
            Self::Named(name) => write!(dest, "::{name}"),
            Self::Webkit(name) => {
                dest.write_str("::")?;
                name.to_css(dest)
            }
            Self::Functional(name, argument) => write!(dest, "::{name}({argument})"),
        }
    }
}
impl selectors::parser::PseudoElement for PseudoElement {
    fn accepts_state_pseudo_classes(&self) -> bool {
        // Chromium styles scrollbar parts by state, as in ::-webkit-scrollbar:hover.
        matches!(self, Self::Webkit(_))
    }
    fn valid_after_slotted(&self) -> bool {
        matches!(self, Self::Before | Self::After | Self::Marker)
            || matches!(self, Self::Named(name) if *name == "placeholder" || *name == "file-selector-button")
    }
    fn valid_after_before_or_after(&self) -> bool {
        matches!(self, Self::Marker)
    }
    fn is_before_or_after(&self) -> bool {
        matches!(self, Self::Before | Self::After)
    }
}

const NAMED_PSEUDO_ELEMENTS: &[&str] = &[
    "backdrop",
    "checkmark",
    "column",
    "cue",
    "details-content",
    "file-selector-button",
    "first-letter",
    "first-line",
    "grammar-error",
    "picker-icon",
    "placeholder",
    "scroll-marker",
    "scroll-marker-group",
    "search-text",
    "selection",
    "spelling-error",
    "target-text",
    "view-transition",
];

/// Functional pseudo-elements whose argument is one identifier.
const FUNCTIONAL_PSEUDO_ELEMENTS: &[&str] = &["highlight", "picker"];

/// View transition pseudo-elements, which take a name, `*`, or a class
/// selector such as `*.card`.
const VIEW_TRANSITION_PSEUDO_ELEMENTS: &[&str] = &[
    "view-transition-group",
    "view-transition-image-pair",
    "view-transition-old",
    "view-transition-new",
];

#[derive(Clone, Debug, Eq, PartialEq)]
struct Impl;
impl SelectorImpl for Impl {
    type ExtraMatchingData<'a> = FxHashMap<NodeId, Option<NodeId>>;
    type AttrValue = AttrValue;
    type Identifier = Atom;
    type LocalName = Atom;
    type NamespaceUrl = Atom;
    type NamespacePrefix = Atom;
    type BorrowedLocalName = str;
    type BorrowedNamespaceUrl = str;
    type NonTSPseudoClass = PseudoClass;
    type PseudoElement = PseudoElement;
}

struct DomParser;
impl<'i> selectors::Parser<'i> for DomParser {
    type Impl = Impl;
    type Error = SelectorParseErrorKind;
    fn parse_nth_child_of(&self) -> bool {
        true
    }
    fn parse_is_and_where(&self) -> bool {
        true
    }
    fn parse_has(&self) -> bool {
        true
    }
    fn parse_slotted(&self) -> bool {
        true
    }
    fn parse_part(&self) -> bool {
        true
    }
    fn parse_host(&self) -> bool {
        true
    }
    fn parse_non_ts_pseudo_class(&self, name: &str) -> Result<PseudoClass, SelectorParseError> {
        match_ignore_ascii_case! { name,
            "checked" => return Ok(PseudoClass::Checked),
            "focus" => return Ok(PseudoClass::Focus),
            "focus-visible" => return Ok(PseudoClass::FocusVisible),
            "target" => return Ok(PseudoClass::Target),
            "disabled" => return Ok(PseudoClass::Disabled),
            "enabled" => return Ok(PseudoClass::Enabled),
            "link" => return Ok(PseudoClass::Link),
            "any-link" => return Ok(PseudoClass::AnyLink),
            "focus-within" => return Ok(PseudoClass::FocusWithin),
            "hover" => return Ok(PseudoClass::Hover),
            "active" => return Ok(PseudoClass::Active),
            "visited" => return Ok(PseudoClass::Visited),
            "defined" => return Ok(PseudoClass::Defined),
            "popover-open" => return Ok(PseudoClass::PopoverOpen),
            "modal" => return Ok(PseudoClass::Modal),
            "open" => return Ok(PseudoClass::Open),
            "user-invalid" => return Ok(PseudoClass::UserInvalid),
            "user-valid" => return Ok(PseudoClass::UserValid),
            "autofill" => return Ok(PseudoClass::Autofill),
            "-webkit-autofill" => return Ok(PseudoClass::WebkitAutofill),
            "fullscreen" => return Ok(PseudoClass::Fullscreen),
            "playing" => return Ok(PseudoClass::Playing),
            "paused" => return Ok(PseudoClass::Paused),
            _ => {}
        }
        if let Some((_, form)) = FormPseudo::ALL
            .iter()
            .find(|(n, _)| n.eq_ignore_ascii_case(name))
        {
            return Ok(PseudoClass::Form(*form));
        }
        Err(SelectorParseError::custom(
            SelectorParseErrorKind::UnsupportedPseudoClassOrElement,
        ))
    }
    fn parse_non_ts_functional_pseudo_class(
        &self,
        name: &str,
        arguments: &mut CssParser<'i>,
        _after_part: bool,
    ) -> Result<PseudoClass, SelectorParseError> {
        let pseudo_class = match_ignore_ascii_case! { name,
            "lang" => PseudoClass::Lang(arguments.expect_ident()?.as_ref().to_owned()),
            "dir" => {
                let direction = arguments.expect_ident()?;
                PseudoClass::Dir(match_ignore_ascii_case! { direction,
                    "rtl" => Some(true),
                    "ltr" => Some(false),
                    _ => None,
                })
            },
            "state" => PseudoClass::State(arguments.expect_ident()?.as_ref().to_owned()),
            _ => return Err(SelectorParseError::custom(
                SelectorParseErrorKind::UnsupportedPseudoClassOrElement,
            )),
        };
        arguments.expect_exhausted()?;
        Ok(pseudo_class)
    }
    fn parse_pseudo_element(&self, name: &str) -> Result<PseudoElement, SelectorParseError> {
        match_ignore_ascii_case! { name,
            "before" => return Ok(PseudoElement::Before),
            "after" => return Ok(PseudoElement::After),
            "marker" => return Ok(PseudoElement::Marker),
            _ => {}
        }
        if let Some(known) = NAMED_PSEUDO_ELEMENTS
            .iter()
            .find(|known| known.eq_ignore_ascii_case(name))
        {
            return Ok(PseudoElement::Named(known));
        }
        if name.len() > "-webkit-".len()
            && name.as_bytes()[.."-webkit-".len()].eq_ignore_ascii_case(b"-webkit-")
        {
            return Ok(PseudoElement::Webkit(Atom::from(name)));
        }
        Err(SelectorParseError::custom(
            SelectorParseErrorKind::UnsupportedPseudoClassOrElement,
        ))
    }
    fn parse_functional_pseudo_element(
        &self,
        name: &str,
        arguments: &mut CssParser<'i>,
    ) -> Result<PseudoElement, SelectorParseError> {
        let unsupported =
            || SelectorParseError::custom(SelectorParseErrorKind::UnsupportedPseudoClassOrElement);
        if let Some(known) = FUNCTIONAL_PSEUDO_ELEMENTS
            .iter()
            .find(|known| known.eq_ignore_ascii_case(name))
        {
            let ident = arguments.expect_ident()?.as_ref().to_owned();
            arguments.expect_exhausted()?;
            return Ok(PseudoElement::Functional(known, ident));
        }
        let known = VIEW_TRANSITION_PSEUDO_ELEMENTS
            .iter()
            .find(|known| known.eq_ignore_ascii_case(name))
            .ok_or_else(unsupported)?;
        let start = arguments.position();
        if arguments
            .try_parse(|input| input.expect_delim('*'))
            .is_err()
        {
            arguments.expect_ident()?;
        }
        while !arguments.is_exhausted() {
            arguments.expect_delim('.')?;
            arguments.expect_ident()?;
        }
        Ok(PseudoElement::Functional(
            known,
            arguments.slice_from(start).trim().to_owned(),
        ))
    }
}

/// The indexed parser loses attribute-name case and explicit matching flags.
/// Detect either without mistaking quoted strings or comments for syntax.
pub(super) fn requires_servo_attributes(source: &str) -> bool {
    use cssparser::Token;

    fn scan(input: &mut CssParser<'_>, depth: u8) -> bool {
        // Deeply nested selectors belong on the full parser's path anyway.
        if depth == 32 {
            return true;
        }
        while let Ok(token) = input.next() {
            let found = match token {
                Token::SquareBracketBlock => input.parse_nested_block(|input| {
                    let mut has_operator = false;
                    let mut has_value = false;
                    let mut needs_servo = false;
                    while let Ok(token) = input.next() {
                        if has_value {
                            needs_servo |= matches!(token, Token::Ident(flag) if flag.eq_ignore_ascii_case("i") || flag.eq_ignore_ascii_case("s"));
                        } else if has_operator {
                            // Even an invalid value (such as a number) can precede a flag.
                            // Send it to the full parser and preserve its syntax error.
                            has_value = true;
                        } else {
                            needs_servo |= matches!(token, Token::Ident(name) if name.bytes().any(|byte| byte.is_ascii_uppercase()));
                            has_operator = matches!(token, Token::Delim('=') | Token::IncludeMatch | Token::DashMatch | Token::PrefixMatch | Token::SuffixMatch | Token::SubstringMatch);
                        }
                    }
                    Ok::<_, cssparser::ParseError<()>>(needs_servo)
                }),
                Token::Function(_) | Token::ParenthesisBlock => input.parse_nested_block(|input| {
                    let found = scan(input, depth + 1);
                    // Consume the rest of this block if the scan short-circuited.
                    while input.next().is_ok() {}
                    Ok::<_, cssparser::ParseError<()>>(found)
                }),
                _ => continue,
            };
            if found == Ok(true) {
                return true;
            }
        }
        false
    }

    scan(&mut CssParser::new(source), 0)
}

/// Whether `source` uses `:has()` anywhere, which may not nest inside another `:has()`.
pub(super) fn contains_has(source: &str) -> bool {
    use cssparser::Token;

    fn scan(input: &mut CssParser<'_>, depth: u8) -> bool {
        if depth == 32 {
            return true;
        }
        let mut after_colon = false;
        while let Ok(token) = input.next_including_whitespace() {
            let colon = matches!(token, Token::Colon);
            let block = match token {
                Token::Function(name) if after_colon && name.eq_ignore_ascii_case("has") => {
                    return true;
                }
                Token::Function(_) | Token::ParenthesisBlock => Some(false),
                Token::SquareBracketBlock => Some(true),
                _ => None,
            };
            after_colon = colon;
            let Some(attribute) = block else {
                continue;
            };
            let found = input.parse_nested_block(|input| {
                // Attribute values are strings or identifiers, never selectors.
                let found = !attribute && scan(input, depth + 1);
                while input.next().is_ok() {}
                Ok::<_, cssparser::ParseError<()>>(found)
            });
            if found == Ok(true) {
                return true;
            }
        }
        false
    }

    scan(&mut CssParser::new(source), 0)
}

// CSS parsing closes open blocks at EOF; the DOM query API must reject them.
fn blocks_are_closed(source: &str) -> bool {
    let mut bytes = source.bytes().peekable();
    let mut blocks = Vec::new();
    let mut quote = None;
    while let Some(byte) = bytes.next() {
        if byte == b'\\' {
            bytes.next();
        } else if let Some(end_quote) = quote {
            if byte == end_quote {
                quote = None;
            }
        } else {
            match byte {
                b'\'' | b'"' => quote = Some(byte),
                b'/' if bytes.next_if_eq(&b'*').is_some() => {
                    while let Some(comment) = bytes.next() {
                        if comment == b'*' && bytes.next_if_eq(&b'/').is_some() {
                            break;
                        }
                    }
                }
                b'(' => blocks.push(b')'),
                b'[' => blocks.push(b']'),
                b')' | b']' if blocks.pop() != Some(byte) => return false,
                _ => {}
            }
        }
    }
    blocks.is_empty() && quote.is_none()
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub(super) struct Selector(SelectorList<Impl>);

impl Selector {
    pub(super) fn parse(source: &str) -> Option<Self> {
        if !blocks_are_closed(source) {
            return None;
        }
        SelectorList::parse(&DomParser, &mut CssParser::new(source), ParseRelative::No)
            .ok()
            .map(Self)
    }

    // Each key in the rightmost compound is necessary for a match. For a list,
    // no single key is guaranteed, so walk in tree order instead.
    pub(super) fn candidates<'a>(&self, store: &'a DocumentStore) -> Option<&'a [NodeId]> {
        let [selector] = self.0.slice() else {
            return None;
        };
        // The id and class indexes are case-sensitive; quirks mode matches both
        // case-insensitively.
        let quirks = store.quirks_mode;
        selector
            .iter()
            .filter_map(|component| {
                Some(match component {
                    Component::ID(id) if !quirks => store.indexed_elements_by_id(&id.0),
                    Component::Class(class) if !quirks => store.indexed_elements_by_class(&class.0),
                    Component::LocalName(name) => {
                        store.indexed_elements_by_tag_name(&name.lower_name.0)
                    }
                    _ => return None,
                })
            })
            .min_by_key(|nodes| nodes.len())
    }

    pub(super) fn with_matcher<T>(
        &self,
        store: &DocumentStore,
        scope: NodeId,
        run: impl FnOnce(&mut dyn FnMut(NodeId) -> bool) -> T,
    ) -> T {
        // Caches may hold node addresses and positional data. Share them only
        // within one synchronous query, never across changes to the store.
        let mut caches = SelectorCaches::default();
        let mut context = MatchingContext::new(
            MatchingMode::Normal,
            None,
            &mut caches,
            // Class and ID selectors match case-insensitively in quirks mode.
            if store.quirks_mode {
                QuirksMode::Quirks
            } else {
                QuirksMode::NoQuirks
            },
            NeedsSelectorFlags::No,
            MatchingForInvalidation::No,
        );
        // A document scopes to its root element (Servo's default). A fragment has
        // no element that can match :scope; don't fall back to a document root.
        context.scope_element = store.node(scope).ok().and_then(|node| {
            (!matches!(node.kind, NodeKind::Document)).then(|| OpaqueElement::new(node))
        });
        run(&mut |id| {
            El::element_at(store, Some(id))
                .is_some_and(|el| matches_selector_list(&self.0, el, &mut context))
        })
    }
}

#[derive(Clone, Copy)]
struct El<'a> {
    store: &'a DocumentStore,
    id: NodeId,
}
impl fmt::Debug for El<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "El({:?})", self.id)
    }
}
impl<'a> El<'a> {
    fn element_at(store: &'a DocumentStore, id: Option<NodeId>) -> Option<Self> {
        let id = id?;
        matches!(store.node(id).ok()?.kind, NodeKind::Element(_)).then_some(Self { store, id })
    }
    fn data(&self) -> &'a ElementData {
        match &self.store.node(self.id).unwrap().kind {
            NodeKind::Element(element) => element,
            _ => unreachable!(),
        }
    }
    fn attr(&self, name: &str) -> Option<&'a str> {
        self.data().attributes.get(name)
    }
    fn sibling_element(&self, next: bool) -> Option<Self> {
        let mut current = self.store.node(self.id).ok()?;
        loop {
            let id = if next {
                current.next_sibling
            } else {
                current.previous_sibling
            }?;
            if let Some(element) = Self::element_at(self.store, Some(id)) {
                return Some(element);
            }
            current = self.store.node(id).ok()?;
        }
    }
    fn option_explicit_selected(&self) -> Option<bool> {
        self.store.selector_form_state(self.id).selected
    }

    fn checked(&self, context: &mut MatchingContext<Impl>) -> bool {
        if self.is_html("input") {
            let input_type = self.attr("type").unwrap_or("");
            return (input_type.eq_ignore_ascii_case("checkbox")
                || input_type.eq_ignore_ascii_case("radio"))
                && self
                    .store
                    .selector_form_state(self.id)
                    .checked
                    .unwrap_or_else(|| self.attr("checked").is_some());
        }
        if !self.is_html("option") {
            return false;
        }
        if let Some(selected) = self.option_explicit_selected() {
            return selected;
        }
        if self.attr("selected").is_some() {
            return true;
        }

        let mut parent = self.parent_element();
        while let Some(element) = parent {
            if element.is_html("select") {
                if element.attr("multiple").is_some()
                    || self
                        .store
                        .selector_form_state(element.id)
                        .no_selected_option
                {
                    return false;
                }
                // Positional fallback only when no option has explicit selectedness.
                // Cache once per select and synchronous query, not once per option.
                let fallback = context.extra_data.entry(element.id).or_insert_with(|| {
                    let mut first = None;
                    let _ = super::visit_descendants(self.store, element.id, &mut |id| {
                        if let Some(option) =
                            Self::element_at(self.store, Some(id)).filter(|el| el.is_html("option"))
                        {
                            first.get_or_insert(id);
                            if option
                                .option_explicit_selected()
                                .unwrap_or_else(|| option.attr("selected").is_some())
                            {
                                first = None;
                                return false;
                            }
                        }
                        true
                    });
                    first
                });
                return *fallback == Some(self.id);
            }
            parent = element.parent_element();
        }
        false
    }

    fn is_html(&self, name: &str) -> bool {
        let data = self.data();
        data.namespace == ElementNamespace::Html && *data.local_name == *name
    }
}

fn namespace_uri(namespace: ElementNamespace) -> &'static str {
    match namespace {
        ElementNamespace::Html => ElementNamespace::HTML_URI,
        ElementNamespace::Svg => ElementNamespace::SVG_URI,
        ElementNamespace::MathMl => ElementNamespace::MATHML_URI,
        ElementNamespace::Other => "",
    }
}

impl<'a> Element for El<'a> {
    type Impl = Impl;
    fn opaque(&self) -> OpaqueElement {
        OpaqueElement::new(self.store.node(self.id).unwrap())
    }
    fn parent_element(&self) -> Option<Self> {
        Self::element_at(self.store, self.store.node(self.id).ok()?.parent)
    }
    fn parent_node_is_shadow_root(&self) -> bool {
        false
    }
    fn containing_shadow_host(&self) -> Option<Self> {
        None
    }
    fn is_pseudo_element(&self) -> bool {
        false
    }
    fn prev_sibling_element(&self) -> Option<Self> {
        self.sibling_element(false)
    }
    fn next_sibling_element(&self) -> Option<Self> {
        self.sibling_element(true)
    }
    fn first_element_child(&self) -> Option<Self> {
        let first = self.store.node(self.id).ok()?.first_child;
        Self::element_at(self.store, first).or_else(|| {
            let first = first?;
            Self {
                store: self.store,
                id: first,
            }
            .sibling_element(true)
        })
    }
    fn is_html_element_in_html_document(&self) -> bool {
        self.store.is_html_document && self.data().namespace == ElementNamespace::Html
    }
    fn has_local_name(&self, local_name: &str) -> bool {
        if self.store.is_html_document {
            crate::serializer::serialized_tag_name(self.data()) == local_name
        } else {
            // The store indexes lowercased names. Preserve the indexed matcher's
            // case-insensitive XML type-selector behavior until it stores original names.
            (*self.data().local_name).eq_ignore_ascii_case(local_name)
        }
    }
    fn has_namespace(&self, ns: &str) -> bool {
        namespace_uri(self.data().namespace) == ns
    }
    fn is_same_type(&self, other: &Self) -> bool {
        let (a, b) = (self.data(), other.data());
        a.local_name == b.local_name && a.namespace == b.namespace
    }
    fn attr_matches(
        &self,
        ns: &NamespaceConstraint<&Atom>,
        local_name: &Atom,
        operation: &AttrSelectorOperation<&AttrValue>,
    ) -> bool {
        if let NamespaceConstraint::Specific(ns) = ns {
            if !ns.0.is_empty() {
                return false;
            }
        }
        self.attr(&local_name.0)
            .is_some_and(|value| operation.eval_str(value))
    }
    fn match_non_ts_pseudo_class(
        &self,
        pc: &PseudoClass,
        context: &mut MatchingContext<Impl>,
    ) -> bool {
        let data = self.data();
        let form_control = data.namespace == ElementNamespace::Html
            && matches!(
                data.local_name.as_str(),
                "button" | "input" | "select" | "textarea" | "optgroup" | "option" | "fieldset"
            );
        match pc {
            PseudoClass::Checked => self.checked(context),
            PseudoClass::Focus => self.store.selector_focus_matches(self.id),
            PseudoClass::FocusVisible => self.store.selector_focus_visible_matches(self.id),
            PseudoClass::Target => self.store.selector_target_matches(self.id),
            PseudoClass::Disabled => crate::query::element_matches_disabled(self.store, self.id),
            PseudoClass::Enabled => {
                form_control && !crate::query::element_matches_disabled(self.store, self.id)
            }
            PseudoClass::Link | PseudoClass::AnyLink => self.is_link(),
            PseudoClass::FocusWithin => self.store.selector_focus_within_matches(self.id),
            // There is no pointer, so nothing is hovered or active, and no
            // link has been visited.
            PseudoClass::Hover | PseudoClass::Active | PseudoClass::Visited => false,
            // The runtime has no popover API, so no popover is showing.
            PseudoClass::PopoverOpen => false,
            PseudoClass::Modal => self.store.is_modal(self.id),
            PseudoClass::Open => {
                data.namespace == ElementNamespace::Html
                    && matches!(data.local_name.as_str(), "details" | "dialog")
                    && self.attr("open").is_some()
            }
            PseudoClass::Defined => self.store.element_is_defined(self.id),
            PseudoClass::Lang(range) => self.store.element_matches_lang(self.id, range),
            PseudoClass::Dir(direction) => {
                direction.is_some_and(|rtl| self.store.element_is_rtl(self.id) == rtl)
            }
            PseudoClass::State(name) => self.store.has_custom_state(self.id, name),
            #[cfg(feature = "stylo")]
            PseudoClass::Form(form) => {
                data.namespace == ElementNamespace::Html && {
                    let state = form.state();
                    crate::stylo::forms::form_states_for(
                        self.store,
                        self.id,
                        &data.local_name,
                        state,
                    )
                    .contains(state)
                }
            }
            #[cfg(not(feature = "stylo"))]
            PseudoClass::Form(_) => false,
            PseudoClass::UserInvalid
            | PseudoClass::UserValid
            | PseudoClass::Autofill
            | PseudoClass::WebkitAutofill
            | PseudoClass::Fullscreen => false,
            PseudoClass::Playing | PseudoClass::Paused => {
                data.namespace == ElementNamespace::Html
                    && matches!(data.local_name.as_str(), "audio" | "video")
                    && self.store.media_playing(self.id) == matches!(pc, PseudoClass::Playing)
            }
        }
    }
    fn match_pseudo_element(
        &self,
        _pe: &PseudoElement,
        _context: &mut MatchingContext<Impl>,
    ) -> bool {
        false
    }
    fn apply_selector_flags(&self, _flags: ElementSelectorFlags) {}
    fn is_link(&self) -> bool {
        (self.is_html("a") || self.is_html("area")) && self.attr("href").is_some()
    }
    fn is_html_slot_element(&self) -> bool {
        self.is_html("slot")
    }
    fn has_id(&self, id: &Atom, case_sensitivity: CaseSensitivity) -> bool {
        self.attr("id")
            .is_some_and(|value| case_sensitivity.eq(value.as_bytes(), id.0.as_bytes()))
    }
    fn has_class(&self, name: &Atom, case_sensitivity: CaseSensitivity) -> bool {
        self.attr("class").is_some_and(|value| {
            value
                .split(selectors::attr::SELECTOR_WHITESPACE)
                .any(|class| case_sensitivity.eq(class.as_bytes(), name.0.as_bytes()))
        })
    }
    fn has_custom_state(&self, _name: &Atom) -> bool {
        false
    }
    fn imported_part(&self, _name: &Atom) -> Option<Atom> {
        None
    }
    fn is_part(&self, _name: &Atom) -> bool {
        false
    }
    fn is_empty(&self) -> bool {
        let mut child = self.store.node(self.id).unwrap().first_child;
        while let Some(id) = child {
            let node = self.store.node(id).unwrap();
            match &node.kind {
                NodeKind::Element(_) => return false,
                NodeKind::Text(text) if !text.is_empty() => return false,
                _ => {}
            }
            child = node.next_sibling;
        }
        true
    }
    fn is_root(&self) -> bool {
        let parent = self.store.node(self.id).unwrap().parent;
        parent.is_some_and(|parent| {
            matches!(self.store.node(parent).unwrap().kind, NodeKind::Document)
        })
    }
    fn add_element_unique_hashes(&self, _filter: &mut BloomFilter) -> bool {
        false
    }
}
