//! Filesystem side of the one-time app name conversion. Finish before the desk reads its state.
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::{Document, EARLIER, invalid};
use crate::secrets::write_private;

const DONE: &str = ".app-names-v1";
const STAMP: &[u8] = b"1\n";

/// Return the entry's own type. An installed package may not lead the converter through a symlink.
fn entry(path: &Path) -> io::Result<Option<fs::FileType>> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_symlink() => Err(invalid(format!(
            "expected a regular entry at {}",
            path.display()
        ))),
        Ok(m) => Ok(Some(m.file_type())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

pub(super) fn marked(dir: &Path) -> io::Result<bool> {
    let path = dir.join(DONE);
    if entry(&path)?.is_none() {
        return Ok(false);
    }
    if fs::read(&path)? != STAMP {
        return Err(invalid(format!(
            "unrecognized upgrade marker at {}",
            path.display()
        )));
    }
    Ok(true)
}

/// Publish once. A retry may reuse bytes that the first attempt already published.
fn install(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(kind) = entry(path)? {
        if kind.is_file() && fs::read(path)? == bytes {
            return Ok(());
        }
        return Err(invalid(format!(
            "upgrade destination already exists at {}",
            path.display()
        )));
    }
    write_private(path, bytes)
}

fn backup(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut name = path.as_os_str().to_owned();
    name.push(".pre-app");
    let saved = PathBuf::from(name);
    if entry(&saved)?.is_some() {
        if fs::read(&saved)? == bytes {
            return Ok(());
        }
        return Err(invalid(format!(
            "a different backup exists at {}",
            saved.display()
        )));
    }
    // The original inode and mode survive the atomic replacement, including for private store data.
    match fs::hard_link(path, &saved) {
        Err(e)
            if matches!(
                e.kind(),
                io::ErrorKind::Unsupported | io::ErrorKind::PermissionDenied
            ) =>
        {
            install(&saved, bytes)
        }
        result => result,
    }
}

fn document(from: &Path, to: &Path, doc: Document) -> io::Result<()> {
    if entry(from)?.is_none() {
        return Ok(());
    }
    let original = fs::read(from)?;
    let output = doc
        .convert(&original)
        .map_err(|e| invalid(format!("{}: {e}", from.display())))?;
    if from != to {
        return install(to, output.as_deref().unwrap_or(&original));
    }
    if let Some(converted) = output {
        backup(from, &original)?;
        write_private(to, &converted)?;
    }
    Ok(())
}

/// A person's config file may be managed through a dotfiles symlink. Keep that link intact
/// and replace its target next to its backup. Installed package entries use the stricter reader.
fn config(path: &Path, doc: Document) -> io::Result<()> {
    match fs::canonicalize(path) {
        Ok(target) => document(&target, &target, doc),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}

fn children(dir: &Path) -> io::Result<Vec<PathBuf>> {
    if entry(dir)?.is_none() {
        return Ok(Vec::new());
    }
    fs::read_dir(dir)?
        .map(|entry| entry.map(|e| e.path()))
        .collect()
}

/// Members are app folders only at the root of an install tree or directly inside a pack.
fn copy_tree(from: &Path, to: &Path, role: Role) -> io::Result<()> {
    fs::create_dir(to)?;
    for path in children(from)? {
        let name = path
            .file_name()
            .ok_or_else(|| invalid("missing package file name"))?;
        let target = to.join(name);
        let kind = entry(&path)?.ok_or_else(|| invalid("package changed during upgrade"))?;
        let is_manifest = matches!(role, Role::App) && name == EARLIER.manifest.as_str();
        let is_members = matches!(role, Role::App) && name == EARLIER.many.as_str();
        if kind.is_dir() {
            let child = match role {
                Role::Root if name == ".market" => Role::Records,
                Role::Root if !name.to_string_lossy().starts_with('.') => Role::App,
                Role::App if is_members => Role::Root,
                _ => Role::Asset,
            };
            let target = if is_members { to.join("apps") } else { target };
            copy_tree(&path, &target, child)?;
        } else if kind.is_file() {
            if is_manifest {
                document(&path, &to.join("app.json"), Document::Manifest)?;
            } else if matches!(role, Role::Records)
                && path.extension().is_some_and(|ext| ext == "json")
            {
                document(&path, &target, Document::MarketRecord)?;
            } else {
                if entry(&target)?.is_some() {
                    return Err(invalid("two package files have the same destination"));
                }
                fs::copy(&path, &target)?;
            }
        } else {
            return Err(invalid(format!(
                "unsupported package entry at {}",
                path.display()
            )));
        }
    }
    if matches!(role, Role::App) && entry(&to.join("app.json"))?.is_some() {
        let manifest = fs::read(to.join("app.json"))?;
        if let Ok(value) = serde_json::from_slice::<serde_json::Value>(&manifest)
            && let Some(views) = value["views"].as_array()
        {
            for name in views.iter().filter_map(serde_json::Value::as_str) {
                if let Some(path) = crate::manifest::inside(to, name)
                    && entry(&path)?.is_some_and(|kind| kind.is_file())
                    && let Some(output) = super::view_file(name, &fs::read(&path)?)?
                {
                    write_private(&path, &output)?;
                }
            }
        }
    }
    Ok(())
}

#[derive(Clone, Copy)]
enum Role {
    Root,
    App,
    Asset,
    Records,
}

fn market(data: &Path) -> io::Result<()> {
    let before = data.join(super::previous_app_directory());
    if entry(&before)?.is_none() {
        return Ok(());
    }
    let target = data.join("apps");
    if entry(&target)?.is_some() {
        if marked(&target)? {
            return Ok(());
        }
        return Err(invalid(format!(
            "both market folders exist at {}",
            data.display()
        )));
    }
    // Use a fresh staging folder. It is private and unpublished even if a process dies mid-copy.
    let staging = tempfile::Builder::new()
        .prefix(".app-upgrade-")
        .tempdir_in(data)?;
    let stage = staging.path().join("apps");
    copy_tree(&before, &stage, Role::Root)?;
    install(&stage.join(DONE), STAMP)?;
    fs::rename(stage, target)
}

/// Keep a market theme's edited status. The old digest includes its original manifest.
fn theme(dir: &Path, records: &Path) -> io::Result<()> {
    let previous = dir.join(&EARLIER.manifest);
    if entry(&previous)?.is_none() {
        return Ok(());
    }
    let target = dir.join("app.json");
    document(&previous, &target, Document::Manifest)?;
    let Ok(manifest) = serde_json::from_slice::<serde_json::Value>(&fs::read(&target)?) else {
        return Ok(());
    };
    let Some(id) = manifest["id"].as_str().filter(|id| {
        !id.is_empty()
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
    }) else {
        return Ok(());
    };
    let record = records.join(format!("{id}.json"));
    if entry(&record)?.is_none() {
        return Ok(());
    }
    let original = fs::read(&record)?;
    let Ok(mut value) = serde_json::from_slice::<serde_json::Value>(&original) else {
        return Ok(());
    };
    if value["folder"].as_str() == Some(&crate::core_market::folder_hash(dir, Some(&target))) {
        value["folder"] = crate::core_market::folder_hash(dir, None).into();
        backup(&record, &original)?;
        write_private(&record, &serde_json::to_vec_pretty(&value)?)?;
    }
    Ok(())
}

/// Sync compares a digest of the exact setup text to its last agreed base. Preserve that
/// comparison when only the format changed, including a pending remote copy from a conflict.
fn synced_init(init: &Path, data: &Path) -> io::Result<()> {
    let base = data.join("sync.json");
    if entry(&base)?.is_some() && init.try_exists()? {
        let current = fs::read(init)?;
        if let Some(bytes) = Document::Init.convert(&current)? {
            let saved = fs::read(&base)?;
            if let Ok(mut value) = serde_json::from_slice::<serde_json::Value>(&saved)
                && let Ok(previous) = std::str::from_utf8(&current)
                && value["digest"].as_str() == Some(&crate::sync::digest(previous))
            {
                let text = std::str::from_utf8(&bytes).map_err(|e| invalid(e.to_string()))?;
                value["digest"] = crate::sync::digest(text).into();
                backup(&base, &saved)?;
                write_private(&base, &serde_json::to_vec_pretty(&value)?)?;
            }
        }
    }
    config(init, Document::Init)?;
    if let Some(stem) = init.file_stem() {
        let mut name = stem.to_os_string();
        name.push(".remote.yaml");
        config(&init.with_file_name(name), Document::Init)?;
    }
    let snapshot = data.join("sync-mock.json");
    document(&snapshot, &snapshot, Document::SyncCopy)
}

/// Convert only files the desk owns, keeping earlier inputs or their hard-linked backups.
/// Startup holds the desktop instance lock. The file lock also serializes offline tooling.
pub fn prepare(desk: &Path, init: &Path, data: &Path) -> io::Result<()> {
    fs::create_dir_all(data)?;
    let guard = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(data.join(".app-name-upgrade.lock"))?;
    guard.lock()?;
    if marked(data)? {
        // DESK_INIT may select another existing setup on a later start.
        return config(init, Document::Init);
    }

    document(
        &desk.join(&EARLIER.lock),
        &desk.join("apps.lock"),
        Document::Lock,
    )?;
    let previous = data.join(&EARLIER.registry);
    if entry(&previous)?.is_some() {
        install(&data.join("apps.json"), &fs::read(previous)?)?;
    }
    synced_init(init, data)?;
    let keys = desk.join("keys.yaml");
    config(&keys, Document::Keys)?;
    for (name, doc) in [("profiles", Document::Profile), ("views", Document::View)] {
        let dir = desk.join(name);
        if dir.try_exists()? {
            for path in children(&fs::canonicalize(dir)?)? {
                if path.extension().is_some_and(|ext| ext == "yaml") {
                    config(&path, doc)?;
                }
            }
        }
    }
    for (name, doc) in [
        ("store.json", Document::Store),
        ("settings.json", Document::Settings),
        ("grants.json", Document::Grants),
    ] {
        let path = data.join(name);
        document(&path, &path, doc)?;
    }
    let themes = data.join("themes");
    for dir in children(&themes)? {
        if entry(&dir)?.is_some_and(|kind| kind.is_dir()) {
            theme(&dir, &themes.join(".market"))?;
        }
    }
    market(data)?;
    install(&data.join(DONE), STAMP)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core_market::folder_hash;
    use serde_json::{Value, json};

    #[test]
    fn a_market_theme_keeps_its_edited_or_unedited_status_across_retries() {
        for edited in [false, true] {
            let root = tempfile::tempdir().unwrap();
            let dir = root.path().join("theme");
            let records = root.path().join(".market");
            fs::create_dir(&dir).unwrap();
            fs::create_dir(&records).unwrap();
            fs::write(dir.join(&EARLIER.manifest), br#"{"id":"local.dusk"}"#).unwrap();
            let asset = dir.join("background");
            fs::write(&asset, "initial").unwrap();
            let file = records.join("local.dusk.json");
            let previous = json!({"folder":folder_hash(&dir, None)});
            fs::write(&file, previous.to_string()).unwrap();
            if edited {
                fs::write(asset, "my edit").unwrap();
            }
            theme(&dir, &records).unwrap();
            theme(&dir, &records).unwrap();
            let record: Value = serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
            assert_eq!(record["folder"] == folder_hash(&dir, None), !edited);
        }
    }
}
