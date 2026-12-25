//! One command as acts on the computer, through `Control`. Each function answers how it ended;
//! none of them decides whether the command may run: the session asked the tier first.

use desk_computer::apps::{AppOp, Launch};
use desk_computer::ax::{AxAction, Budget, Element, ElementRef, Query, menu_item, pressable};
use desk_computer::input::Mouse;
use desk_computer::keys::Chord;
use desk_computer::screen::{Place, Window, WindowAct, WindowScope, display_of};
use desk_computer::{Action, Control, Error, ErrorCode};
use desk_spoken::{Amount, AppRef, Dir, FixOp, WindowOp};

/// How a command ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum End {
    /// It ran.
    Done,
    /// What it named is not there.
    NotFound(String),
    /// It could not be done; the words are for the log.
    Failed(String),
    /// No deterministic way here: hand the line to Eris.
    Eris,
    /// "Stop" ended it.
    Stopped,
}

impl From<Error> for End {
    fn from(error: Error) -> Self {
        match error.code {
            ErrorCode::NotFound => End::NotFound(error.message),
            ErrorCode::Cancelled => End::Stopped,
            // Computer use is not on this computer: Eris says so, and takes the line.
            ErrorCode::Unsupported => End::Eris,
            _ => End::Failed(error.message),
        }
    }
}

pub(crate) fn done<T>(result: Result<T, Error>) -> End {
    result.map_or_else(End::from, |_| End::Done)
}

/// A walk deep and wide enough for a window's controls or an app's menus.
const WIDE: Budget = Budget::new(14, 3000);
const LINES: i32 = 5;
/// "Keep scrolling" goes this many steps unless "stop" ends it first.
const KEEP_STEPS: u32 = 60;

pub fn keys(control: &Control, chord: &str) -> End {
    match Chord::parse(chord) {
        Ok(chord) => done(control.key(chord)),
        Err(error) => End::Failed(error.message),
    }
}

pub fn text(control: &Control, text: &str) -> End {
    done(control.text(text))
}

pub fn open(control: &Control, app: &AppRef) -> End {
    match control.act(Action::Launch(Launch::BundleId(app.bundle.clone()))) {
        Ok(_) => End::Done,
        Err(error) if error.code == ErrorCode::NotFound => End::NotFound(app.name.clone()),
        Err(error) => End::Failed(error.message),
    }
}

fn pid_of(control: &Control, bundle: &str) -> Result<Option<i32>, Error> {
    let apps = control.computer().apps()?;
    Ok(apps
        .iter()
        .find(|app| app.bundle_id.as_deref() == Some(bundle))
        .map(|app| app.pid))
}

pub fn switch(control: &Control, app: &AppRef) -> End {
    match pid_of(control, &app.bundle) {
        Ok(Some(pid)) => done(control.act(Action::App {
            pid,
            op: AppOp::Activate,
        })),
        Ok(None) => open(control, app),
        Err(error) => error.into(),
    }
}

/// Ask an app to quit, as the Dock does: never a force quit.
pub fn quit(control: &Control, app: Option<&AppRef>) -> End {
    let pid = match app {
        Some(app) => match pid_of(control, &app.bundle) {
            Ok(Some(pid)) => pid,
            Ok(None) => return End::NotFound(app.name.clone()),
            Err(error) => return error.into(),
        },
        None => match control.computer().focused() {
            Ok(focus) => focus.app.pid,
            Err(error) => return error.into(),
        },
    };
    done(control.act(Action::App {
        pid,
        op: AppOp::Quit,
    }))
}

/// Pick a menu bar item of the app in front by the titles down to it.
pub fn menu(control: &Control, titles: &[String]) -> End {
    let pid = match control.computer().focused() {
        Ok(focus) => focus.app.pid,
        Err(error) => return error.into(),
    };
    let tree = match control.computer().tree(&ElementRef::app(pid), WIDE) {
        Ok(tree) => tree,
        Err(error) => return error.into(),
    };
    match menu_item(&tree.root, titles) {
        Some(item) => done(control.act(Action::Perform {
            element: item.reference(pid),
            action: AxAction::Press,
        })),
        None => End::NotFound(titles.join(" > ")),
    }
}

/// Press the control of the app in front that carries `title`, with `role` when given.
pub fn press(control: &Control, title: &str, role: Option<&str>) -> End {
    match named(control, title, role, false) {
        Ok((element, _)) => perform(control, element),
        Err(end) => end,
    }
}

/// The control of the app in front that carries `title`, with `role` when given, and what it is
/// called. A title that is exactly the control's wins over one that only holds it. `any` takes
/// whatever shows the title in the window in front, for a click that is no press (a file in a
/// list), what a person could press first.
pub fn named(
    control: &Control,
    title: &str,
    role: Option<&str>,
    any: bool,
) -> Result<(ElementRef, String), End> {
    let focus = control.computer().focused()?;
    let pid = focus.app.pid;
    let window = focus.window.and_then(|window| window.frame);
    let mut query = Query::any().title(title).limit(40);
    if let Some(role) = role {
        query = query.role(role);
    }
    let found = control
        .computer()
        .find(&ElementRef::app(pid), &query, WIDE)?;
    let wanted = title.trim().to_lowercase();
    let exact = |e: &Element| {
        e.label()
            .is_some_and(|label| label.trim().to_lowercase() == wanted)
    };
    let shown = |e: &Element| {
        let frame = e.frame.filter(|frame| frame.is_usable());
        frame.is_some_and(|frame| window.is_none_or(|area| area.contains(frame.center())))
    };
    let takes = |e: &&Element| {
        let kind = if any {
            shown(e)
        } else {
            pressable(e) || role.is_some()
        };
        e.enabled && kind
    };
    // The first of the best kind: its own title first, then what is pressed.
    let best = found
        .iter()
        .filter(takes)
        .min_by_key(|e| (!exact(e), !(pressable(e) || role.is_some())));
    let target = best.ok_or_else(|| End::NotFound(title.to_owned()))?;
    let label = target.label().unwrap_or_default().to_owned();
    Ok((target.named_reference(pid), label))
}

pub fn perform(control: &Control, element: ElementRef) -> End {
    done(control.act(Action::Perform {
        element,
        action: AxAction::Press,
    }))
}

pub fn scroll(control: &Control, dir: Dir, amount: Amount) -> End {
    let dy = match dir {
        Dir::Down => LINES,
        Dir::Up => -LINES,
    };
    let step = || {
        control.mouse(Mouse::Scroll {
            at: None,
            dx: 0,
            dy,
        })
    };
    match amount {
        Amount::Step => done(step()),
        Amount::End => keys(
            control,
            if dir == Dir::Down {
                "cmd+down"
            } else {
                "cmd+up"
            },
        ),
        Amount::Keep => {
            for _ in 0..KEEP_STEPS {
                match step() {
                    Ok(_) => {}
                    // "Stop" ended it: that is how it is meant to end.
                    Err(error) if error.code == ErrorCode::Cancelled => return End::Done,
                    Err(error) => return error.into(),
                }
            }
            End::Done
        }
    }
}

/// A window command. The halves, full screen, minimise and close act on the front window itself
/// (ADR 0476), a half in the work area of its display; next and previous are the shortcut every Mac
/// app shares.
pub fn window(control: &Control, op: WindowOp) -> End {
    let act = match op {
        WindowOp::Next => return keys(control, "cmd+`"),
        WindowOp::Previous => return keys(control, "cmd+shift+`"),
        WindowOp::Close => WindowAct::Close,
        WindowOp::Minimize => WindowAct::Minimize,
        WindowOp::Full => WindowAct::FullScreen(true),
        WindowOp::LeftHalf | WindowOp::RightHalf => {
            let place = if op == WindowOp::LeftHalf {
                Place::LeftHalf
            } else {
                Place::RightHalf
            };
            let front = match front_window(control) {
                Ok(front) => front,
                Err(end) => return end,
            };
            let displays = match control.computer().displays() {
                Ok(displays) => displays,
                Err(error) => return error.into(),
            };
            let Some(display) = display_of(&displays, front.bounds) else {
                return End::NotFound("a display".to_owned());
            };
            let size = (front.bounds.width, front.bounds.height);
            let frame = place.frame(display.work, size);
            return done(control.act(Action::Window {
                id: front.id,
                act: WindowAct::Frame(frame),
            }));
        }
    };
    match front_window(control) {
        Ok(front) => done(control.act(Action::Window { id: front.id, act })),
        Err(end) => end,
    }
}

/// The front window of the app in front: its first ordinary window on screen.
fn front_window(control: &Control) -> Result<Window, End> {
    let pid = control.computer().focused().map_err(End::from)?.app.pid;
    let windows = control
        .computer()
        .windows(WindowScope::OnScreen)
        .map_err(End::from)?;
    windows
        .into_iter()
        .find(|w| w.pid == pid && w.layer == 0)
        .ok_or_else(|| End::NotFound("a window".to_owned()))
}

/// Change what was just dictated: `typed` is how many characters the last dictated line had.
pub fn fix(control: &Control, op: FixOp, typed: usize) -> End {
    match op {
        FixOp::RetryWord => keys(control, "alt+backspace"),
        FixOp::DeleteSentence => {
            if typed == 0 {
                return End::NotFound("nothing was dictated".to_owned());
            }
            for _ in 0..typed.min(2000) {
                match keys(control, "backspace") {
                    End::Done => {}
                    end => return end,
                }
            }
            End::Done
        }
    }
}
