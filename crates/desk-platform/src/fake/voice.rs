//! The fake's voice (`/api/v1/ai/voice-listen/*`): a dictation answers the words the test set, and
//! a speech answers the sentence itself as its "audio", in base64, as endue AI wraps it, with the
//! voice the test set as the one it was read in. A turn or
//! a sentence outside endue AI's limits gets its 400, as endue AI answers.

use serde_json::json;

use super::routes::{Answer, data, error, error_with};
use super::{Seen, State};
use crate::voice::{dictation_fits, speech_fits};

const INVALID: &str = "VOICE_LISTEN_INVALID_INPUT";

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64(bytes: &[u8]) -> String {
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        for i in 0..4 {
            if i <= chunk.len() {
                let sextet = usize::try_from((n >> (18 - 6 * i)) & 63).unwrap_or_default();
                out.push(char::from(ALPHABET[sextet]));
            } else {
                out.push('=');
            }
        }
    }
    out
}

pub(super) fn answer(state: &State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    if seen.method != "POST" {
        return None;
    }
    Some(match parts {
        ["api", "v1", "ai", "voice-listen", "dictations"] => {
            if seen.body["surface"].as_str().is_none() {
                return Some(error(400, INVALID, "no surface"));
            }
            let audio = &seen.body["audio"];
            let wav = audio["data"].as_str().unwrap_or_default();
            let ms = audio["duration_ms"].as_u64().unwrap_or_default();
            if !dictation_fits(wav, u32::try_from(ms).unwrap_or(u32::MAX)) {
                let field = json!({ "field": "audio" });
                return Some(error_with(400, INVALID, "turn out of bounds", field));
            }
            data(json!({ "text": state.voice_words, "stt": { "model": "fake", "ms": 1 } }))
        }
        ["api", "v1", "ai", "voice-listen", "speech"] => {
            let text = seen.body["text"].as_str().unwrap_or_default();
            if !speech_fits(text) {
                let field = json!({ "field": "text" });
                return Some(error_with(400, INVALID, "text out of bounds", field));
            }
            let mut tts = json!({ "model": "fake", "chars": text.chars().count(), "ms": 1 });
            if let Some(voice) = &state.speech_voice {
                tts["voice"] = json!(voice);
            }
            data(json!({
                "seq": seen.body["seq"],
                "audio": { "format": "mp3", "data": base64(text.as_bytes()) },
                "tts": tts,
            }))
        }
        _ => return None,
    })
}
