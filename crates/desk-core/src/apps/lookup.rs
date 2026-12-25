//! What a call asks of the registry on its way through, answered from the manifests themselves: the
//! built-in apps' are 700 KB of JSON, too much to copy for a call.

use std::sync::Arc;

use desk_bridge::{CommandContribution, ComputerVerbsContribution, Permission};

use super::{AppRegistry, Entry};
use crate::settings_check::Schemas;

impl AppRegistry {
    /// The permissions an installed app's manifest declares, none when it did not validate;
    /// `None` when no app `id` is installed (ADR 0260).
    pub(crate) fn declared(&self, id: &str) -> Option<&[Permission]> {
        let manifest = self.entry(id)?.manifest.as_ref();
        Some(
            manifest
                .and_then(|m| m.permissions.as_deref())
                .unwrap_or_default(),
        )
    }

    /// Whether an installed app is on and ready.
    pub(crate) fn running(&self, id: &str) -> Option<bool> {
        let entry = self.entry(id)?;
        Some(entry.error.is_none() && self.enabled(entry))
    }

    /// Whether an installed app is the desk's own (the installer's or an official one, ADR 0862),
    /// and what its manifest declares for `command`.
    pub(crate) fn command(
        &self,
        id: &str,
        command: &str,
    ) -> Option<(bool, Option<&CommandContribution>)> {
        let entry = self.entry(id)?;
        let contributes = entry.manifest.as_ref().and_then(|m| m.contributes.as_ref());
        let commands = contributes.and_then(|c| c.commands.as_ref());
        let declared = commands.and_then(|all| all.iter().find(|c| c.id == command));
        Some((entry.origin.own(), declared))
    }

    /// The connectors for other apps that the apps on and ready bring (`contributes.computerVerbs`,
    /// ADR 0475), the desk's own apps' first, so an installed app's wins for the same app.
    pub(crate) fn computer_verbs(&self) -> Vec<ComputerVerbsContribution> {
        let mut on: Vec<&Entry> = self
            .entries
            .iter()
            .filter(|e| e.error.is_none() && self.enabled(e))
            .collect();
        on.sort_by_key(|e| !e.origin.own());
        on.into_iter()
            .filter_map(|e| {
                e.manifest
                    .as_ref()?
                    .contributes
                    .as_ref()?
                    .computer_verbs
                    .as_ref()
            })
            .flatten()
            .cloned()
            .collect()
    }

    /// The settings the installed apps declare.
    pub(crate) fn schemas(&mut self) -> Arc<Schemas> {
        let entries = &self.entries;
        let read = || {
            let apps = entries.iter().map(|e| (e.id.as_str(), e.manifest.as_ref()));
            Arc::new(Schemas::new(apps))
        };
        Arc::clone(self.schemas.get_or_insert_with(read))
    }

    pub(super) fn entry(&self, id: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.id == id)
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    /// A registry over a folder of its own with one app, `example.a`, declaring `setting`.
    fn installed(tag: &str, setting: &str) -> (AppRegistry, std::path::PathBuf) {
        let name = format!("desk-lookup-{tag}-{}", std::process::id());
        let dir = std::env::temp_dir().join(name);
        fs::create_dir_all(dir.join("ui")).unwrap();
        fs::write(dir.join("ui/index.html"), "<p>a</p>").unwrap();
        declare(&dir, setting);
        let mut registry = AppRegistry::default();
        registry.install(&dir, false);
        (registry, dir)
    }

    fn declare(dir: &std::path::Path, setting: &str) {
        let declared = serde_json::json!({ "kind": "boolean", "default": true });
        let command = serde_json::json!({ "id": "example.a.open", "title": "Open" });
        let manifest = serde_json::json!({ "id": "example.a", "version": "0.1.0", "kind": "ui",
            "entry": "ui/index.html",
            "contributes": { "settings": { setting: declared }, "commands": [command] } });
        fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    }

    #[test]
    fn the_declared_settings_are_read_once_until_an_app_changes() {
        let (mut registry, dir) = installed("schemas", "example.a.one");
        let first = registry.schemas();
        assert!(first.get("example.a", "one").is_some(), "{first:?}");
        assert!(Arc::ptr_eq(&first, &registry.schemas()), "read again");
        registry.set_enabled("example.a", false);
        assert!(Arc::ptr_eq(&first, &registry.schemas()), "read again");

        declare(&dir, "example.a.two");
        registry.refresh("example.a");
        assert!(registry.schemas().get("example.a", "two").is_some());
        declare(&dir, "example.a.three");
        registry.install(&dir, false);
        assert!(registry.schemas().get("example.a", "three").is_some());
        registry.remove("example.a");
        assert!(registry.schemas().all().next().is_none());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_command_and_whether_its_app_runs_are_looked_up_in_place() {
        let (mut registry, dir) = installed("command", "example.a.one");
        let found = |registry: &AppRegistry, id: &str| {
            let (built_in, declared) = registry.command("example.a", id).unwrap();
            (built_in, declared.map(std::ptr::from_ref))
        };
        let (built_in, command) = found(&registry, "example.a.open");
        assert!(!built_in && command.is_some());
        assert_eq!(found(&registry, "example.a.open").1, command, "not a copy");
        assert_eq!(found(&registry, "example.a.other").1, None);
        assert!(registry.command("example.b", "example.a.open").is_none());

        assert_eq!(registry.running("example.a"), Some(true));
        registry.set_enabled("example.a", false);
        assert_eq!(registry.running("example.a"), Some(false));
        assert_eq!(registry.running("example.b"), None);
        fs::remove_dir_all(dir).unwrap();
    }
}
