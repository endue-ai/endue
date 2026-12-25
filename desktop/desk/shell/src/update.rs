//! The CEF desk's own updates (ADR 0054, ADR 0147): the same `desk_update::Updater` the Tauri desk
//! runs, over HTTPS, installing through `desk_update::install` on the CEF desk. The
//! core serves `update.*` from it, so the runtime's update row and `desk.update.*` commands work as
//! on the Tauri desk, and the tray offers "Restart to update (<version>)" while a build is staged.
//!
//! Applying swaps the installed app (or AppImage, or runs the package or installer), asking the OS
//! once for an administrator where the desk may not write (macOS's prompt, `pkexec`, UAC; ADR
//! 0163), then quits the desk the way the menu's Quit does; once CEF has shut down,
//! `relaunch_if_asked` lets go of what one desk holds (the single-instance lock, the desk socket) and
//! starts the updated desk, its output in `<data>/updates/restart.log`. Made only when this build
//! carries an updater key and was installed from a package; a development build answers `update.*`
//! with `unsupported`.

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

use desk_boot::report::{self, Channel, reports};
use desk_handoff::Ranked;
use desk_update::https::Https;
use desk_update::install::{self, Layout, PackageInstaller, Relaunch, Running, SystemPrompt};
use desk_update::{Config, Prefs, State, Status, UpdateError, Updater};

use crate::locks;
use crate::menu::Choice;
use crate::pump::Pump;
use crate::release;

/// The restart an applied update asked for, until the desk has quit.
static RESTART: Mutex<Option<Relaunch>> = Mutex::new(None);

/// The updater for this build, its folder `<data>/updates`; none without a key or a package.
pub fn updater(data: &Path, pump: &Pump) -> Option<Updater> {
    let (pubkey, base) = release::origin()?;
    let Some(layout) = layout() else {
        Channel::Shell
            .info("not installed from a package, so it does not update itself")
            .say();
        return None;
    };
    let targets = layout.targets(&install::base_target()?);
    let updates = data.join("updates");
    let config = Config {
        base: base.clone(),
        pubkey,
        version: release::version().to_owned(),
        commit: release::commit(),
        targets,
        dir: updates.clone(),
    };
    let pump = pump.clone();
    // Where the desk may not write its app, the OS asks the person once (#99, ADR 0163).
    let installer = PackageInstaller::new(
        layout,
        updates,
        Arc::new(SystemPrompt),
        Box::new(move |relaunch| restart(&pump, relaunch)),
    );
    let transport = Arc::new(Https::new(release::allows_http(&base)));
    match Updater::new(config, transport, Arc::new(installer), Prefs::default()) {
        Ok(updater) => Some(updater),
        Err(why) => {
            Channel::Shell
                .warn(format!("this desk will not update itself ({why})"))
                .say();
            None
        }
    }
}

/// How the running desk is installed, from its executable and the environment.
fn layout() -> Option<Layout> {
    let exe = std::env::current_exe().ok()?;
    let appimage = desk_env::APPIMAGE.get();
    let program_files = desk_env::ProgramFiles.get();
    let running = Running {
        appimage: appimage.as_deref(),
        program_files: program_files.as_deref(),
        ..Running::at(&exe)
    };
    Layout::of(std::env::consts::OS, &running)
}

/// Keep `relaunch` and quit the desk; the restart is under way once the quit is asked.
fn restart(pump: &Pump, relaunch: Relaunch) -> Result<(), UpdateError> {
    *lock(&RESTART) = Some(relaunch);
    pump.run(|shell, event_loop| shell.menu(event_loop, Choice::Quit));
    Ok(())
}

/// After the desk has quit and CEF has shut down: start the updated desk when an update asked for
/// it, once `let_go` has released what the new desk needs first. Whether an update asked.
pub fn relaunch_if_asked(data: &Path, let_go: impl FnOnce()) -> bool {
    let Some(relaunch) = lock(&RESTART).take() else {
        return false;
    };
    let log = data.join("updates").join("restart.log");
    let (program, output) = (relaunch.program.display(), log.display());
    Channel::Shell
        .info(format!(
            "starting the updated desk ({program}; its output in {output})"
        ))
        .say();
    // This desk's last lines go into its log before another desk may write there.
    reports().flush(report::END);
    let_go();
    if let Err(why) = relaunch.spawn(Some(&log)) {
        let said = format!("the updated desk did not start ({why}): start it again");
        Channel::Shell.error(said).fatal().say();
    }
    true
}

/// The version the tray offers to restart into: the staged build's, unless it is being applied.
pub fn offered(status: &Status) -> Option<&str> {
    let ready = status.staged && matches!(status.state, State::Staged | State::Failed);
    ready
        .then(|| status.release.as_ref().map(|r| r.version.as_str()))
        .flatten()
}

/// Keep the tray's update item in step with `updater`.
pub fn follow(updater: &Updater, pump: &Pump) {
    let shown: Ranked<locks::UpdateOffer, Option<String>> = Ranked::default();
    let pump = pump.clone();
    let show = move |status: &Status| {
        let offer = offered(status).map(str::to_owned);
        let mut last = shown.lock();
        if *last != offer {
            last.clone_from(&offer);
            pump.run(move |shell, _| shell.offer_update(offer));
        }
    };
    show(&updater.status());
    updater.listen(show);
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
mod tests {
    use super::offered;
    use desk_update::{Channel, Chosen, State, Status};

    fn status(state: State, staged: bool) -> Status {
        let release = Some(Chosen {
            version: "0.6.0".to_owned(),
            commit: None,
            date: None,
            notes: None,
            target: "darwin-aarch64-app".to_owned(),
            url: String::new(),
            file: String::new(),
            size: 0,
            sha256: String::new(),
            signature: String::new(),
            release: String::new(),
        });
        Status {
            state,
            version: "0.5.0".to_owned(),
            commit: None,
            channel: Channel::Beta,
            checked_at: None,
            release,
            staged,
            received: None,
            total: None,
            reason: None,
            failure: None,
        }
    }

    #[test]
    fn the_tray_offers_a_staged_build_unless_it_is_going_in() {
        assert_eq!(offered(&status(State::Staged, true)), Some("0.6.0"));
        assert_eq!(offered(&status(State::Failed, true)), Some("0.6.0"));
        assert_eq!(offered(&status(State::Applying, true)), None);
        assert_eq!(offered(&status(State::Downloading, false)), None);
    }
}
