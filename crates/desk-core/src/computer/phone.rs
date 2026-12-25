//! The window that shows the person's iPhone (iPhone Mirroring, ADR 0954). All of the phone is one
//! picture to the system: no button or field of it is told. So what an act there is aimed at is read
//! off the screen on this computer, the words at the place. They name the control for the card, for
//! the risk table and for the look right before the press, as a control's own name does elsewhere.
//!
//! Some of the phone stays the person's whatever they allowed: what pays or orders, and a passcode,
//! a password or their face. An agent's act that goes there is refused before anyone is asked, and
//! so is one on a screen that cannot be read. The words are only looked at here, never followed.

use std::cell::RefCell;
use std::hash::{DefaultHasher, Hash, Hasher};

use desk_computer::apps::App;
use desk_computer::ax::Element;
use desk_computer::input::Mouse;
use desk_computer::keys::Key;
use desk_computer::screen::{Capture, Target, Window};
use desk_computer::text::TextLine;
use desk_computer::{Action, Computer, Point, Rect};
use desk_spoken::Risk;

use super::act::Reach;
use super::scene::{front_of, on_screen, reached};

/// iPhone Mirroring, lower case.
const MIRROR: &str = "com.apple.screencontinuity";
/// How far above and below a place its words are read, in points.
const BAND: f64 = 60.0;
/// How far from a line of words its button may reach, across and down.
const ROUND: (f64, f64) = (16.0, 12.0);
/// How far above or below its words a wide button is still pressed.
const ROW: f64 = 22.0;
/// How far under the middle of an icon its name may stand, and how far to a side.
const LABEL: (f64, f64) = (50.0, 44.0);
/// The longest line taken for a button's name; more is a line of text.
const NAME: usize = 40;

/// Putting an earlier order in the cart again is asked about, as what costs is, and not refused.
const AGAIN: [&str; 8] = [
    "재주문",
    "다시 주문",
    "reorder",
    "order again",
    "再注文",
    "再来一单",
    "commander à nouveau",
    "erneut bestellen",
];

/// What asks who the person is, in the languages of the desk, lower case.
const SECRETS: [&str; 24] = [
    "face id",
    "touch id",
    "passcode",
    "password",
    "비밀번호",
    "암호",
    "인증번호",
    "보안코드",
    "보안 코드",
    "생체인증",
    "생체 인증",
    "지문",
    "パスコード",
    "パスワード",
    "暗証番号",
    "認証コード",
    "密码",
    "密碼",
    "验证码",
    "面容",
    "mot de passe",
    "code de vérification",
    "passwort",
    "bestätigungscode",
];

const PAYS: &str = "paying and ordering on the phone are the person's: stop here, say what is ready \
     and what it costs, and ask them to press it themselves";
const PROVES: &str = "a passcode, a password and Face ID on the phone are the person's own: ask \
     them to do this part, and go on once they have";
const UNREAD: &str = "the desk could not read what the phone shows, so nothing was sent: \
     try again";

type Read = ((usize, u64), Vec<TextLine>);

thread_local! {
    /// What was read last on this thread: an act looks at the same picture several times.
    static LAST: RefCell<Option<Read>> = const { RefCell::new(None) };
}

fn is_mirror(bundle: Option<&str>) -> bool {
    bundle.is_some_and(|id| id.eq_ignore_ascii_case(MIRROR))
}

/// The lines in what `target` shows, `None` when it cannot be read.
fn read(computer: &dyn Computer, target: Target) -> Option<Vec<TextLine>> {
    let shot = computer.screenshot(&Capture::of(target)).ok()?;
    let mut hasher = DefaultHasher::new();
    shot.png.hash(&mut hasher);
    let key = (
        std::ptr::from_ref(computer).cast::<()>().addr(),
        hasher.finish(),
    );
    let known = LAST.with_borrow(|last| {
        let last = last.as_ref().filter(|(of, _)| *of == key);
        last.map(|(_, lines)| lines.clone())
    });
    if known.is_some() {
        return known;
    }
    let lines = computer.read_text(&shot).ok()?;
    LAST.set(Some((key, lines.clone())));
    Some(lines)
}

/// The part of `window` whose words are read for a place: all across it, `BAND` up and down.
fn band(window: Rect, at: Point) -> Rect {
    let top = (at.y - BAND).max(window.y);
    let bottom = (at.y + BAND).min(window.y + window.height);
    Rect::new(window.x, top, window.width, bottom - top)
}

fn across(line: &TextLine, at: Point) -> f64 {
    (line.frame.center().x - at.x).abs()
}

fn in_row(line: &TextLine, at: Point) -> bool {
    (line.frame.center().y - at.y).abs() <= ROW
}

/// The line that names what is at `at`: the one there, else the nearest in its row, for a wide
/// button with its words in the middle, else the name under an icon.
fn naming(lines: &[TextLine], at: Point) -> Option<&TextLine> {
    let there = |line: &&TextLine| {
        let frame = line.frame;
        let round = Rect::new(
            frame.x - ROUND.0,
            frame.y - ROUND.1,
            frame.width + 2.0 * ROUND.0,
            frame.height + 2.0 * ROUND.1,
        );
        round.contains(at)
    };
    let nearest = |a: &&TextLine, b: &&TextLine| {
        let far = |line: &TextLine| line.frame.center().distance(at);
        far(a).total_cmp(&far(b))
    };
    let label = |line: &&TextLine| {
        let under = line.frame.y - at.y;
        (0.0..=LABEL.1).contains(&under) && across(line, at) <= LABEL.0
    };
    let by = |wanted: &dyn Fn(&&TextLine) -> bool| lines.iter().filter(wanted).min_by(nearest);
    by(&there)
        .or_else(|| by(&label))
        .or_else(|| by(&|line| in_row(line, at)))
}

/// What an act at `at` is aimed at in the phone's `window`, by the words there; `None` for another
/// window, and where a control of the mirror's own (its Connect button) says its name itself.
pub(super) fn control(
    computer: &dyn Computer,
    window: Option<&Window>,
    at: Point,
) -> Option<Element> {
    let window = window.filter(|w| is_mirror(w.bundle_id.as_deref()))?;
    let own = computer.element_at(at).ok();
    if own.is_some_and(|e| e.name().is_some() && e.role.to_lowercase().ends_with("button")) {
        return None;
    }
    let lines = read(computer, Target::Region(band(window.bounds, at)))?;
    let line = naming(&lines, at)?;
    let text = line.text.trim();
    let role = if text.chars().count() <= NAME {
        "AXButton"
    } else {
        "AXStaticText"
    };
    Some(Element::new(role).title(text).frame(line.frame))
}

/// Whether `text` pays or orders; putting an earlier order in the cart again does not yet.
fn pays(text: &str) -> bool {
    let lower = text.to_lowercase();
    Risk::named(text) == Some(Risk::Pay) && !AGAIN.iter().any(|again| lower.contains(again))
}

fn proves(text: &str) -> bool {
    let lower = text.to_lowercase();
    SECRETS.iter().any(|secret| lower.contains(secret))
}

/// Why a press at `at` in the phone's `window` is not an agent's.
fn pressed(computer: &dyn Computer, window: &Window, at: Point) -> Option<&'static str> {
    let Some(lines) = read(computer, Target::Region(band(window.bounds, at))) else {
        return Some(UNREAD);
    };
    let named = naming(&lines, at).map(|line| line.text.trim());
    if named.is_some_and(proves) {
        return Some(PROVES);
    }
    if named.is_some_and(pays) {
        return Some(PAYS);
    }
    // A button that pays may show its amount beside the word: a place on a number, or on no word,
    // counts as all of its row.
    let bare = named.is_none_or(|name| name.chars().any(char::is_numeric));
    if bare && lines.iter().any(|l| in_row(l, at) && pays(&l.text)) {
        return Some(PAYS);
    }
    // A keypad under a line that asks for a passcode.
    let digit = named.is_some_and(|name| name.chars().count() == 1 && bare);
    digit.then(|| asks(computer, window)).flatten()
}

/// Why nothing is typed on the phone's `window`: a line of it asks who the person is.
fn asks(computer: &dyn Computer, window: &Window) -> Option<&'static str> {
    let Some(lines) = read(computer, Target::Window(window.id)) else {
        return Some(UNREAD);
    };
    let asking = lines.iter().any(|line| proves(&line.text));
    asking.then_some(PROVES)
}

/// Why an agent's `actions` may not go to the phone, or `None` when they may, or go elsewhere.
/// `apps` are the app reached and, for a drag, the one it ends on.
pub(super) fn closed(
    computer: &dyn Computer,
    reach: &Reach,
    apps: [Option<&App>; 2],
    actions: &[Action],
) -> Option<&'static str> {
    let phone = apps
        .into_iter()
        .flatten()
        .find(|app| is_mirror(app.bundle_id.as_deref()))?;
    for action in actions {
        let places = match action.mouse() {
            Some(Mouse::Click { at, .. }) => vec![*at],
            Some(Mouse::Drag { from, to }) => vec![*from, *to],
            Some(Mouse::Scroll { .. } | Mouse::Move { .. }) => continue,
            None => Vec::new(),
        };
        for at in places {
            let window = reached(computer, at).filter(|w| is_mirror(w.bundle_id.as_deref()));
            if let Some(why) = window.and_then(|window| pressed(computer, &window, at)) {
                return Some(why);
            }
        }
        // Keys of the mirror's own menu (Home, Spotlight) go to no field of the phone.
        let types = match action {
            Action::Text(_) => true,
            Action::Key(chord) => !chord.modifiers.command || chord.key == Key::Char('v'),
            _ => false,
        };
        if types && matches!(reach, Reach::Frontmost) {
            let windows = on_screen(computer);
            let why = front_of(&windows, phone.pid).map_or(Some(UNREAD), |w| asks(computer, w));
            if why.is_some() {
                return why;
            }
        }
    }
    None
}

#[cfg(test)]
#[path = "phone_tests.rs"]
mod tests;
