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
/// The shortest and longest base64 WAV endue AI takes for a turn: 18 s of 16 kHz mono is about
/// 768,000 characters.
pub const MIN_DICTATION_BASE64: usize = 64;
pub const MAX_DICTATION_BASE64: usize = 800_000;
/// The longest sentence endue AI speaks at once, counted as [`speech_chars`] counts. This mirrors
/// endue AI's own limit on `/speech`, which answers 400 to a longer one; the page cuts her
/// sentences to it (`MAX_SPEECH_CHARS` in `packages/runtime/src/eris/speech-pieces.ts`).
pub const MAX_SPEECH_CHARS: usize = 240;
/// A spoken turn waits for its words this long at most; the desk's own words stand after it.
pub const DICTATION_TIMEOUT: Duration = Duration::from_millis(2_500);
/// One sentence's audio comes within this, or the sentence is soul text only (ADR 0827).
pub const SPEECH_TIMEOUT: Duration = Duration::from_secs(6);
/// The codes endue AI answers while voice is not open for the person (a 503).
const CLOSED: [&str; 3] = [
    "VOICE_LISTEN_UNAVAILABLE",
    "VOICE_LISTEN_TTS_UNAVAILABLE",
    "VOICE_UNAVAILABLE",
];

/// The code endue AI answers (a 400) for a value it does not take: a language it does not have, or
/// a text or turn outside its limits. It names which in `details.field` (`language`, `text`).
const UNSUPPORTED: &str = "VOICE_LISTEN_INVALID_INPUT";
/// The refused field that means the language.
const LANGUAGE_FIELD: &str = "language";

/// The languages the desk asks endue AI to hear and speak: the desk's six (ADR 0493). endue AI
/// answers 400 for one it does not have ([`voice_unsupported`], ADR 0874).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VoiceLang {
    Ko,
    En,
    Ja,
    Zh,
    Fr,
    De,
}

impl VoiceLang {
    pub fn code(self) -> &'static str {
        match self {
            Self::Ko => "ko",
            Self::En => "en",
            Self::Ja => "ja",
            Self::Zh => "zh",
            Self::Fr => "fr",
            Self::De => "de",
        }
    }

    pub fn parse(code: &str) -> Option<Self> {
        match code {
            "ko" => Some(Self::Ko),
            "en" => Some(Self::En),
            "ja" => Some(Self::Ja),
            "zh" => Some(Self::Zh),
            "fr" => Some(Self::Fr),
            "de" => Some(Self::De),
            _ => None,
        }
    }
}

/// One sentence's audio: its format (`mp3` or `pcm`), its bytes in base64, and the voice endue AI
/// read it in, where it named one (its `tts.voice`), so her acks are kept in the same voice.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct VoiceAudio {
    pub format: String,
    pub data: String,
    #[serde(skip)]
    pub voice: Option<String>,
}

#[derive(Deserialize)]
struct Dictated {
    text: String,
}

#[derive(Deserialize)]
struct Spoken {
    audio: VoiceAudio,
    #[serde(default)]
    tts: Option<Synthesis>,
}

/// How endue AI read a sentence; only its voice is read here.
#[derive(Deserialize)]
struct Synthesis {
    #[serde(default)]
    voice: Option<String>,
}

/// Whether endue AI said voice is not open for the person, rather than that a call failed.
pub fn voice_closed(err: &PlatformError) -> bool {
    err.code
        .as_deref()
        .is_some_and(|code| CLOSED.contains(&code))
}

/// What endue AI's 400 `VOICE_LISTEN_INVALID_INPUT` refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VoiceRefusal {
    /// The language: it names `language`, or, as before it named a field, names none. The desk
    /// asks only within endue AI's limits, so a refusal naming nothing is read as the language.
    Language,
    /// Another value of this one call (`text`, or a field the desk does not know): it says nothing
    /// of the language.
    Value,
}

/// What endue AI refused, when it answered `VOICE_LISTEN_INVALID_INPUT`: asking again for the same
/// changes nothing.
pub fn voice_refusal(err: &PlatformError) -> Option<VoiceRefusal> {
    if err.code.as_deref() != Some(UNSUPPORTED) {
        return None;
    }
    Some(match err.field.as_deref() {
        // No field: the endue AI in production today names none. Once it names the field, a 400
        // naming none is about another field, and this arm can read `None` as `Value`.
        None | Some(LANGUAGE_FIELD) => VoiceRefusal::Language,
        Some(_) => VoiceRefusal::Value,
    })
}

/// Whether endue AI refused the language: one it does not have.
pub fn voice_unsupported(err: &PlatformError) -> bool {
    voice_refusal(err) == Some(VoiceRefusal::Language)
}

/// The length of `text` as endue AI counts a sentence: line breaks and tabs read as one space,
/// other control characters dropped, the ends trimmed, then counted in UTF-16 code units, as
/// JavaScript counts a string's length.
pub fn speech_chars(text: &str) -> usize {
    let mut spaced = String::with_capacity(text.len());
    let mut breaking = false;
    for c in text.chars() {
        if matches!(c, '\r' | '\n' | '\t') {
            if !breaking {
                spaced.push(' ');
            }
            breaking = true;
            continue;
        }
        breaking = false;
        if !c.is_ascii_control() {
            spaced.push(c);
        }
    }
    spaced.trim().encode_utf16().count()
}

/// Whether endue AI takes `text` as one sentence: something to say, within [`MAX_SPEECH_CHARS`].
pub fn speech_fits(text: &str) -> bool {
    (1..=MAX_SPEECH_CHARS).contains(&speech_chars(text))
}

/// Whether endue AI takes a turn of `duration_ms` sent as `wav` (base64).
pub fn dictation_fits(wav: &str, duration_ms: u32) -> bool {
    (MIN_DICTATION_MS..=MAX_DICTATION_MS).contains(&duration_ms)
        && (MIN_DICTATION_BASE64..=MAX_DICTATION_BASE64).contains(&wav.len())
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
        let voice = spoken
            .tts
            .and_then(|tts| tts.voice)
            .filter(|v| !v.is_empty());
        Ok(VoiceAudio {
            voice,
            ..spoken.audio
        })
    }
}
