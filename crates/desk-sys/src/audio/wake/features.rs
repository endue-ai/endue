//! What the wake engine hears: 16 kHz LINEAR16 into one feature frame every 10 ms, 13 mel-frequency
//! cepstral coefficients over a 25 ms Hann window (pre-emphasis 0.97, a 512-point FFT, 26 mel bands
//! from 60 Hz to 7.6 kHz, c1 to c13) with the frame's level in dBFS beside them. No allocation per
//! frame after the first.

use std::f32::consts::PI;

/// The rate the engine takes; a capture at another rate is refused above it.
pub const RATE: u32 = 16_000;
/// Samples per window (25 ms) and per hop (10 ms).
const WINDOW: usize = 400;
const HOP: usize = 160;
const FFT: usize = 512;
const MELS: usize = 26;
/// Cepstral coefficients a frame keeps.
pub const CEPS: usize = 13;

/// One 10 ms step of the signal.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Feature {
    pub ceps: [f32; CEPS],
    /// The window's RMS level in dBFS, −100 for digital silence.
    pub level_db: f32,
}

/// Turns samples into features as they arrive, keeping only the part of a window not yet used.
pub struct Features {
    hann: Vec<f32>,
    /// Per mel band: the first FFT bin and the weights from it.
    bands: Vec<(usize, Vec<f32>)>,
    dct: Vec<[f32; MELS]>,
    twiddles: Vec<(f32, f32)>,
    pending: Vec<f32>,
    /// The same window before pre-emphasis, for its level.
    raw: Vec<f32>,
    last: f32,
    re: Vec<f32>,
    im: Vec<f32>,
}

impl Default for Features {
    fn default() -> Self {
        Self::new()
    }
}

impl Features {
    pub fn new() -> Self {
        let hann = (0..WINDOW)
            .map(|i| 0.5 - 0.5 * (2.0 * PI * i as f32 / (WINDOW - 1) as f32).cos())
            .collect();
        let mel = |hz: f32| 2595.0 * (1.0 + hz / 700.0).log10();
        let hz = |mel: f32| 700.0 * (10f32.powf(mel / 2595.0) - 1.0);
        let (low, high) = (mel(60.0), mel(7600.0));
        let edges: Vec<f32> = (0..MELS + 2)
            .map(|i| {
                hz(low + (high - low) * i as f32 / (MELS + 1) as f32) * FFT as f32 / RATE as f32
            })
            .collect();
        let bands = (0..MELS)
            .map(|m| {
                let (a, b, c) = (edges[m], edges[m + 1], edges[m + 2]);
                let first = a.ceil() as usize;
                let weights = (first..=c.floor() as usize)
                    .map(|k| {
                        let k = k as f32;
                        if k <= b {
                            (k - a) / (b - a)
                        } else {
                            (c - k) / (c - b)
                        }
                    })
                    .collect();
                (first, weights)
            })
            .collect();
        let dct = (1..=CEPS)
            .map(|n| {
                let mut row = [0.0; MELS];
                for (m, w) in row.iter_mut().enumerate() {
                    *w = (PI * n as f32 * (m as f32 + 0.5) / MELS as f32).cos();
                }
                row
            })
            .collect();
        let twiddles = (0..FFT / 2)
            .map(|k| {
                let a = -2.0 * PI * k as f32 / FFT as f32;
                (a.cos(), a.sin())
            })
            .collect();
        Self {
            hann,
            bands,
            dct,
            twiddles,
            pending: Vec::with_capacity(WINDOW),
            raw: Vec::with_capacity(WINDOW),
            last: 0.0,
            re: vec![0.0; FFT],
            im: vec![0.0; FFT],
        }
    }

    /// Take the next samples; `out` hears each feature frame they complete.
    pub fn push(&mut self, samples: &[i16], mut out: impl FnMut(Feature)) {
        for &s in samples {
            let x = f32::from(s) / 32768.0;
            self.pending.push(x - 0.97 * self.last);
            self.raw.push(x);
            self.last = x;
            if self.pending.len() == WINDOW {
                out(self.frame());
                self.pending.drain(..HOP);
                self.raw.drain(..HOP);
            }
        }
    }

    fn frame(&mut self) -> Feature {
        let energy: f32 = self.raw.iter().map(|x| x * x).sum::<f32>() / WINDOW as f32;
        let level_db = if energy > 0.0 {
            (10.0 * energy.log10()).max(-100.0)
        } else {
            -100.0
        };
        self.re.fill(0.0);
        self.im.fill(0.0);
        for (i, (x, w)) in self.pending.iter().zip(&self.hann).enumerate() {
            self.re[i] = x * w;
        }
        fft(&mut self.re, &mut self.im, &self.twiddles);
        let mut logs = [0.0f32; MELS];
        for (log, (first, weights)) in logs.iter_mut().zip(&self.bands) {
            let power: f32 = weights
                .iter()
                .enumerate()
                .map(|(j, w)| {
                    let k = first + j;
                    w * (self.re[k] * self.re[k] + self.im[k] * self.im[k])
                })
                .sum();
            *log = (power + 1e-10).ln();
        }
        let mut ceps = [0.0; CEPS];
        for (c, row) in ceps.iter_mut().zip(&self.dct) {
            *c = row.iter().zip(&logs).map(|(a, b)| a * b).sum();
        }
        Feature { ceps, level_db }
    }
}

/// An in-place radix-2 FFT of `FFT` points.
fn fft(re: &mut [f32], im: &mut [f32], twiddles: &[(f32, f32)]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let step = n / len;
        for start in (0..n).step_by(len) {
            for k in 0..len / 2 {
                let (wr, wi) = twiddles[k * step];
                let (a, b) = (start + k, start + k + len / 2);
                let tr = re[b] * wr - im[b] * wi;
                let ti = re[b] * wi + im[b] * wr;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
        len <<= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frame_every_ten_ms_after_the_first_window() {
        let mut f = Features::new();
        let mut n = 0;
        f.push(&vec![0i16; 16_000], |_| n += 1);
        assert_eq!(n, (16_000 - WINDOW) / HOP + 1);
    }

    #[test]
    fn the_fft_finds_a_tone_in_its_bin() {
        let tw: Vec<(f32, f32)> = (0..FFT / 2)
            .map(|k| {
                let a = -2.0 * PI * k as f32 / FFT as f32;
                (a.cos(), a.sin())
            })
            .collect();
        let mut re: Vec<f32> = (0..FFT)
            .map(|i| (2.0 * PI * 32.0 * i as f32 / FFT as f32).cos())
            .collect();
        let mut im = vec![0.0; FFT];
        fft(&mut re, &mut im, &tw);
        let peak = (0..FFT / 2).max_by(|&a, &b| re[a].hypot(im[a]).total_cmp(&re[b].hypot(im[b])));
        assert_eq!(peak, Some(32));
    }

    #[test]
    fn silence_reads_the_floor() {
        let mut f = Features::new();
        let mut last = None;
        f.push(&[0i16; WINDOW], |x| last = Some(x));
        assert_eq!(last.map(|x| x.level_db), Some(-100.0));
    }
}
