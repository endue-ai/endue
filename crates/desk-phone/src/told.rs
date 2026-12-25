//! What of the page's requests the permission log is told (ADR 0645). Each request a paired phone
//! sealed is one entry. Anyone on the network can send the rest, again and again and with any text in
//! them, and the log keeps only so many entries: so their method and path are told as a short line of
//! plain characters, and [`MOST`] of them an hour, the last with [`MANY`] for a reason.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::desk::Logged;
use crate::shared::{Shared, lock};

/// The most entries an hour for requests that no paired phone sealed.
pub const MOST: u32 = 60;
/// The reason of the hour's last such entry: what comes after it in this hour is not told.
pub const MANY: &str = "many";
const HOUR: Duration = Duration::from_secs(60 * 60);
/// The longest method and path told, in characters.
const METHOD: usize = 8;
const PATH: usize = 64;

/// Whose a request is, as far as the desk can tell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Whose {
    /// A phone's: it opened with the phone's key and had not come before.
    Phones,
    /// Anyone's on the network. The phone it names proves nothing: that travels in the clear.
    Anyones,
}

/// What came of a request: served, refused for a reason, or told already (a stream, told when it
/// opens, since it may then stay open for hours).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Outcome {
    Served,
    Refused(&'static str),
    Streamed,
}

/// Tell the log what came of a request to `target`, unless it is told enough already.
pub(crate) fn tell(shared: &Shared, caller: &str, target: String, whose: Whose, came: Outcome) {
    let (allowed, mut reason) = match came {
        Outcome::Served => (true, None),
        Outcome::Refused(reason) => (false, Some(reason)),
        Outcome::Streamed => return,
    };
    if whose == Whose::Anyones {
        match shared.strangers.came(Instant::now()) {
            Room::Yes => {}
            Room::Last => reason = Some(MANY),
            Room::No => return,
        }
    }
    shared.desk.log(Logged {
        caller: caller.to_owned(),
        target,
        allowed,
        reason,
    });
}

/// Whether the hour has room for one more entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Room {
    Yes,
    /// Yes, and it is the last.
    Last,
    No,
}

/// How many entries this hour has for requests that no paired phone sealed.
#[derive(Debug, Default)]
pub struct Strangers(Mutex<Option<(Instant, u32)>>);

impl Strangers {
    /// Another such request came at `now`.
    pub fn came(&self, now: Instant) -> Room {
        let mut hour = lock(&self.0);
        let (began, told) = match *hour {
            Some((began, told)) if now.duration_since(began) < HOUR => (began, told),
            _ => (now, 0),
        };
        *hour = Some((began, told.saturating_add(1)));
        match told.saturating_add(1) {
            n if n < MOST => Room::Yes,
            MOST => Room::Last,
            _ => Room::No,
        }
    }
}

/// `<METHOD> <path>` as an entry shows it.
pub fn target(method: &str, path: &str) -> String {
    format!("{} {}", plain(method, METHOD), plain(path, PATH))
}

/// `text` within `most` characters, each a visible ASCII one, or `?` in its place.
fn plain(text: &str, most: usize) -> String {
    let seen = |c: char| if c.is_ascii_graphic() { c } else { '?' };
    let mut line: String = text.chars().take(most).map(seen).collect();
    if text.chars().nth(most).is_some() {
        line.push('…');
    }
    line
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_hour_has_only_so_many_entries_for_what_strangers_send() {
        let strangers = Strangers::default();
        let start = Instant::now();
        for n in 1..MOST {
            assert_eq!(strangers.came(start), Room::Yes, "{n}");
        }
        assert_eq!(strangers.came(start), Room::Last);
        let late = start + HOUR - Duration::from_millis(1);
        for _ in 0..1000 {
            assert_eq!(strangers.came(late), Room::No);
        }
        // The next hour begins with the first request after this one ended, not at the last.
        let next = start + HOUR;
        assert_eq!(strangers.came(next), Room::Yes);
        for _ in 2..MOST {
            assert_eq!(strangers.came(next), Room::Yes);
        }
        assert_eq!(strangers.came(next), Room::Last);
        assert_eq!(
            strangers.came(next + HOUR - Duration::from_secs(1)),
            Room::No
        );
        assert_eq!(strangers.came(next + HOUR), Room::Yes);
    }

    #[test]
    fn a_path_is_told_short_and_in_plain_characters() {
        assert_eq!(target("POST", "/api/say"), "POST /api/say");
        assert_eq!(target("GET", "/a\u{1b}[2J\u{202E}한\u{0}"), "GET /a?[2J???");
        let long = target(&"M".repeat(500), &format!("/{}", "a".repeat(16_000)));
        assert_eq!(long, format!("MMMMMMMM… /{}…", "a".repeat(63)));
        // Exactly as long as fits is told whole.
        let fits = format!("/{}", "b".repeat(63));
        assert_eq!(target("GET", &fits), format!("GET {fits}"));
    }
}
