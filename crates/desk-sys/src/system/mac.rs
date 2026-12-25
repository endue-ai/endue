//! macOS's own tools (ADR 0465, ADR 0461): every read, change and act is one fixed program by its
//! full path with fixed arguments, run with no shell. The only values that reach a command are a
//! volume (a number at most 100), true or false, and a screenshot's absolute path as its own
//! argument; no text from a caller becomes script. [`command`] and the parsers are public so the
//! tests on every platform read them; [`Mac`] runs them, and `os()` hands it out on macOS only.

use std::process::Command;

use super::mac_screen::{self, SCREENCAPTURE};
use super::{
    Act, Appearance, Bluetooth, Choices, Load, MAX_VOLUME, Machine, Media, Pane, Power, Sound,
    System, Wifi, mac_keys, mac_mic, mac_more,
};
use crate::{Error, ErrorCode};

const OSASCRIPT: &str = "/usr/bin/osascript";
const DEFAULTS: &str = "/usr/bin/defaults";
const PMSET: &str = "/usr/bin/pmset";

/// What a command is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Op {
    ReadSound,
    SetVolume(u8),
    SetMuted(bool),
    ReadAppearance,
    SetAppearance(Appearance),
    ReadPower,
    Act(Act),
}

/// The program and its arguments for `op`.
pub fn command(op: &Op) -> (&'static str, Vec<String>) {
    let script = |text: String| (OSASCRIPT, vec!["-e".to_owned(), text]);
    let events = |what: &str| script(format!("tell application \"System Events\" to {what}"));
    let fixed = |program, args: &[&str]| (program, args.iter().map(|a| (*a).to_owned()).collect());
    match op {
        Op::ReadSound => script("get volume settings".to_owned()),
        Op::SetVolume(volume) => script(format!(
            "set volume output volume {}",
            (*volume).min(MAX_VOLUME)
        )),
        Op::SetMuted(true) => script("set volume with output muted".to_owned()),
        Op::SetMuted(false) => script("set volume without output muted".to_owned()),
        Op::ReadAppearance => fixed(DEFAULTS, &["read", "-g", "AppleInterfaceStyle"]),
        Op::SetAppearance(appearance) => events(&format!(
            "tell appearance preferences to set dark mode to {}",
            *appearance == Appearance::Dark
        )),
        Op::ReadPower => fixed(PMSET, &["-g", "batt"]),
        Op::Act(Act::SleepDisplay) => fixed(PMSET, &["displaysleepnow"]),
        Op::Act(Act::Sleep) => fixed(PMSET, &["sleepnow"]),
        // The system's Lock Screen shortcut: the login window takes the session over.
        Op::Act(Act::Lock) => events("keystroke \"q\" using {control down, command down}"),
        Op::Act(Act::Restart) => events("restart"),
        Op::Act(Act::ShutDown) => events("shut down"),
        Op::Act(Act::LogOut) => events("log out"),
        Op::Act(Act::Screenshot(shot)) => (SCREENCAPTURE, mac_screen::picture(None, shot)),
        Op::Act(Act::Region(area, shot)) => (SCREENCAPTURE, mac_screen::picture(Some(*area), shot)),
        Op::Act(Act::Record(film)) => (SCREENCAPTURE, mac_screen::recording(film)),
    }
}

/// `get volume settings`: `output volume:50, input volume:75, alert volume:100, output muted:false`.
/// An output without a volume (`missing value`, some displays' speakers) is `unsupported`.
pub fn parse_sound(text: &str) -> Result<Sound, Error> {
    let field = |name: &str| {
        text.trim().split(", ").find_map(|pair| {
            let (key, value) = pair.split_once(':')?;
            (key.trim() == name).then(|| value.trim())
        })
    };
    let volume = field("output volume").and_then(|v| v.parse::<u8>().ok());
    let muted = field("output muted").and_then(|m| m.parse::<bool>().ok());
    match (volume, muted) {
        (Some(volume), Some(muted)) => Ok(Sound {
            volume: volume.min(MAX_VOLUME),
            muted,
        }),
        _ => Err(Error::new(
            ErrorCode::Unsupported,
            "this output has no volume the system can read",
        )),
    }
}

/// `pmset -g batt`: the source on the first line, then a battery's line, if there is one, as
/// `-InternalBattery-0 (id=…)\t87%; discharging; 5:21 remaining present: true`.
pub fn parse_power(text: &str) -> Power {
    let battery = text
        .lines()
        .next()
        .is_some_and(|line| line.contains("'Battery Power'"));
    let mut power = Power {
        battery,
        ..Power::default()
    };
    let Some(line) = text.lines().find(|line| line.contains("InternalBattery")) else {
        return power;
    };
    let fields: Vec<&str> = line
        .split_once('\t')
        .map_or(line, |(_, rest)| rest)
        .split(';')
        .map(str::trim)
        .collect();
    power.charge = fields
        .first()
        .and_then(|charge| charge.strip_suffix('%'))
        .and_then(|charge| charge.parse::<u8>().ok())
        .map(|charge| charge.min(100));
    let charging = fields
        .get(1)
        .is_some_and(|state| *state == "charging" || *state == "finishing charge");
    power.charging = Some(charging);
    if battery || charging {
        power.minutes_left = fields.get(2).and_then(|time| minutes(time));
    }
    power
}

/// `5:21 remaining` as 321; `(no estimate)` as none.
fn minutes(text: &str) -> Option<u32> {
    let (hours, rest) = text.split_once(':')?;
    let minutes: String = rest.chars().take_while(char::is_ascii_digit).collect();
    Some(hours.trim().parse::<u32>().ok()? * 60 + minutes.parse::<u32>().ok()?)
}

/// macOS's own tools.
#[derive(Debug, Default, Clone, Copy)]
pub struct Mac;

impl Mac {
    /// Run `op`'s command and answer what it printed. A program that is missing or fails is
    /// `io_error`, with what it said.
    fn run(&self, op: &Op) -> Result<std::process::Output, Error> {
        let (program, args) = command(op);
        Command::new(program)
            .args(&args)
            .output()
            .map_err(|e| Error::new(ErrorCode::IoError, format!("{program}: {e}")))
    }

    fn done(&self, op: &Op) -> Result<String, Error> {
        let output = self.run(op)?;
        if output.status.success() {
            return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
        }
        let (program, _) = command(op);
        Err(Error::new(
            ErrorCode::IoError,
            format!(
                "{program}: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ),
        ))
    }
}

impl System for Mac {
    fn sound(&self) -> Result<Sound, Error> {
        parse_sound(&self.done(&Op::ReadSound)?)
    }

    fn set_volume(&self, volume: u8) -> Result<(), Error> {
        self.done(&Op::SetVolume(volume)).map(drop)
    }

    fn set_muted(&self, muted: bool) -> Result<(), Error> {
        self.done(&Op::SetMuted(muted)).map(drop)
    }

    fn appearance(&self) -> Result<Appearance, Error> {
        // The key is there only while the appearance is dark.
        let output = self.run(&Op::ReadAppearance)?;
        let dark =
            output.status.success() && String::from_utf8_lossy(&output.stdout).trim() == "Dark";
        Ok(if dark {
            Appearance::Dark
        } else {
            Appearance::Light
        })
    }

    fn set_appearance(&self, appearance: Appearance) -> Result<(), Error> {
        self.done(&Op::SetAppearance(appearance)).map(drop)
    }

    fn power(&self) -> Result<Power, Error> {
        Ok(parse_power(&self.done(&Op::ReadPower)?))
    }

    fn act(&self, act: &Act) -> Result<(), Error> {
        act.check()?;
        match act {
            Act::Record(film) => mac_screen::record(film),
            act => self.done(&Op::Act(act.clone())).map(drop),
        }
    }

    fn wifi(&self) -> Result<Option<Wifi>, Error> {
        mac_more::wifi()
    }

    fn set_wifi(&self, on: bool) -> Result<(), Error> {
        mac_more::set_wifi(on)
    }

    fn bluetooth(&self) -> Result<Bluetooth, Error> {
        mac_more::bluetooth()
    }

    fn set_brightness(&self, level: u8) -> Result<(), Error> {
        mac_more::set_brightness(level)
    }

    fn keep_awake(&self, minutes: Option<u32>) -> Result<(), Error> {
        mac_more::keep_awake(minutes)
    }

    fn open_pane(&self, pane: Pane) -> Result<(), Error> {
        mac_more::open_pane(pane)
    }

    fn outputs(&self) -> Result<Choices, Error> {
        #[cfg(target_os = "macos")]
        {
            super::mac_audio::outputs()
        }
        #[cfg(not(target_os = "macos"))]
        {
            super::no_way("listing the sound outputs")
        }
    }

    fn set_output(&self, id: &str) -> Result<(), Error> {
        #[cfg(target_os = "macos")]
        {
            super::mac_audio::set_output(id)
        }
        #[cfg(not(target_os = "macos"))]
        {
            super::no_way(&format!("choosing the sound output {id}"))
        }
    }

    fn microphones(&self) -> Result<Choices, Error> {
        #[cfg(target_os = "macos")]
        {
            super::mac_audio::microphones()
        }
        #[cfg(not(target_os = "macos"))]
        {
            super::no_way("listing the microphones")
        }
    }

    fn set_microphone(&self, id: &str) -> Result<(), Error> {
        #[cfg(target_os = "macos")]
        {
            super::mac_audio::set_microphone(id)
        }
        #[cfg(not(target_os = "macos"))]
        {
            super::no_way(&format!("choosing the microphone {id}"))
        }
    }

    fn input_volume(&self) -> Result<u8, Error> {
        mac_mic::input_volume()
    }

    fn set_input_volume(&self, level: u8) -> Result<(), Error> {
        mac_mic::set_input_volume(level)
    }

    fn input_sources(&self) -> Result<Choices, Error> {
        mac_keys::input_sources()
    }

    fn set_input_source(&self, id: &str) -> Result<(), Error> {
        mac_keys::set_input_source(id)
    }

    fn media(&self, key: Media) -> Result<(), Error> {
        mac_keys::media(key)
    }

    fn machine(&self) -> Result<Machine, Error> {
        #[cfg(target_os = "macos")]
        {
            super::machine_mac::machine()
        }
        #[cfg(not(target_os = "macos"))]
        {
            super::machine::untold("what this computer is")
        }
    }

    fn load(&self) -> Result<Load, Error> {
        #[cfg(target_os = "macos")]
        {
            super::machine_mac::load()
        }
        #[cfg(not(target_os = "macos"))]
        {
            super::machine::untold("how this computer is doing")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::Shot;

    #[test]
    fn every_command_is_a_fixed_program_by_its_full_path() {
        let ops = [
            Op::ReadSound,
            Op::SetVolume(200),
            Op::SetMuted(true),
            Op::ReadAppearance,
            Op::SetAppearance(Appearance::Dark),
            Op::ReadPower,
            Op::Act(Act::Lock),
            Op::Act(Act::Restart),
            Op::Act(Act::Screenshot(Shot::File("/tmp/a b.png".into()))),
        ];
        for op in ops {
            let (program, args) = command(&op);
            assert!(program.starts_with("/usr/"), "{program}");
            assert!(!args.is_empty());
        }
        let (_, args) = command(&Op::SetVolume(200));
        assert_eq!(args[1], "set volume output volume 100");
        let (_, args) = command(&Op::Act(Act::Screenshot(Shot::File("/tmp/a b.png".into()))));
        assert_eq!(args.last().map(String::as_str), Some("/tmp/a b.png"));
    }

    #[test]
    fn sound_and_power_read_as_the_tools_print_them() {
        let sound = "output volume:30, input volume:75, alert volume:100, output muted:false\n";
        assert_eq!(
            parse_sound(sound),
            Ok(Sound {
                volume: 30,
                muted: false
            })
        );
        let missing = "output volume:missing value, input volume:missing value, alert volume:100, output muted:missing value";
        assert_eq!(
            parse_sound(missing).map_err(|e| e.code),
            Err(ErrorCode::Unsupported)
        );

        let on_battery = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=4653155)\t87%; discharging; 5:21 remaining present: true\n";
        assert_eq!(
            parse_power(on_battery),
            Power {
                battery: true,
                charge: Some(87),
                charging: Some(false),
                minutes_left: Some(321),
            }
        );
        let charging = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t56%; charging; (no estimate) present: true\n";
        let power = parse_power(charging);
        assert_eq!(
            (power.battery, power.charging, power.minutes_left),
            (false, Some(true), None)
        );
        let charged = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t100%; charged; 0:00 remaining present: true\n";
        assert_eq!(parse_power(charged).minutes_left, None);
        assert_eq!(
            parse_power("Now drawing from 'AC Power'\n"),
            Power::default()
        );
    }
}
