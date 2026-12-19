//! Crash reports (#322): the panic hook from desk-crash, installed before anything else runs, and
//! what the shell's window asks for. `desk_crash` ([`Crash::record`]) writes a report for an uncaught error in
//! the window; `take_last_crash` hands the next start the newest report not shown yet. The apps in
//! a report are the ones on, refreshed after start and on every app.changed. A run that ended
//! without quitting gets its `exit` report from the next start ([`Crash::ended_unclean`], ADR 0187).
//! Each report says what the computer is, and `crash_upload` asks or changes whether reports go to
//! endue; once the person allowed it they are sent at start and after each new one
//! (`crash_upload.rs`, ADR 0826). `DESK_E2E_PANIC=1` panics right after the ready line, so a live
//! check can force a report on any build.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::BridgeEvent;
use desk_core::{Core, Unclean};
use desk_crash::{Context, Crashes, Report};
use serde_json::{Value, json};

use crate::crash_upload::{self, send_pending};
use crate::report::Channel;

/// What the commands need: the context the hook reads, the folder the reports go to and where
/// endue takes them.
pub struct Crash {
    pub context: Arc<Context>,
    pub crashes: Crashes,
    endpoint: String,
}

/// The commit this build was made from, when the build says it.
const COMMIT: Option<&str> = option_env!("DESK_BUILD_COMMIT");

/// The commit this build was made from; none when the build named it empty (no git where it was
/// built, ADR 0795).
pub(crate) fn commit() -> Option<&'static str> {
    COMMIT.map(str::trim).filter(|commit| !commit.is_empty())
}

/// Report a start that cannot go on, before there is a desk or a panic hook: a `start` report in
/// `data`, which the next start shows. `why` says what is missing and what the person can do.
pub fn start_failed(
    version: &str,
    data: &Path,
    home: Option<&Path>,
    why: &str,
) -> io::Result<PathBuf> {
    let context = Context::new(version, commit(), home);
    context.set_device(crash_upload::device());
    let crashes = Crashes::in_data(data);
    let written = crashes.write(&Report::start(why, &context))?;
    send_pending(&crashes, &crash_upload::platform_endpoint());
    Ok(written)
}

/// Install the panic hook for `data`; the returned state answers the window's commands.
pub fn install(version: &str, data: &Path, home: Option<&Path>) -> Crash {
    let context = Arc::new(Context::new(version, commit(), home));
    desk_crash::install_hook(data.to_path_buf(), Arc::clone(&context));
    crash_upload::read_device(&context);
    Crash {
        context,
        crashes: Crashes::in_data(data),
        endpoint: crash_upload::platform_endpoint(),
    }
}

/// The apps that are on, as a report names them.
pub fn note_apps(core: &Core, context: &Context) {
    let on = core
        .apps()
        .into_iter()
        .filter(|app| app.enabled)
        .map(|app| app.id)
        .collect();
    context.set_apps(on);
}

/// Once the core runs: the apps that are on, now and on every app.changed, and the reports the
/// person allowed to go to endue.
pub fn follow(core: &Arc<Core>, crash: &Crash) {
    note_apps(core, &crash.context);
    follow_apps(core, Arc::clone(&crash.context));
    crash.send_pending();
}

/// Note the apps again on every app.changed, on a thread of its own, for the life of the app.
pub fn follow_apps(core: &Arc<Core>, context: Arc<Context>) {
    let events = core
        .events()
        .subscribe_to(|event| matches!(event, BridgeEvent::AppChanged(_)));
    let core = Arc::downgrade(core);
    let _ = std::thread::Builder::new()
        .name("desk-crash-apps".to_owned())
        .spawn(move || {
            while events.recv().is_ok() {
                let Some(core) = core.upgrade() else { return };
                note_apps(&core, &context);
            }
        });
}

impl Crash {
    /// An uncaught error or rejection in the shell's window (`desk_crash`).
    pub fn record(&self, message: &str, stack: &str) -> bool {
        let report = Report::webview(message, stack, &self.context);
        match self.crashes.write(&report) {
            Ok(_) => {
                self.send_pending();
                true
            }
            Err(why) => {
                not_written(&why);
                false
            }
        }
    }

    /// The newest report not shown yet, now marked shown (`take_last_crash`).
    pub fn take_last(&self) -> Option<Value> {
        self.crashes.take_unseen()
    }

    /// Whether reports go to endue (`crash_upload`); `on` turns it on, from the report the card
    /// showed, or off. Turning it on sends what is waiting.
    pub fn upload(&self, on: Option<bool>) -> Result<Value, String> {
        if let Some(on) = on {
            let said = self.crashes.allow(on);
            said.map_err(|why| format!("the answer could not be kept ({why})"))?;
            let what = if on { "on" } else { "off" };
            Channel::Boot
                .info(format!("crash reports to endue: {what}"))
                .say();
            self.send_pending();
        }
        Ok(json!({ "on": self.crashes.upload().is_on() }))
    }

    /// Send the reports waiting, when the person allowed it.
    pub fn send_pending(&self) {
        send_pending(&self.crashes, &self.endpoint);
    }

    /// The run before this one ended without quitting: an `exit` report says so, which the start
    /// shows like any other, unless that run panicked and its own report already does.
    pub fn ended_unclean(&self, run: &Unclean) {
        let said = format!(
            "the run before this one (process {}, started {}) ended without quitting",
            run.pid, run.at
        );
        Channel::Boot.warn(said).say();
        if self.crashes.panicked_since(run.started) {
            return;
        }
        // Read now, once: this report is written before the start's own read is done.
        if !self.context.has_device() {
            self.context.set_device(crash_upload::device());
        }
        let report = Report::exit(&run.at, run.pid, run.ready, &self.context);
        if let Err(why) = self.crashes.write(&report) {
            not_written(&why);
        }
    }
}

fn not_written(why: &io::Error) {
    let said = format!("the crash report was not written ({why})");
    Channel::Boot.error(said).say();
}

/// Whether the environment asks the app to panic after its ready line (`DESK_E2E_PANIC=1` only).
pub fn forced_panic(value: Option<&str>) -> bool {
    value == Some("1")
}

#[cfg(test)]
mod tests {
    use super::forced_panic;

    #[test]
    fn forced_panic_only_with_desk_e2e_panic_1() {
        assert!(forced_panic(Some("1")));
        for other in [None, Some("0"), Some("true"), Some("yes"), Some("")] {
            assert!(!forced_panic(other), "{other:?}");
        }
    }
}
