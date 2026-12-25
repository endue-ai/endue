//! A line that opens the person's agents, by name, so many or every one, and one that closes them (ADR
//! 1001). The desk's command names those there are.

use serde_json::{Value, json};

use super::page_desk::{CHROMES, OPEN as COMPUTERS, YOUTUBE};
use super::rig::{Rig, ran, seen, used, window};

const OPEN: &str = "desk.windows.open-agents";
/// What the bar has: the two programs, and the person's own by every shape of a name.
const BAR: &[&str] = &[
    "Ada (ada-1)",
    "Ada (ada-2)",
    "Claude Code",
    "Codex",
    "Research Agent",
    "Slack",
    "Things",
    "YouTube",
    "[Team] 마케팅 에이전트 🚀",
    "[Team] 번역",
    "메모",
    "사진",
    "회의록 에이전트",
];

/// The desk with `bar` on it, as its command tells of it.
fn with(tag: &str, bar: &[&str]) -> Rig {
    let rig = Rig::new(tag);
    rig.speaks("ko");
    rig.agents(bar);
    rig
}

fn opens(line: &str, agent: &str) -> String {
    let args = json!({ "agents": [agent] });
    format!("{line} | {OPEN} {args} | 열었어요.")
}

#[test]
fn every_agent_or_so_many_open_in_one_act_and_she_says_how_many() {
    let rig = with("desk-agents-many", BAR);
    let answer = |opened: &[&str], left: u32| json!({ "result": { "opened": opened, "open": [], "left": left } });
    let three = answer(&["a", "b", "c"], 0);
    rig.all_with(
        r#"
        에이전트 다 열어 줘 | desk.windows.open-agents | 에이전트 3개를 열었어요.
        모든 에이전트 창 띄워 줘 | desk.windows.open-agents | 에이전트 3개를 열었어요.
        에이전트 3개 열어 줘 | desk.windows.open-agents {"count":3} | 에이전트 3개를 열었어요.
        에이전트 세 개만 더 열어 줘 | desk.windows.open-agents {"count":3} | 에이전트 3개를 열었어요.
        open all my agents | desk.windows.open-agents | Agents opened: 3.
        "#,
        &three,
    );
    for (language, lines) in [
        (
            "en",
            r#"open three agents | desk.windows.open-agents {"count":3} | Agents opened: 3."#,
        ),
        (
            "ja",
            r#"エージェントを3つ開いて | desk.windows.open-agents {"count":3} | エージェントを3件開きました。"#,
        ),
        (
            "zh",
            r#"打开三个智能体 | desk.windows.open-agents {"count":3} | 已打开 3 个智能体。"#,
        ),
        (
            "fr",
            r#"Ouvre tous les agents | desk.windows.open-agents | Agents ouverts : 3."#,
        ),
        (
            "de",
            r#"Öffne drei Agenten | desk.windows.open-agents {"count":3} | Geöffnete Agenten: 3."#,
        ),
    ] {
        rig.speaks(language);
        rig.all_with(lines, &three);
    }
    rig.speaks("ko");
    // There was none to open, and more than one call opens.
    rig.all_with(
        "에이전트 다 열어 줘 | desk.windows.open-agents | 에이전트가 모두 열려 있어요.",
        &answer(&[], 0),
    );
    rig.all_with(
        "에이전트 다 열어 줘 | desk.windows.open-agents | 에이전트 2개를 열었어요. 아직 6개가 더 있어요.",
        &answer(&["a", "b"], 6),
    );
}

#[test]
fn an_agent_opens_by_the_name_a_line_has_for_it() {
    let rig = with("desk-agents-named", BAR);
    let team = "[Team] 마케팅 에이전트 🚀";
    let lines = [
        ("코덱스 열어 줘", "Codex"),
        ("코덱스 창 띄워 줘", "Codex"),
        ("클로드 코드 좀 열어 줄래?", "Claude Code"),
        ("마케팅 에이전트 열어 줘", team),
        ("마케팅에이전트창열어줘", team),
        ("번역 열어 줘", "[Team] 번역"),
        ("번역 에이전트 열어 줘", "[Team] 번역"),
        ("회의록 에이전트 열어 줘", "회의록 에이전트"),
        // One that is named as an app, a site or a thing is.
        ("메모 에이전트 열어 줘", "메모"),
        ("유튜브 에이전트 열어 줘", "YouTube"),
        ("사진 에이전트 열어 줘", "사진"),
        ("슬랙 에이전트 열어 줘", "Slack"),
        // The one on the bar, though the computer has two apps of that name.
        ("Things 열어 줘", "Things"),
    ];
    rig.all(&lines.map(|(line, agent)| opens(line, agent)).join("\n"));
    rig.speaks("en");
    rig.all(
        r#"open the research agent | desk.windows.open-agents {"agents":["Research Agent"]} | Opened it.
        open Codex | desk.windows.open-agents {"agents":["Codex"]} | Opened it."#,
    );
}

#[test]
fn an_app_or_a_page_of_the_name_is_not_passed_over() {
    let rig = with("desk-agents-apps", BAR);
    // Many an agent is named after the site it works with.
    rig.all(&format!(
        r#"
        메모 열어 줘 | desk.apps.open {{"app":"endue.notes"}} | 열었어요.
        슬랙 열어 줘 | {COMPUTERS} {{"app":"Slack"}} | 열었어요.
        슬랙 앱 열어 줘 | {COMPUTERS} {{"app":"Slack"}} | 열었어요.
        유튜브 열어 줘 | {COMPUTERS} {{"url":"{YOUTUBE}"}} | 열었어요.
        "#
    ));
    // What is said without the word for an agent may be a document, a picture or a wish for music.
    for line in ["회의록 열어 줘", "마케팅 열어 줘", "사진 열어 줘"] {
        rig.brains(line);
    }
    // Two are called that, and "켜 줘" may be about the agent itself.
    for line in [
        "에이다 에이전트 열어 줘",
        "ada 에이전트 열어 줘",
        "ada 열어 줘",
        "마케팅 에이전트 켜 줘",
        "번역 에이전트 실행해 줘",
        "번역 켜 줘",
        "없는 에이전트 열어 줘",
        "에이전트 0개 열어 줘",
        "에이전트 3개 닫아 줘",
    ] {
        rig.brains(line);
    }
}

#[test]
fn away_from_the_desk_an_agent_is_meant_where_nothing_else_is() {
    let rig = Rig::before("desk-agents-away", CHROMES, None);
    rig.speaks("ko");
    rig.agents(BAR);
    let lines = [
        ("코덱스 열어 줘", "Codex"),
        ("마케팅 에이전트 열어 줘", "[Team] 마케팅 에이전트 🚀"),
        ("슬랙 에이전트 열어 줘", "Slack"),
    ];
    rig.all(&lines.map(|(line, agent)| opens(line, agent)).join("\n"));
    rig.all(&format!(
        r#"슬랙 열어 줘 | {COMPUTERS} {{"app":"Slack"}} | 열었어요."#
    ));
    // The windows of Chrome's may be meant by it.
    for line in [
        "에이전트 다 열어 줘",
        "에이전트 3개 열어 줘",
        "사진 열어 줘",
    ] {
        rig.brains(line);
    }
}

#[test]
fn a_desk_that_names_no_agent_leaves_the_name_to_the_brain() {
    // None on the bar, more than the command names, or an older desk.
    let rig = Rig::new("desk-agents-none");
    rig.speaks("ko");
    for line in ["코덱스 열어 줘", "마케팅 에이전트 열어 줘"] {
        rig.brains(line);
    }
    rig.agents(&[]);
    rig.brains("코덱스 열어 줘");
    // One that came since is known at once, and one that went is not any more.
    rig.agents(&["Codex"]);
    rig.all(&opens("코덱스 열어 줘", "Codex"));
    rig.agents(&["Ada"]);
    rig.brains("코덱스 열어 줘");
}

#[test]
fn the_agents_windows_close_and_the_others_stay() {
    let mut rig = with("desk-agents-close", BAR);
    rig.all(
        "에이전트 다 닫아 줘 | desk.windows.close-agents | 에이전트 창을 모두 닫았어요.
        에이전트 창만 전부 꺼 줘 | desk.windows.close-agents | 에이전트 창을 모두 닫았어요.",
    );
    // The desk knows that none is there, and says it in its own language.
    let none = "이 데스크톱에는 닫을 에이전트 창이 없습니다";
    let failed = json!({ "error": { "code": "failed", "message": none } });
    rig.all_with(
        &format!("에이전트 다 닫아 줘 | desk.windows.close-agents | {none}"),
        &failed,
    );
    let turn = rig.say("close all agents", &failed);
    assert_eq!(ran(&turn), "desk.windows.close-agents");
    assert!(turn.said.contains("close all agents"), "{turn:?}");
    rig.seen = seen(vec![window("w3", "d2", "endue.terminal", &["zsh"])]);
    rig.all("에이전트 다 닫아 줘 |  | 이 데스크톱에는 열린 창이 없어요.");
}

#[test]
fn the_windows_that_opened_are_what_the_line_goes_on_with() {
    let mut rig = with("desk-agents-several", BAR);
    let opened = json!({ "result": { "opened": ["a", "b", "c"], "open": [], "left": 0 } });
    let (codex, claude) = (
        r#"desk.windows.open-agents {"agents":["Codex"]}"#,
        r#"desk.windows.open-agents {"agents":["Claude Code"]}"#,
    );
    let lines = format!(
        r#"
        에이전트 3개 열고 바둑판으로 배열해 줘 | desk.windows.open-agents {{"count":3}}; desk.windows.tile | 다 했어요.
        에이전트 다 열고 창 정리해 줘 | desk.windows.open-agents; desk.windows.tidy | 다 했어요.
        에이전트 다 닫고 새 창 열어 줘 | desk.windows.close-agents; desk.windows.new | 다 했어요.
        창 다 닫고 에이전트 3개 열어 줘 | desk.windows.close-all; desk.windows.open-agents {{"count":3}} | 다 했어요.
        코덱스랑 클로드 코드 열어 줘 | {codex}; {claude} | 다 했어요.
        코덱스 열고 오른쪽 반으로 옮겨 줘 | {codex}; desk.windows.fill {{"fill":"right"}} | 다 했어요.
        "#
    );
    rig.all_with(&lines, &opened);
    rig.speaks("en");
    rig.all_with(
        r#"open three agents and tile them | desk.windows.open-agents {"count":3}; desk.windows.tile | All done."#,
        &opened,
    );
    rig.speaks("ko");
    // Which window is in use once they are closed, nobody can tell.
    for line in [
        "에이전트 다 닫고 창 오른쪽 반으로 옮겨 줘",
        "에이전트 다 열고 보고서 써 줘",
    ] {
        rig.brains(line);
    }
    // Nor where the desk does not say what opened, or none did of those there are.
    let first = "에이전트 3개 열고 바둑판으로 배열해 줘";
    for answer in [
        json!({ "result": {} }),
        json!({ "result": { "opened": [], "open": [], "left": 3 } }),
    ] {
        let turn = rig.say(first, &answer);
        assert_eq!(ran(&turn), r#"desk.windows.open-agents {"count":3}"#);
        assert!(turn.said.contains(first), "{turn:?}");
        let told = &rig.desk.told()[0].text;
        assert!(told.contains("desk_windows_open-agents"), "{told}");
    }
    // With none on the desk there is one to tile by then.
    rig.seen = seen(vec![]);
    rig.all_with(lines.lines().nth(1).unwrap(), &opened);
    rig.seen = seen(vec![used(window("w1", "d1", "endue.browser", &["뉴스"]))]);
    let refused: Value =
        json!({ "error": { "code": "failed", "message": "열 에이전트가 없습니다" } });
    rig.all_with(
        "에이전트 다 열어 줘 | desk.windows.open-agents | 열 에이전트가 없습니다",
        &refused,
    );
}
