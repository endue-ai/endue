//! How the checks run: one after another on what they share, each by name, as `cargo test` would;
//! and where, so that none of it reaches anyone's own work.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::process::ExitCode;
use std::time::Instant;

use desk_computer::input::Mouse;
use desk_computer::{Action, Control, Verdict};

/// A check: its name, and what it does with what the checks share.
pub type Check<T> = (&'static str, fn(&T));

/// What `cargo test`'s own flags ask of these checks.
pub struct Asked {
    /// `--ignored` or `--include-ignored`, as `just practice` says: also where it takes the
    /// computer's one pointer, and what takes longer.
    pub on_purpose: bool,
    only_names: bool,
    filters: Vec<String>,
}

impl Asked {
    pub fn read() -> Self {
        let args: Vec<String> = std::env::args().skip(1).collect();
        let said = |flag: &str| args.iter().any(|arg| arg == flag);
        Self {
            on_purpose: said("--ignored") || said("--include-ignored"),
            only_names: said("--list"),
            filters: args.into_iter().filter(|a| !a.starts_with('-')).collect(),
        }
    }

    fn wants(&self, name: &str) -> bool {
        self.filters.is_empty() || self.filters.iter().any(|part| name.contains(part.as_str()))
    }

    /// Run what is wanted of `checks` on what `start` makes. `again` makes it fit for the next one
    /// after a check failed half-way.
    pub fn run<T>(
        &self,
        checks: &[Check<T>],
        start: impl FnOnce() -> T + Send,
        again: impl Fn(&T) + Send,
    ) -> ExitCode {
        let checks: Vec<_> = checks.iter().filter(|(name, _)| self.wants(name)).collect();
        if self.only_names {
            for (name, _) in checks {
                println!("{name}: test");
            }
            return ExitCode::SUCCESS;
        }
        if checks.is_empty() {
            return ExitCode::SUCCESS;
        }
        beside_the_main_loop(|| all(&checks, start, again))
    }
}

/// Run every one of `checks`, and give the pointer back.
fn all<T>(checks: &[&Check<T>], start: impl FnOnce() -> T, again: impl Fn(&T)) -> ExitCode {
    let hand = desk_computer::os().pointer_position().ok();
    let shared = start();
    let mut failed = Vec::new();
    for (name, check) in checks {
        let start = Instant::now();
        let ran = catch_unwind(AssertUnwindSafe(|| check(&shared)));
        let ms = start.elapsed().as_millis();
        let word = if ran.is_ok() { "ok" } else { "FAILED" };
        println!("practice: {name} ... {word} ({ms} ms)");
        if ran.is_err() {
            failed.push(*name);
            again(&shared);
        }
    }
    if let Some(to) = hand {
        // Where the person had the pointer.
        let control = Control::new(desk_computer::os(), |_: &Action| Verdict::Allow);
        let _ = control.mouse(Mouse::Move { to });
    }
    if failed.is_empty() {
        println!("practice: {} checks passed", checks.len());
        return ExitCode::SUCCESS;
    }
    let (count, all) = (failed.len(), checks.len());
    println!(
        "practice: {count} of {all} checks failed: {}",
        failed.join(", ")
    );
    ExitCode::FAILURE
}

/// Do `work` on a thread of its own while this one turns its run loop, as the desk's does: which
/// app is in front, NSWorkspace says as of the loop's last turn.
#[cfg(target_os = "macos")]
fn beside_the_main_loop(work: impl FnOnce() -> ExitCode + Send) -> ExitCode {
    use objc2_foundation::{NSDate, NSRunLoop};

    std::thread::scope(|scope| {
        let work = scope.spawn(work);
        while !work.is_finished() {
            let soon = NSDate::dateWithTimeIntervalSinceNow(0.05);
            NSRunLoop::currentRunLoop().runUntilDate(&soon);
            // The loop ends at once while it has nothing to wait for.
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        work.join().unwrap_or(ExitCode::FAILURE)
    })
}

#[cfg(not(target_os = "macos"))]
fn beside_the_main_loop(work: impl FnOnce() -> ExitCode) -> ExitCode {
    work()
}

#[cfg(target_os = "linux")]
pub fn the_window() -> ExitCode {
    ended(super::x11::run())
}

#[cfg(target_os = "macos")]
pub fn the_window() -> ExitCode {
    ended(super::appkit::run())
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn the_window() -> ExitCode {
    ExitCode::FAILURE
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn ended(ran: Result<(), Box<dyn std::error::Error>>) -> ExitCode {
    match ran {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("the practice window: {e}");
            ExitCode::FAILURE
        }
    }
}

/// Make sure what follows reaches nobody's own work: `Some` when this start of the program is done.
/// On Linux the program starts again on a display of its own, away from the session's buses too.
#[cfg(target_os = "linux")]
pub fn somewhere_safe(asked: &Asked) -> Option<ExitCode> {
    const OWN: &str = "DESK_PRACTICE_DISPLAY";
    if std::env::var_os(OWN).is_some() || asked.only_names {
        return None;
    }
    let Some(display) = super::display::OwnDisplay::open() else {
        println!("practice: skipped: Xvfb is not installed (`apt install xvfb`)");
        return Some(if asked.on_purpose {
            ExitCode::FAILURE
        } else {
            ExitCode::SUCCESS
        });
    };
    let program = std::env::current_exe().expect("this program has a path");
    let ran = std::process::Command::new(program)
        .args(std::env::args_os().skip(1))
        .env(OWN, "1")
        .env("DISPLAY", &display.name)
        .env("XDG_SESSION_TYPE", "x11")
        .env("DBUS_SESSION_BUS_ADDRESS", "unix:path=/dev/null/none")
        .env_remove("AT_SPI_BUS_ADDRESS")
        .env_remove("WAYLAND_DISPLAY")
        .env_remove("XAUTHORITY")
        .status();
    Some(match ran {
        Ok(status) if status.success() => ExitCode::SUCCESS,
        _ => ExitCode::FAILURE,
    })
}

/// A Mac's pointer and keyboard are the person's: only when they asked, and only with the grant.
#[cfg(target_os = "macos")]
pub fn somewhere_safe(asked: &Asked) -> Option<ExitCode> {
    if asked.only_names {
        return None;
    }
    if !asked.on_purpose {
        println!("practice: skipped: it takes the pointer for a few minutes; run `just practice`");
        return Some(ExitCode::SUCCESS);
    }
    let allowed = desk_computer::os().permissions();
    if allowed.is_ok_and(|p| p.accessibility && p.screen_recording) {
        return None;
    }
    println!(
        "practice: not run: give the terminal Accessibility and Screen Recording in System \
         Settings > Privacy & Security, then run `just practice` again"
    );
    Some(ExitCode::FAILURE)
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn somewhere_safe(_: &Asked) -> Option<ExitCode> {
    println!("practice: skipped: there is no practice window for this system");
    Some(ExitCode::SUCCESS)
}
