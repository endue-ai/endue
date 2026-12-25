//! What the model hears: Whisper's 80-band log mel features of eight seconds, exactly as Hugging
//! Face's `WhisperFeatureExtractor(chunk_length=8)` computes them with `do_normalize=True`, which is
//! how Smart Turn was trained and is run (its `inference.py`). The last eight seconds of a line,
//! zeros before a shorter one; the whole made zero-mean and unit-variance; a 400-sample periodic
//! Hann window every 160 samples, centred, the edges mirrored; a 400-point FFT's power; 80 Slaney
//! mel bands from 0 to 8 kHz with Slaney's area norm; log10 floored at 1e-10, the last frame
//! dropped, floored again at the top minus 8, then (x + 4) / 4.

use std::f32::consts::PI;
use std::sync::Arc;

use rustfft::num_complex::Complex;
use rustfft::{Fft, FftPlanner};

/// The rate the model takes.
pub const RATE: usize = 16_000;
/// The samples it hears: eight seconds.
pub const SAMPLES: usize = 8 * RATE;
/// Mel bands per frame, and frames.
pub const MELS: usize = 80;
pub const FRAMES: usize = SAMPLES / HOP;
const N_FFT: usize = 400;
const HOP: usize = 160;
const BINS: usize = N_FFT / 2 + 1;
const TOP_HZ: f32 = 8_000.0;
/// `SAMPLES` as a float, for the mean.
const SAMPLES_F: f32 = 128_000.0;

/// A small count as a float: every count here (a frame's samples, bins, bands) is far below 2^16.
fn float(n: usize) -> f32 {
    f32::from(u16::try_from(n).unwrap_or(u16::MAX))
}

/// Slaney's mel scale: linear to 1 kHz, logarithmic above.
fn to_mel(hz: f32) -> f32 {
    if hz >= 1_000.0 {
        15.0 + (hz / 1_000.0).ln() * 27.0 / 6.4f32.ln()
    } else {
        3.0 * hz / 200.0
    }
}

fn to_hz(mel: f32) -> f32 {
    if mel >= 15.0 {
        1_000.0 * (6.4f32.ln() / 27.0 * (mel - 15.0)).exp()
    } else {
        200.0 * mel / 3.0
    }
}

/// A sum as numpy's: pairwise, so eight seconds of f32 lose nothing that shows.
fn sum(x: &[f32]) -> f32 {
    if x.len() <= 128 {
        return x.iter().sum();
    }
    let (a, b) = x.split_at(x.len() / 2);
    sum(a) + sum(b)
}

/// The features' maker: its window, bands and FFT, made once.
pub struct Mel {
    window: Vec<f32>,
    /// Per band, its weight on each FFT bin.
    bands: Vec<Vec<f32>>,
    fft: Arc<dyn Fft<f32>>,
}

impl Default for Mel {
    fn default() -> Self {
        Self::new()
    }
}

impl Mel {
    pub fn new() -> Self {
        let window = (0..N_FFT)
            .map(|i| 0.5 - 0.5 * (2.0 * PI * float(i) / float(N_FFT)).cos())
            .collect();
        let top = to_mel(TOP_HZ);
        let edges: Vec<f32> = (0..MELS + 2)
            .map(|i| to_hz(top * float(i) / float(MELS + 1)))
            .collect();
        let bands = (0..MELS)
            .map(|m| {
                let norm = 2.0 / (edges[m + 2] - edges[m]);
                (0..BINS)
                    .map(|k| {
                        let hz = TOP_HZ * float(k) / float(BINS - 1);
                        let up = (hz - edges[m]) / (edges[m + 1] - edges[m]);
                        let down = (edges[m + 2] - hz) / (edges[m + 2] - edges[m + 1]);
                        up.min(down).max(0.0) * norm
                    })
                    .collect()
            })
            .collect();
        Self {
            window,
            bands,
            fft: FftPlanner::new().plan_fft_forward(N_FFT),
        }
    }

    /// The features of `line` (−1..1 at 16 kHz), `MELS` rows of `FRAMES`, row after row.
    pub fn features(&self, line: &[f32]) -> Vec<f32> {
        let mut x = vec![0.0f32; SAMPLES];
        let take = line.len().min(SAMPLES);
        x[SAMPLES - take..].copy_from_slice(&line[line.len() - take..]);
        let mean = sum(&x) / SAMPLES_F;
        let squares: Vec<f32> = x.iter().map(|v| (v - mean) * (v - mean)).collect();
        let sd = (sum(&squares) / SAMPLES_F + 1e-7).sqrt();
        for v in &mut x {
            *v = (*v - mean) / sd;
        }
        let pad = N_FFT / 2;
        let mut padded = Vec::with_capacity(SAMPLES + 2 * pad);
        padded.extend((1..=pad).rev().map(|i| x[i]));
        padded.extend_from_slice(&x);
        padded.extend((1..=pad).map(|i| x[SAMPLES - 1 - i]));
        let mut out = vec![0.0f32; MELS * FRAMES];
        let mut buf = vec![Complex::new(0.0f32, 0.0); N_FFT];
        let mut power = [0.0f32; BINS];
        for (t, frame) in padded.windows(N_FFT).step_by(HOP).take(FRAMES).enumerate() {
            for ((b, s), w) in buf.iter_mut().zip(frame).zip(&self.window) {
                *b = Complex::new(s * w, 0.0);
            }
            self.fft.process(&mut buf);
            for (p, b) in power.iter_mut().zip(&buf) {
                *p = b.norm_sqr();
            }
            for (m, band) in self.bands.iter().enumerate() {
                let energy: f32 = band.iter().zip(&power).map(|(w, p)| w * p).sum();
                out[m * FRAMES + t] = energy.max(1e-10).log10();
            }
        }
        let top = out.iter().copied().fold(f32::MIN, f32::max);
        for v in &mut out {
            *v = (v.max(top - 8.0) + 4.0) / 4.0;
        }
        out
    }
}
