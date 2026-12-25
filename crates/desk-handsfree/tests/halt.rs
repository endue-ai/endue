//! Acceptance tests of #1280 (JV-10): "stop everything" stops what the session does, as "stop"
//! does, and tells its caller once; "resume" tells it too; a stop from elsewhere drops what waits.

use std::fs;
use std::sync::Arc;

use desk_computer::fake::FakeComputer;
use desk_computer::{Action, Control, Verdict};
use desk_handsfree::{Everything, Heard, NoScreen, Session};
use desk_memory::learned::LocalLessons;
use desk_spoken::{Lang, Mark, builtin};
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
    let dir =
        std::env::temp_dir().join(format!("desk-handsfree-halt-{name}-{}", std::process::id()));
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

fn mark(heard: &Heard) -> Mark {
    match heard {
        Heard::Shown(shown) | Heard::Eris { shown, .. } | Heard::Ask(shown) => shown.mark,
        Heard::Quiet => panic!("nothing was shown"),
    }
}

#[test]
fn stop_everything_raises_the_stop_and_says_so() {
    let rig = rig("stop");
    // A restart waits for a yes: "stop everything" drops it.
    rig.session.hear("재시동", true);
    assert_eq!(mark(&rig.session.hear("전부 멈춰", true)), Mark::Done);
    assert!(rig.control.stop_flag().is_raised());
    assert_eq!(rig.session.took_everything(), Some(Everything::Stop));
    assert_eq!(rig.session.took_everything(), None, "told once");
    // "Stop" is taken as well, so the caller stops what else acts on the computer.
    assert!(rig.session.took_stop());
    // The yes that would have answered the restart is now a line for Eris.
    assert!(matches!(rig.session.hear("응", true), Heard::Eris { .. }));

    assert_eq!(mark(&rig.session.hear("재개해", true)), Mark::Done);
    assert_eq!(rig.session.took_everything(), Some(Everything::Resume));
    assert!(!rig.session.took_stop(), "resuming stops nothing");
}

#[test]
fn a_stop_from_elsewhere_drops_what_waits() {
    let rig = rig("elsewhere");
    rig.session.hear("재시동", true);
    rig.session.stop_now();
    assert!(rig.control.stop_flag().is_raised());
    assert!(matches!(rig.session.hear("응", true), Heard::Eris { .. }));
    assert_eq!(rig.session.took_everything(), None);
}
