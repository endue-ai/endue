//! Eris's voice through endue AI (ADR 0515): the audio of one spoken turn turned into words, and
//! one sentence turned into audio, by the same voice endpoints the web uses
//! (`/api/v1/ai/voice-listen/dictations` and `/speech`). Audio passes through as base64, as the
//! page made it and as endue AI sends it: this crate never decodes it.

use std::time::Duration;

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::json;

use crate::Platform;
use crate::error::{PlatformError, Result};

const DICTATIONS: &str = "/api/v1/ai/voice-listen/dictations";
const SPEECH: &str = "/api/v1/ai/voice-listen/speech";
/// Where the words are heard, for endue AI's logs and counts.
pub const DESK_SURFACE: &str = "desk";
/// The shortest and longest turn endue AI transcribes.
pub const MIN_DICTATION_MS: u32 = 300;
pub const MAX_DICTATION_MS: u32 = 18_000;
/// A spoken turn waits for its words this long at most; the desk's own words stand after it.
pub const DICTATION_TIMEOUT: Duration = Duration::from_millis(2_500);
/// One sentence's audio comes within this, or the desk's own voice says the rest.
pub const SPEECH_TIMEOUT: Duration = Duration::from_secs(6);
/// The codes endue AI answers while voice is not open for the person (a 503).
const CLOSED: [&str; 3] = [
    "VOICE_LISTEN_UNAVAILABLE",
    "VOICE_LISTEN_TTS_UNAVAILABLE",
    "VOICE_UNAVAILABLE",
];

/// The languages endue AI hears and speaks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VoiceLang {
    Ko,
    En,
}

impl VoiceLang {
    pub fn code(self) -> &'static str {
        match self {
            Self::Ko => "ko",
            Self::En => "en",
        }
    }

    pub fn parse(code: &str) -> Option<Self> {
        match code {
            "ko" => Some(Self::Ko),
            "en" => Some(Self::En),
            _ => None,
        }
    }
}

/// One sentence's audio: its format (`mp3` or `pcm`) and its bytes in base64.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct VoiceAudio {
    pub format: String,
    pub data: String,
}

#[derive(Deserialize)]
struct Dictated {
    text: String,
}

#[derive(Deserialize)]
struct Spoken {
    audio: VoiceAudio,
}

/// Whether endue AI said voice is not open for the person, rather than that a call failed.
pub fn voice_closed(err: &PlatformError) -> bool {
    err.code
        .as_deref()
        .is_some_and(|code| CLOSED.contains(&code))
}

impl Platform {
    /// The words of one spoken turn: `wav` is a 16 kHz mono WAV in base64, `duration_ms` long.
    pub fn dictate(&self, wav: &str, duration_ms: u32, lang: VoiceLang) -> Result<String> {
        let body = json!({
            "surface": DESK_SURFACE,
            "language": lang.code(),
            "audio": { "format": "wav", "data": wav, "duration_ms": duration_ms },
        });
        let heard: Dictated = self.read_within(
            Method::Post,
            DICTATIONS,
            Some(&body),
            "dictation",
            DICTATION_TIMEOUT,
        )?;
        Ok(heard.text)
    }

    /// One sentence of Eris's reply in `lang`, spoken by her agent's voice on endue AI; `seq`
    /// numbers the sentences of one reply.
    pub fn speech(&self, agent: &str, text: &str, lang: VoiceLang, seq: u32) -> Result<VoiceAudio> {
        let body = json!({
            "agent_id": agent,
            "language": lang.code(),
            "seq": seq,
            "kind": "reply",
            "text": text,
        });
        let spoken: Spoken =
            self.read_within(Method::Post, SPEECH, Some(&body), "speech", SPEECH_TIMEOUT)?;
        Ok(spoken.audio)
    }
}
