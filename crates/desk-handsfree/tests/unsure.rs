//! Acceptance tests of #1318 (ADR 0696): the hands-free session asks back when a line almost says a
//! command or a name, keeps what the person picks for that wording, keeps a wording as said after
//! "아니", and learns from "그건 X라고 해".

use std::fs;
use std::sync::{Arc, Mutex};

use desk_computer::apps::{App as Running, AppOp, Launch};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::{Action, Control, Verdict};
use desk_handsfree::{Heard, Screen, Session, Tag};
use desk_memory::learned::{Lessons, LocalLessons, MemoryLessonKind};
use desk_spoken::{Lang, Mark, Shown, builtin};
use desk_sys::system::fake::FakeSystem;

#[derive(Default)]
struct Drawn {
    lists: Mutex<Vec<Vec<String>>>,
}

impl Screen for Drawn {
    fn show(&self, _: &Shown) {}
    fn numbers(&self, _: &[Tag]) {}
    fn list(&self, items: &[String]) {
        self.lists.lock().unwrap().push(items.to_vec());
    }
}

struct Rig {
    fake: Arc<FakeComputer>,
    drawn: Arc<Drawn>,
    lessons: Arc<LocalLessons>,
    session: Session,
    dir: std::path::PathBuf,
}

impl Drop for Rig {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn app(pid: i32, name: &str, bundle: &str) -> Running {
    Running {
        pid,
        name: name.into(),
        bundle_id: Some(bundle.into()),
        path: Some(format!("/Applications/{name}.app")),
        active: false,
        hidden: false,
        regular: true,
    }
}

/// Slack installed, Photoshop running, the agents Seed, Sid and Muse known, the shortcut phrase
/// "영화 모드".
fn rig(name: &str, lang: Lang) -> Rig {
    let dir = std::env::temp_dir().join(format!("desk-unsure-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    let slack = app(0, "Slack", "com.tinyspeck.slackmacgap");
    let photoshop = app(7, "Adobe Photoshop 2026", "com.adobe.Photoshop");
    let fake = FakeComputer::new().with_apps(vec![photoshop]);
    let fake = Arc::new(fake.with_installed(vec![slack]));
    let control = Arc::new(Control::new(fake.clone(), |_: &Action| Verdict::Allow));
    let drawn = Arc::new(Drawn::default());
    let lessons = Arc::new(LocalLessons::open(&dir).expect("the lessons open"));
    let session = Session::new(
        lang,
        control,
        builtin().expect("the connectors read"),
        lessons.clone(),
        Arc::new(FakeSystem::new()),
        drawn.clone(),
    );
    session.set_words(
        ["Seed", "Sid", "Muse"].map(str::to_owned).to_vec(),
        vec!["영화 모드".to_owned()],
    );
    Rig {
        fake,
        drawn,
        lessons,
        session,
        dir,
    }
}

fn asked(heard: &Heard) -> &Shown {
    match heard {
        Heard::Ask(shown) => shown,
        other => panic!("expected a question, got {other:?}"),
    }
}

fn words(rig: &Rig) -> Vec<(String, String)> {
    rig.lessons
        .lessons(Some(MemoryLessonKind::Word))
        .expect("read")
        .into_iter()
        .map(|l| (l.key, l.value))
        .collect()
}

#[test]
fn the_question_back_has_two_choices_listed_and_asks() {
    let rig = rig("ask", Lang::Ko);
    let heard = rig.session.hear("시드한테 보고서 부탁해", true);
    let shown = asked(&heard);
    assert_eq!(shown.line, "Seed요, Sid요?");
    assert_eq!(shown.mark, Mark::Asking);
    assert_eq!(
        rig.drawn.lists.lock().unwrap().last().unwrap(),
        &["Seed".to_owned(), "Sid".to_owned()]
    );
}

#[test]
fn the_pick_is_remembered_for_that_wording() {
    let rig = rig("pick", Lang::Ko);
    asked(&rig.session.hear("시드한테 보고서 부탁해", true));
    let heard = rig.session.hear("Seed요", true);
    let Heard::Eris { text, .. } = heard else {
        panic!("the picked line goes to Eris, got {heard:?}");
    };
    assert_eq!(text, "Seed한테 보고서 부탁해");
    assert_eq!(words(&rig), [("시드".to_owned(), "Seed".to_owned())]);
    // The same wording again: put right at once, no question.
    let Heard::Eris { text, .. } = rig.session.hear("시드한테 회의록 부탁해", true)
    else {
        panic!("no question the second time");
    };
    assert_eq!(text, "Seed한테 회의록 부탁해");
    // A command slip, picked, runs; the wording then runs it straight away.
    let rig = self::rig("slip", Lang::Ko);
    asked(&rig.session.hear("슬렉 열어", true));
    rig.session.hear("응", true);
    let launch = Call::Launch(Launch::BundleId("com.tinyspeck.slackmacgap".into()));
    assert_eq!(rig.fake.acts(), std::slice::from_ref(&launch));
    rig.session.hear("슬렉 열어", true);
    assert_eq!(rig.fake.acts(), [launch.clone(), launch]);
}

#[test]
fn an_app_answers_to_what_people_call_it_and_a_word_near_that_is_eriss() {
    let rig = rig("called", Lang::Ko);
    for line in ["포토샵으로", "포토샵 열어"] {
        let heard = rig.session.hear(line, true);
        assert!(matches!(heard, Heard::Shown(_)), "{line}: {heard:?}");
    }
    let forward = Call::App(7, AppOp::Activate);
    let open = Call::Launch(Launch::BundleId("com.adobe.Photoshop".into()));
    assert_eq!(rig.fake.acts(), [forward, open]);
    let heard = rig.session.hear("포토샷 열어", true);
    assert!(matches!(heard, Heard::Eris { .. }), "{heard:?}");
}

#[test]
fn no_keeps_the_wording_as_said() {
    let rig = rig("keep", Lang::Ko);
    asked(&rig.session.hear("시드한테 보고서 부탁해", true));
    let Heard::Eris { text, .. } = rig.session.hear("둘 다 아니야", true) else {
        panic!("the line goes on to Eris as said");
    };
    assert_eq!(text, "시드한테 보고서 부탁해");
    assert_eq!(words(&rig), [("시드".to_owned(), "시드".to_owned())]);
    // Not asked about again.
    assert!(matches!(
        rig.session.hear("시드한테 회의록 부탁해", true),
        Heard::Eris { .. }
    ));
}

#[test]
fn that_is_x_teaches_the_word_of_the_line_before() {
    let rig = rig("meant", Lang::Ko);
    // Eris heard a line with a word she did not know as a name, and it went to her.
    assert!(matches!(
        rig.session.hear("무즈 시안 보여 줘", true),
        Heard::Eris { .. }
    ));
    let heard = rig.session.hear("그건 Muse라고 해", true);
    let Heard::Shown(shown) = heard else {
        panic!("expected a line, got {heard:?}");
    };
    assert_eq!(shown.mark, Mark::Done);
    assert_eq!(shown.line, "기억할게요: 무즈 → Muse");
    assert_eq!(words(&rig), [("무즈".to_owned(), "Muse".to_owned())]);
    assert_eq!(
        rig.session.corrected("무즈 시안 보여 줘"),
        "Muse 시안 보여 줘"
    );
    // Nothing near: the word is kept as the person's own.
    let rig = self::rig("word", Lang::Ko);
    rig.session.hear("볼륨 올려", true);
    rig.session.hear("그건 Orbis라고 해", true);
    assert_eq!(words(&rig), [("Orbis".to_owned(), "Orbis".to_owned())]);
}
