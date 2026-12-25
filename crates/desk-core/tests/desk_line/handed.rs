//! What is the brain's: a line that may be about another window or something else, and one that the
//! person says while they are not at the desk.

use serde_json::json;

use super::page_desk::CHROMES;
use super::rig::{Rig, seen, three, used, window};

#[test]
fn a_line_about_the_windows_is_the_desks_only_while_the_person_is_there() {
    // In Chrome "the windows" are not the desk's.
    let rig = Rig::before("desk-handed-chrome", CHROMES, None);
    rig.speaks("ko");
    for line in [
        "창 다 닫아 줘",
        "화면 정리해 줘",
        "새 창 열어 줘",
        "다음 데스크톱",
    ] {
        rig.brains(line);
    }
    // In the messenger chat of the desk's they see none of it.
    let mut rig = Rig::new("desk-handed-afar");
    rig.speaks("ko");
    rig.seen["afar"] = json!({ "via": "messenger" });
    for line in ["창 다 닫아 줘", "브라우저 창 닫아 줘", "창 닫아 줘"] {
        rig.brains(line);
    }
}

#[test]
fn a_line_that_may_mean_another_window_is_the_brains() {
    let mut rig = Rig::new("desk-handed-which");
    rig.speaks("ko");
    let browser = || window("w1", "d1", "endue.browser", &["환율 계산기"]);
    let notes = |id: &str, title: &str| window(id, "d1", "endue.notes", &[title]);

    // None is in use, and there are two.
    rig.seen = seen(vec![browser(), notes("w2", "장보기")]);
    rig.brains("창 닫아 줘");
    rig.brains("오른쪽 반으로 옮겨 줘");
    // Two go by the name, and so does the computer's own Notes.
    rig.seen = seen(vec![
        used(browser()),
        notes("w2", "장보기"),
        notes("w5", "회의"),
    ]);
    for line in ["메모 닫아 줘", "메모 오른쪽으로 옮겨 줘", "메모로 가 줘"] {
        rig.brains(line);
    }
    // One tab of three may be meant by the name alone.
    let many = window("w2", "d1", "endue.notes", &["장보기", "회의", "할 일"]);
    rig.seen = seen(vec![used(browser()), many]);
    rig.brains("메모 닫아 줘");
    rig.all(r#"메모 창 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요."#);
    rig.all(r#"메모 종료해 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요."#);
    // Of a window that is not in use the desk does not tell which tab shows.
    rig.brains("메모에서 탭 닫아 줘");
    // The one on another desktop is gone to, and nothing else is done with it from here.
    rig.seen = three();
    rig.brains("터미널 닫아 줘");
    rig.brains("터미널 오른쪽으로 옮겨 줘");
    // Nor is the computer's own of that name taken for it.
    let far = window("w2", "d2", "endue.notes", &["장보기"]);
    rig.seen = seen(vec![used(browser()), far]);
    rig.brains("메모 닫아 줘");
}

#[test]
fn a_name_that_may_be_a_things_is_the_brains() {
    let mut rig = Rig::new("desk-handed-thing");
    rig.speaks("ko");
    let network = window("w6", "d1", "endue.network", &["네트워크"]);
    let notes = |title: &str| window("w2", "d1", "endue.notes", &[title]);
    rig.seen = seen(vec![used(network), notes("타이머")]);
    // The network, and the timer.
    for line in ["네트워크 꺼 줘", "네트워크 닫아 줘", "타이머 꺼 줘"] {
        rig.brains(line);
    }
    // That a window is meant these say, or the title, which nothing else goes by.
    rig.all(
        r#"네트워크 창 닫아 줘 | desk.windows.close {"window":"w6"} | 창을 닫았어요.
        타이머 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요."#,
    );
    // A page called what every site has.
    let home = |id: &str| window(id, "d1", "endue.browser", &["홈"]);
    rig.seen = seen(vec![used(home("w1")), notes("장보기")]);
    rig.brains("홈으로 가 줘");
    rig.seen = seen(vec![home("w1"), used(notes("장보기"))]);
    rig.all(r#"홈으로 가 줘 | desk.windows.focus {"window":"w1"} | 그 창으로 갔어요."#);
    // Words that ask for something themselves stay what they are.
    rig.seen = seen(vec![used(home("w1")), notes("소리"), notes("창")]);
    rig.all(
        r#"소리 꺼 줘 | endue.system.mute {"muted":true} | 소리를 껐어요.
        창 닫아 줘 | desk.windows.close {"window":"w1"} | 창을 닫았어요."#,
    );
    // One without a title goes by its app's name alone.
    let mut bare = notes("");
    bare["panes"][0].as_object_mut().unwrap().remove("title");
    rig.seen = seen(vec![used(home("w1")), bare]);
    rig.all(r#"메모 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요."#);
}

#[test]
fn what_the_line_is_said_to_be_about_comes_before_the_window_in_use() {
    let mut rig = Rig::new("desk-handed-about");
    rig.speaks("ko");
    rig.seen["about"] = json!({ "windows": ["w2"] });
    rig.all(r#"이 창 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요."#);
    rig.seen["about"] = json!({ "windows": ["w1", "w2"] });
    rig.brains("이 창 닫아 줘");
    // One that is gone, or on another desktop.
    for id in ["w8", "w3"] {
        rig.seen["about"] = json!({ "windows": [id] });
        rig.brains("이 창 닫아 줘");
    }
    // "All" may be all of those, and the desktops are what they are.
    rig.seen["about"] = json!({ "windows": ["w1", "w2"] });
    rig.brains("창 다 닫아 줘");
    rig.brains("창 바둑판으로 배열해 줘");
    rig.all("다음 데스크톱 | desk.shell.desktop-next | 다음 데스크톱으로 갔어요.");
}

#[test]
fn what_the_desk_does_not_do_in_its_windows_is_the_brains() {
    let mut rig = Rig::new("desk-handed-other");
    rig.speaks("ko");
    for line in [
        "복사해 줘",
        "저장해 줘",
        // The computer's Notes runs, and the desk's is meant.
        "메모에서 붙여넣어 줘",
        // The page is another window's.
        "메모에서 뒤로 가 줘",
    ] {
        rig.brains(line);
    }
    // Two browsers: its command goes to one of them.
    let page = |id: &str, title: &str| window(id, "d1", "endue.browser", &[title]);
    rig.seen = seen(vec![used(page("w1", "환율 계산기")), page("w4", "뉴스")]);
    rig.brains("뒤로 가 줘");
    // One that is out in a window of the computer's may be meant, and would stay open.
    let mut out = page("w4", "뉴스");
    out["out"] = json!({ "x": 0, "y": 0, "w": 800, "h": 600 });
    rig.seen = seen(vec![used(page("w1", "환율 계산기")), out.clone()]);
    rig.brains("창 다 닫아 줘");
    out["focused"] = json!(true);
    rig.seen = seen(vec![out]);
    rig.brains("창 닫아 줘");
}

#[test]
fn an_answer_to_what_she_asked_is_the_brains() {
    let rig = Rig::new("desk-handed-answer");
    rig.speaks("ko");
    // brain-echo says the line back, and that was the last she said.
    rig.brains("창을 정리할까요?");
    rig.brains("창 정리해 줘");
    // One with a name says of itself what it is about.
    rig.brains("메모 창을 닫을까요?");
    rig.all(r#"메모 창 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요."#);
}
