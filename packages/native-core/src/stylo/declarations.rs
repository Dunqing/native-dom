//! CSSOM declaration blocks (an element's inline style, a style rule's declarations) held
//! as Stylo property declaration blocks, so parsing and serialization follow Stylo, with
//! Chromium's differences patched in:
//!
//! - Font family names serialize as identifiers when they are one identifier, otherwise
//!   as strings, whichever form they were written in.
//! - Longhands that an `outline`, `list-style` or `text-decoration` shorthand left out
//!   report `initial`.

use super::profile::chromium::{
    chromium_transform_arguments, chromium_unitless, normalize_font_families,
    sort_longhands_like_chromium, transform_two_arguments, unitless_items,
};
use cssparser::{
    parse_important, AtRuleParser, CowRcStr, DeclarationParser, Delimiter, Parser, ParserState,
    QualifiedRuleParser, RuleBodyItemParser, RuleBodyParser,
};
use selectors::matching::QuirksMode;
use style::parser::ParserContext;
use style::properties::declaration_block::{
    append_serialization, parse_one_declaration_into, AppendableValue,
};
use style::properties::{
    Importance, LonghandId, NonCustomPropertyId, PropertyDeclaration, PropertyDeclarationBlock,
    PropertyDeclarationId, PropertyId, ShorthandId, SourcePropertyDeclaration,
};
use style::shared_lock::Locked;
use style::stylesheets::{CssRuleType, Origin, UrlExtraData};
use style_traits::{CssStringWriter, ParseError, ParsingMode, StyleParseErrorKind};

pub(super) fn url_data() -> UrlExtraData {
    super::init_prefs();
    thread_local! {
        static URL: UrlExtraData =
            UrlExtraData(style::servo_arc::Arc::new(url::Url::parse("about:blank").expect("valid URL")));
    }
    URL.with(Clone::clone)
}

/// Computes `SHEET_CAP_*` directly from a parsed `PropertyDeclarationBlock`,
/// including carried custom properties (`content-visibility`, `scrollbar-gutter`, `pointer-events`).
pub(super) fn block_capabilities(block: &PropertyDeclarationBlock) -> u32 {
    use crate::document::link_mirror::{
        SHEET_CAP_ALL_STYLE_PROPS, SHEET_CAP_MAY_ANIMATE, SHEET_CAP_MAY_BOX_MISC,
        SHEET_CAP_MAY_CONTAINING_BLOCK, SHEET_CAP_MAY_DIRECTION, SHEET_CAP_MAY_FLOAT,
        SHEET_CAP_MAY_HIDE, SHEET_CAP_MAY_OPACITY, SHEET_CAP_MAY_OVERFLOW,
        SHEET_CAP_MAY_POINTER_EVENTS, SHEET_CAP_MAY_POSITION,
    };
    const CV_CARRIER: &str = "_nd-content-visibility";
    const SG_CARRIER: &str = "_nd-scrollbar-gutter";
    let pe_carrier = &super::POINTER_EVENTS_CARRIER[2..];
    let mut caps = 0u32;
    for declaration in block.declarations() {
        match declaration.id() {
            PropertyDeclarationId::Longhand(longhand) => {
                let name = longhand.name();
                if name.starts_with("transition") || name.starts_with("animation") {
                    caps |= SHEET_CAP_MAY_ANIMATE;
                } else if matches!(name, "display" | "visibility" | "writing-mode") {
                    caps |= SHEET_CAP_MAY_HIDE;
                } else if name == "pointer-events" {
                    caps |= SHEET_CAP_MAY_POINTER_EVENTS;
                } else if name == "opacity" {
                    caps |= SHEET_CAP_MAY_OPACITY;
                } else if matches!(
                    name,
                    "overflow-x" | "overflow-y" | "overflow-block" | "overflow-inline"
                ) {
                    caps |= SHEET_CAP_MAY_OVERFLOW;
                } else if name == "direction" {
                    caps |= SHEET_CAP_MAY_DIRECTION;
                } else if name == "position" {
                    caps |= SHEET_CAP_MAY_POSITION;
                } else if name == "float" {
                    caps |= SHEET_CAP_MAY_FLOAT;
                } else if name.starts_with("margin")
                    || name.starts_with("padding")
                    || name.starts_with("border")
                    || name == "z-index"
                    || name == "scrollbar-gutter"
                {
                    caps |= SHEET_CAP_MAY_BOX_MISC;
                } else if matches!(
                    name,
                    "transform"
                        | "translate"
                        | "scale"
                        | "rotate"
                        | "perspective"
                        | "filter"
                        | "backdrop-filter"
                        | "will-change"
                        | "contain"
                ) {
                    caps |= SHEET_CAP_MAY_CONTAINING_BLOCK;
                }
            }
            PropertyDeclarationId::Custom(custom) => {
                let name: &str = custom.as_ref();
                if name == CV_CARRIER {
                    caps |= SHEET_CAP_MAY_HIDE;
                } else if name == SG_CARRIER {
                    caps |= SHEET_CAP_MAY_BOX_MISC;
                } else if name == pe_carrier {
                    caps |= SHEET_CAP_MAY_POINTER_EVENTS;
                }
            }
        }
        if caps == SHEET_CAP_ALL_STYLE_PROPS {
            break;
        }
    }
    caps
}

pub(super) fn with_context<R>(url: &UrlExtraData, f: impl FnOnce(&mut ParserContext) -> R) -> R {
    let mut context = ParserContext::new(
        Origin::Author,
        url,
        Some(CssRuleType::Style),
        ParsingMode::DEFAULT,
        QuirksMode::NoQuirks,
        Default::default(),
        None,
        None,
        Default::default(),
    );
    f(&mut context)
}

/// Shorthands whose omitted longhands Chromium reports as `initial`.
fn reports_implicit_initial(shorthand: ShorthandId) -> bool {
    matches!(
        shorthand,
        ShorthandId::Outline
            | ShorthandId::ListStyle
            | ShorthandId::TextDecoration
            | ShorthandId::Background
            | ShorthandId::TextEmphasis
    )
}

/// The comma-separated items of a serialized list value, or `None` when it has none.
fn layer_items(value: &str) -> Option<Vec<&str>> {
    let mut items = Vec::new();
    let mut parser = Parser::new(value);
    loop {
        let start = parser.position();
        let item = parser.parse_until_before(cssparser::Delimiter::Comma, |p| {
            while p.next().is_ok() {}
            Ok::<(), cssparser::ParseError<()>>(())
        });
        item.ok()?;
        items.push(parser.slice_from(start).trim());
        if parser.next().is_err() {
            break;
        }
    }
    (!items.is_empty()).then_some(items)
}

/// The top-level components of `value`, or `None` when it has `var()` or is a CSS-wide
/// keyword. A comma is its own component.
fn components(value: &str) -> Option<Vec<&str>> {
    let mut components = Vec::new();
    let mut parser = Parser::new(value);
    loop {
        parser.skip_whitespace();
        let start = parser.position();
        let token = match parser.next() {
            Ok(token) => token.clone(),
            Err(_) => break,
        };
        match token {
            cssparser::Token::Function(ref name) if name.eq_ignore_ascii_case("var") => {
                return None;
            }
            cssparser::Token::Function(_)
            | cssparser::Token::ParenthesisBlock
            | cssparser::Token::SquareBracketBlock
            | cssparser::Token::CurlyBracketBlock => {
                let _ = parser.parse_nested_block(|nested| {
                    while nested.next().is_ok() {}
                    Ok::<(), cssparser::ParseError<()>>(())
                });
            }
            cssparser::Token::Ident(ref ident) if super::is_css_wide_keyword(ident) => {
                return None;
            }
            _ => {}
        }
        components.push(parser.slice_from(start).trim());
    }
    Some(components)
}

/// `text` as a value of the longhand named `name` serializes (`0` as `0px`,
/// `calc(1px + 2px)` as `calc(3px)`), or `None` when it isn't a valid value.
pub(super) fn canonical_value(name: &str, text: &str) -> Option<String> {
    let Ok(PropertyId::NonCustom(id)) = PropertyId::parse_enabled_for_all_content(name) else {
        return None;
    };
    let mut scratch = SourcePropertyDeclaration::default();
    let longhand = PropertyId::NonCustom(id.as_longhand()?.into());
    parse_value_into(&mut scratch, longhand, text, &url_data()).then_some(())?;
    let mut css = CssStringWriter::new();
    scratch.declarations.first()?.to_css(&mut css).ok()?;
    Some(css)
}

fn parses_as(longhand: LonghandId, text: &str, url: &UrlExtraData) -> bool {
    let id = PropertyId::NonCustom(longhand.into());
    parse_value_into(&mut SourcePropertyDeclaration::default(), id, text, url)
}

/// Parses `text` as an author-origin value of `id` in a style rule into `source`.
fn parse_value_into(
    source: &mut SourcePropertyDeclaration,
    id: PropertyId,
    text: &str,
    url: &UrlExtraData,
) -> bool {
    parse_one_declaration_into(
        source,
        id,
        text,
        Origin::Author,
        url,
        None,
        ParsingMode::DEFAULT,
        QuirksMode::NoQuirks,
        CssRuleType::Style,
    )
    .is_ok()
}

/// The `background` longhands in Chromium's order, which is the order its shorthand
/// serializes them in. A layer's bit `i` in `Declarations::background_layers` stands
/// for `BACKGROUND_LONGHANDS[i]`.
const BACKGROUND_LONGHANDS: [LonghandId; 9] = [
    LonghandId::BackgroundImage,
    LonghandId::BackgroundPositionX,
    LonghandId::BackgroundPositionY,
    LonghandId::BackgroundSize,
    LonghandId::BackgroundRepeat,
    LonghandId::BackgroundAttachment,
    LonghandId::BackgroundOrigin,
    LonghandId::BackgroundClip,
    LonghandId::BackgroundColor,
];

/// The bit of `longhand` in a `background` layer's mask (see `BACKGROUND_LONGHANDS`).
fn background_bit(longhand: LonghandId) -> Option<u16> {
    BACKGROUND_LONGHANDS
        .iter()
        .position(|l| *l == longhand)
        .map(|i| 1 << i)
}

/// The longhands of `shorthand` that `value` sets explicitly, matching its components to
/// longhands greedily as Chromium's parser does, or `None` when that doesn't apply
/// (`var()`, CSS-wide keywords, several background layers, components that match no
/// longhand).
fn explicit_longhands(
    shorthand: ShorthandId,
    value: &str,
    url: &UrlExtraData,
) -> Option<Vec<LonghandId>> {
    let components = components(value)?;
    if components.contains(&",") {
        return None;
    }
    explicit_in_layer(shorthand, &components, url)
}

/// For each layer of a `background` value, a mask of the longhands it sets explicitly
/// (see `BACKGROUND_LONGHANDS`), or `None` as for `explicit_longhands`.
fn explicit_background_layers(value: &str, url: &UrlExtraData) -> Option<Vec<u16>> {
    components(value)?
        .split(|component| *component == ",")
        .map(|layer| {
            let explicit = explicit_in_layer(ShorthandId::Background, layer, url)?;
            Some(
                explicit
                    .into_iter()
                    .filter_map(background_bit)
                    .fold(0, |mask, bit| mask | bit),
            )
        })
        .collect()
}

/// The longhands of `shorthand` that the components of one layer set explicitly (see
/// `explicit_longhands`).
fn explicit_in_layer(
    shorthand: ShorthandId,
    components: &[&str],
    url: &UrlExtraData,
) -> Option<Vec<LonghandId>> {
    use LonghandId as L;
    let background = shorthand == ShorthandId::Background;
    let order: Vec<LonghandId> = if background {
        BACKGROUND_LONGHANDS.to_vec()
    } else {
        shorthand.longhands().collect()
    };
    let mut assigned: Vec<(LonghandId, String)> = Vec::new();
    // list-style: a `none` goes to list-style-type unless another component is the type,
    // then to list-style-image.
    let mut nones = 0;
    for &component in components {
        if background && component == "/" {
            assigned.push((L::BackgroundSize, String::new()));
            continue;
        }
        if shorthand == ShorthandId::ListStyle && component.eq_ignore_ascii_case("none") {
            nones += 1;
            continue;
        }
        // A background component continues the previous longhand's value first: in
        // `left 10px top 5px`, `10px` is part of the horizontal position, not the
        // vertical one. Either way the pair below makes both positions explicit.
        if background {
            if let Some((last, text)) = assigned.last_mut() {
                let joined = format!("{text} {component}");
                if !text.is_empty() && parses_as(*last, joined.trim(), url) {
                    *text = joined;
                    continue;
                }
            }
        }
        if let Some(longhand) = order
            .iter()
            .copied()
            .find(|l| !assigned.iter().any(|(a, _)| a == l) && parses_as(*l, component, url))
        {
            assigned.push((longhand, component.to_owned()));
            continue;
        }
        // A component that continues the previous longhand's value (`underline overline`).
        let (last, text) = assigned.last_mut()?;
        let joined = format!("{text} {component}");
        if !parses_as(*last, joined.trim(), url) {
            return None;
        }
        *text = joined;
    }
    let mut explicit: Vec<LonghandId> = assigned.into_iter().map(|(l, _)| l).collect();
    for _ in 0..nones {
        let target = [L::ListStyleType, L::ListStyleImage]
            .into_iter()
            .find(|l| !explicit.contains(l))?;
        explicit.push(target);
    }
    // One position or box component sets both of its longhands.
    for pair in [
        [L::BackgroundPositionX, L::BackgroundPositionY],
        [L::BackgroundOrigin, L::BackgroundClip],
    ] {
        if pair.iter().any(|l| explicit.contains(l)) {
            for l in pair {
                if !explicit.contains(&l) {
                    explicit.push(l);
                }
            }
        }
    }
    Some(explicit)
}

/// `css`, a serialized declaration list, with each declaration that `replace` returns
/// text for replaced by that text. `replace` gets the declaration's name, its value
/// without the priority, and the priority (` !important` or empty).
fn rewrite_declarations(
    css: String,
    mut replace: impl FnMut(&str, &str, &str) -> Option<String>,
) -> String {
    let mut out: Option<String> = None;
    let mut copied = 0;
    let mut at = 0;
    while let Some(colon) = css[at..].find(": ") {
        let name = &css[at..at + colon];
        let value_start = at + colon + 2;
        let value_stop = super::carried::value_end(&css, value_start, name.starts_with("--"));
        let value = &css[value_start..value_stop];
        let (value, priority) = match value.strip_suffix(" !important") {
            Some(value) => (value, " !important"),
            None => (value, ""),
        };
        if let Some(replacement) = replace(name, value, priority) {
            let out = out.get_or_insert_with(|| String::with_capacity(css.len()));
            out.push_str(&css[copied..at]);
            out.push_str(&replacement);
            copied = value_stop;
        }
        // Past the `; ` that ends the declaration.
        at = (value_stop + 2).min(css.len());
    }
    match out {
        Some(mut out) => {
            out.push_str(&css[copied..]);
            out
        }
        None => css,
    }
}

/// The start and end side shorthands of `border-block` or `border-inline`.
fn border_sides(shorthand: ShorthandId) -> [ShorthandId; 2] {
    if shorthand == ShorthandId::BorderBlock {
        [ShorthandId::BorderBlockStart, ShorthandId::BorderBlockEnd]
    } else {
        [ShorthandId::BorderInlineStart, ShorthandId::BorderInlineEnd]
    }
}

/// Splits a serialized list at its top-level commas.
fn split_list(list: &str) -> Vec<&str> {
    let mut parser = Parser::new(list);
    parser
        .parse_comma_separated(|item| {
            let start = item.position();
            while item.next().is_ok() {}
            Ok::<&str, cssparser::ParseError<()>>(item.slice_from(start).trim())
        })
        .unwrap_or_default()
}

/// For each layer of an `animation` value, whether it leaves the duration out.
fn animation_durations_omitted(value: &str, url: &UrlExtraData) -> Option<Vec<bool>> {
    let mut layers = vec![true];
    for component in components(value)? {
        if component == "," {
            layers.push(true);
        } else if parses_as(LonghandId::AnimationDuration, component, url) {
            *layers.last_mut()? = false;
        }
    }
    Some(layers)
}

/// A CSSOM declaration block.
#[derive(Default)]
pub struct Declarations {
    block: PropertyDeclarationBlock,
    /// Whether `block` is still empty and reads go to `shared`'s block in place, until the
    /// first write copies it: most `rule.style` objects are only read (VS Code's tests
    /// kept 22,782 of them; the copies were 3.7 MiB at the end).
    borrowed: bool,
    /// For a style rule's or keyframe's declarations, the block the stylesheet holds:
    /// `block` is a copy of it, written back after every change. These blocks carry SVG
    /// pointer-events keywords (see `carry_pointer_events`), which reads hide.
    shared: Option<std::rc::Rc<super::sheets::BlockSlot>>,
    /// The state of the sheet holding `shared`, whose generation changes count.
    sheet: Option<std::rc::Rc<super::sheets::SheetState>>,
    /// Whether `shared` is a style rule's block, whose edits need only a restyle.
    in_style_rule: bool,
    /// Longhands set implicitly by a shorthand that Chromium reports as `initial`.
    implicit: Vec<LonghandId>,
    /// For each layer the `background` shorthand set, a mask of the longhands the source
    /// gave in it (see `BACKGROUND_LONGHANDS`), which Chromium 158 serializes and the
    /// others it leaves out. Empty when no shorthand in this block's source set them.
    background_layers: Vec<u16>,
    /// The layers of an `animation` shorthand that left out the duration, which
    /// Chromium serializes as `auto`.
    auto_durations: Vec<bool>,
    /// Whether `transform-origin` left out its z offset, which Chromium then omits.
    origin_without_depth: bool,
    /// Which `scale()`, `translate()` and `skew()` of `transform` had two arguments (see
    /// `transform_two_arguments`).
    transform_arguments: u32,
    /// The SVG length items given as unitless numbers (see `unitless_items`):
    /// `stroke-width` in bit 0, `stroke-dashoffset` in bit 1, and the
    /// `stroke-dasharray` items from bit 2.
    unitless: u32,
    /// Whether the outline longhands were set through this block, so `implicit` says
    /// which of them the source gave (a stylesheet's rule block was parsed without it).
    outline_from_source: bool,
}

/// The number of longhands the `all` shorthand covers, which a block must hold for it to
/// serialize as `all`.
fn all_longhand_count() -> usize {
    static COUNT: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    *COUNT.get_or_init(|| ShorthandId::All.longhands().count())
}

/// Serializes `block` into the empty `dest` as `PropertyDeclarationBlock::to_css` does,
/// when no shorthand can apply: then every declaration serializes on its own, in order.
/// Returns false, writing nothing, when the block holds every longhand of some shorthand;
/// the caller then uses `to_css`. Stylo's `to_css` builds the set of every longhand of
/// `all` for each block, about 0.9 us, which made it most of the cost of an inline style
/// write.
fn serialize_without_shorthands(
    block: &PropertyDeclarationBlock,
    dest: &mut CssStringWriter,
) -> bool {
    let declarations = block.declarations();
    let longhands = declarations
        .iter()
        .filter(|declaration| matches!(declaration.id(), PropertyDeclarationId::Longhand(_)))
        .count();
    if longhands >= all_longhand_count() {
        return false;
    }
    for declaration in declarations {
        let PropertyDeclarationId::Longhand(longhand) = declaration.id() else {
            continue;
        };
        for shorthand in longhand.shorthands() {
            // `to_css` skips legacy shorthands (`-webkit-transform`), except some whose
            // subproperties a pref disables, which this leaves to `to_css`.
            let skipped =
                shorthand.is_legacy_shorthand() && !shorthand.allows_disabled_subproperties();
            if shorthand != ShorthandId::All
                && !skipped
                && shorthand
                    .longhands()
                    .all(|other| block.contains(PropertyDeclarationId::Longhand(other)))
            {
                return false;
            }
        }
    }
    let mut first = true;
    for (declaration, importance) in block.declaration_importance_iter() {
        let _ = append_serialization(
            dest,
            &declaration.id(),
            AppendableValue::Declaration(declaration),
            importance,
            &mut first,
        );
    }
    true
}

/// Moves the important declarations of a block parsed from `parsed` declarations
/// (counting a shorthand's longhands and duplicates) after the normal ones, keeping each
/// group's order, as Chromium's parser does (`FilterProperties`). Like Chromium's fast
/// path for a style attribute or a rule in a standards-mode document, two declarations
/// of different properties (custom properties are all one there) keep their order; its
/// `cssText` setter would reorder those too.
pub(super) fn important_last(block: &mut PropertyDeclarationBlock, parsed: usize) {
    if parsed <= 2 || !important_before_normal(block) {
        return;
    }
    let mut ordered = PropertyDeclarationBlock::new();
    for wanted in [Importance::Normal, Importance::Important] {
        for (declaration, importance) in block.declaration_importance_iter() {
            if importance == wanted {
                ordered.push(declaration.clone(), importance);
            }
        }
    }
    *block = ordered;
}

/// `css` with the first `name: stylo` declaration reading `name: chromium`.
fn replace_value(css: String, name: &str, stylo: &str, chromium: &str) -> String {
    css.replacen(
        &format!("{name}: {stylo}"),
        &format!("{name}: {chromium}"),
        1,
    )
}

/// Whether an important declaration of `block` comes before a normal one.
pub(super) fn important_before_normal(block: &PropertyDeclarationBlock) -> bool {
    let mut important = block
        .declaration_importance_iter()
        .map(|(_, importance)| importance.important());
    important.any(|i| i) && important.any(|i| !i)
}

/// The outcome of `set_property`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SetResult {
    /// The property or value did not parse; nothing changed.
    Invalid,
    Unchanged,
    Changed,
}

impl Declarations {
    pub fn new() -> Self {
        Self::default()
    }

    /// The declarations of a stylesheet's rule, edited in place. `in_style_rule` says
    /// whether the block is a style rule's (see `CssomSheet::rule_block`).
    pub fn shared(
        block: std::rc::Rc<super::sheets::BlockSlot>,
        sheet: std::rc::Rc<super::sheets::SheetState>,
        in_style_rule: bool,
    ) -> Self {
        Self {
            borrowed: true,
            shared: Some(block),
            sheet: Some(sheet),
            in_style_rule,
            // A stylesheet's block doesn't say whether the source gave a z offset; nearly
            // every `transform-origin` leaves it out (see `transform_origin_without_depth`).
            origin_without_depth: true,
            ..Self::default()
        }
    }

    /// The declarations: the sheet's block until a write, then the copy in `block`.
    fn block(&self) -> &PropertyDeclarationBlock {
        match &self.shared {
            Some(shared) if self.borrowed => {
                let block: *const Locked<PropertyDeclarationBlock> = &**shared.borrow();
                // SAFETY: the slot keeps the block alive and only `unshare` repoints it,
                // which no method here calls. The sheets' blocks live under one thread's
                // lock (`sheets::lock`), and nothing writes this block while a method of
                // `self` runs: only other declarations' `write_back`s do, and the style
                // traversal only reads. The reference doesn't outlive `&self`.
                unsafe { (*block).read_unchecked() }
            }
            _ => &self.block,
        }
    }

    /// Whether the declarations hold a copy of their block, for tests.
    #[cfg(test)]
    pub(super) fn has_copy(&self) -> bool {
        !self.borrowed
    }

    /// Copies the sheet's block into `block` before a write.
    fn materialize(&mut self) {
        if std::mem::take(&mut self.borrowed) {
            if let Some(shared) = &self.shared {
                let lock = super::sheets::lock();
                self.block = shared.borrow().read_with(&lock.read()).clone();
            }
        }
    }

    fn write_back(&self) {
        if let Some(shared) = &self.shared {
            // The sheet's contents may still be shared with other sheets: clone them
            // first, which points `shared` at the clone's block.
            if let Some(sheet) = &self.sheet {
                sheet.unshare();
            }
            let lock = super::sheets::lock();
            *shared.borrow().write_with(&mut lock.write()) = self.block.clone();
        }
        if let Some(sheet) = &self.sheet {
            if self.in_style_rule {
                use crate::document::link_mirror::SHEET_CAP_ALL_STYLE_PROPS;
                // A declaration added through `rule.style` can affect animations or
                // fast-path properties just as sheet text can.
                let all_bits = SHEET_CAP_ALL_STYLE_PROPS;
                let caps = if sheet.capabilities.get() & all_bits == all_bits {
                    0
                } else {
                    block_capabilities(&self.block)
                };
                sheet.note_declarations(caps);
            } else {
                sheet.bump();
            }
        }
    }

    /// The id of the custom property `name` (with its leading `--`).
    fn custom_id(name: &str) -> PropertyId {
        PropertyId::Custom(style::custom_properties::Name::from(&name[2..]))
    }

    fn carrier_id() -> PropertyId {
        thread_local! {
            static ID: PropertyId = PropertyId::Custom(style::custom_properties::Name::from(
                &super::POINTER_EVENTS_CARRIER[2..],
            ));
        }
        ID.with(Clone::clone)
    }

    /// Whether `declaration` is one of the carriers CSSOM hides.
    fn is_carrier(declaration: &PropertyDeclaration) -> bool {
        matches!(declaration.id(), PropertyDeclarationId::Custom(name)
            if **name == super::POINTER_EVENTS_CARRIER[2..]
                || super::carried::is_pair_carrier_name(name))
    }

    /// Prepares `source` (parsed from `property: value`) for the block: Chromium's font
    /// family syntax and longhand order, and which longhands it sets implicitly.
    fn note_source(
        &mut self,
        property: &PropertyId,
        value: &str,
        source: &mut SourcePropertyDeclaration,
        url: &UrlExtraData,
    ) -> bool {
        for declaration in source.declarations.iter_mut() {
            normalize_font_families(declaration);
        }
        if let Ok(shorthand) = property.as_shorthand() {
            sort_longhands_like_chromium(shorthand, &mut source.declarations);
        }
        let (mut sets_origin, mut sets_duration) = (false, false);
        for declaration in source.declarations.iter() {
            let PropertyDeclarationId::Longhand(longhand) = declaration.id() else {
                continue;
            };
            match longhand {
                LonghandId::OutlineColor | LonghandId::OutlineStyle | LonghandId::OutlineWidth => {
                    self.outline_from_source = true;
                }
                LonghandId::Transform => {
                    self.transform_arguments = transform_two_arguments(value);
                }
                LonghandId::StrokeWidth => {
                    self.unitless = (self.unitless & !1) | (unitless_items(value) & 1);
                }
                LonghandId::StrokeDashoffset => {
                    self.unitless = (self.unitless & !2) | ((unitless_items(value) & 1) << 1);
                }
                LonghandId::StrokeDasharray => {
                    self.unitless = (self.unitless & 3) | (unitless_items(value) << 2);
                }
                LonghandId::TransformOrigin => sets_origin = true,
                LonghandId::AnimationDuration => sets_duration = true,
                _ => {}
            }
        }
        if sets_origin {
            self.origin_without_depth = components(value).is_some_and(|c| c.len() < 3);
        }
        if sets_duration {
            self.auto_durations = match property.as_shorthand() {
                Ok(ShorthandId::Animation) => {
                    animation_durations_omitted(value, url).unwrap_or_default()
                }
                _ => Vec::new(),
            };
        }
        let layers_changed = self.note_background_layers(property, value, source, url);
        let explicit = match property.as_shorthand() {
            // A longhand the source left out reads `initial`. With several layers, the
            // list longhands read `initial` per layer (`chromium_background_longhand`).
            Ok(ShorthandId::Background) if !self.background_layers.is_empty() => {
                let layers = &self.background_layers;
                Some(
                    BACKGROUND_LONGHANDS
                        .iter()
                        .copied()
                        .filter(|l| {
                            let bit = background_bit(*l).unwrap_or(0);
                            (layers.len() > 1 && *l != LonghandId::BackgroundColor)
                                || layers.iter().any(|mask| mask & bit != 0)
                        })
                        .collect(),
                )
            }
            Ok(shorthand) if reports_implicit_initial(shorthand) => {
                explicit_longhands(shorthand, value, url)
            }
            _ => None,
        };
        for declaration in source.declarations.iter_mut() {
            let PropertyDeclarationId::Longhand(longhand) = declaration.id() else {
                continue;
            };
            // Stylo drops an explicit transparent black (#0000, rgba(...)) as the
            // initial color. Chromium keeps it, unlike the keyword transparent.
            if let PropertyDeclaration::BackgroundColor(
                style::values::specified::Color::Absolute(color),
            ) = declaration
            {
                if super::profile::is_chromium()
                    && color.authored.is_none()
                    && color.color == style::color::AbsoluteColor::TRANSPARENT_BLACK
                    && explicit.as_ref().map_or_else(
                        || {
                            property.as_shorthand().is_err()
                                || components(value).is_some_and(|parts| {
                                    parts.iter().any(|part| parses_as(longhand, part, url))
                                })
                        },
                        |ids| ids.contains(&longhand),
                    )
                {
                    color.authored = Some("rgba(0, 0, 0, 0)".into());
                }
            }
            let implicit = explicit.as_ref().is_some_and(|e| !e.contains(&longhand));
            let position = self.implicit.iter().position(|l| *l == longhand);
            match (implicit, position) {
                (true, None) => self.implicit.push(longhand),
                (false, Some(index)) => {
                    self.implicit.swap_remove(index);
                }
                _ => {}
            }
        }
        layers_changed
    }

    /// Updates `background_layers` for `source`, parsed from `property: value`, and
    /// returns whether it changed. The `background` shorthand sets them; a longhand set on
    /// its own is explicit in every layer, as in Chromium 158.
    fn note_background_layers(
        &mut self,
        property: &PropertyId,
        value: &str,
        source: &SourcePropertyDeclaration,
        url: &UrlExtraData,
    ) -> bool {
        // A stylesheet's block is shared by every wrapper that reads it, and this
        // record would be one wrapper's.
        if !super::profile::is_chromium() || self.shared.is_some() {
            return false;
        }
        if property.as_shorthand() == Ok(ShorthandId::Background) {
            let layers = explicit_background_layers(value, url).unwrap_or_default();
            let changed = layers != self.background_layers;
            self.background_layers = layers;
            return changed;
        }
        let set = source
            .declarations
            .iter()
            .filter_map(|d| match d.id() {
                PropertyDeclarationId::Longhand(longhand) => background_bit(longhand),
                _ => None,
            })
            .fold(0, |mask, bit| mask | bit);
        if set == 0 {
            return false;
        }
        // The layers the longhands' lists hold.
        let count = source
            .declarations
            .iter()
            .filter(|d| d.id() != PropertyDeclarationId::Longhand(LonghandId::BackgroundColor))
            .map(|declaration| {
                let mut css = CssStringWriter::new();
                let _ = declaration.to_css(&mut css);
                layer_items(&css).map_or(1, |items| items.len())
            })
            .max()
            .unwrap_or(1);
        if self.background_layers.is_empty() {
            // Longhands set one by one are all explicit. A block already holding
            // background longhands doesn't say which its source gave.
            let block = self.block();
            if BACKGROUND_LONGHANDS.iter().any(|l| {
                background_bit(*l).is_some_and(|bit| set & bit == 0)
                    && block.contains(PropertyDeclarationId::Longhand(*l))
            }) {
                return false;
            }
        }
        let mut changed = false;
        if self.background_layers.len() < count {
            // A new layer keeps what the last one gave (`background-color` set before
            // a longhand with more items moves to the new last layer).
            let last = self.background_layers.last().copied().unwrap_or(0);
            self.background_layers.resize(count, last | set);
            changed = true;
        }
        for mask in &mut self.background_layers {
            changed |= *mask & set != set;
            *mask |= set;
        }
        changed
    }

    /// Replaces the declarations with those parsed from `css`, dropping invalid ones.
    pub fn set_css_text(&mut self, css: &str) {
        let carried = super::carry_unsupported(css);
        let css = &*carried;
        self.borrowed = false;
        self.block = PropertyDeclarationBlock::new();
        self.implicit.clear();
        self.background_layers.clear();
        self.auto_durations.clear();
        self.origin_without_depth = false;
        self.outline_from_source = false;
        self.transform_arguments = 0;
        self.unitless = 0;
        let url = url_data();
        let mut input = Parser::new(css);
        let parsed = with_context(&url, |context| {
            let mut parser = ListParser {
                context,
                declarations: self,
                source: SourcePropertyDeclaration::default(),
                url: &url,
                parsed: 0,
                custom: 0,
            };
            let mut iter = RuleBodyParser::new(&mut input, &mut parser);
            while iter.next().is_some() {}
            // Two custom properties share Chromium's property id: count them as more.
            match (parser.parsed, parser.custom) {
                (2, 2) => 3,
                (parsed, _) => parsed,
            }
        });
        important_last(&mut self.block, parsed);
        self.write_back();
    }

    /// A copy of the parsed declarations, for an element's style attribute.
    pub fn to_block(&self) -> PropertyDeclarationBlock {
        self.block().clone()
    }

    /// The parsed declarations.
    pub(super) fn into_block(mut self) -> PropertyDeclarationBlock {
        self.materialize();
        self.block
    }

    /// `css` with the declaration of `id` in Stylo's form replaced by `chromium`.
    fn replace_stylo_value(&self, css: String, id: NonCustomPropertyId, chromium: &str) -> String {
        let stylo = self.stylo_value(&PropertyId::NonCustom(id));
        replace_value(css, id.name(), &stylo, chromium)
    }

    pub fn css_text(&self) -> String {
        let mut css = CssStringWriter::new();
        if !serialize_without_shorthands(self.block(), &mut css) {
            let _ = self.block().to_css(&mut css);
        }
        let stylo = self.stylo_value(&PropertyId::NonCustom(ShorthandId::Animation.into()));
        if !stylo.is_empty() {
            if let Some(chromium) = self.chromium_animation() {
                css = replace_value(css, "animation", &stylo, &chromium);
            }
        }
        if self.transform_arguments != 0 || self.unitless != 0 {
            for longhand in [
                LonghandId::Transform,
                LonghandId::StrokeWidth,
                LonghandId::StrokeDashoffset,
                LonghandId::StrokeDasharray,
            ] {
                if let Some(chromium) = self.chromium_source_form(longhand) {
                    css = self.replace_stylo_value(css, longhand.into(), &chromium);
                }
            }
        }
        if let Some(origin) = self.transform_origin_without_depth() {
            css = self.replace_stylo_value(css, LonghandId::TransformOrigin.into(), &origin);
        }
        if let Some(outline) = self.chromium_outline() {
            css = self.replace_stylo_value(css, ShorthandId::Outline.into(), &outline);
        }
        if let Some(emphasis) = self.chromium_text_emphasis() {
            css = self.replace_stylo_value(css, ShorthandId::TextEmphasis.into(), &emphasis);
        }
        if !self.background_layers.is_empty() && css.contains("background") {
            css = rewrite_declarations(css, |name, _, priority| {
                let value = match PropertyId::parse_enabled_for_all_content(name) {
                    Ok(PropertyId::NonCustom(id)) => match id.as_longhand() {
                        Some(longhand) => self.chromium_background_longhand(longhand)?,
                        None if name == "background" => self.chromium_background()?,
                        None if name == "background-position" => {
                            let (x, y) = self.chromium_position_layers()?;
                            return Some(format!(
                                "background-position-x: {x}{priority}; \
                                 background-position-y: {y}{priority}"
                            ));
                        }
                        None => return None,
                    },
                    _ => return None,
                };
                Some(format!("{name}: {value}{priority}"))
            });
        }
        if super::profile::is_chromium() && css.contains("border") {
            css = self.chromium_border_fallback(css);
        }
        if !self.implicit.is_empty() {
            css = self.implicit_as_initial(css);
        }
        super::uncarry_unsupported(css)
    }

    /// Whether a shorthand set `longhand` implicitly and the block still holds it.
    fn is_implicit(&self, longhand: LonghandId) -> bool {
        self.implicit.contains(&longhand)
            && self
                .block()
                .contains(PropertyDeclarationId::Longhand(longhand))
    }

    /// Serialized declarations with the longhands a shorthand set implicitly reading
    /// `initial`, as in Chromium: those serialized on their own because the shorthand is
    /// incomplete, and shorthands of only such longhands (`background-position`).
    fn implicit_as_initial(&self, css: String) -> String {
        let reads_initial = |name: &str| {
            self.implicit
                .iter()
                .any(|longhand| longhand.name() == name && self.is_implicit(*longhand))
                || self
                    .implicit
                    .iter()
                    .flat_map(|longhand| longhand.shorthands())
                    .find(|shorthand| shorthand.name() == name)
                    .is_some_and(|shorthand| {
                        shorthand
                            .longhands()
                            .all(|longhand| self.is_implicit(longhand))
                    })
        };
        rewrite_declarations(css, |name, _, priority| {
            reads_initial(name).then(|| format!("{name}: initial{priority}"))
        })
    }

    /// Whether Chromium leaves the border shorthand `shorthand` unserialized (empty) where
    /// Stylo serializes it as `stylo`: when every longhand has its initial value (`border:
    /// none`, which Stylo writes as `medium`), and for `border-block` and `border-inline`
    /// also when the two sides differ (Stylo writes the start side).
    fn chromium_omits_border(&self, shorthand: ShorthandId, stylo: &str) -> bool {
        if !super::profile::is_chromium() {
            return false;
        }
        match shorthand {
            ShorthandId::Border
            | ShorthandId::BorderTop
            | ShorthandId::BorderRight
            | ShorthandId::BorderBottom
            | ShorthandId::BorderLeft => stylo == "medium",
            ShorthandId::BorderBlock | ShorthandId::BorderInline => {
                let [start, end] = border_sides(shorthand);
                stylo == "medium"
                    || start.longhands().zip(end.longhands()).any(|(start, end)| {
                        self.stylo_value(&PropertyId::NonCustom(start.into()))
                            != self.stylo_value(&PropertyId::NonCustom(end.into()))
                    })
            }
            _ => false,
        }
    }

    /// `css` with the border shorthands Chromium leaves unserialized (see
    /// `chromium_omits_border`) written as Chromium falls back to: `border` as
    /// `border-width`, `border-style`, `border-color` and `border-image`, `border-block`
    /// and `border-inline` as their two sides, and a side as its longhands.
    fn chromium_border_fallback(&self, css: String) -> String {
        rewrite_declarations(css, |name, value, priority| {
            if !name.starts_with("border") {
                return None;
            }
            let shorthand = Self::property_id(name)?.as_shorthand().ok()?;
            if !self.chromium_omits_border(shorthand, value) {
                return None;
            }
            let parts: Vec<NonCustomPropertyId> = match shorthand {
                ShorthandId::Border => [
                    ShorthandId::BorderWidth,
                    ShorthandId::BorderStyle,
                    ShorthandId::BorderColor,
                    ShorthandId::BorderImage,
                ]
                .map(Into::into)
                .to_vec(),
                ShorthandId::BorderBlock | ShorthandId::BorderInline => {
                    border_sides(shorthand).map(Into::into).to_vec()
                }
                _ => shorthand.longhands().map(Into::into).collect(),
            };
            let parts: Vec<String> = parts
                .into_iter()
                .map(|part| {
                    let value = self.stylo_value(&PropertyId::NonCustom(part));
                    format!("{}: {value}{priority}", part.name())
                })
                .collect();
            Some(parts.join("; "))
        })
    }

    /// The `text-emphasis` shorthand as Chromium serializes it, which leaves out the color
    /// when the source did (Stylo writes `filled currentcolor` for `filled`). `None` when
    /// Stylo's serialization needs no change.
    fn chromium_text_emphasis(&self) -> Option<String> {
        if !super::profile::is_chromium() {
            return None;
        }
        if !self.implicit.contains(&LonghandId::TextEmphasisColor) {
            return None;
        }
        let stylo = self.stylo_value(&PropertyId::NonCustom(ShorthandId::TextEmphasis.into()));
        stylo
            .strip_suffix(" currentcolor")
            .filter(|style| !style.is_empty())
            .map(str::to_owned)
    }

    /// The `background` shorthand as Chromium 158 serializes it: in each layer the
    /// components the source gave, even those with their initial value
    /// (`transparent`, `none`, `repeat`), in Chromium's longhand order, with the color in
    /// the last layer and `none` for a layer that gave none. Stylo instead leaves out
    /// every component with its initial value, as Chromium 160 does. `None` when Stylo's
    /// value is right: no shorthand in the source set the layers, the longhands don't
    /// make one shorthand, or it is a CSS-wide keyword or a pending substitution.
    fn chromium_background(&self) -> Option<String> {
        if self.background_layers.is_empty() || !super::profile::is_chromium() {
            return None;
        }
        let stylo = self.stylo_value(&PropertyId::NonCustom(ShorthandId::Background.into()));
        if stylo.is_empty() || super::is_css_wide_keyword(&stylo) {
            return None;
        }
        let mut values = Vec::with_capacity(BACKGROUND_LONGHANDS.len());
        for longhand in BACKGROUND_LONGHANDS {
            let (declaration, _) = self
                .block()
                .get(PropertyDeclarationId::Longhand(longhand))?;
            if matches!(declaration, PropertyDeclaration::WithVariables(_)) {
                return None;
            }
            values.push(self.stylo_value(&PropertyId::NonCustom(longhand.into())));
        }
        let layers = self.background_layers.len();
        let items: Vec<Vec<&str>> = values
            .iter()
            .zip(BACKGROUND_LONGHANDS)
            .map(|(value, longhand)| match longhand {
                LonghandId::BackgroundColor => Some(vec![value.as_str()]),
                _ => layer_items(value).filter(|items| items.len() == layers),
            })
            .collect::<Option<_>>()?;
        let mut out = String::new();
        for (layer, mask) in self.background_layers.iter().enumerate() {
            let last = layer + 1 == layers;
            let mut parts: Vec<&str> = Vec::new();
            for (i, longhand) in BACKGROUND_LONGHANDS.iter().enumerate() {
                if mask & (1 << i) == 0 {
                    continue;
                }
                match longhand {
                    LonghandId::BackgroundColor if !last => continue,
                    LonghandId::BackgroundColor => parts.push(items[i][0]),
                    LonghandId::BackgroundSize => {
                        // A size needs a position before it.
                        if mask & 0b110 == 0 {
                            parts.push("0% 0%");
                        }
                        parts.push("/");
                        parts.push(items[i][layer]);
                    }
                    _ => parts.push(items[i][layer]),
                }
            }
            if layer > 0 {
                out.push_str(", ");
            }
            if parts.is_empty() {
                out.push_str("none");
            } else {
                out.push_str(&parts.join(" "));
            }
        }
        Some(out)
    }

    /// `background-position-x` and `-y` as Chromium 158 reads them when the shorthand
    /// left the position out of some of several layers, which `background-position`
    /// can't serialize. `None` otherwise.
    fn chromium_position_layers(&self) -> Option<(String, String)> {
        if self.background_layers.len() < 2 {
            return None;
        }
        let x = self.chromium_background_longhand(LonghandId::BackgroundPositionX);
        let y = self.chromium_background_longhand(LonghandId::BackgroundPositionY);
        if x.is_none() && y.is_none() {
            return None;
        }
        let read = |value: Option<String>, longhand: LonghandId| {
            value.unwrap_or_else(|| self.stylo_value(&PropertyId::NonCustom(longhand.into())))
        };
        Some((
            read(x, LonghandId::BackgroundPositionX),
            read(y, LonghandId::BackgroundPositionY),
        ))
    }

    /// A `background` list longhand's value as Chromium 158 reads it when the shorthand
    /// left it out of some layers: `initial` for each of those layers (`none, initial`).
    /// `None` when no layer left it out or Stylo's value is right (see
    /// `chromium_background`).
    fn chromium_background_longhand(&self, longhand: LonghandId) -> Option<String> {
        let bit = background_bit(longhand)?;
        if longhand == LonghandId::BackgroundColor
            || self.background_layers.iter().all(|mask| mask & bit != 0)
            || !super::profile::is_chromium()
        {
            return None;
        }
        let value = self.stylo_value(&PropertyId::NonCustom(longhand.into()));
        let items = layer_items(&value)?;
        if items.len() != self.background_layers.len() {
            return None;
        }
        let items: Vec<&str> = items
            .iter()
            .zip(&self.background_layers)
            .map(|(item, mask)| if mask & bit == 0 { "initial" } else { item })
            .collect();
        Some(items.join(", "))
    }

    /// The `outline` shorthand as Chromium serializes it: the components the source gave
    /// (Stylo leaves out the ones with their initial value), in color, style, width
    /// order. `None` when the block does not hold the whole shorthand.
    fn chromium_outline(&self) -> Option<String> {
        if !super::profile::is_chromium() {
            return None;
        }
        const LONGHANDS: [LonghandId; 3] = [
            LonghandId::OutlineColor,
            LonghandId::OutlineStyle,
            LonghandId::OutlineWidth,
        ];
        if !self.outline_from_source
            || !LONGHANDS
                .iter()
                .all(|l| self.block().contains(PropertyDeclarationId::Longhand(*l)))
        {
            return None;
        }
        // Stylo's value is right when it is empty (the longhands differ in priority) or
        // a CSS-wide keyword (`outline: initial`).
        let stylo = self.stylo_value(&PropertyId::NonCustom(ShorthandId::Outline.into()));
        if stylo.is_empty() || super::is_css_wide_keyword(&stylo) {
            return None;
        }
        let explicit: Vec<String> = LONGHANDS
            .iter()
            .filter(|l| !self.implicit.contains(l))
            .map(|l| self.stylo_value(&PropertyId::NonCustom((*l).into())))
            .collect();
        (!explicit.is_empty()).then(|| explicit.join(" "))
    }

    /// `transform-origin` without the zero z offset Stylo always serializes, when the
    /// source left it out, as Chromium serializes it (Firefox keeps the offset).
    fn transform_origin_without_depth(&self) -> Option<String> {
        if !self.origin_without_depth || !super::profile::is_chromium() {
            return None;
        }
        let value = self.stylo_value(&PropertyId::NonCustom(LonghandId::TransformOrigin.into()));
        value.strip_suffix(" 0px").map(str::to_owned)
    }

    /// The value of `longhand` as Chromium serializes it where it keeps the form the
    /// source gave and Stylo doesn't: two-argument transform functions and unitless SVG
    /// lengths. `None` when Stylo's serialization needs no change.
    fn chromium_source_form(&self, longhand: LonghandId) -> Option<String> {
        let (unitless, shift) = match longhand {
            LonghandId::Transform => {
                if self.transform_arguments == 0 {
                    return None;
                }
                let stylo = self.stylo_value(&PropertyId::NonCustom(longhand.into()));
                return chromium_transform_arguments(&stylo, self.transform_arguments);
            }
            LonghandId::StrokeWidth => (self.unitless & 1, 0),
            LonghandId::StrokeDashoffset => (self.unitless & 2, 1),
            LonghandId::StrokeDasharray => (self.unitless & !3, 2),
            _ => return None,
        };
        if unitless == 0 {
            return None;
        }
        let stylo = self.stylo_value(&PropertyId::NonCustom(longhand.into()));
        chromium_unitless(&stylo, unitless >> shift)
    }

    fn stylo_value(&self, id: &PropertyId) -> String {
        let mut value = CssStringWriter::new();
        let _ = self.block().property_value_to_css(id, &mut value);
        value
    }

    /// The `animation-duration` list, with `auto` for the layers that left it out.
    fn chromium_animation_durations(&self) -> Option<Vec<String>> {
        if !super::profile::is_chromium() {
            return None;
        }
        let durations =
            self.stylo_value(&PropertyId::NonCustom(LonghandId::AnimationDuration.into()));
        let durations = split_list(&durations);
        if durations.is_empty() {
            return None;
        }
        Some(
            durations
                .iter()
                .enumerate()
                .map(|(i, d)| {
                    if self.auto_durations.get(i) == Some(&true) {
                        "auto".to_owned()
                    } else {
                        (*d).to_owned()
                    }
                })
                .collect(),
        )
    }

    /// The `animation` shorthand as Chromium serializes it: every component of every
    /// layer, in Chromium's order.
    fn chromium_animation(&self) -> Option<String> {
        use LonghandId as L;
        let durations = self.chromium_animation_durations()?;
        let others = [
            L::AnimationTimingFunction,
            L::AnimationDelay,
            L::AnimationIterationCount,
            L::AnimationDirection,
            L::AnimationFillMode,
            L::AnimationPlayState,
            L::AnimationName,
        ]
        .map(|l| self.stylo_value(&PropertyId::NonCustom(l.into())));
        let others: Vec<Vec<&str>> = others.iter().map(|list| split_list(list)).collect();
        if others.iter().any(|list| list.len() != durations.len()) {
            return None;
        }
        let layers: Vec<String> = (0..durations.len())
            .map(|i| {
                std::iter::once(durations[i].as_str())
                    .chain(others.iter().map(|list| list[i]))
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .collect();
        Some(layers.join(", "))
    }

    fn property_id(name: &str) -> Option<PropertyId> {
        PropertyId::parse_enabled_for_all_content(name).ok()
    }

    pub fn property_value(&self, name: &str) -> String {
        if let Some(longhands) = super::carried::longhands(name) {
            let values: Vec<String> = longhands
                .iter()
                .map(|longhand| {
                    self.stylo_value(&Self::custom_id(&super::carried::carrier(longhand)))
                })
                .map(|value| value.trim().to_owned())
                .collect();
            return super::carried::combine(&values).unwrap_or_default();
        }
        let Some(id) = Self::property_id(name) else {
            return String::new();
        };
        if id == Self::carrier_id() {
            return String::new();
        }
        if name.eq_ignore_ascii_case("pointer-events") {
            // The carrier's keyword, unless Stylo holds `none`, which has no carrier.
            let carried = self.stylo_value(&Self::carrier_id());
            if !carried.is_empty() && self.stylo_value(&id) != "none" {
                return carried;
            }
        }
        if let PropertyId::NonCustom(non_custom) = &id {
            let all_implicit = match (non_custom.as_longhand(), non_custom.as_shorthand()) {
                (Some(longhand), _) => self.is_implicit(longhand),
                (None, Some(shorthand)) => shorthand
                    .longhands()
                    .all(|longhand| self.is_implicit(longhand)),
                (None, None) => false,
            };
            if all_implicit {
                return "initial".to_owned();
            }
        }
        let value = self.stylo_value(&id);
        if value.is_empty() {
            return value;
        }
        let PropertyId::NonCustom(non_custom) = &id else {
            return value;
        };
        if let Some(longhand) = non_custom.as_longhand() {
            return match longhand {
                LonghandId::AnimationDuration => self
                    .chromium_animation_durations()
                    .map_or(value, |durations| durations.join(", ")),
                LonghandId::TransformOrigin => {
                    self.transform_origin_without_depth().unwrap_or(value)
                }
                _ => self
                    .chromium_background_longhand(longhand)
                    .or_else(|| self.chromium_source_form(longhand))
                    .unwrap_or(value),
            };
        }
        match non_custom.as_shorthand() {
            Some(ShorthandId::Background) => self.chromium_background().unwrap_or(value),
            // Chromium 158 can't write a layer's `initial` in the shorthand.
            Some(ShorthandId::BackgroundPosition) if self.chromium_position_layers().is_some() => {
                String::new()
            }
            Some(ShorthandId::Animation) => self.chromium_animation().unwrap_or(value),
            Some(ShorthandId::Outline) => self.chromium_outline().unwrap_or(value),
            Some(ShorthandId::TextEmphasis) => self.chromium_text_emphasis().unwrap_or(value),
            Some(shorthand) if self.chromium_omits_border(shorthand, &value) => String::new(),
            _ => value,
        }
    }

    pub fn property_priority(&self, name: &str) -> &'static str {
        if let Some(longhands) = super::carried::longhands(name) {
            let important = longhands.iter().all(|longhand| {
                self.block()
                    .property_priority(&Self::custom_id(&super::carried::carrier(longhand)))
                    .important()
            });
            return if important { "important" } else { "" };
        }
        match Self::property_id(name) {
            Some(id) if self.block().property_priority(&id).important() => "important",
            _ => "",
        }
    }

    /// CSSOM setProperty with a non-empty value: an existing declaration keeps its
    /// position.
    pub fn set_property(&mut self, name: &str, value: &str, important: bool) -> SetResult {
        if super::carried::is_carried(name) {
            let Some(sides) = super::carried::expand(name, value) else {
                return SetResult::Invalid;
            };
            let mut result = SetResult::Unchanged;
            let precedence: Vec<(String, &str)> = sides
                .iter()
                .flat_map(|(longhand, _)| super::carried::precedence(longhand))
                .collect();
            let carriers = sides
                .into_iter()
                .map(|(longhand, side)| (super::carried::carrier(longhand), side))
                .chain(
                    precedence
                        .into_iter()
                        .map(|(pair, value)| (pair, value.to_owned())),
                );
            for (carrier, value) in carriers {
                match self.set_one(&carrier, &value, important) {
                    SetResult::Invalid => return SetResult::Invalid,
                    SetResult::Changed => result = SetResult::Changed,
                    SetResult::Unchanged => {}
                }
            }
            if result == SetResult::Changed {
                self.write_back();
            }
            return result;
        }
        if name.eq_ignore_ascii_case("pointer-events") {
            // Stylo's Servo build parses only auto and none: keep the keyword in the
            // carrier, as stylesheets do.
            let keyword = value.trim().to_ascii_lowercase();
            let svg = super::is_svg_pointer_events_keyword(&keyword);
            let value = if svg { "auto" } else { value };
            let result = self.set_one(name, value, important);
            if result == SetResult::Invalid {
                return result;
            }
            if !svg && keyword != "auto" && !super::is_css_wide_keyword(&keyword) {
                // `none` and `var()` need no carrier (see `carry_pointer_events`).
                let carrier = Self::carrier_id();
                let result = match self.block.first_declaration_to_remove(&carrier) {
                    Some(first) => {
                        self.block.remove_property(&carrier, first);
                        SetResult::Changed
                    }
                    None => result,
                };
                if result == SetResult::Changed {
                    self.write_back();
                }
                return result;
            }
            let carrier = self.set_one(super::POINTER_EVENTS_CARRIER, &keyword, important);
            let result = if carrier == SetResult::Changed {
                SetResult::Changed
            } else {
                result
            };
            self.write_back();
            return result;
        }
        let result = self.set_one(name, value, important);
        if result == SetResult::Changed {
            self.write_back();
        }
        result
    }

    fn set_one(&mut self, name: &str, value: &str, important: bool) -> SetResult {
        let Some(id) = Self::property_id(name) else {
            return SetResult::Invalid;
        };
        let url = url_data();
        let mut source = SourcePropertyDeclaration::default();
        if !parse_value_into(&mut source, id.clone(), value, &url) {
            return SetResult::Invalid;
        }
        self.materialize();
        let forms = (
            self.transform_arguments,
            self.unitless,
            self.origin_without_depth,
        );
        let layers_changed = self.note_source(&id, value, &mut source, &url);
        // The same value in another form (`2` for `2px`) serializes differently, and so
        // does `background: none` after `background: transparent`.
        let form_changed = layers_changed
            || forms
                != (
                    self.transform_arguments,
                    self.unitless,
                    self.origin_without_depth,
                );
        let importance = if important {
            Importance::Important
        } else {
            Importance::Normal
        };
        let mut updates = Default::default();
        if !self
            .block
            .prepare_for_update(&source, importance, &mut updates)
        {
            return if form_changed {
                SetResult::Changed
            } else {
                SetResult::Unchanged
            };
        }
        self.block.update(source.drain(), importance, &mut updates);
        SetResult::Changed
    }

    /// CSSOM removeProperty: the removed value, or "". Like Chromium, removing a
    /// shorthand returns "".
    pub fn remove_property(&mut self, name: &str) -> String {
        self.materialize();
        if let Some(longhands) = super::carried::longhands(name) {
            let previous = if longhands.len() == 1 {
                self.property_value(name)
            } else {
                String::new()
            };
            let mut removed = false;
            for longhand in longhands {
                let id = Self::custom_id(&super::carried::carrier(longhand));
                if let Some(first) = self.block.first_declaration_to_remove(&id) {
                    self.block.remove_property(&id, first);
                    removed = true;
                }
                // The pairs this longhand set last (a later declaration of the other
                // side of a pair owns it now).
                for (pair, value) in super::carried::precedence(longhand) {
                    let id = Self::custom_id(&pair);
                    let current = self.stylo_value(&id);
                    let ours = match current.trim() {
                        "l" => value == "l",
                        _ => value != "l",
                    };
                    if let Some(first) = self.block.first_declaration_to_remove(&id) {
                        if ours {
                            self.block.remove_property(&id, first);
                        }
                    }
                }
            }
            if removed {
                self.write_back();
            }
            return previous;
        }
        let Some(id) = Self::property_id(name) else {
            return String::new();
        };
        let previous = if id.is_shorthand() {
            String::new()
        } else {
            self.property_value(name)
        };
        if let Some(first) = self.block.first_declaration_to_remove(&id) {
            self.block.remove_property(&id, first);
        }
        if name.eq_ignore_ascii_case("pointer-events") {
            let carrier = Self::carrier_id();
            if let Some(first) = self.block.first_declaration_to_remove(&carrier) {
                self.block.remove_property(&carrier, first);
            }
        }
        self.write_back();
        let block = &self.block;
        self.implicit
            .retain(|l| block.contains(PropertyDeclarationId::Longhand(*l)));
        if !BACKGROUND_LONGHANDS
            .iter()
            .any(|l| block.contains(PropertyDeclarationId::Longhand(*l)))
        {
            self.background_layers.clear();
        }
        if !block.contains(PropertyDeclarationId::Longhand(
            LonghandId::AnimationDuration,
        )) {
            self.auto_durations.clear();
        }
        previous
    }

    /// The number of longhand and custom property declarations (CSSOM `length`).
    pub fn length(&self) -> usize {
        let declarations = self.block().declarations();
        declarations.len() - declarations.iter().filter(|d| Self::is_carrier(d)).count()
    }

    pub fn item(&self, index: usize) -> String {
        self.block()
            .declarations()
            .iter()
            .filter(|d| !Self::is_carrier(d))
            .nth(index)
            .map(|d| {
                let name = d.id().name();
                match &d.id() {
                    PropertyDeclarationId::Custom(_) => super::carried::carried_name(&name)
                        .map_or_else(|| name.into_owned(), str::to_owned),
                    _ => name.into_owned(),
                }
            })
            .unwrap_or_default()
    }
}

/// Parses a declaration list into `Declarations`, one declaration at a time, the way
/// Stylo's own declaration list parser does.
struct ListParser<'a, 'b> {
    context: &'a mut ParserContext<'b>,
    declarations: &'a mut Declarations,
    source: SourcePropertyDeclaration,
    url: &'a UrlExtraData,
    /// The declarations parsed, duplicates included, counting a shorthand's longhands.
    parsed: usize,
    /// How many of them were custom properties.
    custom: usize,
}

impl<'i> DeclarationParser<'i> for ListParser<'_, '_> {
    type Declaration = ();
    type Error = StyleParseErrorKind;

    fn parse_value(
        &mut self,
        name: CowRcStr<'i>,
        input: &mut Parser<'i>,
        _declaration_start: &ParserState,
    ) -> Result<(), ParseError> {
        let id = PropertyId::parse(&name, self.context)
            .map_err(|()| ParseError::custom(StyleParseErrorKind::UnknownProperty))?;
        let start = input.position();
        input.parse_until_before(Delimiter::Bang, |input| {
            PropertyDeclaration::parse_into(&mut self.source, id.clone(), self.context, input)
        })?;
        let value = input.slice_from(start).trim().to_owned();
        let importance = match input.try_parse(parse_important) {
            Ok(()) => Importance::Important,
            Err(_) => Importance::Normal,
        };
        if let Err(error) = input.expect_exhausted() {
            self.source.clear();
            return Err(error.into());
        }
        self.parsed += self.source.declarations.len();
        // A normal declaration doesn't replace an important one before it, so it says
        // nothing about the source of the value the block keeps.
        let mut ignored = 0;
        if importance == Importance::Normal {
            let block = &self.declarations.block;
            self.source.declarations.retain(|declaration| {
                let PropertyDeclarationId::Longhand(longhand) = declaration.id() else {
                    return true;
                };
                let important = block
                    .get(PropertyDeclarationId::Longhand(longhand))
                    .is_some_and(|(_, importance)| importance.important());
                if important {
                    ignored |= background_bit(longhand).unwrap_or(0);
                }
                !important
            });
        }
        if !self.source.declarations.is_empty() {
            self.declarations
                .note_source(&id, &value, &mut self.source, self.url);
            for mask in &mut self.declarations.background_layers {
                *mask |= ignored;
            }
        }
        if matches!(id, PropertyId::Custom(_)) {
            self.custom += 1;
        }
        self.declarations
            .block
            .extend(self.source.drain(), importance);
        Ok(())
    }
}

impl<'i> AtRuleParser<'i> for ListParser<'_, '_> {
    type Prelude = ();
    type AtRule = ();
    type Error = StyleParseErrorKind;
}

impl<'i> QualifiedRuleParser<'i> for ListParser<'_, '_> {
    type Prelude = ();
    type QualifiedRule = ();
    type Error = StyleParseErrorKind;
}

impl<'i> RuleBodyItemParser<'i, (), StyleParseErrorKind> for ListParser<'_, '_> {
    fn parse_declarations(&self) -> bool {
        true
    }
    fn parse_qualified(&self) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(css: &str) -> Declarations {
        let mut declarations = Declarations::new();
        declarations.set_css_text(css);
        declarations
    }

    #[test]
    fn serializes_without_shorthands_as_to_css_does() {
        let cases = [
            "width: 1px",
            "color: red; width: 1px !important; --a: 1",
            "top: 1px; left: 2px; position: absolute",
            "top: 1px; right: 2px; bottom: 3px; left: 4px",
            "margin-top: 1px; margin-right: 1px; margin-bottom: 1px",
            "margin-top: 1px; margin-right: 1px; margin-bottom: 1px; margin-left: 1px",
            "margin-top: 1px !important; margin-right: 1px; margin-bottom: 1px; margin-left: 1px",
            "margin-top: 1px; margin-inline-start: 2px; margin-right: 1px; margin-bottom: 1px; margin-left: 1px",
            "border: 1px solid red; color: blue",
            "border-top-width: 1px; border-top-style: solid",
            "overflow-x: hidden; overflow-y: auto",
            "transform: translateX(1px); opacity: 0.5; transition: opacity 1s",
            "color: blue; width: 1px; transform: translateX(1px); top: 1px; left: 3px; position: absolute",
            "-webkit-transform: scale(2); -webkit-box-flex: 1",
            "font: 12px serif",
            "font-size: 12px; font-family: serif",
            "flex: 1; display: flex; gap: 2px",
            "grid-template-columns: 1fr 1fr; inset-inline-start: 0",
            "all: initial",
            "all: unset; color: red",
            "--x: 1; --y: calc(1px + 2px)",
            "",
        ];
        for css in cases {
            let declarations = parsed(css);
            let mut expected = CssStringWriter::new();
            let _ = declarations.block.to_css(&mut expected);
            let mut fast = CssStringWriter::new();
            if serialize_without_shorthands(&declarations.block, &mut fast) {
                assert_eq!(fast, expected, "{css}");
            } else {
                assert!(fast.is_empty(), "{css}");
            }
        }
        // The common inline-style cases take the fast path.
        let mut out = CssStringWriter::new();
        assert!(serialize_without_shorthands(
            &parsed("top: 1px; left: 2px; width: 3px; transform: none").block,
            &mut out
        ));
        let mut out = CssStringWriter::new();
        assert!(!serialize_without_shorthands(
            &parsed("margin: 1px").block,
            &mut out
        ));
    }

    #[test]
    fn serializes_like_chromium() {
        let cases = [
            ("color: #FF0000", "color: rgb(255, 0, 0);"),
            ("margin: 0px 0px 0px 0px", "margin: 0px;"),
            ("color: notacolor; width: 5px", "width: 5px;"),
            ("COLOR: RED", "color: red;"),
            (
                "font-family: Helvetica Neue, 'Segoe UI', sans-serif",
                "font-family: \"Helvetica Neue\", \"Segoe UI\", sans-serif;",
            ),
            ("font-family: 'Arial'", "font-family: Arial;"),
            ("outline: 2px solid", "outline: solid 2px;"),
            ("}{ color: red; width: 1px", ""),
            (
                "transform-origin: center 0",
                "transform-origin: center 0px;",
            ),
            ("transform-origin: left", "transform-origin: left center;"),
            ("word-break: break-word", "word-break: break-word;"),
            (
                "transform-origin: center 0 0",
                "transform-origin: center 0px 0px;",
            ),
            (
                "transform-origin: center 0 1px",
                "transform-origin: center 0px 1px;",
            ),
        ];
        for (input, expected) in cases {
            assert_eq!(parsed(input).css_text(), expected, "{input}");
        }
    }

    #[test]
    fn holds_carried_gecko_only_properties() {
        let mut block =
            parsed("scroll-margin: 4px; color: red; scrollbar-gutter: stable both-edges");
        assert_eq!(
            block.css_text(),
            "scroll-margin: 4px; color: red; scrollbar-gutter: stable both-edges;"
        );
        assert_eq!(block.property_value("scroll-margin-top"), "4px");
        assert_eq!(block.property_value("scroll-margin"), "4px");
        assert_eq!(block.length(), 6);
        assert_eq!(block.item(0), "scroll-margin-top");
        assert_eq!(block.item(5), "scrollbar-gutter");
        assert_eq!(
            block.set_property("scroll-margin-left", "1px", false),
            SetResult::Changed
        );
        assert_eq!(block.property_value("scroll-margin"), "4px 4px 4px 1px");
        assert_eq!(block.remove_property("scroll-margin"), "");
        assert_eq!(block.property_value("scroll-margin-top"), "");
        assert_eq!(
            block.set_property("content-visibility", "auto", true),
            SetResult::Changed
        );
        assert_eq!(block.property_priority("content-visibility"), "important");
        assert_eq!(
            block.css_text(),
            "color: red; scrollbar-gutter: stable both-edges; content-visibility: auto !important;"
        );
    }

    #[test]
    fn carries_declarations_as_chromium_parses_them() {
        // Names in any case, `! important` and comments, canonical values, and four sides
        // folded into their shorthand wherever they are in the block.
        let block = parsed(
            "RESIZE: both ! important; Scroll-Margin-Top: 0; overflow-anchor: none /* c */; \
             field-sizing:/**/content; scroll-margin-right: 4PX; color: red; \
             scroll-margin-bottom: calc(1px + 2px); scroll-margin-left: +.5em",
        );
        assert_eq!(
            block.css_text(),
            "scroll-margin: 0px 4px calc(3px) 0.5em; overflow-anchor: none; \
             field-sizing: content; color: red; resize: both !important;"
        );
        assert_eq!(block.property_priority("resize"), "important");
        // A custom property's value is left alone, braces and all.
        let block = parsed("--x: {resize: both}; --z: a{pointer-events: all}");
        assert_eq!(block.property_value("--x"), "{resize: both}");
        assert_eq!(block.property_value("--z"), "a{pointer-events: all}");
        assert_eq!(
            block.css_text(),
            "--x: {resize: both}; --z: a{pointer-events: all};"
        );
    }

    #[test]
    fn holds_contain_intrinsic_size_and_stop_opacity() {
        let mut block = parsed("contain-intrinsic-size: AUTO 10PX none");
        assert_eq!(block.css_text(), "contain-intrinsic-size: auto 10px none;");
        assert_eq!(block.property_value("contain-intrinsic-width"), "auto 10px");
        assert_eq!(block.property_value("contain-intrinsic-height"), "none");
        for (value, read) in [
            ("100px", "100px"),
            ("10px 20px", "10px 20px"),
            ("0", "0px"),
            ("10px auto 20px", "10px auto 20px"),
            ("none none", "none"),
        ] {
            block.set_property("contain-intrinsic-size", value, false);
            assert_eq!(
                block.property_value("contain-intrinsic-size"),
                read,
                "{value}"
            );
        }
        for invalid in ["-1px", "10%", "auto", "auto auto", "1px 2px 3px"] {
            assert_eq!(
                block.set_property("contain-intrinsic-size", invalid, false),
                SetResult::Invalid,
                "{invalid}"
            );
        }
        let mut block = parsed("stop-opacity: 50%");
        assert_eq!(block.property_value("stop-opacity"), "0.5");
        block.set_property("stop-opacity", "1.5", false);
        assert_eq!(block.css_text(), "stop-opacity: 1.5;");
        assert_eq!(
            super::super::carried::computed("stop-opacity", "1.5").as_deref(),
            Some("1")
        );
    }

    #[test]
    fn carries_pointer_events_keywords_only() {
        let mut block = parsed("Pointer-Events: ALL; pointer-events: none");
        // `none` needs no carrier, and the earlier keyword's goes with the declaration.
        assert_eq!(block.css_text(), "pointer-events: none;");
        assert_eq!(block.property_value("pointer-events"), "none");
        assert_eq!(block.length(), 1);
        block.set_property("pointer-events", "bounding-box", false);
        assert_eq!(block.property_value("pointer-events"), "bounding-box");
        block.set_property("pointer-events", "none", false);
        assert_eq!(block.property_value("pointer-events"), "none");
        assert_eq!(block.css_text(), "pointer-events: none;");
        block.set_property("pointer-events", "var(--PE)", false);
        assert_eq!(block.property_value("pointer-events"), "var(--PE)");
    }

    #[test]
    fn puts_important_declarations_last_like_chromium() {
        for (css, text) in [
            (
                "color: red !important; width: 1px; height: 2px !important; top: 0",
                "width: 1px; top: 0px; color: red !important; height: 2px !important;",
            ),
            (
                "margin: 1px !important; color: red",
                "color: red; margin: 1px !important;",
            ),
            // Chromium's fast path keeps two declarations of different properties as
            // they are; custom properties count as one property.
            (
                "color: red !important; width: 1px",
                "color: red !important; width: 1px;",
            ),
            ("--a: 1 !important; --b: 2", "--b: 2; --a: 1 !important;"),
        ] {
            assert_eq!(parsed(css).css_text(), text, "{css}");
        }
    }

    #[test]
    fn orders_longhands_like_chromium() {
        let items = |css: &str| {
            let block = parsed(css);
            (0..block.length())
                .map(|i| block.item(i))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            items("grid-area: 1 / 2 / 3 / 4"),
            [
                "grid-row-start",
                "grid-column-start",
                "grid-row-end",
                "grid-column-end"
            ]
        );
        assert_eq!(
            items("text-decoration: underline"),
            [
                "text-decoration-line",
                "text-decoration-thickness",
                "text-decoration-style",
                "text-decoration-color"
            ]
        );
        let mut block = parsed("background: red; transition: opacity 1s");
        block.remove_property("background-color");
        block.remove_property("transition-delay");
        assert_eq!(
            block.css_text(),
            "background-image: initial; background-position: initial; \
             background-size: initial; background-repeat: initial; \
             background-attachment: initial; background-origin: initial; \
             background-clip: initial; transition-behavior: normal; transition-duration: 1s; \
             transition-timing-function: ease; transition-property: opacity;"
        );
    }

    #[test]
    fn keeps_the_source_form_chromium_keeps() {
        let mut block = parsed("transform: translate(1px, 0) scale(1,1) skew(10deg, 0) scale(2)");
        assert_eq!(
            block.property_value("transform"),
            "translate(1px, 0px) scale(1, 1) skew(10deg, 0deg) scale(2)"
        );
        assert_eq!(
            block.css_text(),
            "transform: translate(1px, 0px) scale(1, 1) skew(10deg, 0deg) scale(2);"
        );
        block.set_property("stroke-dasharray", "0, 78.5", false);
        block.set_property("stroke-width", "2", false);
        assert_eq!(block.property_value("stroke-dasharray"), "0, 78.5");
        assert_eq!(block.property_value("stroke-width"), "2");
        // The same value with a unit is a change for CSSOM.
        assert_eq!(
            block.set_property("stroke-width", "2px", false),
            SetResult::Changed
        );
        assert_eq!(block.property_value("stroke-width"), "2px");
        block.set_property("stroke-dasharray", "1px 2", false);
        assert_eq!(block.property_value("stroke-dasharray"), "1px, 2");
    }

    #[test]
    fn keeps_two_argument_transforms_next_to_non_ascii_text() {
        // With `var()` the value stays as written, so a non-ASCII character can end the
        // text before a function's `(`.
        let block = parsed("transform: translate(1px, 0) var(--a) é(1)");
        assert_eq!(
            block.property_value("transform"),
            "translate(1px, 0) var(--a) é(1)"
        );
    }

    #[test]
    fn keeps_quoted_family_names_that_read_as_keywords() {
        let block = parsed("font-family: 'sans-serif', 'Arial', 'inherit', 'emoji'");
        assert_eq!(
            block.property_value("font-family"),
            "\"sans-serif\", Arial, \"inherit\", emoji"
        );
    }

    #[test]
    fn serializes_text_emphasis_like_chromium() {
        for (css, text, value) in [
            ("text-emphasis: filled", "text-emphasis: filled;", "filled"),
            (
                "text-emphasis: filled red",
                "text-emphasis: filled red;",
                "filled red",
            ),
            (
                "text-emphasis: open dot currentcolor",
                "text-emphasis: open dot currentcolor;",
                "open dot currentcolor",
            ),
        ] {
            let mut declarations = Declarations::new();
            declarations.set_css_text(css);
            assert_eq!(declarations.css_text(), text, "{css}");
            assert_eq!(declarations.property_value("text-emphasis"), value, "{css}");
        }
        let mut declarations = Declarations::new();
        declarations.set_css_text("text-emphasis: filled");
        assert_eq!(
            declarations.property_value("text-emphasis-color"),
            "initial"
        );
        assert_eq!(declarations.property_value("text-emphasis-style"), "filled");
    }

    #[test]
    fn serializes_outline_like_chromium() {
        let cases = [
            ("outline: none 0", "outline: none 0px;", "none 0px"),
            ("outline: initial", "outline: initial;", "initial"),
            (
                "outline: none; outline-width: 3px",
                "outline: none 3px;",
                "none 3px",
            ),
            (
                "outline: none; outline-color: red",
                "outline: red none;",
                "red none",
            ),
            ("outline: 2px dotted", "outline: dotted 2px;", "dotted 2px"),
        ];
        for (input, css_text, value) in cases {
            let block = parsed(input);
            assert_eq!(block.css_text(), css_text, "{input}");
            assert_eq!(block.property_value("outline"), value, "{input}");
        }
        let mut partial = parsed("outline: none");
        partial.remove_property("outline-style");
        assert_eq!(
            partial.css_text(),
            "outline-color: initial; outline-width: initial;"
        );
    }

    #[test]
    fn serializes_initial_borders_like_chromium() {
        // (input, cssText, shorthand, its value)
        let cases = [
            (
                "border: none",
                "border-width: medium; border-style: none; border-color: currentcolor; \
                 border-image: none;",
                "border",
                "",
            ),
            (
                "color: red; border: medium none currentcolor !important; width: 1px",
                "color: red; width: 1px; border-width: medium !important; \
                 border-style: none !important; border-color: currentcolor !important; \
                 border-image: none !important;",
                "border-top",
                "",
            ),
            (
                "border-top: none; border-left: 1px",
                "border-top-width: medium; border-top-style: none; \
                 border-top-color: currentcolor; border-left: 1px;",
                "border-top",
                "",
            ),
            // Chromium writes each side as `medium none currentcolor` here: it keeps the
            // components a logical side was given, which Stylo's side value doesn't.
            (
                "border-inline: none",
                "border-inline-start: medium; border-inline-end: medium;",
                "border-inline",
                "",
            ),
            (
                "border-block-start: 1px; border-block-end: 2px",
                "border-block-start: 1px; border-block-end: 2px;",
                "border-block",
                "",
            ),
            ("border: 2px none", "border: 2px;", "border", "2px"),
            ("border: none red", "border: red;", "border", "red"),
            ("border-top: 0", "border-top: 0px;", "border-top", "0px"),
            (
                "border-block: solid",
                "border-block: solid;",
                "border-block",
                "solid",
            ),
            ("border: initial", "border: initial;", "border", "initial"),
        ];
        for (input, css_text, shorthand, value) in cases {
            let block = parsed(input);
            assert_eq!(block.css_text(), css_text, "{input}");
            assert_eq!(block.property_value(shorthand), value, "{input}");
        }
        let border = parsed("border: none");
        assert_eq!(border.property_value("border-width"), "medium");
        assert_eq!(border.property_value("border-image"), "none");
    }

    #[test]
    fn reports_omitted_longhands_as_initial() {
        let outline = parsed("outline: 2px solid");
        assert_eq!(outline.property_value("outline-color"), "initial");
        assert_eq!(outline.property_value("outline-style"), "solid");
        assert_eq!(outline.property_value("outline-width"), "2px");
        let none = parsed("outline: none");
        assert_eq!(none.property_value("outline-style"), "none");
        assert_eq!(none.property_value("outline-width"), "initial");
        let decoration = parsed("text-decoration: underline overline");
        assert_eq!(
            decoration.property_value("text-decoration-color"),
            "initial"
        );
        assert_eq!(
            decoration.property_value("text-decoration-line"),
            "underline overline"
        );
        let border = parsed("border: 1px solid");
        assert_eq!(border.property_value("border-top-color"), "currentcolor");

        let mut explicit = parsed("outline: 2px solid");
        explicit.set_property("outline-color", "red", false);
        assert_eq!(explicit.property_value("outline-color"), "red");
    }

    #[test]
    fn serializes_animation_and_background_like_chromium() {
        let animation = parsed("animation: spin 1s, fade infinite");
        assert_eq!(
            animation.css_text(),
            "animation: 1s ease 0s 1 normal none running spin, auto ease 0s infinite normal none running fade;"
        );
        assert_eq!(animation.property_value("animation-duration"), "1s, auto");
        assert_eq!(
            parsed("background: red").property_value("background-position"),
            "initial"
        );
        let background = parsed("background: url(a.png) center / cover");
        assert_eq!(background.property_value("background-color"), "initial");
        assert_eq!(background.property_value("background-position-y"), "center");
        assert_eq!(background.property_value("background-size"), "cover");
        assert_eq!(background.property_value("background-repeat"), "initial");
        let boxes = parsed("background: padding-box");
        assert_eq!(boxes.property_value("background-clip"), "padding-box");
        let list = parsed("list-style: none square");
        assert_eq!(list.property_value("list-style-image"), "none");
        assert_eq!(list.property_value("list-style-type"), "square");
        assert_eq!(
            parsed("list-style: none").property_value("list-style-image"),
            "initial"
        );
        let border = parsed("border: 1px solid red");
        assert_eq!(
            (0..4).map(|i| border.item(i)).collect::<Vec<_>>(),
            [
                "border-top-width",
                "border-right-width",
                "border-bottom-width",
                "border-left-width"
            ]
        );
        let mut margin = parsed("margin: 1px; color: red");
        assert_eq!(margin.remove_property("margin"), "");
        assert_eq!(margin.css_text(), "color: red;");
    }

    #[test]
    fn set_property_keeps_position_and_reports_validity() {
        let mut declarations = parsed("color: red; width: 1px");
        assert_eq!(
            declarations.set_property("color", "blue", false),
            SetResult::Changed
        );
        assert_eq!(
            declarations.set_property("color", "blue", false),
            SetResult::Unchanged
        );
        assert_eq!(
            declarations.set_property("color", "nope", false),
            SetResult::Invalid
        );
        assert_eq!(declarations.css_text(), "color: blue; width: 1px;");
        assert_eq!(declarations.remove_property("color"), "blue");
        assert_eq!(declarations.css_text(), "width: 1px;");
        assert_eq!(declarations.item(0), "width");
    }
}

/// `CSS.supports()`: with one argument, whether `condition` is a supports condition (or
/// a declaration, as if parenthesized) that holds; with a `value`, whether
/// `property: value` parses as a declaration without `!important`. Both answer as
/// `@supports` in a stylesheet does, carried properties included.
pub fn supports(condition_or_property: &str, value: Option<&str>) -> bool {
    let url = url_data();
    with_context(&url, |context| match value {
        // As Chromium: the name is taken as it is (case-insensitive, whitespace
        // included), and an empty value supports nothing, a custom property's included.
        Some(value)
            if value.is_empty() || condition_or_property.trim() != condition_or_property =>
        {
            false
        }
        // A carried declaration becomes several carriers' (see `carry`): check its
        // grammar directly.
        Some(value) if super::carried::is_carried(condition_or_property) => {
            super::carried::expand(condition_or_property, value).is_some()
        }
        Some(value) => {
            // Stylo's Servo build parses only `auto` and `none` for `pointer-events`; the
            // SVG keywords hold as in Chromium (see `carry_pointer_events`).
            let value = if condition_or_property.eq_ignore_ascii_case("pointer-events")
                && super::is_svg_pointer_events_keyword(&value.trim().to_ascii_lowercase())
            {
                "auto"
            } else {
                value
            };
            let css = format!("{condition_or_property}:{value}");
            let mut input = Parser::new(&css);
            input
                .parse_entirely(|input| -> Result<(), cssparser::ParseError<()>> {
                    let name = input
                        .expect_ident_cloned()
                        .map_err(|_| cssparser::ParseError::custom(()))?;
                    input
                        .expect_colon()
                        .map_err(|_| cssparser::ParseError::custom(()))?;
                    let id = PropertyId::parse(&name, context)
                        .map_err(|_| cssparser::ParseError::custom(()))?;
                    let mut declarations = SourcePropertyDeclaration::default();
                    PropertyDeclaration::parse_into(&mut declarations, id, context, input)
                        .map_err(|_| cssparser::ParseError::custom(()))
                })
                .is_ok()
        }
        None => {
            let mut holds = |condition: &str| {
                let css = super::carry_unsupported_condition(condition);
                let mut input = Parser::new(&css);
                input
                    .parse_entirely(
                        style::stylesheets::supports_rule::parse_condition_or_declaration,
                    )
                    .is_ok_and(|condition| condition.eval(context))
            };
            // As the spec says: else the condition wrapped in parentheses, which makes a
            // bare carried declaration a supports condition `carry` rewrites as one.
            holds(condition_or_property) || holds(&format!("({condition_or_property})"))
        }
    })
}

/// A length an SVG length attribute takes in Chromium beyond a plain dimension: a math
/// function (`calc()`, `min()`, ...) of lengths and percentages, or of numbers alone.
pub enum SvgLength {
    Length(style::values::specified::LengthPercentage),
    Number(style::values::specified::Number),
}

/// Parses `text` as an [`SvgLength`], surrounding whitespace allowed; `None` when it is
/// neither.
pub fn svg_length(text: &str) -> Option<SvgLength> {
    use style::parser::Parse;
    use style::values::specified::{LengthPercentage, Number};
    let url = url_data();
    with_context(&url, |context| {
        let mut parser = Parser::new(text);
        if let Ok(length) = parser.parse_entirely(|input| LengthPercentage::parse(context, input)) {
            return Some(SvgLength::Length(length));
        }
        let mut parser = Parser::new(text);
        parser
            .parse_entirely(|input| Number::parse(context, input))
            .ok()
            .map(SvgLength::Number)
    })
}

/// The specified-value serialization of [`svg_length`]'s value (math functions
/// simplified, as `calc(10px + 5px)` serializes as `calc(15px)`), or `None` when `text`
/// isn't one.
pub fn serialize_svg_length(text: &str) -> Option<String> {
    use style_traits::ToCss;
    Some(match svg_length(text)? {
        SvgLength::Length(length) => length.to_css_string(),
        SvgLength::Number(number) => number.to_css_string(),
    })
}
