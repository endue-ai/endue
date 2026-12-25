//! What she says where an act did not do all it was for: there was nothing there to act on, which the
//! desk knows before anything runs, or its command says so.

use serde_json::{Value, json};

use super::rig::{Rig, ran, seen, used, window};

fn browser(titles: &[&str]) -> Value {
    used(window("w1", "d1", "endue.browser", titles))
}

#[test]
fn what_there_is_nothing_to_act_on_for_is_told_at_once_and_nothing_runs() {
    let mut rig = Rig::new("desk-told-nothing");
    rig.speaks("ko");
    let elsewhere = window("w3", "d2", "endue.terminal", &["zsh"]);
    let mut away = window("w4", "d1", "endue.notes", &["장보기"]);
    away["hidden"] = json!(true);
    // Those on another desktop and in the drawer are not there to act on.
    rig.seen = seen(vec![elsewhere, away]);
    rig.all(
        "창 닫아 줘 |  | 이 데스크톱에는 열린 창이 없어요.
        새 탭 열어 줘 |  | 이 데스크톱에는 열린 창이 없어요.
        창 다 닫아 줘 |  | 이 데스크톱에는 열린 창이 없어요.
        화면 정리해 줘 |  | 이 데스크톱에는 열린 창이 없어요.
        이 창만 빼고 다 닫아 줘 |  | 이 데스크톱에는 열린 창이 없어요.
        close all windows |  | There is no window on this desktop.
        새 창 열어 줘 | desk.windows.new | 새 창을 열었어요.",
    );
    rig.seen = seen(vec![browser(&["환율 계산기"])]);
    rig.seen["desktops"] = json!([{ "id": "d1", "name": "1", "current": true }]);
    rig.seen["closed"] = json!([]);
    rig.all(
        "이 창만 빼고 다 닫아 줘 |  | 창이 하나뿐이에요.
        브라우저만 크게 보여 줘 |  | 창이 하나뿐이에요.
        다음 탭으로 가 줘 |  | 이 창에는 탭이 하나뿐이에요.
        이전 데스크톱 |  | 데스크톱이 하나뿐이에요.
        데스크톱 2번으로 가 줘 |  | 데스크톱은 1번까지 있어요.
        데스크톱 0번으로 가 줘 |  | 데스크톱은 1번까지 있어요.
        닫은 창 다시 열어 줘 |  | 최근에 닫은 창이 없어요.",
    );
    // A runtime that tells of neither has them asked for.
    for told in ["desktops", "closed"] {
        rig.seen.as_object_mut().unwrap().remove(told);
    }
    rig.all(
        r#"닫은 창 다시 열어 줘 | desk.windows.reopen | 닫은 창을 다시 열었어요.
        다음 데스크톱 | desk.shell.desktop-next | 다음 데스크톱으로 갔어요.
        데스크톱 2번으로 가 줘 | desk.shell.desktop-go {"desktop":2} | 데스크톱을 바꿨어요."#,
    );
}

#[test]
fn the_tabs_and_the_page_are_those_of_the_window_in_use() {
    let mut rig = Rig::new("desk-told-tabs");
    rig.speaks("ko");
    rig.seen = seen(vec![browser(&["환율 계산기", "뉴스", "지도"])]);
    rig.all(
        r#"다음 탭으로 가 줘 | desk.display.next-tab | 다음 탭으로 갔어요.
        이전 탭 | desk.display.previous-tab | 이전 탭으로 갔어요.
        탭 닫아 줘 | desk.windows.close-tab {"tab":"p1","window":"w1"} | 탭을 닫았어요."#,
    );
}

#[test]
fn what_the_command_answers_is_what_she_says() {
    let rig = Rig::new("desk-told-answers");
    rig.speaks("ko");
    let said = |line: &str, result: Value| {
        let turns = rig.desk.turns();
        let turn = rig.say(line, &json!({ "result": result }));
        assert!(turn.completed, "{line}: {turn:?}");
        assert_eq!(rig.desk.turns(), turns, "{line}: no brain: {turn:?}");
        turn.said
    };
    let kept = json!({ "closed": 1, "kept": ["w2"] });
    let left = "저장하지 않은 창은 열어 뒀어요.";
    assert_eq!(said("창 다 닫아 줘", kept.clone()), left);
    assert_eq!(said("브라우저 빼고 다 닫아 줘", kept), left);
    let all = json!({ "closed": 2, "kept": [] });
    assert_eq!(said("창 다 닫아 줘", all), "창을 모두 닫았어요.");
    // The person was asked about what is not saved, and keeps it.
    let still = "아직 닫히지 않았어요. 앱이 저장할지 묻고 있을 수 있어요.";
    assert_eq!(said("메모 닫아 줘", json!({ "closed": false })), still);
    // What still runs a program went into the drawer with it.
    let away = "프로그램이 실행 중인 창은 닫지 않고 서랍에 넣었어요. 프로그램은 계속 실행돼요.";
    let one = json!({ "window": "w2", "closed": false, "away": true });
    assert_eq!(said("메모 닫아 줘", one.clone()), away);
    assert_eq!(said("탭 닫아 줘", one), away);
    let some = json!({ "closed": 1, "kept": [], "away": ["w2"] });
    assert_eq!(said("창 다 닫아 줘", some), away);
    let both = json!({ "closed": 0, "kept": ["w1"], "away": ["w2"] });
    assert_eq!(said("창 다 닫아 줘", both), left);
    let end = "더는 움직이지 않아요.";
    assert_eq!(said("아래로 내려 줘", json!({ "moved": false })), end);
}

#[test]
fn why_an_act_did_nothing_is_said_in_the_desks_words_or_the_brain_is_told() {
    let rig = Rig::new("desk-told-why");
    rig.speaks("ko");
    let failed = |why: &str| json!({ "error": { "code": "failed", "message": why } });
    let turns = rig.desk.turns();
    let turn = rig.say("화면 정리해 줘", &failed("정리할 창이 없어요."));
    assert_eq!(
        (turn.said.as_str(), turn.completed),
        ("정리할 창이 없어요.", true)
    );
    assert_eq!(rig.desk.turns(), turns, "no brain: {turn:?}");
    for (line, command, answer) in [
        // The desk speaks Korean, and these words English.
        (
            "tidy up the windows",
            "desk.windows.tidy",
            failed("정리할 창이 없어요."),
        ),
        // What another of its commands says is not for people.
        (
            "창 오른쪽 반으로 옮겨 줘",
            r#"desk.windows.fill {"fill":"right","window":"w1"}"#,
            failed("no window w1 here"),
        ),
        // It holds no more of them.
        (
            "새 데스크톱 만들어 줘",
            "desk.shell.desktop-new",
            json!({ "result": null }),
        ),
    ] {
        let turn = rig.say(line, &answer);
        assert_eq!(ran(&turn), command, "{line}");
        assert!(turn.completed && turn.said.contains(line), "{turn:?}");
        let told = &rig.desk.told()[0].text;
        let name = command.split(' ').next().unwrap().replace('.', "_");
        assert!(told.contains(&name), "{line}: {name} was tried: {told}");
    }
}
