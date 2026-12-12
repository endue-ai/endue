//! Cutting in over her (ADR 0610). An echo capture has her voice taken out of its frames (`Echo`),
//! and a near-voice gate follows the cleaned frames. While one of her lines plays, a capture of the
//! runtime that transcribes is a cut-in ear (`Cutter`): words whose first three since her line began
//! hold a cut-in of the language ("잠깐", "wait", "stop" …), with the gate open within the last
//! second, end her line at once, as `audio.played` `cut`. A cut-in her own line says does not count:
//! what is left of her voice in the microphone is not the person's.

use std::sync::{Arc, Mutex, Weak};

use desk_bridge::AudioPlayedReason;
use desk_sys::audio::echo::Canceller;
use desk_sys::audio::gate::Gate;
use desk_sys::audio::{Level, level};

use super::lock;
use super::voice::{Voice, played_event};
use crate::events::EventBus;

/// The cut-ins of each desk language. Korean, Japanese and Chinese match at the start of a word (or
/// of the words, which Japanese and Chinese do not space); the others match whole words.
const CUT_INS: &[(&str, &[&str])] = &[
    (
        "ko",
        &["잠깐", "잠시만", "아니", "멈춰", "그만", "스톱", "됐어"],
    ),
    (
        "en",
        &[
            "wait",
            "hold on",
            "hang on",
            "no",
            "stop",
            "enough",
            "never mind",
            "cancel",
        ],
    ),
    (
        "ja",
        &[
            "待って",
            "まって",
            "ちょっと待って",
            "ストップ",
            "いや",
            "やめて",
            "止めて",
        ],
    ),
    ("zh", &["等等", "等一下", "停", "不对", "不是", "别说了"]),
    (
        "fr",
        &["attends", "attendez", "non", "stop", "arrête", "arrêtez"],
    ),
    ("de", &["warte", "warten", "nein", "stopp", "stop", "halt"]),
];
/// A cut-in counts among this many first words heard since her line began.
const FIRST_WORDS: usize = 3;
/// The gate must have been open within this many frames (one second) of the words.
const NEAR_WITHIN: u64 = 50;

/// What a capture's frames have shown, for its cut-in ear.
#[derive(Default)]
pub(super) struct Seen {
    frames: u64,
    near_at: Option<u64>,
    /// The line the words are counted from, and how many words came before it.
    line: Option<String>,
    before: usize,
    words: usize,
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

    /// Take her voice out of one frame, in place, and answer its level now.
    pub(super) fn clean(&mut self, samples: &mut [i16]) -> Level {
        if let Some(canceller) = self.canceller.as_mut() {
            canceller.process(samples);
        }
        let now = level(samples);
        let open = self.gate.push(now.rms_db);
        let mut seen = lock(&self.seen);
        seen.frames += 1;
        if open {
            seen.near_at = Some(seen.frames);
        }
        now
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
        if seen.line != playing {
            seen.line = playing.clone();
            seen.before = seen.words;
        }
        seen.words = words.len();
        let Some(line) = playing else { return };
        let near = seen
            .near_at
            .is_some_and(|at| seen.frames - at <= NEAR_WITHIN);
        let from = seen.before.min(words.len());
        drop(seen);
        if !near {
            return;
        }
        let says = normal(&self.voice.says(&line));
        let Some(end) = cut_in(self.lang, &words[from..], &says) else {
            return;
        };
        // Only the line that was heard over: a newer one stays.
        if self.voice.speaker.playing().as_deref() != Some(line.as_str()) {
            return;
        }
        self.voice.speaker.stop(false);
        let heard = words[..from + end].join(" ");
        played_event(
            &self.events,
            &line,
            AudioPlayedReason::Cut,
            Some((heard, self.capture_id.clone())),
        );
    }
}

/// Lower case without the punctuation around words.
fn normal(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .trim()
        .to_owned()
}

/// Where a cut-in of `lang` among the first words ends (how many words it takes up to and with
/// it); none when there is none, or her own line `says` it.
pub(crate) fn cut_in(lang: &str, words: &[String], says: &str) -> Option<usize> {
    let phrases = CUT_INS.iter().find(|(l, _)| *l == lang)?.1;
    let prefix = matches!(lang, "ko" | "ja" | "zh");
    let her: Vec<&str> = says.split_whitespace().collect();
    let first = &words[..words.len().min(FIRST_WORDS)];
    for (at, word) in first.iter().enumerate() {
        for phrase in phrases {
            let parts: Vec<&str> = phrase.split(' ').collect();
            let taken = &words[at..words.len().min(at + parts.len())];
            let found = if prefix {
                word.starts_with(phrase) || (at == 0 && words.concat().starts_with(phrase))
            } else {
                taken.len() == parts.len() && taken.iter().zip(&parts).all(|(w, p)| w == p)
            };
            let hers = if prefix {
                her.iter().any(|w| w.starts_with(phrase)) || says.contains(phrase)
            } else {
                her.windows(parts.len())
                    .any(|window| window == parts.as_slice())
            };
            if found && !hers {
                return Some(at + if prefix { 1 } else { parts.len() });
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(text: &str) -> Vec<String> {
        text.split_whitespace().map(normal).collect()
    }

    #[test]
    fn a_cut_in_counts_among_the_first_words_unless_she_says_it() {
        assert_eq!(cut_in("ko", &words("잠깐만요"), ""), Some(1));
        assert_eq!(cut_in("ko", &words("어 아니 그거 말고"), ""), Some(2));
        assert_eq!(
            cut_in("ko", &words("아니"), "아니요, 그건 아직이에요."),
            None
        );
        assert_eq!(cut_in("en", &words("Hold on, open mail"), ""), Some(2));
        assert_eq!(
            cut_in("en", &words("now open mail"), ""),
            None,
            "no is a whole word"
        );
        assert_eq!(
            cut_in("en", &words("open the mail and stop"), ""),
            None,
            "too late in the line"
        );
        assert_eq!(cut_in("zh", &words("等一下我想问"), ""), Some(1));
        assert_eq!(cut_in("de", &words("Nein, morgen"), ""), Some(1));
    }
}
