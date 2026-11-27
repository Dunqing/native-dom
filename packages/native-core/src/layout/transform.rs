//! 2D transforms of boxes (`transform`, `translate`, `rotate`, `scale` and
//! `transform-origin`), for geometry reads. 3D components are flattened.

use style::properties::ComputedValues;
use style::values::computed::{CSSPixelLength, Length};
use style::values::generics::transform::{GenericRotate, GenericScale, GenericTranslate};
use taffy::{Point, Rect};

/// `[a, b, c, d, e, f]`: x' = a*x + c*y + e, y' = b*x + d*y + f.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Affine(pub [f32; 6]);

impl Affine {
    pub const IDENTITY: Self = Self([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);

    fn translate(x: f32, y: f32) -> Self {
        Self([1.0, 0.0, 0.0, 1.0, x, y])
    }

    /// `self ∘ other`: `other` applies first.
    pub fn compose(&self, other: &Self) -> Self {
        let [a1, b1, c1, d1, e1, f1] = other.0;
        let [a2, b2, c2, d2, e2, f2] = self.0;
        Self([
            a2 * a1 + c2 * b1,
            b2 * a1 + d2 * b1,
            a2 * c1 + c2 * d1,
            b2 * c1 + d2 * d1,
            a2 * e1 + c2 * f1 + e2,
            b2 * e1 + d2 * f1 + f2,
        ])
    }

    pub fn apply(&self, p: Point<f32>) -> Point<f32> {
        let [a, b, c, d, e, f] = self.0;
        Point {
            x: a * p.x + c * p.y + e,
            y: b * p.x + d * p.y + f,
        }
    }

    /// The bounding box of `rect` once transformed.
    pub fn bounds(&self, rect: Rect<f32>) -> Rect<f32> {
        if *self == Self::IDENTITY {
            return rect;
        }
        let corners = [
            self.apply(Point {
                x: rect.left,
                y: rect.top,
            }),
            self.apply(Point {
                x: rect.right,
                y: rect.top,
            }),
            self.apply(Point {
                x: rect.left,
                y: rect.bottom,
            }),
            self.apply(Point {
                x: rect.right,
                y: rect.bottom,
            }),
        ];
        let mut out = Rect {
            left: f32::INFINITY,
            right: f32::NEG_INFINITY,
            top: f32::INFINITY,
            bottom: f32::NEG_INFINITY,
        };
        for c in corners {
            out.left = out.left.min(c.x);
            out.right = out.right.max(c.x);
            out.top = out.top.min(c.y);
            out.bottom = out.bottom.max(c.y);
        }
        out
    }
}

/// The transform of a box with `style` whose border box is `rect` (in the coordinate
/// space its ancestors' transforms apply to), or `None` when it has none.
pub(crate) fn box_transform(style: &ComputedValues, rect: Rect<f32>) -> Option<Affine> {
    let b = style.get_box();
    let has_list = !b.transform.0.is_empty();
    let has_translate = !matches!(b.translate, GenericTranslate::None);
    let has_rotate = !matches!(b.rotate, GenericRotate::None);
    let has_scale = !matches!(b.scale, GenericScale::None);
    if !has_list && !has_translate && !has_rotate && !has_scale {
        return None;
    }
    let width = rect.right - rect.left;
    let height = rect.bottom - rect.top;
    let mut m = Affine::IDENTITY;
    if let GenericTranslate::Translate(x, y, _) = &b.translate {
        let x = x.resolve(Length::new(width)).px();
        let y = y.resolve(Length::new(height)).px();
        m = Affine::translate(x, y).compose(&m);
    }
    // The box's matrix is translate ∘ rotate ∘ scale ∘ transform, around the origin.
    let mut tail = Affine::IDENTITY;
    if let GenericRotate::Rotate(angle) | GenericRotate::Rotate3D(_, _, _, angle) = &b.rotate {
        let (s, c) = angle.radians().sin_cos();
        tail = tail.compose(&Affine([c, s, -s, c, 0.0, 0.0]));
    }
    if let GenericScale::Scale(sx, sy, _) = &b.scale {
        tail = tail.compose(&Affine([*sx, 0.0, 0.0, *sy, 0.0, 0.0]));
    }
    if has_list {
        let reference = euclid::default::Rect::new(
            euclid::default::Point2D::new(CSSPixelLength::new(0.0), CSSPixelLength::new(0.0)),
            euclid::default::Size2D::new(CSSPixelLength::new(width), CSSPixelLength::new(height)),
        );
        if let Ok((t, _)) = b.transform.to_transform_3d_matrix(Some(&reference)) {
            tail = tail.compose(&Affine([t.m11, t.m12, t.m21, t.m22, t.m41, t.m42]));
        }
    }
    let local = m.compose(&tail);
    let origin = &b.transform_origin;
    let ox = rect.left + origin.horizontal.resolve(Length::new(width)).px();
    let oy = rect.top + origin.vertical.resolve(Length::new(height)).px();
    Some(
        Affine::translate(ox, oy)
            .compose(&local)
            .compose(&Affine::translate(-ox, -oy)),
    )
}
