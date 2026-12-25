//! The audio side of `Core`: audio.capture.start and audio.capture.stop over the injected input
//! (`Core::with_audio`: desk-sys's cpal input in the app, its fake in tests), ADR 0245. A capture
//! needs `audio:capture`, asked once as perm.request asks, then the OS's own grant. Its 20 ms frames
//! reach only its caller as `audio.frame`; `audio.ended` comes once, last, with the reason; and the
//! runtime hears `audio.capturing`, every capture in force, on each change, so the chrome shows that
//! the microphone is on. A capture belongs to its caller, and ends when the caller stops it, the
//! runtime stops it for the person, the caller unloads, its grant goes, or its last surface closes.
//! A capture with `transcribe` also feeds its frames to the on-device recogniser
//! (`Core::with_speech`, ADR 0406): its caller alone hears `audio.heard`, the words so far, then the
//! final words before `audio.ended`; every end of the capture ends the recogniser with it. A capture
//! with `wakeWord` (`wake`, ADR 0503) is heard by the wake engine alone until the name: then
//! `audio.wake`, and its frames and words as above. Her voice plays through the desk with audio.play
//! (`voice`), and a capture with `echo` has it taken out; a runtime capture with echo and words is
//! also a cut-in ear that ends her line when the person cuts in over it (`cut_in`, ADR 0610).
//! audio.speaker.* learn the person's voice and tell whether a line is in it (`speaker`, ADR 0613).
//! audio.turn.check hears how likely the person's line is complete (`turn`, ADR 0880).
//! A capture of one app's sound (`source`, ADR 0850) is the runtime's alone: its words only, no
//! frames, heard line by line (`lines`) for live subtitles.

use std::sync::{Arc, Mutex, MutexGuard};

use desk_bridge::{
    AudioCaptureInForce, AudioCaptureStartParams, AudioCaptureStartResult, AudioCaptureStopParams,
    AudioCaptureStopResult, AudioCapturingData, AudioCapturingEvent, AudioEndReason, BridgeEvent,
    ErrorCode, Permission,
};
use desk_sys::audio::app::AppSound;
use desk_sys::audio::{AudioInput, Authorization, DEFAULT_SAMPLE_RATE};
use desk_sys::speech::Recogniser;

mod captures;
mod cut_in;
mod first_words;
mod lines;
mod over;
mod report;
mod source;
mod speaker;
mod turn;
mod voice;
mod wake;
mod words;

use captures::{Captures, Entry};
use report::Reporter;
pub use speaker::{SpeakerError, SpeakerModel};
pub use turn::{TurnError, TurnModel};
pub(crate) use voice::piece_of;

use crate::events::EventBus;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// The caller the person's own chrome speaks as; it may stop any capture.
pub(super) const RUNTIME: &str = "desk";
const REASON: &str = "listens to the microphone";
/// The captures one caller may hold at once; another start is `forbidden` until one ends.
pub(crate) const MAX_PER_CALLER: usize = 4;
/// The input, the captures and her voice: what `Core` keeps for audio.*.
#[derive(Default)]
pub(crate) struct Audio {
    input: Option<Arc<dyn AudioInput>>,
    app_sound: Option<Arc<dyn AppSound>>,
    speech: Option<Arc<dyn Recogniser>>,
    captures: Arc<Mutex<Captures>>,
    voice: Option<Arc<voice::Voice>>,
    speaker: Option<Arc<dyn SpeakerModel>>,
    turn: Option<Arc<dyn TurnModel>>,
}

impl Core {
    /// The microphones audio.capture.* reads; without one both answer `unsupported`.
    pub fn with_audio(mut self, input: Arc<dyn AudioInput>) -> Self {
        self.audio.input = Some(input);
        self
    }

    /// What turns a capture into words (`transcribe`); without one it answers `unsupported`.
    pub fn with_speech(mut self, speech: Arc<dyn Recogniser>) -> Self {
        self.audio.speech = Some(speech);
        self
    }

    /// The microphone's and the speech recogniser's access now, each none without its source
    /// (system.access, ADR 0643). Reads only: never asks.
    pub(crate) fn hearing_access(&self) -> (Option<Authorization>, Option<Authorization>) {
        let input = self.audio.input.as_ref().map(|input| input.authorization());
        let speech = self
            .audio
            .speech
            .as_ref()
            .map(|speech| speech.authorization());
        (input, speech)
    }

    /// Ask for the microphone (or the speech recogniser): the system's prompt, the first time
    /// (system.accessOpen, ADR 0644); none without its source.
    pub(crate) fn ask_hearing(&self, speech: bool) -> Option<Result<(), desk_sys::Error>> {
        if speech {
            let source = self.audio.speech.as_ref()?;
            Some(source.request_access().map(drop))
        } else {
            let source = self.audio.input.as_ref()?;
            Some(source.request_access().map(drop))
        }
    }

    /// What tells voices apart for audio.speaker.* (ADR 0613); without one they are `unsupported`.
    pub fn with_speaker(mut self, speaker: Arc<dyn SpeakerModel>) -> Self {
        self.audio.speaker = Some(speaker);
        self
    }

    pub(crate) fn audio_capture_start(
        &self,
        caller: &str,
        params: AudioCaptureStartParams,
    ) -> Answer {
        let wake_word = params.wake_word == Some(true);
        // The microphone, or one app's sound for the runtime's subtitles (ADR 0850).
        let source = self.source_of(caller, &params)?;
        let app = source.is_app();
        let lines = params.transcribe.as_ref().and_then(|t| t.lines) == Some(true);
        // The recogniser hears the desk's language by its code: ko, en, ja, zh, fr or de.
        let lang = params
            .transcribe
            .map(|t| crate::core_voice::lang(t.lang).code());
        let speech = match lang {
            // The desk's own ear hears a line with the person's words (ADR 0696); her name and
            // an app's capture are heard plain.
            Some(lang) if caller == RUNTIME && !wake_word && !app => {
                let speech = words::recogniser(self.audio.speech.as_ref(), lang)?;
                Some(self.hinted(speech))
            }
            Some(lang) => Some(words::recogniser(self.audio.speech.as_ref(), lang)?),
            None => None,
        };
        let scope = if wake_word {
            wake::scope()
        } else {
            Permission::AudioCapture(params.scope)
        };
        self.check_or_ask(caller, &scope, &Target::None, REASON)?;
        let sample_rate = match params.sample_rate {
            Some(rate) => u32::try_from(rate).unwrap_or(u32::MAX),
            None => DEFAULT_SAMPLE_RATE,
        };
        let detector = match wake_word {
            true => Some(self.wake_detector(caller, sample_rate)?),
            false => None,
        };
        source.ask()?;
        if let Some(speech) = &speech {
            words::allowed(speech.as_ref())?;
        }
        // The table stays locked until the capture is stored, so an end that comes at once still
        // finds the entry it removes.
        let mut captures = lock(&self.audio.captures);
        if captures.held_by(caller) >= MAX_PER_CALLER {
            return Err(error(
                ErrorCode::Forbidden,
                format!("{caller} already holds {MAX_PER_CALLER} captures; stop one first"),
            ));
        }
        captures.next += 1;
        let key = captures.next;
        let capture_id = format!("a-{key}");
        let reason = Arc::new(Mutex::new(AudioEndReason::Stopped));
        // Her voice out of an echo capture; a runtime one that hears words is a cut-in ear.
        let seen = Arc::new(Mutex::new(cut_in::Seen::default()));
        let voice = self
            .audio
            .voice
            .as_ref()
            .filter(|_| params.echo == Some(true) && !app);
        let echo = voice.and_then(|voice| {
            let canceller = voice.lend(sample_rate)?;
            Some(cut_in::Echo::new(voice, canceller, Arc::clone(&seen)))
        });
        let cut = match (&echo, voice, lang) {
            (Some(_), Some(voice), Some(lang)) if caller == RUNTIME => {
                Some(Arc::new(cut_in::Cutter {
                    voice: Arc::clone(voice),
                    seen,
                    lang,
                    capture_id: capture_id.clone(),
                    events: self.events().clone(),
                    check: self.cut_voice(sample_rate),
                    log: self.connectors.me.get().cloned(),
                }))
            }
            _ => None,
        };
        // A runtime ear that asks for echo marks where the pointer is at the person's first words,
        // whether or not her voice could be taken out (ADR 0877).
        let asked = caller == RUNTIME && lang.is_some() && !wake_word && !app;
        let mark = match asked && params.echo == Some(true) {
            true => self.spoken_marker(),
            false => None,
        };
        let first = mark.map(|mark| Arc::new(first_words::FirstWords::new(voice.cloned(), mark)));
        let echo_out = params.echo.map(|_| echo.is_some());
        let heard = words::Heard {
            capture_id: capture_id.clone(),
            caller: caller.to_owned(),
            events: self.events().clone(),
            first,
            cut,
            lines,
            // The desk's own ear, whose lines go to Eris: how sure their words were (ADR 0876).
            kept: (caller == RUNTIME && !app && !lines).then(|| Arc::clone(&self.heard_sure)),
        };
        // A wake capture opens its recogniser only once the name is heard.
        let (words, before_name) = match (detector, speech, lang) {
            (Some(detector), speech, lang) => {
                let speech = speech.zip(lang);
                (None, Some(wake::BeforeName { detector, speech }))
            }
            (None, Some(speech), Some(lang)) if lines => (
                Some(lines::Lines::start(speech, lang, sample_rate, &heard)?),
                None,
            ),
            (None, Some(speech), Some(lang)) => {
                (Some(heard.start(speech.as_ref(), lang, sample_rate)?), None)
            }
            _ => (None, None),
        };
        let report = Reporter {
            key,
            capture_id: capture_id.clone(),
            caller: caller.to_owned(),
            sample_rate,
            reason: Arc::clone(&reason),
            events: self.events().clone(),
            captures: Arc::downgrade(&self.audio.captures),
            words: Mutex::new(words),
            before_name: Mutex::new(before_name),
            echo: Mutex::new(echo),
            heard,
            meter: Arc::clone(&self.attention.meter),
            app,
        };
        let capture = source
            .open(sample_rate, Box::new(move |event| report.on(event)))
            .map_err(sys_error)?;
        let entry = Entry {
            caller: caller.to_owned(),
            scope,
            capture: Arc::new(capture),
            reason,
            source: source.kind(),
        };
        captures.entries.insert(key, (capture_id.clone(), entry));
        // Under the table's lock, so the runtime hears the lists in the order they changed.
        capturing(self.events(), captures.in_force());
        drop(captures);
        // A line the person starts speaking: where their pointer is as it begins (ADR 0617). An echo
        // capture marks at the person's first words instead (`first_words.rs`, ADR 0877).
        if caller == RUNTIME && lang.is_some() && !wake_word && echo_out.is_none() && !app {
            self.mark_spoken();
        }
        json(AudioCaptureStartResult {
            capture_id,
            echo: echo_out,
            app: source.heard(),
        })
    }

    /// Owning the capture is all a stop needs, as net.close: a stop only takes access away, and a
    /// `once` grant the start spent must not leave the caller unable to stop its own capture.
    pub(crate) fn audio_capture_stop(
        &self,
        caller: &str,
        params: AudioCaptureStopParams,
    ) -> Answer {
        let id = params.capture_id;
        let taken = {
            let mut captures = lock(&self.audio.captures);
            let owned = captures
                .find(&id)
                .filter(|key| caller == RUNTIME || captures.entries[key].1.caller == caller);
            match owned {
                Some(key) => captures.entries.remove(&key).map(|(_, entry)| entry),
                None if captures.has_ended(caller, &id) => None,
                None => {
                    return Err(error(
                        ErrorCode::NotFound,
                        format!("{caller} has no capture {id}"),
                    ));
                }
            }
        };
        if let Some(entry) = taken {
            let reason = if entry.caller == caller {
                AudioEndReason::Stopped
            } else {
                AudioEndReason::StoppedByPerson
            };
            end(entry, reason);
        }
        json(AudioCaptureStopResult {})
    }

    /// The caller unloaded: its captures end.
    pub(crate) fn drop_captures(&self, caller: &str) {
        self.end_captures(AudioEndReason::AppStopped, |entry| entry.caller == caller);
    }

    /// The caller's last surface closed: its captures end.
    pub(crate) fn surfaces_gone(&self, caller: &str) {
        self.end_captures(AudioEndReason::SurfaceClosed, |entry| {
            entry.caller == caller
        });
    }

    /// End the caller's captures that its grants no longer cover.
    pub(crate) fn prune_captures(&self, caller: &str) {
        let permissions = self.permissions();
        let lost: Vec<u64> = lock(&self.audio.captures)
            .entries
            .iter()
            .filter(|(_, (_, entry))| {
                entry.caller == caller
                    && permissions
                        .authorize(caller, &entry.scope, &Target::None)
                        .is_err()
            })
            .map(|(key, _)| *key)
            .collect();
        drop(permissions);
        let taken: Vec<Entry> = {
            let mut captures = lock(&self.audio.captures);
            lost.iter()
                .filter_map(|key| captures.entries.remove(key).map(|(_, entry)| entry))
                .collect()
        };
        for entry in taken {
            end(entry, AudioEndReason::Revoked);
        }
    }

    /// A caller of the desk socket (`cli`, `agent:<id>`) has no connection left: nothing of its
    /// can stop its captures any more, so they end.
    pub fn caller_left(&self, caller: &str) {
        self.brain_runs_left(caller);
        self.end_captures(AudioEndReason::AppStopped, |entry| entry.caller == caller);
    }

    /// How many captures are running, for tests and diagnostics.
    pub fn capture_count(&self) -> usize {
        lock(&self.audio.captures).entries.len()
    }

    fn end_captures(&self, reason: AudioEndReason, ends: impl Fn(&Entry) -> bool) {
        let taken: Vec<Entry> = {
            let mut captures = lock(&self.audio.captures);
            let keys: Vec<u64> = captures
                .entries
                .iter()
                .filter(|(_, (_, entry))| ends(entry))
                .map(|(key, _)| *key)
                .collect();
            keys.iter()
                .filter_map(|key| captures.entries.remove(key).map(|(_, entry)| entry))
                .collect()
        };
        for entry in taken {
            end(entry, reason);
        }
    }
}

/// Stop a capture taken out of the table, not under its lock: `Capture::stop` waits for the
/// callback, which reports the end and the list in force.
fn end(entry: Entry, reason: AudioEndReason) {
    *lock(&entry.reason) = reason;
    entry.capture.stop();
}

/// `audio.capturing` for the runtime: every capture in force.
pub(super) fn capturing(events: &EventBus, captures: Vec<AudioCaptureInForce>) {
    events.publish_to(
        vec![RUNTIME.to_owned()],
        BridgeEvent::AudioCapturing(AudioCapturingEvent {
            event: Default::default(),
            data: AudioCapturingData { captures },
        }),
    );
}

pub(super) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}
