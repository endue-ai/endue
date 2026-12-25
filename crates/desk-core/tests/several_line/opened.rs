//! What a line opens and then goes on in: it is waited for, and what follows is done there. Presses, and
//! what is opened before them, go in one call.

use std::sync::Arc;
use std::thread;
use std::time::Duration;

use desk_computer::Computer;
use desk_computer::screen::WindowScope;
use serde_json::json;

use super::page_desk::{SAFARI, me};
use super::rig::*;

/// The process a closed app starts as.
const STARTED: i32 = 10000;

#[test]
fn what_follows_an_opening_is_done_in_what_was_opened() {
    for (at, (line, then)) in [
        ("사파리 열고 새 탭 열어 줘", "do 10000 tab.new"),
        ("사파리 열고 왼쪽 반에 놔 줘", "place Safari left-half"),
        ("사파리 열고 화면 캡처해 줘", "screenshot"),
        // Nothing needs it to be up.
        ("사파리 열고 와이파이 꺼 줘", "wifi false"),
        ("open Safari and open a new tab", "do 10000 tab.new"),
        ("Safariを開いて新しいタブを開いて", "do 10000 tab.new"),
    ]
    .into_iter()
    .enumerate()
    {
        let rig = Rig::new(&format!("several-opened-{at}"));
        let turn = rig.say(line);
        let expected = format!("open {SAFARI}; {then}");
        assert_eq!(ran(&turn), expected, "{line}: {turn:?}");
        assert!(turn.completed && rig.desk.turns() == 0, "{line}: {turn:?}");
    }
}

#[test]
fn an_app_that_takes_its_time_is_waited_for_until_it_shows_a_window() {
    let rig = Rig::new("several-slow");
    let mut in_a_window = false;
    let turn = rig.say_but("사파리 열고 새 탭 열어 줘", &mut |command, _| {
        let computer = Arc::clone(&rig.desk.computer);
        if command != "open" {
            let windows = computer.windows(WindowScope::All).unwrap();
            in_a_window = windows.iter().any(|window| window.pid == STARTED);
            return None;
        }
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(120));
            // It is in front, and shows nothing yet.
            computer.starts(SAFARI).unwrap();
            thread::sleep(Duration::from_millis(120));
            shows(&computer, SAFARI);
        });
        Some(json!({ "result": { "done": true } }))
    });
    assert_eq!(ran(&turn), format!("open {SAFARI}; do {STARTED} tab.new"));
    assert_eq!(turn.said, "다 했어요.");
    assert!(in_a_window, "a tab is opened in a window");
}

#[test]
fn presses_go_in_one_call_with_what_is_opened_before_them() {
    let rig = Rig::new("several-presses");
    rig.all(
        "다 했어요.",
        r#"
저장 누르고 닫기 눌러 줘 | steps [{"press":"저장"},{"press":"닫기"}]
크롬에서 로그인 누르고 결제하기 눌러 줘 | steps Google Chrome [{"press":"로그인"},{"press":"결제하기"}]
슬랙 열고 로그인 눌러 줘 | steps [{"open":"Slack"},{"press":"로그인"}]
슬랙 열고 슬랙에서 로그인 눌러 줘 | steps [{"open":"Slack"},{"press":"로그인"}]
슬랙 열고 로그인 누르고 확인 눌러 줘 | steps [{"open":"Slack"},{"press":"로그인"},{"press":"확인"}]
유튜브 열고 로그인 눌러 줘 | steps com.google.Chrome [{"open":"https://www.youtube.com/"},{"press":"로그인"}]
새 탭 열고 로그인 눌러 줘 | do 501 tab.new; steps Google Chrome [{"press":"로그인"}]
로그인 누르고 새로고침해 줘 | steps [{"press":"로그인"}]; do 501 reload
와이파이 끄고 로그인 눌러 줘 | wifi false; steps [{"press":"로그인"}]"#,
    );
    rig.speaks("en");
    rig.all(
        "All done.",
        r#"
press Save then click Close | steps [{"press":"Save"},{"press":"Close"}]
open Slack and click Sign in | steps [{"open":"Slack"},{"press":"Sign in"}]"#,
    );
}

#[test]
fn each_page_of_a_line_is_opened_where_the_others_are() {
    let rig = Rig::new("several-pages");
    rig.all(
        "다 했어요.",
        "
유튜브랑 네이버 열어 줘 | open com.google.Chrome https://www.youtube.com/; open com.google.Chrome https://www.naver.com/
유튜브 열고 와이파이 꺼 줘 | open com.google.Chrome https://www.youtube.com/; wifi false
슬랙 열고 유튜브 열어 줘 | open Slack; open com.google.Chrome https://www.youtube.com/
유튜브에서 고양이 검색하고 슬랙 열어 줘 | open com.google.Chrome https://www.youtube.com/results?search_query=%EA%B3%A0%EC%96%91%EC%9D%B4; open Slack
사파리 연 다음에 유튜브 들어가 줘 | open com.apple.Safari; open com.apple.Safari https://www.youtube.com/",
    );
}

#[test]
fn at_the_desk_one_page_opens_in_the_desks_own_browser_and_several_in_the_computers() {
    let rig = Rig::before("several-pages-desk", me(), None);
    rig.all(
        "다 했어요.",
        "
유튜브 열고 와이파이 꺼 줘 | open endue.browser; go https://www.youtube.com/ false; wifi false
유튜브랑 네이버 열어 줘 | open com.google.Chrome https://www.youtube.com/; open com.google.Chrome https://www.naver.com/",
    );
}
