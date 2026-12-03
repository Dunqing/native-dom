//! `clip-path` geometry for hit testing (CSS Masking 1 §3): whether a point in a box's
//! own coordinate space (its border box before transforms) lies inside the clipping
//! region its `clip-path` defines. Basic shapes (`inset()`, `rect()`, `xywh()`,
//! `circle()`, `ellipse()`, `polygon()`, `path()`) and lone `<geometry-box>` values
//! are supported. `shape()` and `url()` references don't clip: hit testing treats them
//! as `none`.

use style::properties::ComputedValues;
use style::values::computed::basic_shape::{BasicShape, ClipPath, ShapeRadius};
use style::values::computed::length::NonNegativeLengthPercentage;
use style::values::computed::position::PositionOrAuto;
use style::values::computed::{CSSPixelLength, LengthPercentage};
use style::values::generics::basic_shape::{
    ArcSize, ArcSweep, CommandEndPoint, ControlPoint, FillRule, GenericPathOrShapeFunction,
    GenericShapeCommand, ShapeBox, ShapeGeometryBox,
};
use style::values::generics::border::GenericBorderCornerRadius;
use taffy::{Layout, Point, Rect};

/// Whether `style` has a `clip-path` hit testing honours.
pub(super) fn clips(style: &ComputedValues) -> bool {
    match &style.get_svg().clip_path {
        ClipPath::None | ClipPath::Url(_) => false,
        ClipPath::Shape(shape, _) => !matches!(
            **shape,
            BasicShape::PathOrShape(GenericPathOrShapeFunction::Shape(_))
        ),
        ClipPath::Box(_) => true,
    }
}

/// Whether `p` (in the space of the box's untransformed border box, `border_box`) is
/// inside the clipping region of `style`'s `clip-path`.
pub(super) fn contains(
    style: &ComputedValues,
    layout: &Layout,
    border_box: Rect<f32>,
    p: Point<f32>,
) -> bool {
    match &style.get_svg().clip_path {
        ClipPath::None | ClipPath::Url(_) => true,
        ClipPath::Box(geometry) => inside_rect(&reference_box(*geometry, layout, border_box), p),
        ClipPath::Shape(shape, geometry) => {
            let r = reference_box(*geometry, layout, border_box);
            // Shape coordinates are relative to the reference box's origin.
            let local = Point {
                x: p.x - r.left,
                y: p.y - r.top,
            };
            shape_contains(shape, r.right - r.left, r.bottom - r.top, local)
        }
    }
}

/// The reference box of a `<geometry-box>`. For boxes with a CSS layout box, `fill-box`
/// computes to `content-box`, and `stroke-box` and `view-box` to `border-box`.
fn reference_box(geometry: ShapeGeometryBox, layout: &Layout, b: Rect<f32>) -> Rect<f32> {
    let shape_box = match geometry {
        ShapeGeometryBox::ShapeBox(s) => s,
        ShapeGeometryBox::FillBox => ShapeBox::ContentBox,
        ShapeGeometryBox::ElementDependent
        | ShapeGeometryBox::StrokeBox
        | ShapeGeometryBox::ViewBox => ShapeBox::BorderBox,
    };
    let (m, bd, pd) = (layout.margin, layout.border, layout.padding);
    match shape_box {
        ShapeBox::MarginBox => Rect {
            left: b.left - m.left,
            top: b.top - m.top,
            right: b.right + m.right,
            bottom: b.bottom + m.bottom,
        },
        ShapeBox::BorderBox => b,
        ShapeBox::PaddingBox => Rect {
            left: b.left + bd.left,
            top: b.top + bd.top,
            right: b.right - bd.right,
            bottom: b.bottom - bd.bottom,
        },
        ShapeBox::ContentBox => Rect {
            left: b.left + bd.left + pd.left,
            top: b.top + bd.top + pd.top,
            right: b.right - bd.right - pd.right,
            bottom: b.bottom - bd.bottom - pd.bottom,
        },
    }
}

pub(super) fn inside_rect(r: &Rect<f32>, p: Point<f32>) -> bool {
    p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom
}

fn px(lp: &LengthPercentage, basis: f32) -> f32 {
    lp.resolve(CSSPixelLength::new(basis)).px()
}

fn center(position: &PositionOrAuto, w: f32, h: f32) -> (f32, f32) {
    match position {
        PositionOrAuto::Position(p) => (px(&p.horizontal, w), px(&p.vertical, h)),
        PositionOrAuto::Auto => (w / 2.0, h / 2.0),
    }
}

/// A radius along one axis: `sides` are the distances from the center to the box's
/// edges on that axis (`basis` resolves percentages).
fn axis_radius(radius: &ShapeRadius, sides: [f32; 2], basis: f32) -> f32 {
    let [a, b] = sides.map(f32::abs);
    match radius {
        ShapeRadius::Length(lp) => px(&lp.0, basis),
        ShapeRadius::ClosestSide | ShapeRadius::ClosestCorner => a.min(b),
        ShapeRadius::FarthestSide | ShapeRadius::FarthestCorner => a.max(b),
    }
}

fn shape_contains(shape: &BasicShape, w: f32, h: f32, p: Point<f32>) -> bool {
    match shape {
        BasicShape::Rect(inset) => {
            let r = &inset.rect;
            let (top, right) = (px(&r.0, h), px(&r.1, w));
            let (bottom, left) = (px(&r.2, h), px(&r.3, w));
            // As Chromium does, an inset pair larger than the box leaves an empty rect.
            let rect = Rect {
                left,
                top,
                right: left + (w - left - right).max(0.0),
                bottom: top + (h - top - bottom).max(0.0),
            };
            if !inside_rect(&rect, p) {
                return false;
            }
            let corner = |c: &GenericBorderCornerRadius<NonNegativeLengthPercentage>| {
                (px(&c.0.width.0, w), px(&c.0.height.0, h))
            };
            let round = &inset.round;
            let radii = [
                corner(&round.top_left),
                corner(&round.top_right),
                corner(&round.bottom_right),
                corner(&round.bottom_left),
            ];
            inside_rounded(&rect, radii, p)
        }
        BasicShape::Circle(circle) => {
            let (cx, cy) = center(&circle.position, w, h);
            let r = match circle.radius {
                ShapeRadius::Length(ref lp) => px(&lp.0, (w * w + h * h).sqrt() / 2f32.sqrt()),
                ShapeRadius::ClosestSide => cx
                    .abs()
                    .min((w - cx).abs())
                    .min(cy.abs())
                    .min((h - cy).abs()),
                ShapeRadius::FarthestSide => cx
                    .abs()
                    .max((w - cx).abs())
                    .max(cy.abs())
                    .max((h - cy).abs()),
                ShapeRadius::ClosestCorner | ShapeRadius::FarthestCorner => {
                    let corners = [(0.0, 0.0), (w, 0.0), (0.0, h), (w, h)]
                        .map(|(x, y): (f32, f32)| (x - cx).hypot(y - cy));
                    if matches!(circle.radius, ShapeRadius::ClosestCorner) {
                        corners.into_iter().fold(f32::INFINITY, f32::min)
                    } else {
                        corners.into_iter().fold(0.0, f32::max)
                    }
                }
            };
            let (dx, dy) = (p.x - cx, p.y - cy);
            dx * dx + dy * dy <= r * r
        }
        BasicShape::Ellipse(ellipse) => {
            let (cx, cy) = center(&ellipse.position, w, h);
            let rx = axis_radius(&ellipse.semiaxis_x, [cx, w - cx], w);
            let ry = axis_radius(&ellipse.semiaxis_y, [cy, h - cy], h);
            if rx <= 0.0 || ry <= 0.0 {
                return false;
            }
            let (dx, dy) = ((p.x - cx) / rx, (p.y - cy) / ry);
            dx * dx + dy * dy <= 1.0
        }
        BasicShape::Polygon(polygon) => {
            let points: Vec<(f32, f32)> = polygon
                .coordinates
                .iter()
                .map(|c| (px(&c.0, w), px(&c.1, h)))
                .collect();
            fill_contains(polygon.fill, std::iter::once(points.as_slice()), p)
        }
        BasicShape::PathOrShape(GenericPathOrShapeFunction::Path(path)) => {
            let subpaths = flatten(&path.path.normalize(true));
            fill_contains(path.fill, subpaths.iter().map(Vec::as_slice), p)
        }
        BasicShape::PathOrShape(GenericPathOrShapeFunction::Shape(_)) => true,
    }
}

/// Whether `p`, already inside the border box `rect` of a box with `style`, is inside it
/// once its corners are rounded by its `border-radius`.
pub(super) fn inside_border_radius(
    style: &ComputedValues,
    rect: &Rect<f32>,
    p: Point<f32>,
) -> bool {
    let border = style.get_border();
    let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
    let corner = |c: &GenericBorderCornerRadius<NonNegativeLengthPercentage>| {
        (px(&c.0.width.0, w), px(&c.0.height.0, h))
    };
    inside_rounded(
        rect,
        [
            corner(&border.border_top_left_radius),
            corner(&border.border_top_right_radius),
            corner(&border.border_bottom_right_radius),
            corner(&border.border_bottom_left_radius),
        ],
        p,
    )
}

/// Whether `p`, already inside `rect`, is inside it once its corners are rounded with
/// `radii` (top-left, top-right, bottom-right, bottom-left), scaled down as CSS
/// Backgrounds 3 §5.5 says when adjacent radii overlap.
fn inside_rounded(rect: &Rect<f32>, radii: [(f32, f32); 4], p: Point<f32>) -> bool {
    if radii.iter().all(|&(x, y)| x <= 0.0 || y <= 0.0) {
        return true;
    }
    let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
    let [tl, tr, br, bl] = radii;
    let mut f: f32 = 1.0;
    for (sum, side) in [
        (tl.0 + tr.0, w),
        (bl.0 + br.0, w),
        (tl.1 + bl.1, h),
        (tr.1 + br.1, h),
    ] {
        if sum > side {
            f = f.min(side / sum);
        }
    }
    let corners = [
        (tl, rect.left + tl.0 * f, rect.top + tl.1 * f, -1.0, -1.0),
        (tr, rect.right - tr.0 * f, rect.top + tr.1 * f, 1.0, -1.0),
        (br, rect.right - br.0 * f, rect.bottom - br.1 * f, 1.0, 1.0),
        (bl, rect.left + bl.0 * f, rect.bottom - bl.1 * f, -1.0, 1.0),
    ];
    for ((rx, ry), cx, cy, sx, sy) in corners {
        let (rx, ry) = (rx * f, ry * f);
        if rx <= 0.0 || ry <= 0.0 {
            continue;
        }
        // Only the quadrant outside the corner's ellipse center is rounded.
        if (p.x - cx) * sx > 0.0 && (p.y - cy) * sy > 0.0 {
            let (dx, dy) = ((p.x - cx) / rx, (p.y - cy) / ry);
            if dx * dx + dy * dy > 1.0 {
                return false;
            }
        }
    }
    true
}

/// Whether `p` is inside the closed polygons `subpaths` under `rule`.
fn fill_contains<'a>(
    rule: FillRule,
    subpaths: impl Iterator<Item = &'a [(f32, f32)]>,
    p: Point<f32>,
) -> bool {
    let mut winding = 0i32;
    for points in subpaths {
        let n = points.len();
        for i in 0..n {
            let (x0, y0) = points[i];
            let (x1, y1) = points[(i + 1) % n];
            // Half-open in y so a vertex shared by two edges counts once.
            if (y0 <= p.y) != (y1 <= p.y) {
                let t = (p.y - y0) / (y1 - y0);
                if p.x < x0 + t * (x1 - x0) {
                    winding += if y1 > y0 { 1 } else { -1 };
                }
            }
        }
    }
    match rule {
        FillRule::Nonzero => winding != 0,
        FillRule::Evenodd => winding % 2 != 0,
    }
}

/// Segments per curve when flattening; clip paths are hit tested, not painted, so a
/// fixed count is precise enough.
const CURVE_STEPS: usize = 16;

/// The subpaths of an absolute (normalized and reduced) SVG path as polygons.
fn flatten(path: &style::values::specified::svg_path::SVGPathData) -> Vec<Vec<(f32, f32)>> {
    let mut out: Vec<Vec<(f32, f32)>> = Vec::new();
    let mut current: Vec<(f32, f32)> = Vec::new();
    let mut pos = (0.0f32, 0.0f32);
    let end = |point: &CommandEndPoint<_, _>| match point {
        CommandEndPoint::ToPosition(p) => {
            let p: &style::values::generics::position::GenericPosition<f32, f32> = p;
            (p.horizontal, p.vertical)
        }
        CommandEndPoint::ByCoordinate(c) => (c.x, c.y),
    };
    let control = |point: &ControlPoint<_, _>| match point {
        ControlPoint::Absolute(p) => {
            let p: &style::values::generics::position::GenericPosition<f32, f32> = p;
            (p.horizontal, p.vertical)
        }
        ControlPoint::Relative(r) => (r.coord.x, r.coord.y),
    };
    for command in path.commands() {
        match command {
            GenericShapeCommand::Move { point } => {
                if current.len() > 1 {
                    out.push(std::mem::take(&mut current));
                }
                current.clear();
                pos = end(point);
                current.push(pos);
            }
            GenericShapeCommand::Line { point } => {
                pos = end(point);
                current.push(pos);
            }
            GenericShapeCommand::CubicCurve {
                point,
                control1,
                control2,
            } => {
                let (p0, c1, c2, p3) = (pos, control(control1), control(control2), end(point));
                for step in 1..=CURVE_STEPS {
                    let t = step as f32 / CURVE_STEPS as f32;
                    let u = 1.0 - t;
                    let (a, b, c, d) = (u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t);
                    current.push((
                        a * p0.0 + b * c1.0 + c * c2.0 + d * p3.0,
                        a * p0.1 + b * c1.1 + c * c2.1 + d * p3.1,
                    ));
                }
                pos = p3;
            }
            GenericShapeCommand::Arc {
                point,
                radii,
                arc_sweep,
                arc_size,
                rotate,
            } => {
                let to = end(point);
                let ry = match radii.ry {
                    style::values::generics::Optional::Some(ry) => ry,
                    style::values::generics::Optional::None => radii.rx,
                };
                arc(
                    &mut current,
                    pos,
                    to,
                    (radii.rx, ry),
                    *rotate,
                    *arc_size == ArcSize::Large,
                    *arc_sweep == ArcSweep::Cw,
                );
                pos = to;
            }
            GenericShapeCommand::Close => {
                if let Some(&start) = current.first() {
                    if current.len() > 1 {
                        out.push(std::mem::take(&mut current));
                    }
                    pos = start;
                    current.push(start);
                }
            }
            // `normalize(true)` reduces the other commands to lines and cubics.
            _ => {}
        }
    }
    if current.len() > 1 {
        out.push(current);
    }
    out
}

/// Appends an elliptical arc from `from` to `to` (SVG 2 Appendix B.2.4, endpoint to
/// center parameterization).
fn arc(
    out: &mut Vec<(f32, f32)>,
    from: (f32, f32),
    to: (f32, f32),
    radii: (f32, f32),
    rotate_degrees: f32,
    large: bool,
    sweep: bool,
) {
    let (mut rx, mut ry) = (radii.0.abs() as f64, radii.1.abs() as f64);
    if from == to {
        return;
    }
    if rx == 0.0 || ry == 0.0 {
        out.push(to);
        return;
    }
    let phi = (rotate_degrees as f64).to_radians();
    let (sin, cos) = phi.sin_cos();
    let (x1, y1) = (from.0 as f64, from.1 as f64);
    let (x2, y2) = (to.0 as f64, to.1 as f64);
    let (dx, dy) = ((x1 - x2) / 2.0, (y1 - y2) / 2.0);
    let x1p = cos * dx + sin * dy;
    let y1p = -sin * dx + cos * dy;
    let lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if lambda > 1.0 {
        rx *= lambda.sqrt();
        ry *= lambda.sqrt();
    }
    let num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    let den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let mut coef = (num / den).max(0.0).sqrt();
    if large == sweep {
        coef = -coef;
    }
    let cxp = coef * rx * y1p / ry;
    let cyp = -coef * ry * x1p / rx;
    let cx = cos * cxp - sin * cyp + (x1 + x2) / 2.0;
    let cy = sin * cxp + cos * cyp + (y1 + y2) / 2.0;
    let angle = |ux: f64, uy: f64| uy.atan2(ux);
    let theta1 = angle((x1p - cxp) / rx, (y1p - cyp) / ry);
    let mut delta = angle((-x1p - cxp) / rx, (-y1p - cyp) / ry) - theta1;
    if sweep && delta < 0.0 {
        delta += std::f64::consts::TAU;
    } else if !sweep && delta > 0.0 {
        delta -= std::f64::consts::TAU;
    }
    for step in 1..=CURVE_STEPS {
        let t = theta1 + delta * step as f64 / CURVE_STEPS as f64;
        let (st, ct) = t.sin_cos();
        out.push((
            (cos * rx * ct - sin * ry * st + cx) as f32,
            (sin * rx * ct + cos * ry * st + cy) as f32,
        ));
    }
}
