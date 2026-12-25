//! Her voice as a microphone of its own (ADR 0966), for the calls Eris makes: a process that plays
//! nothing else taps itself, silently for the room, and publishes the tap as a device every app can
//! listen to. It is a process of its own because the desk's other sounds are not for the call.
//!
//! [`serve`] is that process: it takes 32-bit floats, mono, at the rate it says first, and ends with
//! its input, so a desk that dies leaves no microphone behind. `Jitter` is its buffer. Beside it is
//! what Core Audio tells of a call: who listens, and which process the other side comes out of. All of
//! it is macOS 14.2 and later; elsewhere there is none.

use std::collections::VecDeque;

/// What the device is called in every app's list of microphones, and its lasting id.
pub const NAME: &str = "Eris (endue)";
pub const UID: &str = "ai.endue.desk.call.voice";

/// The virtual microphones people install, by how their names begin. Those that came with another
/// app (a meeting's, say) are that app's own.
const VIRTUAL: [&str; 3] = ["blackhole", "loopback audio", "vb-cable"];

/// A virtual microphone: what is played to it is heard from it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Loopback {
    /// What every app's list calls it.
    pub name: String,
    pub uid: String,
}

/// Whether a device called `name` is one the person installed to carry sound between apps.
pub fn is_virtual(name: &str) -> bool {
    let name = name.trim().to_lowercase();
    VIRTUAL.iter().any(|begins| name.starts_with(begins))
}

/// The samples between the desk and the device: it starts a little late, so that a short stall is not
/// heard, and never falls far behind.
#[derive(Debug)]
pub struct Jitter {
    queue: VecDeque<f32>,
    /// Playing starts with this many samples, and more than `most` are never kept.
    least: usize,
    most: usize,
    plays: bool,
}

impl Jitter {
    /// For a device at `rate`: 30 ms late, and at most a quarter of a second.
    pub fn new(rate: u32) -> Self {
        let rate = usize::try_from(rate).unwrap_or(48_000);
        Self {
            queue: VecDeque::new(),
            least: rate * 3 / 100,
            most: rate / 4,
            plays: false,
        }
    }

    pub fn push(&mut self, samples: impl IntoIterator<Item = f32>) {
        self.queue.extend(samples);
        if self.queue.len() > self.most {
            // The oldest go: what she says now is what counts.
            let late = self.queue.len() - self.least;
            self.queue.drain(..late);
        }
    }

    pub fn fill(&mut self, out: &mut [f32]) {
        self.plays |= self.queue.len() >= self.least;
        for sample in out {
            *sample = match self.plays {
                true => self.queue.pop_front().unwrap_or(0.0),
                false => 0.0,
            };
        }
        // Once it ran out it waits for enough again, else every late piece is a gap of its own.
        self.plays &= !self.queue.is_empty();
    }
}

/// Cuts bytes as they come into the floats they are; what is left of one waits for the rest.
#[derive(Debug, Default)]
pub struct Floats {
    rest: Vec<u8>,
}

impl Floats {
    pub fn take(&mut self, bytes: &[u8]) -> Vec<f32> {
        self.rest.extend_from_slice(bytes);
        let (whole, rest) = self.rest.as_chunks::<4>();
        let floats = whole.iter().map(|b| f32::from_le_bytes(*b)).collect();
        self.rest = rest.to_vec();
        floats
    }
}

#[cfg(all(feature = "app-sound", feature = "audio", target_os = "macos"))]
pub use super::app_tap::own::{here, input_name, listens, other_side, serve, taken};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_virtual_microphone_is_known_by_its_name_and_another_apps_is_left_alone() {
        for name in [
            "BlackHole 2ch",
            "BlackHole 16ch",
            "Loopback Audio 2",
            "VB-Cable",
        ] {
            assert!(is_virtual(name), "{name}");
        }
        for name in [
            "ZoomAudioDevice",
            "MacBook Pro Microphone",
            "Not BlackHole",
            NAME,
            "",
        ] {
            assert!(!is_virtual(name), "{name}");
        }
    }

    #[test]
    fn it_plays_once_enough_is_there_and_silence_when_it_runs_out() {
        let mut jitter = Jitter::new(1_000);
        let mut out = [9.0; 10];
        jitter.push([0.5; 20]);
        jitter.fill(&mut out);
        assert_eq!(out, [0.0; 10], "too little to start with");
        jitter.push([0.5; 10]);
        for _ in 0..3 {
            jitter.fill(&mut out);
            assert_eq!(out, [0.5; 10]);
        }
        jitter.push([0.25; 5]);
        jitter.fill(&mut out);
        assert_eq!(out, [0.0; 10], "it ran out, so it waits for enough again");
        jitter.push([0.25; 25]);
        jitter.fill(&mut out);
        assert_eq!(out, [0.25; 10]);
    }

    #[test]
    fn after_a_stall_only_the_newest_is_kept() {
        let mut jitter = Jitter::new(1_000);
        jitter.push([0.1; 200]);
        jitter.push([0.9; 100]);
        let mut out = [0.0; 40];
        jitter.fill(&mut out);
        assert_eq!(out[..30], [0.9; 30]);
        assert_eq!(out[30..], [0.0; 10]);
    }

    #[test]
    fn a_float_cut_in_two_is_read_whole() {
        let bytes: Vec<u8> = [0.5_f32, -1.0]
            .iter()
            .flat_map(|f| f.to_le_bytes())
            .collect();
        let mut floats = Floats::default();
        assert_eq!(floats.take(&bytes[..3]), Vec::<f32>::new());
        assert_eq!(floats.take(&bytes[3..6]), [0.5]);
        assert_eq!(floats.take(&bytes[6..]), [-1.0]);
        assert_eq!(floats.take(&[]), Vec::<f32>::new());
    }
}
