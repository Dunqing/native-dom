//! Replaced elements and form controls: leaves with an intrinsic size.

use taffy::{compute_leaf_layout, LayoutInput, LayoutOutput, NodeId, Size};

use super::text::{line_height, FontMetrics};
use super::tree::{resolve_calc, LayoutPass};
use crate::{DocumentStore, ElementNamespace, NodeId as DomId, NodeKind};

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Replaced {
    /// An image or other replaced content with an optional natural size.
    Image {
        width: Option<f32>,
        height: Option<f32>,
        default_width: f32,
        default_height: f32,
        /// A natural aspect ratio without a natural size (an `<svg>`'s viewBox).
        ratio: Option<f32>,
    },
    /// An `<input type=image>` without an available image: its alt text after a 16px
    /// broken-image icon, as Chromium's fallback content lays it out. `text_width` is the
    /// text's width, 0 for white space alone (the icon alone); `None` for an empty alt
    /// text, which shows nothing.
    ImageAlt {
        text_width: Option<f32>,
    },
    /// A single-line text field `size` characters wide.
    TextField {
        size: f32,
    },
    TextArea {
        cols: f32,
        rows: f32,
    },
    /// A check box or radio button.
    Check,
    /// A select: a drop-down menu list when `rows` is zero, else a list box that many
    /// options tall.
    Select {
        text_width: f32,
        rows: f32,
    },
    /// An `<input type=submit|reset|button>`: one line of its label.
    Button {
        text_width: f32,
    },
    Range,
    /// An `<input type=date|time|datetime-local|month|week>`.
    DateTime {
        kind: DateTimeKind,
    },
    Color,
    /// An `<input type=file>`; `zero_width` is the advance of the digit zero.
    File {
        zero_width: f32,
    },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum DateTimeKind {
    Date,
    Time,
    DateTimeLocal,
    Month,
    Week,
}

fn attr_px(store: &DocumentStore, id: DomId, name: &str) -> Option<f32> {
    let value = attr(store, id, name)?.trim();
    let end = value
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(value.len());
    let parsed = value[..end].parse::<f32>().ok()?;
    (!value.ends_with('%')).then_some(parsed)
}

fn attr<'a>(store: &'a DocumentStore, id: DomId, name: &str) -> Option<&'a str> {
    store.attribute(id, name).ok().flatten()
}

/// The widest labels in a select's list of options, by kind.
struct WidestLabels<'a> {
    font: FontMetrics,
    /// Leaves an element out with its subtree.
    skip: &'a dyn Fn(DomId) -> bool,
    /// Options outside an optgroup.
    options: Option<f32>,
    /// Options in an optgroup.
    grouped: Option<f32>,
    /// Optgroup labels, which are bold.
    optgroups: Option<f32>,
}

impl WidestLabels<'_> {
    /// Measures the options and optgroups of `select`, walking it as
    /// [`DocumentStore::option_element_ids`] does (without recursion: script can nest
    /// elements in a select as deep as it likes).
    fn walk(&mut self, store: &DocumentStore, select: DomId) {
        let max = |widest: &mut Option<f32>, width: f32| {
            *widest = Some(widest.map_or(width, |w| w.max(width)));
        };
        // Elements whose children to visit, and whether they are in an optgroup.
        let mut stack = vec![(select, false)];
        while let Some((parent, grouped)) = stack.pop() {
            let mut child = store.node(parent).ok().and_then(|n| n.first_child);
            while let Some(c) = child {
                let Ok(data) = store.node(c) else { break };
                child = data.next_sibling;
                let NodeKind::Element(e) = &data.kind else {
                    continue;
                };
                if (self.skip)(c) {
                    continue;
                }
                if e.namespace != ElementNamespace::Html {
                    stack.push((c, grouped));
                    continue;
                }
                match e.local_name.as_str() {
                    "option" => {
                        let width = self.font.measure(&option_label(store, c));
                        let widest = if grouped {
                            &mut self.grouped
                        } else {
                            &mut self.options
                        };
                        max(widest, width);
                    }
                    "select" | "datalist" => {}
                    "optgroup" if grouped => {}
                    "optgroup" => {
                        let bold = FontMetrics {
                            bold: true,
                            ..self.font
                        };
                        let label = collapse_white_space(attr(store, c, "label").unwrap_or(""));
                        max(&mut self.optgroups, bold.measure(&label));
                        stack.push((c, true));
                    }
                    _ => stack.push((c, grouped)),
                }
            }
        }
    }
}

/// An option's label: its `label` attribute unless empty, else its text.
fn option_label(store: &DocumentStore, option: DomId) -> String {
    match attr(store, option, "label") {
        Some(label) if !label.is_empty() => collapse_white_space(label),
        _ => collapse_white_space(
            &crate::serializer::text_content(store, option).unwrap_or_default(),
        ),
    }
}

/// `text` with ASCII white space stripped and collapsed, as option and optgroup labels
/// show it (a no-break space stays).
fn collapse_white_space(text: &str) -> String {
    text.split(|c: char| c.is_ascii_whitespace())
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Whether [`classify`] classifies an HTML element named `local`.
pub(crate) fn is_replaced_name(local: &str) -> bool {
    matches!(
        local,
        "img"
            | "svg"
            | "canvas"
            | "video"
            | "iframe"
            | "embed"
            | "object"
            | "textarea"
            | "select"
            | "input"
    )
}

/// The replaced-content kind of element `id`, if it is a replaced element or a form
/// control laid out as a leaf. Font metrics come from `style`, only for the controls
/// whose size depends on their text.
pub(crate) fn classify(
    store: &DocumentStore,
    id: DomId,
    local: &str,
    style: &style::properties::ComputedValues,
    display_none: &dyn Fn(DomId) -> bool,
) -> Option<Replaced> {
    let font = || FontMetrics::from_style(style);
    let image = |default_width, default_height| Replaced::Image {
        width: attr_px(store, id, "width"),
        height: attr_px(store, id, "height"),
        default_width,
        default_height,
        ratio: None,
    };
    // The natural size of the image the runtime loaded. An SVG image without a width or a
    // height takes the default object size's (300x150), as an inline <svg> does.
    let available = |natural: crate::document::NaturalSize| Replaced::Image {
        width: natural.width,
        height: natural.height,
        default_width: 300.0,
        default_height: 150.0,
        ratio: natural.ratio,
    };
    Some(match local {
        // Until an image is available, the width and height attributes stand in for it.
        "img" => store
            .image_natural_size(id)
            .map_or_else(|| image(0.0, 0.0), available),
        "svg" => {
            // The viewBox gives an outer <svg> a natural aspect ratio. Its width and
            // height attributes are presentational hints for the CSS width and height
            // (stylo/hints.rs), not a natural size, so `max-width` doesn't scale the
            // height they set (Chromium).
            let view_box: Vec<f32> = attr(store, id, "viewBox")
                .unwrap_or("")
                .split(|c: char| c.is_whitespace() || c == ',')
                .filter(|s| !s.is_empty())
                .filter_map(|s| s.parse().ok())
                .collect();
            let ratio = (view_box.len() == 4 && view_box[2] > 0.0 && view_box[3] > 0.0)
                .then(|| view_box[2] / view_box[3]);
            available(crate::document::NaturalSize {
                width: None,
                height: None,
                ratio,
            })
        }
        // A canvas's width and height are non-negative integers (`10.5` is 10).
        "canvas" => Replaced::Image {
            width: Some(attr_px(store, id, "width").map_or(300.0, f32::trunc)),
            height: Some(attr_px(store, id, "height").map_or(150.0, f32::trunc)),
            default_width: 300.0,
            default_height: 150.0,
            ratio: None,
        },
        // A missing width or height is the default object size's, not scaled by its ratio:
        // `<video width=100>` is 100x150 (Chromium).
        "video" | "iframe" | "embed" | "object" => image(300.0, 150.0),
        "textarea" => Replaced::TextArea {
            cols: attr_px(store, id, "cols")
                .filter(|c| *c > 0.0)
                .unwrap_or(20.0),
            rows: attr_px(store, id, "rows")
                .filter(|r| *r > 0.0)
                .unwrap_or(2.0),
        },
        "select" => {
            // Chromium shows a list box for `multiple` or a `size` above 1, four rows
            // tall unless `size` says otherwise.
            let size = attr_px(store, id, "size").filter(|s| *s > 0.0);
            let rows = if attr(store, id, "multiple").is_some() || size.is_some_and(|s| s > 1.0) {
                size.unwrap_or(4.0).floor()
            } else {
                0.0
            };
            // Sized to the widest label in its list of options. A list box leaves out the
            // options and optgroups that have no box, as Chromium 158 does; a drop-down
            // measures every option.
            let mut labels = WidestLabels {
                font: font(),
                skip: if rows > 0.0 { display_none } else { &|_| false },
                options: None,
                grouped: None,
                optgroups: None,
            };
            labels.walk(store, id);
            let options = labels.options.unwrap_or(0.0);
            // In a list box, its optgroups' bold labels too, and its grouped options are
            // indented by the UA sheet's 20px of padding where other options have 2px
            // (author padding on the options isn't taken into account).
            let widest = if rows > 0.0 {
                options
                    .max(labels.optgroups.unwrap_or(0.0))
                    .max(labels.grouped.map_or(0.0, |w| w + 18.0))
            } else {
                options.max(labels.grouped.unwrap_or(0.0))
            };
            Replaced::Select {
                text_width: widest,
                rows,
            }
        }
        "input" => {
            let kind = attr(store, id, "type")
                .unwrap_or("text")
                .to_ascii_lowercase();
            match kind.as_str() {
                "checkbox" | "radio" => Replaced::Check,
                "range" => Replaced::Range,
                "date" => Replaced::DateTime {
                    kind: DateTimeKind::Date,
                },
                "time" => Replaced::DateTime {
                    kind: DateTimeKind::Time,
                },
                "datetime-local" => Replaced::DateTime {
                    kind: DateTimeKind::DateTimeLocal,
                },
                "month" => Replaced::DateTime {
                    kind: DateTimeKind::Month,
                },
                "week" => Replaced::DateTime {
                    kind: DateTimeKind::Week,
                },
                "color" => Replaced::Color,
                "file" => Replaced::File {
                    zero_width: zero_width(&font()),
                },
                "image" => match store.image_natural_size(id) {
                    Some(natural) => available(natural),
                    // The fallback shows Chromium's alt text: the alt attribute, else the
                    // title, else the value, else the default label; an empty one shows
                    // nothing.
                    None => {
                        let text = attr(store, id, "alt")
                            .or_else(|| attr(store, id, "title"))
                            .or_else(|| attr(store, id, "value"))
                            .unwrap_or("Submit");
                        use style::computed_values::white_space_collapse::T as Collapse;
                        let collapsed;
                        let shown = match style.get_inherited_text().white_space_collapse {
                            Collapse::Collapse | Collapse::PreserveBreaks => {
                                collapsed = collapse_white_space(text);
                                collapsed.as_str()
                            }
                            _ => text,
                        };
                        Replaced::ImageAlt {
                            text_width: (!text.is_empty()).then(|| {
                                if shown.is_empty() {
                                    0.0
                                } else {
                                    font().measure(shown)
                                }
                            }),
                        }
                    }
                },
                // An input button has no child nodes; its label is its value, or the
                // default label of a submit or reset button (Chromium's "Submit" and
                // "Reset"). The UA sheet gives it `white-space: pre`.
                "button" | "submit" | "reset" => {
                    let value = control_text(store, id);
                    let has_value = store
                        .control_state(id)
                        .is_some_and(|state| state.value.is_some())
                        || attr(store, id, "value").is_some();
                    let label = match kind.as_str() {
                        "submit" if !has_value => "Submit",
                        "reset" if !has_value => "Reset",
                        _ => value.as_str(),
                    };
                    Replaced::Button {
                        text_width: font().measure(label),
                    }
                }
                _ => Replaced::TextField {
                    size: attr_px(store, id, "size")
                        .filter(|s| *s > 0.0)
                        .unwrap_or(20.0),
                },
            }
        }
        _ => return None,
    })
}

/// A text control's value: the runtime's current value when the user or script changed it,
/// else the `value` attribute (inputs) or the text content (textareas).
pub(crate) fn control_text(store: &DocumentStore, id: DomId) -> String {
    if let Some(value) = store
        .control_state(id)
        .and_then(|state| state.value.as_ref())
    {
        return value.clone();
    }
    let NodeKind::Element(element) = &store
        .node(id)
        .map(|n| &n.kind)
        .unwrap_or(&NodeKind::Document)
    else {
        return String::new();
    };
    if element.local_name == html5ever::local_name!("textarea") {
        let text = crate::serializer::text_content(store, id).unwrap_or_default();
        // The HTML parser drops a newline right after <textarea>.
        let text = text.replace("\r\n", "\n").replace('\r', "\n");
        return text.strip_prefix('\n').map(str::to_owned).unwrap_or(text);
    }
    element
        .attributes
        .get("value")
        .map(str::to_owned)
        .unwrap_or_default()
}

/// The size of a text control's value laid out in its content box: a single line for a
/// text field; for a textarea, `white-space: pre-wrap` lines that break between words, and
/// inside words that do not fit (`overflow-wrap: break-word`), as Chromium's UA style has.
fn control_text_size(
    text: &str,
    textarea: bool,
    width: f32,
    font: &FontMetrics,
    line: f32,
) -> Size<f32> {
    if !textarea {
        return Size {
            width: font.measure(text),
            height: line,
        };
    }
    let mut lines = 0usize;
    let mut widest: f32 = 0.0;
    for paragraph in text.split('\n') {
        lines += 1;
        let mut x: f32 = 0.0;
        for word in paragraph.split_inclusive(' ') {
            let trimmed = word.trim_end_matches(' ');
            let word_width = font.measure(trimmed);
            let with_space = font.measure(word);
            if x > 0.0 && x + word_width > width {
                widest = widest.max(x);
                lines += 1;
                x = 0.0;
            }
            if word_width > width && width > 0.0 {
                // A word wider than the line breaks between characters.
                for c in trimmed.chars() {
                    let advance = font.advance(c);
                    if x > 0.0 && x + advance > width {
                        widest = widest.max(x);
                        lines += 1;
                        x = 0.0;
                    }
                    x += advance;
                }
                x += with_space - word_width;
            } else {
                // Trailing spaces hang past the line's end.
                x += with_space;
            }
        }
        widest = widest.max(x);
    }
    Size {
        width: widest.min(width),
        height: line * lines as f32,
    }
}

pub(crate) fn compute(
    pass: &mut LayoutPass<'_>,
    node: NodeId,
    inputs: LayoutInput,
) -> LayoutOutput {
    let b = pass.lbox(node);
    let replaced = b.replaced().expect("replaced box");
    let font = FontMetrics::from_style(&b.style);
    let line = line_height(&b.style, &font);
    let style = pass.style(node);
    let (padding, border) = {
        use taffy::{CoreStyle as _, ResolveOrZero as _};
        (
            style
                .padding()
                .resolve_or_zero(inputs.parent_size.width, resolve_calc),
            style
                .border()
                .resolve_or_zero(inputs.parent_size.width, resolve_calc),
        )
    };
    let content_sized = matches!(
        replaced,
        Replaced::TextField { .. } | Replaced::TextArea { .. }
    ) && field_sizing_content(&b.style);
    // `field-sizing: content` sizes a text control to its value, or to its placeholder
    // while the value is empty.
    let sizing_text: &str = match (b.control_text(), b.control_placeholder()) {
        (Some(text), _) if !text.is_empty() => text,
        (_, Some(placeholder)) => placeholder,
        _ => "",
    };
    // An image sizes itself from its aspect ratio and min/max constraints, which the leaf
    // layout below doesn't transfer through.
    let image_size = image_used_size(pass, node, replaced, &b.style, &style, inputs, &font, line);
    let leaf_inputs = match image_size {
        Some(size) => LayoutInput {
            known_dimensions: size.map(Some),
            ..inputs
        },
        None => inputs,
    };
    let mut output = compute_leaf_layout(leaf_inputs, &style, resolve_calc, |known, available| {
        let intrinsic = if content_sized {
            content_size(replaced, sizing_text, known, available, &font, line)
        } else {
            intrinsic_size(replaced, &font, line, &b.style)
        };
        let ratio = natural_ratio(replaced);
        let ratio_only = is_ratio_only(replaced);
        let width = known.width.unwrap_or(match (known.height, ratio) {
            (Some(h), Some(r)) => h * r,
            _ if ratio_only => fill_width(pass, node, inputs, available.width),
            _ => intrinsic.width,
        });
        let height = known.height.unwrap_or_else(|| match ratio {
            Some(r) if known.width.is_some() || ratio_only => width / r,
            _ => intrinsic.height,
        });
        Size { width, height }
    });
    if let Some(size) = image_size {
        output.size = size;
    }
    // A text control's value is its scrollable content (scrollWidth, scrollHeight).
    if let Some(text) = b.control_text() {
        let content_width =
            (output.size.width - padding.left - padding.right - border.left - border.right)
                .max(0.0);
        let textarea = matches!(replaced, Replaced::TextArea { .. });
        let text = control_text_size(text, textarea, content_width, &font, line);
        output.scrollable_overflow_rect = taffy::ScrollableOverflow::new(
            taffy::Rect {
                left: 0.0,
                top: 0.0,
                right: padding.left
                    + text.width.max(if textarea { content_width } else { 0.0 })
                    + padding.right,
                bottom: padding.top + text.height + padding.bottom,
            },
            taffy::Point { x: false, y: false },
        );
    }
    // Text controls have the baseline of their (vertically centered) line of text.
    if matches!(
        replaced,
        Replaced::TextField { .. }
            | Replaced::DateTime { .. }
            | Replaced::Select { .. }
            | Replaced::TextArea { .. }
            | Replaced::Button { .. }
            | Replaced::File { .. }
    ) || matches!(replaced, Replaced::ImageAlt { text_width: Some(w) } if w > 0.0)
    {
        let content =
            output.size.height - (padding.top + padding.bottom + border.top + border.bottom);
        // An image input's alt text starts at the top, beside the icon.
        let first_line = if matches!(
            replaced,
            Replaced::TextArea { .. } | Replaced::ImageAlt { .. }
        ) {
            0.0
        } else {
            (content - line) / 2.0
        };
        let baseline = (padding.top + border.top)
            + first_line
            + (line - font.content_height()) / 2.0
            + font.ascent;
        output.baselines.first = Some(baseline);
        output.baselines.last = Some(baseline);
    }
    output
}

/// Whether `replaced` has a natural aspect ratio but no natural size, as an `<svg>` with a
/// viewBox and no width or height.
pub(crate) fn is_ratio_only(replaced: Replaced) -> bool {
    matches!(
        replaced,
        Replaced::Image {
            width: None,
            height: None,
            ratio: Some(_),
            ..
        }
    )
}

/// The content width of a ratio-only replaced box ([`is_ratio_only`]) with an `auto` width,
/// for `available`, its available content width. As in Chromium, it fills the width it is
/// laid out in and contributes nothing to its container's min- and max-content widths:
/// in an inline-block, a float or an absolutely positioned box it is as wide as the rest
/// of the content (0 alone), in a table cell or an inline flex or grid container 0, and in
/// a grid track as wide as the track.
fn fill_width(
    pass: &LayoutPass<'_>,
    node: NodeId,
    inputs: LayoutInput,
    available: taffy::AvailableSpace,
) -> f32 {
    match available {
        // Block layout measures a child's contribution to its own content-based width in a
        // definite available width without a percentage basis.
        taffy::AvailableSpace::Definite(_)
            if inputs.run_mode == taffy::RunMode::ComputeSize
                && inputs.axis == taffy::RequestedAxis::Horizontal
                && inputs.sizing_mode == taffy::SizingMode::InherentSize
                && inputs.parent_size.width.is_none() =>
        {
            0.0
        }
        taffy::AvailableSpace::Definite(w) => w.max(0.0),
        taffy::AvailableSpace::MaxContent => {
            flex_basis_fill_width(pass, node, inputs).unwrap_or(0.0)
        }
        taffy::AvailableSpace::MinContent => 0.0,
    }
}

/// Taffy measures a flex item's content-based flex basis at the max-content width, where
/// Chromium lays a ratio-only replaced item out in the container's inner width, so it fills
/// a flex row with a definite width and shrinks with its siblings. In a row without one (an
/// inline flex container), the item contributes nothing.
pub(crate) fn flex_basis_fill_width(
    pass: &LayoutPass<'_>,
    node: NodeId,
    inputs: LayoutInput,
) -> Option<f32> {
    use taffy::{CoreStyle as _, ResolveOrZero as _};
    let row = *pass.flex_rows.last()?;
    if inputs.sizing_mode != taffy::SizingMode::ContentSize
        || usize::from(row.node) != pass.lbox(node).parent as usize
    {
        return None;
    }
    let (_, inner_width) = pass.flex_row_inner_width(row.node, row.known_width, row.parent_width);
    let style = pass.style(node);
    let inset = style.margin().resolve_or_zero(inner_width, resolve_calc)
        + style.padding().resolve_or_zero(inner_width, resolve_calc)
        + style.border().resolve_or_zero(inner_width, resolve_calc);
    Some((inner_width? - inset.horizontal_axis_sum()).max(0.0))
}

/// The natural aspect ratio of an image: its natural width over its natural height, or an
/// `<svg>`'s viewBox ratio. A zero dimension gives no ratio (Chromium), which would
/// otherwise divide a known width by 0.
fn natural_ratio(replaced: Replaced) -> Option<f32> {
    match replaced {
        Replaced::Image {
            width: Some(w),
            height: Some(h),
            ..
        } if w > 0.0 && h > 0.0 => Some(w / h),
        Replaced::Image { ratio, .. } => ratio,
        _ => None,
    }
}

/// Whether an image's natural ratio overrides the `aspect-ratio: auto r` its style has (as
/// the width and height attributes hint), so its layout style leaves the ratio out.
pub(crate) fn overrides_aspect_ratio(
    replaced: Replaced,
    style: &style::properties::ComputedValues,
) -> bool {
    let css = style.get_position().aspect_ratio;
    css.auto
        && !matches!(
            css.ratio,
            style::values::generics::position::PreferredRatio::None
        )
        && natural_ratio(replaced).is_some()
}

/// The used border-box size of an image laid out at its inherent size (CSS 2.1 §10.3.2,
/// §10.6.2 and §10.4, with CSS Sizing 4's `aspect-ratio`): an `auto` dimension follows
/// the other through the aspect ratio, then its own min/max constraints; with both `auto`
/// the natural size meets the constraints through the ratio. The ratio is the natural one
/// unless `aspect-ratio` names another (`auto r` only for an image without one). `None`
/// for other boxes, intrinsic sizing, and a non-`auto` ratio on a border box with
/// padding or borders, which the leaf layout handles.
#[allow(clippy::too_many_arguments)]
fn image_used_size(
    pass: &LayoutPass<'_>,
    node: NodeId,
    replaced: Replaced,
    computed: &style::properties::ComputedValues,
    style: &super::tree::BoxStyle<'_>,
    inputs: LayoutInput,
    font: &FontMetrics,
    line: f32,
) -> Option<Size<f32>> {
    use taffy::{CoreStyle as _, MaybeMath as _, MaybeResolve as _, ResolveOrZero as _};
    if !matches!(replaced, Replaced::Image { .. })
        || inputs.sizing_mode != taffy::SizingMode::InherentSize
    {
        return None;
    }
    let parent = inputs.parent_size;
    let padding = style.padding().resolve_or_zero(parent.width, resolve_calc);
    let border = style.border().resolve_or_zero(parent.width, resolve_calc);
    let inset = Size {
        width: padding.left + padding.right + border.left + border.right,
        height: padding.top + padding.bottom + border.top + border.bottom,
    };
    let border_box = style.box_sizing() == taffy::BoxSizing::BorderBox;
    let css = computed.get_position().aspect_ratio;
    let ratio = match (css.auto, natural_ratio(replaced)) {
        (true, Some(natural)) => Some(natural),
        (auto, natural) => match stylo_taffy::convert::aspect_ratio(css) {
            Some(_) if !auto && border_box && (inset.width > 0.0 || inset.height > 0.0) => {
                return None
            }
            Some(r) => Some(r),
            None => natural,
        },
    }
    .filter(|r| r.is_finite() && *r > 0.0);
    let content =
        |v: Option<f32>, inset: f32| v.map(|v| if border_box { (v - inset).max(0.0) } else { v });
    let size = style.size().maybe_resolve(parent, resolve_calc);
    let min = style.min_size().maybe_resolve(parent, resolve_calc);
    let max = style.max_size().maybe_resolve(parent, resolve_calc);
    let min_w = content(min.width, inset.width).unwrap_or(0.0);
    let min_h = content(min.height, inset.height).unwrap_or(0.0);
    let max_w = content(max.width, inset.width)
        .unwrap_or(f32::INFINITY)
        .max(min_w);
    let max_h = content(max.height, inset.height)
        .unwrap_or(f32::INFINITY)
        .max(min_h);
    let known = inputs.known_dimensions;
    let width = known.width.map(|w| (w - inset.width).max(0.0)).or_else(|| {
        content(size.width, inset.width).map(|w| w.maybe_clamp(Some(min_w), Some(max_w)))
    });
    let height = known
        .height
        .map(|h| (h - inset.height).max(0.0))
        .or_else(|| {
            content(size.height, inset.height).map(|h| h.maybe_clamp(Some(min_h), Some(max_h)))
        });
    let natural = || match ratio {
        Some(r) if is_ratio_only(replaced) => {
            let w = fill_width(
                pass,
                node,
                inputs,
                inputs.available_space.width.maybe_sub(inset.width),
            );
            Size {
                width: w,
                height: w / r,
            }
        }
        _ => intrinsic_size(replaced, font, line, computed),
    };
    let (w, h) = match (width, height) {
        (Some(w), Some(h)) => (w, h),
        (Some(w), None) => {
            let h = ratio.map_or_else(|| natural().height, |r| w / r);
            (w, h.max(min_h).min(max_h))
        }
        (None, Some(h)) => {
            let w = ratio.map_or_else(|| natural().width, |r| h * r);
            (w.max(min_w).min(max_w), h)
        }
        (None, None) => {
            let Size {
                width: w,
                height: h,
            } = natural();
            match ratio {
                Some(_) if w > 0.0 && h > 0.0 => {
                    constrain_with_ratio(w, h, min_w, max_w, min_h, max_h)
                }
                _ => (w.max(min_w).min(max_w), h.max(min_h).min(max_h)),
            }
        }
    };
    Some(Size {
        width: w + inset.width,
        height: h + inset.height,
    })
}

/// CSS 2.1 §10.4's table: the size of a replaced box with `auto` width and height, natural
/// size `w`x`h`, under min/max constraints (each max at least its min), keeping the ratio
/// where the constraints allow.
fn constrain_with_ratio(
    w: f32,
    h: f32,
    min_w: f32,
    max_w: f32,
    min_h: f32,
    max_h: f32,
) -> (f32, f32) {
    let (wide, narrow) = (w > max_w, w < min_w);
    let (tall, short) = (h > max_h, h < min_h);
    match (wide, narrow, tall, short) {
        (true, _, true, _) if max_w / w <= max_h / h => (max_w, (max_w * h / w).max(min_h)),
        (true, _, true, _) => ((max_h * w / h).max(min_w), max_h),
        (_, true, _, true) if min_w / w <= min_h / h => ((min_h * w / h).min(max_w), min_h),
        (_, true, _, true) => (min_w, (min_w * h / w).min(max_h)),
        (_, true, true, _) => (min_w, max_h),
        (true, _, _, true) => (max_w, min_h),
        (true, ..) => (max_w, (max_w * h / w).max(min_h)),
        (_, true, ..) => (min_w, (min_w * h / w).min(max_h)),
        (.., true, _) => ((max_h * w / h).max(min_w), max_h),
        (.., true) => ((min_h * w / h).min(max_w), min_h),
        _ => (w, h),
    }
}

/// Whether a box's (carried) `field-sizing` is `content`.
fn field_sizing_content(style: &style::properties::ComputedValues) -> bool {
    use style::properties::PropertyDeclarationId;
    let name = style::custom_properties::Name::from("_nd-field-sizing");
    style.computed_value_to_string(PropertyDeclarationId::Custom(&name)) == "content"
}

/// The content-box size of a text control with `field-sizing: content`, as Chromium sizes
/// it: a text field is as wide as its text (1px, the caret, when empty) and one line tall;
/// a textarea is as tall as its text's lines (at least one) laid out at its width, and,
/// when its width is not set, as wide as its longest line, within the available width.
fn content_size(
    replaced: Replaced,
    text: &str,
    known: Size<Option<f32>>,
    available: Size<taffy::AvailableSpace>,
    font: &FontMetrics,
    line: f32,
) -> Size<f32> {
    let layout_units = |v: f32| (v * 64.0).ceil() / 64.0;
    if !matches!(replaced, Replaced::TextArea { .. }) {
        let width = if text.is_empty() {
            1.0
        } else {
            layout_units(font.measure(text))
        };
        return Size {
            width,
            height: line,
        };
    }
    let wrap = known.width.unwrap_or(match available.width {
        taffy::AvailableSpace::Definite(w) => w,
        _ => f32::INFINITY,
    });
    let laid_out = control_text_size(text, true, wrap, font, line);
    Size {
        width: known.width.unwrap_or(layout_units(laid_out.width)),
        height: laid_out.height.max(line),
    }
}

/// The content-box size of a replaced box that has no specified size.
fn intrinsic_size(
    replaced: Replaced,
    font: &FontMetrics,
    line: f32,
    style: &style::properties::ComputedValues,
) -> Size<f32> {
    match replaced {
        Replaced::Image {
            width,
            height,
            default_width,
            default_height,
            ratio,
        } => match (width, height) {
            (Some(w), Some(h)) => Size {
                width: w,
                height: h,
            },
            (Some(w), None) if ratio.is_some() => Size {
                width: w,
                height: w / ratio.unwrap_or(1.0),
            },
            (None, Some(h)) if ratio.is_some() => Size {
                width: h * ratio.unwrap_or(1.0),
                height: h,
            },
            // A missing dimension is the default object size's (Chromium), unless the
            // ratio gives it.
            (Some(w), None) => Size {
                width: w,
                height: default_height,
            },
            (None, Some(h)) => Size {
                width: default_width,
                height: h,
            },
            (None, None) => Size {
                width: default_width,
                height: default_height,
            },
        },
        // The icon is a 16x16 float beside the text; without text there is no content.
        Replaced::ImageAlt {
            text_width: Some(text_width),
        } => Size {
            width: 16.0 + text_width,
            height: if text_width > 0.0 {
                line.max(16.0)
            } else {
                16.0
            },
        },
        Replaced::ImageAlt { text_width: None } => Size::ZERO,
        Replaced::TextField { size } => Size {
            width: text_field_width(font, size),
            height: line,
        },
        Replaced::TextArea { cols, rows } => {
            use style::computed_values::overflow_x::T as Overflow;
            use stylo_taffy::CopyStyleGetters as _;
            // Chromium adds the scrollbar's thickness when the textarea can scroll
            // vertically, whether or not its text overflows. Its style adjuster turns
            // a textarea's `overflow: visible` into `auto`.
            let scrollbar = match style.clone_overflow_y() {
                Overflow::Visible | Overflow::Auto | Overflow::Scroll => {
                    CHROMIUM_SCROLLBAR_THICKNESS
                }
                _ => 0.0,
            };
            Size {
                width: (char_width(font) * cols).ceil() + scrollbar,
                height: line * rows,
            }
        }
        Replaced::Check => Size {
            width: 13.0,
            height: 13.0,
        },
        // Chromium's menu list: the widest option's text rounded up, plus 20px for the
        // inner padding and the arrow; one line of the font's ascent and descent plus
        // 1px of inner padding above and below.
        Replaced::Select {
            text_width,
            rows: 0.0,
        } => Size {
            // A size-contained menu still has its arrow and inner padding.
            width: if style
                .get_box()
                .container_type
                .intersects(style::values::specified::box_::ContainerType::SIZE)
            {
                20.0
            } else {
                text_width.ceil() + 20.0
            },
            height: font.content_height() + 2.0,
        },
        // Chromium's list box: the widest option with the options' 2px inline padding
        // (no room for a scrollbar), and `rows` items of a line plus 2px each.
        Replaced::Select { text_width, rows } => Size {
            width: text_width + 4.0,
            height: rows * (font.normal_line_height() + 2.0),
        },
        Replaced::Button { text_width } => Size {
            width: text_width,
            height: line,
        },
        Replaced::Range => Size {
            width: 129.0,
            height: 16.0,
        },
        Replaced::DateTime { kind } => date_time_size(kind, font),
        // Chromium's html.css sizes the color input (50x27 border box); this is its
        // content box under the UA padding and border, for a page that unsets them.
        Replaced::Color => Size {
            width: 44.0,
            height: 23.0,
        },
        // Chromium's LayoutFileUploadControl: 34 zero digits wide, as tall as its
        // "Choose File" button (one line, 1px padding and 2px borders above and below).
        Replaced::File { zero_width } => Size {
            width: (34.0 * zero_width).ceil(),
            height: line + 6.0,
        },
    }
}

/// The content box of a date or time input: Chromium lays out its fields ("mm/dd/yyyy",
/// "--:-- --") and its picker indicator in a shadow tree. These are Chromium 158's sizes
/// at 13.3333px (the UA font size) and 16px for each face, with the generic families on
/// Linux (DejaVu Sans Mono for `monospace`, the UA font), interpolated linearly in the
/// font size: within a pixel or two of Chromium's elsewhere.
// The sizes are exact in Chromium's 1/64 px layout units.
#[allow(clippy::excessive_precision)]
fn date_time_size(kind: DateTimeKind, font: &FontMetrics) -> Size<f32> {
    use super::text::Face;
    // Width and height at 13.3333px, then at 16px.
    let ([w13, w16], [h13, h16]) = match (kind, font.face) {
        (DateTimeKind::Time, face) => (
            match face {
                Face::Mono => [98.984375, 114.796875],
                Face::Sans => [90.984375, 104.796875],
                Face::Serif => [88.984375, 102.796875],
            },
            [19.984375, 22.796875],
        ),
        (kind, face) => {
            let widths = match (kind, face) {
                (DateTimeKind::Date, Face::Mono) => [120.328125, 142.0],
                (DateTimeKind::Date, Face::Sans) => [112.328125, 133.0],
                (DateTimeKind::Date, Face::Serif) => [105.328125, 124.0],
                (DateTimeKind::DateTimeLocal, Face::Mono) => [206.328125, 244.0],
                (DateTimeKind::DateTimeLocal, Face::Sans) => [182.328125, 215.0],
                (DateTimeKind::DateTimeLocal, Face::Serif) => [172.328125, 204.0],
                (DateTimeKind::Month, Face::Mono) => [150.328125, 179.0],
                (DateTimeKind::Month, Face::Sans) => [135.328125, 161.0],
                (DateTimeKind::Month, Face::Serif) => [122.328125, 145.0],
                (_, Face::Mono) => [142.328125, 169.0],
                (_, Face::Sans) => [126.328125, 150.0],
                (_, Face::Serif) => [115.328125, 137.0],
            };
            let heights = match face {
                Face::Mono => [17.328125, 21.0],
                Face::Sans => [17.328125, 20.0],
                Face::Serif => [18.0, 20.0],
            };
            (widths, heights)
        }
    };
    const UA_SIZE: f32 = 40.0 / 3.0;
    let t = (font.size - UA_SIZE) / (16.0 - UA_SIZE);
    let at = |a: f32, b: f32| {
        let v = a + (b - a) * t;
        // Chromium's 1/64 px layout units.
        super::text::snap(v).max(0.0)
    };
    Size {
        width: at(w13, w16),
        height: at(h13, h16),
    }
}

/// The advance of the digit zero, from the Liberation fonts' 2048-unit advances (the
/// shared 1/1000 em tables round it), snapped to Chromium's 1/64 px layout unit.
fn zero_width(font: &FontMetrics) -> f32 {
    use super::text::Face;
    let units = match font.face {
        Face::Sans => 1139.0,
        Face::Serif => 1024.0,
        Face::Mono => 1229.0,
    };
    super::text::snap(units * font.size / 2048.0 + font.letter_spacing)
}

/// The width of Chromium's classic scrollbars on Linux.
const CHROMIUM_SCROLLBAR_THICKNESS: f32 = 15.0;

/// The OS/2 `xAvgCharWidth` and the head table's `xMax - xMin` of the Liberation
/// fonts, in units of 1/2048 em, by face and boldness.
fn char_metrics(font: &FontMetrics) -> (f32, f32) {
    use super::text::Face;
    let (avg, bbox) = match (font.face, font.bold) {
        (Face::Sans, false) => (1187, 3780),
        (Face::Sans, true) => (1248, 3658),
        (Face::Serif, false) => (1124, 3732),
        (Face::Serif, true) => (1180, 3867),
        (Face::Mono, false) => (1229, 2508),
        (Face::Mono, true) => (1229, 2414),
    };
    // FreeType sizes fonts in 1/64 px.
    let size = (font.size * 64.0).floor() / 64.0;
    (avg as f32 * size / 2048.0, bbox as f32 * size / 2048.0)
}

/// Chromium's average character width for text controls (`GetAvgCharWidth`): the
/// font's OS/2 average, rounded only when that makes it wider.
fn char_width(font: &FontMetrics) -> f32 {
    let (avg, _) = char_metrics(font);
    avg.max(avg.round())
}

/// Chromium's `TextFieldIntrinsicInlineSize`: `size` average characters plus the
/// difference between the widest glyph box (Skia's `fXMax - fXMin`, rounded) and an
/// average character, rounded up.
fn text_field_width(font: &FontMetrics, size: f32) -> f32 {
    let (_, bbox) = char_metrics(font);
    let char_width = char_width(font);
    let max_char_width = bbox.round();
    let mut width = char_width * size;
    if max_char_width > char_width {
        width += max_char_width - char_width;
    }
    width.ceil()
}
