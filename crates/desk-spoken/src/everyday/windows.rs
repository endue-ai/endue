//! Lines about the desk's own windows and its desktops (ADR 0999): what they ask for, and what is
//! near them and is not.

use super::tests::asked;
use super::*;

#[test]
fn a_line_asks_for_what_the_desk_does_with_its_windows() {
    for (lang, act, lines) in [
        (
            Lang::Ko,
            "desk.windows.tile",
            &[
                "화면을 바둑판으로 만들어",
                "윈도우 바둑판으로 구성해봐",
                "열린 창들을 그리드로 정렬해 줘",
                "창 나란히 놔 줘",
                "에리스, 창 좀 바둑판식으로 배열해 줄래?",
            ][..],
        ),
        (
            Lang::Ko,
            "desk.windows.cascade",
            &["창 계단식으로 배열해 줘"],
        ),
        (
            Lang::Ko,
            "desk.windows.tidy",
            &["화면 정리해", "창 깔끔하게 정리해 줘", "창 정리 좀 해 줘"],
        ),
        (
            Lang::Ko,
            "desk.windows.as-before",
            &["창 배치 원래대로 돌려줘", "배치 아까대로 해 줘"],
        ),
        (
            Lang::Ko,
            "desk.windows.close-all",
            &[
                "창 다 닫아 줘",
                "열려있는 창 전부 닫아",
                "지금 열린 화면 모두 닫아줘",
                "모든 창 닫아 줘",
            ],
        ),
        (
            Lang::Ko,
            "desk.windows.close-others",
            &["이 창만 빼고 다 닫아 줘", "다른 창 다 닫아 줘"],
        ),
        (
            Lang::Ko,
            "desk.windows.reopen",
            &["방금 닫은 창 다시 열어 줘", "닫은 창 열어 줘"],
        ),
        (
            Lang::Ko,
            "computer.window.new",
            &["새 창 열어 줘", "신규 창 하나 띄워 줘"],
        ),
        (
            Lang::Ko,
            "computer.window.restore",
            &["창 원래 크기로 돌려 줘", "창 최대화 풀어 줘"],
        ),
        (
            Lang::Ko,
            "desk.desktop.next",
            &["다음 데스크톱으로 가 줘", "데스크톱 오른쪽 이동"],
        ),
        (
            Lang::Ko,
            "desk.desktop.previous",
            &["이전 데스크톱", "왼쪽 데스크탑으로 넘어가"],
        ),
        (
            Lang::Ko,
            "desk.desktop.go 2",
            &[
                "데스크톱 2번으로 가 줘",
                "2번 데스크톱 보여 줘",
                "데스크톱 이번",
            ],
        ),
        (
            Lang::Ko,
            "desk.desktop.new",
            &["새 데스크톱 만들어 줘", "데스크톱 하나 더 추가해 줘"],
        ),
        (
            Lang::En,
            "desk.windows.tile",
            &[
                "tile the windows",
                "put all my windows side by side, please",
            ],
        ),
        (
            Lang::En,
            "desk.windows.tidy",
            &["Can you tidy up the windows?", "clean the screen up"],
        ),
        (
            Lang::En,
            "desk.windows.close-all",
            &["close all windows", "close every open window"],
        ),
        (
            Lang::En,
            "desk.windows.close-others",
            &[
                "close all the other windows",
                "close everything but this window",
            ],
        ),
        (
            Lang::En,
            "desk.windows.reopen",
            &[
                "reopen the last closed window",
                "open the window I just closed again",
            ],
        ),
        (
            Lang::En,
            "desk.desktop.go 3",
            &["go to desktop 3", "switch to desktop number three"],
        ),
        (
            Lang::Ja,
            "desk.windows.close-all",
            &[
                "ウィンドウを全部閉じて",
                "すべてのウィンドウを閉じてください",
            ],
        ),
        (
            Lang::Ja,
            "desk.windows.tidy",
            &["ウィンドウを整理して", "画面を片付けてくれる？"],
        ),
        (
            Lang::Ja,
            "desk.desktop.go 2",
            &["2番のデスクトップに移動して"],
        ),
        (
            Lang::Zh,
            "desk.windows.tile",
            &["把所有窗口平铺", "平铺窗口"],
        ),
        (
            Lang::Zh,
            "desk.windows.close-others",
            &["关闭其他窗口", "把其他窗口都关掉"],
        ),
        (Lang::Zh, "desk.desktop.next", &["切换到下一个桌面"]),
        (
            Lang::Fr,
            "desk.windows.close-all",
            &[
                "Ferme toutes les fenêtres",
                "Peux-tu fermer toutes mes fenêtres ?",
            ],
        ),
        (Lang::Fr, "desk.desktop.go 2", &["Va au bureau 2"]),
        (
            Lang::De,
            "desk.windows.tidy",
            &["Räum die Fenster auf", "Kannst du die Fenster aufräumen?"],
        ),
        (
            Lang::De,
            "desk.windows.close-others",
            &["Schließ alle anderen Fenster"],
        ),
    ] {
        for line in lines {
            assert_eq!(asked(line, lang), act, "{line}");
        }
    }
}

#[test]
fn a_window_is_named_in_what_leaves_only_that_one() {
    for (lang, line, act) in [
        (Lang::Ko, "크롬만 크게 보여 줘", "desk.windows.only"),
        (
            Lang::Ko,
            "크롬 창 빼고 다 닫아 줘",
            "desk.windows.close-others",
        ),
        (Lang::En, "show only the Chrome window", "desk.windows.only"),
        (
            Lang::En,
            "close everything except Chrome",
            "desk.windows.close-others",
        ),
        (Lang::De, "Zeig nur das Chrome Fenster", "desk.windows.only"),
        (Lang::Zh, "只显示访达窗口", "desk.windows.only"),
    ] {
        let named = asked(line, lang);
        assert!(named.starts_with(&format!("{act} in ")), "{line}: {named}");
    }
    // What goes by no window's name is none, whatever is left of the line.
    for line in [
        "메모만 크게 보여 줘",
        "메모 빼고 다 닫아 줘",
        "이것만 보여 줘",
    ] {
        assert_eq!(asked(line, Lang::Ko), "none", "{line}");
    }
}

#[test]
fn what_may_be_about_files_other_programs_or_more_is_none() {
    for (lang, line) in [
        (Lang::Ko, "정리해 줘"),
        (Lang::Ko, "바탕화면 정리해 줘"),
        (Lang::Ko, "데스크톱 정리해 줘"),
        (Lang::Ko, "맥 창 바둑판으로 정렬해 줘"),
        (Lang::Ko, "다 닫아 줘"),
        (Lang::Ko, "탭 다 닫아 줘"),
        (Lang::Ko, "창 원래대로 돌려 줘"),
        (Lang::Ko, "화면 원래대로 해 줘"),
        (Lang::Ko, "화면 왼쪽으로 이동"),
        (Lang::Ko, "창 다 닫지 마"),
        (Lang::Ko, "창 다 닫았어?"),
        (Lang::Ko, "창 정리하는 법 알려 줘"),
        (Lang::Ko, "창 정리하고 크롬 열어 줘"),
        (Lang::Ko, "다음 데스크톱에 메모 열어 줘"),
        (Lang::Ko, "데스크톱 지워 줘"),
        (Lang::Ko, "데스크톱 300번으로 가 줘"),
        (Lang::En, "clean up my desktop"),
        (Lang::En, "close everything"),
        (Lang::En, "open the window"),
        (Lang::En, "open a window"),
        (Lang::En, "don't close all windows"),
        (Lang::En, "how do I tile the windows?"),
        (Lang::En, "put the windows in a folder"),
        (Lang::Ja, "デスクトップを整理して"),
        (Lang::Zh, "整理桌面"),
        (Lang::Fr, "range mon bureau"),
        (Lang::Fr, "ouvre la fenêtre"),
        (Lang::De, "räum den Schreibtisch auf"),
        (Lang::De, "öffne das Fenster"),
    ] {
        assert_eq!(asked(line, lang), "none", "{line}");
    }
}
