//! A build's folder and its record (ADR 0952): `<data>/builds/<app>/`, beside the apps folder so
//! nothing that reads installed apps ever meets it, and `<data>/builds/.records/<app>.json`, which
//! the program cannot reach. The seed goes under `current/`; what the program was asked for is read
//! from the top of the folder, never through a link.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::{AppBuildSkipped, AppBuildState, AppSaveFile, LocalAgentId};
use serde::{Deserialize, Serialize};

/// The files the program was asked to write, at the top of its folder.
pub(super) const PARTS: [&str; 4] = ["make.json", "index.html", "style.css", "script.js"];
/// The most bytes one part, or the whole seed, holds.
const PART_MAX: u64 = 1 << 20;
const SEED_MAX: usize = 2 << 20;
/// How long a build's folder stays after its build ended, as a removed app's does.
pub(super) const KEPT_FOR: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const RECORDS: &str = ".records";
/// Where the apps' trial pictures are (ADR 0958), beside the records: the program cannot reach it.
const PICTURES: &str = ".pictures";
/// Where the seed goes inside the folder.
const CURRENT: &str = "current";
/// The program's temporary folder inside its folder (its TMPDIR), which nothing reads back.
const TMP: &str = ".tmp";

/// The builds folder beside `apps`.
pub(super) fn root(apps: &Path) -> PathBuf {
    apps.parent().unwrap_or(apps).join("builds")
}

/// What the core keeps of a build, outside its folder.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Record {
    pub(super) app: String,
    pub(super) agent: LocalAgentId,
    pub(super) run_id: String,
    pub(super) started_at: String,
    /// When the desk stops it, in seconds since 1970.
    pub(super) deadline: u64,
    /// The desk stopped it at its time limit.
    #[serde(default)]
    pub(super) timed_out: bool,
    /// How it ended, once the core saw it end: kept for when its run is no longer listed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) state: Option<AppBuildState>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) ended_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) error: Option<String>,
    /// When the core saw it end, in seconds since 1970: its seven days count from there.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) ended: Option<u64>,
}

pub(super) fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn record_path(root: &Path, app: &str) -> PathBuf {
    root.join(RECORDS).join(format!("{app}.json"))
}

pub(super) fn load(root: &Path, app: &str) -> Option<Record> {
    let text = fs::read_to_string(record_path(root, app)).ok()?;
    serde_json::from_str(&text).ok()
}

/// Every record kept, in no order.
pub(super) fn records(root: &Path) -> Vec<Record> {
    let Ok(entries) = fs::read_dir(root.join(RECORDS)) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .filter_map(|text| serde_json::from_str(&text).ok())
        .collect()
}

pub(super) fn save(root: &Path, record: &Record) -> io::Result<()> {
    let path = record_path(root, &record.app);
    fs::create_dir_all(root.join(RECORDS))?;
    let text = serde_json::to_vec_pretty(record).map_err(io::Error::other)?;
    let partial = path.with_extension("json.partial");
    fs::write(&partial, text)?;
    fs::rename(partial, path)
}

/// The record and folder of `app`'s build go: whether there was either.
pub(super) fn remove(root: &Path, app: &str) -> bool {
    let record = fs::remove_file(record_path(root, app)).is_ok();
    let folder = remove_entry(&root.join(app));
    let _ = fs::remove_file(picture_path(root, app));
    record || folder
}

/// Where `app`'s trial picture is kept.
pub(super) fn picture_path(root: &Path, app: &str) -> PathBuf {
    root.join(PICTURES).join(format!("{app}.png"))
}

/// Keep `png` as `app`'s trial picture, in place of the one before; written whole or not at all.
pub(super) fn save_picture(root: &Path, app: &str, png: &[u8]) -> io::Result<PathBuf> {
    let path = picture_path(root, app);
    let dir = root.join(PICTURES);
    fs::create_dir_all(&dir)?;
    let part = dir.join(format!(".{app}.png.part"));
    fs::write(&part, png)?;
    fs::rename(&part, &path)?;
    Ok(path)
}

/// The trial pictures of apps no record names that are older than a build's seven days.
pub(super) fn stray_pictures(root: &Path, named: &[String], now: SystemTime) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(root.join(PICTURES)) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| {
            let name = e.file_name();
            let name = name.to_string_lossy();
            !named.iter().any(|app| name == format!("{app}.png"))
        })
        .filter(|e| {
            let changed = fs::symlink_metadata(e.path()).and_then(|m| m.modified());
            changed
                .ok()
                .and_then(|at| now.duration_since(at).ok())
                .is_none_or(|age| age > KEPT_FOR)
        })
        .map(|e| e.path())
        .collect()
}

/// `path` goes, whatever it is: a link goes itself, never what it points to.
fn remove_entry(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => fs::remove_dir_all(path).is_ok(),
        Ok(_) => fs::remove_file(path).is_ok(),
        Err(_) => false,
    }
}

/// `app`'s folder made new and empty: what an earlier build left goes.
pub(super) fn fresh(root: &Path, app: &str) -> io::Result<PathBuf> {
    let folder = root.join(app);
    remove_entry(&folder);
    fs::create_dir_all(&folder)?;
    Ok(folder)
}

/// `app`'s folder as an earlier build left it, when it is a folder and not a link.
pub(super) fn kept(root: &Path, app: &str) -> Option<PathBuf> {
    let folder = root.join(app);
    let meta = fs::symlink_metadata(&folder).ok()?;
    meta.is_dir().then_some(folder)
}

/// The program's temporary folder inside `folder`, made a plain folder: anything else an earlier
/// try left there under that name goes first.
pub(super) fn tmp(folder: &Path) -> io::Result<PathBuf> {
    let tmp = folder.join(TMP);
    if fs::symlink_metadata(&tmp).is_ok_and(|meta| !meta.is_dir()) {
        remove_entry(&tmp);
    }
    fs::create_dir_all(&tmp)?;
    Ok(tmp)
}

/// A seed path as the program finds it under `current/`: relative, plain segments only.
fn seed_path(path: &str) -> Option<PathBuf> {
    let plain = Path::new(path)
        .components()
        .all(|c| matches!(c, Component::Normal(_)));
    let chars = path
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "._/-".contains(c));
    (plain && chars && !path.is_empty() && path.len() <= 200).then(|| Path::new(CURRENT).join(path))
}

/// Write `seed` under `folder/current/`; refused as a whole when a path leaves it or it is too large.
pub(super) fn write_seed(folder: &Path, seed: &[AppSaveFile]) -> Result<(), String> {
    let total: usize = seed.iter().map(|f| f.text.len()).sum();
    if total > SEED_MAX {
        return Err(format!("the seed holds more than {SEED_MAX} bytes"));
    }
    let mut paths = Vec::with_capacity(seed.len());
    for file in seed {
        let path = seed_path(&file.path)
            .ok_or_else(|| format!("{} is not a path inside the app's folder", file.path))?;
        paths.push(path);
    }
    for (file, path) in seed.iter().zip(paths) {
        let at = folder.join(path);
        if let Some(parent) = at.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&at, &file.text).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The parts at the top of `folder` that are there and readable, and the ones that are there but
/// were not read, with why.
pub(super) fn read(folder: &Path) -> (Vec<AppSaveFile>, Vec<AppBuildSkipped>) {
    let (mut files, mut skipped) = (Vec::new(), Vec::new());
    let real = fs::symlink_metadata(folder).is_ok_and(|m| m.is_dir());
    if !real {
        return (files, skipped);
    }
    for part in PARTS {
        let skip = |why: &str| AppBuildSkipped {
            path: part.to_owned(),
            why: why.to_owned(),
        };
        let path = folder.join(part);
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            skipped.push(skip("it is a link, which the desk does not follow"));
        } else if !meta.is_file() {
            skipped.push(skip("it is not a file"));
        } else if meta.len() > PART_MAX {
            skipped.push(skip("it is larger than 1 MiB"));
        } else {
            match fs::read(&path).map(String::from_utf8) {
                Ok(Ok(text)) => files.push(AppSaveFile {
                    path: part.to_owned(),
                    text,
                }),
                Ok(Err(_)) => skipped.push(skip("it is not UTF-8 text")),
                Err(_) => skipped.push(skip("it could not be read")),
            }
        }
    }
    (files, skipped)
}

/// Folders in `root` that no record names, last changed more than seven days ago: what a build
/// left when its record went first. None is a link followed.
pub(super) fn strays(root: &Path, named: &[String], now: SystemTime) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| e.file_name() != RECORDS && e.file_name() != PICTURES)
        .filter(|e| !named.iter().any(|app| e.file_name() == app.as_str()))
        .filter(|e| {
            let changed = fs::symlink_metadata(e.path()).and_then(|m| m.modified());
            changed
                .ok()
                .and_then(|at| now.duration_since(at).ok())
                .is_none_or(|age| age > KEPT_FOR)
        })
        .map(|e| e.path())
        .collect()
}

/// A stray folder goes.
pub(super) fn remove_stray(path: &Path) {
    remove_entry(path);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("desk-build-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn file(path: &str, text: &str) -> AppSaveFile {
        AppSaveFile {
            path: path.to_owned(),
            text: text.to_owned(),
        }
    }

    #[test]
    fn the_builds_folder_is_beside_the_apps_folder() {
        assert_eq!(root(Path::new("/data/apps")), PathBuf::from("/data/builds"));
    }

    #[test]
    fn the_seed_goes_under_current_and_a_path_that_leaves_it_writes_nothing() {
        let dir = folder("seed");
        write_seed(&dir, &[file("index.html", "<p>"), file("ui/app.js", "1")]).unwrap();
        assert_eq!(
            fs::read_to_string(dir.join("current/index.html")).unwrap(),
            "<p>"
        );
        assert_eq!(
            fs::read_to_string(dir.join("current/ui/app.js")).unwrap(),
            "1"
        );
        for bad in ["../escape.txt", "/etc/passwd", "a/../../b", "", "a b"] {
            let other = folder("seed-bad");
            let refused = write_seed(&other, &[file("ok.txt", "x"), file(bad, "x")]);
            assert!(refused.is_err(), "{bad:?}");
            assert!(!other.join("current").exists(), "{bad:?} wrote something");
        }
    }

    #[test]
    fn only_the_four_parts_are_read_and_never_through_a_link() {
        let dir = folder("read");
        fs::write(dir.join("make.json"), r#"{"name":"Weather"}"#).unwrap();
        fs::write(dir.join("index.html"), "<main></main>").unwrap();
        fs::write(dir.join("other.js"), "never read").unwrap();
        let outside = folder("read-outside").join("secret.txt");
        fs::write(&outside, "secret").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, dir.join("script.js")).unwrap();
        fs::create_dir_all(dir.join("style.css")).unwrap();
        let (files, skipped) = read(&dir);
        let names: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(names, ["make.json", "index.html"]);
        let skips: Vec<&str> = skipped.iter().map(|s| s.path.as_str()).collect();
        // The link is made on Unix alone: elsewhere there is no script.js to skip.
        let expected: &[&str] = if cfg!(unix) {
            &["style.css", "script.js"]
        } else {
            &["style.css"]
        };
        assert_eq!(skips, expected);
        assert!(!files.iter().any(|f| f.text.contains("secret")));
    }

    #[test]
    fn a_part_too_large_or_not_text_is_skipped_with_why() {
        let dir = folder("large");
        fs::write(dir.join("index.html"), vec![b'a'; (PART_MAX + 1) as usize]).unwrap();
        fs::write(dir.join("script.js"), [0xff, 0xfe, 0x00]).unwrap();
        let (files, skipped) = read(&dir);
        assert!(files.is_empty());
        assert_eq!(skipped[0].why, "it is larger than 1 MiB");
        assert_eq!(skipped[1].why, "it is not UTF-8 text");
    }

    #[test]
    fn a_folder_made_fresh_drops_a_link_in_its_place_and_not_what_it_points_to() {
        let root = folder("fresh");
        let target = folder("fresh-target");
        fs::write(target.join("keep.txt"), "kept").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&target, root.join("local.weather")).unwrap();
        let made = fresh(&root, "local.weather").unwrap();
        assert!(fs::symlink_metadata(&made).unwrap().is_dir());
        assert_eq!(fs::read_dir(&made).unwrap().count(), 0);
        assert_eq!(fs::read_to_string(target.join("keep.txt")).unwrap(), "kept");
        // A folder read through a link in its place reads nothing.
        #[cfg(unix)]
        {
            let linked = folder("linked");
            std::os::unix::fs::symlink(&target, linked.join("local.x")).unwrap();
            assert!(kept(&linked, "local.x").is_none());
            assert_eq!(read(&linked.join("local.x")).0.len(), 0);
        }
    }

    #[test]
    fn a_record_is_kept_outside_the_folder_and_goes_with_it() {
        let root = folder("records");
        let record = Record {
            app: "local.weather".to_owned(),
            agent: LocalAgentId::Codex,
            run_id: "run-1".to_owned(),
            started_at: "2026-12-24T00:00:00Z".to_owned(),
            deadline: 1,
            timed_out: false,
            state: None,
            ended_at: None,
            error: None,
            ended: None,
        };
        fresh(&root, "local.weather").unwrap();
        save(&root, &record).unwrap();
        assert!(!root.join("local.weather").join(".records").exists());
        assert_eq!(load(&root, "local.weather"), Some(record.clone()));
        assert_eq!(records(&root), [record]);
        assert!(remove(&root, "local.weather"));
        assert!(load(&root, "local.weather").is_none());
        assert!(!root.join("local.weather").exists());
        assert!(!remove(&root, "local.weather"));
    }
}
