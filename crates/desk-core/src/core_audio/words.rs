//! The words side of a capture (ADR 0406): which recogniser serves a language, the OS's grant for
//! it, and `audio.heard` for the capture's caller.

use std::sync::Arc;

use desk_bridge::{AudioHeardData, AudioHeardEvent, BridgeError, BridgeEvent, ErrorCode};
use desk_sys::audio::Authorization;
use desk_sys::speech::{Recogniser, Recognition};

use crate::heard_sure::HeardSure;

use super::cut_in::Cutter;
use super::first_words::FirstWords;
use crate::events::EventBus;
use crate::handler::{error, sys_error};

/// The recogniser for `lang`, before anything is asked or opened; `unsupported` without one.
pub(super) fn recogniser(
    speech: Option<&Arc<dyn Recogniser>>,
    lang: &str,
) -> Result<Arc<dyn Recogniser>, BridgeError> {
    match speech {
        Some(speech) if speech.supports(lang) => Ok(Arc::clone(speech)),
        _ => Err(error(
            ErrorCode::Unsupported,
            format!("this desk cannot turn speech into words in {lang} on this computer"),
        )),
    }
}

/// The OS's grant for speech recognition, asked once: a refusal is `forbidden`, the OS's own.
pub(super) fn allowed(speech: &dyn Recogniser) -> Result<(), BridgeError> {
    let mut authorization = speech.authorization();
    if authorization == Authorization::NotDetermined {
        authorization = speech.request_access().map_err(sys_error)?;
    }
    if authorization.can_capture() {
        return Ok(());
    }
    Err(error(
        ErrorCode::Forbidden,
        format!(
            "the OS does not allow speech recognition ({authorization:?}); turn it on in its \
             privacy settings"
        ),
    ))
}

/// `audio.heard` for a capture's caller, and its cut-in ear, if it is one (ADR 0610). A capture
/// heard line by line (`lines`, ADR 0850) says each line's words with its number. The desk's own
/// ear keeps how sure the recogniser was of its final words (`kept`, ADR 0876).
#[derive(Clone)]
pub(super) struct Heard {
    pub(super) capture_id: String,
    pub(super) caller: String,
    pub(super) events: EventBus,
    pub(super) first: Option<Arc<FirstWords>>,
    pub(super) cut: Option<Arc<Cutter>>,
    pub(super) lines: bool,
    pub(super) kept: Option<Arc<HeardSure>>,
}

impl Heard {
    /// A recognition whose words so far go to the caller.
    pub(super) fn start(
        &self,
        speech: &dyn Recogniser,
        lang: &str,
        sample_rate: u32,
    ) -> Result<Box<dyn Recognition>, BridgeError> {
        let heard = self.clone();
        let on_words = Box::new(move |text: String| {
            if let Some(first) = &heard.first {
                first.heard(&text);
            }
            if let Some(cut) = &heard.cut {
                cut.heard(&text);
            }
            heard.publish(text, false);
        });
        speech.start(lang, sample_rate, on_words).map_err(sys_error)
    }

    pub(super) fn publish(&self, text: String, r#final: bool) {
        self.publish_line(text, r#final, None);
    }

    /// The words of line `line` (from 0), for a capture heard line by line.
    pub(super) fn publish_line(&self, text: String, r#final: bool, line: Option<u64>) {
        self.events.publish_to(
            vec![self.caller.clone()],
            BridgeEvent::AudioHeard(AudioHeardEvent {
                event: Default::default(),
                data: AudioHeardData {
                    capture_id: self.capture_id.clone(),
                    text,
                    r#final,
                    line,
                },
            }),
        );
    }
}

/// The capture ended: its final words, then the recogniser ends. A capture heard line by line
/// said its last line's final words itself (`lines::Lines`).
pub(super) fn finish(heard: &Heard, words: Box<dyn Recognition>) {
    let got = words.finish_sure();
    if let Some(kept) = &heard.kept {
        kept.heard(&got);
    }
    if !heard.lines {
        heard.publish(got.text, true);
    }
}
