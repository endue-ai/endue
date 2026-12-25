//! The callback of one capture (ADR 0245): its frames, her voice taken out first for an echo capture
//! (ADR 0610), go to the wake engine before the name, then to the recogniser and to the caller as
//! `audio.frame`; its end reports the final words, `audio.ended` and the runtime's list in force.

use std::sync::{Arc, Mutex, Weak};

use base64::Engine as _;
use desk_bridge::{
    AudioEndReason, AudioEndedData, AudioEndedEvent, AudioFrameData, AudioFrameEvent, BridgeEvent,
};
use desk_sys::audio::Event;
use desk_sys::speech::Recognition;

use super::captures::Captures;
use super::{capturing, cut_in, lock, wake, words};
use crate::events::EventBus;

/// The callback of one capture: its frames as `audio.frame` for the caller, then `audio.ended` and
/// the runtime's `audio.capturing`, once the entry has left the table.
pub(super) struct Reporter {
    pub(super) key: u64,
    pub(super) capture_id: String,
    pub(super) caller: String,
    pub(super) sample_rate: u32,
    pub(super) reason: Arc<Mutex<AudioEndReason>>,
    pub(super) events: EventBus,
    pub(super) captures: Weak<Mutex<Captures>>,
    /// The recognition fed with the frames, for a capture that transcribes.
    pub(super) words: Mutex<Option<Box<dyn Recognition>>>,
    /// A wake capture until the name is heard: its frames go nowhere else.
    pub(super) before_name: Mutex<Option<wake::BeforeName>>,
    /// An echo capture's canceller and gate: her voice leaves every frame first.
    pub(super) echo: Mutex<Option<cut_in::Echo>>,
    pub(super) heard: words::Heard,
    /// Reading the room (ADR 0630): each frame's level tells whether someone speaks.
    pub(super) meter: Arc<crate::attention::meter::Meter>,
    /// One app's sound (ADR 0850): nobody in the room, and no frame for the caller.
    pub(super) app: bool,
}

impl Reporter {
    pub(super) fn on(&self, event: Event) {
        match event {
            Event::Frame(mut frame) => {
                let mut held = false;
                if let Some(echo) = lock(&self.echo).as_mut() {
                    (frame.level, held) = echo.clean(&mut frame.samples);
                }
                // The person's voice held over her line: it cuts her before its words (ADR 0886).
                if held && let Some(cut) = self.heard.cut.as_ref() {
                    cut.held();
                }
                // Her own voice, taken out above, is not someone speaking; nor is an app's sound.
                if !self.app {
                    self.meter.hear(frame.level.rms_db);
                }
                let mut before_name = lock(&self.before_name);
                if let Some(listening) = before_name.as_mut() {
                    // Nothing before the name, nor the frame that ends it, reaches the caller.
                    if let Some(words) = listening.hear(&frame.samples, &self.heard, &self.events) {
                        *before_name = None;
                        self.meter.named();
                        *lock(&self.words) = words;
                    }
                    return;
                }
                drop(before_name);
                if let Some(words) = lock(&self.words).as_mut() {
                    words.feed(&frame.samples);
                }
                // An app's sound reaches its caller as words alone.
                if self.app {
                    return;
                }
                let pcm: Vec<u8> = frame.samples.iter().flat_map(|s| s.to_le_bytes()).collect();
                let data = AudioFrameData {
                    capture_id: self.capture_id.clone(),
                    at_ms: frame.at_ms,
                    sample_rate: u64::from(self.sample_rate),
                    pcm: base64::engine::general_purpose::STANDARD.encode(pcm),
                    rms_db: f64::from(frame.level.rms_db),
                    peak_db: f64::from(frame.level.peak_db),
                };
                self.events.publish_to(
                    vec![self.caller.clone()],
                    BridgeEvent::AudioFrame(AudioFrameEvent {
                        event: Default::default(),
                        data,
                    }),
                );
            }
            Event::End(failure) => self.ended(failure),
        }
    }

    fn ended(&self, failure: Option<desk_sys::Error>) {
        // The canceller goes back to the desk with the capture's end.
        drop(lock(&self.echo).take());
        // The final words come before the end, and the recogniser ends with the capture.
        if let Some(words) = lock(&self.words).take() {
            words::finish(&self.heard, words);
        }
        let (reason, message) = match failure {
            Some(err) => (AudioEndReason::Device, Some(err.message)),
            None => (*lock(&self.reason), None),
        };
        let ended = BridgeEvent::AudioEnded(AudioEndedEvent {
            event: Default::default(),
            data: AudioEndedData {
                capture_id: self.capture_id.clone(),
                reason,
                message,
            },
        });
        let Some(captures) = self.captures.upgrade() else {
            self.events.publish_to(vec![self.caller.clone()], ended);
            return;
        };
        // A device failure ends a capture still in the table: it leaves it here, and its `Capture`
        // is dropped on this thread once the table is unlocked, which `Capture::stop` allows. The
        // end and the new list go out under the table's lock, in the order the table changed.
        let gone = {
            let mut captures = lock(&captures);
            let gone = captures.entries.remove(&self.key);
            captures.remember_ended(&self.caller, &self.capture_id);
            self.events.publish_to(vec![self.caller.clone()], ended);
            capturing(&self.events, captures.in_force());
            gone
        };
        drop(gone);
    }
}
