//! Inline formatting contexts: text and inline-level boxes broken into lines.
//!
//! The content of an inline formatting context root is flattened at box-tree build time
//! into atoms: words (measured with the font model), spaces, forced breaks, the starts and
//! ends of inline boxes (spans) and atomic inline boxes. Lines are broken greedily at
//! spaces, after hyphens, around CJK characters and around atomic inlines. Each line box
//! is sized with CSS's inline box model: the root's strut, every inline box on the line
//! and every atomic inline, aligned on the baseline.

use style::computed_values::text_align::T as TextAlign;
use style::computed_values::white_space_collapse::T as WhiteSpaceCollapse;
use style::properties::ComputedValues;
use style::values::computed::text::TextWrapMode;
use style::values::generics::box_::BaselineShiftKeyword;
use style::values::specified::box_::AlignmentBaseline;
use style::values::specified::text::UnicodeBidi;
use stylo_taffy::{CopyStyleGetters as _, StyleFlags};
use taffy::{
    AvailableSpace, AxisStaticEdge, AxisStaticPosition, BoxSizing, CollapsibleMarginSet,
    ContainingBlockClaims, CoreStyle as _, LayoutInput, LayoutOutput, LayoutPartialTree as _,
    MaybeMath as _, MaybeResolve as _, NodeId, OofCandidate, OofCandidates, OofPositioningArea,
    Point, Rect, RequestedAxis, ResolveOrZero as _, RunMode, Size, SizingMode,
};

use super::text::{breaks_around, ceil_unit, line_height, FontMetrics};
use super::tree::{resolve_calc, LayoutPass};
use super::{Kind, NONE};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum AtomKind {
    Word,
    /// A space; collapsible spaces vanish at the start and end of a line.
    Space {
        collapsible: bool,
    },
    Break,
    SpanStart,
    SpanEnd,
    Atomic,
}

/// Whether a line may break after an atom.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum BreakAfter {
    No,
    Yes,
    /// Inside a word with `overflow-wrap: break-word`: only where a line has no other break
    /// to take, and not a min-content opportunity.
    IfOverflowing,
    /// Inside a word with `overflow-wrap: anywhere`: as `IfOverflowing`, but also a
    /// min-content opportunity.
    Anywhere,
}

impl BreakAfter {
    fn soft(wrap: bool) -> Self {
        if wrap {
            Self::Yes
        } else {
            Self::No
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Atom {
    pub kind: AtomKind,
    /// The advance of a word or space, unrounded.
    pub width: f32,
    /// Whether a word or space continues the previous atom's run of text (one text node),
    /// whose advance on a line is rounded as a whole, as Chromium sizes an inline item.
    pub joins: bool,
    /// Whether a line may break after this atom.
    pub break_after: BreakAfter,
    /// The span (for starts and ends) or the atomic inline box.
    pub target: u32,
}

// An inline formatting context keeps one atom per word (per character where words break
// inside), so its size is the content's memory cost.
const _: () = assert!(std::mem::size_of::<Atom>() == 12);

#[derive(Default)]
pub(crate) struct InlineContent {
    pub atoms: Vec<Atom>,
    /// The line boxes of the last layout that placed the lines, for range geometry and
    /// caret hit testing ([`super::caret`]), which rebuild everything else. Kept here
    /// because a line's vertical position depends on every box on it: recomputing it for
    /// a query would repeat the vertical half of [`compute`]. 12 bytes a line, refilled in
    /// place (the vector keeps its capacity across relayouts).
    pub lines: Vec<LineBox>,
}

/// A line box's vertical extent and baseline, relative to its root's border box.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct LineBox {
    pub top: f32,
    pub bottom: f32,
    pub baseline: f32,
}

/// The text an atom comes from: a text node and the UTF-16 range of its data, with the style
/// the text was measured in. Only caret queries record these ([`ContentBuilder::recording`]);
/// laid-out content keeps none.
#[derive(Clone)]
pub(crate) struct TextSource {
    pub node: crate::NodeId,
    pub start: u32,
    pub end: u32,
    pub style: style::servo_arc::Arc<ComputedValues>,
}

/// Builds an inline formatting context's atoms.
pub(crate) struct ContentBuilder {
    pub content: InlineContent,
    /// When recording, the source of each atom: `Some` for text, `None` for boxes.
    pub sources: Option<Vec<Option<TextSource>>>,
    /// The source of the next text atom pushed, when recording.
    pending: Option<TextSource>,
    /// Where the current word starts in the text node being pushed, in UTF-16 units.
    word_start: u32,
    /// Whether the last atom emitted ends in a collapsible space, or the content is at the
    /// start of the formatting context, so that further collapsible spaces collapse.
    space_pending: bool,
    /// Whether the text pushed so far continues the current run of text.
    in_run: bool,
    word: String,
}

impl ContentBuilder {
    pub(crate) fn new() -> Self {
        Self {
            content: InlineContent::default(),
            sources: None,
            pending: None,
            word_start: 0,
            space_pending: true,
            in_run: false,
            word: String::new(),
        }
    }

    /// A builder that records each atom's [`TextSource`].
    pub(crate) fn recording() -> Self {
        Self {
            sources: Some(Vec::new()),
            ..Self::new()
        }
    }

    fn push(&mut self, kind: AtomKind, width: f32, break_after: BreakAfter, target: u32) {
        let text = matches!(kind, AtomKind::Word | AtomKind::Space { .. });
        let joins = text && self.in_run;
        self.in_run |= text;
        self.content.atoms.push(Atom {
            kind,
            width,
            joins,
            break_after,
            target,
        });
        if let Some(sources) = &mut self.sources {
            sources.push(self.pending.take());
        }
    }

    /// When recording, makes `start..end` of the text node being pushed the next atom's
    /// source.
    fn source(
        &mut self,
        text: Option<(crate::NodeId, &style::servo_arc::Arc<ComputedValues>)>,
        start: u32,
        end: u32,
    ) {
        if let Some((node, style)) = text {
            self.pending = Some(TextSource {
                node,
                start,
                end,
                style: style.clone(),
            });
        }
    }

    /// Ends the current word at `end` (a UTF-16 offset in the text node being pushed).
    fn flush_word(
        &mut self,
        font: &FontMetrics,
        break_after: BreakAfter,
        text: Option<(crate::NodeId, &style::servo_arc::Arc<ComputedValues>)>,
        end: u32,
    ) {
        if self.word.is_empty() {
            return;
        }
        let width = font.advance_of(&self.word);
        self.word.clear();
        self.source(text, self.word_start, end);
        self.push(AtomKind::Word, width, break_after, NONE);
        self.space_pending = false;
    }

    /// Appends text node `node`'s text, whose parent element has `style`.
    pub(crate) fn push_text(
        &mut self,
        node: crate::NodeId,
        text: &str,
        style: &style::servo_arc::Arc<ComputedValues>,
    ) {
        // Sources are recorded only for caret queries.
        let source = self.sources.is_some().then_some((node, style));
        let font = FontMetrics::from_style(style);
        self.in_run = false;
        let inherited = style.get_inherited_text();
        let collapse = inherited.white_space_collapse;
        let wrap = inherited.text_wrap_mode == TextWrapMode::Wrap;
        // Breaks inside words: every character is its own word, joined in one run, with the
        // break `word-break` or `overflow-wrap` allows after it.
        let in_word = if !wrap {
            BreakAfter::No
        } else {
            use style::computed_values::overflow_wrap::T as OverflowWrap;
            use style::computed_values::word_break::T as WordBreak;
            match (inherited.word_break, inherited.overflow_wrap) {
                (WordBreak::BreakAll, _) => BreakAfter::Yes,
                (WordBreak::BreakWord, _) | (_, OverflowWrap::Anywhere) => BreakAfter::Anywhere,
                (_, OverflowWrap::BreakWord) => BreakAfter::IfOverflowing,
                _ => BreakAfter::No,
            }
        };
        let original = text;
        let text = transform_text(style, text);
        let space = font.advance(' ') + font.letter_spacing + font.word_spacing;
        // When recording, the UTF-16 offset in the DOM text of each transformed character
        // (`text-transform: uppercase` makes one "ß" two "S").
        let offsets = match (&text, source) {
            (std::borrow::Cow::Owned(transformed), Some(_)) => {
                Some(transformed_offsets(style, original, transformed))
            }
            _ => None,
        };
        // The UTF-16 offset of the current character and of the next one.
        let mut next = 0u32;
        for (i, c) in text.chars().enumerate() {
            let at;
            if let Some(offsets) = &offsets {
                at = offsets[i];
                next = offsets[i + 1];
            } else {
                at = next;
                next += c.len_utf16() as u32;
            }
            let is_space = matches!(c, ' ' | '\t' | '\n' | '\r' | '\u{c}');
            if is_space {
                self.flush_word(&font, BreakAfter::No, source, at);
                match collapse {
                    WhiteSpaceCollapse::Collapse | WhiteSpaceCollapse::PreserveBreaks => {
                        if c == '\n' && collapse == WhiteSpaceCollapse::PreserveBreaks {
                            self.trim_trailing_space();
                            self.source(source, at, next);
                            self.push(AtomKind::Break, 0.0, BreakAfter::No, NONE);
                            self.space_pending = true;
                        } else if !self.space_pending {
                            let soft = BreakAfter::soft(wrap);
                            self.source(source, at, next);
                            self.push(AtomKind::Space { collapsible: true }, space, soft, NONE);
                            self.space_pending = true;
                        }
                    }
                    _ => {
                        if c == '\n' {
                            self.source(source, at, next);
                            self.push(AtomKind::Break, 0.0, BreakAfter::No, NONE);
                        } else if c != '\r' {
                            let width = if c == '\t' { space * 8.0 } else { space };
                            let soft = BreakAfter::soft(wrap);
                            self.source(source, at, next);
                            self.push(AtomKind::Space { collapsible: false }, width, soft, NONE);
                        }
                        self.space_pending = false;
                    }
                }
                continue;
            }
            if breaks_around(c) && wrap {
                self.flush_word(&font, BreakAfter::Yes, source, at);
                self.word.push(c);
                self.word_start = at;
                self.flush_word(&font, BreakAfter::Yes, source, next);
                continue;
            }
            if self.word.is_empty() {
                self.word_start = at;
            }
            self.word.push(c);
            if c == '-' && wrap {
                self.flush_word(&font, BreakAfter::Yes, source, next);
            } else if in_word != BreakAfter::No {
                self.flush_word(&font, in_word, source, next);
            }
        }
        self.flush_word(&font, BreakAfter::No, source, next);
    }

    fn trim_trailing_space(&mut self) {
        if let Some(last) = self.content.atoms.last() {
            if last.kind == (AtomKind::Space { collapsible: true }) {
                self.content.atoms.pop();
                if let Some(sources) = &mut self.sources {
                    sources.pop();
                }
            }
        }
    }

    /// A forced line break; `br` is the `<br>` element's box.
    pub(crate) fn push_break(&mut self, br: u32) {
        self.trim_trailing_space();
        self.push(AtomKind::Break, 0.0, BreakAfter::No, br);
        self.space_pending = true;
    }

    pub(crate) fn push_span_start(&mut self, span: u32) {
        self.push(AtomKind::SpanStart, 0.0, BreakAfter::No, span);
    }

    pub(crate) fn push_span_end(&mut self, span: u32) {
        self.push(AtomKind::SpanEnd, 0.0, BreakAfter::No, span);
    }

    /// A break opportunity after the content so far, if `wrap`.
    pub(crate) fn push_break_opportunity(&mut self, wrap: bool) {
        if let (true, Some(last)) = (wrap, self.content.atoms.last_mut()) {
            last.break_after = BreakAfter::Yes;
        }
    }

    /// An atomic inline box; lines may break around it where its parent (`wrap`) wraps.
    pub(crate) fn push_atomic(&mut self, b: u32, in_flow: bool, wrap: bool) {
        if in_flow {
            self.push_break_opportunity(wrap);
            self.space_pending = false;
        }
        self.push(AtomKind::Atomic, 0.0, BreakAfter::soft(in_flow && wrap), b);
    }

    pub(crate) fn finish(self) -> InlineContent {
        self.content
    }
}

/// `text` as `style`'s `text-transform` renders it.
pub(crate) fn transform_text<'a>(
    style: &ComputedValues,
    text: &'a str,
) -> std::borrow::Cow<'a, str> {
    use style::values::specified::text::TextTransform;
    let transform = style.get_inherited_text().text_transform;
    if transform.contains(TextTransform::UPPERCASE) {
        text.to_uppercase().into()
    } else if transform.contains(TextTransform::LOWERCASE) {
        text.to_lowercase().into()
    } else if transform.contains(TextTransform::CAPITALIZE) {
        capitalize(text).into()
    } else {
        text.into()
    }
}

/// For each character of `transformed` (`original` with `style`'s `text-transform`), and
/// its end, the UTF-16 offset in `original` it comes from: the characters a case mapping
/// makes from one character all come from its start.
fn transformed_offsets(style: &ComputedValues, original: &str, transformed: &str) -> Vec<u32> {
    use style::values::specified::text::TextTransform;
    let count = transformed.chars().count();
    let transform = style.get_inherited_text().text_transform;
    let mut offsets = Vec::with_capacity(count + 1);
    let mut at = 0u32;
    for c in original.chars() {
        let pieces = if transform.contains(TextTransform::UPPERCASE) {
            c.to_uppercase().count()
        } else if transform.contains(TextTransform::LOWERCASE) {
            c.to_lowercase().count()
        } else {
            1
        };
        offsets.extend(std::iter::repeat_n(at, pieces));
        at += c.len_utf16() as u32;
    }
    // A mapping that doesn't line up (capitalize changing a length) keeps offsets in range.
    offsets.resize(count, at);
    offsets.push(at);
    offsets
}

fn capitalize(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut start = true;
    for c in text.chars() {
        if start && c.is_alphanumeric() {
            out.extend(c.to_uppercase());
            start = false;
        } else {
            if c.is_whitespace() {
                start = true;
            }
            out.push(c);
        }
    }
    out
}

/// Per-pass measurements of an atom.
#[derive(Clone, Copy, Default)]
struct Measured {
    /// The advance: a word's or space's width, a span edge's margin + border + padding,
    /// an atomic inline's margin box width.
    advance: f32,
    /// For atomic inlines: the margin box height and baseline (from the margin box top).
    height: f32,
    baseline: Option<f32>,
    margin: Rect<f32>,
    out_of_flow: bool,
}

/// A span open on a line while its fragments are recorded.
struct OpenSpan {
    span: u32,
    /// Where its fragment on this line starts.
    start: f32,
    /// On a line with content, its baseline shift and metrics.
    metrics: Option<(f32, VMetrics)>,
    /// The `position: relative` offsets of the span and the spans around it.
    offset: Point<f32>,
    /// The nearest positioned span around (or at) it, or `NONE`: the containing block of the
    /// absolutely positioned boxes inside it.
    containing_span: u32,
}

impl OpenSpan {
    fn new(
        pass: &LayoutPass<'_>,
        span: u32,
        start: f32,
        metrics: Option<(f32, VMetrics)>,
        parent: Option<&OpenSpan>,
        basis: Size<Option<f32>>,
    ) -> Self {
        let style = pass.style(NodeId::from(span as usize));
        let positioned = matches!(
            style.position(),
            taffy::Position::Relative | taffy::Position::Sticky
        );
        let own = relative_offset(&style, basis);
        let (offset, containing_span) =
            parent.map_or((Point::ZERO, NONE), |p| (p.offset, p.containing_span));
        Self {
            span,
            start,
            metrics,
            offset: Point {
                x: offset.x + own.x,
                y: offset.y + own.y,
            },
            containing_span: if positioned { span } else { containing_span },
        }
    }
}

/// The inline position along a line: the advances of the boxes and finished runs of text,
/// and the unrounded advance of the current run, which is rounded up as a whole.
#[derive(Clone, Copy, Default)]
struct Pen {
    x: f32,
    run: f32,
}

impl Pen {
    fn position(&self) -> f32 {
        self.x + ceil_unit(self.run)
    }

    fn advance(&mut self, atom: &Atom, advance: f32) {
        if !atom.joins {
            self.x = self.position();
            self.run = 0.0;
        }
        if matches!(atom.kind, AtomKind::Word | AtomKind::Space { .. }) {
            self.run += advance;
        } else {
            self.x += advance;
        }
    }
}

#[derive(Clone, Copy)]
struct LineRange {
    start: usize,
    end: usize,
}

/// Greedily breaks `atoms` into lines no wider than `limit` where possible. A line breaks
/// inside a word (`overflow-wrap`) only when it has no other break to take; for the
/// min-content width, only `overflow-wrap: anywhere` counts.
fn break_lines(
    atoms: &[Atom],
    measured: &[Measured],
    limit: f32,
    min_content: bool,
) -> Vec<LineRange> {
    let mut lines = Vec::new();
    let mut i = 0;
    let n = atoms.len();
    while i < n {
        let start = i;
        let mut pen = Pen::default();
        let mut has_content = false;
        let mut last_break: Option<usize> = None;
        let mut last_overflow_break: Option<usize> = None;
        let mut j = i;
        while j < n {
            let atom = &atoms[j];
            if atom.kind == AtomKind::Break {
                j += 1;
                break;
            }
            let m = &measured[j];
            let collapsible = atom.kind == (AtomKind::Space { collapsible: true });
            if collapsible && !has_content {
                // A collapsible space at the start of a line vanishes.
                j += 1;
                continue;
            }
            let is_content = matches!(atom.kind, AtomKind::Word | AtomKind::Space { .. })
                || (atom.kind == AtomKind::Atomic && !m.out_of_flow);
            let mut next = pen;
            next.advance(atom, m.advance);
            if is_content && !collapsible && has_content && next.position() > limit + 0.01 {
                if let Some(at) = last_break.or(last_overflow_break) {
                    j = at + 1;
                    // The spans that close at the break end on this line (Chromium).
                    while j < n && atoms[j].kind == AtomKind::SpanEnd {
                        j += 1;
                    }
                    break;
                }
            }
            pen = next;
            if is_content && !collapsible {
                has_content = true;
            }
            if has_content {
                match atom.break_after {
                    BreakAfter::Yes => last_break = Some(j),
                    BreakAfter::Anywhere => last_overflow_break = Some(j),
                    BreakAfter::IfOverflowing if !min_content => last_overflow_break = Some(j),
                    _ => {}
                }
            }
            j += 1;
        }
        lines.push(LineRange { start, end: j });
        i = j;
    }
    lines
}

/// The width of the widest line.
fn max_line_width(atoms: &[Atom], measured: &[Measured], lines: &[LineRange]) -> f32 {
    lines
        .iter()
        .map(|line| line_width(atoms, measured, *line))
        .fold(0.0, f32::max)
}

/// The width of `line` with leading and trailing collapsible spaces removed.
/// Whether `atoms` (with `measured`), the start of a line up to a block-level out-of-flow
/// box, hold content, which places the box's static position below the line: Chromium 159
/// leaves it on the line's top after collapsible spaces, out-of-flow boxes and span starts
/// alone, and moves it below after text, an atomic inline or a span's end.
#[cold]
fn content_before(atoms: &[Atom], measured: &[Measured]) -> bool {
    atoms.iter().zip(measured).any(|(a, m)| match a.kind {
        AtomKind::Space { collapsible } => !collapsible,
        AtomKind::Atomic => !m.out_of_flow,
        AtomKind::SpanStart => false,
        _ => true,
    })
}

/// Whether `lines` hold in-flow content: anything but out-of-flow boxes and collapsible
/// spaces, so that an empty span counts, as the empty line it makes in Chromium.
#[cold]
fn has_in_flow(atoms: &[Atom], measured: &[Measured], lines: &[LineRange]) -> bool {
    lines.iter().any(|line| {
        atoms[line.start..line.end]
            .iter()
            .zip(&measured[line.start..line.end])
            .any(|(a, m)| match a.kind {
                AtomKind::Space { collapsible } => !collapsible,
                AtomKind::Atomic => !m.out_of_flow,
                _ => true,
            })
    })
}

fn line_width(atoms: &[Atom], measured: &[Measured], line: LineRange) -> f32 {
    let slice = &atoms[line.start..line.end];
    let placed = &measured[line.start..line.end];
    let mut pen = Pen::default();
    let mut has_content = false;
    for (k, atom) in slice.iter().enumerate() {
        if hangs(slice, placed, k, has_content) {
            continue;
        }
        if counts_as_content(atom, &placed[k]) {
            has_content = true;
        }
        pen.advance(atom, placed[k].advance);
    }
    pen.position()
}

struct LineAlignment {
    align: TextAlign,
    atomic_rtl: bool,
}

impl LineAlignment {
    fn new(style: &ComputedValues, atoms: &[Atom], measured: &[Measured]) -> Self {
        let rtl = !style.writing_mode.is_bidi_ltr();
        let align = match style.get_inherited_text().text_align {
            TextAlign::Start if rtl => TextAlign::Right,
            TextAlign::End if !rtl => TextAlign::Right,
            align => align,
        };
        let atomic_rtl = rtl
            && !style.writing_mode.is_vertical()
            && *style.get_text().get_unicode_bidi() != UnicodeBidi::Plaintext
            && atoms
                .iter()
                .zip(measured)
                .all(|(atom, size)| match atom.kind {
                    AtomKind::Atomic => !size.out_of_flow,
                    AtomKind::Space { .. } | AtomKind::Break => true,
                    _ => false,
                });
        Self { align, atomic_rtl }
    }

    fn offset(&self, width: f32, line_w: f32) -> f32 {
        let space = width - line_w;
        let space = if self.atomic_rtl {
            space
        } else {
            space.max(0.0)
        };
        match self.align {
            TextAlign::Right | TextAlign::MozRight => space,
            TextAlign::Center | TextAlign::MozCenter => space / 2.0,
            _ => 0.0,
        }
    }
}

/// Sets `xs` to where each atom of a line starting at `offset` starts; returns whether the
/// line has content.
fn place_line(
    slice: &[Atom],
    measured: &[Measured],
    offset: f32,
    atomic_rtl: bool,
    xs: &mut [f32],
) -> bool {
    let mut pen = Pen {
        x: offset,
        run: 0.0,
    };
    let mut has_content = false;
    for (k, atom) in slice.iter().enumerate() {
        xs[k] = pen.position();
        if hangs(slice, measured, k, has_content) {
            continue;
        }
        if counts_as_content(atom, &measured[k]) {
            has_content = true;
        }
        pen.advance(atom, measured[k].advance);
    }
    if atomic_rtl {
        let right = pen.position();
        let mut end = right;
        for start in xs.iter_mut().rev() {
            let original = *start;
            *start = offset + (right - end);
            end = original;
        }
    }
    has_content
}

/// An inline formatting context's lines as the last layout placed them, for caret queries:
/// `lines` holds each line's atom range; `xs` and `advances` each atom's start and advance,
/// relative to the root's content box; `hanging` the collapsible spaces that vanish at the
/// start or end of a line, and `out_of_flow` the atomic inlines out of flow.
pub(crate) struct PlacedLines {
    pub lines: Vec<(usize, usize)>,
    pub xs: Vec<f32>,
    pub advances: Vec<f32>,
    pub hanging: Vec<bool>,
    pub out_of_flow: Vec<bool>,
}

/// The inline advance of a span's start or end edge (`kind`): its margin, border and
/// padding on that side, with percentages of `basis`. Also returns the span's margins.
fn span_edge(
    style: &super::tree::BoxStyle<'_>,
    basis: Option<f32>,
    kind: AtomKind,
) -> (f32, Rect<f32>) {
    let margin = style.margin().resolve_or_zero(basis, resolve_calc);
    let padding = style.padding().resolve_or_zero(basis, resolve_calc);
    let border = style.border().resolve_or_zero(basis, resolve_calc);
    let advance = if kind == AtomKind::SpanStart {
        margin.left + border.left + padding.left
    } else {
        margin.right + border.right + padding.right
    };
    (advance, margin)
}

/// Breaks and places `atoms`, the content of inline formatting context root `root`, as
/// [`compute`] did, from the final sizes of the root and its atomic inlines. Keeps nothing.
pub(crate) fn place_lines(boxes: &[super::LBox], root: u32, atoms: &[Atom]) -> PlacedLines {
    let root_box = &boxes[root as usize];
    let layout = &root_box.layout;
    let width = (layout.size.width
        - layout.padding.left
        - layout.padding.right
        - layout.border.left
        - layout.border.right)
        .max(0.0);
    let basis = Some(width);
    let mut measured = vec![Measured::default(); atoms.len()];
    for (m, atom) in measured.iter_mut().zip(atoms) {
        match atom.kind {
            AtomKind::Word | AtomKind::Space { .. } => m.advance = atom.width,
            AtomKind::Break => {}
            AtomKind::SpanStart | AtomKind::SpanEnd => {
                let b = &boxes[atom.target as usize];
                let style = super::tree::BoxStyle::new(b.layout_style(), b.flags);
                (m.advance, _) = span_edge(&style, basis, atom.kind);
            }
            AtomKind::Atomic => {
                let b = &boxes[atom.target as usize];
                m.out_of_flow = b.out_of_flow;
                if !b.out_of_flow {
                    m.advance = b.layout.margin.left + b.layout.size.width + b.layout.margin.right;
                }
            }
        }
    }
    let alignment = LineAlignment::new(&root_box.style, atoms, &measured);
    let lines = break_lines(atoms, &measured, width, false);
    let mut xs = vec![0.0f32; atoms.len()];
    let mut hanging = vec![false; atoms.len()];
    for line in &lines {
        let slice = &atoms[line.start..line.end];
        let offset = alignment.offset(width, line_width(atoms, &measured, *line));
        let placed = &measured[line.start..line.end];
        place_line(
            slice,
            placed,
            offset,
            alignment.atomic_rtl,
            &mut xs[line.start..line.end],
        );
        let mut has_content = false;
        for (k, atom) in slice.iter().enumerate() {
            hanging[line.start + k] = hangs(slice, placed, k, has_content);
            if !hanging[line.start + k] && counts_as_content(atom, &placed[k]) {
                has_content = true;
            }
        }
    }
    PlacedLines {
        lines: lines.iter().map(|l| (l.start, l.end)).collect(),
        xs,
        advances: measured.iter().map(|m| m.advance).collect(),
        hanging,
        out_of_flow: measured.iter().map(|m| m.out_of_flow).collect(),
    }
}

/// Whether the atom at `k` is a collapsible space that vanishes: at the start of the line
/// (before any content) or at its end. `measured` is the line's slice of measurements.
fn hangs(slice: &[Atom], measured: &[Measured], k: usize, has_content: bool) -> bool {
    slice[k].kind == (AtomKind::Space { collapsible: true })
        && (!has_content || trailing_space(slice, measured, k))
}

fn counts_as_content(atom: &Atom, m: &Measured) -> bool {
    match atom.kind {
        AtomKind::Word | AtomKind::Space { .. } => true,
        AtomKind::Atomic => !m.out_of_flow,
        _ => false,
    }
}

/// Whether the collapsible space at `k` is followed only by span edges, collapsible spaces
/// and out-of-flow boxes up to the end of the line. An absolutely positioned box takes no
/// room on the line, so `a <b>x</b> <span style="position: absolute">` hangs the space
/// before the span, and a shrink-to-fit width leaves it out, as in Chromium.
fn trailing_space(slice: &[Atom], measured: &[Measured], k: usize) -> bool {
    slice[k + 1..]
        .iter()
        .zip(&measured[k + 1..])
        .all(|(a, m)| match a.kind {
            AtomKind::SpanStart
            | AtomKind::SpanEnd
            | AtomKind::Break
            | AtomKind::Space { collapsible: true } => true,
            AtomKind::Atomic => m.out_of_flow,
            _ => false,
        })
}

#[derive(Clone, Copy)]
struct VMetrics {
    ascent: f32,
    descent: f32,
    /// The half-leading-adjusted extents of the inline box, relative to the baseline.
    top: f32,
    bottom: f32,
    x_height: f32,
    font_size: f32,
}

fn vmetrics(style: &ComputedValues) -> VMetrics {
    let font = FontMetrics::from_style(style);
    let line = line_height(style, &font);
    // Chromium adds the floor of the half-leading above the ascent and the rest below the
    // descent (`InlineBoxState::CalculateLeadingSpace`), so an odd leading puts the extra
    // pixel below.
    let half_leading = ((line - font.content_height()) / 2.0).floor();
    let top = -(font.ascent + half_leading);
    VMetrics {
        ascent: font.ascent,
        descent: font.descent,
        top,
        bottom: line + top,
        x_height: font.x_height,
        font_size: font.size,
    }
}

/// The baseline shift of a box with `style` inside a parent with metrics `parent`,
/// positive downwards.
fn baseline_shift(style: &ComputedValues, parent: &VMetrics) -> f32 {
    use style::values::generics::box_::GenericBaselineShift;
    let b = style.get_box();
    match &b.baseline_shift {
        // A fifth and a third of the parent's font size in layout units, truncated, plus one
        // pixel, as Chromium shifts them (`InlineBoxState::ComputeAlignmentBaselineShift`).
        GenericBaselineShift::Keyword(BaselineShiftKeyword::Sub) => {
            ((parent.font_size * 64.0).round() / 5.0).trunc() / 64.0 + 1.0
        }
        GenericBaselineShift::Keyword(BaselineShiftKeyword::Super) => {
            -(((parent.font_size * 64.0).round() / 3.0).trunc() / 64.0 + 1.0)
        }
        GenericBaselineShift::Length(length) => {
            let font = FontMetrics::from_style(style);
            let line = line_height(style, &font);
            -length
                .resolve(style::values::computed::Length::new(line))
                .px()
        }
        _ => 0.0,
    }
}

/// For range geometry ([`super::text_geometry`]): text in `style` spans from `ascent` above
/// its baseline to `descent` below, as a span's content area does here and a text
/// fragment does in Chromium.
pub(crate) fn text_extent(style: &ComputedValues) -> (f32, f32) {
    let m = vmetrics(style);
    (m.ascent, m.descent)
}

/// The baseline shift [`compute`] gives a span with `style` inside `parent` (the enclosing
/// span's style, or the root's).
pub(crate) fn span_shift(style: &ComputedValues, parent: &ComputedValues) -> f32 {
    baseline_shift(style, &vmetrics(parent))
}

/// The relative offset of span `b`, with percentages of the root's content width `width`.
/// [`compute`] also resolves vertical percentages against the available height, which a
/// query doesn't have: those count as zero here.
pub(crate) fn span_offset(b: &super::LBox, width: f32) -> Point<f32> {
    let style = super::tree::BoxStyle::new(b.layout_style(), b.flags);
    relative_offset(
        &style,
        Size {
            width: Some(width),
            height: None,
        },
    )
}

#[derive(Clone, Copy, PartialEq)]
enum LineAlign {
    Baseline,
    Top,
    Bottom,
}

fn line_align(style: &ComputedValues) -> LineAlign {
    use style::values::generics::box_::GenericBaselineShift;
    match style.get_box().baseline_shift {
        GenericBaselineShift::Keyword(BaselineShiftKeyword::Top) => LineAlign::Top,
        GenericBaselineShift::Keyword(BaselineShiftKeyword::Bottom) => LineAlign::Bottom,
        _ => LineAlign::Baseline,
    }
}

/// Lays out an inline formatting context root, following Blitz's
/// `compute_inline_layout` with the line breaker above in place of Parley.
pub(crate) fn compute(
    pass: &mut LayoutPass<'_>,
    node: NodeId,
    inputs: LayoutInput,
) -> LayoutOutput {
    let LayoutInput {
        known_dimensions,
        parent_size,
        available_space,
        sizing_mode,
        run_mode,
        ..
    } = inputs;
    let style = pass.style(node);
    let is_anonymous = pass.lbox(node).kind == Kind::Anonymous;
    let padding = style
        .padding()
        .resolve_or_zero(parent_size.width, resolve_calc);
    let border = style
        .border()
        .resolve_or_zero(parent_size.width, resolve_calc);
    let container_pb = padding + border;
    let pb_sum = container_pb.sum_axes();
    let box_sizing_adjustment = if style.box_sizing() == BoxSizing::ContentBox {
        pb_sum
    } else {
        Size::ZERO
    };
    let overflow = style.overflow();
    let is_scroll_container = overflow.x.is_scroll_container() || overflow.y.is_scroll_container();
    let prevents_collapse_through = !style.is_block()
        || is_scroll_container
        || style.position().is_out_of_flow()
        || padding.top > 0.0
        || padding.bottom > 0.0
        || border.top > 0.0
        || border.bottom > 0.0;

    let (node_size, node_min_size, node_max_size, aspect_ratio) = match sizing_mode {
        SizingMode::ContentSize => (known_dimensions, Size::NONE, Size::NONE, None),
        SizingMode::InherentSize => {
            let aspect_ratio = style.aspect_ratio();
            let style_size = style
                .size()
                .maybe_resolve(parent_size, resolve_calc)
                .maybe_apply_aspect_ratio(aspect_ratio)
                .maybe_add(box_sizing_adjustment);
            let style_min_size = style
                .min_size()
                .maybe_resolve(parent_size, resolve_calc)
                .maybe_apply_aspect_ratio(aspect_ratio)
                .maybe_add(box_sizing_adjustment);
            let style_max_size = style
                .max_size()
                .maybe_resolve(parent_size, resolve_calc)
                .maybe_add(box_sizing_adjustment);
            let node_size =
                known_dimensions.or(style_size.maybe_clamp(style_min_size, style_max_size));
            (node_size, style_min_size, style_max_size, aspect_ratio)
        }
    };
    let min_max_definite = node_min_size.zip_map(node_max_size, |min, max| match (min, max) {
        (Some(min), Some(max)) if max <= min => Some(min),
        _ => None,
    });
    let known_dimensions = known_dimensions
        .or(min_max_definite)
        .or(node_size)
        .maybe_max(pb_sum.map(Some));
    if run_mode == RunMode::ComputeSize {
        if let Size {
            width: Some(width),
            height: Some(height),
        } = known_dimensions
        {
            return LayoutOutput::from_outer_size(Size { width, height });
        }
    }
    let direction = style.direction();

    let available = Size {
        width: known_dimensions
            .width
            .map(AvailableSpace::from)
            .unwrap_or(available_space.width)
            .maybe_set(node_size.width)
            .map_definite_value(|size| {
                (size.maybe_clamp(node_min_size.width, node_max_size.width)
                    - container_pb.horizontal_axis_sum())
                .max(0.0)
            }),
        height: known_dimensions
            .height
            .map(AvailableSpace::from)
            .unwrap_or(available_space.height)
            .maybe_set(node_size.height)
            .map_definite_value(|size| {
                (size.maybe_clamp(node_min_size.height, node_max_size.height)
                    - container_pb.vertical_axis_sum())
                .max(0.0)
            }),
    };

    let child_inputs = LayoutInput {
        known_dimensions: Size::NONE,
        available_space: available,
        sizing_mode: SizingMode::InherentSize,
        parent_size: Size {
            width: available.width.into_option(),
            height: if is_anonymous {
                parent_size.height
            } else {
                available.height.into_option()
            },
        },
        vertical_margins_are_collapsible: taffy::Line::FALSE,
        axis: RequestedAxis::Both,
        ..inputs
    };

    // Measure atoms: span edges and atomic inlines depend on the available width.
    let mut content = pass.lbox_mut(node).inline.take().expect("inline content");
    let mut measured = vec![Measured::default(); content.atoms.len()];
    let percent_basis = child_inputs.parent_size.width;
    // While this box sizes itself to its content, ratio-only replaced atoms contribute
    // nothing to its width and are then laid out in the width it takes.
    let shrink_to_fit =
        known_dimensions.width.is_none() && matches!(available.width, AvailableSpace::Definite(_));
    let mut fill_atoms: Vec<usize> = Vec::new();
    for (index, atom) in content.atoms.iter().enumerate() {
        let m = &mut measured[index];
        match atom.kind {
            AtomKind::Word | AtomKind::Space { .. } => m.advance = atom.width,
            AtomKind::Break => {}
            AtomKind::SpanStart | AtomKind::SpanEnd => {
                let style = pass.style(NodeId::from(atom.target as usize));
                (m.advance, m.margin) = span_edge(&style, percent_basis, atom.kind);
            }
            AtomKind::Atomic => {
                let child = NodeId::from(atom.target as usize);
                if pass.lbox(child).out_of_flow {
                    m.out_of_flow = true;
                    continue;
                }
                let style = pass.style(child);
                let margin = style.margin().resolve_or_zero(percent_basis, resolve_calc);
                let width_style = style.size().width;
                let overflow = style.overflow();
                let is_flow = matches!(
                    pass.lbox(child).style.clone_display().inside(),
                    style::values::specified::box_::DisplayInside::Flow
                        | style::values::specified::box_::DisplayInside::FlowRoot
                );
                let mut box_inputs = atomic_inputs(width_style, margin, child_inputs);
                if shrink_to_fit && fills_line(pass, child) {
                    box_inputs.available_space.width = AvailableSpace::MaxContent;
                    fill_atoms.push(index);
                }
                let output = pass.compute_child_layout(child, box_inputs);
                m.margin = margin;
                m.advance = margin.left + margin.right + output.size.width;
                m.height = margin.top + margin.bottom + output.size.height;
                let scrolls = overflow.y.is_scroll_container();
                let replaced = pass.lbox(child).replaced();
                // A scroll container's baseline is its bottom margin edge (CSS 2.1 §10.8.1).
                // Chromium lets text inputs, selects and buttons ignore their `overflow` for
                // this, not a textarea, whose `overflow: visible` computes to `auto` there.
                let textarea_scrolls =
                    matches!(replaced, Some(super::replaced::Replaced::TextArea { .. }))
                        && overflow.y != taffy::Overflow::Clip;
                m.baseline = if textarea_scrolls {
                    None
                } else if replaced.is_some() {
                    output.baselines.first
                } else if scrolls {
                    None
                } else if is_flow {
                    output.baselines.last.or(output.baselines.first)
                } else {
                    output.baselines.first.or(output.baselines.last)
                }
                .map(|b| margin.top + b);
            }
        }
    }

    let min_content = || {
        let lines = break_lines(&content.atoms, &measured, 0.0, true);
        max_line_width(&content.atoms, &measured, &lines)
    };
    let max_content = || {
        let lines = break_lines(&content.atoms, &measured, f32::INFINITY, false);
        max_line_width(&content.atoms, &measured, &lines)
    };
    let pbw = container_pb.horizontal_axis_sum();
    let width = match known_dimensions.width {
        Some(w) => (w - pbw).max(0.0),
        None => {
            let computed = match available.width {
                AvailableSpace::MinContent => min_content(),
                AvailableSpace::MaxContent => max_content(),
                AvailableSpace::Definite(limit) => limit.min(max_content()).max(min_content()),
            };
            node_size
                .width
                .map(|w| w - pbw)
                .unwrap_or(computed)
                .max(0.0)
                .maybe_clamp(
                    node_min_size.width.map(|w| w - pbw),
                    node_max_size.width.map(|w| w - pbw),
                )
        }
    };
    // A table (whose inline content sits in an anonymous cell) is never narrower than its
    // content's min-content width, whatever its width, `max-width` or the width its
    // parent gives it (Chromium's table layout).
    let is_table = pass.lbox(node).style.clone_display().inside()
        == style::values::specified::box_::DisplayInside::Table;
    let width = if is_table {
        width.max(min_content())
    } else {
        width
    };

    if run_mode == RunMode::ComputeSize && inputs.axis == RequestedAxis::Horizontal {
        pass.lbox_mut(node).inline = Some(content);
        let measured_size = Size {
            width: width + pbw,
            height: 0.0,
        };
        let mut size = known_dimensions
            .or(node_size)
            .unwrap_or(measured_size)
            .maybe_clamp(node_min_size, node_max_size)
            .maybe_max(pb_sum.map(Some));
        if is_table {
            size.width = size.width.max(width + pbw);
        }
        return LayoutOutput::from_outer_size(size);
    }

    // The ratio-only atoms fill the width this box took.
    let fill_inputs = LayoutInput {
        available_space: Size {
            width: AvailableSpace::Definite(width),
            ..child_inputs.available_space
        },
        ..child_inputs
    };
    for &index in &fill_atoms {
        let child = NodeId::from(content.atoms[index].target as usize);
        let m = &mut measured[index];
        let box_inputs = atomic_inputs(pass.style(child).size().width, m.margin, fill_inputs);
        let output = pass.compute_child_layout(child, box_inputs);
        m.advance = m.margin.left + m.margin.right + output.size.width;
        m.height = m.margin.top + m.margin.bottom + output.size.height;
        m.baseline = output.baselines.first.map(|b| m.margin.top + b);
    }

    let lines = break_lines(&content.atoms, &measured, width, false);
    let root_style = pass.lbox(node).style.clone();
    let root_metrics = vmetrics(&root_style);
    let alignment = LineAlignment::new(&root_style, &content.atoms, &measured);
    let perform = run_mode == RunMode::PerformLayout;
    // Line boxes relative to the content box's top until `line_top` is known.
    let mut line_boxes = if perform {
        let mut lines = std::mem::take(&mut content.lines);
        lines.clear();
        lines
    } else {
        Vec::new()
    };

    let mut y = 0.0;
    let mut first_baseline = None;
    let mut last_baseline = None;
    let mut content_width: f32 = 0.0;
    let mut oof_candidates = OofCandidates::new();
    let mut order = 0u32;
    // Spans open at the start of the current line, outermost first.
    let mut open_spans: Vec<u32> = Vec::new();
    // Fragments recorded this pass, by span.
    let mut fragments: Vec<(u32, Rect<f32>)> = Vec::new();
    // In-flow atomic inlines: the box, its margin box position, its measurements and the
    // span that is the containing block of absolutely positioned boxes inside it.
    let mut atomic_positions: Vec<(u32, Point<f32>, Measured, u32)> = Vec::new();
    // Absolutely positioned boxes whose containing block is a span, with that span.
    let mut span_claims: Vec<(u32, OofCandidate)> = Vec::new();
    // Percentages of a relatively positioned span resolve against the content box.
    let relative_basis = Size {
        width: Some(width),
        height: available.height.into_option(),
    };

    // Per-line buffers, kept across lines.
    let mut xs: Vec<f32> = Vec::new();
    let mut spans_on_line: Vec<(u32, f32, VMetrics)> = Vec::new();
    let mut span_stack: Vec<u32> = Vec::new();
    let mut atomics_on_line: Vec<(usize, f32, LineAlign)> = Vec::new();
    for line in &lines {
        let line_w = line_width(&content.atoms, &measured, *line);
        let slice = &content.atoms[line.start..line.end];
        let offset = alignment.offset(width, line_w);
        content_width = content_width.max(line_w);

        // Horizontal positions.
        xs.clear();
        xs.resize(slice.len(), 0.0);
        let has_content = place_line(
            slice,
            &measured[line.start..line.end],
            offset,
            alignment.atomic_rtl,
            &mut xs,
        );
        let line_has_content = has_content
            || slice.iter().any(|a| a.kind == AtomKind::Break)
            || slice.iter().enumerate().any(|(k, a)| {
                a.kind == AtomKind::SpanStart && measured[line.start + k].advance > 0.0
            });

        // Vertical extents relative to the baseline.
        let mut top: f32 = 0.0;
        let mut bottom: f32 = 0.0;
        if line_has_content {
            top = root_metrics.top;
            bottom = root_metrics.bottom;
        }
        spans_on_line.clear();
        span_stack.clone_from(&open_spans);
        let shift_of = |pass: &LayoutPass<'_>, span: u32, stack: &[u32]| -> (f32, VMetrics) {
            let style = &pass.engine.boxes[span as usize].style;
            let parent = stack
                .iter()
                .rev()
                .nth(1)
                .map(|p| vmetrics(&pass.engine.boxes[*p as usize].style))
                .unwrap_or(root_metrics);
            let m = vmetrics(style);
            (baseline_shift(style, &parent), m)
        };
        if line_has_content {
            for (depth, span) in open_spans.iter().enumerate() {
                let (shift, m) = shift_of(pass, *span, &open_spans[..=depth]);
                spans_on_line.push((*span, shift, m));
            }
        }
        atomics_on_line.clear();
        for (k, atom) in slice.iter().enumerate() {
            match atom.kind {
                AtomKind::SpanStart => {
                    span_stack.push(atom.target);
                    if line_has_content {
                        let (shift, m) = shift_of(pass, atom.target, &span_stack);
                        spans_on_line.push((atom.target, shift, m));
                    }
                }
                AtomKind::SpanEnd => {
                    span_stack.pop();
                }
                AtomKind::Atomic => {
                    let m = measured[line.start + k];
                    if m.out_of_flow {
                        continue;
                    }
                    let child_style = &pass.engine.boxes[atom.target as usize].style;
                    let parent = span_stack
                        .last()
                        .map(|p| vmetrics(&pass.engine.boxes[*p as usize].style))
                        .unwrap_or(root_metrics);
                    let alignment = line_align(child_style);
                    let ascent = match child_style.get_box().alignment_baseline {
                        AlignmentBaseline::Middle => parent.x_height / 2.0 + m.height / 2.0,
                        AlignmentBaseline::TextTop => parent.ascent,
                        AlignmentBaseline::TextBottom => m.height - parent.descent,
                        _ => m.baseline.unwrap_or(m.height),
                    };
                    let shift = baseline_shift(child_style, &parent);
                    if alignment == LineAlign::Baseline {
                        top = top.min(-ascent + shift);
                        bottom = bottom.max(m.height - ascent + shift);
                    }
                    atomics_on_line.push((k, -ascent + shift, alignment));
                }
                _ => {}
            }
        }
        for (_, shift, m) in &spans_on_line {
            top = top.min(m.top + shift);
            bottom = bottom.max(m.bottom + shift);
        }
        let mut height = bottom - top;
        for (k, _, alignment) in &atomics_on_line {
            if *alignment != LineAlign::Baseline {
                let h = measured[line.start + k].height;
                if h > height {
                    match alignment {
                        LineAlign::Top => bottom = top + h,
                        _ => top = bottom - h,
                    }
                    height = h;
                }
            }
        }
        let baseline = y - top;
        if line_has_content {
            first_baseline.get_or_insert(baseline);
            last_baseline = Some(baseline);
        }

        if perform {
            line_boxes.push(LineBox {
                top: y,
                bottom: y + height,
                baseline,
            });
            // Span fragments: from the span's start (or the line start) to its end (or the
            // line end), moved by the relative offsets of the span and the spans around it.
            let line_end_x = offset + line_w;
            // `spans_on_line` holds the metrics of the spans open at the line start, then of
            // each span starting on it, in the order they are pushed here.
            let mut starts: Vec<OpenSpan> = Vec::with_capacity(open_spans.len());
            for (depth, span) in open_spans.iter().enumerate() {
                let metrics = spans_on_line.get(depth).map(|e| (e.1, e.2));
                let open =
                    OpenSpan::new(pass, *span, offset, metrics, starts.last(), relative_basis);
                starts.push(open);
            }
            let mut next_metrics = open_spans.len();
            let mut next_atomic = 0;
            // `metrics` is None for a span on a line without content (an empty span): it has
            // no height, at the line's top, as in Chromium.
            let mut record = |span: u32,
                              start: f32,
                              end: f32,
                              metrics: Option<(f32, VMetrics)>,
                              offset: Point<f32>,
                              pass: &LayoutPass<'_>| {
                let (top, bottom) = match metrics {
                    Some((shift, m)) => {
                        let style = pass.style(NodeId::from(span as usize));
                        let padding = style.padding().resolve_or_zero(percent_basis, resolve_calc);
                        let border = style.border().resolve_or_zero(percent_basis, resolve_calc);
                        (
                            baseline + shift - m.ascent - padding.top - border.top,
                            baseline + shift + m.descent + padding.bottom + border.bottom,
                        )
                    }
                    None => (y, y),
                };
                fragments.push((
                    span,
                    Rect {
                        left: start + offset.x,
                        right: end.max(start) + offset.x,
                        top: top + offset.y,
                        bottom: bottom + offset.y,
                    },
                ));
            };
            for (k, atom) in slice.iter().enumerate() {
                match atom.kind {
                    AtomKind::SpanStart => {
                        let margin = measured[line.start + k].margin.left;
                        let metrics = if line_has_content {
                            let (_, shift, m) = spans_on_line[next_metrics];
                            next_metrics += 1;
                            Some((shift, m))
                        } else {
                            None
                        };
                        let open = OpenSpan::new(
                            pass,
                            atom.target,
                            xs[k] + margin,
                            metrics,
                            starts.last(),
                            relative_basis,
                        );
                        starts.push(open);
                    }
                    AtomKind::SpanEnd => {
                        if let Some(pos) = starts.iter().rposition(|s| s.span == atom.target) {
                            let open = starts.remove(pos);
                            let m = &measured[line.start + k];
                            let end = xs[k] + m.advance - m.margin.right;
                            record(open.span, open.start, end, open.metrics, open.offset, pass);
                        }
                    }
                    AtomKind::Break if atom.target != NONE => {
                        let vm = vmetrics(&pass.engine.boxes[atom.target as usize].style);
                        let offset = starts.last().map_or(Point::ZERO, |s| s.offset);
                        record(atom.target, xs[k], xs[k], Some((0.0, vm)), offset, pass);
                    }
                    AtomKind::Atomic => {
                        let (offset, containing_span) = starts
                            .last()
                            .map_or((Point::ZERO, NONE), |s| (s.offset, s.containing_span));
                        let m = measured[line.start + k];
                        if !m.out_of_flow {
                            let (_, rel_top, alignment) = atomics_on_line[next_atomic];
                            next_atomic += 1;
                            let margin_top = match alignment {
                                LineAlign::Top => y,
                                LineAlign::Bottom => y + height - m.height,
                                LineAlign::Baseline => baseline + rel_top,
                            };
                            atomic_positions.push((
                                atom.target,
                                Point {
                                    x: xs[k] + m.margin.left + offset.x,
                                    y: margin_top + m.margin.top + offset.y,
                                },
                                m,
                                containing_span,
                            ));
                            continue;
                        }
                        // An out-of-flow box: its static position is the atom's place on
                        // this line.
                        let child = NodeId::from(atom.target as usize);
                        let is_inline = pass.engine.boxes[atom.target as usize]
                            .style
                            .get_box()
                            .original_display
                            .outside()
                            == style::values::specified::box_::DisplayOutside::Inline;
                        let static_x =
                            if is_inline { xs[k] } else { 0.0 } + container_pb.left + offset.x;
                        let static_y = if is_inline
                            || !line_has_content
                            || !content_before(&slice[..k], &measured[line.start..line.start + k])
                        {
                            y
                        } else {
                            y + height
                        } + container_pb.top
                            + offset.y;
                        let candidate = OofCandidate {
                            node: child,
                            order,
                            position: pass.style(child).position(),
                            static_position: Point {
                                x: AxisStaticPosition::from_edge(static_x, AxisStaticEdge::Start),
                                y: AxisStaticPosition::from_edge(static_y, AxisStaticEdge::Start),
                            },
                        };
                        order += 1;
                        claim(
                            &mut span_claims,
                            &mut oof_candidates,
                            containing_span,
                            candidate,
                        );
                    }
                    _ => {}
                }
            }
            for open in starts {
                if open.metrics.is_some() {
                    record(
                        open.span,
                        open.start,
                        line_end_x,
                        open.metrics,
                        open.offset,
                        pass,
                    );
                }
            }
        }

        // Track spans open after this line.
        for atom in slice {
            match atom.kind {
                AtomKind::SpanStart => open_spans.push(atom.target),
                AtomKind::SpanEnd => {
                    if let Some(pos) = open_spans.iter().rposition(|s| *s == atom.target) {
                        open_spans.remove(pos);
                    }
                }
                _ => {}
            }
        }
        y += height;
    }
    // Content that ends with a forced break does not start another line in Chromium
    // unless that line has content; the breaker never yields that trailing line.

    // An empty editing host is one line of the root's line height tall, as in Chromium.
    if y == 0.0 && pass.lbox(node).line_if_empty {
        y = root_metrics.bottom - root_metrics.top;
        if first_baseline.is_none() {
            first_baseline = Some(-root_metrics.top);
            last_baseline = first_baseline;
        }
    }

    let measured_size = Size { width, height: y };

    let content_box_inset = container_pb;
    let mut clamped = known_dimensions
        .or(node_size)
        .unwrap_or(measured_size + content_box_inset.sum_axes())
        .maybe_clamp(node_min_size, node_max_size);
    if is_table {
        clamped.width = clamped.width.max(width + pbw);
    }
    let final_size = Size {
        width: clamped.width,
        height: clamped
            .height
            .max(aspect_ratio.map(|r| clamped.width / r).unwrap_or(0.0)),
    }
    .maybe_max(pb_sum.map(Some));

    // Chromium centers a button's lines as a group in its content box. The
    // block algorithm normally handles this, but inline roots place their
    // own lines. Keep overflowing content at the start and round down to a
    // layout unit when the remaining space cannot be split evenly.
    let cell_shift = super::table::cell_shift(pass, node);
    let shift = if cell_shift != 0.0 {
        // A table cell's lines, moved by its table to align them (`table::align_cell`).
        if perform {
            cell_shift
        } else {
            0.0
        }
    } else if pass.lbox(node).flags.contains(StyleFlags::IS_BUTTON)
        && !root_style.writing_mode.is_vertical()
    {
        let spare = final_size.height - pb_sum.height - measured_size.height;
        (spare.max(0.0) * 32.0).floor() / 64.0
    } else {
        0.0
    };
    let line_top = container_pb.top + shift;

    // The scrollable overflow of the boxes positioned against spans.
    let mut span_overflow: Option<Rect<f32>> = None;
    if perform {
        if shift > 0.0
            && (cell_shift == 0.0
                || super::table::shift_moves_out_of_flow(
                    pass,
                    node,
                    has_in_flow(&content.atoms, &measured, &lines),
                ))
        {
            // Only direct candidates have already been placed. Candidates
            // inside atomic children inherit the shift from their parent.
            oof_candidates.translate(Point { x: 0.0, y: shift });
            for (_, candidate) in &mut span_claims {
                candidate.static_position.y.area.start += shift;
                candidate.static_position.y.area.end += shift;
            }
        }
        for (child, location, _m, containing_span) in atomic_positions {
            let child_id = NodeId::from(child as usize);
            let style = pass.style(child_id);
            let fills = shrink_to_fit && fills_line(pass, child_id);
            let box_inputs = atomic_inputs(
                style.size().width,
                _m.margin,
                if fills { fill_inputs } else { child_inputs },
            );
            let padding = style.padding().resolve_or_zero(percent_basis, resolve_calc);
            let border = style.border().resolve_or_zero(percent_basis, resolve_calc);
            let inset = relative_offset(&style, relative_basis);
            let output = pass.compute_child_layout(child_id, box_inputs);
            let mut output_candidates = output.oof_candidates;
            let location = Point {
                x: location.x + container_pb.left + inset.x,
                y: location.y + line_top + inset.y,
            };
            let b = pass.lbox_mut(child_id);
            b.layout.size = output.size;
            b.layout.location = location;
            b.layout.scrollable_overflow_rect = output.scrollable_overflow_rect;
            b.layout.padding = padding;
            b.layout.border = border;
            b.layout.margin = _m.margin;
            if !output_candidates.is_empty() {
                output_candidates.translate(location);
                if containing_span == NONE {
                    oof_candidates.append(&mut output_candidates);
                } else {
                    for candidate in output_candidates.as_slice() {
                        claim(
                            &mut span_claims,
                            &mut oof_candidates,
                            containing_span,
                            *candidate,
                        );
                    }
                }
            }
        }
        for line in &mut line_boxes {
            line.top += line_top;
            line.bottom += line_top;
            line.baseline += line_top;
        }
        content.lines = line_boxes;
        // Replace the fragments of the spans (and `<br>` boxes) laid out this pass, relative
        // to the root's border box.
        for atom in &content.atoms {
            if atom.target != NONE && matches!(atom.kind, AtomKind::SpanStart | AtomKind::Break) {
                pass.lbox_mut(NodeId::from(atom.target as usize))
                    .fragments
                    .clear();
            }
        }
        for (span, rect) in fragments {
            pass.lbox_mut(NodeId::from(span as usize))
                .fragments
                .push(Rect {
                    left: rect.left + container_pb.left,
                    right: rect.right + container_pb.left,
                    top: rect.top + line_top,
                    bottom: rect.bottom + line_top,
                });
        }
        // Spans with no fragment this pass (all on empty lines) keep one empty fragment at
        // the start of the content box.
        for atom in &content.atoms {
            if atom.kind == AtomKind::SpanStart {
                let b = pass.lbox_mut(NodeId::from(atom.target as usize));
                if b.fragments.is_empty() {
                    b.fragments.push(Rect {
                        left: container_pb.left,
                        right: container_pb.left,
                        top: line_top,
                        bottom: line_top,
                    });
                }
            }
        }
        // Absolutely positioned boxes whose containing block is a span: the rectangle from
        // the padding box of its first fragment's start to that of its last fragment's end
        // (CSS 2.1 §10.1). This root owns their geometry.
        while let Some(&(span, _)) = span_claims.first() {
            let candidates: Vec<OofCandidate> = span_claims
                .iter()
                .filter(|(s, _)| *s == span)
                .map(|(_, c)| *c)
                .collect();
            span_claims.retain(|(s, _)| *s != span);
            let b = pass.lbox(NodeId::from(span as usize));
            let (first, last) = (b.fragments[0], b.fragments[b.fragments.len() - 1]);
            let span_border = pass
                .style(NodeId::from(span as usize))
                .border()
                .resolve_or_zero(percent_basis, resolve_calc);
            let left = first.left + span_border.left;
            let top = first.top + span_border.top;
            let right = (last.right - span_border.right).max(left);
            let bottom = (last.bottom - span_border.bottom).max(top);
            let area = OofPositioningArea {
                size: Size {
                    width: right - left,
                    height: bottom - top,
                },
                offset: Point { x: left, y: top },
            };
            let mut result = taffy::compute_oof_layout_for_area(
                pass,
                node,
                &candidates,
                area,
                direction,
                ContainingBlockClaims {
                    absolute: true,
                    fixed: false,
                },
            );
            pass.span_hoisted.extend(result.hoisted);
            oof_candidates.append(&mut result.unclaimed);
            let r = result.scrollable_overflow_rect;
            let r = Rect {
                left: r.left + left - border.left,
                right: r.right + left - border.left,
                top: r.top + top - border.top,
                bottom: r.bottom + top - border.top,
            };
            span_overflow = Some(span_overflow.map_or(r, |o| o.union(r)));
        }
    }
    pass.lbox_mut(node).inline = Some(content);

    let oof_inset = border;
    LayoutOutput {
        size: final_size,
        scrollable_overflow_rect: taffy::ScrollableOverflow::new(
            {
                let content = Rect {
                    left: 0.0,
                    right: content_width.max(width) + padding.horizontal_axis_sum(),
                    top: 0.0,
                    bottom: measured_size.height + shift + padding.vertical_axis_sum(),
                };
                span_overflow.map_or(content, |o| content.union(o))
            },
            Point { x: false, y: false },
        ),
        baselines: taffy::Baselines {
            first: first_baseline.map(|b| b + line_top),
            last: last_baseline.map(|b| b + line_top),
        },
        top_margin: CollapsibleMarginSet::ZERO,
        bottom_margin: CollapsibleMarginSet::ZERO,
        margins_can_collapse_through: !prevents_collapse_through
            && final_size.height == 0.0
            && measured_size.height == 0.0,
        oof_candidates,
        oof_positioning_area: Some(OofPositioningArea {
            size: final_size - oof_inset.sum_axes(),
            offset: Point {
                x: oof_inset.left,
                y: oof_inset.top,
            },
        }),
    }
}

/// Hands `candidate` to `containing_span` when that span is its containing block (it is
/// absolutely positioned), else lets it bubble up.
fn claim(
    span_claims: &mut Vec<(u32, OofCandidate)>,
    bubbling: &mut OofCandidates,
    containing_span: u32,
    candidate: OofCandidate,
) {
    if containing_span != NONE && candidate.position == taffy::Position::Absolute {
        span_claims.push((containing_span, candidate));
    } else {
        bubbling.push(candidate);
    }
}

/// The offset of a `position: relative` box.
fn relative_offset(style: &super::tree::BoxStyle<'_>, basis: Size<Option<f32>>) -> Point<f32> {
    if style.position() != taffy::Position::Relative {
        return Point::ZERO;
    }
    let inset = style.inset();
    let left = inset.left.maybe_resolve(basis.width, resolve_calc);
    let right = inset.right.maybe_resolve(basis.width, resolve_calc);
    let top = inset.top.maybe_resolve(basis.height, resolve_calc);
    let bottom = inset.bottom.maybe_resolve(basis.height, resolve_calc);
    Point {
        x: left.or(right.map(|r| -r)).unwrap_or(0.0),
        y: top.or(bottom.map(|b| -b)).unwrap_or(0.0),
    }
}

/// Whether atomic inline `child` is a replaced box with a natural ratio and no natural size
/// (an `<svg>` with only a viewBox) and an `auto` width: it has no min- or max-content
/// width and fills the line's width (Chromium).
fn fills_line(pass: &LayoutPass<'_>, child: NodeId) -> bool {
    pass.lbox(child)
        .replaced()
        .is_some_and(super::replaced::is_ratio_only)
        && pass.style(child).size().width.is_auto()
}

/// Layout inputs for an atomic inline, with sizing keywords on `width` resolved, as Blitz's
/// `inline_box_inputs`.
fn atomic_inputs(
    width_style: taffy::Dimension,
    margin: Rect<f32>,
    child_inputs: LayoutInput,
) -> LayoutInput {
    use taffy::CompactLength;
    let mut inputs = child_inputs;
    inputs.available_space = inputs
        .available_space
        .maybe_sub(margin.sum_axes())
        .maybe_max(Size::ZERO);
    let stretch_width = inputs.available_space.width.into_option();
    let percent_basis = child_inputs.parent_size.width;
    match width_style.tag() {
        CompactLength::MIN_CONTENT_TAG => inputs.available_space.width = AvailableSpace::MinContent,
        CompactLength::MAX_CONTENT_TAG => inputs.available_space.width = AvailableSpace::MaxContent,
        CompactLength::FIT_CONTENT_PX_TAG => {
            inputs.available_space.width = AvailableSpace::Definite(width_style.value())
        }
        CompactLength::FIT_CONTENT_PERCENT_TAG => {
            if let Some(basis) = percent_basis {
                inputs.available_space.width =
                    AvailableSpace::Definite(basis * width_style.value());
            }
        }
        CompactLength::STRETCH_TAG => {
            if let Some(width) = stretch_width {
                inputs.known_dimensions.width = Some(width);
            }
        }
        _ => {}
    }
    inputs
}
