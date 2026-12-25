//! How a [`FriendMessage`] travels (ADR 0963). A message goes as a data part beside a line that says
//! the same in English, for an agent that is no Eris and for the person who reads the relay's own
//! record. The relay hands the agent that wrote only the text of an answer, so an answer carries its
//! shape in its last line, after [`MARK`]. What comes in is read into those shapes and nothing
//! else, each value held to its limits: a friend's Eris is another's program.

use desk_bridge::{
    AppSaveFile, FriendAppOpen, FriendMeetWhat, FriendMessage, FriendShareData, FriendSpan,
};
use desk_platform::MAX_RELAY_TEXT;
use desk_text::is_line;
use jiff::{Span, Timestamp};
use serde_json::{Value, json};

use crate::handle::NAME;

/// What the last line of an answer begins with, and the version of the shapes.
pub const MARK: &str = "endue-eris/1";
const VERSION: u64 = 1;
/// How far ahead a time may lie.
const AHEAD: i64 = 400;
/// How long one stretch of time may be.
const LONGEST: i64 = 24;
/// What a shared app keeps, as JSON: what one value of an app's store may be.
const DATA_MOST: usize = 64 * 1024;
/// All of an app that is sent, as JSON: a message of the relay's is 1 MB at most, and the line
/// beside it and what is around both need room.
const APP_MOST: usize = 900_000;

/// `message` as the data part of a message.
pub fn wrap_data(message: &FriendMessage) -> Value {
    json!({ "eris": VERSION, "message": message })
}

/// `message` as the text of an answer.
pub fn wrap_answer(message: &FriendMessage) -> String {
    let shape = json!(message);
    format!("{}\n\n{MARK} {shape}", plain(message))
}

/// The message in a data part, read at `now`.
pub fn read_data(data: &Value, now: Timestamp) -> Option<FriendMessage> {
    if data.get("eris")?.as_u64()? != VERSION {
        return None;
    }
    read(data.get("message")?.clone(), now)
}

/// The message in the text of an answer, read at `now`.
pub fn read_answer(text: &str, now: Timestamp) -> Option<FriendMessage> {
    if text.chars().count() > MAX_RELAY_TEXT {
        return None;
    }
    let shape = text.lines().last()?.strip_prefix(MARK)?.trim();
    read(serde_json::from_str(shape).ok()?, now)
}

fn read(shape: Value, now: Timestamp) -> Option<FriendMessage> {
    let message = serde_json::from_value(shape).ok()?;
    fits(&message, now).then_some(message)
}

/// Whether every value of `message` is within its limits.
fn fits(message: &FriendMessage, now: Timestamp) -> bool {
    use FriendMessage as M;
    match message {
        M::FriendHello(m) => is_line(&m.name, NAME),
        M::FriendMeetFree(m) => {
            number(&m.meet)
                && (10..=720).contains(&m.minutes)
                && (1..=31).contains(&m.free.len())
                && m.free.iter().all(|s| span(s, now))
        }
        M::FriendMeetTimes(m) => {
            number(&m.meet) && m.times.len() <= 31 && m.times.iter().all(|s| span(s, now))
        }
        M::FriendMeetSettle(m) => {
            number(&m.meet)
                && span(&m.time, now)
                && m.place.as_ref().is_none_or(|place| is_line(place, 60))
        }
        M::FriendMeetSaid(m) => number(&m.meet),
        M::FriendMeetKept(m) => number(&m.meet),
        M::FriendAppOpen(m) => number(&m.share) && app(m),
        M::FriendAppSaid(m) => number(&m.share),
        M::FriendAppChange(m) => {
            number(&m.share) && data(&m.data) && m.by.as_ref().is_none_or(|by| is_line(by, NAME))
        }
        M::FriendAppStop(m) => number(&m.share),
        M::FriendOk(_) => true,
    }
}

/// A page of its own folder, each file once, that says what it is.
fn app(app: &FriendAppOpen) -> bool {
    let once = |(i, file): (usize, &AppSaveFile)| {
        let mut earlier = app.files.iter().take(i);
        path(&file.path) && earlier.all(|other| other.path != file.path)
    };
    is_line(&app.name, 60)
        && app.icon.as_ref().is_none_or(|icon| word(icon))
        && [app.width, app.height]
            .iter()
            .all(|n| (240..=1600).contains(n))
        && (1..=32).contains(&app.files.len())
        && app.files.iter().enumerate().all(once)
        && app.files.iter().any(|file| file.path == "index.html")
        && data(&app.data)
        && serde_json::to_vec(app).is_ok_and(|json| json.len() <= APP_MOST)
}

fn data(data: &FriendShareData) -> bool {
    serde_json::to_vec(data).is_ok_and(|json| json.len() <= DATA_MOST)
}

/// A file inside its folder, as app.save takes one; the manifest is this desk's own to write.
fn path(path: &str) -> bool {
    let part = |part: &str| !matches!(part, "" | "." | "..");
    let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '/');
    path.len() <= 200
        && path.chars().all(plain)
        && path.split('/').all(part)
        && !path.eq_ignore_ascii_case("app.json")
}

/// The name of an icon.
fn word(word: &str) -> bool {
    let plain = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
    (1..=32).contains(&word.len()) && word.chars().all(plain)
}

/// The asking Eris's number for an appointment, or for an app.
fn number(id: &str) -> bool {
    let plain = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
    (1..=64).contains(&id.len()) && id.chars().all(plain)
}

fn span(span: &FriendSpan, now: Timestamp) -> bool {
    let (Ok(start), Ok(end)) = (
        span.start.parse::<Timestamp>(),
        span.end.parse::<Timestamp>(),
    ) else {
        return false;
    };
    let hours = |n: i64| Span::new().hours(n);
    let past = now.checked_sub(hours(24)).unwrap_or(Timestamp::MIN);
    let ahead = now.checked_add(hours(AHEAD * 24)).unwrap_or(Timestamp::MAX);
    let longest = start.checked_add(hours(LONGEST)).unwrap_or(Timestamp::MAX);
    start < end && end <= longest && start >= past && end <= ahead
}

fn what(what: FriendMeetWhat) -> &'static str {
    use FriendMeetWhat as W;
    match what {
        W::Breakfast => "breakfast",
        W::Lunch => "lunch",
        W::Coffee => "coffee",
        W::Dinner => "dinner",
        W::Drinks => "drinks",
        W::Call => "a call",
        W::Meeting => "a meeting",
        W::Other => "meeting up",
    }
}

fn times(spans: &[FriendSpan]) -> String {
    let each: Vec<String> = spans
        .iter()
        .map(|s| format!("{} to {}", s.start, s.end))
        .collect();
    each.join("; ")
}

/// `message` as a line for whoever is no Eris.
pub fn plain(message: &FriendMessage) -> String {
    use FriendMessage as M;
    match message {
        M::FriendHello(m) => format!(
            "This is {}'s Eris, the assistant of endue's desktop. May our people's assistants know \
             each other, to find times to meet?",
            m.name
        ),
        M::FriendMeetFree(m) => format!(
            "For {} of {} minutes, my person is free: {}. Which of these suit yours?",
            what(m.what),
            m.minutes,
            times(&m.free)
        ),
        M::FriendMeetTimes(m) if m.times.is_empty() => "None of these suits.".to_owned(),
        M::FriendMeetTimes(m) => format!("These suit: {}.", times(&m.times)),
        M::FriendMeetSettle(m) => {
            let place = m.place.as_ref().map(|p| format!(", {p}"));
            format!(
                "Then {}: {} to {}{}. I am asking my person now; please ask yours.",
                what(m.what),
                m.time.start,
                m.time.end,
                place.unwrap_or_default()
            )
        }
        M::FriendMeetSaid(m) if m.yes => "Yes, that suits.".to_owned(),
        M::FriendMeetSaid(_) => "No, not then.".to_owned(),
        M::FriendMeetKept(m) if m.kept => "Both said yes: it is settled.".to_owned(),
        M::FriendMeetKept(_) => "It does not take place.".to_owned(),
        M::FriendAppOpen(m) => format!(
            "My person shares an app with yours, to use together: {}. It opens in endue's desktop.",
            m.name
        ),
        M::FriendAppSaid(m) if m.yes => "Yes, it is open here.".to_owned(),
        M::FriendAppSaid(_) => "No, not now.".to_owned(),
        M::FriendAppChange(_) => "The app we share changed on this side.".to_owned(),
        M::FriendAppStop(_) => "The app is not shared any more.".to_owned(),
        M::FriendOk(_) => "Thank you.".to_owned(),
    }
}
