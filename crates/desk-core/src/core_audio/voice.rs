//! Her voice through the desk (ADR 0610): audio.play and audio.hush, the runtime's alone, over the
//! injected output (`Core::with_voice_out`: cpal's default output in the app, the fake in tests), and
//! audio.played to the runtime once per line. What the speaker plays is the far end of every echo
//! capture's canceller; the desk keeps one canceller and lends it to each echo capture in turn, so it
//! has learned the room by her second line. What her latest lines say is kept for the cut-in ears:
//! the recogniser's words for the end of one line come after the next began (ADR 0853).

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine as _;
use desk_bridge::{
    AudioHushParams, AudioHushResult, AudioPlayParams, AudioPlayResult, AudioPlayedData,
    AudioPlayedEvent, AudioPlayedReason, BridgeError, BridgeEvent, ErrorCode,
};
use desk_sys::audio::echo::{Canceller, ECHO_RATE};
use desk_sys::audio::speaker::{OutputDevice, Played, Speaker};

use super::{RUNTIME, lock};
use crate::events::EventBus;
use crate::handler::{Answer, Core, error, json, sys_error};

/// The longest piece of a line: ten seconds.
const MAX_PIECE_SECONDS: usize = 10;
/// A line that began less than this long ago still hears the one before it in the microphone: the
/// recogniser's words for the end of a line come after the next one began.
const LATE: Duration = Duration::from_secs(4);
/// The most lines whose words are kept.
const KEPT: usize = 8;

/// The speaker, what her latest lines say, and the canceller between echo captures.
pub(crate) struct Voice {
    pub(super) speaker: Arc<Speaker>,
    pub(super) said: Arc<Mutex<Said>>,
    pub(super) canceller: Arc<Mutex<Option<Canceller>>>,
}

/// What her latest lines say, as the runtime gave it with each line's first piece: the newest last,
/// with when it was given.
#[derive(Default)]
pub(crate) struct Said {
    lines: VecDeque<(String, String, Instant)>,
}

impl Said {
    /// `line` says `text`, from `now`.
    pub(crate) fn given(&mut self, line: &str, text: String, now: Instant) {
        self.lines.retain(|(said, ..)| said != line);
        self.lines.push_back((line.to_owned(), text, now));
        while self.lines.len() > KEPT {
            self.lines.pop_front();
        }
    }

    /// What `line` says, and before it each line whose next one began less than `LATE` before
    /// `now`; empty when the runtime gave `line` no text.
    pub(crate) fn of(&self, line: &str, now: Instant) -> String {
        let Some(at) = self.lines.iter().rposition(|(said, ..)| said == line) else {
            return String::new();
        };
        let mut texts = Vec::new();
        for (_, text, given) in self.lines.range(..=at).rev() {
            texts.push(text.as_str());
            if now.saturating_duration_since(*given) >= LATE {
                break;
            }
        }
        texts.reverse();
        texts.join(" ")
    }
}

impl Voice {
    /// What the line playing says, as the runtime gave it, with the lines just before it that may
    /// still be heard (`Said::of`); empty when it gave none.
    pub(super) fn says(&self, line: &str) -> String {
        lock(&self.said).of(line, Instant::now())
    }

    /// The desk's canceller for a capture at `sample_rate`, or a new one while another echo capture
    /// holds it; none for a rate the canceller does not serve.
    pub(super) fn lend(&self, sample_rate: u32) -> Option<Canceller> {
        if sample_rate != ECHO_RATE {
            return None;
        }
        let kept = lock(&self.canceller).take();
        kept.or_else(|| Canceller::new(self.speaker.reference(), sample_rate))
    }

    /// A capture ended: its canceller is the desk's again, unless another came back first.
    pub(super) fn give_back(&self, canceller: Canceller) {
        lock(&self.canceller).get_or_insert(canceller);
    }
}

impl Core {
    /// The output her voice plays through; without one audio.play is `unsupported` and no capture
    /// has her voice taken out (`echo: false`).
    pub fn with_voice_out(mut self, device: Arc<dyn OutputDevice>) -> Self {
        let events = self.events().clone();
        let on_played = move |line: &str, played: Played| {
            let reason = match played {
                Played::Done => AudioPlayedReason::Done,
                Played::Hushed => AudioPlayedReason::Hushed,
            };
            played_event(&events, line, reason, None);
        };
        self.audio.voice = Some(Arc::new(Voice {
            speaker: Arc::new(Speaker::new(device, Box::new(on_played))),
            said: Arc::default(),
            canceller: Arc::default(),
        }));
        self
    }

    pub(crate) fn audio_play(&self, caller: &str, params: AudioPlayParams) -> Answer {
        let voice = self.voice_for(caller)?;
        let (samples, rate) = piece_of(&params.pcm, params.sample_rate)?;
        if let Some(text) = params.text {
            lock(&voice.said).given(&params.line, text, Instant::now());
        }
        voice
            .speaker
            .play(&params.line, &samples, rate, params.last)
            .map_err(sys_error)?;
        json(AudioPlayResult {})
    }

    pub(crate) fn audio_hush(&self, caller: &str, _params: AudioHushParams) -> Answer {
        self.voice_for(caller)?.speaker.stop(true);
        json(AudioHushResult {})
    }

    /// Her voice, for the runtime alone.
    fn voice_for(&self, caller: &str) -> Result<&Arc<Voice>, BridgeError> {
        if caller != RUNTIME {
            return Err(error(
                ErrorCode::PermissionDenied,
                "only the desk itself plays Eris's voice".to_owned(),
            ));
        }
        self.audio.voice.as_ref().ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "this desk has no output to play her voice through".to_owned(),
            )
        })
    }
}

/// The samples of a piece of her voice, and their rate: base64 of LINEAR16, ten seconds at most.
pub(crate) fn piece_of(pcm: &str, sample_rate: u64) -> Result<(Vec<i16>, u32), BridgeError> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(pcm.as_bytes())
        .ok()
        .filter(|bytes| bytes.len() % 2 == 0)
        .ok_or_else(|| {
            let no = "pcm is base64 of 16-bit samples";
            error(ErrorCode::InvalidParams, no.to_owned())
        })?;
    let rate = usize::try_from(sample_rate).unwrap_or(usize::MAX);
    if bytes.len() / 2 > rate.saturating_mul(MAX_PIECE_SECONDS) {
        let long = format!("a piece of her voice is {MAX_PIECE_SECONDS} seconds at most");
        return Err(error(ErrorCode::InvalidParams, long));
    }
    let (pairs, _) = bytes.as_chunks::<2>();
    let samples = pairs.iter().map(|&pair| i16::from_le_bytes(pair)).collect();
    Ok((samples, u32::try_from(sample_rate).unwrap_or(u32::MAX)))
}

/// `audio.played` for the runtime.
pub(super) fn played_event(
    events: &EventBus,
    line: &str,
    reason: AudioPlayedReason,
    cut: Option<(String, String)>,
) {
    let (heard, capture_id) = cut.unzip();
    events.publish_to(
        vec![RUNTIME.to_owned()],
        BridgeEvent::AudioPlayed(AudioPlayedEvent {
            event: Default::default(),
            data: AudioPlayedData {
                line: line.to_owned(),
                reason,
                heard,
                capture_id,
            },
        }),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_says_its_own_words_and_those_of_the_lines_just_before_it() {
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        let mut said = Said::default();
        said.given("eris-1", "로컬 작업은 실행 중이에요.".to_owned(), at(0));
        said.given("eris-2", "진행하고 있고".to_owned(), at(6_000));
        said.given("eris-3", "아직이에요.".to_owned(), at(7_000));
        // eris-3 began a second ago, and eris-2 two: the words of both lines before may still come.
        assert_eq!(
            said.of("eris-3", at(8_000)),
            "로컬 작업은 실행 중이에요. 진행하고 있고 아직이에요."
        );
        // eris-2 began four and a half seconds ago: eris-1 was heard out by then.
        assert_eq!(said.of("eris-3", at(10_500)), "진행하고 있고 아직이에요.");
        assert_eq!(said.of("eris-3", at(11_000)), "아직이에요.");
        assert_eq!(said.of("eris-9", at(8_000)), "", "a line given no text");
    }

    #[test]
    fn only_the_latest_lines_are_kept() {
        let now = Instant::now();
        let mut said = Said::default();
        for k in 0..20 {
            said.given(&format!("eris-{k}"), format!("line {k}"), now);
        }
        assert_eq!(said.of("eris-3", now), "");
        let kept = said.of("eris-19", now);
        assert!(
            kept.starts_with("line 12 ") && kept.ends_with(" line 19"),
            "{kept}"
        );
    }
}
