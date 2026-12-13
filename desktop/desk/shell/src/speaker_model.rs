//! The speaker model of the voice check (ADR 0613): its state, the person's yes or no, its
//! download and its removal, on the main page's private `eris_voice` command with
//! `model: "speaker"`, as the hearing model's (ADR 0546), so no app frame can download or remove
//! it. Nobody is asked at start: Settings asks when the person sets the check up. desk-voice keeps
//! it where desk-speaker reads it.
use desk_voice::{SPEAKER_FOLDER, Voice};
use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;

pub struct SpeakerModel {
    model: Arc<Voice>,
    downloads: bool,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Status,
    /// The yes to `version` (`local: true`), which downloads it, or the no.
    Choose {
        version: String,
        local: bool,
    },
    /// Download again after a failure, or go on with a download the desk's end cut short.
    Retry,
    /// Take the model off this computer, and the yes with it.
    Remove,
}

/// Whether the arguments of an `eris_voice` call are for the speaker model.
pub fn wanted(args: &Value) -> bool {
    args.get("model").and_then(Value::as_str) == Some("speaker")
}

impl SpeakerModel {
    /// Nothing is downloaded before the person says yes (ADR 0457), and nothing at all unless
    /// `downloads` (not in safe mode).
    pub fn start(downloads: bool) -> Self {
        Self::at(crate::paths::data_dir().join(SPEAKER_FOLDER), downloads)
    }

    fn at(root: PathBuf, downloads: bool) -> Self {
        Self {
            model: Voice::speaker(root),
            downloads,
        }
    }

    fn prepare(&self) {
        if self.downloads {
            self.model.prepare(true);
        }
    }

    /// The answer to an `eris_voice` call with `model: "speaker"`: the model's state after the
    /// action, as desk-voice gives it (`version`, `local`, `phase`, `size`, `received`).
    pub fn answer(&self, args: &Value) -> Result<Value, String> {
        let mut args = args.clone();
        if let Some(fields) = args.as_object_mut() {
            fields.remove("model");
        }
        let action = serde_json::from_value(args)
            .map_err(|e| format!("invalid speaker model request: {e}"))?;
        match action {
            Action::Status => {}
            Action::Choose { version, local } => {
                self.model
                    .choose(&version, Some(local), None)
                    .map_err(|e| e.to_string())?;
                if local {
                    self.prepare();
                }
            }
            Action::Retry => self.prepare(),
            Action::Remove => self.model.remove().map_err(|e| e.to_string())?,
        }
        serde_json::to_value(self.model.status()).map_err(|e| e.to_string())
    }

    /// The desk ends, and a download with it (ADR 0457).
    pub fn stop(&self) {
        self.model.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn call(model: &SpeakerModel, action: Value) -> Result<Value, String> {
        let mut args = action;
        args["model"] = json!("speaker");
        model.answer(&args)
    }

    #[test]
    fn only_eris_voice_calls_for_the_speaker_model_are_taken() {
        assert!(wanted(&json!({"model": "speaker", "action": "status"})));
        assert!(!wanted(&json!({"model": "hearing", "action": "status"})));
        assert!(!wanted(&json!({"action": "status"})));
    }

    #[test]
    fn it_is_never_asked_and_a_yes_is_kept() {
        let dir = std::env::temp_dir().join(format!("desk-speaker-model-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let model = SpeakerModel::at(dir.clone(), false);
        let status = call(&model, json!({"action": "status"})).unwrap();
        assert_eq!(status["ask"], false);
        assert_eq!(status["size"], 39_593_766);
        let version = status["version"].clone();
        let yes = json!({"action": "choose", "version": version, "local": true});
        let status = call(&model, yes).unwrap();
        // Without downloads (safe mode), a yes downloads nothing.
        assert_eq!(
            (status["local"].clone(), status["phase"].clone()),
            (json!(true), json!("idle"))
        );
        let again = SpeakerModel::at(dir.clone(), false);
        assert_eq!(
            call(&again, json!({"action": "status"})).unwrap()["local"],
            true
        );
        assert_eq!(
            call(&again, json!({"action": "remove"})).unwrap()["local"],
            false
        );
        assert!(call(&again, json!({"action": "later"})).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
