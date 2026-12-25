//! What an act closes: she says that it is closed once it is gone, and no sooner.

use std::time::{Duration, Instant};

use desk_computer::Computer;
use desk_computer::screen::WindowScope;
use serde_json::json;

use super::desk::*;
use super::rig::*;

const WINDOW: &str = "endue.computer.window";
const QUIT: &str = "endue.computer.quit";

#[test]
fn a_window_is_said_to_be_closed_once_it_is_gone() {
    let rig = Rig::new("everyday-close", None);
    let computer = &rig.desk.computer;
    let mut others = computer.windows(WindowScope::All).unwrap();
    others.retain(|window| window.pid != CHROME);
    let shows = |ids: &[u32]| {
        let own = ids.iter().map(|id| window(*id, CHROME, true));
        computer.set_windows(others.iter().cloned().chain(own).collect());
    };
    let close = |line: &str, after: &[u32]| {
        let turn = rig.say_as(line, came("changed"), || shows(after));
        let args = json!({ "act": "close", "app": CHROME.to_string() });
        assert_eq!(turn.invoked, [(WINDOW.to_owned(), args)], "{line}");
        turn.said
    };
    let open = "아직 닫히지 않았어요. 앱이 저장할지 묻고 있을 수 있어요.";
    shows(&[1, 21]);
    assert_eq!(close("창 닫아 줘", &[21]), "창을 닫았어요.");
    // The one window it shows is what "Chrome" is; the app asks whether to save.
    let start = Instant::now();
    assert_eq!(close("크롬 닫아 줘", &[21]), open);
    assert!(
        start.elapsed() >= Duration::from_secs(2),
        "it is waited for"
    );
    // A sheet that came with it is no window that went.
    assert_eq!(close("이 창 닫아 줘", &[21, 22]), open);
    assert_eq!(close("close this window", &[]), "Closed the window.");
    // With none or more than one the words may mean another, or all of them.
    let turns = rig.desk.turns();
    for shown in [&[][..], &[1, 21][..]] {
        shows(shown);
        rig.brains("크롬 닫아 줘");
    }
    assert_eq!(rig.desk.turns(), turns + 2);
}

#[test]
fn an_app_is_said_to_be_quit_once_it_runs_no_more() {
    let rig = Rig::new("everyday-quit", None);
    let computer = &rig.desk.computer;
    let quit = |pid: i32| json!({ "app": pid.to_string() });
    let turn = rig.say_as("크롬 꺼 줘", json!({}), || ());
    assert_eq!(turn.invoked, [(QUIT.to_owned(), quit(CHROME))]);
    assert_eq!(
        turn.said,
        "아직 닫히지 않았어요. 앱이 저장할지 묻고 있을 수 있어요."
    );
    let turn = rig.say_as("크롬 종료해 줘", json!({}), || {
        computer.quits(CHROME);
    });
    assert_eq!(
        (turn.said.as_str(), rig.desk.turns()),
        ("앱을 종료했어요.", 0)
    );
    // It runs no more: whatever it is now, it is not this.
    rig.brains("크롬 종료해 줘");
    // "Music" is music, and its app only where the line says so.
    rig.desk.went_to_brain("사진 닫아 줘");
    let turn = rig.say_as("음악 앱 꺼 줘", json!({}), || {
        computer.quits(MUSIC);
    });
    assert_eq!(turn.invoked, [(QUIT.to_owned(), quit(MUSIC))]);
    assert_eq!(turn.said, "앱을 종료했어요.");
    // The Finder cannot quit: she offers to close its windows.
    rig.brains("파인더 종료해 줘");
}
