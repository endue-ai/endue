//! What an agent's act on the computer may cost (ADR 0896). The name of the control it reaches is
//! read with the table a spoken press uses (`desk_spoken::Risk`), and where the name says nothing,
//! what stands round it (`around`); a key or a line break costs what the app makes of it: Return runs
//! a line in a terminal and sends one in a messenger. An agent may say what no word does, of a button
//! with only an icon; it can never say otherwise. A costly act waits for the person at every call,
//! whatever they allowed the app before.

use desk_bridge::ApprovalRisk;
use desk_computer::Action;
use desk_computer::apps::{App, AppOp};
use desk_computer::ax::{AxAction, Element};
use desk_computer::input::{Button, Mouse};
use desk_computer::keys::{Chord, Key};
use desk_spoken::Risk;

use super::act::Act;
use super::aim::Aim;
use super::app_kind::{Kind, kind};

/// What a code editor calls the pane that holds its terminal, lower case.
const SHELLS: [&str; 5] = [
    "terminal",
    "터미널",
    "ターミナル",
    "终端",
    "terminal-textarea",
];

/// The dearest thing `actions` may cost in `app`, aimed at `aim`; `None` when nothing says so.
pub(super) fn of(actions: &[Action], app: Option<&App>, aim: &Aim) -> Option<Risk> {
    let kind = kind(app);
    // Only the first act of several meets what the screen shows now.
    let unseen = Aim::default();
    actions
        .iter()
        .enumerate()
        .filter_map(|(at, action)| one(action, kind, if at == 0 { aim } else { &unseen }))
        .min()
}

/// The dearest thing `act` may cost: what the screen says of it, and what its caller did.
pub(super) fn of_act(act: &Act, app: Option<&App>, aim: &Aim) -> Option<Risk> {
    let same = |said| Risk::ALL.into_iter().find(|risk| bridge(*risk) == said);
    let said = act.costs.and_then(same);
    of(&act.actions, app, aim).into_iter().chain(said).min()
}

/// The contract's word for it.
pub(crate) fn bridge(risk: Risk) -> ApprovalRisk {
    match risk {
        Risk::Pay => ApprovalRisk::Pay,
        Risk::Delete => ApprovalRisk::Delete,
        Risk::Run => ApprovalRisk::Run,
        Risk::Send => ApprovalRisk::Send,
        Risk::Record => ApprovalRisk::Record,
        Risk::Move => ApprovalRisk::Move,
        Risk::Agree => ApprovalRisk::Agree,
    }
}

/// What pressing `element` costs by its name; one with none goes by its tooltip.
fn control(element: Option<&Element>) -> Option<Risk> {
    let element = element?;
    Risk::control(&element.role, element.name().or(element.help.as_deref())?)
}

/// What one act costs: by what it reaches, or by what stands round that, the dearer.
fn one(action: &Action, kind: Kind, aim: &Aim) -> Option<Risk> {
    let asked = aim.asked.as_ref().map(|asked| asked.risk);
    itself(action, kind, aim).into_iter().chain(asked).min()
}

fn itself(action: &Action, kind: Kind, aim: &Aim) -> Option<Risk> {
    let element = aim.element.as_ref();
    match action.mouse() {
        Some(Mouse::Click {
            button: Button::Left,
            ..
        }) => return control(element),
        Some(Mouse::Drag { .. }) => {
            let end = aim.end.as_ref().and_then(Element::name);
            let moves = (kind == Kind::Files).then_some(Risk::Move);
            return end.and_then(Risk::dropped_on).or(moves);
        }
        Some(_) => return None,
        None => {}
    }
    match action {
        Action::Perform {
            action: AxAction::Press | AxAction::Pick,
            ..
        } => control(element),
        // Confirming a field is pressing Return in it.
        Action::Perform {
            action: AxAction::Confirm,
            ..
        } => submit(kind, element),
        Action::Key(chord) => key(*chord, kind, element),
        Action::Text(text) if text.contains(['\n', '\r']) => submit(kind, element),
        // What the app has not saved goes with it (ADR 0931).
        Action::App {
            op: AppOp::ForceQuit,
            ..
        } => Some(Risk::Delete),
        _ => None,
    }
}

/// What Return does with the keys on `focus`.
fn submit(kind: Kind, focus: Option<&Element>) -> Option<Risk> {
    let search = focus.is_some_and(|e| {
        [Some(&e.role), e.subrole.as_ref()]
            .into_iter()
            .flatten()
            .any(|role| role.to_lowercase().ends_with("searchfield"))
            || e.name().is_some_and(Risk::searches)
    });
    match kind {
        Kind::Terminal => Some(Risk::Run),
        Kind::Editor if shell(focus) => Some(Risk::Run),
        Kind::Messenger if !search => Some(Risk::Send),
        // A messenger or a page with comments in a browser: its field says what it is for.
        Kind::Other if focus.is_some_and(Element::takes_text) => {
            focus.and_then(Element::name).and_then(Risk::line_break)
        }
        _ => control(focus.filter(|e| !e.takes_text())),
    }
}

/// Whether the keys are in a code editor's terminal.
fn shell(focus: Option<&Element>) -> bool {
    let name = focus.and_then(Element::name).map(str::to_lowercase);
    name.is_some_and(|name| SHELLS.iter().any(|shell| name.contains(shell)))
}

/// What a chord does with the keys on `focus`.
fn key(chord: Chord, kind: Kind, focus: Option<&Element>) -> Option<Risk> {
    let held = chord.modifiers;
    let main = held.command || held.control;
    let typing = focus.is_some_and(Element::takes_text);
    match chord.key {
        // Shift and Return is a new line everywhere but in a shell.
        Key::Return if held.shift && !main => {
            (kind == Kind::Terminal || (kind == Kind::Editor && shell(focus))).then_some(Risk::Run)
        }
        Key::Return if main => match kind {
            Kind::Terminal | Kind::Editor => Some(Risk::Run),
            Kind::Files => None,
            Kind::Messenger | Kind::Mail | Kind::Other => Some(Risk::Send),
        },
        Key::Return => submit(kind, focus),
        Key::Space if !main && !typing => control(focus),
        Key::Delete | Key::ForwardDelete => match kind {
            Kind::Files => main.then_some(Risk::Delete),
            Kind::Mail if !typing => Some(Risk::Delete),
            // With the keys in no field, the chord deletes what is chosen.
            Kind::Messenger | Kind::Other if main && !typing && focus.is_some() => {
                Some(Risk::Delete)
            }
            _ => None,
        },
        // A pasted line break runs the line before it.
        Key::Char('v') if main && !held.option => {
            let shell = kind == Kind::Terminal || (kind == Kind::Editor && shell(focus));
            shell.then_some(Risk::Run)
        }
        Key::Char('v') if main && kind == Kind::Files => Some(Risk::Move),
        Key::Char('d') if held.command && held.shift && kind == Kind::Mail => Some(Risk::Send),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use desk_computer::Point;
    use desk_computer::ax::ElementRef;

    use super::*;

    fn app(id: &str) -> App {
        App {
            pid: 1,
            name: "An app".to_owned(),
            bundle_id: Some(id.to_owned()),
            path: None,
            active: true,
            hidden: false,
            regular: true,
        }
    }

    fn on(element: Element) -> Aim {
        Aim {
            element: Some(element),
            ..Aim::default()
        }
    }

    #[track_caller]
    fn keys(chord: &str, id: &str, focus: Option<Element>, expected: Option<Risk>) {
        let aim = focus.map(on).unwrap_or_default();
        let actions = [Action::Key(Chord::parse(chord).unwrap())];
        assert_eq!(
            of(&actions, Some(&app(id)), &aim),
            expected,
            "{chord} in {id}"
        );
    }

    const TERMINAL: &str = "com.apple.Terminal";
    const KAKAO: &str = "com.kakao.KakaoTalkMac";
    const FINDER: &str = "com.apple.finder";
    const MAIL: &str = "com.apple.mail";
    const SAFARI: &str = "com.apple.Safari";
    const CODE: &str = "com.microsoft.VSCode";

    #[test]
    fn return_costs_what_the_app_makes_of_it() {
        let field = || Some(Element::new("AXTextArea"));
        keys("return", TERMINAL, field(), Some(Risk::Run));
        keys("shift+return", TERMINAL, field(), Some(Risk::Run));
        keys("return", KAKAO, field(), Some(Risk::Send));
        keys("return", KAKAO, None, Some(Risk::Send));
        keys("shift+return", KAKAO, field(), None);
        let search = Element::new("AXTextField").subrole("AXSearchField");
        keys("return", KAKAO, Some(search), None);
        keys("return", SAFARI, field(), None);
        keys("cmd+return", SAFARI, field(), Some(Risk::Send));
        keys("return", CODE, field(), None);
        let pane = Element::new("AXTextArea").description("Terminal 1, zsh");
        keys("return", CODE, Some(pane), Some(Risk::Run));
        // On a button, Return and Space press it.
        let button = || Some(Element::new("AXButton").title("보내기"));
        keys("return", SAFARI, button(), Some(Risk::Send));
        keys("space", SAFARI, button(), Some(Risk::Send));
        keys("space", TERMINAL, field(), None);
    }

    #[test]
    fn delete_and_paste_cost_only_where_they_do() {
        let field = || Some(Element::new("AXTextField"));
        keys("cmd+delete", FINDER, None, Some(Risk::Delete));
        keys("cmd+option+delete", FINDER, None, Some(Risk::Delete));
        keys("delete", FINDER, None, None);
        keys(
            "delete",
            MAIL,
            Some(Element::new("AXTable")),
            Some(Risk::Delete),
        );
        keys("delete", MAIL, field(), None);
        keys("cmd+delete", SAFARI, field(), None);
        keys("cmd+v", TERMINAL, field(), Some(Risk::Run));
        keys("cmd+v", SAFARI, field(), None);
        keys("cmd+option+v", FINDER, None, Some(Risk::Move));
        keys("cmd+shift+d", MAIL, field(), Some(Risk::Send));
        for harmless in ["cmd+c", "cmd+t", "tab", "down", "cmd+s", "escape", "a"] {
            keys(harmless, TERMINAL, field(), None);
        }
    }

    #[test]
    fn a_press_a_click_and_a_line_break_cost_what_they_reach() {
        let press = |name: &str| {
            let actions = [Action::Perform {
                element: ElementRef::new(1, vec![0]),
                action: AxAction::Press,
            }];
            of(
                &actions,
                Some(&app(SAFARI)),
                &on(Element::new("AXButton").title(name)),
            )
        };
        assert_eq!(press("결제하기"), Some(Risk::Pay));
        assert_eq!(press("닫기"), None);
        let click = |button| {
            let at = Point::new(1.0, 1.0);
            let count = 1;
            let actions = [Action::Mouse(Mouse::Click { at, button, count })];
            of(
                &actions,
                None,
                &on(Element::new("AXButton").title("Delete")),
            )
        };
        assert_eq!(click(Button::Left), Some(Risk::Delete));
        assert_eq!(click(Button::Right), None, "it only opens a menu");
        let text = |text: &str, id: &str| {
            of(
                &[Action::Text(text.to_owned())],
                Some(&app(id)),
                &Aim::default(),
            )
        };
        assert_eq!(text("rm -rf x\n", TERMINAL), Some(Risk::Run));
        assert_eq!(text("ls", TERMINAL), None);
        assert_eq!(text("안녕\n", KAKAO), Some(Risk::Send));
        assert_eq!(text("a\nb", SAFARI), None);
    }

    #[test]
    fn a_drag_to_the_trash_deletes_and_in_a_file_manager_moves() {
        let (from, to) = (Point::new(1.0, 1.0), Point::new(9.0, 9.0));
        let drag = [Action::Mouse(Mouse::Drag { from, to })];
        let mut aim = Aim {
            end: Some(Element::new("AXDockItem").title("휴지통")),
            ..Aim::default()
        };
        assert_eq!(of(&drag, Some(&app(FINDER)), &aim), Some(Risk::Delete));
        aim.end = None;
        assert_eq!(of(&drag, Some(&app(FINDER)), &aim), Some(Risk::Move));
        assert_eq!(of(&drag, Some(&app(SAFARI)), &aim), None);
    }

    #[test]
    fn of_several_chords_the_dearest_counts_and_only_the_first_meets_the_focus() {
        let chords = |line: &str| -> Vec<Action> {
            line.split(' ')
                .map(|chord| Action::Key(Chord::parse(chord).unwrap()))
                .collect()
        };
        let button = on(Element::new("AXButton").title("Send"));
        assert_eq!(of(&chords("tab return"), Some(&app(SAFARI)), &button), None);
        assert_eq!(
            of(&chords("up return"), Some(&app(TERMINAL)), &Aim::default()),
            Some(Risk::Run)
        );
        assert_eq!(of(&[], None, &Aim::default()), None);
    }
}
