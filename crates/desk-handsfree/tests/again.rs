//! Acceptance tests of #1309 (JV-02c): "계속해" and "다시 말해" are lines for her, not acts on
//! the computer; while everything is halted "계속해" resumes it all (JV-10).

use std::fs;
use std::sync::Arc;

use desk_computer::fake::FakeComputer;
use desk_computer::{Action, Control, Verdict};
use desk_handsfree::{Everything, Heard, NoScreen, Session};
use desk_memory::learned::LocalLessons;
use desk_spoken::{Lang, builtin};
use desk_sys::system::fake::FakeSystem;

struct Rig {
    control: Arc<Control>,
    session: Session,
    dir: std::path::PathBuf,
}

impl Drop for Rig {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn rig(name: &str) -> Rig {
    let dir = std::env::temp_dir().join(format!(
        "desk-handsfree-again-{name}-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    let control = Arc::new(Control::new(Arc::new(FakeComputer::new()), |_: &Action| {
        Verdict::Allow
    }));
    let lessons = Arc::new(LocalLessons::open(&dir).expect("the lessons open"));
    let session = Session::new(
        Lang::Ko,
        Arc::clone(&control),
        builtin().expect("the connectors read"),
        lessons,
        Arc::new(FakeSystem::new()),
        Arc::new(NoScreen),
    );
    Rig {
        control,
        session,
        dir,
    }
}

fn to_her(heard: &Heard) -> Option<&str> {
    match heard {
        Heard::Eris { text, .. } => Some(text),
        _ => None,
    }
}

#[test]
fn go_on_and_say_again_go_to_her() {
    let rig = rig("her");
    for line in ["계속해", "다시 말해"] {
        let heard = rig.session.hear(line, true);
        assert_eq!(to_her(&heard), Some(line), "{heard:?}");
        assert!(!rig.session.took_stop(), "{line} stops nothing");
        assert_eq!(rig.session.took_everything(), None, "{line}");
        assert!(!rig.control.stop_flag().is_raised());
    }
}

#[test]
fn go_on_while_halted_resumes_everything() {
    let rig = rig("halted");
    // Halted by the caller (a key, a typed line): "계속해" resumes it all.
    rig.session.set_halted(true);
    assert!(matches!(rig.session.hear("계속해", true), Heard::Shown(_)));
    assert_eq!(rig.session.took_everything(), Some(Everything::Resume));
    // Resumed, the words go on with her answer again.
    rig.session.set_halted(false);
    assert_eq!(to_her(&rig.session.hear("계속해", true)), Some("계속해"));
    // Halted by its own words, the session knows it without being told.
    rig.session.hear("전부 멈춰", true);
    assert_eq!(rig.session.took_everything(), Some(Everything::Stop));
    assert!(matches!(rig.session.hear("계속해", true), Heard::Shown(_)));
    assert_eq!(rig.session.took_everything(), Some(Everything::Resume));
    assert_eq!(to_her(&rig.session.hear("계속해", true)), Some("계속해"));
}
