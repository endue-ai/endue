//! The calls into Windows for the computer itself (ADR 0492). This module is allowed `unsafe` (the
//! workspace denies it elsewhere) for the Win32 and COM calls; nothing unsafe leaves it. Core
//! Audio is reached on a thread of its own in the multithreaded apartment, and every interface is
//! let go before it leaves.
#![allow(unsafe_code)]

use std::path::PathBuf;
use std::process::Command;

use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{IMMDeviceEnumerator, MMDeviceEnumerator, eConsole, eRender};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize,
};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS, SetSuspendState};
use windows::Win32::System::Shutdown::LockWorkStation;
use windows::Win32::UI::WindowsAndMessaging::{
    HWND_BROADCAST, PostMessageW, SC_MONITORPOWER, SMTO_ABORTIFHUNG, SendMessageTimeoutW,
    WM_SETTINGCHANGE, WM_SYSCOMMAND,
};
use windows::core::w;
use windows_registry::CURRENT_USER;

use super::windows::{NO_RECORDING, NO_SCREENSHOT, PERSONALIZE, power, scalar, shutdown, volume};
use super::{
    Act, Appearance, Load, Machine, Pane, Power, Sound, System, machine_windows, no_way,
    windows_privacy,
};
use crate::{Error, ErrorCode};

/// Windows's own calls.
#[derive(Debug, Default, Clone, Copy)]
pub struct Windows;

fn failed(what: &str, error: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::IoError, format!("{what}: {error}"))
}

/// `work` on the default output's volume, on a thread of its own in the multithreaded apartment.
fn endpoint<T: Send>(
    work: impl FnOnce(&IAudioEndpointVolume) -> windows::core::Result<T> + Send,
) -> Result<T, Error> {
    std::thread::scope(|scope| {
        scope
            .spawn(|| {
                // SAFETY: the apartment is this thread's, and is left after the interfaces.
                let joined = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
                let done = (|| {
                    // SAFETY: COM is initialized on this thread; the interfaces drop in it.
                    let devices: IMMDeviceEnumerator =
                        unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)? };
                    let output = unsafe { devices.GetDefaultAudioEndpoint(eRender, eConsole)? };
                    let endpoint: IAudioEndpointVolume =
                        unsafe { output.Activate(CLSCTX_ALL, None)? };
                    work(&endpoint)
                })();
                if joined {
                    // SAFETY: paired with the successful CoInitializeEx above.
                    unsafe { CoUninitialize() };
                }
                done.map_err(|e| {
                    Error::new(
                        ErrorCode::Unsupported,
                        format!("this computer has no output whose volume Windows can set ({e})"),
                    )
                })
            })
            .join()
            .unwrap_or_else(|_| Err(failed("the volume", "the call panicked")))
    })
}

fn system_root() -> PathBuf {
    desk_env::SystemRoot
        .get()
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"))
}

impl System for Windows {
    fn sound(&self) -> Result<Sound, Error> {
        endpoint(|endpoint| {
            // SAFETY: a live interface from `endpoint`.
            let level = unsafe { endpoint.GetMasterVolumeLevelScalar()? };
            let muted = unsafe { endpoint.GetMute()? }.as_bool();
            Ok(Sound {
                volume: volume(level),
                muted,
            })
        })
    }

    fn set_volume(&self, level: u8) -> Result<(), Error> {
        // SAFETY: a live interface; no event context.
        endpoint(|endpoint| unsafe {
            endpoint.SetMasterVolumeLevelScalar(scalar(level), std::ptr::null())
        })
    }

    fn set_muted(&self, muted: bool) -> Result<(), Error> {
        // SAFETY: a live interface; no event context.
        endpoint(|endpoint| unsafe { endpoint.SetMute(muted, std::ptr::null()) })
    }

    fn appearance(&self) -> Result<Appearance, Error> {
        let light = CURRENT_USER
            .open(PERSONALIZE)
            .and_then(|key| key.get_u32("AppsUseLightTheme"))
            // Never set is Windows's light default.
            .unwrap_or(1);
        Ok(if light == 0 {
            Appearance::Dark
        } else {
            Appearance::Light
        })
    }

    fn set_appearance(&self, appearance: Appearance) -> Result<(), Error> {
        let light = u32::from(appearance == Appearance::Light);
        let key = CURRENT_USER
            .create(PERSONALIZE)
            .map_err(|e| failed("the appearance", e))?;
        for name in ["AppsUseLightTheme", "SystemUsesLightTheme"] {
            key.set_u32(name, light)
                .map_err(|e| failed("the appearance", e))?;
        }
        // Open windows repaint when they hear the theme changed. The message carries the name's
        // address, as a cast of the pointer gave it.
        let scheme = w!("ImmersiveColorSet")
            .as_ptr()
            .expose_provenance()
            .cast_signed();
        // SAFETY: a static wide string; a broadcast that gives up on a window that hangs.
        unsafe {
            SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_SETTINGCHANGE,
                WPARAM(0),
                LPARAM(scheme),
                SMTO_ABORTIFHUNG,
                1000,
                None,
            )
        };
        Ok(())
    }

    fn power(&self) -> Result<Power, Error> {
        let mut status = SYSTEM_POWER_STATUS::default();
        // SAFETY: a struct of our own for the call to fill.
        unsafe { GetSystemPowerStatus(&mut status) }.map_err(|e| failed("the power", e))?;
        Ok(power(
            status.ACLineStatus,
            status.BatteryFlag,
            status.BatteryLifePercent,
            status.BatteryLifeTime,
        ))
    }

    fn act(&self, act: &Act) -> Result<(), Error> {
        match act {
            Act::Screenshot(_) | Act::Region(..) => {
                act.check()?;
                Err(Error::new(ErrorCode::Unsupported, NO_SCREENSHOT))
            }
            Act::Record(_) => {
                act.check()?;
                Err(Error::new(ErrorCode::Unsupported, NO_RECORDING))
            }
            // SAFETY: the calls take no pointers of ours.
            Act::Lock => unsafe { LockWorkStation() }.map_err(|e| failed("lock", e)),
            Act::SleepDisplay => unsafe {
                PostMessageW(
                    Some(HWND_BROADCAST),
                    WM_SYSCOMMAND,
                    // A command of 16 bits, which every usize holds.
                    WPARAM(usize::try_from(SC_MONITORPOWER).unwrap_or(usize::MAX)),
                    LPARAM(2),
                )
            }
            .map_err(|e| failed("sleep the display", e)),
            Act::Sleep => {
                if unsafe { SetSuspendState(false, false, false) } {
                    Ok(())
                } else {
                    Err(failed("sleep", std::io::Error::last_os_error()))
                }
            }
            Act::Restart | Act::ShutDown | Act::LogOut => {
                let Some((program, args)) = shutdown(&system_root(), act) else {
                    return Err(failed("shutdown.exe", "no arguments"));
                };
                let mut cmd = Command::new(&program);
                cmd.args(args);
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x0800_0000);
                }
                let status = cmd.status().map_err(|e| failed("shutdown.exe", e))?;
                if status.success() {
                    Ok(())
                } else {
                    Err(failed("shutdown.exe", status))
                }
            }
        }
    }

    /// A permission's page (ADR 0643): its `ms-settings:` address through explorer.exe, one
    /// fixed argument and no shell; the other panes have no supported way here.
    fn open_pane(&self, pane: Pane) -> Result<(), Error> {
        let Pane::Privacy(privacy) = pane else {
            return no_way("opening this pane");
        };
        let Some(page) = windows_privacy(privacy) else {
            return no_way("this permission's page");
        };
        let program = system_root().join("explorer.exe");
        Command::new(&program)
            .arg(page)
            .spawn()
            .map(drop)
            .map_err(|e| failed("explorer.exe", e))
    }

    fn machine(&self) -> Result<Machine, Error> {
        machine_windows::machine()
    }

    fn load(&self) -> Result<Load, Error> {
        machine_windows::load()
    }
}
