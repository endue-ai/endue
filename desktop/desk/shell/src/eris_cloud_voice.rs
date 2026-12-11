//! Eris heard and spoken through endue AI while signed in (ADR 0515): a private command of the main
//! page. The page hands over a spoken turn's WAV or one sentence of her reply; the core asks endue
//! AI with the token only it holds, on a thread of its own so the shell's other commands never wait
//! on the network, and the answer comes back as `eris://cloud-voice` with the call's `id`. A miss
//! answers `ok: false` and why, and the page keeps the desk's own words and voice.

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
            Ok(audio) => {
                json!({ "id": id, "ok": true, "seq": seq, "format": audio.format, "data": audio.data })
            }
            Err(why) => miss(&id, &why),
        },
    }
}

/// `status` is answered at once; `dictate` and `speech` answer `null` now and the event later.
pub fn answer(core: &Arc<Core>, pages: &Pages, args: &Value) -> Result<Value, String> {
    let action: Action = serde_json::from_value(args.clone())
        .map_err(|e| format!("invalid Eris cloud voice request: {e}"))?;
    if matches!(action, Action::Status {}) {
        return Ok(respond(core, action));
    }
    let core = Arc::clone(core);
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

    #[test]
    fn signed_out_the_page_keeps_its_own_voice() {
        let core = bare();
        assert_eq!(respond(&core, Action::Status {}), json!({ "ready": false }));
        let heard = respond(
            &core,
            Action::Dictate {
                id: "d1".into(),
                wav: "UklGRg==".into(),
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
    fn only_the_three_actions_are_read() {
        let parsed = serde_json::from_value::<Action>(json!({
            "action": "speech", "id": "s1", "text": "Hi.", "lang": "en", "seq": 0
        }));
        assert!(matches!(parsed, Ok(Action::Speech { seq: 0, .. })));
        for bad in [
            json!({ "action": "speak", "id": "s1" }),
            json!({ "action": "dictate", "id": "d1", "wav": "", "lang": "ko" }),
            json!({ "action": "status", "token": "t" }),
        ] {
            assert!(
                serde_json::from_value::<Action>(bad.clone()).is_err(),
                "{bad}"
            );
        }
    }
}
