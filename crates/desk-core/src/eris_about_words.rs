//! The words and the answer of what Eris knows of the app and the computer (ADR 0795): one line on
//! the app and one on the computer for each turn's background, and `desk.about.read`'s answer with
//! the same facts as numbers. Memory is counted in binary gigabytes as the OS's About window shows
//! it, the disk in decimal ones as its storage page does.

use std::time::Duration;

use desk_computer::screen::Display;
use desk_sys::system::{Disk, Load, Machine, Power};
use desk_update::{State, Status};
use serde_json::{Map, Value, json};

/// The version a build has when no release named it: the workspace's.
pub(crate) const WORKSPACE: &str = "0.0.0";

/// The app as a turn tells it.
pub(crate) struct App {
    pub version: String,
    pub commit: Option<String>,
    pub update: Option<Status>,
    pub running: Duration,
}

/// How the computer is doing, as one reading.
#[derive(Debug, Clone, Default)]
pub(crate) struct Now {
    pub load: Option<Load>,
    pub power: Option<Power>,
    pub disk: Option<Disk>,
    pub displays: Vec<Display>,
    /// The time zone's name (`Asia/Seoul`).
    pub zone: Option<String>,
}

fn short(commit: &str) -> &str {
    commit.get(..7).unwrap_or(commit)
}

/// `3 days 4 h`, `2 h 5 min`, `12 min`, `under a minute`.
pub(crate) fn span(time: Duration) -> String {
    let minutes = time.as_secs() / 60;
    let (days, hours, minutes) = (minutes / 1_440, minutes / 60 % 24, minutes % 60);
    match (days, hours, minutes) {
        (0, 0, 0) => "under a minute".to_owned(),
        (0, 0, m) => format!("{m} min"),
        (0, h, m) => format!("{h} h {m} min"),
        (1, h, _) => format!("1 day {h} h"),
        (d, h, _) => format!("{d} days {h} h"),
    }
}

/// Bytes in binary gigabytes (`48 GB`, `31.2 GB`), as memory is counted.
fn memory(bytes: u64) -> String {
    gigabytes(bytes, 1u64 << 30)
}

/// Bytes in decimal gigabytes or terabytes (`412 GB`, `1.9 TB`), as disks are counted.
fn storage(bytes: u64) -> String {
    const TERA: u64 = 1_000_000_000_000;
    if bytes >= TERA {
        let tenths = bytes.saturating_add(TERA / 20) / (TERA / 10);
        return format!("{}.{} TB", tenths / 10, tenths % 10);
    }
    gigabytes(bytes, 1_000_000_000)
}

/// Bytes in `unit`s to the nearest tenth, a whole number from 100 up.
fn gigabytes(bytes: u64, unit: u64) -> String {
    let tenths = bytes.saturating_mul(10).saturating_add(unit / 2) / unit;
    if tenths >= 1_000 {
        format!("{} GB", (tenths + 5) / 10)
    } else if tenths.is_multiple_of(10) {
        format!("{} GB", tenths / 10)
    } else {
        format!("{}.{} GB", tenths / 10, tenths % 10)
    }
}

/// What the updater says of this build, in words.
fn update_words(status: &Status) -> String {
    let release = status
        .release
        .as_ref()
        .map_or("a newer build", |r| r.version.as_str());
    let channel = status.channel.name();
    let state = match status.state {
        State::Idle => "it has not looked for updates yet".to_owned(),
        State::Checking => "it is looking for a newer build now".to_owned(),
        State::UpToDate => match &status.checked_at {
            Some(at) => format!("no newer build as of {at}"),
            None => "no newer build".to_owned(),
        },
        State::Available => format!("version {release} is out and not downloaded yet"),
        State::Downloading => format!("version {release} is downloading"),
        State::Staged => {
            format!("version {release} is downloaded and installs when the person says so")
        }
        State::Applying => format!("version {release} is installing now"),
        State::Failed => match &status.reason {
            Some(why) => format!("its last update step failed: {why}"),
            None => "its last update step failed".to_owned(),
        },
    };
    format!("on the {channel} channel; {state}")
}

/// The app's line: what build she lives in, whether a newer one waits, how long it has run.
pub(crate) fn app_line(app: &App) -> String {
    let built = if app.version == WORKSPACE {
        match app.commit.as_deref() {
            Some(commit) => format!("a development build from commit {}", short(commit)),
            None => "a development build with no release version".to_owned(),
        }
    } else {
        match app.commit.as_deref() {
            Some(commit) => format!("version {} (commit {})", app.version, short(commit)),
            None => format!("version {}", app.version),
        }
    };
    let update = match &app.update {
        Some(status) => update_words(status),
        None => "it does not update itself".to_owned(),
    };
    format!(
        "You live in endue, the desk app on this computer: {built}, {update}. This desk started \
         {} ago. When the person asks about the app or its version, answer from this line.",
        span(app.running)
    )
}

fn power_words(power: &Power) -> String {
    let Some(charge) = power.charge else {
        return "no battery, on mains power".to_owned();
    };
    let charging = power.charging == Some(true);
    let state = match (power.battery, charging) {
        (true, _) => "on battery",
        (false, true) => "charging",
        (false, false) => "on mains power, not charging",
    };
    let left = power.minutes_left.map(|m| {
        let to = if charging { "to full" } else { "left" };
        format!(", {} {to}", span(Duration::from_secs(u64::from(m) * 60)))
    });
    format!("battery {charge}%, {state}{}", left.unwrap_or_default())
}

fn display_words(display: &Display) -> String {
    let (w, h) = (display.bounds.width, display.bounds.height);
    let kind = if display.builtin {
        "built-in"
    } else {
        "external"
    };
    let main = if display.main { ", main" } else { "" };
    format!("{kind} {w:.0}×{h:.0} at {:.0}×{main}", display.scale)
}

fn machine_words(machine: &Machine) -> String {
    let model = match (&machine.model, &machine.model_id) {
        (Some(name), Some(id)) => format!("{name} ({id})"),
        (Some(name), None) | (None, Some(name)) => name.clone(),
        (None, None) => "a computer".to_owned(),
    };
    let mut parts = Vec::new();
    if let Some(chip) = &machine.chip {
        parts.push(chip.clone());
    }
    if let Some(cores) = machine.cores {
        let split = machine
            .performance_cores
            .zip(machine.efficiency_cores)
            .map(|(p, e)| format!(" ({p} performance, {e} efficiency)"));
        parts.push(format!("{cores} cores{}", split.unwrap_or_default()));
    }
    if let Some(bytes) = machine.memory {
        parts.push(format!("{} of memory", memory(bytes)));
    }
    let with = if parts.is_empty() {
        String::new()
    } else {
        format!(" with {}", parts.join(", "))
    };
    let os = [Some(machine.os.clone()), machine.version.clone()]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ");
    let build = machine.build.as_ref().map(|b| format!(" (build {b})"));
    format!(
        "{model}{with}, running {os}{} on {}",
        build.unwrap_or_default(),
        machine.arch
    )
}

/// The computer's line: what it is, then how it is doing as the turn starts; none when nothing
/// could be read.
pub(crate) fn computer_line(machine: Option<&Machine>, now: &Now) -> Option<String> {
    let mut state = Vec::new();
    if let Some(power) = &now.power {
        state.push(power_words(power));
    }
    if let Some(disk) = now.disk {
        state.push(format!(
            "{} free of {} on the disk",
            storage(disk.free),
            storage(disk.total)
        ));
    }
    if let Some(load) = now.load {
        if let Some(used) = load.memory_used {
            let total = machine
                .and_then(|m| m.memory)
                .map(|t| format!(" of {}", memory(t)));
            let pressure = load.pressure.map(|p| format!(", pressure {}", p.name()));
            state.push(format!(
                "memory {}{} in use{}",
                memory(used),
                total.unwrap_or_default(),
                pressure.unwrap_or_default()
            ));
        }
        if let Some(average) = load.load {
            state.push(format!("load {average:.2} over the last minute"));
        }
        if let Some(up) = load.up {
            state.push(format!(
                "on for {} since it started",
                span(Duration::from_secs(up))
            ));
        }
    }
    if !now.displays.is_empty() {
        let shown: Vec<String> = now.displays.iter().map(display_words).collect();
        state.push(format!("displays: {}", shown.join("; ")));
    }
    if let Some(zone) = &now.zone {
        state.push(format!("time zone {zone}"));
    }
    if machine.is_none() && state.is_empty() {
        return None;
    }
    let what = machine.map_or_else(
        || "This computer".to_owned(),
        |m| format!("This computer is a {}", machine_words(m)),
    );
    let now_words = if state.is_empty() {
        String::new()
    } else {
        format!(" As this turn starts: {}.", state.join("; "))
    };
    Some(format!(
        "{what}.{now_words} For fresher or more detail (Wi-Fi, each display), call desk.about.read."
    ))
}

/// `desk.about.read`'s answer: the same facts as numbers, and the two lines.
pub(crate) fn answer(
    app: &App,
    started: &str,
    machine: Option<&Machine>,
    now: &Now,
    wifi: Option<Value>,
) -> Value {
    let mut out_app = json!({
        "name": "endue",
        "version": app.version,
        "build": if app.version == WORKSPACE { "development" } else { "release" },
        "startedAt": started,
        "runningSeconds": app.running.as_secs(),
    });
    if let Some(commit) = &app.commit {
        out_app["commit"] = json!(commit);
    }
    if let Some(status) = &app.update {
        let mut update = json!({ "channel": status.channel.name(), "state": status.state.name() });
        put(
            &mut update,
            "checkedAt",
            status.checked_at.as_ref().map(|t| json!(t)),
        );
        put(
            &mut update,
            "release",
            status
                .release
                .as_ref()
                .map(|r| json!({ "version": r.version, "date": r.date })),
        );
        put(
            &mut update,
            "reason",
            status.reason.as_ref().map(|t| json!(t)),
        );
        out_app["update"] = update;
    }
    let mut computer = Map::new();
    if let Some(m) = machine {
        let fields = [
            ("os", Some(json!(m.os))),
            ("version", m.version.as_ref().map(|v| json!(v))),
            ("build", m.build.as_ref().map(|v| json!(v))),
            ("arch", Some(json!(m.arch))),
            ("model", m.model.as_ref().map(|v| json!(v))),
            ("modelId", m.model_id.as_ref().map(|v| json!(v))),
            ("chip", m.chip.as_ref().map(|v| json!(v))),
            ("cores", m.cores.map(|v| json!(v))),
            ("performanceCores", m.performance_cores.map(|v| json!(v))),
            ("efficiencyCores", m.efficiency_cores.map(|v| json!(v))),
        ];
        computer.extend(
            fields
                .into_iter()
                .filter_map(|(k, v)| Some((k.to_owned(), v?))),
        );
    }
    let load = now.load.unwrap_or_default();
    let mut memory = Map::new();
    if let Some(total) = machine.and_then(|m| m.memory) {
        memory.insert("total".to_owned(), json!(total));
    }
    if let Some(used) = load.memory_used {
        memory.insert("used".to_owned(), json!(used));
    }
    if let Some(pressure) = load.pressure {
        memory.insert("pressure".to_owned(), json!(pressure.name()));
    }
    if !memory.is_empty() {
        computer.insert("memory".to_owned(), Value::Object(memory));
    }
    let more = [
        ("upSeconds", load.up.map(|v| json!(v))),
        ("load", load.load.map(|v| json!(v))),
        ("power", now.power.map(power_answer)),
        (
            "disk",
            now.disk
                .map(|d| json!({ "free": d.free, "total": d.total })),
        ),
        ("wifi", wifi),
        ("timeZone", now.zone.as_ref().map(|zone| json!(zone))),
    ];
    computer.extend(
        more.into_iter()
            .filter_map(|(k, v)| Some((k.to_owned(), v?))),
    );
    if !now.displays.is_empty() {
        let displays: Vec<Value> = now
            .displays
            .iter()
            .map(|d| {
                json!({
            "width": d.bounds.width, "height": d.bounds.height, "scale": d.scale,
            "main": d.main, "builtin": d.builtin })
            })
            .collect();
        computer.insert("displays".to_owned(), json!(displays));
    }
    let lines = [Some(app_line(app)), computer_line(machine, now)];
    json!({ "app": out_app, "computer": computer, "said": lines.into_iter().flatten().collect::<Vec<_>>().join("\n") })
}

/// The power as system.state answers it: only the fields the computer has.
fn power_answer(power: Power) -> Value {
    let mut out = json!({ "battery": power.battery });
    put(&mut out, "charge", power.charge.map(|v| json!(v)));
    put(&mut out, "charging", power.charging.map(|v| json!(v)));
    put(
        &mut out,
        "minutesLeft",
        power.minutes_left.map(|v| json!(v)),
    );
    out
}

fn put(object: &mut Value, key: &str, value: Option<Value>) {
    if let (Some(value), Some(map)) = (value, object.as_object_mut()) {
        map.insert(key.to_owned(), value);
    }
}

#[cfg(test)]
#[path = "eris_about_words_tests.rs"]
mod tests;
