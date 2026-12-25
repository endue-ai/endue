//! Apps on Linux: what `/proc` says of a process (its name, program and the desktop entry it was
//! launched from), and launching a desktop entry by its id, as the app menu does, without a shell.

use std::fs;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use super::desktop;
use crate::apps::{App, Launch};
use crate::{Error, ErrorCode, invalid};

/// How long a launch waits for the app to show up on the accessibility bus.
const LAUNCH_WAIT: Duration = Duration::from_secs(10);

/// The process's short name (`/proc/<pid>/comm`).
pub(crate) fn proc_name(pid: i32) -> Option<String> {
    if pid <= 0 {
        return None;
    }
    let name = fs::read_to_string(format!("/proc/{pid}/comm")).ok()?;
    Some(name.trim().to_owned()).filter(|n| !n.is_empty())
}

/// The desktop entry id the process was launched from, when its environment is readable.
pub(crate) fn desktop_id_of(pid: i32) -> Option<String> {
    if pid <= 0 {
        return None;
    }
    desktop_id(&fs::read(format!("/proc/{pid}/environ")).ok()?)
}

/// From an environment block (`NAME=value` entries ending in NUL): the file
/// `GIO_LAUNCHED_DESKTOP_FILE` or `BAMF_DESKTOP_FILE_HINT` names, as an id without `.desktop`.
pub(crate) fn desktop_id(environ: &[u8]) -> Option<String> {
    environ
        .split(|b| *b == 0)
        .filter_map(|entry| std::str::from_utf8(entry).ok())
        .find_map(|entry| {
            entry
                .strip_prefix("GIO_LAUNCHED_DESKTOP_FILE=")
                .or_else(|| entry.strip_prefix("BAMF_DESKTOP_FILE_HINT="))
        })
        .and_then(|path| path.rsplit('/').next())
        .and_then(|file| file.strip_suffix(".desktop"))
        .filter(|id| !id.is_empty())
        .map(str::to_owned)
}

/// One app as `/proc` describes it, named `name` when the bus gave one.
pub(crate) fn describe(pid: i32, name: Option<String>, active: bool) -> App {
    let path = fs::read_link(format!("/proc/{pid}/exe"))
        .ok()
        .map(|p| p.to_string_lossy().into_owned());
    App {
        pid,
        name: name
            .filter(|n| !n.trim().is_empty())
            .or_else(|| proc_name(pid))
            .unwrap_or_else(|| format!("pid {pid}")),
        bundle_id: desktop_id_of(pid),
        path,
        active,
        hidden: false,
        regular: true,
    }
}

/// Start the desktop entry `launch` names, detached; answers its process. `running` lists the
/// apps now, so an app that comes up on the bus under another pid (a launcher that hands over) is
/// found by its desktop id.
pub(crate) fn launch(
    launch: &Launch,
    running: impl Fn() -> Vec<App>,
) -> Result<(App, bool), Error> {
    let id = match launch {
        Launch::BundleId(id) => id.as_str(),
        Launch::Path(path) => {
            return Err(Error::new(
                ErrorCode::Unsupported,
                format!(
                    "{path:?} is an .app bundle, which Linux has none of; name the app by its \
                     desktop file id, such as org.gnome.TextEditor"
                ),
            ));
        }
    };
    if let Some(app) = running()
        .into_iter()
        .find(|app| app.bundle_id.as_deref() == Some(id))
    {
        return Ok((app, true));
    }
    let file = desktop::find(id, &desktop::data_dirs())?;
    let entry = desktop::read(&file)?;
    if entry.terminal {
        return Err(invalid(format!(
            "{id} runs in a terminal, which the desk does not open for it"
        )));
    }
    let exec = entry
        .exec
        .ok_or_else(|| invalid(format!("the desktop entry {id} has no Exec line to run")))?;
    let argv = desktop::command(&exec)?;
    let mut child = Command::new(&argv[0])
        .args(&argv[1..])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .env("GIO_LAUNCHED_DESKTOP_FILE", &file)
        .spawn()
        .map_err(|e| {
            Error::new(
                ErrorCode::NotFound,
                format!("{id} could not start {:?}: {e}", argv[0]),
            )
        })?;
    let pid = i32::try_from(child.id()).unwrap_or(0);
    // Reap it when it ends, so it never lingers as a zombie of the desk.
    thread::spawn(move || {
        let _ = child.wait();
    });
    let started = Instant::now();
    while started.elapsed() < LAUNCH_WAIT {
        if let Some(app) = running()
            .into_iter()
            .find(|app| app.pid == pid || app.bundle_id.as_deref() == Some(id))
        {
            return Ok((app, false));
        }
        thread::sleep(Duration::from_millis(250));
    }
    Ok((describe(pid, entry.name, false), false))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_desktop_id_comes_from_the_environment() {
        let environ = b"HOME=/home/a\0GIO_LAUNCHED_DESKTOP_FILE=/usr/share/applications/org.gnome.TextEditor.desktop\0";
        assert_eq!(desktop_id(environ).as_deref(), Some("org.gnome.TextEditor"));
        let bamf =
            b"BAMF_DESKTOP_FILE_HINT=/var/lib/snapd/desktop/applications/firefox_firefox.desktop\0";
        assert_eq!(desktop_id(bamf).as_deref(), Some("firefox_firefox"));
        assert_eq!(desktop_id(b"PATH=/usr/bin\0"), None);
        assert_eq!(proc_name(0), None);
        let me = describe(std::process::id() as i32, None, false);
        assert!(!me.name.is_empty());
        assert!(me.path.is_some());
    }
}
