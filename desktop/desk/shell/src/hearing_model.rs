//! Eris's hearing model where the system has no recogniser of its own, Windows and Linux (ADR
//! 0492, ADR 0546): its state, the person's yes or no, its download and its removal. They ride on
//! the main page's private `eris_voice` command with `model: "hearing"`, so no app frame can
//! download or remove it. desk-voice keeps it where `desk_sys::speech::local` reads it.
use desk_sys::speech::local::{FOLDER, HELPER};
use desk_voice::Voice;
use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;

pub struct HearingModel {
    model: Arc<Voice>,
    /// Whether `eris-hearing` is beside the desk's executable: without it the model hears nothing.
    helper: bool,
    downloads: bool,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Status,
    /// The yes to `version` (`local: true`), which downloads it, or the no, which is kept.
    Choose {
        version: String,
        local: bool,
    },
    /// The question closed without an answer: it comes back in the next run.
    Later,
    /// Download again after a failure, or go on with a download the desk's end cut short.
    Retry,
    /// Take the model off this computer, and the yes with it.
    Remove,
}

/// Whether the arguments of an `eris_voice` call are for the hearing model.
pub fn wanted(args: &Value) -> bool {
    args.get("model").and_then(Value::as_str) == Some("hearing")
}

/// `HF_HUB_OFFLINE` set to a yes: the desk downloads no model (her voice, her hearing, the
/// pinned models), as the app specs start it.
pub(crate) fn hf_offline() -> bool {
    offline(desk_env::HF_HUB_OFFLINE.get().as_deref())
}

fn offline(value: Option<&str>) -> bool {
    value.is_some_and(|value| {
        matches!(
            value.to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

impl HearingModel {
    /// Nothing is downloaded before the person says yes (ADR 0457), and nothing at all unless
    /// `downloads` (not in safe mode, not offline).
    pub fn start(downloads: bool) -> Self {
        let exe = std::env::current_exe().unwrap_or_default();
        let helper = exe.parent().is_some_and(|dir| dir.join(HELPER).is_file());
        Self::at(
            crate::paths::data_dir().join(FOLDER),
            helper,
            downloads && !hf_offline(),
        )
    }

    fn at(root: PathBuf, helper: bool, downloads: bool) -> Self {
        Self {
            model: Voice::hearing(root),
            helper,
            downloads,
        }
    }

    fn prepare(&self) {
        if self.downloads {
            self.model.prepare(true);
        }
    }

    /// The answer to an `eris_voice` call with `model: "hearing"`: the model's state after the
    /// action, as desk-voice gives it (`version`, `ask`, `local`, `phase`, `size`, `received`).
    pub fn answer(&self, args: &Value) -> Result<Value, String> {
        let mut args = args.clone();
        if let Some(fields) = args.as_object_mut() {
            fields.remove("model");
        }
        let action = serde_json::from_value(args)
            .map_err(|e| format!("invalid Eris hearing request: {e}"))?;
        match action {
            Action::Status => {}
            Action::Later => self.model.later(),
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
        let mut status = serde_json::to_value(self.model.status()).map_err(|e| e.to_string())?;
        // A build without the helper would download a model that hears nothing: nobody is asked.
        if !self.helper {
            status["ask"] = Value::Bool(false);
        }
        Ok(status)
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
    use std::path::Path;

    /// A folder of its own for one test, gone after it.
    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("desk-hearing-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            Self(dir)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn call(model: &HearingModel, action: Value) -> Result<Value, String> {
        let mut args = action;
        args["model"] = json!("hearing");
        model.answer(&args)
    }

    #[test]
    fn only_eris_voice_calls_for_the_hearing_model_are_taken() {
        assert!(wanted(&json!({"model": "hearing", "action": "status"})));
        assert!(!wanted(&json!({"action": "status"})));
        assert!(!wanted(&json!({"model": "voice", "action": "status"})));
        assert!(!wanted(&json!({"model": true})));
    }

    #[test]
    fn the_question_is_asked_off_macos_and_only_where_the_helper_is() {
        let dir = Folder::new("asked");
        let here = HearingModel::at(dir.path().into(), true, false);
        let status = call(&here, json!({"action": "status"})).unwrap();
        assert_eq!(status["ask"], cfg!(not(target_os = "macos")));
        assert_eq!(status["phase"], "idle");
        assert_eq!(status["size"], 190_085_487);
        let missing = HearingModel::at(dir.path().into(), false, false);
        let status = call(&missing, json!({"action": "status"})).unwrap();
        assert_eq!(status["ask"], false);
    }

    #[test]
    fn a_yes_and_a_no_are_kept_across_a_restart() {
        let dir = Folder::new("kept");
        let model = HearingModel::at(dir.path().into(), true, false);
        let version = call(&model, json!({"action": "status"})).unwrap()["version"].clone();
        let yes = json!({"action": "choose", "version": version, "local": true});
        let status = call(&model, yes).unwrap();
        assert_eq!(
            (status["local"].clone(), status["ask"].clone()),
            (json!(true), json!(false))
        );
        // Without downloads (safe mode, offline), a yes downloads nothing.
        assert_eq!(status["phase"], "idle");
        let again = HearingModel::at(dir.path().into(), true, false);
        assert_eq!(
            call(&again, json!({"action": "status"})).unwrap()["local"],
            true
        );
        let no = json!({"action": "choose", "version": version, "local": false});
        assert_eq!(call(&again, no).unwrap()["local"], false);
        let after = HearingModel::at(dir.path().into(), true, false);
        let status = call(&after, json!({"action": "status"})).unwrap();
        assert_eq!(
            (status["local"].clone(), status["ask"].clone()),
            (json!(false), json!(false))
        );
    }

    #[test]
    fn later_asks_again_only_in_the_next_run_and_remove_answers_an_idle_model() {
        let dir = Folder::new("later");
        let model = HearingModel::at(dir.path().into(), true, false);
        let asked = cfg!(not(target_os = "macos"));
        assert_eq!(
            call(&model, json!({"action": "later"})).unwrap()["ask"],
            false
        );
        let next = HearingModel::at(dir.path().into(), true, false);
        assert_eq!(
            call(&next, json!({"action": "status"})).unwrap()["ask"],
            asked
        );
        let status = call(&next, json!({"action": "remove"})).unwrap();
        assert_eq!(
            (status["phase"].clone(), status["local"].clone()),
            (json!("idle"), json!(false))
        );
        assert_eq!(
            call(&next, json!({"action": "retry"})).unwrap()["phase"],
            "idle"
        );
    }

    #[test]
    fn an_unknown_action_an_unclear_answer_and_another_version_are_refused() {
        let dir = Folder::new("refused");
        let model = HearingModel::at(dir.path().into(), true, false);
        assert!(call(&model, json!({"action": "speak", "text": "hi"})).is_err());
        let version = call(&model, json!({"action": "status"})).unwrap()["version"].clone();
        let unclear = json!({"action": "choose", "version": version, "local": "yes"});
        assert!(call(&model, unclear).is_err());
        let other = json!({"action": "choose", "version": "0".repeat(40), "local": true});
        assert!(call(&model, other).is_err());
        assert_eq!(
            call(&model, json!({"action": "status"})).unwrap()["local"],
            false
        );
    }

    #[test]
    fn offline_is_a_yes_in_hf_hub_offline() {
        for (value, off) in [
            (Some("1"), true),
            (Some("TRUE"), true),
            (Some("on"), true),
            (Some("0"), false),
            (None, false),
        ] {
            assert_eq!(offline(value), off, "{value:?}");
        }
    }
}
