//! Lines about the windows of the person's agents (ADR 1001): every one of them, so many, and what is
//! near them and is not.

use super::tests::asked;
use super::*;

const OPEN: &str = "desk.windows.open-agents";
const CLOSE: &str = "desk.windows.close-agents";

#[test]
fn every_agent_is_opened_however_it_is_asked() {
    for (lang, lines) in [
        (
            Lang::Ko,
            &[
                "에이전트 다 열어 줘",
                "에이전트를 전부 다 띄워줘",
                "모든 에이전트 열어 줘",
                "내 에이전트들 싹 다 열어 줄래?",
                "에이전트 전체 열어",
                "에리스, 에이전트 좀 모두 열어 주세요.",
                "에이전트 창 다 켜 줘",
                "전체 에이전트 화면 보여 줘",
                "모든 에이전트의 창을 띄워 줘",
            ][..],
        ),
        (
            Lang::En,
            &[
                "open all agents",
                "Can you open up all of my agents, please?",
                "bring up every agent",
                "open all the agents' windows",
                "open every agent's window",
                "open my agent windows",
            ],
        ),
        (
            Lang::Ja,
            &[
                "エージェントを全部開いて",
                "すべてのエージェントを開いてください",
                "全てのエージェントのウィンドウを表示して",
            ],
        ),
        (
            Lang::Zh,
            &[
                "打开所有智能体",
                "把智能体都打开",
                "请打开全部代理窗口",
                "把所有agent的窗口都打开",
            ],
        ),
        (
            Lang::Fr,
            &[
                "Ouvre tous les agents",
                "Peux-tu ouvrir tous mes agents ?",
                "Affiche les fenêtres de mes agents",
            ],
        ),
        (
            Lang::De,
            &[
                "Öffne alle Agenten",
                "Mach alle meine Agenten auf",
                "Kannst du alle Agentenfenster öffnen?",
                "Zeig mir die Fenster aller Agenten",
            ],
        ),
    ] {
        for line in lines {
            assert_eq!(asked(line, lang), OPEN, "{line}");
        }
    }
}

#[test]
fn so_many_agents_are_opened_by_the_number_as_it_is_said() {
    for (lang, number, lines) in [
        (
            Lang::Ko,
            3,
            &[
                "에이전트 3개 열어 줘",
                "에이전트 세 개만 더 띄워 줘",
                "에이전트를 삼 개 열어줘",
                "3개의 에이전트 열어 줘",
                "에이전트 창 3개 켜 줘",
                "에이전트 세 명 열어 줘",
                "에이전트 셋 열어 줘",
            ][..],
        ),
        (
            Lang::Ko,
            1,
            &[
                "에이전트 하나 열어 줘",
                "에이전트 하나만 더 열어 줘",
                "에이전트 한 개 열어 줘",
                "에이전트 창 하나 띄워 줘",
            ],
        ),
        (
            Lang::Ko,
            2,
            &["에이전트 둘 열어 줘", "에이전트 두개 열어줘"],
        ),
        (Lang::Ko, 12, &["에이전트 12개 열어 줘"]),
        (Lang::Ko, 0, &["에이전트 0개 열어 줘"]),
        (
            Lang::En,
            3,
            &[
                "open three agents",
                "open 3 more agents please",
                "bring up three of my agents",
                "open 3 agent windows",
            ],
        ),
        (
            Lang::En,
            1,
            &[
                "open one agent",
                "open another agent",
                "open one more agent",
            ],
        ),
        (
            Lang::Ja,
            3,
            &[
                "エージェントを3つ開いて",
                "エージェントをあと三つ開いて",
                "3体のエージェントを開いて",
            ],
        ),
        (
            Lang::Ja,
            1,
            &["エージェントをもう一つ開いて", "エージェントをひとつ開いて"],
        ),
        (
            Lang::Zh,
            3,
            &["打开三个智能体", "再打开3个agent", "打开三个代理窗口"],
        ),
        (
            Lang::Fr,
            3,
            &["ouvre trois agents", "Ouvre-moi 3 de mes agents"],
        ),
        (Lang::Fr, 1, &["ouvre un autre agent"]),
        (
            Lang::De,
            3,
            &[
                "Öffne drei Agenten",
                "Mach noch 3 Agenten auf",
                "drei weitere Agenten öffnen",
            ],
        ),
        (Lang::De, 1, &["öffne noch einen Agenten"]),
    ] {
        for line in lines {
            assert_eq!(asked(line, lang), format!("{OPEN} {number}"), "{line}");
        }
    }
}

#[test]
fn the_agents_windows_are_closed_all_at_once() {
    for (lang, lines) in [
        (
            Lang::Ko,
            &[
                "에이전트 다 닫아 줘",
                "에이전트 창 모두 꺼 줘",
                "모든 에이전트 닫아",
                "열려 있는 에이전트 다 닫아줘",
                "에이전트 창만 전부 닫아 줘",
            ][..],
        ),
        (
            Lang::En,
            &[
                "close all agents",
                "close every agent window",
                "close the agents' windows",
            ],
        ),
        (
            Lang::Ja,
            &[
                "エージェントを全部閉じて",
                "すべてのエージェントのウィンドウを閉じて",
            ],
        ),
        (Lang::Zh, &["关闭所有智能体窗口", "把智能体窗口都关掉"]),
        (
            Lang::Fr,
            &["Ferme tous les agents", "ferme les fenêtres des agents"],
        ),
        (
            Lang::De,
            &["Schließ alle Agenten", "Mach alle Agentenfenster zu"],
        ),
    ] {
        for line in lines {
            assert_eq!(asked(line, lang), CLOSE, "{line}");
        }
    }
}

#[test]
fn windows_that_were_just_named_are_tiled_without_a_word_for_them() {
    for (lang, line) in [
        (Lang::Ko, "바둑판으로 배열해 줘"),
        (Lang::Ko, "바둑판식으로 정렬해줘"),
        (Lang::Ko, "나란히 놔 줘"),
        (Lang::En, "tile them"),
        (Lang::En, "put them side by side"),
        (Lang::En, "lay them out in a grid"),
        (Lang::Ja, "タイル状に並べて"),
        (Lang::Ja, "横に並べてください"),
        (Lang::Zh, "平铺"),
        (Lang::Zh, "把它们并排显示"),
        (Lang::Fr, "mets-les côte à côte"),
        (Lang::De, "ordne sie nebeneinander an"),
    ] {
        assert_eq!(asked(line, lang), "desk.windows.tile", "{line}");
    }
}

#[test]
fn what_may_be_about_the_app_a_list_or_the_agents_themselves_is_none() {
    for (lang, line) in [
        // The app, which another reader opens by its name.
        (Lang::Ko, "에이전트 열어 줘"),
        (Lang::Ko, "에이전트들 열어 줘"),
        (Lang::Ko, "에이전트 창 열어 줘"),
        (Lang::Ko, "에이전트 다 켜 줘"),
        (Lang::Ko, "에이전트 다 꺼 줘"),
        (Lang::Ko, "에이전트 다 보여 줘"),
        (Lang::Ko, "에이전트 몇 개 열어 줘"),
        (Lang::Ko, "에이전트 3개 닫아 줘"),
        (Lang::Ko, "에이전트 3 열어 줘"),
        (Lang::Ko, "에이전트 새로 하나 만들어 줘"),
        (Lang::Ko, "에이전트 다 열지 마"),
        (Lang::Ko, "에이전트 다 열려 있어?"),
        (Lang::Ko, "에이전트 다 열고 바둑판으로 배열해 줘"),
        (Lang::Ko, "바둑판 만들어 줘"),
        (Lang::Ko, "그리드로 보여 줘"),
        (Lang::En, "open my agents"),
        (Lang::En, "open the agents"),
        (Lang::En, "open an agent"),
        (Lang::En, "show me all my agents"),
        (Lang::En, "open all agents in Chrome"),
        (Lang::En, "don't open all agents"),
        (Lang::En, "put them in a folder"),
        (Lang::Ja, "エージェントを開いて"),
        (Lang::Ja, "すべてのエージェントを表示して"),
        (Lang::Zh, "打开智能体"),
        (Lang::Zh, "打开代理"),
        (Lang::Zh, "关闭所有智能体"),
        (Lang::Zh, "关闭智能体窗口"),
        (Lang::Fr, "ouvre les agents"),
        (Lang::Fr, "ouvre un agent"),
        (Lang::De, "öffne die Agenten"),
    ] {
        assert_eq!(asked(line, lang), "none", "{line}");
    }
}
