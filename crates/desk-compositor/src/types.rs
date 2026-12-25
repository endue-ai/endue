//! Plain value types the scene is made of: rectangles, colours, strokes, shadows and texture ids.

use glam::Vec2;

/// An axis-aligned rectangle: top-left corner and size, in the units of the space it lives in
/// (pixels for the screen, the parent group's units for a node).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl Rect {
    /// The unit square, the whole of a texture as a uv rectangle.
    pub const UNIT: Rect = Rect::new(0.0, 0.0, 1.0, 1.0);

    pub const fn new(x: f32, y: f32, width: f32, height: f32) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    /// The rectangle between two corners, in any order.
    pub fn from_corners(a: Vec2, b: Vec2) -> Rect {
        let (min, max) = (a.min(b), a.max(b));
        Rect::new(min.x, min.y, max.x - min.x, max.y - min.y)
    }

    pub fn min(&self) -> Vec2 {
        Vec2::new(self.x, self.y)
    }

    pub fn max(&self) -> Vec2 {
        Vec2::new(self.x + self.width, self.y + self.height)
    }

    pub fn is_empty(&self) -> bool {
        self.width <= 0.0 || self.height <= 0.0
    }

    /// Whether `point` lies inside; the top and left edges are in, the bottom and right edges out.
    pub fn contains(&self, point: Vec2) -> bool {
        point.x >= self.x
            && point.y >= self.y
            && point.x < self.x + self.width
            && point.y < self.y + self.height
    }

    /// The smallest rectangle holding both (an empty one adds nothing).
    pub fn union(&self, other: &Rect) -> Rect {
        if self.is_empty() {
            return *other;
        }
        if other.is_empty() {
            return *self;
        }
        Rect::from_corners(self.min().min(other.min()), self.max().max(other.max()))
    }

    /// The overlap of both, `None` when they do not overlap.
    pub fn intersect(&self, other: &Rect) -> Option<Rect> {
        let (min, max) = (self.min().max(other.min()), self.max().min(other.max()));
        (max.x > min.x && max.y > min.y).then(|| Rect::from_corners(min, max))
    }

    /// Grown by `amount` on every side (shrunk when negative).
    pub fn inflate(&self, amount: f32) -> Rect {
        Rect::new(
            self.x - amount,
            self.y - amount,
            self.width + 2.0 * amount,
            self.height + 2.0 * amount,
        )
    }

    pub fn translate(&self, offset: Vec2) -> Rect {
        Rect::new(
            self.x + offset.x,
            self.y + offset.y,
            self.width,
            self.height,
        )
    }

    /// Rounded out to whole pixels; edges within a thousandth of a pixel of a whole one snap to it
    /// (projection leaves 10.0 as 9.99999).
    pub fn round_out(&self) -> Rect {
        const SNAP: f32 = 1e-3;
        Rect::from_corners((self.min() + SNAP).floor(), (self.max() - SNAP).ceil())
    }
}

/// A colour with straight (not premultiplied) alpha, each channel 0..1, in the target's encoding:
/// render into a non-sRGB format (as browsers blend) and these are the values written.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Color {
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub a: f32,
}

impl Color {
    pub const TRANSPARENT: Color = Color::new(0.0, 0.0, 0.0, 0.0);
    pub const BLACK: Color = Color::new(0.0, 0.0, 0.0, 1.0);
    pub const WHITE: Color = Color::new(1.0, 1.0, 1.0, 1.0);

    pub const fn new(r: f32, g: f32, b: f32, a: f32) -> Color {
        Color { r, g, b, a }
    }

    /// From 8-bit channels.
    pub fn rgba8(r: u8, g: u8, b: u8, a: u8) -> Color {
        let c = |v: u8| f32::from(v) / 255.0;
        Color::new(c(r), c(g), c(b), c(a))
    }

    /// From `0xRRGGBB`, opaque.
    pub fn hex(rgb: u32) -> Color {
        let [_, r, g, b] = rgb.to_be_bytes();
        Color::rgba8(r, g, b, 255)
    }

    /// The same colour with alpha multiplied by `factor`.
    pub fn fade(self, factor: f32) -> Color {
        Color {
            a: self.a * factor,
            ..self
        }
    }

    /// This colour laid over `under`.
    pub(crate) fn over(self, under: Color) -> Color {
        let left = under.a * (1.0 - self.a);
        let a = self.a + left;
        if a <= 0.0 {
            return Color::TRANSPARENT;
        }
        let mix = |top: f32, below: f32| (top * self.a + below * left) / a;
        Color::new(
            mix(self.r, under.r),
            mix(self.g, under.g),
            mix(self.b, under.b),
            a,
        )
    }

    pub(crate) fn to_array(self) -> [f32; 4] {
        [self.r, self.g, self.b, self.a]
    }
}

/// Two colours along a line through the middle of a box, mixed premultiplied, as CSS's
/// `linear-gradient` has them: `angle` is in degrees, 0 up and 90 to the right. The corner it
/// points away from has the first, and the one it points to the second.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gradient {
    pub from: Color,
    pub to: Color,
    pub angle: f32,
}

/// What a rectangle is filled with.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Fill {
    Solid(Color),
    Linear(Gradient),
}

impl Fill {
    /// Its first colour and its last, which are one where it has one.
    pub(crate) fn colours(&self) -> [Color; 2] {
        match *self {
            Fill::Solid(color) => [color, color],
            Fill::Linear(Gradient { from, to, .. }) => [from, to],
        }
    }

    /// How far along its gradient a unit to the right and a unit down go in `rect`, where 1 is all
    /// of it: 0 for one colour, and where the angle or the box gives no line.
    pub(crate) fn step(&self, rect: Rect) -> Vec2 {
        let Fill::Linear(Gradient { angle, .. }) = self else {
            return Vec2::ZERO;
        };
        let (sin, cos) = angle.to_radians().sin_cos();
        let along = Vec2::new(sin, -cos);
        let step = along / (along.abs() * (rect.max() - rect.min())).element_sum();
        if step.is_finite() { step } else { Vec2::ZERO }
    }
}

impl From<Color> for Fill {
    fn from(color: Color) -> Fill {
        Fill::Solid(color)
    }
}

impl From<Gradient> for Fill {
    fn from(gradient: Gradient) -> Fill {
        Fill::Linear(gradient)
    }
}

/// A border drawn inside the rectangle's edge, as CSS draws one.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stroke {
    pub width: f32,
    pub color: Color,
}

/// An outer drop shadow, as CSS `box-shadow` describes one (`blur` is the blur radius, twice the
/// Gaussian's sigma). It lies only around the rectangle: a translucent fill shows none of it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shadow {
    pub offset: Vec2,
    pub blur: f32,
    pub spread: f32,
    pub color: Color,
}

impl Shadow {
    /// The area the shadow paints, around the shape `rect`.
    pub(crate) fn bounds(&self, rect: &Rect) -> Rect {
        rect.translate(self.offset)
            .inflate(self.spread + self.blur * 1.5)
    }
}

/// The union of two optional regions.
pub(crate) fn union(a: Option<Rect>, b: Option<Rect>) -> Option<Rect> {
    match (a, b) {
        (Some(a), Some(b)) => Some(a.union(&b)),
        (a, b) => a.or(b),
    }
}

/// Which corners of a box take its radius; the others are square. A window's content takes its
/// frame's radius where it reaches the frame's corners and keeps the corners under its title bar
/// square (#250).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Corners {
    pub top_left: bool,
    pub top_right: bool,
    pub bottom_right: bool,
    pub bottom_left: bool,
}

impl Corners {
    pub const ALL: Corners = Corners::new(true, true, true, true);
    pub const NONE: Corners = Corners::new(false, false, false, false);
    pub const BOTTOM: Corners = Corners::new(false, false, true, true);

    /// Clockwise from the top left.
    pub const fn new(
        top_left: bool,
        top_right: bool,
        bottom_right: bool,
        bottom_left: bool,
    ) -> Corners {
        Corners {
            top_left,
            top_right,
            bottom_right,
            bottom_left,
        }
    }

    /// The square ones as the shader reads them: bit 0 the top left, then clockwise.
    pub(crate) fn square_bits(self) -> u32 {
        [
            self.top_left,
            self.top_right,
            self.bottom_right,
            self.bottom_left,
        ]
        .iter()
        .enumerate()
        .map(|(i, round)| u32::from(!round) << i)
        .sum()
    }
}

/// The caller's name for a texture registered with the compositor (for example a surface id).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct TextureId(pub u64);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rect_union_intersect_and_contains() {
        let a = Rect::new(0.0, 0.0, 10.0, 10.0);
        let b = Rect::new(5.0, 5.0, 10.0, 10.0);
        assert_eq!(a.union(&b), Rect::new(0.0, 0.0, 15.0, 15.0));
        assert_eq!(a.intersect(&b), Some(Rect::new(5.0, 5.0, 5.0, 5.0)));
        assert_eq!(a.intersect(&Rect::new(20.0, 0.0, 1.0, 1.0)), None);
        assert_eq!(Rect::default().union(&a), a);
        assert!(a.contains(Vec2::new(0.0, 9.99)));
        assert!(!a.contains(Vec2::new(10.0, 5.0)));
        assert_eq!(
            Rect::new(0.4, 0.6, 1.0, 1.0).round_out(),
            Rect::new(0.0, 0.0, 2.0, 2.0)
        );
    }

    #[test]
    fn colours_from_bytes_and_hex() {
        assert_eq!(Color::hex(0xff0000), Color::new(1.0, 0.0, 0.0, 1.0));
        assert_eq!(Color::rgba8(0, 0, 0, 0), Color::TRANSPARENT);
        assert_eq!(Color::WHITE.fade(0.5).a, 0.5);
    }
}
