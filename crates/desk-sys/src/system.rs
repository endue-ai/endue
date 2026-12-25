//! The computer itself (ADR 0465): sound (output volume and mute), the light or dark appearance,
//! power (the battery), and acts that happen once: sleep the displays, lock the session, sleep,
//! restart, shut down, log out, a screenshot (of all of it or a part) and a short recording. ED-05
//! (ADR 0471) adds Wi-Fi, Bluetooth, the brightness, do-not-disturb, keeping the computer awake and
//! opening a pane of the system's settings (`more`), ADR 0625 the free space on the disk (`disk`),
//! and ED-30 (ADR 0660) the sound output device, the keyboard input source and the media keys
//! (`choice`), ADR 0795 what the computer is and how it is doing (`machine`), and ADR 0931 the
//! microphone and its input volume; where the OS offers no supported way, the call is `unsupported`. Who may read or change what is decided above
//! this crate, by group; here a [`System`] only does it.
//!
//! `os()` is macOS's own tools (`mac`), Linux's (`linux`, ADR 0492) and Windows's own calls
//! (`windows`, ADR 0492), and on any other platform a system whose every call is `unsupported`.
//! What a computer cannot do is `unsupported` in words that say where the person can do it. `fake`
//! is a system in memory for tests, here and in the crates above.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::{Error, ErrorCode};

mod choice;
mod disk;
pub mod fake;
mod film;
pub mod linux;
mod linux_power;
pub mod mac;
#[cfg(target_os = "macos")]
mod mac_audio;
pub mod mac_keys;
pub mod mac_mic;
pub mod mac_more;
mod mac_screen;
pub mod machine;
pub mod machine_linux;
pub mod machine_mac;
pub mod machine_windows;
mod more;
pub mod windows;
#[cfg(windows)]
mod windows_os;

pub use choice::{Choice, Choices, Media, not_listed};
pub use disk::{Disk, disk_of, home_disk};
pub use film::{Area, Film, MAX_SECONDS};
pub(crate) use film::{check_area, check_film};
pub use linux_power::power_from;
pub use machine::{Load, Machine, Pressure};
pub use more::{
    Bluetooth, BluetoothDevice, Pane, Privacy, Wifi, mac_privacy, no_way, windows_privacy,
};

/// The highest output volume; 0 is silent.
pub const MAX_VOLUME: u8 = 100;

/// The volume nearest `percent`, a half going up: 0 below 0 and for NaN, [`MAX_VOLUME`] past it.
fn volume_near(percent: f32) -> u8 {
    let percent = percent.round();
    (0..=MAX_VOLUME)
        .rev()
        .find(|&volume| f32::from(volume) <= percent)
        .unwrap_or(0)
}

/// The output's sound.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sound {
    /// From 0 to [`MAX_VOLUME`].
    pub volume: u8,
    /// Muted keeps the volume.
    pub muted: bool,
}

/// The system's appearance.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Appearance {
    Light,
    Dark,
}

/// Where power comes from. A computer without a battery has none of the optional fields.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Power {
    /// Running on the battery now.
    pub battery: bool,
    /// The battery's charge in percent.
    pub charge: Option<u8>,
    pub charging: Option<bool>,
    /// To empty on battery, to full while charging, while the system has an estimate.
    pub minutes_left: Option<u32>,
}

/// Everything [`System`] reads, at once.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct State {
    pub sound: Sound,
    pub appearance: Appearance,
    pub power: Power,
}

/// Where a screenshot goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Shot {
    Clipboard,
    /// A new PNG file at an absolute path.
    File(PathBuf),
}

impl Shot {
    /// `clipboard`, or an absolute path; absent is the clipboard. A relative path is
    /// `invalid_params`.
    pub fn parse(to: Option<&str>) -> Result<Self, Error> {
        match to {
            None | Some("clipboard") => Ok(Self::Clipboard),
            Some(path) => {
                let shot = Self::File(PathBuf::from(path));
                check_shot(&shot)?;
                Ok(shot)
            }
        }
    }
}

/// Something done once, now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Act {
    SleepDisplay,
    /// Lock the login session, not only the display.
    Lock,
    Sleep,
    Restart,
    ShutDown,
    LogOut,
    Screenshot(Shot),
    /// A screenshot of a part of the screen (ADR 0900).
    Region(Area, Shot),
    /// A short recording of the screen; it answers once the file is written.
    Record(Film),
}

impl Act {
    /// `invalid_params` or `already_exists` for a screenshot or a recording that cannot be written,
    /// before anything happens.
    pub(crate) fn check(&self) -> Result<(), Error> {
        match self {
            Self::Screenshot(shot) => check_shot(shot),
            Self::Region(area, shot) => {
                check_area(Some(*area))?;
                check_shot(shot)
            }
            Self::Record(film) => check_film(film),
            _ => Ok(()),
        }
    }
}

/// The computer itself. A failed OS call is `io_error`; a platform without a way is `unsupported`.
pub trait System: Send + Sync {
    fn sound(&self) -> Result<Sound, Error>;
    /// Set the output volume; above [`MAX_VOLUME`] is [`MAX_VOLUME`].
    fn set_volume(&self, volume: u8) -> Result<(), Error>;
    fn set_muted(&self, muted: bool) -> Result<(), Error>;
    fn appearance(&self) -> Result<Appearance, Error>;
    fn set_appearance(&self, appearance: Appearance) -> Result<(), Error>;
    fn power(&self) -> Result<Power, Error>;
    /// Do `act`. A screenshot to a relative path is `invalid_params` and to a file that is there
    /// already `already_exists`, before anything happens: a screenshot never overwrites.
    fn act(&self, act: &Act) -> Result<(), Error>;

    /// Wi-Fi's power and network; `None` where the computer has no Wi-Fi.
    fn wifi(&self) -> Result<Option<Wifi>, Error> {
        no_way("reading Wi-Fi")
    }
    fn set_wifi(&self, _on: bool) -> Result<(), Error> {
        no_way("turning Wi-Fi on or off")
    }
    /// Bluetooth's power and the paired devices.
    fn bluetooth(&self) -> Result<Bluetooth, Error> {
        no_way("reading Bluetooth")
    }
    fn set_bluetooth(&self, _on: bool) -> Result<(), Error> {
        no_way("turning Bluetooth on or off")
    }
    /// The built-in display's brightness, 0 to 100.
    fn brightness(&self) -> Result<u8, Error> {
        no_way("reading the brightness")
    }
    fn set_brightness(&self, _level: u8) -> Result<(), Error> {
        no_way("setting the brightness")
    }
    /// Whether do-not-disturb is on.
    fn focus(&self) -> Result<bool, Error> {
        no_way("reading do-not-disturb")
    }
    fn set_focus(&self, _on: bool) -> Result<(), Error> {
        no_way("turning do-not-disturb on or off")
    }
    /// Keep the computer from sleeping for at most `minutes`, replacing a hold before; `None`
    /// releases it. A hold ends with the process that made it.
    fn keep_awake(&self, _minutes: Option<u32>) -> Result<(), Error> {
        no_way("keeping the computer awake")
    }
    fn open_pane(&self, _pane: Pane) -> Result<(), Error> {
        no_way("opening the system's settings")
    }
    /// The sound output devices and the one sound plays on now (ADR 0660).
    fn outputs(&self) -> Result<Choices, Error> {
        no_way("listing the sound outputs")
    }
    /// Play sound on the output `id` lists; another id is `not_found`.
    fn set_output(&self, _id: &str) -> Result<(), Error> {
        no_way("choosing the sound output")
    }
    /// The microphones and the one the system hears through now (ADR 0931).
    fn microphones(&self) -> Result<Choices, Error> {
        no_way("listing the microphones")
    }
    /// Hear through the microphone `id` lists; another id is `not_found`.
    fn set_microphone(&self, _id: &str) -> Result<(), Error> {
        no_way("choosing the microphone")
    }
    /// The input volume of the microphone the system hears through, 0 to 100.
    fn input_volume(&self) -> Result<u8, Error> {
        no_way("reading the microphone's input volume")
    }
    fn set_input_volume(&self, _level: u8) -> Result<(), Error> {
        no_way("setting the microphone's input volume")
    }
    /// The keyboard input sources the person enabled and the one typing goes through now.
    fn input_sources(&self) -> Result<Choices, Error> {
        no_way("listing the input sources")
    }
    /// Type through the enabled input source `id`; another id is `not_found`.
    fn set_input_source(&self, _id: &str) -> Result<(), Error> {
        no_way("choosing the input source")
    }
    /// Press a media key, on whatever app is playing now.
    fn media(&self, _key: Media) -> Result<(), Error> {
        no_way("the media keys")
    }
    /// The free space on the disk that holds the home folder (ADR 0625); every OS answers it the
    /// same way.
    fn disk(&self) -> Result<Disk, Error> {
        home_disk()
    }

    /// What the computer is (ADR 0795): its OS, model, chip, cores and memory. It does not change
    /// while the desk runs, so a caller reads it once.
    fn machine(&self) -> Result<Machine, Error> {
        machine::untold("what this computer is")
    }

    /// How the computer is doing now (ADR 0795): time since start, load and memory in use.
    fn load(&self) -> Result<Load, Error> {
        machine::untold("how this computer is doing")
    }
}

/// Sound, appearance and power, read one after the other.
pub fn state(system: &dyn System) -> Result<State, Error> {
    Ok(State {
        sound: system.sound()?,
        appearance: system.appearance()?,
        power: system.power()?,
    })
}

/// This computer's system: macOS's and Linux's own tools, Windows's own calls, and `unsupported`
/// everywhere else.
pub fn os() -> Arc<dyn System> {
    #[cfg(windows)]
    {
        Arc::new(windows_os::Windows)
    }
    #[cfg(not(windows))]
    {
        if cfg!(target_os = "macos") {
            Arc::new(mac::Mac)
        } else if cfg!(target_os = "linux") {
            Arc::new(linux::Linux::new())
        } else {
            Arc::new(Unsupported)
        }
    }
}

/// The memory this computer has, in bytes: at once, where `System::machine` first asks for a name.
pub fn memory() -> Option<u64> {
    #[cfg(target_os = "macos")]
    {
        machine_mac::memory()
    }
    #[cfg(windows)]
    {
        machine_windows::memory()
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        machine_linux::memory_from(std::path::Path::new("/"))
    }
}

/// A system that has no way to do anything: every call is `unsupported`.
#[derive(Debug, Default, Clone, Copy)]
pub struct Unsupported;

fn unsupported<T>() -> Result<T, Error> {
    Err(Error::new(
        ErrorCode::Unsupported,
        "the computer's sound, appearance and power are reachable on macOS, Windows and Linux only",
    ))
}

impl System for Unsupported {
    fn sound(&self) -> Result<Sound, Error> {
        unsupported()
    }
    fn set_volume(&self, _: u8) -> Result<(), Error> {
        unsupported()
    }
    fn set_muted(&self, _: bool) -> Result<(), Error> {
        unsupported()
    }
    fn appearance(&self) -> Result<Appearance, Error> {
        unsupported()
    }
    fn set_appearance(&self, _: Appearance) -> Result<(), Error> {
        unsupported()
    }
    fn power(&self) -> Result<Power, Error> {
        unsupported()
    }
    fn act(&self, _: &Act) -> Result<(), Error> {
        unsupported()
    }
    fn disk(&self) -> Result<Disk, Error> {
        unsupported()
    }
}

/// The checks every system makes on a screenshot's target before it acts.
pub(crate) fn check_shot(shot: &Shot) -> Result<(), Error> {
    let Shot::File(path) = shot else {
        return Ok(());
    };
    if !path.is_absolute() {
        return Err(Error::new(
            ErrorCode::InvalidParams,
            format!(
                "a screenshot goes to an absolute path, not {}",
                path.display()
            ),
        ));
    }
    if Path::new(path).symlink_metadata().is_ok() {
        return Err(Error::new(
            ErrorCode::AlreadyExists,
            format!(
                "{} is there already; a screenshot never overwrites",
                path.display()
            ),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_nearest_volume_is_what_a_cast_of_the_clamped_float_gave() {
        let cast = |v: f32| v.round().clamp(0.0, f32::from(MAX_VOLUME)) as u8;
        let far = [1e30, -1e30, f32::INFINITY, f32::NEG_INFINITY, f32::NAN];
        let steps = (-50..=1500).map(|n| n as f32 / 10.0);
        for v in far.into_iter().chain(steps) {
            assert_eq!(volume_near(v), cast(v), "{v}");
        }
        assert_eq!((volume_near(f32::NAN), volume_near(250.0)), (0, MAX_VOLUME));
    }

    #[test]
    fn the_memory_alone_is_the_one_the_whole_answer_has() {
        if let Ok(machine) = os().machine() {
            assert_eq!(memory(), machine.memory);
            assert!(memory().is_some_and(|bytes| bytes > 1 << 30), "{machine:?}");
        }
    }
}
