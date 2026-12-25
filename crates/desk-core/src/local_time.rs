//! The computer's own clock for what Eris reads (ADR 0975): a time in the computer's time zone with its
//! offset, so "today" and "tomorrow" are the person's, not UTC's, and the zone's name. The rest of
//! the desk keeps its times in UTC (`time`).

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use jiff::Timestamp;
use jiff::tz::TimeZone;

use crate::time::{parse_rfc3339, rfc3339_millis};

/// `time` where this computer is, as RFC 3339 with its offset (`2026-12-25T00:10:05.123+09:00`).
pub(crate) fn here(time: SystemTime) -> String {
    written(time, TimeZone::system())
}

/// An RFC 3339 time the desk kept, as this computer's clock showed it; anything else as it is.
pub(crate) fn kept_here(at: &str) -> String {
    let seconds = parse_rfc3339(at).and_then(|s| u64::try_from(s).ok());
    seconds.map_or_else(
        || at.to_owned(),
        |s| here(UNIX_EPOCH + Duration::from_secs(s)),
    )
}

/// The name of this computer's time zone (`Asia/Seoul`), when it has one.
pub(crate) fn zone() -> Option<String> {
    TimeZone::system().iana_name().map(str::to_owned)
}

fn written(time: SystemTime, zone: TimeZone) -> String {
    let Ok(at) = Timestamp::try_from(time) else {
        return rfc3339_millis(time);
    };
    let at = at.to_zoned_datetime(zone);
    at.strftime("%Y-%m-%dT%H:%M:%S%.3f%:z").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(millis: u64, zone: &str) -> String {
        let time = UNIX_EPOCH + Duration::from_millis(millis);
        written(time, TimeZone::get(zone).unwrap())
    }

    #[test]
    fn a_time_is_the_one_on_the_persons_clock() {
        // 2026-12-24T15:10:05.123Z: the 25th already in Seoul.
        let evening = 1_798_125_005_123;
        for (zone, says) in [
            ("Asia/Seoul", "2026-12-25T00:10:05.123+09:00"),
            ("UTC", "2026-12-24T15:10:05.123+00:00"),
            ("America/New_York", "2026-12-24T10:10:05.123-05:00"),
            ("Asia/Kathmandu", "2026-12-24T20:55:05.123+05:45"),
        ] {
            assert_eq!(at(evening, zone), says);
        }
        // Summer time, and the hour it begins (2026-03-08T07:00:00Z).
        assert_eq!(
            at(1_772_953_199_000, "America/New_York"),
            "2026-03-08T01:59:59.000-05:00"
        );
        assert_eq!(
            at(1_772_953_200_000, "America/New_York"),
            "2026-03-08T03:00:00.000-04:00"
        );
    }

    #[test]
    fn a_kept_time_is_the_same_moment_and_anything_else_is_left() {
        let kept = kept_here("2026-12-24T15:10:05.123Z");
        assert_eq!(parse_rfc3339(&kept), parse_rfc3339("2026-12-24T15:10:05Z"));
        for odd in ["", "yesterday", "1969-12-31T23:59:59Z"] {
            assert_eq!(kept_here(odd), odd);
        }
    }
}
