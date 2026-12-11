//! One command as acts on the computer, through `Control`. Each function answers how it ended;
//! none of them decides whether the command may run: the session asked the tier first.

use desk_computer::apps::{AppOp, Launch};
use desk_computer::ax::{AxAction, Budget, ElementRef, Query, menu_item, pressable};
use desk_computer::input::Mouse;
use desk_computer::keys::Chord;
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

fn done<T>(result: Result<T, Error>) -> End {
    result.map_or_else(End::from, |_| End::Done)
}

/// A walk deep and wide enough for a window's controls or an app's menus.
const WIDE: Budget = Budget {
    depth: 14,
    nodes: 3000,
};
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

/// Press the control of the app in front that carries `title`, with `role` when given. A title
/// that is exactly the control's wins over one that only holds it.
pub fn press(control: &Control, title: &str, role: Option<&str>) -> End {
    let pid = match control.computer().focused() {
        Ok(focus) => focus.app.pid,
        Err(error) => return error.into(),
    };
    let mut query = Query::any().title(title).limit(40);
    if let Some(role) = role {
        query = query.role(role);
    }
    let found = match control.computer().find(&ElementRef::app(pid), &query, WIDE) {
        Ok(found) => found,
        Err(error) => return error.into(),
    };
    let wanted = title.trim().to_lowercase();
    let exact = |e: &&desk_computer::ax::Element| {
        e.label()
            .is_some_and(|label| label.trim().to_lowercase() == wanted)
    };
    let mut candidates = found
        .iter()
        .filter(|e| e.enabled && (pressable(e) || role.is_some()));
    let all: Vec<_> = candidates.by_ref().collect();
    let Some(target) = all.iter().copied().find(exact).or(all.first().copied()) else {
        return End::NotFound(title.to_owned());
    };
    done(control.act(Action::Perform {
        element: target.reference(pid),
        action: AxAction::Press,
    }))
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

/// A window command as the shortcut every Mac app shares; the halves go through the Window
/// menu, whose titles follow the system language, and to Eris when neither is there.
pub fn window(control: &Control, op: WindowOp) -> End {
    let chord = match op {
        WindowOp::Next => "cmd+`",
        WindowOp::Previous => "cmd+shift+`",
        WindowOp::Close => "cmd+w",
        WindowOp::Minimize => "cmd+m",
        WindowOp::Full => "ctrl+cmd+f",
        WindowOp::LeftHalf | WindowOp::RightHalf => {
            let left = op == WindowOp::LeftHalf;
            let paths: [[&str; 3]; 2] = [
                [
                    "Window",
                    "Move & Resize",
                    if left { "Left" } else { "Right" },
                ],
                [
                    "윈도우",
                    "이동 및 크기 조절",
                    if left { "왼쪽" } else { "오른쪽" },
                ],
            ];
            for path in paths {
                let titles: Vec<String> = path.iter().map(|t| (*t).to_owned()).collect();
                match menu(control, &titles) {
                    End::NotFound(_) => {}
                    end => return end,
                }
            }
            return End::Eris;
        }
    };
    keys(control, chord)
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
