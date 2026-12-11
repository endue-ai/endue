//! The fake's voice (`/api/v1/ai/voice-listen/*`): a dictation answers the words the test set, and
//! a speech answers the sentence itself as its "audio", in base64, as endue AI wraps it.

use serde_json::json;

use super::routes::{Answer, data, error};
use super::{Seen, State};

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
                return Some(error(400, "VOICE_LISTEN_INVALID_INPUT", "no surface"));
            }
            data(json!({ "text": state.voice_words, "stt": { "model": "fake", "ms": 1 } }))
        }
        ["api", "v1", "ai", "voice-listen", "speech"] => {
            let text = seen.body["text"].as_str().unwrap_or_default();
            data(json!({
                "seq": seen.body["seq"],
                "audio": { "format": "mp3", "data": base64(text.as_bytes()) },
            }))
        }
        _ => return None,
    })
}
