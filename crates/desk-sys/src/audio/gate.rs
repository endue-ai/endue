//! Whether a near voice speaks on a capture her voice was taken out of (ADR 0610). The person talking
//! to the computer is loud at its microphone; what is left of her voice after the canceller, a TV
//! across the room and steady music are not, or do not rise above the room's own level.
//!
//! The gate keeps the last two seconds of frame levels. The room's floor is their 20th percentile, so
//! steady music raises it and a pause brings it back. A frame is near when it is at least `RISE_DB`
//! above the floor and louder than `NEAR_DB`; the gate opens after three near frames in a row
//! (60 ms) and closes after fifteen that are not (300 ms). For its first 500 ms it only learns the
//! room and stays shut.

use std::collections::VecDeque;

/// A near voice is louder than this, in dBFS RMS over a 20 ms frame.
pub const NEAR_DB: f32 = -35.0;
/// ... and at least this far above the room's floor.
pub const RISE_DB: f32 = 12.0;
/// Frames the gate only learns from: 500 ms.
const WARM: usize = 25;
/// Frames of history the floor is taken from: two seconds.
const HISTORY: usize = 100;
/// Near frames in a row that open the gate, and quiet ones that close it.
const OPEN_AFTER: u32 = 3;
const CLOSE_AFTER: u32 = 15;
/// The floor's percentile of the history, as one in how many: the 20th.
const FLOOR_IN: usize = 5;

/// A near-voice gate over one capture's 20 ms frame levels.
#[derive(Debug, Clone, Default)]
pub struct Gate {
    levels: VecDeque<f32>,
    heard: usize,
    near: u32,
    quiet: u32,
    open: bool,
}

impl Gate {
    pub fn new() -> Self {
        Self::default()
    }

    /// One frame's RMS level in dBFS; answers whether the gate is open after it.
    pub fn push(&mut self, rms_db: f32) -> bool {
        let floor = self.floor();
        self.heard += 1;
        let near = self.heard > WARM && rms_db >= NEAR_DB && rms_db >= floor + RISE_DB;
        if near {
            self.near += 1;
            self.quiet = 0;
        } else {
            self.quiet += 1;
            self.near = 0;
        }
        if !self.open && self.near >= OPEN_AFTER {
            self.open = true;
        } else if self.open && self.quiet >= CLOSE_AFTER {
            self.open = false;
        }
        if self.levels.len() == HISTORY {
            self.levels.pop_front();
        }
        self.levels.push_back(rms_db);
        self.open
    }

    /// Whether a near voice speaks now.
    pub fn is_open(&self) -> bool {
        self.open
    }

    /// The room's floor in dBFS: the 20th percentile of the last two seconds (silence before any).
    pub fn floor(&self) -> f32 {
        if self.levels.is_empty() {
            return super::SILENCE_DB;
        }
        let mut sorted: Vec<f32> = self.levels.iter().copied().collect();
        sorted.sort_by(f32::total_cmp);
        // (len - 1) / FLOOR_IN, rounded half up, in whole numbers.
        let at = (2 * (sorted.len() - 1) + FLOOR_IN) / (2 * FLOOR_IN);
        sorted[at]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(gate: &mut Gate, level: f32, frames: usize) -> bool {
        (0..frames).fold(false, |_, _| gate.push(level))
    }

    #[test]
    fn a_near_voice_over_a_quiet_room_opens_it_after_60_ms_and_silence_closes_it() {
        let mut gate = Gate::new();
        assert!(!run(&mut gate, -70.0, 30));
        assert!(!gate.push(-25.0) && !gate.push(-25.0));
        assert!(gate.push(-25.0), "the third near frame opens it");
        assert!(run(&mut gate, -70.0, 14), "it holds through a short pause");
        assert!(!gate.push(-70.0), "300 ms of quiet close it");
    }

    #[test]
    fn it_learns_the_room_first_and_steady_sound_does_not_open_it() {
        let mut gate = Gate::new();
        assert!(!run(&mut gate, -20.0, 25), "the first 500 ms only learn");
        assert!(!run(&mut gate, -20.0, 200), "steady music is the room");
        assert!(!run(&mut gate, -45.0, 50), "quieter than a near voice");
    }
}
