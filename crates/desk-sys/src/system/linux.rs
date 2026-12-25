//! Linux's own tools (ADR 0492, as ADR 0465 does on macOS): every read, change and act is one
//! fixed program by its full path, under `/usr/bin` or `/bin`, with fixed arguments and no shell.
//! The only values that reach a command are a volume (a number at most 100), true or false, and a
//! screenshot's absolute path as its own argument. The power is read from sysfs.
//!
//! Sound is PipeWire's `wpctl`, else PulseAudio's `pactl`; the appearance GNOME's `color-scheme`
//! through `gsettings`, which the desktop portal answers apps from; the lock, the sleeps, restart
//! and shut down are systemd's `loginctl` and `systemctl`; log out the desktop's own tool. What a
//! computer has no tool for is `unsupported`, in words that say where the person can do it.

use std::path::{Path, PathBuf};
use std::process::Command;

use super::linux_power::power_from;
use super::machine_linux::{load_from, machine_from};
use super::{Act, Appearance, Load, MAX_VOLUME, Machine, Power, Shot, Sound, System, volume_near};
use crate::{Error, ErrorCode};

/// Where the tools are looked for, in order. Never `PATH`.
pub const DIRS: [&str; 2] = ["/usr/bin", "/bin"];
/// Where the kernel lists the power supplies.
pub const POWER_SUPPLY: &str = "/sys/class/power_supply";

/// What a command is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Op {
    ReadSound,
    /// PulseAudio reads the mute apart from the volume.
    ReadMute,
    SetVolume(u8),
    SetMuted(bool),
    ReadAppearance,
    SetAppearance(Appearance),
    Act(Act),
}

/// The tools that can do `op`, in the order they are tried.
pub fn tools(op: &Op) -> &'static [&'static str] {
    match op {
        Op::ReadSound | Op::SetVolume(_) | Op::SetMuted(_) => &["wpctl", "pactl"],
        Op::ReadMute => &["pactl"],
        Op::ReadAppearance | Op::SetAppearance(_) => &["gsettings"],
        Op::Act(Act::SleepDisplay) => &["xset"],
        Op::Act(Act::Lock) => &["loginctl"],
        Op::Act(Act::Sleep | Act::Restart | Act::ShutDown) => &["systemctl"],
        Op::Act(Act::LogOut) => &["gnome-session-quit", "xfce4-session-logout"],
        Op::Act(Act::Screenshot(Shot::Clipboard)) => &["gnome-screenshot", "spectacle"],
        Op::Act(Act::Screenshot(Shot::File(_))) => &["gnome-screenshot", "spectacle", "grim"],
        // The others ask the person to draw the part themselves.
        Op::Act(Act::Region(_, Shot::File(_))) => &["grim"],
        Op::Act(Act::Region(_, Shot::Clipboard) | Act::Record(_)) => &[],
    }
}

/// `tool`'s arguments for `op`.
pub fn args(tool: &str, op: &Op) -> Vec<String> {
    let fixed = |args: &[&str]| args.iter().map(|a| (*a).to_owned()).collect::<Vec<_>>();
    let path = |path: &Path| path.to_string_lossy().into_owned();
    let flag = |on: bool| if on { "1" } else { "0" };
    match (tool, op) {
        ("wpctl", Op::ReadSound) => fixed(&["get-volume", "@DEFAULT_AUDIO_SINK@"]),
        ("wpctl", Op::SetVolume(v)) => {
            let level = format!("{:.2}", f32::from((*v).min(MAX_VOLUME)) / 100.0);
            fixed(&["set-volume", "@DEFAULT_AUDIO_SINK@", &level])
        }
        ("wpctl", Op::SetMuted(on)) => fixed(&["set-mute", "@DEFAULT_AUDIO_SINK@", flag(*on)]),
        ("pactl", Op::ReadSound) => fixed(&["get-sink-volume", "@DEFAULT_SINK@"]),
        ("pactl", Op::ReadMute) => fixed(&["get-sink-mute", "@DEFAULT_SINK@"]),
        ("pactl", Op::SetVolume(v)) => {
            let level = format!("{}%", (*v).min(MAX_VOLUME));
            fixed(&["set-sink-volume", "@DEFAULT_SINK@", &level])
        }
        ("pactl", Op::SetMuted(on)) => fixed(&["set-sink-mute", "@DEFAULT_SINK@", flag(*on)]),
        ("gsettings", Op::ReadAppearance) => {
            fixed(&["get", "org.gnome.desktop.interface", "color-scheme"])
        }
        ("gsettings", Op::SetAppearance(appearance)) => {
            let scheme = match appearance {
                Appearance::Dark => "prefer-dark",
                Appearance::Light => "default",
            };
            fixed(&["set", "org.gnome.desktop.interface", "color-scheme", scheme])
        }
        ("xset", _) => fixed(&["dpms", "force", "off"]),
        // With no session named, logind locks the caller's own.
        ("loginctl", _) => fixed(&["lock-session"]),
        ("systemctl", Op::Act(Act::Sleep)) => fixed(&["suspend"]),
        ("systemctl", Op::Act(Act::Restart)) => fixed(&["reboot"]),
        ("systemctl", _) => fixed(&["poweroff"]),
        ("gnome-session-quit", _) => fixed(&["--logout", "--no-prompt"]),
        ("xfce4-session-logout", _) => fixed(&["--logout"]),
        ("gnome-screenshot", Op::Act(Act::Screenshot(Shot::File(p)))) => vec!["-f".into(), path(p)],
        ("gnome-screenshot", _) => fixed(&["-c"]),
        ("spectacle", Op::Act(Act::Screenshot(Shot::File(p)))) => {
            let mut args = fixed(&["-b", "-n", "-o"]);
            args.push(path(p));
            args
        }
        ("spectacle", _) => fixed(&["-b", "-n", "-c"]),
        ("grim", Op::Act(Act::Screenshot(Shot::File(p)))) => vec![path(p)],
        ("grim", Op::Act(Act::Region(a, Shot::File(p)))) => vec![
            "-g".into(),
            format!("{},{} {}x{}", a.x, a.y, a.width, a.height),
            path(p),
        ],
        _ => Vec::new(),
    }
}

/// What the person can do instead, when this computer has none of `op`'s tools.
pub fn without(op: &Op) -> String {
    let said = match op {
        Op::ReadSound | Op::ReadMute | Op::SetVolume(_) | Op::SetMuted(_) => {
            "the volume needs PipeWire's wpctl or PulseAudio's pactl, and this computer has \
             neither; change it from the desktop's sound menu"
        }
        Op::ReadAppearance | Op::SetAppearance(_) => {
            "dark mode is set through gsettings, which this computer does not have; change it in \
             the desktop's appearance settings"
        }
        Op::Act(Act::SleepDisplay) => {
            "turning the screen off needs xset, which this computer does not have; use the \
             desktop's power settings"
        }
        Op::Act(Act::Lock | Act::Sleep | Act::Restart | Act::ShutDown) => {
            "this computer has no systemd (loginctl, systemctl) to do it; use the desktop's \
             system menu"
        }
        Op::Act(Act::LogOut) => {
            "log out from the desktop's system menu: endue knows the log-out tools of GNOME and \
             Xfce only"
        }
        Op::Act(Act::Screenshot(Shot::Clipboard)) => {
            "a screenshot to the clipboard needs gnome-screenshot or spectacle; press Print Screen \
             instead"
        }
        Op::Act(Act::Screenshot(Shot::File(_))) => {
            "a screenshot needs gnome-screenshot, spectacle or grim; press Print Screen instead"
        }
        Op::Act(Act::Region(..)) => {
            "a screenshot of a part of the screen needs grim, to a file; press Shift+Print Screen \
             instead"
        }
        Op::Act(Act::Record(_)) => {
            "endue cannot record the screen on Linux yet; press Ctrl+Alt+Shift+R on GNOME, or use \
             the desktop's own recorder"
        }
    };
    said.to_owned()
}

/// `wpctl get-volume`: `Volume: 0.40`, with ` [MUTED]` while muted.
pub fn parse_wpctl(text: &str) -> Option<Sound> {
    let level: f32 = text
        .trim()
        .strip_prefix("Volume:")?
        .split_whitespace()
        .next()?
        .parse()
        .ok()?;
    Some(Sound {
        volume: volume_near(level * 100.0),
        muted: text.contains("[MUTED]"),
    })
}

/// `pactl get-sink-volume`: `Volume: front-left: 26214 /  40% / -23.88 dB, …`; the first channel.
pub fn parse_pactl_volume(text: &str) -> Option<u8> {
    let percent = text.split('%').next()?.rsplit(['/', ' ']).next()?.trim();
    let percent = percent.parse::<u16>().ok()?;
    Some(u8::try_from(percent).map_or(MAX_VOLUME, |p| p.min(MAX_VOLUME)))
}

/// `pactl get-sink-mute`: `Mute: yes` or `Mute: no`.
pub fn parse_pactl_mute(text: &str) -> Option<bool> {
    match text.trim().strip_prefix("Mute:")?.trim() {
        "yes" => Some(true),
        "no" => Some(false),
        _ => None,
    }
}

/// `gsettings get … color-scheme`: `'prefer-dark'` is dark, anything else light.
pub fn parse_color_scheme(text: &str) -> Appearance {
    if text.trim().trim_matches('\'') == "prefer-dark" {
        Appearance::Dark
    } else {
        Appearance::Light
    }
}

/// Linux's own tools, looked for in `dirs`, and the power supplies under `power_supply`.
#[derive(Debug, Clone)]
pub struct Linux {
    dirs: Vec<PathBuf>,
    power_supply: PathBuf,
}

impl Default for Linux {
    fn default() -> Self {
        Self::at(DIRS.iter().map(PathBuf::from).collect(), POWER_SUPPLY)
    }
}

impl Linux {
    pub fn new() -> Self {
        Self::default()
    }

    /// Tools from `dirs` and the power from `power_supply`, for tests.
    pub fn at(dirs: Vec<PathBuf>, power_supply: impl Into<PathBuf>) -> Self {
        Self {
            dirs,
            power_supply: power_supply.into(),
        }
    }

    /// The first of `op`'s tools this computer has, by its full path.
    pub fn tool(&self, op: &Op) -> Option<(&'static str, PathBuf)> {
        tools(op).iter().find_map(|name| {
            let found = self
                .dirs
                .iter()
                .map(|dir| dir.join(name))
                .find(|p| p.is_file());
            found.map(|path| (*name, path))
        })
    }

    /// Run `op` with the first tool there is and answer what it printed, and which tool it was.
    fn done(&self, op: &Op) -> Result<(&'static str, String), Error> {
        let (name, program) = self
            .tool(op)
            .ok_or_else(|| Error::new(ErrorCode::Unsupported, without(op)))?;
        let output = Command::new(&program)
            .args(args(name, op))
            .output()
            .map_err(|e| Error::new(ErrorCode::IoError, format!("{name}: {e}")))?;
        if output.status.success() {
            return Ok((name, String::from_utf8_lossy(&output.stdout).into_owned()));
        }
        let said = String::from_utf8_lossy(&output.stderr);
        Err(Error::new(
            ErrorCode::IoError,
            format!("{name}: {}", said.trim()),
        ))
    }
}

fn unreadable(name: &str) -> Error {
    Error::new(
        ErrorCode::IoError,
        format!("{name} printed no volume endue can read"),
    )
}

impl System for Linux {
    fn sound(&self) -> Result<Sound, Error> {
        let (name, text) = self.done(&Op::ReadSound)?;
        if name == "wpctl" {
            return parse_wpctl(&text).ok_or_else(|| unreadable(name));
        }
        let volume = parse_pactl_volume(&text).ok_or_else(|| unreadable(name))?;
        let (_, mute) = self.done(&Op::ReadMute)?;
        let muted = parse_pactl_mute(&mute).ok_or_else(|| unreadable(name))?;
        Ok(Sound { volume, muted })
    }

    fn set_volume(&self, volume: u8) -> Result<(), Error> {
        self.done(&Op::SetVolume(volume)).map(drop)
    }

    fn set_muted(&self, muted: bool) -> Result<(), Error> {
        self.done(&Op::SetMuted(muted)).map(drop)
    }

    fn appearance(&self) -> Result<Appearance, Error> {
        let (_, text) = self.done(&Op::ReadAppearance)?;
        Ok(parse_color_scheme(&text))
    }

    fn set_appearance(&self, appearance: Appearance) -> Result<(), Error> {
        self.done(&Op::SetAppearance(appearance)).map(drop)
    }

    fn power(&self) -> Result<Power, Error> {
        Ok(power_from(&self.power_supply))
    }

    fn act(&self, act: &Act) -> Result<(), Error> {
        act.check()?;
        self.done(&Op::Act(act.clone())).map(drop)
    }

    fn machine(&self) -> Result<Machine, Error> {
        Ok(machine_from(Path::new("/")))
    }

    fn load(&self) -> Result<Load, Error> {
        Ok(load_from(Path::new("/")))
    }
}
