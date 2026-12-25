//! The words a command goes by in every language its app speaks (ADR 0495): its title in each of
//! the app's messages catalogs under the command's `titleMessage`, its declared title and
//! keywords, and the app's name; and what an app with a window is called in them all (ADR 0984).
//! Read from the app folders once, and again after an app is installed, removed or refreshed.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{AppKind, AppManifest, Surface, SurfacePlacement};
use desk_spoken::App;
use serde_json::{Map, Value};

use super::{AppRegistry, Entry};
use crate::language::Language;

/// Message catalogs by their file, one that does not read as an empty one.
pub(super) type Catalogs = HashMap<PathBuf, Map<String, Value>>;

#[derive(Debug, Default)]
pub(crate) struct Words {
    /// By command id: its titles in every language, and its keywords.
    commands: HashMap<String, Vec<String>>,
    /// By app id: its name.
    names: HashMap<String, String>,
    /// By app id, for an app with a window: its name and its window's title, in every language.
    windows: HashMap<String, Vec<String>>,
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

    /// The ready apps that open in a window, by every name a person may call them (ADR 0984): the
    /// desk's own where `own`, else those the person added. One turned off is left out, not one that
    /// only waits to be needed.
    pub(crate) fn windowed(&mut self, own: bool) -> Vec<App> {
        let words = self.words();
        let on = |e: &&Entry| {
            let up = self.enabled(e) || self.auto_start(e);
            e.origin.own() == own && e.error.is_none() && up
        };
        let called = |e: &Entry| {
            Some(App {
                bundle: e.id.clone(),
                names: words.windows.get(&e.id)?.clone(),
            })
        };
        self.entries.iter().filter(on).filter_map(called).collect()
    }

    /// The title app `id`'s catalog gives `command` in `language`, where the command goes by
    /// `title`, the English one its manifest declares: whoever registered it did not name it in the
    /// desk's language, as the runtime does for an app with a page. `None` for English, which the
    /// manifest itself says, and for a title the catalog lacks. Only that one catalog is read.
    pub(crate) fn title(
        &mut self,
        id: &str,
        command: &str,
        title: &str,
        language: Language,
    ) -> Option<String> {
        if language == Language::En {
            return None;
        }
        let (_, declared) = self.command(id, command)?;
        let message = declared?.title_message.as_ref();
        let message = message
            .filter(|_| declared.is_some_and(|c| c.title == title))?
            .to_string();
        let entry = self.entry(id)?;
        let file = catalog(&entry.dir, entry.manifest.as_ref()?, language)?;
        let titles = (self.catalogs.entry(file)).or_insert_with_key(|file| parsed(file));
        Some(titles.get(&message)?.as_str()?.to_owned())
    }

    /// What the registry keeps from the manifests is stale.
    pub(super) fn changed(&mut self) {
        self.schemas = None;
        self.words = None;
        self.catalogs.clear();
    }
}

/// The catalog of `language` of the app in `dir`, when it ships any.
fn catalog(dir: &Path, manifest: &AppManifest, language: Language) -> Option<PathBuf> {
    let folder = manifest.messages.as_ref()?;
    Some(
        dir.join(folder.as_str())
            .join(format!("{}.json", language.code())),
    )
}

fn parsed(file: &Path) -> Map<String, Value> {
    let read = fs::read(file).ok();
    read.and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// The surface an app opens as its window: its first, unless that is a board of the desk's edges or
/// one that waits hidden to be called.
fn window(manifest: &AppManifest) -> Option<&Surface> {
    let first = manifest.surfaces.as_ref()?.first()?;
    let shows = first.placement == SurfacePlacement::Center && first.hidden != Some(true);
    (manifest.kind == AppKind::Ui && shows).then_some(first)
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
        let catalogs: Vec<Map<String, Value>> = Language::ALL
            .into_iter()
            .filter_map(|language| catalog(&entry.dir, manifest, language))
            .map(|file| parsed(&file))
            .collect();
        if let Some(surface) = window(manifest) {
            let key = surface.title_message.as_ref();
            let titles = key.into_iter().flat_map(|key| {
                let its = catalogs.iter().filter_map(|c| c.get(key.as_str()));
                its.filter_map(Value::as_str).map(str::to_owned)
            });
            let mut called: Vec<String> = manifest.name.iter().cloned().collect();
            called.extend(surface.title.iter().cloned().chain(titles));
            called.retain(|name| !name.trim().is_empty());
            words.windows.insert(entry.id.clone(), called);
        }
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
