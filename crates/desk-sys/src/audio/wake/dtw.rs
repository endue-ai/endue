//! How far a stretch of speech is from a template: dynamic time warping over cepstra normalized to
//! zero mean and unit variance, with their deltas; Euclidean frame distance; steps right, down and
//! diagonal inside a band; the path's cost divided by the two lengths. Identical sequences cost 0; the cost grows with the difference.

use super::features::CEPS;

/// How much a frame's change counts beside the frame itself.
const DELTA: f32 = 1.0;

pub type Ceps = [f32; CEPS];
/// A compared frame: the normalized cepstra, then their change across the two frames beside it.
pub type Point = [f32; 2 * CEPS];

/// Each coefficient to zero mean and unit variance over the sequence (CMVN), so the microphone's and
/// the room's colouring, a constant in the cepstrum, and how loud the saying was do not count; then
/// each frame's change across its neighbours beside it.
pub fn normalized(frames: impl Iterator<Item = Ceps> + Clone) -> Vec<Point> {
    let mut mean = [0.0f32; CEPS];
    let mut n = 0.0f32;
    for f in frames.clone() {
        for (m, x) in mean.iter_mut().zip(f) {
            *m += x;
        }
        n += 1.0;
    }
    for m in &mut mean {
        *m /= n.max(1.0);
    }
    let mut var = [0.0f32; CEPS];
    for f in frames.clone() {
        for ((v, x), m) in var.iter_mut().zip(f).zip(mean) {
            *v += (x - m) * (x - m);
        }
    }
    let scale = var.map(|v| 1.0 / ((v / n.max(1.0)).sqrt() + 1e-3));
    let flat: Vec<Ceps> = frames
        .map(|mut f| {
            for ((x, m), k) in f.iter_mut().zip(mean).zip(scale) {
                *x = (*x - m) * k;
            }
            f
        })
        .collect();
    let last = flat.len().saturating_sub(1);
    (0..flat.len())
        .map(|t| {
            let (a, b) = (&flat[t.saturating_sub(1)], &flat[(t + 1).min(last)]);
            let mut p = [0.0; 2 * CEPS];
            p[..CEPS].copy_from_slice(&flat[t]);
            for k in 0..CEPS {
                p[CEPS + k] = DELTA * (b[k] - a[k]);
            }
            p
        })
        .collect()
}

fn distance(a: &Point, b: &Point) -> f32 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (x - y) * (x - y))
        .sum::<f32>()
        .sqrt()
}

/// The warped cost between `a` and `b`, `f32::INFINITY` when the band holds no path. `rows` is
/// scratch space, kept by the caller so a detector allocates once.
pub fn cost(a: &[Point], b: &[Point], rows: &mut Vec<f32>) -> f32 {
    let (n, m) = (a.len(), b.len());
    if n == 0 || m == 0 {
        return f32::INFINITY;
    }
    let band = n.max(m) / 3 + n.abs_diff(m);
    rows.clear();
    rows.resize(2 * (m + 1), f32::INFINITY);
    let (mut prev, mut cur) = (0usize, m + 1);
    rows[prev] = 0.0;
    for i in 1..=n {
        rows[cur..cur + m + 1].fill(f32::INFINITY);
        let centre = i * m / n;
        let from = centre.saturating_sub(band).max(1);
        let to = (centre + band).min(m);
        for j in from..=to {
            let best = rows[prev + j - 1]
                .min(rows[prev + j])
                .min(rows[cur + j - 1]);
            if best.is_finite() {
                rows[cur + j] = best + distance(&a[i - 1], &b[j - 1]);
            }
        }
        std::mem::swap(&mut prev, &mut cur);
    }
    rows[prev + m] / (n + m) as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seq(n: usize, f: impl Fn(usize) -> f32) -> Vec<Ceps> {
        (0..n).map(|i| [f(i); CEPS]).collect()
    }

    fn points(n: usize, f: impl Fn(usize) -> f32) -> Vec<Point> {
        (0..n).map(|i| [f(i); 2 * CEPS]).collect()
    }

    #[test]
    fn the_same_sequence_costs_nothing() {
        let a = points(40, |i| (i as f32 / 5.0).sin());
        assert_eq!(cost(&a, &a, &mut Vec::new()), 0.0);
    }

    #[test]
    fn a_slower_saying_costs_less_than_another_word() {
        let a = points(40, |i| (i as f32 / 5.0).sin());
        let slow = points(52, |i| (i as f32 / 6.5).sin());
        let other = points(40, |i| (i as f32 / 2.0).cos());
        let mut rows = Vec::new();
        assert!(cost(&a, &slow, &mut rows) < cost(&a, &other, &mut rows) / 2.0);
    }

    #[test]
    fn normalizing_takes_a_constant_and_a_scale_away() {
        let a = normalized(seq(10, |i| i as f32).into_iter());
        let b = normalized(seq(10, |i| 3.0 * i as f32 + 7.0).into_iter());
        let close = a
            .iter()
            .zip(&b)
            .all(|(x, y)| x.iter().zip(y).all(|(p, q)| (p - q).abs() < 1e-2));
        assert!(close);
    }
}
