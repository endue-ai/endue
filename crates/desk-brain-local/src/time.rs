//! RFC 3339 timestamps in milliseconds, and one in words, without a date-time dependency.

use std::time::{SystemTime, UNIX_EPOCH};

/// Milliseconds since the Unix epoch, from the system clock.
pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// Format milliseconds since the Unix epoch as `YYYY-MM-DDTHH:MM:SS.mmmZ` (civil-from-days,
/// proleptic Gregorian calendar).
pub fn rfc3339(ms: u64) -> String {
    let secs = ms / 1_000;
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rem / 3_600,
        rem % 3_600 / 60,
        rem % 60,
        ms % 1_000
    )
}

const DAYS: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

/// An RFC 3339 time as words a model does not have to work out: the day of the week, the date and the
/// time as its clock shows them, and that clock's offset (`Friday 2026-12-25 00:10, UTC+09:00`).
/// Anything else stays as it is.
pub fn said(at: &str) -> String {
    match clock(at) {
        Some((when, zone)) => format!("{when}, UTC{zone}"),
        None => at.to_owned(),
    }
}

/// The same without the offset, for a time by the person's own clock (`Friday 2026-12-25 00:10`); none
/// for what is no time.
pub fn when(at: &str) -> Option<String> {
    clock(at).map(|(when, _)| when)
}

/// The day, date and time of an RFC 3339 time, and its offset: empty for UTC.
fn clock(at: &str) -> Option<(String, &str)> {
    let (date, rest) = (at.get(..10)?, at.get(11..)?);
    let mut parts = date.split('-');
    let mut number = || parts.next()?.parse::<i64>().ok();
    let day = DAYS.get(weekday(number()?, number()?, number()?)?)?;
    let time = rest.get(..5)?;
    let whole = |t: &str| t.bytes().enumerate().all(|(n, b)| (n == 2) == (b == b':'));
    let zone = rest
        .get(8..)?
        .trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let zone = match zone {
        "Z" | "z" => "",
        offset if offset.starts_with(['+', '-']) => offset,
        _ => return None,
    };
    whole(time).then(|| (format!("{day} {date} {time}"), zone))
}

/// The day of the week of a date, from Sunday (Sakamoto's method); none for what is no date.
fn weekday(year: i64, month: i64, day: i64) -> Option<usize> {
    const SHIFT: [i64; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let shift = SHIFT.get(usize::try_from(month.checked_sub(1)?).ok()?)?;
    if !(1..=31).contains(&day) {
        return None;
    }
    let year = if month < 3 { year - 1 } else { year };
    let days = year + year.div_euclid(4) - year.div_euclid(100) + year.div_euclid(400);
    usize::try_from((days + shift + day).rem_euclid(7)).ok()
}

#[cfg(test)]
mod tests {
    use super::{rfc3339, said, when};

    #[test]
    fn a_time_is_said_with_its_day_and_offset() {
        for (at, words) in [
            (
                "2026-12-25T00:10:05.123+09:00",
                "Friday 2026-12-25 00:10, UTC+09:00",
            ),
            ("2026-12-24T15:10:05Z", "Thursday 2026-12-24 15:10, UTC"),
            (
                "2024-02-29T23:59:59.999-03:30",
                "Thursday 2024-02-29 23:59, UTC-03:30",
            ),
            (
                "2000-01-01T12:00:00.5+05:45",
                "Saturday 2000-01-01 12:00, UTC+05:45",
            ),
        ] {
            assert_eq!(said(at), words);
            assert_eq!(when(at).as_deref(), words.split_once(',').map(|w| w.0));
        }
    }

    #[test]
    fn what_is_no_time_stays_as_it_is() {
        for odd in [
            "",
            "now",
            "2026-13-01T00:00:00Z",
            "2026-12-25",
            "오늘 아침 아홉 시쯤이에요",
        ] {
            assert_eq!(said(odd), odd);
            assert_eq!(when(odd), None);
        }
    }

    #[test]
    fn formats_known_instants() {
        assert_eq!(rfc3339(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(rfc3339(951_782_400_007), "2000-02-29T00:00:00.007Z");
        assert_eq!(rfc3339(1_793_088_035_250), "2026-10-27T08:00:35.250Z");
    }
}
