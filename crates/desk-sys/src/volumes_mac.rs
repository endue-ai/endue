//! The disks and the Trash on macOS, through its own tools by their full paths: `diskutil info`
//! (as JSON through `plutil`) for each disk mounted under /Volumes, `diskutil eject` to eject one,
//! and the Finder's own Empty Trash through `osascript`, which asks the person once to let the
//! desk control the Finder. The commands and the reading of what they print are plain functions,
//! tested on every system; only `MacVolumes` runs them.

use std::path::Path;

use serde_json::Value;

use crate::volumes::Volume;
use crate::{Error, ErrorCode};

const DISKUTIL: &str = "/usr/sbin/diskutil";
// Only `MacVolumes::info` runs it, so only a macOS build holds it.
#[cfg(target_os = "macos")]
const PLUTIL: &str = "/usr/bin/plutil";
const OSASCRIPT: &str = "/usr/bin/osascript";
/// Where macOS mounts every disk but the startup one.
const MOUNTS: &str = "/Volumes";

/// The command that ejects the disk at `path`.
pub fn eject_command(path: &Path) -> (&'static str, Vec<String>) {
    let path = path.display().to_string();
    (DISKUTIL, vec!["eject".to_owned(), path])
}

/// The command that empties the Trash through the Finder and prints how many items it held.
pub fn empty_trash_command() -> (&'static str, Vec<String>) {
    let lines = [
        "tell application \"Finder\"",
        "set held to count of items of trash",
        "if held > 0 then empty trash",
        "return held",
        "end tell",
    ];
    let args = lines
        .iter()
        .flat_map(|line| ["-e".to_owned(), (*line).to_owned()]);
    (OSASCRIPT, args.collect())
}

/// How many items the Trash held, as the empty-trash script printed it.
pub fn trash_count(printed: &str) -> Result<u64, Error> {
    printed.trim().parse().map_err(|_| {
        let odd = format!("the Finder answered {:?}, not a count", printed.trim());
        Error::new(ErrorCode::IoError, odd)
    })
}

/// The disk `diskutil info` describes (as JSON), when the person can eject it: a disk image, an
/// external or removable disk, never the startup disk.
pub fn ejectable_from(info: &Value) -> Option<Volume> {
    let flag = |key: &str| info.get(key).and_then(Value::as_bool);
    let mount = info.get("MountPoint").and_then(Value::as_str)?;
    if mount == "/" || !mount.starts_with(&format!("{MOUNTS}/")) {
        return None;
    }
    let ejectable = flag("Ejectable") == Some(true)
        || flag("RemovableMediaOrExternalDevice") == Some(true)
        || flag("Internal") == Some(false);
    if !ejectable {
        return None;
    }
    let name = info
        .get("VolumeName")
        .and_then(Value::as_str)
        .filter(|name| !name.is_empty())
        .map_or_else(
            || {
                mount
                    .trim_start_matches(MOUNTS)
                    .trim_start_matches('/')
                    .to_owned()
            },
            str::to_owned,
        );
    Some(Volume {
        name,
        path: mount.into(),
    })
}

/// What the system said when `program` failed: its error output, else its output.
#[cfg(target_os = "macos")]
fn said(program: &str, output: &std::process::Output) -> Error {
    let text = |bytes: &[u8]| String::from_utf8_lossy(bytes).trim().to_owned();
    let mut words = text(&output.stderr);
    if words.is_empty() {
        words = text(&output.stdout);
    }
    // -1743: the person has not let the desk control the Finder (Privacy & Security, Automation).
    let code = if words.contains("-1743") {
        ErrorCode::PermissionDenied
    } else {
        ErrorCode::IoError
    };
    Error::new(code, format!("{program}: {words}"))
}

/// macOS's own tools.
#[cfg(target_os = "macos")]
#[derive(Debug, Default, Clone, Copy)]
pub struct MacVolumes;

#[cfg(target_os = "macos")]
impl MacVolumes {
    fn run(program: &str, args: &[String], input: Option<&[u8]>) -> Result<String, Error> {
        use std::io::Write;
        use std::process::{Command, Stdio};
        let failed = |e: std::io::Error| Error::new(ErrorCode::IoError, format!("{program}: {e}"));
        let mut child = Command::new(program)
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(failed)?;
        if let Some(mut stdin) = child.stdin.take()
            && let Some(input) = input
        {
            stdin.write_all(input).map_err(failed)?;
        }
        let output = child.wait_with_output().map_err(failed)?;
        if output.status.success() {
            return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
        }
        Err(said(program, &output))
    }

    /// `diskutil info` of the disk at `path`, as JSON.
    fn info(path: &Path) -> Result<Value, Error> {
        let args = ["info", "-plist"].map(str::to_owned);
        let mut args = args.to_vec();
        args.push(path.display().to_string());
        let plist = Self::run(DISKUTIL, &args, None)?;
        let args = ["-convert", "json", "-o", "-", "-"].map(str::to_owned);
        let json = Self::run(PLUTIL, &args, Some(plist.as_bytes()))?;
        serde_json::from_str(&json)
            .map_err(|e| Error::new(ErrorCode::IoError, format!("{PLUTIL}: {e}")))
    }
}

#[cfg(target_os = "macos")]
impl crate::volumes::Volumes for MacVolumes {
    fn ejectable(&self) -> Result<Vec<Volume>, Error> {
        let entries = std::fs::read_dir(MOUNTS).map_err(|e| Error::io(&e, MOUNTS))?;
        let mut volumes: Vec<Volume> = entries
            .flatten()
            // The startup disk shows under /Volumes as a link to /.
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .filter_map(|entry| Self::info(&entry.path()).ok())
            .filter_map(|info| ejectable_from(&info))
            .collect();
        volumes.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(volumes)
    }

    fn eject(&self, path: &Path) -> Result<(), Error> {
        let (program, args) = eject_command(path);
        Self::run(program, &args, None).map(|_| ())
    }

    fn empty_trash(&self) -> Result<u64, Error> {
        let (program, args) = empty_trash_command();
        trash_count(&Self::run(program, &args, None)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn every_command_is_a_fixed_program_by_its_full_path() {
        let (program, args) = eject_command(Path::new("/Volumes/My Disk"));
        assert_eq!(program, "/usr/sbin/diskutil");
        assert_eq!(args, ["eject", "/Volumes/My Disk"]);
        let (program, args) = empty_trash_command();
        assert_eq!(program, "/usr/bin/osascript");
        assert!(args.iter().any(|a| a == "if held > 0 then empty trash"));
    }

    #[test]
    fn a_disk_image_and_an_external_disk_are_ejectable_and_the_startup_disk_is_not() {
        let image = json!({ "MountPoint": "/Volumes/Installer", "VolumeName": "Installer",
            "Ejectable": true, "Internal": true });
        assert_eq!(ejectable_from(&image).unwrap().name, "Installer");
        let usb = json!({ "MountPoint": "/Volumes/USB", "VolumeName": "",
            "Ejectable": false, "RemovableMediaOrExternalDevice": true });
        assert_eq!(ejectable_from(&usb).unwrap().name, "USB");
        let startup = json!({ "MountPoint": "/", "VolumeName": "Macintosh HD",
            "Ejectable": false, "Internal": true });
        assert_eq!(ejectable_from(&startup), None);
        let data = json!({ "MountPoint": "/System/Volumes/Data", "Internal": false });
        assert_eq!(ejectable_from(&data), None);
        let internal = json!({ "MountPoint": "/Volumes/Scratch", "Ejectable": false,
            "Internal": true, "RemovableMediaOrExternalDevice": false });
        assert_eq!(ejectable_from(&internal), None);
    }

    #[test]
    fn the_count_is_what_the_finder_printed() {
        assert_eq!(trash_count("12\n").unwrap(), 12);
        assert_eq!(trash_count("oops").unwrap_err().code, ErrorCode::IoError);
    }

    /// By hand on a Mac: a disk image of its own, attached, listed, ejected; no other disk is
    /// touched. `cargo test -p desk-sys --features system --lib volumes -- --ignored`
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "attaches and ejects a disk image of its own"]
    fn a_disk_image_of_its_own_is_listed_and_ejected() {
        use crate::volumes::Volumes;
        use std::process::Command;
        let dir = std::env::temp_dir().join(format!("desk-eject-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let image = dir.join("check.dmg");
        let name = format!("DeskEject{}", std::process::id());
        let made = Command::new("/usr/bin/hdiutil")
            .args(["create", "-size", "2m", "-fs", "HFS+", "-volname", &name])
            .arg(&image)
            .status()
            .unwrap();
        assert!(made.success());
        let attached = Command::new("/usr/bin/hdiutil")
            .args(["attach", "-nobrowse"])
            .arg(&image)
            .status()
            .unwrap();
        assert!(attached.success());
        let mount = Path::new("/Volumes").join(&name);
        let listed = MacVolumes.ejectable().unwrap();
        assert!(listed.iter().any(|v| v.path == mount), "{listed:?}");
        MacVolumes.eject(&mount).unwrap();
        assert!(!mount.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
