//! Acts on the computer itself that have no accessibility element: sound, appearance, the lock,
//! a screenshot, restart and log out. On macOS each is one fixed command of the system's own tools
//! (ADR 0444): no script text ever comes from what was heard.

use std::process::Command;

use desk_spoken::SystemOp;

/// Runs a [`SystemOp`]. The session holds one; tests hold a recorder.
pub trait System: Send + Sync {
    /// Do it. `Err` says why not, in words for the log; `Ok(false)` when this computer has no way.
    fn run(&self, op: SystemOp) -> Result<bool, String>;
}

/// The program and arguments for `op` on macOS, or `None` where the system offers no command
/// (brightness and Do Not Disturb have no supported one; those lines go to Eris).
pub fn mac_command(op: SystemOp) -> Option<(&'static str, Vec<&'static str>)> {
    const OSA: &str = "/usr/bin/osascript";
    let script = |text: &'static str| Some((OSA, vec!["-e", text]));
    match op {
        SystemOp::VolumeUp => {
            script("set volume output volume (((output volume of (get volume settings)) + 10))")
        }
        SystemOp::VolumeDown => {
            script("set volume output volume (((output volume of (get volume settings)) - 10))")
        }
        SystemOp::Mute => script("set volume with output muted"),
        SystemOp::DarkMode(true) => script(
            "tell application \"System Events\" to tell appearance preferences to set dark mode to true",
        ),
        SystemOp::DarkMode(false) => script(
            "tell application \"System Events\" to tell appearance preferences to set dark mode to false",
        ),
        SystemOp::Restart => script("tell application \"System Events\" to restart"),
        SystemOp::LogOut => script("tell application \"System Events\" to log out"),
        SystemOp::Lock => Some(("/usr/bin/pmset", vec!["displaysleepnow"])),
        SystemOp::Screenshot => Some(("/usr/sbin/screencapture", vec!["-c", "-x"])),
        SystemOp::Brighter | SystemOp::Dimmer | SystemOp::DoNotDisturb(_) => None,
    }
}

/// This computer's own tools.
#[derive(Debug, Default, Clone, Copy)]
pub struct OsSystem;

impl System for OsSystem {
    fn run(&self, op: SystemOp) -> Result<bool, String> {
        if !cfg!(target_os = "macos") {
            return Ok(false);
        }
        let Some((program, args)) = mac_command(op) else {
            return Ok(false);
        };
        let output = Command::new(program)
            .args(args)
            .output()
            .map_err(|e| format!("{program}: {e}"))?;
        if output.status.success() {
            Ok(true)
        } else {
            Err(format!(
                "{program}: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_command_is_a_fixed_program_by_its_full_path() {
        let ops = [
            SystemOp::VolumeUp,
            SystemOp::VolumeDown,
            SystemOp::Mute,
            SystemOp::Lock,
            SystemOp::Screenshot,
            SystemOp::DarkMode(true),
            SystemOp::DarkMode(false),
            SystemOp::Restart,
            SystemOp::LogOut,
        ];
        for op in ops {
            let (program, args) = mac_command(op).expect("a command");
            assert!(program.starts_with("/usr/"), "{program}");
            assert!(!args.is_empty());
        }
        for op in [
            SystemOp::Brighter,
            SystemOp::Dimmer,
            SystemOp::DoNotDisturb(true),
        ] {
            assert!(mac_command(op).is_none());
        }
    }
}
