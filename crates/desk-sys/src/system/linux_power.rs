//! The power, as the kernel lists its supplies under `/sys/class/power_supply` (ADR 0492): a
//! `Mains` supply says whether it is plugged in, a `Battery` its charge, its status and, from its
//! energy (or charge) and power (or current), the time left.

use std::fs;
use std::path::Path;

use super::Power;

fn read(dir: &Path, name: &str) -> Option<String> {
    fs::read_to_string(dir.join(name))
        .ok()
        .map(|text| text.trim().to_owned())
}

fn number(dir: &Path, name: &str) -> Option<u64> {
    read(dir, name)?.parse().ok()
}

/// The power from the supplies under `root`. A computer without a battery has none of the
/// optional fields; one whose folder cannot be read is on mains power.
pub fn power_from(root: &Path) -> Power {
    let Ok(entries) = fs::read_dir(root) else {
        return Power::default();
    };
    let mut dirs: Vec<_> = entries.flatten().map(|entry| entry.path()).collect();
    dirs.sort();
    let mut mains = None;
    let mut battery = None;
    for dir in dirs {
        match read(&dir, "type").as_deref() {
            Some("Mains") => {
                mains = Some(mains.unwrap_or(false) || number(&dir, "online") == Some(1))
            }
            Some("Battery")
                if battery.is_none() && read(&dir, "scope").as_deref() != Some("Device") =>
            {
                battery = Some(dir);
            }
            _ => {}
        }
    }
    let Some(dir) = battery else {
        return Power::default();
    };
    let status = read(&dir, "status").unwrap_or_default();
    let charging = status == "Charging";
    let discharging = status == "Discharging";
    let on_battery = match mains {
        Some(plugged) => !plugged,
        None => discharging,
    };
    let charge = number(&dir, "capacity").map(|c| u8::try_from(c).map_or(100, |c| c.min(100)));
    Power {
        battery: on_battery,
        charge,
        charging: Some(charging),
        minutes_left: minutes_left(&dir, charging, discharging),
    }
}

/// To empty while discharging, to full while charging: in µWh over µW, or µAh over µA.
fn minutes_left(dir: &Path, charging: bool, discharging: bool) -> Option<u32> {
    let pair = |now, full, rate| Some((number(dir, now)?, number(dir, full)?, number(dir, rate)?));
    let (now, full, rate) = pair("energy_now", "energy_full", "power_now")
        .or_else(|| pair("charge_now", "charge_full", "current_now"))?;
    if rate == 0 {
        return None;
    }
    let left = if discharging {
        now
    } else if charging {
        full.saturating_sub(now)
    } else {
        return None;
    };
    u32::try_from(left * 60 / rate).ok()
}
