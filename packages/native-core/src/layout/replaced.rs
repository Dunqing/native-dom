//! Replaced elements and form controls: leaves with an intrinsic size.

use taffy::{compute_leaf_layout, LayoutInput, LayoutOutput, NodeId, Size};

use super::text::{line_height, FontMetrics};
use super::tree::{resolve_calc, LayoutPass};
use crate::{DocumentStore, NodeId as DomId, NodeKind};

#[derive(Clone, Copy, Debug)]
pub(crate) enum Replaced {
    /// An image or other replaced content with an optional natural size.
    Image {
        width: Option<f32>,
        height: Option<f32>,
        default_width: f32,
        default_height: f32,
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
    element.attributes.get(name).map(String::as_str)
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
    };
    Some(match local {
        "img" => image(0.0, 0.0),
        "svg" => image(300.0, 150.0),
        "canvas" => Replaced::Image {
            width: Some(attr_px(store, id, "width").unwrap_or(300.0)),
            height: Some(attr_px(store, id, "height").unwrap_or(150.0)),
            default_width: 300.0,
            default_height: 150.0,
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
                        if e.local_name == "option" {
                            let text =
                                crate::serializer::text_content(store, c).unwrap_or_default();
                            let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
                            widest = widest.max(font.measure(&text));
                        } else if e.local_name == "optgroup" {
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
                // Buttons lay out their value as content.
                "button" | "submit" | "reset" => return None,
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
    let mut output = compute_leaf_layout(inputs, &style, resolve_calc, |known, available| {
        let intrinsic = intrinsic_size(replaced, &font, line);
        let ratio = match replaced {
            Replaced::Image {
                width: Some(w),
                height: Some(h),
                ..
            } if h > 0.0 => Some(w / h),
            _ => None,
        };
        let _ = available;
        let width = known.width.unwrap_or_else(|| match (known.height, ratio) {
            (Some(h), Some(r)) => h * r,
            _ => intrinsic.width,
        });
        let height = known.height.unwrap_or_else(|| match ratio {
            Some(r) if known.width.is_some() => width / r,
            _ => intrinsic.height,
        });
        Size { width, height }
    });
    // Text controls have the baseline of their (vertically centered) line of text.
    if matches!(
        replaced,
        Replaced::TextField { .. } | Replaced::Select { .. } | Replaced::TextArea { .. }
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

/// The content-box size of a replaced box that has no specified size.
fn intrinsic_size(replaced: Replaced, font: &FontMetrics, line: f32) -> Size<f32> {
    match replaced {
        Replaced::Image {
            width,
            height,
            default_width,
            default_height,
        } => match (width, height) {
            (Some(w), Some(h)) => Size {
                width: w,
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
            width: (average_char_width(font) * size).round(),
            height: line,
        },
        Replaced::TextArea { cols, rows } => Size {
            width: (font.advance('0') * cols).round(),
            height: line * rows,
        },
        Replaced::Check => Size {
            width: 13.0,
            height: 13.0,
        },
        Replaced::Select { text_width } => Size {
            width: text_width + 20.0,
            height: line.max(font.normal_line_height()),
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

/// Chromium sizes text fields from the font's average character width (the OS/2
/// `xAvgCharWidth`): 0.441 em in Arial, 0.401 em in Times New Roman.
fn average_char_width(font: &FontMetrics) -> f32 {
    use super::text::Face;
    let em = match font.face {
        Face::Sans => 904.0 / 2048.0,
        Face::Serif => 821.0 / 2048.0,
        Face::Mono => 0.6,
    };
    em * font.size
}
