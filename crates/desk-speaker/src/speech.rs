//! The speech in a line: the stretch from its first loud 20 ms frame to its last, so the quiet
//! before and after it does not dilute the voice. A frame is loud 15 dB over the line's own floor
//! (its 10th percentile) and over −50 dBFS.

use crate::fbank::float;

/// Samples per level frame: 20 ms at 16 kHz.
const FRAME: usize = 320;
const OVER_FLOOR_DB: f32 = 15.0;
const QUIET_DB: f32 = -50.0;

/// The speech of `samples` (−1..1); empty when nothing in it is loud.
pub fn trimmed(samples: &[f32]) -> &[f32] {
    let levels: Vec<f32> = samples
        .as_chunks::<FRAME>()
        .0
        .iter()
        .map(|frame| {
            let power = frame.iter().map(|x| x * x).sum::<f32>() / float(FRAME);
            10.0 * (power + 1e-10).log10()
        })
        .collect();
    if levels.is_empty() {
        return &samples[..0];
    }
    let mut sorted = levels.clone();
    sorted.sort_by(f32::total_cmp);
    let floor = sorted[sorted.len() / 10];
    let loud = (floor + OVER_FLOOR_DB).max(QUIET_DB);
    let first = levels.iter().position(|&l| l > loud);
    let last = levels.iter().rposition(|&l| l > loud);
    match (first, last) {
        (Some(first), Some(last)) => &samples[first * FRAME..(last + 1) * FRAME],
        _ => &samples[..0],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_quiet_around_a_tone_is_cut_and_silence_is_empty() {
        let mut line = vec![0.0001f32; 16_000];
        for (i, x) in line.iter_mut().enumerate().skip(4_800).take(6_400) {
            *x = 0.3 * (float(i % 64) / 64.0 * std::f32::consts::TAU).sin();
        }
        let speech = trimmed(&line);
        assert_eq!(speech.len(), 6_400);
        assert!(trimmed(&[0.0; 16_000]).is_empty());
        assert!(trimmed(&[0.1; 100]).is_empty());
    }
}
