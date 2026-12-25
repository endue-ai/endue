//! The apps a Linux desktop's menu shows (ADR 0899): every desktop entry in the XDG application
//! folders a launch starts from, with its name in each language it has one in.

use std::fs;
use std::path::{Path, PathBuf};

use crate::apps::Installed;

/// How many folders below `applications` an entry may lie; its id joins them with `-`.
const DEEP: usize = 3;
/// The most apps listed.
const MOST: usize = 2_000;

/// What the menu shows of one entry: `None` for one it hides, or that runs in a terminal.
fn shown(id: &str, text: &str) -> Option<Installed> {
    let mut group = false;
    let (mut name, mut others) = (None, Vec::new());
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            group = line == "[Desktop Entry]";
            continue;
        }
        let Some((key, value)) = line.split_once('=').filter(|_| group) else {
            continue;
        };
        let (key, value) = (key.trim(), value.trim());
        match key {
            "Name" => name = Some(value.to_owned()),
            "NoDisplay" | "Hidden" | "Terminal" if value == "true" => return None,
            "Type" if value != "Application" => return None,
            _ if key.starts_with("Name[") => others.push(value.to_owned()),
            _ => {}
        }
    }
    let name = name.filter(|name| !name.is_empty())?;
    let entry = Installed::new(id, name);
    Some(others.into_iter().fold(entry, Installed::also))
}

fn walk(folder: &Path, prefix: &str, deep: usize, found: &mut Vec<Installed>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for path in entries.flatten().map(|entry| entry.path()) {
        if found.len() >= MOST {
            return;
        }
        let Some(file) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if let Some(stem) = file.strip_suffix(".desktop") {
            let id = format!("{prefix}{stem}");
            let text = fs::read_to_string(&path).unwrap_or_default();
            found.extend(shown(&id, &text));
        } else if deep > 1 && path.is_dir() {
            walk(&path, &format!("{prefix}{file}-"), deep - 1, found);
        }
    }
}

/// The apps of `dirs`' menus; the person's own entry of an id comes before a shared one.
pub(crate) fn installed(dirs: &[PathBuf]) -> Vec<Installed> {
    let mut found: Vec<Installed> = Vec::new();
    for dir in dirs {
        let mut here = Vec::new();
        walk(&dir.join("applications"), "", DEEP, &mut here);
        here.retain(|app| !found.iter().any(|known| known.bundle_id == app.bundle_id));
        found.append(&mut here);
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_menus_apps_are_listed_with_every_name() {
        let root = std::env::temp_dir().join(format!("desk-installed-{}", std::process::id()));
        let (own, shared) = (root.join("own"), root.join("shared"));
        fs::create_dir_all(own.join("applications")).unwrap();
        fs::create_dir_all(shared.join("applications/kde")).unwrap();
        let write = |path: &Path, text: &str| fs::write(path, text).unwrap();
        let edit = "[Desktop Entry]\nType=Application\nName=Text Editor\nName[ko]=텍스트 편집기\n\
                    [Desktop Action new]\nName=New window\n";
        write(
            &shared.join("applications/org.gnome.TextEditor.desktop"),
            edit,
        );
        write(
            &own.join("applications/org.gnome.TextEditor.desktop"),
            "[Desktop Entry]\nName=My editor\n",
        );
        write(
            &shared.join("applications/kde/kate.desktop"),
            "[Desktop Entry]\nName=Kate\n",
        );
        for (file, line) in [
            ("a", "NoDisplay=true"),
            ("b", "Terminal=true"),
            ("c", "Type=Link"),
        ] {
            let text = format!("[Desktop Entry]\nName=Hidden\n{line}\n");
            write(&shared.join(format!("applications/{file}.desktop")), &text);
        }
        write(&shared.join("applications/broken.desktop"), "not an entry");
        let found = installed(&[own.clone(), shared.clone(), root.join("gone")]);
        let _ = fs::remove_dir_all(&root);
        let mut names: Vec<_> = found
            .iter()
            .map(|app| (app.bundle_id.as_str(), app.name()))
            .collect();
        names.sort_unstable();
        assert_eq!(
            names,
            [("kde-kate", "Kate"), ("org.gnome.TextEditor", "My editor")]
        );
        let app = shown("org.gnome.TextEditor", edit).unwrap();
        assert_eq!(app.names, ["Text Editor", "텍스트 편집기"]);
    }
}
