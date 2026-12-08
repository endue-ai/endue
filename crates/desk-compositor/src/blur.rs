//! How what is behind a rectangle is blurred (ADR 0426): halved a few times, blurred at the smallest
//! size by a Gaussian across and one down, and drawn up again by a half each time, the last of which
//! is what reads it. Each step adds to the variance, and the Gaussian adds what is left of it, so the
//! whole is a Gaussian of the radius asked for. What the halves meet at is fixed to the frame, so a
//! rectangle that moves over something still blurs it alike.

use glam::{Mat4, Vec2};

use crate::convert::px_in;
use crate::types::Rect;

/// From this many pixels on a blur is seen: under it, less than half of an 8-bit step changes.
const SEEN: f32 = 0.25;

/// The most it blurs by, in pixels: a theme's most, 24, on a display of five pixels a unit.
const MOST: f32 = 120.0;

/// How many of the smallest size's texels the Gaussian there has for its standard deviation at
/// least. With less, the steps up show.
const LEAST: f32 = 3.0;

/// The most taps a [`Pass`] has on each side, each between two texels.
pub(crate) const TAPS: usize = 12;

/// A blur of a part of the frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Blur {
    /// The frame's whole pixels that show it.
    pub shown: Rect,
    /// Those it is worked out for, with what it reads around them. It may reach past the frame. Its
    /// corners are multiples of `1 << halves`.
    pub area: Rect,
    /// How often it is halved.
    pub halves: u32,
    /// The Gaussian's standard deviation, in texels of the smallest size.
    sigma: f32,
}

/// A pass of a blur, as `blur.wgsl` reads it. It fits an item's block.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub(crate) struct Pass {
    /// Where the target's first texel is in what is read, in its texels, and how many of those a
    /// texel of the target is.
    from: [f32; 4],
    /// Where in what is read it may be read, `x0 y0 x1 y1`, in its texels.
    inside: [f32; 4],
    /// Which way the taps go, how many there are on each side, and the weight in the middle.
    along: [f32; 4],
    /// Each how far from the middle, in texels, and its weight.
    taps: [[f32; 4]; TAPS],
    rest: [f32; 4],
}

/// What a pass reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum From {
    /// What is drawn so far.
    Drawn,
    /// The blur's own target of this number.
    Own(usize),
}

/// A pass: what it reads, the number of the blur's own target it draws into, how large it is there,
/// and how it reads.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Step {
    pub from: From,
    pub into: usize,
    pub size: (u32, u32),
    pub pass: Pass,
}

impl Blur {
    /// The blur by `radius`, in the units of a node with the transform `world`, for the frame's
    /// whole pixels `shown`. None where it is not seen.
    pub fn new(radius: f32, world: &Mat4, shown: Rect) -> Option<Blur> {
        let scale = world.x_axis.truncate().length() * world.y_axis.truncate().length();
        let radius = radius * scale.sqrt();
        if !radius.is_finite() || radius < SEEN {
            return None;
        }
        let radius = radius.min(MOST);
        let (mut halves, mut sigma) = (0, radius);
        // Halved once more, what is left is a quarter of what is, less what that step adds.
        loop {
            let next = (sigma * sigma - 1.0) / 4.0;
            if next < LEAST * LEAST {
                break;
            }
            (halves, sigma) = (halves + 1, next.sqrt());
        }
        let texel = (1u32 << halves) as f32;
        // The Gaussian's, one for the halves and one for the steps up.
        let reach = ((3.0 * sigma).ceil() + 2.0) * texel;
        let (min, max) = (shown.min() - reach, shown.max() + reach);
        let area = Rect::from_corners((min / texel).floor(), (max / texel).ceil());
        Some(Blur {
            shown,
            area: Rect::from_corners(area.min() * texel, area.max() * texel),
            halves,
            sigma,
        })
    }

    /// How large its own targets are, in the order of their numbers: one for each half, and one more
    /// of the last one's size; or two of the area's.
    pub fn targets(&self) -> Vec<(u32, u32)> {
        let last = self.halves;
        let sizes = (last.min(1)..=last).map(|half| self.size(half));
        sizes.chain([self.size(last)]).collect()
    }

    /// The number of its own target that shows it, and how many of its texels a pixel is.
    pub fn result(&self) -> (usize, f32) {
        if self.halves == 0 { (1, 1.0) } else { (0, 0.5) }
    }

    /// The size of its area, halved `halves` times.
    fn size(&self, halves: u32) -> (u32, u32) {
        let side = |length: f32| px_in(length) >> halves;
        (side(self.area.width), side(self.area.height))
    }

    /// Its passes, over what is drawn so far in `drawn`, the frame's pixels of a target whose first
    /// texel is the first of them. Past them, those at their edge are repeated.
    pub fn steps(&self, drawn: Rect) -> Vec<Step> {
        let last = self.halves;
        // The target of a half, which each step up draws over: what was in it has been read.
        let of = |half: u32| (half - 1) as usize;
        let own = |half: u32| From::Own(of(half));
        let whole = |half: u32| {
            let (w, h) = self.size(half);
            Rect::new(0.0, 0.0, w as f32, h as f32)
        };
        let first = self.area.min() - drawn.min();
        let seen = Rect::new(0.0, 0.0, drawn.width, drawn.height);
        let step = |from, into, half, pass| Step {
            from,
            into,
            size: self.size(half),
            pass,
        };
        let mut steps = Vec::new();
        for half in 1..=last {
            let pass = match half {
                1 => Pass::scaled(first, 2.0, seen),
                _ => Pass::scaled(Vec2::ZERO, 2.0, whole(half - 1)),
            };
            let from = if half == 1 {
                From::Drawn
            } else {
                own(half - 1)
            };
            steps.push(step(from, of(half), half, pass));
        }
        // Across into the spare one, and down from there.
        let (across, down) = (Vec2::X, Vec2::Y);
        if last == 0 {
            let pass = Pass::scaled(first, 1.0, seen).blurred(across, self.sigma);
            steps.push(step(From::Drawn, 0, 0, pass));
            let pass = Pass::scaled(Vec2::ZERO, 1.0, whole(0)).blurred(down, self.sigma);
            steps.push(step(From::Own(0), 1, 0, pass));
            return steps;
        }
        let spare = last as usize;
        let same = Pass::scaled(Vec2::ZERO, 1.0, whole(last));
        let pass = same.blurred(across, self.sigma);
        steps.push(step(own(last), spare, last, pass));
        let pass = same.blurred(down, self.sigma);
        steps.push(step(From::Own(spare), of(last), last, pass));
        for half in (1..last).rev() {
            let pass = Pass::scaled(Vec2::ZERO, 0.5, whole(half + 1));
            steps.push(step(own(half + 1), of(half), half, pass));
        }
        steps
    }
}

impl Pass {
    /// One that reads once a texel, where that one's middle is: `first` is where the target's first
    /// texel is in what is read, and `scale` how many of its texels one of the target is. Nothing
    /// outside `inside` is read.
    fn scaled(first: Vec2, scale: f32, inside: Rect) -> Pass {
        let (min, max) = (inside.min() + 0.5, inside.max() - 0.5);
        Pass {
            from: [first.x, first.y, scale, 0.0],
            inside: [min.x, min.y, max.x, max.y],
            along: [0.0, 0.0, 0.0, 1.0],
            taps: [[0.0; 4]; TAPS],
            rest: [0.0; 4],
        }
    }

    /// The same, blurred along `way` by a Gaussian of standard deviation `sigma` texels. Each tap
    /// reads two texels, between them by their weights.
    fn blurred(self, way: Vec2, sigma: f32) -> Pass {
        let reach = px_in((3.0 * sigma).ceil()) as usize;
        let weight = |n: usize| (-((n * n) as f32) / (2.0 * sigma * sigma)).exp();
        let sum = weight(0) + 2.0 * (1..=reach).map(weight).sum::<f32>();
        let mut taps = [[0.0; 4]; TAPS];
        let count = reach.div_ceil(2).min(TAPS);
        for (n, tap) in taps[..count].iter_mut().enumerate() {
            let near = 2 * n + 1;
            let (a, b) = match near < reach {
                true => (weight(near), weight(near + 1)),
                false => (weight(near), 0.0),
            };
            *tap = [near as f32 + b / (a + b), (a + b) / sum, 0.0, 0.0];
        }
        Pass {
            along: [way.x, way.y, count as f32, weight(0) / sum],
            taps,
            ..self
        }
    }
}

#[cfg(test)]
#[path = "blur_tests.rs"]
mod tests;
