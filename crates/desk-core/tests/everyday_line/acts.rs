//! What is done by hand in another app, with no turn of the brain, and what is said of it.

use std::thread;
use std::time::Duration;

use desk_computer::fake::Call;
use desk_sys::clipboard::Marks;
use serde_json::{Value, json};

use super::desk::*;
use super::quick_desk::set_desk;
use super::rig::*;
use super::support::*;

const DO: &str = "endue.computer.do";
const KEYS: &str = "endue.computer.keys";
const SCROLL: &str = "endue.computer.scroll";
const WINDOW: &str = "endue.computer.window";

fn verb(verb: &str, pid: i32) -> Value {
    json!({ "verb": verb, "app": pid.to_string() })
}

fn keys(keys: &str, pid: i32) -> Value {
    json!({ "keys": keys, "app": pid.to_string() })
}

#[test]
fn each_act_is_made_in_the_app_in_front_and_said_in_the_lines_language() {
    let rig = Rig::new("everyday-acts", None);
    let scroll = |by: Value| {
        let mut args = by;
        args["app"] = json!(CHROME.to_string());
        args
    };
    let window = |act: &str| json!({ "act": act, "app": CHROME.to_string() });
    for (line, command, args, said) in [
        (
            "새 탭 열어 줘",
            DO,
            verb("tab.new", CHROME),
            "새 탭을 열었어요.",
        ),
        (
            "탭 닫아 줘",
            DO,
            verb("tab.close", CHROME),
            "탭을 닫았어요.",
        ),
        (
            "다음 탭",
            DO,
            verb("tab.next", CHROME),
            "다음 탭으로 갔어요.",
        ),
        (
            "이전 탭으로 가 줘",
            DO,
            verb("tab.previous", CHROME),
            "이전 탭으로 갔어요.",
        ),
        ("뒤로 가 줘", DO, verb("back", CHROME), "뒤로 갔어요."),
        (
            "앞으로 가 줘",
            DO,
            verb("forward", CHROME),
            "앞으로 갔어요.",
        ),
        (
            "에리스, 새로고침 좀 해 줄래?",
            DO,
            verb("reload", CHROME),
            "새로고침했어요.",
        ),
        (
            "스크롤 내려 줘",
            SCROLL,
            scroll(json!({ "dy": 15 })),
            "아래로 내렸어요.",
        ),
        (
            "위로 올려 줘",
            SCROLL,
            scroll(json!({ "dy": -15 })),
            "위로 올렸어요.",
        ),
        (
            "맨 아래로 내려 줘",
            SCROLL,
            scroll(json!({ "to": "bottom" })),
            "맨 아래로 내렸어요.",
        ),
        (
            "맨 위로",
            SCROLL,
            scroll(json!({ "to": "top" })),
            "맨 위로 올렸어요.",
        ),
        (
            "창 최소화해 줘",
            WINDOW,
            window("minimize"),
            "창을 내려 뒀어요.",
        ),
        ("붙여넣어 줘", KEYS, keys("cmd+v", CHROME), "붙여넣었어요."),
        // The line's own language, whatever the desk's.
        (
            "open a new tab",
            DO,
            verb("tab.new", CHROME),
            "Opened a new tab.",
        ),
        (
            "新しいタブを開いて",
            DO,
            verb("tab.new", CHROME),
            "新しいタブを開きました。",
        ),
        (
            "打开新标签页",
            DO,
            verb("tab.new", CHROME),
            "已打开新标签页。",
        ),
    ] {
        rig.does(line, command, args, said);
    }
    for (language, line, said) in [
        (
            "fr",
            "ouvre un nouvel onglet",
            "J’ai ouvert un nouvel onglet.",
        ),
        ("de", "öffne einen neuen Tab", "Neuen Tab geöffnet."),
    ] {
        set_desk(&rig.desk.core, "language", json!(language));
        rig.does(line, DO, verb("tab.new", CHROME), said);
    }
}

#[test]
fn an_app_that_is_named_gets_it_from_behind_the_one_in_front() {
    let rig = Rig::new("everyday-named", None);
    let own = i32::try_from(std::process::id()).unwrap();
    // From another app, and from the desk's own window: what is typed to her is typed there.
    for front in [MAIL, own] {
        rig.desk.computer.bring_to_front(front);
        for line in [
            "크롬에서 새 탭 열어 줘",
            "크롬 새 탭 열어 줘",
            "크롬 앱에서 새 탭 열어 줘",
        ] {
            rig.does(line, DO, verb("tab.new", CHROME), "새 탭을 열었어요.");
        }
        let down = json!({ "dy": 15, "app": MUSIC.to_string() });
        rig.does("음악에서 스크롤 내려 줘", SCROLL, down, "아래로 내렸어요.");
        for (line, act, pid, said) in [
            (
                "open a new tab in VS Code",
                "tab.new",
                CODE,
                "Opened a new tab.",
            ),
            (
                "VS Code에서 다음 탭",
                "tab.next",
                CODE,
                "다음 탭으로 갔어요.",
            ),
            ("파인더에서 뒤로 가", "back", FINDER, "뒤로 갔어요."),
        ] {
            rig.does(line, DO, verb(act, pid), said);
        }
        // No connector says how it is done in this one.
        rig.brains("Jot에서 새 탭 열어 줘");
    }
}

#[test]
fn an_app_gets_it_by_what_people_call_it_but_by_no_word_that_means_more() {
    let rig = Rig::new("everyday-called", None);
    let down = |pid: i32| json!({ "dy": 15, "app": pid.to_string() });
    for (line, pid) in [
        ("디스코드에서 스크롤 내려 줘", DISCORD),
        ("Cursor에서 스크롤 내려 줘", CURSOR),
    ] {
        rig.does(line, SCROLL, down(pid), "아래로 내렸어요.");
    }
    let left = json!({ "place": "left-half", "app": "Discord" });
    let said = "왼쪽 반으로 옮겼어요.";
    rig.does("디스코드 왼쪽에 둬", "endue.computer.place", left, said);
    // The caret, not the app.
    for line in ["커서 왼쪽에 둬", "커서에서 스크롤 내려 줘", "커서 왼쪽으로"]
    {
        rig.brains(line);
    }
}

#[test]
fn what_came_of_it_is_said() {
    let rig = Rig::new("everyday-came", None);
    let same = "그렇게 했는데 화면은 그대로예요.";
    for (line, answer, said) in [
        ("뒤로 가 줘", came("same"), same),
        (
            "뒤로 가 줘",
            came("unsure"),
            "그렇게 했는데, 됐는지는 화면으로 알 수 없어요.",
        ),
        // One that says nothing of what it saw did what it was asked.
        ("뒤로 가 줘", json!({ "done": true }), "뒤로 갔어요."),
        ("스크롤 내려 줘", came("same"), "더는 움직이지 않아요."),
        ("맨 아래로", came("same"), "더는 움직이지 않아요."),
        (
            "맨 아래로",
            json!({ "outcome": "changed", "end": true }),
            "맨 아래로 내렸어요.",
        ),
        (
            "맨 아래로",
            json!({ "outcome": "changed", "end": false }),
            "많이 움직였는데 아직 끝이 아니에요.",
        ),
        (
            "go back",
            came("same"),
            "I did that, but nothing changed on the screen.",
        ),
    ] {
        let turn = rig.say_as(line, answer.clone(), || ());
        assert_eq!(turn.said, said, "{line}: {answer}");
        assert!(turn.completed && turn.tools[1]["ok"] == true, "{turn:?}");
    }
    assert_eq!(rig.desk.turns(), 0);
}

#[test]
fn keys_that_an_app_has_of_its_own_go_only_where_they_do_what_is_asked() {
    let rig = Rig::new("everyday-keys", None);
    // A page may have a "save" and a "select all" of its own.
    for line in ["저장해 줘", "전체 선택해 줘", "save the file"] {
        rig.brains(line);
    }
    rig.desk.computer.bring_to_front(JOT);
    let save = "저장 단축키(⌘S)를 눌렀어요.";
    rig.does("저장해 줘", KEYS, keys("cmd+s", JOT), save);
    rig.does(
        "전체 선택해 줘",
        KEYS,
        keys("cmd+a", JOT),
        "모두 선택했어요.",
    );
    // No connector says how this app goes back or opens a tab.
    for line in ["새 탭 열어 줘", "뒤로 가 줘", "새로고침해 줘"] {
        rig.brains(line);
    }
    // Mail's says how to send, and nothing of a reload: the chord most apps share answers a mail.
    rig.desk.computer.bring_to_front(MAIL);
    rig.brains("새로고침해 줘");
    rig.brains("메일 새로고침해 줘");
}

#[test]
fn a_copy_is_said_to_be_made_when_the_clipboard_moved() {
    let rig = Rig::new("everyday-copy", None);
    let copy = |line: &str, copied: bool| {
        let turn = rig.say_as(line, json!({}), || {
            if copied {
                rig.clipboard.copy("선택한 글", Marks::default());
            }
        });
        let sent = if line.starts_with('잘') {
            "cmd+x"
        } else {
            "cmd+c"
        };
        assert_eq!(
            turn.invoked,
            [(KEYS.to_owned(), keys(sent, CHROME))],
            "{line}"
        );
        turn.said
    };
    let nothing = "클립보드가 그대로예요. 먼저 원하는 부분을 선택해 주세요.";
    assert_eq!(copy("복사해 줘", false), nothing);
    assert_eq!(copy("복사해 줘", true), "복사했어요.");
    // The same words copied again are a copy too.
    assert_eq!(copy("선택한 거 복사해 줘", true), "복사했어요.");
    assert_eq!(copy("잘라내 줘", false), nothing);
    assert_eq!(copy("잘라내 줘", true), "잘라냈어요.");
    // A clipboard that cannot be counted says nothing against it.
    rig.clipboard.fail_next(1);
    assert_eq!(copy("복사해 줘", false), "복사했어요.");
    assert_eq!(rig.desk.turns(), 0);
}

#[test]
fn it_is_her_act_so_a_no_ends_the_turn_and_a_stop_says_nothing_more() {
    let rig = Rig::new("everyday-asks", None);
    let desk = &rig.desk;
    let core = &desk.core;
    grant(core, COMPUTER, json!({ "permission": "computer:control" }));
    set_desk(core, "eris.approvals", json!("every"));
    let act = |invoked: &Value| {
        let element = json!({ "pid": CHROME, "path": [0, 0] });
        json!({ "element": element, "action": "press", "invocationId": invoked["invocationId"],
            "scope": { "permission": "computer:control" } })
    };
    let before = desk.computer.acts().len();
    for (answer, said, ok) in [
        ("deny", "하지 않았어요.", false),
        ("once", "뒤로 갔어요.", true),
    ] {
        let turn = desk.say_to("뒤로 가 줘", &mut |invoked| {
            let press = || call(core, COMPUTER, "computer.ax.perform", act(invoked));
            match held(core, &desk.deliveries, answer, press).1 {
                Ok(_) => json!({ "result": { "done": true, "outcome": "changed" } }),
                Err(why) => failed(&why.message),
            }
        });
        assert_eq!(
            (turn.said.as_str(), &turn.tools[1]["ok"]),
            (said, &json!(ok))
        );
        assert!(turn.completed && turn.tools.len() == 2, "{turn:?}");
    }
    let acts = desk.computer.acts();
    assert_eq!(acts.len(), before + 1, "the one that was allowed");
    assert!(matches!(acts.last(), Some(Call::Perform(..))));

    let turn = desk.say_to("새 탭 열어 줘", &mut |invoked| {
        let params =
            json!({ "turnId": invoked["turn"], "scope": { "permission": "brain:converse" } });
        assert_eq!(
            call(core, "desk", "brain.stop", params).unwrap()["stopped"],
            true
        );
        failed("the person stopped this")
    });
    assert!(!turn.completed && turn.said.is_empty(), "{turn:?}");
    thread::sleep(Duration::from_millis(300));
    let after = named(&desk.deliveries, "brain.turn");
    assert!(after.is_empty(), "nothing follows the stop: {after:?}");
    assert_eq!(desk.turns(), 0, "no turn of hers follows a no or a stop");
}
