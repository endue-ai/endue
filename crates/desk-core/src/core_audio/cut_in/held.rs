//! A near voice that holds (ADR 0886). While her line plays, the person's voice with hers taken out
//! cuts her once it has held `HOLD_MS`, before any word of it is heard. A frame counts when the
//! near-voice gate is open on it, it is voiced (periodic between 70 and 400 Hz, as a voice's vowels
//! are; a cough, a key's click and a breath are not), and the canceller took less out of it than
//! it takes out of her voice alone, by `MARGIN_DB` (as much, and what is left is her own voice).
//! What it takes out of her voice alone is learned from the frames the gate stays shut on while
//! the microphone hears her, and is `FIRST_TAKEN_DB` until then. One run of such frames goes on over
//! gaps of up to `GAP_MS`, the stops between syllables; it holds once `HOLD_MS` lie between its
//! first and latest voiced frames and half of them were voiced. Echo captures run at 16 kHz.

/// How long the person's voice holds before it cuts her: 400 ms.
pub(in crate::core_audio) const HOLD_MS: u32 = 400;
/// A gap in one run of the voice: 100 ms.
const GAP_MS: u32 = 100;
const FRAME_MS: u32 = 20;
/// A frame this periodic, or more, is voiced.
const VOICED: f32 = 0.5;
/// What the canceller takes out of her voice alone before it was heard doing so, in dB.
const FIRST_TAKEN_DB: f32 = 25.0;
/// A frame of the person's takes this much less out than her voice alone, at least.
const MARGIN_DB: f32 = 15.0;
/// What is left of a frame with this little taken out is never only hers.
const LEAST_HERS_DB: f32 = 10.0;
/// The microphone hears her when it is louder than this, in dBFS.
const HEARD_DB: f32 = -50.0;
/// Periodicity is read at 8 kHz, over the frame and the one before it (40 ms).
const STEP: usize = 2;
const LEAST_LAG: usize = 8_000 / 400;
const MOST_LAG: usize = 8_000 / 70;

/// One near voice as it holds, frame by frame.
pub(super) struct Hold {
    /// Frames since the run's first voiced frame, up to its latest one, and how many were voiced.
    span: u32,
    voiced: u32,
    gap: u32,
    /// The run was answered: a cut, or a voice told another's.
    settled: bool,
    last: Vec<f32>,
    /// What the canceller takes out of her voice alone, in dB, as learned.
    taken: f32,
}

impl Default for Hold {
    fn default() -> Self {
        Self {
            span: 0,
            voiced: 0,
            gap: 0,
            settled: false,
            last: Vec::new(),
            taken: FIRST_TAKEN_DB,
        }
    }
}

impl Hold {
    /// One cleaned 20 ms frame: whether the gate is open on it, and the microphone's level before
    /// and after the canceller, in dBFS. True on each voiced frame from the one it holds on, until
    /// `settle` or the run ends.
    pub(super) fn frame(
        &mut self,
        samples: &[i16],
        open: bool,
        heard_db: f32,
        clean_db: f32,
    ) -> bool {
        let taken_db = heard_db - clean_db;
        // Her voice alone: what the canceller takes out of it.
        if !open && heard_db > HEARD_DB && taken_db > LEAST_HERS_DB {
            self.taken = 0.9 * self.taken + 0.1 * taken_db;
        }
        let hers = taken_db > (self.taken - MARGIN_DB).max(LEAST_HERS_DB);
        let now: Vec<f32> = samples
            .chunks(STEP)
            .map(|pair| mean(pair.iter().map(|&s| f32::from(s))))
            .collect();
        let periodic = periodicity(&self.last, &now);
        self.last = now;
        let counts = open && !hers && periodic >= VOICED;
        if counts {
            self.span += self.gap + 1;
            self.voiced += 1;
            self.gap = 0;
        } else if self.span > 0 {
            self.gap += 1;
            if self.gap * FRAME_MS > GAP_MS {
                let (last, taken) = (std::mem::take(&mut self.last), self.taken);
                *self = Self {
                    last,
                    taken,
                    ..Self::default()
                };
            }
        }
        counts
            && self.span * FRAME_MS > HOLD_MS
            && self.voiced * 2 * FRAME_MS >= HOLD_MS
            && !self.settled
    }

    /// The run was answered: it holds no more until a new one begins.
    pub(super) fn settle(&mut self) {
        self.settled = true;
    }
}

/// How periodic `last` then `now` are, at 8 kHz: the highest normalised correlation of the window
/// with itself between 70 and 400 Hz, 0 for silence.
fn periodicity(last: &[f32], now: &[f32]) -> f32 {
    let window: Vec<f32> = last.iter().chain(now).copied().collect();
    if window.len() < 2 * MOST_LAG {
        return 0.0;
    }
    let middle = mean(window.iter().copied());
    let x: Vec<f32> = window.iter().map(|v| v - middle).collect();
    (LEAST_LAG..=MOST_LAG)
        .map(|lag| {
            let (a, b) = (&x[..x.len() - lag], &x[lag..]);
            let ab: f32 = a.iter().zip(b).map(|(p, q)| p * q).sum();
            let aa: f32 = a.iter().map(|p| p * p).sum();
            let bb: f32 = b.iter().map(|q| q * q).sum();
            if aa <= f32::EPSILON || bb <= f32::EPSILON {
                0.0
            } else {
                ab / (aa * bb).sqrt()
            }
        })
        .fold(0.0, f32::max)
}

fn mean(values: impl Iterator<Item = f32>) -> f32 {
    let (sum, count) = values.fold((0.0, 0.0), |(sum, count), v| (sum + v, count + 1.0));
    if count == 0.0 { 0.0 } else { sum / count }
}

#[cfg(test)]
#[path = "held_tests.rs"]
mod tests;
