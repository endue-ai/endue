//! The wake engine (ADR 0503): it hears only whether her name was said, nothing else, on this
//! computer. The person says the name a few times once (`Template::learn`); from then on each
//! capture's frames go through `Detector::push`, which keeps the last two seconds of features and
//! no audio, and compares the stretch that just ended with each template by dynamic time warping
//! over mel cepstra (`dtw`, `features`). Below `threshold` it is her name. Speech is the only thing
//! it compares: quiet stretches cost no comparison, so at rest it reads the level and stops there.
//!
//! What it keeps is features of the last `MAX_FRAMES`, overwritten as the next ones come; nothing
//! heard is stored, logged or handed on, and a wake carries only when it was and how sure.

mod dtw;
mod features;

use std::collections::VecDeque;

pub use dtw::{Ceps, Point};
use dtw::{cost, normalized};
pub use features::{CEPS, Feature, Features, RATE};

use crate::{Error, ErrorCode};

/// The cost under which a stretch is her name, measured on the fixtures (ADR 0503).
pub const THRESHOLD: f32 = 1.25;
/// The longest a template may be, in 10 ms frames: two seconds.
pub const MAX_FRAMES: usize = 200;
/// The shortest: a fifth of a second of speech.
const MIN_FRAMES: usize = 20;
/// A stretch is compared every this many frames (30 ms).
const EVERY: u64 = 3;
/// After a wake, nothing wakes again for this many frames (1.5 s).
const REFRACTORY: u64 = 150;
/// A frame this far above the room's floor is speech.
const SPEECH_DB: f32 = 12.0;
/// A stretch is compared only while one of its last this many frames was speech.
const GATE: usize = 8;
/// The quietest a template's frame may be against its loudest and still count as the name.
const TRIM_DB: f32 = 30.0;
/// The lengths a stretch is tried at, against a template's length, as fractions.
const STRETCH: [(usize, usize); 5] = [(4, 5), (9, 10), (1, 1), (11, 10), (5, 4)];

/// Her name as the person says it: the features of one saying, trimmed to the speech in it and
/// mean-normalized. It holds no audio; `ceps` is all a setting keeps.
#[derive(Debug, Clone, PartialEq)]
pub struct Template {
    pub ceps: Vec<Ceps>,
    points: Vec<Point>,
}

impl Template {
    /// The template of one saying of the name at `RATE`: `invalid_params` when it holds no speech, or
    /// less than a fifth or more than two seconds of it.
    pub fn learn(samples: &[i16]) -> Result<Self, Error> {
        let mut frames = Vec::new();
        Features::new().push(samples, |f| frames.push(f));
        let loudest = frames.iter().map(|f| f.level_db).fold(-100.0, f32::max);
        let mut levels: Vec<f32> = frames.iter().map(|f| f.level_db).collect();
        levels.sort_by(f32::total_cmp);
        let floor = levels.get(levels.len() / 10).copied().unwrap_or(-100.0);
        let gate = (loudest - TRIM_DB).max(floor + SPEECH_DB).max(-70.0);
        let speech = |f: &Feature| f.level_db > gate;
        let first = frames.iter().position(speech);
        let last = frames.iter().rposition(speech);
        let (Some(first), Some(last)) = (first, last) else {
            return Err(invalid("the recording holds no speech"));
        };
        let len = last + 1 - first;
        if !(MIN_FRAMES..=MAX_FRAMES).contains(&len) {
            return Err(invalid(&format!(
                "the name takes {} ms here; say it once, within 0.2 to 2 seconds",
                len * 10
            )));
        }
        Ok(Self::from_ceps(
            frames[first..=last].iter().map(|f| f.ceps).collect(),
        ))
    }

    /// A template from kept cepstra, normalized again so a setting edited by hand still compares.
    pub fn from_ceps(ceps: Vec<Ceps>) -> Self {
        let points = normalized(ceps.iter().copied());
        Self { ceps, points }
    }
}

fn invalid(message: &str) -> Error {
    Error::new(ErrorCode::InvalidParams, message.to_owned())
}

/// Her name was heard.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wake {
    /// Milliseconds since the detector started, of the end of the name.
    pub at_ms: u64,
    /// 0..1: 0.5 at the threshold, 1 for the template itself.
    pub confidence: f32,
}

/// Listens for the name in a stream of 16 kHz samples.
pub struct Detector {
    features: Features,
    templates: Vec<Template>,
    threshold: f32,
    recent: VecDeque<Feature>,
    frames: u64,
    quiet_until: u64,
    floor_db: f32,
    rows: Vec<f32>,
    /// Comparisons made, for the measurements of the processor it takes.
    pub compared: u64,
    /// The lowest cost seen, for the measurements.
    pub lowest: f32,
}

impl Detector {
    /// A detector for `templates`; `invalid_params` without one.
    pub fn new(templates: Vec<Template>, threshold: f32) -> Result<Self, Error> {
        if templates.is_empty() {
            return Err(invalid("the wake engine needs her name said at least once"));
        }
        Ok(Self {
            features: Features::new(),
            templates,
            threshold,
            recent: VecDeque::with_capacity(MAX_FRAMES * 5 / 4 + 1),
            frames: 0,
            quiet_until: 0,
            floor_db: -60.0,
            rows: Vec::new(),
            compared: 0,
            lowest: f32::INFINITY,
        })
    }

    /// The next samples; the first wake they complete, if any.
    pub fn push(&mut self, samples: &[i16]) -> Option<Wake> {
        let mut heard = Vec::new();
        let mut features = std::mem::take(&mut self.features);
        features.push(samples, |f| heard.push(f));
        self.features = features;
        let mut wake = None;
        for f in heard {
            wake = wake.or(self.step(f));
        }
        wake
    }

    fn step(&mut self, f: Feature) -> Option<Wake> {
        // The room's floor follows a quieter room at once and a louder one slowly (3 dB a second).
        self.floor_db = if f.level_db < self.floor_db {
            f.level_db
        } else {
            self.floor_db + 0.03
        };
        if self.recent.len() == self.recent.capacity() {
            self.recent.pop_front();
        }
        self.recent.push_back(f);
        self.frames += 1;
        if self.frames < self.quiet_until || !self.frames.is_multiple_of(EVERY) {
            return None;
        }
        // A name ends in speech: the stretch is compared only within 80 ms of speech.
        let gate = self.floor_db + SPEECH_DB;
        if self
            .recent
            .iter()
            .rev()
            .take(GATE)
            .all(|f| f.level_db < gate)
        {
            return None;
        }
        let best = self.best()?;
        self.lowest = self.lowest.min(best);
        if best >= self.threshold {
            return None;
        }
        self.quiet_until = self.frames + REFRACTORY;
        Some(Wake {
            at_ms: self.frames * 10 + 15,
            confidence: (1.0 - best / (2.0 * self.threshold)).clamp(0.0, 1.0),
        })
    }

    /// The lowest cost of any template against the stretches that end now.
    fn best(&mut self) -> Option<f32> {
        let mut best = f32::INFINITY;
        for t in &self.templates {
            for (num, den) in STRETCH {
                let len = (t.points.len() * num + den / 2) / den;
                if len > self.recent.len() {
                    continue;
                }
                let stretch = self.recent.range(self.recent.len() - len..);
                let speech = stretch
                    .clone()
                    .filter(|f| f.level_db >= self.floor_db + SPEECH_DB);
                if speech.count() * 2 < len {
                    continue;
                }
                let query = normalized(stretch.map(|f| f.ceps));
                self.compared += 1;
                best = best.min(cost(&t.points, &query, &mut self.rows));
            }
        }
        best.is_finite().then_some(best)
    }
}
