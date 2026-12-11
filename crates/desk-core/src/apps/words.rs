//! The words a command goes by in every language its app speaks (ADR 0495): its title in each of
//! the app's messages catalogs under the command's `titleMessage`, its declared title and
//! keywords, and the app's name. Read from the app folders once, and again after an app is
//! installed, removed or refreshed.

use std::collections::HashMap;
use std::fs;
use std::sync::Arc;

use serde_json::{Map, Value};

use super::{AppRegistry, Entry};

/// The desk's languages, whose catalogs an app may ship (ADR 0250).
const LANGUAGES: [&str; 6] = ["en", "ko", "ja", "zh", "fr", "de"];

#[derive(Debug, Default)]
pub(crate) struct Words {
    /// By command id: its titles in every language, and its keywords.
    commands: HashMap<String, Vec<String>>,
    /// By app id: its name.
    names: HashMap<String, String>,
}

impl Words {
    /// What the installed manifest and messages say `command` is called; none for a command no
    /// app declares.
    pub(crate) fn of(&self, command: &str) -> &[String] {
        self.commands.get(command).map_or(&[], Vec::as_slice)
    }

    /// The name app `app` goes by.
    pub(crate) fn name(&self, app: &str) -> Option<&str> {
        self.names.get(app).map(String::as_str)
    }
}

impl AppRegistry {
    /// The words of every installed app's commands.
    pub(crate) fn words(&mut self) -> Arc<Words> {
        let entries = &self.entries;
        Arc::clone(self.words.get_or_insert_with(|| Arc::new(read(entries))))
    }

    /// What the registry keeps from the manifests is stale.
    pub(super) fn changed(&mut self) {
        self.schemas = None;
        self.words = None;
    }
}

fn read(entries: &[Entry]) -> Words {
    let mut words = Words::default();
    for entry in entries {
        let Some(manifest) = &entry.manifest else {
            continue;
        };
        if let Some(name) = manifest.name.as_ref().filter(|n| !n.trim().is_empty()) {
            words.names.insert(entry.id.clone(), name.clone());
        }
        let catalogs: Vec<Map<String, Value>> = manifest
            .messages
            .as_ref()
            .map(|folder| {
                let folder = entry.dir.join(folder.as_str());
                LANGUAGES
                    .iter()
                    .filter_map(|language| fs::read(folder.join(format!("{language}.json"))).ok())
                    .filter_map(|bytes| serde_json::from_slice(&bytes).ok())
                    .collect()
            })
            .unwrap_or_default();
        let contributes = manifest.contributes.as_ref();
        let commands = contributes.and_then(|c| c.commands.as_ref());
        for command in commands.into_iter().flatten() {
            let mut said = vec![command.title.clone()];
            if let Some(key) = &command.title_message {
                let titles = catalogs.iter().filter_map(|c| c.get(key.as_str()));
                said.extend(titles.filter_map(Value::as_str).map(str::to_owned));
            }
            said.extend(command.keywords.iter().flatten().cloned());
            words.commands.insert(command.id.to_string(), said);
        }
    }
    words
}
