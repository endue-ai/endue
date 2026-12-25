//! A line that asks for several things, some of them of the desk's own windows.

use super::rig::Rig;

const DONE: &str = "다 했어요.";

#[test]
fn each_thing_is_done_where_the_one_before_it_left_the_desk() {
    let rig = Rig::new("desk-several");
    rig.speaks("ko");
    let open = r#"desk.apps.open {"app":"endue.terminal"}"#;
    for (line, runs) in [
        (
            "메모 왼쪽에 놓고 브라우저 오른쪽에 놔 줘",
            r#"desk.windows.fill {"fill":"left","window":"w2"}; desk.windows.fill {"fill":"right","window":"w1"}"#,
        ),
        (
            "메모 닫고 창 정리해 줘",
            r#"desk.windows.close {"window":"w2"}; desk.windows.tidy"#,
        ),
        (
            "창 다 닫고 새 창 열어 줘",
            "desk.windows.close-all; desk.windows.new",
        ),
        (
            "다음 데스크톱으로 가고 창 정리해 줘",
            "desk.shell.desktop-next; desk.windows.tidy",
        ),
        // In the window it was just done in, the one that was just gone to, and the one just opened.
        (
            "새 탭 열고 새로고침해 줘",
            r#"desk.windows.new-tab {"window":"w1"}; endue.browser.reload"#,
        ),
        (
            "메모로 가고 새 탭 열어 줘",
            r#"desk.windows.focus {"window":"w2"}; desk.windows.new-tab {"window":"w2"}"#,
        ),
        (
            "새 창 열고 창 오른쪽 반으로 옮겨 줘",
            r#"desk.windows.new; desk.windows.fill {"fill":"right"}"#,
        ),
    ] {
        rig.all(&format!("{line} | {runs} | {DONE}"));
    }
    // The desk's own app comes up in front.
    rig.all(&format!(
        r#"터미널 열고 창 왼쪽 반으로 놔 줘 | {open}; desk.windows.fill {{"fill":"left"}} | {DONE}"#
    ));
    // The computer's own goes on beside it.
    rig.all(&format!(
        r#"창 정리하고 크롬 열어 줘 | desk.windows.tidy; endue.computer.open {{"app":"Google Chrome"}} | {DONE}"#
    ));
}

#[test]
fn a_line_that_is_not_sure_from_end_to_end_is_the_brains() {
    let rig = Rig::new("desk-several-brain");
    rig.speaks("ko");
    for line in [
        // One would hide the other.
        "메모 왼쪽에 놓고 브라우저 왼쪽에 놔 줘",
        // Which window is in use by then, nobody can tell.
        "창 닫고 창 오른쪽 반으로 옮겨 줘",
        "탭 닫고 새로고침해 줘",
        // On the next desktop another window may go by the name.
        "다음 데스크톱으로 가고 메모 닫아 줘",
        // A new window of Chrome's.
        "크롬 열고 새 창 열어 줘",
        "크롬 열고 창 정리해 줘",
        // There is nothing it would do.
        "데스크톱 9번으로 가고 새 창 열어 줘",
        // The picture may be meant.
        "화면 캡처하고 창 닫아 줘",
    ] {
        rig.brains(line);
    }
    // In English the name at the end may be meant by all of it.
    rig.speaks("en");
    rig.brains("open a new tab and close Notes");
}
