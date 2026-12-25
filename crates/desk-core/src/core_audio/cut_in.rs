//! Cutting in over her (ADR 0610, ADR 0757, ADR 0853). An echo capture has her voice taken out of
//! its frames (`Echo`), and a near-voice gate follows the cleaned frames. While one of her lines
//! plays, a capture of the runtime that transcribes is a cut-in ear (`Cutter`): with the gate open
//! within the last second, words whose first three since her line began hold a cut-in of the
//! language ("잠깐", "wait", "stop" …) end her line at once, and so do two words of the person's own
//! since the near voice began (four characters in Japanese and Chinese), and no fewer than of hers:
//! words that only say they listen ("응", "yeah") are neither, and words her latest lines say are
//! hers, however the recogniser spaced them, and in Korean also when it heard their ending
//! otherwise. Either ends as `audio.played` `cut`, with the words to leave out of the person's next
//! line: up to and with the cut-in, or those before the near voice began. What is left of her voice
//! in the microphone is not the person's. Which words cut her is `cut_in/words.rs`'s. With the
//! person's voice learned, a near voice the speaker model tells is another's does not cut her
//! (`cut_in/whose.rs`). The person's voice that holds 400 ms cuts her before any word of it
//! (`cut_in/held.rs`, ADR 0886), and each decision goes to the desk's log (`cut_in/decision.rs`).

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, Weak};

use decision::{Decision, Why};
use held::Hold;

use desk_bridge::AudioPlayedReason;
use desk_sys::audio::echo::Canceller;
use desk_sys::audio::gate::Gate;
use desk_sys::audio::{Level, level};

use super::lock;
use super::voice::{Voice, played_event};
use crate::events::EventBus;
use crate::handler::Core;
use words::{cut_in, normal, own_words};

mod decision;
mod held;
mod whose;
mod words;

pub(super) use whose::CutVoice;

/// The gate must have been open within this many frames (one second) of the words.
const NEAR_WITHIN: u64 = 50;
/// The most of the near voice kept for the voice check: its last second and a half at 16 kHz,
/// where the speaker model told voices apart without a miss (ADR 0613), and checks in about 200 ms.
const NEAR_KEPT: usize = 24_000;

/// What a capture's frames have shown, for its cut-in ear.
#[derive(Default)]
pub(super) struct Seen {
    frames: u64,
    near_at: Option<u64>,
    /// The line the words are counted from, and how many words came before it.
    line: Option<String>,
    before: usize,
    words: usize,
    /// How many words came before the near voice began, while it goes on.
    near_from: Option<usize>,
    /// The cleaned frames of the near voice, while it goes on (`NEAR_KEPT` at most), and how many
    /// samples of it were heard in all.
    near: VecDeque<i16>,
    near_heard: usize,
    /// The words so far, to leave those before the near voice out when its sound alone cuts her.
    said: Vec<String>,
    /// The near voice as it holds (ADR 0886).
    hold: Hold,
}

/// An echo capture's frames: her voice out, then the gate.
pub(super) struct Echo {
    canceller: Option<Canceller>,
    gate: Gate,
    seen: Arc<Mutex<Seen>>,
    voice: Weak<Voice>,
}

impl Echo {
    pub(super) fn new(voice: &Arc<Voice>, canceller: Canceller, seen: Arc<Mutex<Seen>>) -> Self {
        Self {
            canceller: Some(canceller),
            gate: Gate::new(),
            seen,
            voice: Arc::downgrade(voice),
        }
    }

    /// Take her voice out of one frame, in place, and answer its level now, and whether the near
    /// voice holds on it (ADR 0886).
    pub(super) fn clean(&mut self, samples: &mut [i16]) -> (Level, bool) {
        let heard = level(samples).rms_db;
        if let Some(canceller) = self.canceller.as_mut() {
            canceller.process(samples);
        }
        let now = level(samples);
        let open = self.gate.push(now.rms_db);
        let held = lock(&self.seen).frame(samples, open, heard, now.rms_db);
        (now, held)
    }
}

impl Seen {
    /// One cleaned frame, whether the gate is open on it, and its level before and after the
    /// canceller; answers whether the near voice holds on it. The near voice goes on while the gate
    /// opened within `NEAR_WITHIN` frames: its frames are kept, the last `NEAR_KEPT` of them.
    fn frame(&mut self, samples: &[i16], open: bool, heard_db: f32, clean_db: f32) -> bool {
        self.frames += 1;
        if open {
            self.near_at = Some(self.frames);
        }
        let frames = self.frames;
        match self.near_at.is_some_and(|at| frames - at <= NEAR_WITHIN) {
            true => {
                self.near.extend(samples.iter().copied());
                self.near_heard += samples.len();
                let over = self.near.len().saturating_sub(NEAR_KEPT);
                self.near.drain(..over);
            }
            false => {
                self.near.clear();
                self.near_heard = 0;
            }
        }
        self.hold.frame(samples, open, heard_db, clean_db)
    }
}

impl Drop for Echo {
    fn drop(&mut self) {
        if let (Some(voice), Some(canceller)) = (self.voice.upgrade(), self.canceller.take()) {
            voice.give_back(canceller);
        }
    }
}

/// A cut-in ear: a capture of the runtime with echo and words.
pub(super) struct Cutter {
    pub(super) voice: Arc<Voice>,
    pub(super) seen: Arc<Mutex<Seen>>,
    pub(super) lang: &'static str,
    pub(super) capture_id: String,
    pub(super) events: EventBus,
    /// The person's voice to check a cut by, where it is learned (ADR 0879).
    pub(super) check: Option<Arc<CutVoice>>,
    /// The desk, for its log of each decision (ADR 0886).
    pub(super) log: Option<Weak<Core>>,
}

impl Cutter {
    /// The words so far: a cut-in over a near voice ends her line.
    pub(super) fn heard(&self, text: &str) {
        let words: Vec<String> = text
            .split_whitespace()
            .map(normal)
            .filter(|w| !w.is_empty())
            .collect();
        let playing = self.voice.speaker.playing();
        let mut seen = lock(&self.seen);
        seen.said.clone_from(&words);
        if seen.line != playing {
            seen.line = playing.clone();
            seen.before = seen.words;
        }
        let earlier = seen.words;
        seen.words = words.len();
        let near = seen
            .near_at
            .is_some_and(|at| seen.frames - at <= NEAR_WITHIN);
        // The words that came with the near voice are the person's; those before it are not.
        seen.near_from = if near {
            Some(seen.near_from.unwrap_or(earlier))
        } else {
            None
        };
        let from = seen.before.min(words.len());
        let own_from = seen.near_from.unwrap_or(from).min(words.len());
        drop(seen);
        let Some(line) = playing else { return };
        let says = normal(&self.voice.says(&line));
        let mut decision = Decision {
            gate: near,
            person: words.len() - own_from,
            hers: says.split_whitespace().count(),
            cut: false,
            why: Why::NoNearVoice,
        };
        if !near {
            return decision.tell(self.log.as_ref());
        }
        let cut = cut_in(self.lang, &words[from..], &says)
            .map(|end| (from + end, Why::CutIn))
            .or_else(|| {
                own_words(self.lang, &words[own_from..], &says).then_some((own_from, Why::OwnWords))
            });
        let Some((end, why)) = cut else {
            decision.why = Why::NotTheirs;
            return decision.tell(self.log.as_ref());
        };
        decision.why = why;
        self.cut(&line, words[..end].join(" "), decision);
    }

    /// The near voice held (ADR 0886): it cuts the line that plays, before any word of it, and
    /// holds no more once answered (a cut, a voice told another's, a newer line).
    pub(super) fn held(&self) {
        let Some(line) = self.voice.speaker.playing() else {
            return;
        };
        let seen = lock(&self.seen);
        let before = seen
            .near_from
            .unwrap_or(seen.said.len())
            .min(seen.said.len());
        let (heard, said) = (seen.near_heard, seen.said.len() - before);
        let left = seen.said[..before].join(" ");
        drop(seen);
        // With the person's voice learned, the cut waits until there is enough of it to tell.
        if self
            .check
            .as_ref()
            .is_some_and(|check| !check.can_tell(heard))
        {
            return;
        }
        lock(&self.seen).hold.settle();
        let decision = Decision {
            gate: true,
            person: said,
            hers: normal(&self.voice.says(&line)).split_whitespace().count(),
            cut: false,
            why: Why::VoiceHeld,
        };
        self.cut(&line, left, decision);
    }

    /// End `line` for the near voice, unless it is told another's or a newer line plays; `heard`
    /// is what to leave out of the person's next line.
    fn cut(&self, line: &str, heard: String, mut decision: Decision) {
        if let Some(check) = &self.check {
            let seen = lock(&self.seen);
            let (near, heard): (Vec<i16>, usize) =
                (seen.near.iter().copied().collect(), seen.near_heard);
            drop(seen);
            if check.other(&near, heard) {
                decision.why = Why::Another;
                return decision.tell(self.log.as_ref());
            }
        }
        // Only the line that was heard over: a newer one stays.
        if self.voice.speaker.playing().as_deref() != Some(line) {
            decision.why = Why::Newer;
            return decision.tell(self.log.as_ref());
        }
        self.voice.speaker.stop(false);
        decision.cut = true;
        decision.tell(self.log.as_ref());
        played_event(
            &self.events,
            line,
            AudioPlayedReason::Cut,
            Some((heard, self.capture_id.clone())),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRAME: usize = 320;

    #[test]
    fn the_near_voice_is_kept_while_it_goes_on_up_to_its_last_second_and_a_half() {
        let mut seen = Seen::default();
        // Nothing near: nothing kept.
        seen.frame(&[1; FRAME], false, -100.0, -100.0);
        assert_eq!((seen.near.len(), seen.near_heard), (0, 0));
        // Three seconds of the near voice: the last 1.5 s are kept, all of it counted.
        for k in 0..150 {
            seen.frame(&[k as i16; FRAME], true, -30.0, -30.0);
        }
        assert_eq!((seen.near.len(), seen.near_heard), (NEAR_KEPT, 150 * FRAME));
        assert_eq!(
            seen.near.front(),
            Some(&75),
            "the oldest kept frame is the 76th"
        );
        assert_eq!(seen.near.back(), Some(&149));
        // A pause of a second still belongs to it.
        for _ in 0..NEAR_WITHIN {
            seen.frame(&[0; FRAME], false, -100.0, -100.0);
        }
        assert_eq!(seen.near_heard, (150 + NEAR_WITHIN as usize) * FRAME);
        // One frame more and it has ended: the next near voice starts afresh.
        seen.frame(&[0; FRAME], false, -100.0, -100.0);
        assert_eq!((seen.near.len(), seen.near_heard), (0, 0));
        seen.frame(&[7; FRAME], true, -30.0, -30.0);
        assert_eq!((seen.near.len(), seen.near_heard), (FRAME, FRAME));
    }
}
