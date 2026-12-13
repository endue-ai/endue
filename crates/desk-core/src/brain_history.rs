//! The way back for Eris's brain settings (ADR 0712). Before the runtime changes one of them
//! (settings.set of `brain.*`, which brain.connections.set and .delete go through), the values it
//! had set for all of them are kept: the last `KEPT` changes, in `brain-settings-history.json` in
//! the brains' folder (in memory without one). brain.revert puts the last back, as values the
//! runtime set or none. Values only: a key is never in the settings, so never here.

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

use desk_bridge::{BrainRevertParams, BrainRevertResult, Setting};
use serde_json::Value;

use crate::brain_roles::KEYS;
use crate::handler::{Answer, Core, json};
use crate::sync::lock;

/// The file the history lives in, in the brains' folder.
const FILE: &str = "brain-settings-history.json";
/// How many changes are kept.
const KEPT: usize = 20;
const OWNER: &str = "desk";

/// The runtime's brain settings at one moment, by key without `brain.`; a key it had not set is
/// absent.
type Snapshot = BTreeMap<String, Value>;

/// The kept changes, oldest first, loaded from the file the first time they are needed.
#[derive(Default)]
pub(crate) struct BrainHistory {
    loaded: bool,
    changes: Vec<Snapshot>,
}

impl Core {
    /// Keep the brain settings as the runtime set them, before one of them changes.
    pub(crate) fn keep_brain_settings(&self) {
        let now = self.brain_snapshot();
        let Some(choice) = &self.choice else {
            return;
        };
        let file = self.brain_history_file();
        let mut history = lock(&choice.history);
        history.load(file.as_ref());
        if history.changes.last() == Some(&now) {
            return;
        }
        history.changes.push(now);
        let over = history.changes.len().saturating_sub(KEPT);
        history.changes.drain(..over);
        history.save(file.as_ref());
    }

    pub(crate) fn brain_revert(&self, caller: &str, p: BrainRevertParams) -> Answer {
        self.changes_brains(caller, p.scope)?;
        let file = self.brain_history_file();
        let last = self.choice.as_ref().and_then(|choice| {
            let mut history = lock(&choice.history);
            history.load(file.as_ref());
            let last = history.changes.pop();
            history.save(file.as_ref());
            last
        });
        let Some(before) = last else {
            return json(BrainRevertResult {
                reverted: false,
                keys: Vec::new(),
            });
        };
        let now = self.brain_snapshot();
        let mut keys = Vec::new();
        for key in KEYS {
            let (was, is) = (before.get(key), now.get(key));
            if was == is {
                continue;
            }
            let name = format!("brain.{key}");
            let mut values = self.set_values();
            let kept = match was {
                Some(value) => values.set(OWNER, &name, value.clone()),
                None => values.take(OWNER, &name).map(drop),
            };
            drop(values);
            if kept.is_ok() {
                self.settings_changed(Setting {
                    owner: OWNER.to_owned(),
                    key: name,
                    value: was.cloned().unwrap_or(Value::Null),
                    migrated_from: None,
                });
                keys.push(key.to_owned());
            }
        }
        json(BrainRevertResult {
            reverted: true,
            keys,
        })
    }

    /// The brain settings the runtime set, by key without `brain.`.
    fn brain_snapshot(&self) -> Snapshot {
        let values = self.set_values();
        KEYS.iter()
            .filter_map(|key| {
                let value = values.get(OWNER, &format!("brain.{key}"))?;
                Some(((*key).to_owned(), value))
            })
            .collect()
    }

    fn brain_history_file(&self) -> Option<PathBuf> {
        let choice = self.choice.as_ref()?;
        choice
            .brains()
            .folder
            .as_ref()
            .map(|folder| folder.join(FILE))
    }
}

impl BrainHistory {
    fn load(&mut self, file: Option<&PathBuf>) {
        if self.loaded {
            return;
        }
        self.loaded = true;
        let read = file.and_then(|f| fs::read(f).ok());
        self.changes = read
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
    }

    /// Write the history through a temporary file; a history that cannot be written stays in memory.
    fn save(&self, file: Option<&PathBuf>) {
        let Some(file) = file else {
            return;
        };
        let Ok(text) = serde_json::to_vec_pretty(&self.changes) else {
            return;
        };
        if let Some(folder) = file.parent() {
            let _ = fs::create_dir_all(folder);
        }
        let next = file.with_extension("json.next");
        if fs::write(&next, text).is_ok() {
            let _ = fs::rename(&next, file);
        }
    }
}
