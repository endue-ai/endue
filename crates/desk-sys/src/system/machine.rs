//! What the computer is and how it is doing (ADR 0793), so Eris can answer "which Mac is this",
//! "how much memory is in use" or "how long has it been on" without a tool. [`Machine`] is what
//! does not change while the desk runs (the OS and its version, the model, the chip, its cores
//! and the memory installed); [`Load`] is read again when asked (time since start, the load
//! average, the memory in use and how hard it is pressed). Neither holds the computer's name, a
//! serial number, a hardware id, an address or the person's account: only what any Mac of the
//! same model and setup would answer.
//!
//! macOS reads `sysctl` and the mach host's memory counters, and `system_profiler` once for the
//! model's name (`machine_mac`); Linux reads `/etc/os-release`, `/proc` and the firmware's DMI
//! names (`machine_linux`); Windows its registry and its memory status (`machine_windows`).

use crate::{Error, ErrorCode};

/// What a system that cannot tell `what` answers.
pub(crate) fn untold<T>(what: &str) -> Result<T, Error> {
    Err(Error::new(
        ErrorCode::Unsupported,
        format!("this computer does not tell {what}"),
    ))
}

/// What the computer is: read once and kept.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Machine {
    /// The OS by its name: `macOS`, `Windows 11`, or a Linux distribution's (`Ubuntu`).
    pub os: String,
    /// The OS's version (`26.1`, `24H2`, `24.04`), where it tells one.
    pub version: Option<String>,
    /// Its build (`25B78`, `26100.2314`), or on Linux the kernel's release.
    pub build: Option<String>,
    /// The architecture this desk runs on (`aarch64`, `x86_64`).
    pub arch: String,
    /// The model as its maker names it (`MacBook Pro`), and its identifier (`Mac16,6`).
    pub model: Option<String>,
    pub model_id: Option<String>,
    /// The chip or processor (`Apple M4 Max`).
    pub chip: Option<String>,
    /// Its cores in all; of them, the performance and efficiency cores where the chip has both.
    pub cores: Option<u32>,
    pub performance_cores: Option<u32>,
    pub efficiency_cores: Option<u32>,
    /// The memory installed, in bytes.
    pub memory: Option<u64>,
}

impl Machine {
    /// The fields every OS fills the same way: its architecture and its cores as the process sees
    /// them, under `os`.
    pub fn of(os: impl Into<String>) -> Self {
        Self {
            os: os.into(),
            arch: std::env::consts::ARCH.to_owned(),
            cores: std::thread::available_parallelism()
                .ok()
                .and_then(|n| u32::try_from(n.get()).ok()),
            ..Self::default()
        }
    }
}

/// How the computer is doing now.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Load {
    /// Seconds since the computer started.
    pub up: Option<u64>,
    /// The processes running or waiting to run, averaged over the last minute.
    pub load: Option<f64>,
    /// The memory in use, in bytes: on macOS what apps hold, the wired memory and what is
    /// compressed, as Activity Monitor counts it; elsewhere all but what is available.
    pub memory_used: Option<u64>,
    /// How hard memory is pressed, where the OS tells it (macOS).
    pub pressure: Option<Pressure>,
}

/// The OS's own level of memory pressure.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pressure {
    Normal,
    Warning,
    Critical,
}

impl Pressure {
    /// The name the desk's answers use.
    pub fn name(self) -> &'static str {
        match self {
            Self::Normal => "normal",
            Self::Warning => "warning",
            Self::Critical => "critical",
        }
    }
}

/// A name a firmware or a tool gives when it knows none, which is no name at all.
pub fn named(text: &str) -> Option<String> {
    const NONE: [&str; 6] = [
        "to be filled by o.e.m.",
        "system product name",
        "default string",
        "not applicable",
        "none",
        "unknown",
    ];
    let text = text.trim().trim_matches('"').trim();
    let lower = text.to_ascii_lowercase();
    (!text.is_empty() && !NONE.contains(&lower.as_str())).then(|| text.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_firmwares_placeholder_is_no_name() {
        assert_eq!(named("  MacBook Pro\n"), Some("MacBook Pro".to_owned()));
        assert_eq!(named("\"Ubuntu\""), Some("Ubuntu".to_owned()));
        for none in [
            "",
            "  ",
            "To Be Filled By O.E.M.",
            "System Product Name",
            "None",
        ] {
            assert_eq!(named(none), None, "{none:?}");
        }
    }

    #[test]
    fn every_machine_names_its_architecture_and_cores() {
        let machine = Machine::of("macOS");
        assert_eq!(machine.os, "macOS");
        assert_eq!(machine.arch, std::env::consts::ARCH);
        assert!(machine.cores.is_some_and(|n| n >= 1));
        assert_eq!(Pressure::Warning.name(), "warning");
    }
}
