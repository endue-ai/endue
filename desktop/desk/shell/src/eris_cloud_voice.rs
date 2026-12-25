//! Eris heard and spoken through endue AI while signed in (ADR 0515): a private command of the main
//! page. The page hands over a spoken turn's WAV or one sentence of her reply; the core asks endue
//! AI with the token only it holds, on a thread of its own so the shell's other commands never wait
//! on the network, and the answer comes back as `eris://cloud-voice` with the call's `id`. A miss
//! answers `ok: false` and why, and the page goes on with the device's own words for a turn and with
//! soul text only for a sentence of hers (ADR 0827). As her ear opens, `warm` has the core find her
//! agent on endue AI, so her first sentence does not wait for it; nothing comes back.

use std::sync::Arc;

use desk_core::{Core, VoiceMiss};
use desk_web::sender::Role;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::host::Pages;

/// What the main page hears when endue AI answered, or did not.
pub const EVENT: &str = "eris://cloud-voice";

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    /// Whether an endue account is signed in, so the page asks at all. (A struct variant, so that
    /// `deny_unknown_fields` holds for it too.)
    Status {},
    /// Find her agent ahead of her first sentence.
    Warm {},
    Dictate {
        id: String,
        wav: String,
        #[serde(rename = "durationMs")]
        duration_ms: u32,
        lang: String,
    },
    Speech {
        id: String,
        text: String,
        lang: String,
        seq: u32,
    },
}

/// A sentence's audio as the page hears it, with the voice endue AI read it in where it named one.
fn spoken(id: &str, seq: u32, format: &str, data: &str, voice: Option<&str>) -> Value {
    let mut answer = json!({ "id": id, "ok": true, "seq": seq, "format": format, "data": data });
    if let Some(voice) = voice {
        answer["voice"] = json!(voice);
    }
    answer
}

fn miss(id: &str, miss: &VoiceMiss) -> Value {
    if let VoiceMiss::Failed(why) = miss {
        desk_boot::report::terminal(format_args!("eris cloud voice: {why}"));
    }
    json!({ "id": id, "ok": false, "reason": miss.reason() })
}

/// The answer to a call that reaches endue AI: what the page hears for it.
fn respond(core: &Core, action: Action) -> Value {
    match action {
        Action::Status {} => json!({ "ready": core.endue_voice_ready() }),
        Action::Warm {} => {
            core.endue_voice_warm();
            Value::Null
        }
        Action::Dictate {
            id,
            wav,
            duration_ms,
            lang,
        } => match core.endue_dictate(&wav, duration_ms, &lang) {
            Ok(text) => json!({ "id": id, "ok": true, "text": text }),
            Err(why) => miss(&id, &why),
        },
        Action::Speech {
            id,
            text,
            lang,
            seq,
        } => match core.endue_speech(&text, &lang, seq) {
            Ok(audio) => spoken(&id, seq, &audio.format, &audio.data, audio.voice.as_deref()),
            Err(why) => miss(&id, &why),
        },
    }
}

/// `status` is answered at once; `dictate` and `speech` answer `null` now and the event later;
/// `warm` answers `null` and nothing after.
pub fn answer(core: &Arc<Core>, pages: &Pages, args: &Value) -> Result<Value, String> {
    let action: Action = serde_json::from_value(args.clone())
        .map_err(|e| format!("invalid Eris cloud voice request: {e}"))?;
    if matches!(action, Action::Status {}) {
        return Ok(respond(core, action));
    }
    let core = Arc::clone(core);
    if matches!(action, Action::Warm {}) {
        std::thread::Builder::new()
            .name("eris-cloud-voice".to_owned())
            .spawn(move || core.endue_voice_warm())
            .map_err(|e| format!("could not ask endue AI: {e}"))?;
        return Ok(Value::Null);
    }
    let pages = pages.clone();
    std::thread::Builder::new()
        .name("eris-cloud-voice".to_owned())
        .spawn(move || pages.emit(Role::Main, EVENT, respond(&core, action)))
        .map_err(|e| format!("could not ask endue AI: {e}"))?;
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_core::Roots;

    fn bare() -> Core {
        let home = std::env::temp_dir().join(format!("eris-cloud-voice-{}", std::process::id()));
        Core::new(Roots { home })
    }

    /// A WAV as the page sends one (16 ms of silence), long enough for endue AI to take.
    const WAV: &str = "UklGRkQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

    #[test]
    fn signed_out_the_page_is_told_why() {
        let core = bare();
        assert_eq!(respond(&core, Action::Status {}), json!({ "ready": false }));
        let heard = respond(
            &core,
            Action::Dictate {
                id: "d1".into(),
                wav: WAV.into(),
                duration_ms: 1200,
                lang: "ko".into(),
            },
        );
        assert_eq!(
            heard,
            json!({ "id": "d1", "ok": false, "reason": "signed_out" })
        );
    }

    #[test]
    fn a_sentence_says_the_voice_it_was_read_in_when_endue_ai_named_one() {
        let named = spoken("s1", 2, "mp3", "R29v", Some("agent-voice-2"));
        assert_eq!(
            named,
            json!({ "id": "s1", "ok": true, "seq": 2, "format": "mp3", "data": "R29v", "voice": "agent-voice-2" })
        );
        let unnamed = spoken("s2", 0, "mp3", "R29v", None);
        assert_eq!(
            unnamed,
            json!({ "id": "s2", "ok": true, "seq": 0, "format": "mp3", "data": "R29v" })
        );
    }

    #[test]
    fn only_its_four_actions_are_read() {
        let parsed = serde_json::from_value::<Action>(json!({
            "action": "speech", "id": "s1", "text": "Hi.", "lang": "en", "seq": 0
        }));
        assert!(matches!(parsed, Ok(Action::Speech { seq: 0, .. })));
        let warm = serde_json::from_value::<Action>(json!({ "action": "warm" }));
        assert!(matches!(warm, Ok(Action::Warm {})));
        for bad in [
            json!({ "action": "speak", "id": "s1" }),
            json!({ "action": "dictate", "id": "d1", "wav": "", "lang": "ko" }),
            json!({ "action": "status", "token": "t" }),
            json!({ "action": "warm", "id": "w1" }),
        ] {
            assert!(
                serde_json::from_value::<Action>(bad.clone()).is_err(),
                "{bad}"
            );
        }
    }
}
