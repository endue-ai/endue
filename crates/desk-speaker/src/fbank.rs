//! What the speaker model hears: Kaldi's 80-band log mel filterbank, as the model was trained on it
//! and as sherpa-onnx computes it for its speaker models. 16 kHz samples in −1..1, a 25 ms frame
//! every 10 ms centred on the hop (Kaldi's `snip_edges = false`, the edges mirrored), the frame's DC
//! taken out, pre-emphasis 0.97, Povey's window, a 512-point FFT's power, 80 triangular bands from
//! 20 Hz to 7.6 kHz on Kaldi's mel scale, and their natural log, floored at the f32 epsilon.

use std::f32::consts::PI;

/// The rate the model takes.
pub const RATE: usize = 16_000;
/// Mel bands per frame.
pub const BANDS: usize = 80;
/// Samples per frame (25 ms) and per hop (10 ms).
const FRAME: usize = 400;
pub(crate) const HOP: usize = 160;
const FFT: usize = 512;
const LOW_HZ: f32 = 20.0;
const HIGH_HZ: f32 = 7_600.0;
const PREEMPHASIS: f32 = 0.97;

/// A count as a float: every count here (samples of a frame, bins, bands) is far below 2^16.
pub(crate) fn float(n: usize) -> f32 {
    f32::from(u16::try_from(n).unwrap_or(u16::MAX))
}

/// The filterbank: its window, its bands and the FFT's twiddles, made once.
pub struct Fbank {
    window: Vec<f32>,
    /// Per band: the first FFT bin it weighs and the weights from there.
    bands: Vec<(usize, Vec<f32>)>,
    twiddles: Vec<(f32, f32)>,
}

impl Default for Fbank {
    fn default() -> Self {
        Self::new()
    }
}

fn mel(hz: f32) -> f32 {
    1127.0 * (1.0 + hz / 700.0).ln()
}

impl Fbank {
    pub fn new() -> Self {
        let window = (0..FRAME)
            .map(|i| (0.5 - 0.5 * (2.0 * PI * float(i) / float(FRAME - 1)).cos()).powf(0.85))
            .collect();
        let (low, high) = (mel(LOW_HZ), mel(HIGH_HZ));
        let delta = (high - low) / float(BANDS + 1);
        let bin_hz = float(RATE) / float(FFT);
        let bands = (0..BANDS)
            .map(|b| {
                let left = low + float(b) * delta;
                let centre = left + delta;
                let right = centre + delta;
                // Kaldi weighs the first FFT/2 bins, not the Nyquist one.
                let weights: Vec<(usize, f32)> = (0..FFT / 2)
                    .filter_map(|k| {
                        let m = mel(bin_hz * float(k));
                        (m > left && m < right).then(|| {
                            let w = if m <= centre {
                                (m - left) / (centre - left)
                            } else {
                                (right - m) / (right - centre)
                            };
                            (k, w)
                        })
                    })
                    .collect();
                let first = weights.first().map_or(0, |&(k, _)| k);
                (first, weights.into_iter().map(|(_, w)| w).collect())
            })
            .collect();
        let twiddles = (0..FFT / 2)
            .map(|k| {
                let angle = -2.0 * PI * float(k) / float(FFT);
                (angle.cos(), angle.sin())
            })
            .collect();
        Self {
            window,
            bands,
            twiddles,
        }
    }

    /// The frames of `samples` (−1..1 at 16 kHz), `BANDS` values each: Kaldi's count with
    /// `snip_edges = false`, (n + hop/2) / hop, none for an empty input.
    pub fn frames(&self, samples: &[f32]) -> Vec<[f32; BANDS]> {
        let n = samples.len();
        let count = (n + HOP / 2) / HOP;
        let mut out = Vec::with_capacity(count);
        let mut frame = vec![0.0f32; FRAME];
        let mut re = vec![0.0f32; FFT];
        let mut im = vec![0.0f32; FFT];
        for f in 0..count {
            // The frame is centred on the hop's middle; past either end the signal is mirrored.
            for (j, x) in frame.iter_mut().enumerate() {
                *x = samples
                    .get(mirrored(f * HOP + HOP / 2 + j, FRAME / 2, n))
                    .copied()
                    .unwrap_or(0.0);
            }
            let mean = frame.iter().sum::<f32>() / float(FRAME);
            for x in &mut frame {
                *x -= mean;
            }
            for j in (1..FRAME).rev() {
                frame[j] -= PREEMPHASIS * frame[j - 1];
            }
            frame[0] -= PREEMPHASIS * frame[0];
            re.fill(0.0);
            im.fill(0.0);
            for (j, (x, w)) in frame.iter().zip(&self.window).enumerate() {
                re[j] = x * w;
            }
            self.fft(&mut re, &mut im);
            let mut bands = [0.0f32; BANDS];
            for (value, (first, weights)) in bands.iter_mut().zip(&self.bands) {
                let energy: f32 = weights
                    .iter()
                    .enumerate()
                    .map(|(i, w)| {
                        let k = first + i;
                        w * (re[k] * re[k] + im[k] * im[k])
                    })
                    .sum();
                *value = energy.max(f32::EPSILON).ln();
            }
            out.push(bands);
        }
        out
    }

    /// An in-place radix-2 FFT of `FFT` points.
    fn fft(&self, re: &mut [f32], im: &mut [f32]) {
        let bits = FFT.trailing_zeros();
        for i in 0..FFT {
            let j = i.reverse_bits() >> (usize::BITS - bits);
            if j > i {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let mut size = 2;
        while size <= FFT {
            let step = FFT / size;
            for start in (0..FFT).step_by(size) {
                for k in 0..size / 2 {
                    let (c, s) = self.twiddles[k * step];
                    let (a, b) = (start + k, start + k + size / 2);
                    let (br, bi) = (re[b] * c - im[b] * s, re[b] * s + im[b] * c);
                    re[b] = re[a] - br;
                    im[b] = im[a] - bi;
                    re[a] += br;
                    im[a] += bi;
                }
            }
            size *= 2;
        }
    }
}

/// The sample at `at - back` of a signal `n` long, mirrored at both ends as Kaldi does: before
/// the start, −s − 1; past the end, 2n − 1 − s.
fn mirrored(at: usize, back: usize, n: usize) -> usize {
    if at < back {
        // −s − 1 with s = at − back < 0.
        let s = back - at;
        return (s - 1).min(n.saturating_sub(1));
    }
    let s = at - back;
    if s < n {
        s
    } else {
        (2 * n).saturating_sub(1 + s)
    }
}

/// Each band less its mean over the frames: the models' `global-mean` normalisation.
pub fn subtract_mean(frames: &mut [[f32; BANDS]]) {
    if frames.is_empty() {
        return;
    }
    let count = float(frames.len().min(usize::from(u16::MAX)));
    for b in 0..BANDS {
        let mean = frames.iter().map(|f| f[b]).sum::<f32>() / count;
        for f in frames.iter_mut() {
            f[b] -= mean;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_edges_are_mirrored_as_kaldi_mirrors_them() {
        assert_eq!(mirrored(0, 200, 1000), 199);
        assert_eq!(mirrored(199, 200, 1000), 0);
        assert_eq!(mirrored(200, 200, 1000), 0);
        assert_eq!(mirrored(1199, 200, 1000), 999);
        assert_eq!(mirrored(1200, 200, 1000), 999);
        assert_eq!(mirrored(1201, 200, 1000), 998);
    }

    #[test]
    fn the_fft_of_a_tone_peaks_at_its_bin() {
        let fbank = Fbank::new();
        let mut re: Vec<f32> = (0..FFT)
            .map(|i| (2.0 * PI * 8.0 * float(i) / float(FFT)).cos())
            .collect();
        let mut im = vec![0.0; FFT];
        fbank.fft(&mut re, &mut im);
        let power: Vec<f32> = re.iter().zip(&im).map(|(r, i)| r * r + i * i).collect();
        let peak = (0..FFT / 2).max_by(|&a, &b| power[a].total_cmp(&power[b]));
        assert_eq!(peak, Some(8));
    }
}
