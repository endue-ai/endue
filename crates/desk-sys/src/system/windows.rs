//! Windows's half of the computer itself (ADR 0492), the parts every platform tests: restart, shut
//! down and log out are `shutdown.exe` by its full path with fixed arguments; the power status and
//! the volume read as the bridge has them. The calls into Windows are `windows_os`, built on
//! Windows only: Core Audio's `IAudioEndpointVolume` for the sound, the Personalize key for the
//! appearance, `GetSystemPowerStatus`, `LockWorkStation`, `SetSuspendState` and the monitor's
//! power message.

use std::path::{Path, PathBuf};

use super::{Act, MAX_VOLUME, Power, volume_near};

/// Where Windows keeps the theme the person chose: `AppsUseLightTheme` and
/// `SystemUsesLightTheme`, 1 for light and 0 for dark.
pub const PERSONALIZE: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";

/// What a screenshot answers on Windows.
pub const NO_SCREENSHOT: &str =
    "endue cannot take a screenshot on Windows yet; press Windows+Shift+S to take one";

/// What a recording answers on Windows.
pub const NO_RECORDING: &str =
    "endue cannot record the screen on Windows yet; press Windows+Alt+R to record a window";

/// `shutdown.exe` under `system_root` with its arguments for `act`; none for the other acts.
pub fn shutdown(system_root: &Path, act: &Act) -> Option<(PathBuf, Vec<&'static str>)> {
    let args: &[&str] = match act {
        Act::Restart => &["/r", "/t", "0"],
        Act::ShutDown => &["/s", "/t", "0"],
        Act::LogOut => &["/l"],
        _ => return None,
    };
    let program = system_root.join("System32").join("shutdown.exe");
    Some((program, args.to_vec()))
}

/// Core Audio's master volume, 0.0 to 1.0, for a volume from 0 to [`MAX_VOLUME`].
pub fn scalar(volume: u8) -> f32 {
    f32::from(volume.min(MAX_VOLUME)) / f32::from(MAX_VOLUME)
}

/// A volume from 0 to [`MAX_VOLUME`] for Core Audio's master volume.
pub fn volume(scalar: f32) -> u8 {
    volume_near(scalar.clamp(0.0, 1.0) * f32::from(MAX_VOLUME))
}

/// `SYSTEM_POWER_STATUS`: `ac_line` 0 off, 1 on, 255 unknown; `flag` 8 charging, 128 no battery,
/// 255 unknown; `percent` 255 unknown; `seconds` left on battery, `u32::MAX` unknown.
pub fn power(ac_line: u8, flag: u8, percent: u8, seconds: u32) -> Power {
    let has_battery = flag != 128 && flag != 255;
    if !has_battery {
        return Power::default();
    }
    let battery = ac_line == 0;
    Power {
        battery,
        charge: (percent <= 100).then_some(percent),
        charging: Some(flag & 8 != 0),
        minutes_left: (battery && seconds != u32::MAX).then_some(seconds / 60),
    }
}
