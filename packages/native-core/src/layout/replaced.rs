//! Replaced elements and form controls: leaves with an intrinsic size.

use taffy::{compute_leaf_layout, LayoutInput, LayoutOutput, NodeId, Size};

use super::text::{line_height, FontMetrics};
use super::tree::{resolve_calc, LayoutPass};
use crate::{DocumentStore, NodeId as DomId, NodeKind};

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
    Select {
        text_width: f32,
    },
    /// An `<input type=submit|reset|button>`: one line of its label.
    Button {
        text_width: f32,
    },
    Range,
    Color,
}

fn attr_px(store: &DocumentStore, id: DomId, name: &str) -> Option<f32> {
    let NodeKind::Element(element) = &store.node(id).ok()?.kind else {
        return None;
    };
    let value = element.attributes.get(name)?.trim();
    let number: String = value
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    let parsed = number.parse::<f32>().ok()?;
    (!value.ends_with('%')).then_some(parsed)
}

fn attr<'a>(store: &'a DocumentStore, id: DomId, name: &str) -> Option<&'a str> {
    let NodeKind::Element(element) = &store.node(id).ok()?.kind else {
        return None;
    };
    element.attributes.get(name)
}

/// The replaced-content kind of element `id`, if it is a replaced element or a form
/// control laid out as a leaf.
pub(crate) fn classify(
    store: &DocumentStore,
    id: DomId,
    local: &str,
    font: &FontMetrics,
) -> Option<Replaced> {
    let image = |default_width, default_height| Replaced::Image {
        width: attr_px(store, id, "width"),
        height: attr_px(store, id, "height"),
        default_width,
        default_height,
        ratio: None,
    };
    Some(match local {
        "img" => image(0.0, 0.0),
        "svg" => {
            // The viewBox gives an outer <svg> a natural aspect ratio.
            let view_box: Vec<f32> = attr(store, id, "viewBox")
                .unwrap_or("")
                .split(|c: char| c.is_whitespace() || c == ',')
                .filter(|s| !s.is_empty())
                .filter_map(|s| s.parse().ok())
                .collect();
            let ratio = (view_box.len() == 4 && view_box[2] > 0.0 && view_box[3] > 0.0)
                .then(|| view_box[2] / view_box[3]);
            Replaced::Image {
                width: attr_px(store, id, "width"),
                height: attr_px(store, id, "height"),
                default_width: 300.0,
                default_height: 150.0,
                ratio,
            }
        }
        "canvas" => Replaced::Image {
            width: Some(attr_px(store, id, "width").unwrap_or(300.0)),
            height: Some(attr_px(store, id, "height").unwrap_or(150.0)),
            default_width: 300.0,
            default_height: 150.0,
            ratio: None,
        },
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
            // Sized to the widest option.
            let mut widest: f32 = 0.0;
            let mut stack = vec![id];
            while let Some(node) = stack.pop() {
                let Ok(data) = store.node(node) else { continue };
                let mut child = data.first_child;
                while let Some(c) = child {
                    let Ok(child_data) = store.node(c) else { break };
                    if let NodeKind::Element(e) = &child_data.kind {
                        if e.local_name == html5ever::local_name!("option") {
                            let text =
                                crate::serializer::text_content(store, c).unwrap_or_default();
                            let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
                            widest = widest.max(font.measure(&text));
                        } else if e.local_name == html5ever::local_name!("optgroup") {
                            stack.push(c);
                        }
                    }
                    child = child_data.next_sibling;
                }
            }
            Replaced::Select { text_width: widest }
        }
        "input" => {
            let kind = attr(store, id, "type")
                .unwrap_or("text")
                .to_ascii_lowercase();
            match kind.as_str() {
                "checkbox" | "radio" => Replaced::Check,
                "range" => Replaced::Range,
                "color" => Replaced::Color,
                "image" => image(0.0, 0.0),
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
                        text_width: font.measure(label),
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
    let replaced = b.replaced.expect("replaced box");
    let font = FontMetrics::from_style(&b.style);
    let line = line_height(&b.style, &font);
    let style = pass.style(node);
    let pb_top = {
        use taffy::{CoreStyle as _, ResolveOrZero as _};
        style
            .padding()
            .top
            .resolve_or_zero(inputs.parent_size.width, resolve_calc)
            + style
                .border()
                .top
                .resolve_or_zero(inputs.parent_size.width, resolve_calc)
    };
    let pb_vertical = {
        use taffy::{CoreStyle as _, ResolveOrZero as _};
        let p = style
            .padding()
            .resolve_or_zero(inputs.parent_size.width, resolve_calc);
        let b = style
            .border()
            .resolve_or_zero(inputs.parent_size.width, resolve_calc);
        p.top + p.bottom + b.top + b.bottom
    };
    let content_sized = matches!(
        replaced,
        Replaced::TextField { .. } | Replaced::TextArea { .. }
    ) && field_sizing_content(&b.style);
    // `field-sizing: content` sizes a text control to its value, or to its placeholder
    // while the value is empty.
    let sizing_text: &str = match (b.control_text.as_deref(), b.control_placeholder.as_deref()) {
        (Some(text), _) if !text.is_empty() => text,
        (_, Some(placeholder)) => placeholder,
        _ => "",
    };
    let mut output = compute_leaf_layout(inputs, &style, resolve_calc, |known, available| {
        let intrinsic = if content_sized {
            content_size(replaced, sizing_text, known, available, &font, line)
        } else {
            intrinsic_size(replaced, &font, line, &b.style)
        };
        let ratio = match replaced {
            Replaced::Image {
                width: Some(w),
                height: Some(h),
                ..
            } if h > 0.0 => Some(w / h),
            Replaced::Image { ratio, .. } => ratio,
            _ => None,
        };
        // With only a ratio, an auto width fills the available width, as Chromium sizes an
        // <svg> that has a viewBox but no width or height.
        let ratio_only = matches!(
            replaced,
            Replaced::Image {
                width: None,
                height: None,
                ratio: Some(_),
                ..
            }
        );
        let width = known.width.unwrap_or(match (known.height, ratio) {
            (Some(h), Some(r)) => h * r,
            _ if ratio_only => match available.width {
                taffy::AvailableSpace::Definite(w) => w,
                _ => intrinsic.width,
            },
            _ => intrinsic.width,
        });
        let height = known.height.unwrap_or_else(|| match ratio {
            Some(r) if known.width.is_some() || ratio_only => width / r,
            _ => intrinsic.height,
        });
        Size { width, height }
    });
    // A text control's value is its scrollable content (scrollWidth, scrollHeight).
    if let Some(text) = pass.lbox(node).control_text.as_deref() {
        use taffy::{CoreStyle as _, ResolveOrZero as _};
        let style = pass.style(node);
        let padding = style
            .padding()
            .resolve_or_zero(inputs.parent_size.width, resolve_calc);
        let border = style
            .border()
            .resolve_or_zero(inputs.parent_size.width, resolve_calc);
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
            | Replaced::Select { .. }
            | Replaced::TextArea { .. }
            | Replaced::Button { .. }
    ) {
        let content = output.size.height - pb_vertical;
        let first_line = if matches!(replaced, Replaced::TextArea { .. }) {
            0.0
        } else {
            (content - line) / 2.0
        };
        let baseline = pb_top + first_line + (line - font.content_height()) / 2.0 + font.ascent;
        output.baselines.first = Some(baseline);
        output.baselines.last = Some(baseline);
    }
    output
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
            (Some(w), None) => Size {
                width: w,
                height: if default_width > 0.0 {
                    w * default_height / default_width
                } else {
                    0.0
                },
            },
            (None, Some(h)) => Size {
                width: if default_height > 0.0 {
                    h * default_width / default_height
                } else {
                    0.0
                },
                height: h,
            },
            (None, None) => Size {
                width: default_width,
                height: default_height,
            },
        },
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
        Replaced::Select { text_width } => Size {
            width: text_width + 20.0,
            height: line.max(font.normal_line_height()),
        },
        Replaced::Button { text_width } => Size {
            width: text_width,
            height: line,
        },
        Replaced::Range => Size {
            width: 129.0,
            height: 16.0,
        },
        Replaced::Color => Size {
            width: 40.0,
            height: 15.0,
        },
    }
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
