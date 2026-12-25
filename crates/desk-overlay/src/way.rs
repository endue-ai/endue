//! The line one of her threads takes outside the desk (ADR 0953): straight, or bowed up and outward
//! from her island as a loose string hangs, and the places along it.

/// How finely a bowed line is measured.
const STEPS: u16 = 96;

/// A place, in points.
type At = (f64, f64);

/// A line from her to a window's rim; `ctrl` is what it leans toward (a quadratic Bézier's).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Way {
    pub from: At,
    pub ctrl: At,
    pub to: At,
}

impl Way {
    /// From `from` to `to`, bowed up and outward by `bend` of how far they lie apart; 0 is straight.
    pub fn new(from: At, to: At, bend: f64) -> Way {
        let (dx, dy) = (to.0 - from.0, to.1 - from.1);
        let middle = (from.0 + dx / 2.0, from.1 + dy / 2.0);
        // To the right it leans one way and to the left the other, so either rises before it falls.
        let bend = if dx < 0.0 { bend } else { -bend };
        let ctrl = (middle.0 - dy * bend, middle.1 + dx * bend);
        Way { from, ctrl, to }
    }

    /// The place `u` of the way along it, 0 at her and 1 at the rim.
    pub fn at(&self, u: f64) -> At {
        let (a, b, c) = ((1.0 - u) * (1.0 - u), 2.0 * (1.0 - u) * u, u * u);
        (
            a * self.from.0 + b * self.ctrl.0 + c * self.to.0,
            a * self.from.1 + b * self.ctrl.1 + c * self.to.1,
        )
    }

    /// Places `gap` apart along it, counted from the rim, at most `most`, each with how far along
    /// the line from her it lies, 0 to 1; none when the line is shorter than `gap`.
    pub fn every(&self, gap: f64, most: usize) -> Vec<(At, f64)> {
        let mut places = Vec::new();
        // How far along by the line's own length, back from the rim, at each step.
        let mut gone = vec![0.0];
        let mut last = self.to;
        for step in 1..=STEPS {
            let next = self.at(1.0 - f64::from(step) / f64::from(STEPS));
            let so_far = gone.last().copied().unwrap_or(0.0);
            gone.push(so_far + (next.0 - last.0).hypot(next.1 - last.1));
            last = next;
        }
        let length = gone.last().copied().unwrap_or(0.0);
        if length < gap {
            return places;
        }
        let mut due = 0.0;
        for (step, pair) in (0..STEPS).zip(gone.windows(2)) {
            let [start, end] = [pair[0], pair[1]];
            while due <= end && places.len() < most {
                let within = if end > start {
                    (due - start) / (end - start)
                } else {
                    0.0
                };
                let u = 1.0 - (f64::from(step) + within) / f64::from(STEPS);
                places.push((self.at(u), 1.0 - due / length));
                due += gap;
            }
        }
        places
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn apart(a: At, b: At) -> f64 {
        (a.0 - b.0).hypot(a.1 - b.1)
    }

    #[test]
    fn a_straight_one_is_a_line_and_a_bowed_one_rises_first_on_either_side() {
        let straight = Way::new((0.0, 0.0), (100.0, 0.0), 0.0);
        assert_eq!(straight.at(0.25), (25.0, 0.0));
        for x in [-300.0, 300.0] {
            let way = Way::new((0.0, 30.0), (x, 130.0), 0.3);
            let middle = way.at(0.5);
            assert!(middle.1 < 80.0, "above the straight line: {middle:?}");
            assert!((middle.0 * x.signum()) > 150.0, "and outward: {middle:?}");
            assert_eq!((way.at(0.0), way.at(1.0)), (way.from, way.to));
        }
    }

    #[test]
    fn places_lie_evenly_along_it_from_the_rim() {
        for bend in [0.0, 0.3] {
            let way = Way::new((10.0, 20.0), (410.0, 320.0), bend);
            let places = way.every(7.0, 800);
            assert_eq!(places[0].0, way.to);
            assert_eq!(places[0].1, 1.0);
            for pair in places.windows(2) {
                let gap = apart(pair[0].0, pair[1].0);
                assert!((6.9..=7.01).contains(&gap), "{gap}");
                assert!(pair[1].1 < pair[0].1, "toward her");
            }
            let last = places.last().unwrap();
            assert!(apart(last.0, way.from) < 7.0);
        }
    }

    #[test]
    fn a_line_too_short_or_too_long_has_none_or_only_so_many() {
        assert!(
            Way::new((0.0, 0.0), (3.0, 0.0), 0.3)
                .every(7.0, 800)
                .is_empty()
        );
        assert!(
            Way::new((5.0, 5.0), (5.0, 5.0), 0.3)
                .every(7.0, 800)
                .is_empty()
        );
        let long = Way::new((0.0, 0.0), (90_000.0, 0.0), 0.0);
        assert_eq!(long.every(7.0, 800).len(), 800);
    }
}
