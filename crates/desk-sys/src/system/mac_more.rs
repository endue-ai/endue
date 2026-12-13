//! macOS's own tools for what ED-05 adds (ADR 0471), as `mac` runs the rest: a fixed program by its
//! full path with fixed arguments and no shell. The only values that reach a command are a network
//! device's name as `networksetup` listed it (letters and digits), on or off, a number of key presses,
//! the desk's process id and a number of seconds. Bluetooth's power and do-not-disturb have no
//! supported tool, so they stay `unsupported` and the pane is the way; the brightness is set with the
//! brightness keys, in the system's 16 steps, and cannot be read.

use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use super::{Bluetooth, BluetoothDevice, Pane, Wifi};
use crate::{Error, ErrorCode};

const NETWORKSETUP: &str = "/usr/sbin/networksetup";
const SYSTEM_PROFILER: &str = "/usr/sbin/system_profiler";
const OSASCRIPT: &str = "/usr/bin/osascript";
const CAFFEINATE: &str = "/usr/bin/caffeinate";
const OPEN: &str = "/usr/bin/open";

/// The brightness keys' steps from dark to full.
pub const BRIGHTNESS_STEPS: u32 = 16;

/// What a command is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Op {
    ListPorts,
    WifiPower(String),
    WifiNetwork(String),
    SetWifi(String, bool),
    ReadBluetooth,
    SetBrightness(u8),
    /// Keep awake while the process `pid` lives, for at most `seconds`.
    Awake {
        pid: u32,
        seconds: u32,
    },
    OpenPane(Pane),
}

/// The program and its arguments for `op`.
pub fn command(op: &Op) -> (&'static str, Vec<String>) {
    let args = |list: &[&str]| list.iter().map(|a| (*a).to_owned()).collect::<Vec<_>>();
    match op {
        Op::ListPorts => (NETWORKSETUP, args(&["-listallhardwareports"])),
        Op::WifiPower(device) => (NETWORKSETUP, args(&["-getairportpower", device])),
        Op::WifiNetwork(device) => (NETWORKSETUP, args(&["-getairportnetwork", device])),
        Op::SetWifi(device, on) => (
            NETWORKSETUP,
            args(&["-setairportpower", device, if *on { "on" } else { "off" }]),
        ),
        Op::ReadBluetooth => (SYSTEM_PROFILER, args(&["SPBluetoothDataType", "-json"])),
        Op::SetBrightness(level) => {
            let up = (u32::from((*level).min(100)) * BRIGHTNESS_STEPS + 50) / 100;
            let script = format!(
                "tell application \"System Events\"\nrepeat {BRIGHTNESS_STEPS} times\nkey code 145\nend repeat\nrepeat {up} times\nkey code 144\nend repeat\nend tell"
            );
            (OSASCRIPT, vec!["-e".to_owned(), script])
        }
        Op::Awake { pid, seconds } => (
            CAFFEINATE,
            args(&["-i", "-w", &pid.to_string(), "-t", &seconds.to_string()]),
        ),
        Op::OpenPane(pane) => (
            OPEN,
            vec![format!("x-apple.systempreferences:{}", pane_id(*pane))],
        ),
    }
}

/// The settings extension of each pane.
fn pane_id(pane: Pane) -> &'static str {
    match pane {
        Pane::Wifi => "com.apple.wifi-settings-extension",
        Pane::Bluetooth => "com.apple.BluetoothSettings",
        Pane::Displays => "com.apple.Displays-Settings.extension",
        Pane::Focus => "com.apple.Focus-Settings.extension",
        Pane::Sound => "com.apple.Sound-Settings.extension",
        Pane::Keyboard => "com.apple.Keyboard-Settings.extension",
        Pane::Battery => "com.apple.Battery-Settings.extension",
        Pane::Privacy(privacy) => super::more::mac_privacy(privacy),
    }
}

/// `networksetup -listallhardwareports`: the device of the `Wi-Fi` port (`AirPort` before macOS 10.7),
/// when it is a plain name.
pub fn parse_wifi_device(text: &str) -> Option<String> {
    let mut lines = text.lines().map(str::trim);
    while let Some(line) = lines.next() {
        let port = line.strip_prefix("Hardware Port:").map(str::trim);
        if !matches!(port, Some("Wi-Fi" | "AirPort")) {
            continue;
        }
        let device = lines.next()?.strip_prefix("Device:")?.trim();
        let plain = !device.is_empty() && device.chars().all(|c| c.is_ascii_alphanumeric());
        return plain.then(|| device.to_owned());
    }
    None
}

/// `Wi-Fi Power (en0): On`.
pub fn parse_wifi_power(text: &str) -> Option<bool> {
    match text.trim().rsplit(':').next()?.trim() {
        "On" => Some(true),
        "Off" => Some(false),
        _ => None,
    }
}

/// `Current Wi-Fi Network: Home`; anything else (not associated, or hidden) is none.
pub fn parse_wifi_network(text: &str) -> Option<String> {
    let name = text.trim().strip_prefix("Current Wi-Fi Network:")?.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

/// `system_profiler SPBluetoothDataType -json`: the controller's state and the devices it lists as
/// connected and not connected, each an object keyed by the device's name.
pub fn parse_bluetooth(text: &str) -> Result<Bluetooth, Error> {
    let bad = || Error::new(ErrorCode::IoError, "system_profiler printed no Bluetooth");
    let json: serde_json::Value = serde_json::from_str(text).map_err(|_| bad())?;
    let first = json
        .get("SPBluetoothDataType")
        .and_then(|v| v.get(0))
        .ok_or_else(bad)?;
    let controller = first.get("controller_properties");
    let state = |key| controller.and_then(|c| c.get(key)).and_then(|v| v.as_str());
    let on = [state("controller_state"), state("controller_power")]
        .into_iter()
        .flatten()
        .any(|s| s == "attrib_on");
    let mut devices = Vec::new();
    for (key, connected) in [("device_connected", true), ("device_not_connected", false)] {
        let listed = first.get(key).and_then(|v| v.as_array());
        for entry in listed.into_iter().flatten() {
            let names = entry.as_object().into_iter().flat_map(|o| o.keys());
            devices.extend(names.map(|name| BluetoothDevice {
                name: name.clone(),
                connected,
            }));
        }
    }
    Ok(Bluetooth { on, devices })
}

/// Run `op` and answer what it printed; a failure is `io_error` with what it said.
fn done(op: &Op) -> Result<String, Error> {
    let (program, args) = command(op);
    let output = Command::new(program)
        .args(&args)
        .output()
        .map_err(|e| Error::new(ErrorCode::IoError, format!("{program}: {e}")))?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    let said = String::from_utf8_lossy(&output.stderr).trim().to_owned();
    Err(Error::new(ErrorCode::IoError, format!("{program}: {said}")))
}

fn wifi_device() -> Result<Option<String>, Error> {
    Ok(parse_wifi_device(&done(&Op::ListPorts)?))
}

pub(crate) fn wifi() -> Result<Option<Wifi>, Error> {
    let Some(device) = wifi_device()? else {
        return Ok(None);
    };
    let power = done(&Op::WifiPower(device.clone()))?;
    let on = parse_wifi_power(&power)
        .ok_or_else(|| Error::new(ErrorCode::IoError, format!("networksetup: {power}")))?;
    // The name is read on its own: macOS 15 and later may keep it from the caller.
    let network = on
        .then(|| done(&Op::WifiNetwork(device)).ok())
        .flatten()
        .and_then(|text| parse_wifi_network(&text));
    Ok(Some(Wifi { on, network }))
}

pub(crate) fn set_wifi(on: bool) -> Result<(), Error> {
    let device = wifi_device()?
        .ok_or_else(|| Error::new(ErrorCode::Unsupported, "this computer has no Wi-Fi"))?;
    done(&Op::SetWifi(device, on)).map(drop)
}

pub(crate) fn bluetooth() -> Result<Bluetooth, Error> {
    parse_bluetooth(&done(&Op::ReadBluetooth)?)
}

pub(crate) fn set_brightness(level: u8) -> Result<(), Error> {
    done(&Op::SetBrightness(level)).map(drop)
}

pub(crate) fn open_pane(pane: Pane) -> Result<(), Error> {
    done(&Op::OpenPane(pane)).map(drop)
}

/// The caffeinate holding the computer awake, while one does.
static AWAKE: Mutex<Option<Child>> = Mutex::new(None);

pub(crate) fn keep_awake(minutes: Option<u32>) -> Result<(), Error> {
    let mut held = AWAKE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(mut child) = held.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    let Some(minutes) = minutes else {
        return Ok(());
    };
    let op = Op::Awake {
        pid: std::process::id(),
        seconds: minutes.saturating_mul(60),
    };
    let (program, args) = command(&op);
    let child = Command::new(program)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| Error::new(ErrorCode::IoError, format!("{program}: {e}")))?;
    *held = Some(child);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_command_is_a_fixed_program_by_its_full_path() {
        let ops = [
            Op::ListPorts,
            Op::WifiPower("en0".into()),
            Op::SetWifi("en0".into(), false),
            Op::ReadBluetooth,
            Op::SetBrightness(40),
            Op::Awake {
                pid: 7,
                seconds: 60,
            },
            Op::OpenPane(Pane::Focus),
        ];
        for op in ops {
            let (program, args) = command(&op);
            assert!(program.starts_with("/usr/"), "{program}");
            assert!(!args.is_empty());
        }
        let (_, args) = command(&Op::SetWifi("en0".into(), false));
        assert_eq!(args, ["-setairportpower", "en0", "off"]);
        let (_, args) = command(&Op::SetBrightness(50));
        assert!(args[1].contains("repeat 16 times") && args[1].contains("repeat 8 times"));
        let (_, args) = command(&Op::Awake {
            pid: 7,
            seconds: 3600,
        });
        assert_eq!(args, ["-i", "-w", "7", "-t", "3600"]);
        let (_, args) = command(&Op::OpenPane(Pane::Bluetooth));
        assert_eq!(
            args,
            ["x-apple.systempreferences:com.apple.BluetoothSettings"]
        );
        let (_, args) = command(&Op::OpenPane(Pane::Privacy(super::super::Privacy::Camera)));
        assert_eq!(
            args,
            ["x-apple.systempreferences:com.apple.preference.security?Privacy_Camera"]
        );
    }

    #[test]
    fn networksetup_reads_as_it_prints() {
        let ports = "\nHardware Port: Ethernet\nDevice: en1\nEthernet Address: a\n\nHardware Port: Wi-Fi\nDevice: en0\nEthernet Address: b\n";
        assert_eq!(parse_wifi_device(ports).as_deref(), Some("en0"));
        assert_eq!(
            parse_wifi_device("Hardware Port: Wi-Fi\nDevice: en0; rm\n"),
            None
        );
        assert_eq!(
            parse_wifi_device("Hardware Port: Ethernet\nDevice: en1\n"),
            None
        );
        assert_eq!(parse_wifi_power("Wi-Fi Power (en0): On\n"), Some(true));
        assert_eq!(parse_wifi_power("Wi-Fi Power (en0): Off"), Some(false));
        assert_eq!(
            parse_wifi_network("Current Wi-Fi Network: Home 5G\n").as_deref(),
            Some("Home 5G")
        );
        let none = "You are not associated with an AirPort network.\n";
        assert_eq!(parse_wifi_network(none), None);
    }

    #[test]
    fn bluetooth_reads_system_profilers_json() {
        let json = r#"{"SPBluetoothDataType":[{"controller_properties":{"controller_state":"attrib_on"},
          "device_connected":[{"AirPods Pro":{"device_address":"x"}}],
          "device_not_connected":[{"Magic Keyboard":{}},{"Old Mouse":{}}]}]}"#;
        let read = parse_bluetooth(json).unwrap();
        assert!(read.on);
        let names: Vec<(&str, bool)> = read
            .devices
            .iter()
            .map(|d| (d.name.as_str(), d.connected))
            .collect();
        assert_eq!(
            names,
            [
                ("AirPods Pro", true),
                ("Magic Keyboard", false),
                ("Old Mouse", false)
            ]
        );
        let off = r#"{"SPBluetoothDataType":[{"controller_properties":{"controller_state":"attrib_off"}}]}"#;
        assert_eq!(
            parse_bluetooth(off).unwrap(),
            Bluetooth {
                on: false,
                devices: vec![]
            }
        );
        assert_eq!(
            parse_bluetooth("nope").map_err(|e| e.code),
            Err(ErrorCode::IoError)
        );
    }
}
