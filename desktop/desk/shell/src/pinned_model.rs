//! The models pinned to one file: the voice check's speaker model (ADR 0613, `model: "speaker"`),
//! offered only in Settings; the line-end model (ADR 0880, `model: "turn"`) and the model memory is
//! searched by meaning with (ADR 0994, `model: "meaning"`), which the desk takes on its own unless
//! the person said no (ADR 0882). Each one's state, the person's yes or no, its download and its
//! removal, on the main page's private `eris_voice` command, as the hearing model's (ADR 0546), so
//! no app frame can download or remove it. Nobody is asked at start. desk-voice keeps each where
//! desk-speaker, desk-turn and desk-meaning read it.
use desk_voice::{MEANING_FOLDER, SPEAKER_FOLDER, TURN_FOLDER, Voice};
use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;

pub struct PinnedModel {
    /// The `model` an `eris_voice` call names it by.
    name: &'static str,
    model: Arc<Voice>,
    /// The licences the model comes under, in full, which its status carries for Settings.
    notice: Option<&'static str>,
    /// Taken on its own when the desk asks (`keep`): the line-end model and memory's.
    automatic: bool,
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
    /// The desk has a use for the model (it is up, a line ended without it, there is enough to
    /// remember): take one that is taken on its own unless the person said no, and download it, no
    /// sooner than its last failure's wait.
    Keep,
}

impl PinnedModel {
    /// Nothing is downloaded before the person says yes (ADR 0457), and nothing at all unless
    /// `downloads` (not in safe mode, not offline).
    pub fn speaker(downloads: bool) -> Self {
        let root = crate::paths::data_dir().join(SPEAKER_FOLDER);
        Self::at("speaker", Voice::speaker(root), downloads)
    }

    /// Taken on its own (ADR 0882); a desk that downloads nothing takes the yes and downloads it
    /// the next time it may.
    pub fn turn(downloads: bool) -> Self {
        Self::turn_at(crate::paths::data_dir().join(TURN_FOLDER), downloads)
    }

    /// The model memory is searched by meaning with (ADR 0994), taken on its own as `turn` is.
    pub fn meaning(downloads: bool) -> Self {
        Self::meaning_at(crate::paths::data_dir().join(MEANING_FOLDER), downloads)
    }

    fn turn_at(root: PathBuf, downloads: bool) -> Self {
        Self {
            notice: Some(desk_turn::NOTICE),
            automatic: true,
            ..Self::at("turn", Voice::turn(root), downloads)
        }
    }

    fn meaning_at(root: PathBuf, downloads: bool) -> Self {
        Self {
            notice: Some(desk_meaning::NOTICE),
            automatic: true,
            ..Self::at("meaning", Voice::meaning(root), downloads)
        }
    }

    fn at(name: &'static str, model: Arc<Voice>, downloads: bool) -> Self {
        Self {
            name,
            model,
            notice: None,
            automatic: false,
            downloads: downloads && !crate::hearing_model::hf_offline(),
        }
    }

    /// Whether the arguments of an `eris_voice` call are for this model.
    pub fn wants(&self, args: &Value) -> bool {
        args.get("model").and_then(Value::as_str) == Some(self.name)
    }

    fn prepare(&self, retry: bool) {
        if self.downloads {
            self.model.prepare(retry);
        }
    }

    /// The answer to an `eris_voice` call for this model: its state after the action, as
    /// desk-voice gives it (`version`, `local`, `phase`, `size`, `received`).
    pub fn answer(&self, args: &Value) -> Result<Value, String> {
        let mut args = args.clone();
        if let Some(fields) = args.as_object_mut() {
            fields.remove("model");
        }
        let action = serde_json::from_value(args)
            .map_err(|e| format!("invalid {} model request: {e}", self.name))?;
        match action {
            Action::Status => {}
            Action::Choose { version, local } => {
                self.model
                    .choose(&version, Some(local), None)
                    .map_err(|e| e.to_string())?;
                if local {
                    self.prepare(true);
                }
            }
            Action::Retry => self.prepare(true),
            Action::Remove => self.model.remove().map_err(|e| e.to_string())?,
            Action::Keep if self.automatic => {
                if self.model.take().map_err(|e| e.to_string())? {
                    self.prepare(false);
                }
            }
            // The speaker model comes only after a yes in Settings.
            Action::Keep => {}
        }
        let mut status = serde_json::to_value(self.model.status()).map_err(|e| e.to_string())?;
        if let (Some(fields), Some(notice)) = (status.as_object_mut(), self.notice) {
            fields.insert("notice".to_owned(), notice.into());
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

    fn call(model: &PinnedModel, action: Value) -> Result<Value, String> {
        let mut args = action;
        args["model"] = json!(model.name);
        model.answer(&args)
    }

    fn dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("desk-pinned-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn each_model_takes_only_the_eris_voice_calls_that_name_it() {
        let speaker = PinnedModel::at("speaker", Voice::speaker(dir("w1")), false);
        let turn = PinnedModel::at("turn", Voice::turn(dir("w2")), false);
        let meaning = PinnedModel::meaning_at(dir("w3"), false);
        assert!(speaker.wants(&json!({"model": "speaker", "action": "status"})));
        assert!(!speaker.wants(&json!({"model": "turn", "action": "status"})));
        assert!(turn.wants(&json!({"model": "turn", "action": "status"})));
        assert!(!turn.wants(&json!({"model": "hearing", "action": "status"})));
        assert!(!turn.wants(&json!({"action": "status"})));
        assert!(meaning.wants(&json!({"model": "meaning", "action": "status"})));
        assert!(!meaning.wants(&json!({"model": "turn", "action": "status"})));
    }

    #[test]
    fn none_is_ever_asked_and_a_yes_is_kept() {
        type Open = fn(PathBuf) -> Arc<Voice>;
        let kinds: [(&str, Open, u64); 3] = [
            ("speaker", Voice::speaker, 39_593_766),
            ("turn", Voice::turn, 32_411_198),
            ("meaning", Voice::meaning, 137_000_384),
        ];
        for (name, open, size) in kinds {
            let dir = dir(name);
            let model = PinnedModel::at(name, open(dir.clone()), false);
            let status = call(&model, json!({"action": "status"})).unwrap();
            assert_eq!(
                (status["ask"].clone(), status["size"].clone()),
                (json!(false), json!(size))
            );
            let version = status["version"].clone();
            let yes = json!({"action": "choose", "version": version, "local": true});
            let status = call(&model, yes).unwrap();
            // Without downloads (safe mode), a yes downloads nothing.
            assert_eq!(
                (status["local"].clone(), status["phase"].clone()),
                (json!(true), json!("idle"))
            );
            let again = PinnedModel::at(name, open(dir.clone()), false);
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

    #[test]
    fn two_are_taken_on_their_own_and_the_persons_no_holds() {
        // Without downloads (safe mode, offline) the yes is taken and nothing reaches the network.
        type At = fn(PathBuf, bool) -> PinnedModel;
        let kinds: [(&str, At); 2] = [
            ("keep", PinnedModel::turn_at),
            ("keep-meaning", PinnedModel::meaning_at),
        ];
        for (tag, at) in kinds {
            let root = dir(tag);
            let model = at(root.clone(), false);
            let keep = || call(&model, json!({"action": "keep"})).unwrap();
            let kept = keep();
            assert_eq!(
                (kept["local"].clone(), kept["phase"].clone()),
                (json!(true), json!("idle"))
            );
            let version = kept["version"].clone();
            let no = json!({"action": "choose", "version": version, "local": false});
            call(&model, no).unwrap();
            assert_eq!(keep()["local"], false, "turned off, it stays off");
            let after = at(root.clone(), false);
            assert_eq!(
                call(&after, json!({"action": "keep"})).unwrap()["local"],
                false
            );
            let yes = json!({"action": "choose", "version": version, "local": true});
            call(&model, yes).unwrap();
            call(&model, json!({"action": "remove"})).unwrap();
            assert_eq!(keep()["local"], false, "removed, it stays away");
            let _ = std::fs::remove_dir_all(&root);
        }

        let speaker = PinnedModel::at("speaker", Voice::speaker(dir("keep-speaker")), false);
        let kept = call(&speaker, json!({"action": "keep"})).unwrap();
        assert_eq!(kept["local"], false, "the speaker model waits for a yes");
    }

    #[test]
    fn the_status_of_a_model_taken_on_its_own_carries_its_licences_in_full() {
        let turn = PinnedModel::turn_at(dir("notice"), false);
        let meaning = PinnedModel::meaning_at(dir("notice-meaning"), false);
        let line_end = [
            "BSD 2-Clause License",
            "Daily",
            "MIT License",
            "Copyright (c) 2022 OpenAI",
        ];
        for (model, words) in [(&turn, &line_end[..]), (&meaning, &["MIT License"])] {
            let notice = call(model, json!({"action": "status"})).unwrap()["notice"].clone();
            let notice = notice.as_str().unwrap();
            for words in words {
                assert!(notice.contains(words), "{words}");
            }
        }
        let speaker = PinnedModel::at("speaker", Voice::speaker(dir("bare")), false);
        assert!(
            call(&speaker, json!({"action": "status"}))
                .unwrap()
                .get("notice")
                .is_none()
        );
    }
}
