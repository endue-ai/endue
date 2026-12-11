//! Routines for the book's and the core's tests (routines.rs, routines_core.rs): times by the
//! calendar in UTC, and routines to set.
#![allow(dead_code)]

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::Routine;
use serde_json::{Value, json};

/// `y-m-d h:mi` UTC.
pub fn utc(y: i64, m: i64, d: i64, h: u64, mi: u64) -> SystemTime {
    // Days from civil (proleptic Gregorian).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = (era * 146_097 + doe - 719_468) as u64;
    UNIX_EPOCH + Duration::from_secs(days * 86_400 + h * 3_600 + mi * 60)
}

pub fn minutes(n: u64) -> Duration {
    Duration::from_secs(n * 60)
}

/// A routine from JSON, `extra` over a weekday 09:00 Asia/Seoul one that may read mail.
pub fn routine(id: &str, extra: Value) -> Routine {
    let mut base = json!({
        "id": id, "name": format!("Routine {id}"),
        "when": { "at": ["09:00"], "days": ["mon", "tue", "wed", "thu", "fri"], "zone": "Asia/Seoul" },
        "line": "Tell me what is on today.",
        "allow": ["example.mail.*"],
        "output": "notice", "missed": "once", "enabled": true,
    });
    for (key, value) in extra.as_object().unwrap() {
        base[key] = value.clone();
    }
    serde_json::from_value(base).unwrap()
}

/// Every `n` minutes.
pub fn every(id: &str, n: u64, extra: Value) -> Routine {
    let mut extra = extra;
    extra["when"] = json!({ "every": n });
    routine(id, extra)
}
