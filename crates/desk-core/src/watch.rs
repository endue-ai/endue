//! Hot reload: watch app folders and turn bursts of file events into one revision per app. User
//! themes are left to `Core::watch_themes`, which tells someone's edit from the core's own write.

use std::collections::BTreeSet;
use std::io;
use std::path::PathBuf;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Weak};
use std::thread;
use std::time::Duration;

use crate::handler::Core;

/// How long an app folder must be quiet before its change is reported.
const DEBOUNCE: Duration = Duration::from_millis(100);

/// Watches the app folders installed when it started, user themes aside. Dropping it stops the
/// watch.
pub struct AppWatcher {
    _watch: desk_sys::fs::Watch,
}

pub(crate) fn start(core: &Arc<Core>) -> io::Result<AppWatcher> {
    let (sender, receiver) = mpsc::channel::<String>();
    // Both watchers seeing a user theme's folder would announce one change twice.
    let themes = core.themes_dir().ok();
    let (ids, dirs): (Vec<String>, Vec<PathBuf>) = core
        .app_folders()
        .into_iter()
        .filter(|(_, dir)| themes.is_none() || dir.parent() != themes.as_deref())
        .unzip();
    let watch = desk_sys::fs::watch_all(&dirs, move |index| {
        let _ = sender.send(ids[index].clone());
    })?;
    let weak: Weak<Core> = Arc::downgrade(core);
    thread::Builder::new()
        .name("desk-app-watch".to_owned())
        .spawn(move || debounce(receiver, weak))?;
    Ok(AppWatcher { _watch: watch })
}

fn debounce(receiver: mpsc::Receiver<String>, core: Weak<Core>) {
    let mut pending = BTreeSet::new();
    loop {
        // Nothing changed: wait for what does, with no wake-up until then.
        let next = if pending.is_empty() {
            receiver.recv().map_err(|_| RecvTimeoutError::Disconnected)
        } else {
            receiver.recv_timeout(DEBOUNCE)
        };
        match next {
            Ok(id) => {
                pending.insert(id);
            }
            Err(RecvTimeoutError::Timeout) => {
                let Some(core) = core.upgrade() else { return };
                for id in std::mem::take(&mut pending) {
                    core.app_files_changed(&id);
                }
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}
