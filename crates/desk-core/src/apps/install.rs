//! How an app's folder enters the registry: with what the registry read of its app.json itself, or
//! with a manifest the caller read from bytes it verified (ADR 0861), so that the folder's
//! app.json is not read a second time between a check and the install. Whose app holds an id
//! decides what may take its place (`Origin`, ADR 0862).

use std::path::Path;

use desk_bridge::{AppInfo, AppManifest};

use super::{AppRegistry, Entry, Origin};

/// What was read of a folder's app.json: its id, its manifest when it is valid, else why not.
pub(super) type Read = (String, Option<AppManifest>, Option<String>);

impl AppRegistry {
    /// Install (or reinstall) the app in `dir`, from `origin`, as `read` says its app.json is.
    pub(super) fn install_read(&mut self, dir: &Path, origin: Origin, read: Read) -> AppInfo {
        let (id, manifest, error) = read;
        let index = self.entries.iter().position(|e| e.id == id);
        // Nothing but the installer's takes the installer's place (and so its grants), and nothing
        // but the installer's or the official check again takes an official app's: the app that
        // holds the id stays as it is.
        if let Some(index) = index.filter(|&i| !self.entries[i].origin.gives_way_to(origin)) {
            return self.info(index);
        }
        let revision = match index {
            Some(index) => self.entries.remove(index).revision + 1,
            None => 1,
        };
        self.changed();
        self.entries.push(Entry {
            id,
            dir: dir.to_path_buf(),
            origin,
            revision,
            manifest,
            error,
        });
        self.info(self.entries.len() - 1)
    }

    /// Install the app in `dir` as `manifest`, as one the official check registered: the caller,
    /// the official check alone, read the manifest from bytes it verified, and what the folder's
    /// app.json holds by now is not read. It is the desk's own; the installer's app keeps its id.
    pub(crate) fn install_as(&mut self, dir: &Path, manifest: AppManifest) -> AppInfo {
        let read = (manifest.id.clone(), Some(manifest), None);
        self.install_read(dir, Origin::Official, read)
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use desk_bridge::AppManifest;
    use serde_json::json;

    use super::AppRegistry;

    fn manifest(name: &str) -> AppManifest {
        let value = json!({ "id": "endue.astro-test", "name": name, "version": "1.0.0",
            "kind": "ui", "entry": "ui/index.html" });
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn a_given_manifest_is_installed_whatever_the_folders_app_json_says_by_now() {
        let dir = std::env::temp_dir().join(format!("desk-install-as-{}", std::process::id()));
        fs::create_dir_all(dir.join("ui")).unwrap();
        let swapped = serde_json::to_string(&manifest("Swapped")).unwrap();
        fs::write(
            dir.join("app.json"),
            swapped.replace("endue.astro-test", "acme.other"),
        )
        .unwrap();
        let mut registry = AppRegistry::default();
        let info = registry.install_as(&dir, manifest("Astro"));
        assert_eq!(info.id, "endue.astro-test");
        assert_eq!(info.manifest, Some(manifest("Astro")));
        assert!(info.built_in && registry.get("acme.other").is_none());
        assert_eq!(
            registry.official_folder("endue.astro-test"),
            Some(dir.clone())
        );
        // Installed again over itself, it is one app with the next revision.
        let again = registry.install_as(&dir, manifest("Astro"));
        assert_eq!(
            (registry.list().len(), again.revision),
            (1, info.revision + 1)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_official_app_gives_way_to_the_installers_and_the_check_alone() {
        let root = std::env::temp_dir().join(format!("desk-install-who-{}", std::process::id()));
        let folder = |name: &str| {
            let dir = root.join(name);
            fs::create_dir_all(dir.join("ui")).unwrap();
            fs::write(dir.join("ui/index.html"), "<p>a</p>").unwrap();
            let text = serde_json::to_string(&manifest(name)).unwrap();
            fs::write(dir.join("app.json"), text).unwrap();
            dir
        };
        let (official, other, installer) =
            (folder("official"), folder("other"), folder("installer"));
        let mut registry = AppRegistry::default();
        registry.install_as(&official, manifest("official"));
        // A folder from elsewhere never takes its place.
        let kept = registry.install(&other, false);
        assert_eq!(registry.official_folder(&kept.id), Some(official.clone()));
        assert!(kept.built_in && kept.revision == 1);
        // The installer's does, and the official check then never takes the installer's.
        let taken = registry.install(&installer, true);
        assert!(taken.built_in && registry.installer_holds(&taken.id));
        assert_eq!(registry.official_folder(&taken.id), None);
        registry.install_as(&official, manifest("official"));
        assert!(registry.installer_holds(&taken.id));
        assert!(registry.install(&other, false).built_in);
        assert!(registry.installer_holds(&taken.id));
        // A refresh of an official app keeps the manifest the check read.
        registry.remove(&taken.id);
        registry.install_as(&official, manifest("official"));
        assert!(registry.refresh(&taken.id).is_none());
        let _ = fs::remove_dir_all(&root);
    }
}
