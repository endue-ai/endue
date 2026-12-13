//! Acceptance tests of #971: a heard line acts on the (fake) computer at once, waits when it
//! matters, goes to Eris when no deterministic way is left, and is learned from.

use std::fs;
use std::sync::{Arc, Mutex};

use desk_computer::apps::{App as Running, AppOp, Launch};
use desk_computer::ax::{AxAction, Element, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::input::Event;
use desk_computer::screen::{Display, Window, WindowAct};
use desk_computer::{Action, Control, Rect, Verdict};
use desk_handsfree::{Heard, Screen, Session, Tag};
use desk_memory::learned::{Lessons, LocalLessons, MemoryLessonKind, MemoryPathKind};
use desk_spoken::{Lang, Mark, Mode, Shown, builtin};
use desk_sys::system::fake::{Call as SystemCall, FakeSystem};

const SAFARI: i32 = 11;
const MAIL: i32 = 12;

#[derive(Default)]
struct Drawn {
    lines: Mutex<Vec<Shown>>,
    tags: Mutex<Vec<Tag>>,
    lists: Mutex<Vec<Vec<String>>>,
}

impl Screen for Drawn {
    fn show(&self, shown: &Shown) {
        self.lines.lock().unwrap().push(shown.clone());
    }
    fn numbers(&self, tags: &[Tag]) {
        *self.tags.lock().unwrap() = tags.to_vec();
    }
    fn list(&self, items: &[String]) {
        self.lists.lock().unwrap().push(items.to_vec());
    }
}

fn app(pid: i32, name: &str, bundle: &str) -> Running {
    Running {
        pid,
        name: name.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        path: Some(format!("/Applications/{name}.app")),
        active: false,
        hidden: false,
        regular: true,
    }
}

fn window(id: u32, pid: i32) -> Window {
    Window {
        id,
        pid,
        app: String::new(),
        bundle_id: None,
        title: None,
        bounds: Rect::new(100.0, 100.0, 600.0, 500.0),
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

fn button(title: &str, x: f64) -> Node {
    Node::new(
        Element::new("AXButton")
            .title(title)
            .frame(Rect::new(x, 10.0, 60.0, 20.0))
            .actions(&["AXPress"]),
    )
}

fn mail_tree() -> Node {
    let window =
        Node::new(Element::new("AXWindow").frame(Rect::new(0.0, 0.0, 800.0, 600.0))).with(vec![
            button("New", 10.0),
            button("Reply", 80.0),
            button("Send", 150.0),
        ]);
    let item = |title: &str| {
        Node::new(
            Element::new("AXMenuItem")
                .title(title)
                .actions(&["AXPress"]),
        )
    };
    let bar = Node::new(Element::new("AXMenuBar")).with(vec![
        Node::new(Element::new("AXMenuBarItem").title("Window")).with(vec![
            Node::new(Element::new("AXMenu")).with(vec![item("Move & Resize").with(vec![
                Node::new(Element::new("AXMenu")).with(vec![item("Left"), item("Right")]),
            ])]),
        ]),
    ]);
    Node::new(Element::new("AXApplication").title("Mail")).with(vec![window, bar])
}

struct Rig {
    fake: Arc<FakeComputer>,
    drawn: Arc<Drawn>,
    system: Arc<FakeSystem>,
    lessons: Arc<LocalLessons>,
    session: Session,
    dir: std::path::PathBuf,
}

impl Drop for Rig {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

/// A Mac with Mail in front and Safari behind, Slack installed, heard in `lang`.
fn rig(name: &str, lang: Lang) -> Rig {
    let dir = std::env::temp_dir().join(format!("desk-handsfree-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    let fake = Arc::new(
        FakeComputer::new()
            .with_apps(vec![
                app(SAFARI, "Safari", "com.apple.Safari"),
                app(MAIL, "Mail", "com.apple.mail"),
            ])
            .with_installed(vec![app(0, "Slack", "com.tinyspeck.slackmacgap")])
            .with_tree(MAIL, mail_tree())
            .with_tree(SAFARI, Node::new(Element::new("AXApplication")))
            .with_displays(vec![Display {
                id: 1,
                bounds: Rect::new(0.0, 0.0, 900.0, 900.0),
                work: Rect::new(0.0, 25.0, 900.0, 800.0),
                scale: 2.0,
                main: true,
                builtin: true,
            }])
            .with_windows(vec![window(21, MAIL), window(22, SAFARI)])
            .with_focus(Some(vec![0]), None),
    );
    fake.bring_to_front(MAIL);
    let control = Arc::new(Control::new(fake.clone(), |_: &Action| Verdict::Allow));
    let drawn = Arc::new(Drawn::default());
    let system = Arc::new(FakeSystem::new());
    let lessons = Arc::new(LocalLessons::open(&dir).expect("the lessons open"));
    let session = Session::new(
        lang,
        control,
        builtin().expect("the connectors read"),
        lessons.clone(),
        system.clone(),
        drawn.clone(),
    )
    .with_code(|| 47);
    Rig {
        fake,
        drawn,
        system,
        lessons,
        session,
        dir,
    }
}

fn shown(heard: &Heard) -> &Shown {
    match heard {
        Heard::Shown(shown) | Heard::Eris { shown, .. } | Heard::Ask(shown) => shown,
        Heard::Quiet => panic!("nothing was shown"),
    }
}

fn chords(fake: &FakeComputer) -> Vec<String> {
    fake.posted()
        .into_iter()
        .filter_map(|event| match event {
            Event::KeyDown { key, modifiers } => Some(format!("{modifiers:?}/{key:?}")),
            _ => None,
        })
        .collect()
}

#[test]
fn a_command_acts_at_once_and_shows_only_what_was_heard() {
    let rig = rig("now", Lang::Ko);
    let heard = rig.session.hear("슬랙 열어.", true);
    assert_eq!(
        shown(&heard),
        &Shown {
            line: "“슬랙 열어.”".into(),
            mark: Mark::Done
        }
    );
    assert_eq!(
        rig.fake.acts(),
        [Call::Launch(Launch::BundleId(
            "com.tinyspeck.slackmacgap".into()
        ))]
    );

    assert!(matches!(
        rig.session.hear("사파리로", true),
        Heard::Shown(_)
    ));
    assert_eq!(
        rig.fake.acts().last(),
        Some(&Call::App(SAFARI, AppOp::Activate))
    );

    rig.session.hear("소리 줄여", true);
    assert_eq!(rig.system.calls(), [SystemCall::Volume(40)]);
    // One line per heard line, never the steps.
    assert_eq!(rig.drawn.lines.lock().unwrap().len(), 3);
}

#[test]
fn a_partial_line_runs_early_once_and_dictation_types_what_is_said() {
    let rig = rig("partial", Lang::Ko);
    assert!(matches!(rig.session.hear("아래로", false), Heard::Shown(_)));
    assert_eq!(rig.session.hear("아래로", true), Heard::Quiet);
    assert_eq!(rig.fake.acts().len(), 1);

    rig.session.hear("받아쓰기", true);
    assert_eq!(rig.session.mode(), Mode::Dictation);
    assert_eq!(rig.session.hear("슬랙 열어", true), Heard::Quiet);
    assert_eq!(rig.fake.typed(), "슬랙 열어 ");
    rig.session.hear("받아쓰기 끝", true);
    rig.session.hear("그 문장 지워", true);
    assert_eq!(
        chords(&rig.fake)
            .iter()
            .filter(|c| c.ends_with("/Delete"))
            .count(),
        "슬랙 열어 ".chars().count()
    );
}

#[test]
fn numbers_point_at_controls_and_sending_waits_for_the_number_on_screen() {
    let rig = rig("numbers", Lang::Ko);
    assert_eq!(rig.session.hear("이", true), Heard::Quiet);
    rig.session.hear("번호", true);
    let tags: Vec<u32> = rig
        .drawn
        .tags
        .lock()
        .unwrap()
        .iter()
        .map(|tag| tag.number)
        .collect();
    assert_eq!(tags, [1, 2, 3]);

    let reply = rig.session.hear("이", true);
    assert_eq!(shown(&reply).line, "“Reply”");
    assert!(
        matches!(rig.fake.acts().last(), Some(Call::Perform(element, AxAction::Press)) if element.path == [0, 1])
    );
    assert!(rig.drawn.tags.lock().unwrap().is_empty());

    // Number 3 is Send: nothing is pressed until the number is said with it.
    rig.session.hear("번호", true);
    let acts = rig.fake.acts().len();
    let asked = rig.session.hear("삼", true);
    assert_eq!(
        shown(&asked),
        &Shown {
            line: "“Send 47”라고 말해 주세요.".into(),
            mark: Mark::Asking
        }
    );
    assert_eq!(shown(&rig.session.hear("응", true)).mark, Mark::Asking);
    assert_eq!(
        shown(&rig.session.hear("보내 십이", true)).mark,
        Mark::Asking
    );
    assert_eq!(rig.fake.acts().len(), acts);
    assert_eq!(
        shown(&rig.session.hear("보내 사십칠", true)).mark,
        Mark::Done
    );
    assert!(
        matches!(rig.fake.acts().last(), Some(Call::Perform(element, _)) if element.path == [0, 2])
    );

    // By name it waits the same way, and "cancel" drops it.
    rig.session.hear("Send 눌러", true);
    assert_eq!(shown(&rig.session.hear("취소", true)).mark, Mark::Done);
    assert_eq!(rig.fake.acts().len(), acts + 1);
    assert_eq!(rig.session.hear("사십칠", true), Heard::Quiet);
}

#[test]
fn a_verb_goes_down_its_ladder_is_scored_and_past_the_ladder_goes_to_eris() {
    let rig = rig("ladder", Lang::Ko);
    // Mail's connector: reply is cmd+r.
    rig.session.hear("답장", true);
    assert_eq!(
        chords(&rig.fake).last().map(String::as_str),
        Some(
            "Modifiers { command: true, shift: false, option: false, control: false, function: false }/Char('r')"
        )
    );
    assert_eq!(
        rig.lessons
            .ranking("com.apple.mail", "reply")
            .expect("ranked"),
        [MemoryPathKind::Keys]
    );

    // "Find" types what was said after its shortcut.
    rig.session.hear("찾기 견적서", true);
    assert!(rig.fake.typed().ends_with("견적서"));

    // Mail has no way to mute: the line is Eris's, shown as hers to work on.
    let heard = rig.session.hear("음소거", true);
    assert!(
        matches!(&heard, Heard::Eris { text, shown } if text == "음소거" && shown.mark == Mark::Working)
    );
    // So is a line the grammar does not cover, and a system act with no function in desk-sys.
    assert!(matches!(
        rig.session.hear("어제 지민이 보낸 견적서 찾아 줘", true),
        Heard::Eris { .. }
    ));
    assert!(matches!(rig.session.hear("밝게", true), Heard::Eris { .. }));

    // Sending by its verb waits for the number too.
    let acts = rig.fake.acts().len();
    assert_eq!(
        shown(&rig.session.hear("보내", true)).line,
        "“보내 47”라고 말해 주세요."
    );
    assert_eq!(rig.fake.acts().len(), acts);
    rig.session.hear("보내 47", true);
    assert!(rig.fake.acts().len() > acts);
}

#[test]
fn a_window_half_uses_the_window_act() {
    let rig = rig("window", Lang::En);
    assert_eq!(shown(&rig.session.hear("left half", true)).mark, Mark::Done);
    let left = WindowAct::Frame(Rect::new(0.0, 25.0, 450.0, 800.0));
    assert_eq!(rig.fake.acts().last(), Some(&Call::Window(21, left)));
    rig.session.hear("minimize", true);
    assert_eq!(
        rig.fake.acts().last(),
        Some(&Call::Window(21, WindowAct::Minimize))
    );
    // Mail's window is in the Dock now: Safari's is the one in front.
    rig.fake.bring_to_front(SAFARI);
    rig.session.hear("close window", true);
    assert_eq!(
        rig.fake.acts().last(),
        Some(&Call::Window(22, WindowAct::Close))
    );
    assert!(
        rig.fake.posted().is_empty(),
        "no chord and no menu stands in"
    );
}

#[test]
fn a_misheard_app_is_offered_picked_and_known_the_next_time() {
    let rig = rig("learn", Lang::Ko);
    let offered = rig.session.hear("스택 열어", true);
    // Asked back, with the choice listed (ADR 0696).
    assert_eq!(shown(&offered).mark, Mark::Asking);
    assert_eq!(shown(&offered).line, "Slack요?");
    assert_eq!(
        rig.drawn.lists.lock().unwrap().last().expect("a list"),
        &["Slack".to_owned()]
    );
    assert!(rig.fake.acts().is_empty());
    rig.session.hear("일 번", true);
    assert_eq!(
        rig.fake.acts(),
        [Call::Launch(Launch::BundleId(
            "com.tinyspeck.slackmacgap".into()
        ))]
    );
    let words = rig
        .lessons
        .lessons(Some(MemoryLessonKind::Word))
        .expect("read");
    assert_eq!(
        (words[0].key.as_str(), words[0].value.as_str()),
        ("스택", "Slack")
    );
    // The word now names the app: no question, and the list was taken away after the pick.
    rig.session.hear("스택 열어", true);
    assert_eq!(rig.fake.acts().len(), 2);
    let lists = rig.drawn.lists.lock().unwrap().clone();
    assert_eq!(lists, [vec!["Slack".to_owned()], Vec::new()]);
}

#[test]
fn a_taught_phrase_runs_its_steps_and_survives_a_restart() {
    let rig = rig("phrase", Lang::Ko);
    let steps = vec!["사파리로".to_owned(), "새 탭".to_owned()];
    rig.session.teach("브라우저 준비", &steps).expect("taught");
    assert!(rig.session.teach("멈춰", &steps).is_err());
    assert_eq!(
        shown(&rig.session.hear("브라우저 준비", true)).mark,
        Mark::Done
    );
    assert_eq!(
        rig.fake.acts().first(),
        Some(&Call::App(SAFARI, AppOp::Activate))
    );
    assert!(
        chords(&rig.fake)
            .last()
            .expect("a chord")
            .ends_with("/Char('t')")
    );

    let control = Arc::new(Control::new(rig.fake.clone(), |_: &Action| Verdict::Allow));
    let again = Session::new(
        Lang::Ko,
        control,
        builtin().unwrap(),
        rig.lessons.clone(),
        rig.system.clone(),
        rig.drawn.clone(),
    );
    let before = rig.fake.acts().len();
    again.hear("브라우저 준비", true);
    assert!(rig.fake.acts().len() > before);
}

#[test]
fn the_grid_narrows_twice_and_clicks_and_stop_ends_what_runs() {
    let rig = rig("grid", Lang::Ko);
    rig.session.hear("격자", true);
    assert_eq!(rig.drawn.tags.lock().unwrap().len(), 9);
    rig.session.hear("오", true);
    assert_eq!(
        rig.drawn.tags.lock().unwrap()[0].frame,
        Rect::new(300.0, 300.0, 100.0, 100.0)
    );
    assert!(rig.fake.acts().is_empty());
    rig.session.hear("일", true);
    assert!(
        rig.fake
            .posted()
            .iter()
            .any(|e| matches!(e, Event::Down { at, .. } if at.x == 350.0 && at.y == 350.0))
    );
    assert!(rig.drawn.tags.lock().unwrap().is_empty());

    // "Stop" drops what waits, and the next line of the person runs again.
    rig.session.hear("재시동", true);
    assert_eq!(shown(&rig.session.hear("멈춰", false)).mark, Mark::Done);
    assert_eq!(
        rig.session.hear("응", true),
        Heard::Eris {
            text: "응".into(),
            shown: Shown {
                line: "“응”".into(),
                mark: Mark::Working
            }
        }
    );
    assert!(rig.system.calls().is_empty());
    let acts = rig.fake.acts().len();
    rig.session.hear("아래로", true);
    assert_eq!(rig.fake.acts().len(), acts + 1);
}

#[test]
fn during_a_call_only_her_name_is_heard_and_a_refused_act_is_one_plain_line() {
    let rig = rig("call", Lang::Ko);
    rig.session.set_mode(Mode::Named);
    assert_eq!(rig.session.hear("슬랙 열어", true), Heard::Quiet);
    assert!(matches!(
        rig.session.hear("에리스, 슬랙 열어", true),
        Heard::Shown(_)
    ));
    assert_eq!(rig.fake.acts().len(), 1);

    let refuse = Arc::new(Control::new(rig.fake.clone(), |_: &Action| {
        Verdict::Refuse("no".into())
    }));
    let session = Session::new(
        Lang::Ko,
        refuse,
        builtin().unwrap(),
        rig.lessons.clone(),
        rig.system.clone(),
        rig.drawn.clone(),
    );
    let heard = session.hear("아래로", true);
    assert_eq!(
        shown(&heard),
        &Shown {
            line: "하지 못했어요. 다시 말해 주세요.".into(),
            mark: Mark::Problem
        }
    );
}
