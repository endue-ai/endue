//! The limit records each program writes, as its own documentation states them (ADR 0536):
//!
//! Codex writes `rate_limits` beside each `token_count` in its session files: `primary` and
//! `secondary` windows of `used_percent` (which may pass 100), `window_minutes` and `resets_at`
//! (seconds; older versions wrote `resets_in_seconds`), a `limit_id` (`codex` for the main one)
//! with an optional `limit_name`, `credits` (`has_credits`, `unlimited`, `balance`) and
//! `plan_type`.
//!
//! Claude Code hands its status command a payload whose `rate_limits` holds `five_hour` and
//! `seven_day` windows (and `spend_limit` behind a gateway), each `used_percentage` (0 to 100,
//! a spend limit past it) and `resets_at` (seconds). The reporter keeps that object alone in its
//! report file, whose modification time is when it was stated.

use std::fs;
use std::io::Read;
use std::path::Path;

use serde_json::Value;

use super::book::{Credits, Reading};
use crate::local_agents::usage::UsageProbe;

/// The largest report file read.
const REPORT_MAX: u64 = 64 * 1024;

fn percent(value: &Value) -> Option<f64> {
    value.as_f64().map(|p| p.clamp(0.0, 100.0))
}

/// What a window of `minutes` is called when its program gives it no name.
fn named(minutes: Option<u64>) -> String {
    match minutes {
        Some(300) => "5-hour limit".to_owned(),
        Some(10_080) => "Weekly limit".to_owned(),
        Some(m) if m % 1440 == 0 => format!("{}-day limit", m / 1440),
        Some(m) if m % 60 == 0 => format!("{}-hour limit", m / 60),
        Some(m) => format!("{m}-minute limit"),
        None => "Limit".to_owned(),
    }
}

/// Codex's `rate_limits` stated at `at`: its windows and its credits.
pub(crate) fn codex(limits: &Value, at: i64) -> (Vec<Reading>, Option<Credits>) {
    let mut readings = Vec::new();
    if !limits.is_object() {
        return (readings, None);
    }
    let id = limits["limit_id"].as_str().filter(|s| !s.is_empty());
    let name = limits["limit_name"].as_str().filter(|s| !s.is_empty());
    for key in ["primary", "secondary"] {
        let window = &limits[key];
        let Some(used) = percent(&window["used_percent"]) else {
            continue;
        };
        let minutes = window["window_minutes"].as_u64().filter(|m| *m > 0);
        let resets = window["resets_at"].as_i64().or_else(|| {
            window["resets_in_seconds"]
                .as_i64()
                .map(|s| at.saturating_add(s))
        });
        let (id, label) = match (id, name) {
            (None | Some("codex"), _) => (key.to_owned(), named(minutes)),
            (Some(id), name) => (
                format!("{id}.{key}"),
                format!("{} ({})", name.unwrap_or(id), named(minutes)),
            ),
        };
        readings.push(Reading {
            id: crate::local_agents::clip(&id, 64).0,
            label: crate::local_agents::clip(&label, 128).0,
            used,
            minutes,
            resets,
            at,
        });
    }
    let credits = limits
        .get("credits")
        .filter(|c| c.is_object())
        .map(|c| Credits {
            balance: c["balance"]
                .as_str()
                .filter(|b| !b.is_empty())
                .map(|b| crate::local_agents::clip(b, 64).0),
            unlimited: c["unlimited"].as_bool(),
            at,
        });
    (readings, credits)
}

/// Claude Code's `rate_limits` as its status command was handed them, stated at `at`.
pub(crate) fn claude(limits: &Value, at: i64) -> Vec<Reading> {
    let windows = [
        ("five_hour", "5-hour limit", Some(300)),
        ("seven_day", "Weekly limit", Some(10_080)),
        ("spend_limit", "Spend limit", None),
    ];
    windows
        .into_iter()
        .filter_map(|(id, label, minutes)| {
            let window = limits.get(id).filter(|w| w.is_object())?;
            Some(Reading {
                id: id.to_owned(),
                label: label.to_owned(),
                used: percent(&window["used_percentage"])?,
                minutes,
                resets: window["resets_at"].as_i64(),
                at,
            })
        })
        .collect()
}

/// A report file's identity: its length and modification time (nanoseconds).
pub(crate) type Stamp = (u64, u128);

/// The report at `path` when its stamp is not `known`: the stamp and its readings. None when it is
/// not there, unchanged, too large or not a report.
pub(crate) fn report(
    path: &Path,
    known: Option<Stamp>,
    probe: &UsageProbe,
) -> Option<(Stamp, Vec<Reading>)> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    let since = modified.duration_since(std::time::UNIX_EPOCH).ok()?;
    let stamp = (meta.len(), since.as_nanos());
    if known == Some(stamp) || meta.len() > REPORT_MAX || !meta.is_file() {
        return None;
    }
    probe.opened(path);
    let mut text = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(REPORT_MAX)
        .read_to_end(&mut text)
        .ok()?;
    let value: Value = serde_json::from_slice(&text).ok()?;
    let at = i64::try_from(since.as_secs()).ok()?;
    Some((stamp, claude(&value["rate_limits"], at)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn codex_windows_are_named_by_their_length_and_clamped() {
        let limits = json!({ "limit_id": "codex",
            "primary": { "used_percent": 104.0, "window_minutes": 300, "resets_at": 5000 },
            "secondary": { "used_percent": 3.5, "window_minutes": 10080, "resets_in_seconds": 60 },
            "credits": { "has_credits": true, "unlimited": false, "balance": "12" } });
        let (readings, credits) = codex(&limits, 1000);
        assert_eq!(readings[0].used, 100.0);
        assert_eq!(readings[0].label, "5-hour limit");
        assert_eq!(readings[1].resets, Some(1060));
        assert_eq!(readings[1].label, "Weekly limit");
        assert_eq!(credits.unwrap().balance.as_deref(), Some("12"));
        let other = json!({ "limit_id": "codex_mini", "limit_name": "Mini",
            "primary": { "used_percent": 1.0, "window_minutes": 60 } });
        assert_eq!(codex(&other, 1).0[0].id, "codex_mini.primary");
        assert_eq!(codex(&other, 1).0[0].label, "Mini (1-hour limit)");
    }
}
