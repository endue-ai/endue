//! What is the brain's: a line that may mean more than its words, an app no act of hers reaches, and
//! an act that came to nothing, which it is told of.

use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;
use serde_json::{Value, json};

use super::desk::*;
use super::quick_desk::{MODEL, set_desk};
use super::rig::*;
use super::support::*;

const DO: &str = "endue.computer.do";

fn verb(verb: &str, pid: i32) -> Value {
    json!({ "verb": verb, "app": pid.to_string() })
}

#[test]
fn an_act_that_comes_to_nothing_is_the_brains_with_what_was_tried() {
    let rig = Rig::new("everyday-tried", None);
    let line = "뒤로 가 줘";
    let not = json!({ "done": false, "why": "no step did it", "app": "Google Chrome" });
    let turn = rig.say_as(line, not.clone(), || ());
    assert_eq!(turn.invoked, [(DO.to_owned(), verb("back", CHROME))]);
    assert!(turn.completed && turn.said.contains(line), "{turn:?}");
    assert!(turn.tools.is_empty(), "no step of hers yet: {turn:?}");
    let told = rig.desk.told();
    assert_eq!((told.len(), told[1].text.as_str()), (2, line));
    for part in [
        r#"endue_computer_do {"app":"501","verb":"back"}"#,
        "no step did it",
    ] {
        assert!(told[0].text.contains(part), "{part}: {}", told[0].text);
    }
    // One that failed says why, and the next line is another request.
    let turn = rig.desk.say(line, &failed("no window to work in"));
    assert!(
        turn.said.contains(line) && turn.tools.is_empty(),
        "{turn:?}"
    );
    assert!(rig.desk.told()[0].text.contains("no window to work in"));
    rig.brains("오늘 뭐 하지");
    // What an app answers goes with a line only as the person lets it.
    set_desk(&rig.desk.core, "eris.context", json!(false));
    rig.say_as(line, not, || ());
    assert_eq!(rig.desk.told().len(), 1, "the line alone");
}

#[test]
fn the_desk_itself_and_the_apps_the_person_keeps_are_not_worked_in() {
    let rig = Rig::new("everyday-kept", None);
    let own = i32::try_from(std::process::id()).unwrap();
    for front in [own, SECRETS] {
        rig.desk.computer.bring_to_front(front);
        for line in [
            "새 탭 열어 줘",
            "스크롤 내려 줘",
            "창 닫아 줘",
            "붙여넣어 줘",
        ] {
            rig.brains(line);
        }
    }
    rig.brains("1Password 종료해 줘");
    rig.desk.computer.bring_to_front(CHROME);
    for list in ["eris.context-skip", "eris.seen-skip"] {
        set_desk(&rig.desk.core, list, json!("com.google.Chrome"));
        rig.brains("뒤로 가 줘");
        rig.brains("크롬에서 뒤로 가 줘");
        set_desk(&rig.desk.core, list, json!(""));
    }
    let done = json!({ "outcome": "changed" });
    let turn = rig.say_as("뒤로 가 줘", done, || ());
    assert_eq!(turn.said, "뒤로 갔어요.");
}

#[test]
fn a_line_that_may_mean_more_or_answers_her_is_the_brains() {
    let rig = Rig::new("everyday-more", None);
    for line in [
        "새 탭 열어서 어제 보던 기사 찾아 줘",
        "탭 다 닫아 줘",
        "닫아 줘",
        "취소해 줘",
        "저장하지 마",
        "뒤로 갔어?",
        "다음 페이지",
        "메일에서 새 탭 열고 저장해 줘",
    ] {
        rig.brains(line);
    }
    // She asked, and the line has the word she asked with: an answer. brain-echo says the line back.
    rig.desk.computer.bring_to_front(JOT);
    let said = |line: &str| rig.say_as(line, json!({ "outcome": "changed" }), || ());
    let save = "저장 단축키(⌘S)를 눌렀어요.";
    assert_eq!(said("저장해 줘").said, save);
    rig.brains("변경한 내용을 저장할까요?");
    let turns = rig.desk.turns();
    let until = Instant::now() + Duration::from_secs(5);
    loop {
        // What she says is written down beside the turn, a moment after it ends.
        let turn = said("저장해 줘");
        if turn.invoked.is_empty() {
            assert!(turn.said.contains("저장해 줘"), "{turn:?}");
            break;
        }
        assert!(
            Instant::now() < until,
            "her question is not heard: {turn:?}"
        );
        rig.brains("변경한 내용을 저장할까요?");
        thread::sleep(Duration::from_millis(50));
    }
    assert!(rig.desk.turns() > turns);
    // Another word than hers, or an app that is named, is another request.
    rig.brains("변경한 내용을 저장할까요?");
    thread::sleep(Duration::from_millis(300));
    assert_eq!(said("크롬에서 뒤로 가 줘").said, "뒤로 갔어요.");
}

#[test]
fn a_desk_whose_computer_app_is_off_or_lacks_the_command_does_nothing_itself() {
    let rig = Rig::new("everyday-off", None);
    let gone = json!({ "id": DO });
    call(&rig.desk.core, COMPUTER, "cmd.unregister", gone).unwrap();
    rig.brains("새 탭 열어 줘");
    let scroll = json!({ "dy": 15, "app": CHROME.to_string() });
    rig.does(
        "스크롤 내려 줘",
        "endue.computer.scroll",
        scroll,
        "아래로 내렸어요.",
    );
    set_enabled(&rig.desk.core, COMPUTER, false);
    for line in [
        "새 탭 열어 줘",
        "스크롤 내려 줘",
        "창 닫아 줘",
        "이 창 왼쪽에 붙여 줘",
    ] {
        rig.brains(line);
    }
}

#[test]
fn the_decision_model_picks_an_act_for_words_no_table_has() {
    let decisions = Arc::new(FakeDecisions::failing());
    let rig = Rig::new("everyday-picked", Some(Arc::clone(&decisions)));
    let pick = |row: &str, app: Option<(&str, f64)>| {
        let action = ("action", row, 0.95);
        let app = app.map(|(app, sure)| ("app", app, sure));
        let answers: Vec<_> = [action].into_iter().chain(app).collect();
        decisions.set(Decision::picked(MODEL, &answers));
    };
    // What the tables read is not asked about.
    let asked = decisions.asked().len();
    rig.does("뒤로 가 줘", DO, verb("back", CHROME), "뒤로 갔어요.");
    assert_eq!(decisions.asked().len(), asked);

    pick("computer.back", None);
    let line = "아까 보던 페이지로 다시 가고 싶어";
    rig.does(line, DO, verb("back", CHROME), "뒤로 갔어요.");
    assert_eq!(decisions.asked().len(), asked + 1);
    // As sure as it is of it, it is done only where the act is what it is called.
    rig.desk.computer.bring_to_front(MAIL);
    rig.brains(line);
    let own = i32::try_from(std::process::id()).unwrap();
    rig.desk.computer.bring_to_front(own);
    rig.brains(line);
    // Unsure of it, it is the brain's.
    rig.desk.computer.bring_to_front(CHROME);
    decisions.set(Decision::picked(MODEL, &[("action", "computer.back", 0.5)]));
    rig.brains(line);
}
