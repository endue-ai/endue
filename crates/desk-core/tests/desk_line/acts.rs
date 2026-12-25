//! What a line asks of the desk's own windows runs the desk's own command, in the window it names or in
//! the one in use.

use super::rig::Rig;

#[test]
fn a_line_that_names_nothing_is_about_the_window_in_use() {
    let rig = Rig::new("desk-line-used");
    rig.speaks("ko");
    rig.all(
        r#"
        창 닫아 줘 | desk.windows.close {"window":"w1"} | 창을 닫았어요.
        이 창 오른쪽으로 옮겨 줘 | desk.windows.fill {"fill":"right","window":"w1"} | 오른쪽 반으로 옮겼어요.
        창 왼쪽 반으로 놔 줘 | desk.windows.fill {"fill":"left","window":"w1"} | 왼쪽 반으로 옮겼어요.
        창 최대화해 줘 | desk.windows.fill {"fill":"full","window":"w1"} | 화면에 꽉 채웠어요.
        창 원래 크기로 돌려 줘 | desk.windows.fill {"fill":"none","window":"w1"} | 창을 원래 크기로 돌렸어요.
        창 최소화해 줘 | desk.windows.put-away {"window":"w1"} | 창을 서랍에 넣었어요.
        새 탭 열어 줘 | desk.windows.new-tab {"window":"w1"} | 새 탭을 열었어요.
        탭 닫아 줘 | desk.windows.close-tab {"tab":"p1","window":"w1"} | 탭을 닫았어요.
        뒤로 가 줘 | endue.browser.back | 뒤로 갔어요.
        앞으로 가 줘 | endue.browser.forward | 앞으로 갔어요.
        새로고침해 줘 | endue.browser.reload | 새로고침했어요.
        아래로 내려 줘 | endue.browser.scroll {"to":"down"} | 아래로 내렸어요.
        맨 위로 올려 줘 | endue.browser.scroll {"to":"top"} | 맨 위로 올렸어요.
        이 창만 빼고 다 닫아 줘 | desk.windows.close-all {"except":["w1"]} | 다른 창을 모두 닫았어요.
        "#,
    );
}

#[test]
fn a_line_that_names_a_window_is_about_that_one() {
    let rig = Rig::new("desk-line-named");
    rig.speaks("ko");
    // The computer's own Notes runs too: at the desk its name is the desk's.
    rig.all(
        r#"
        메모 오른쪽으로 옮겨 줘 | desk.windows.fill {"fill":"right","window":"w2"} | 오른쪽 반으로 옮겼어요.
        메모 창 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요.
        메모 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요.
        장보기 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요.
        메모 종료해 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요.
        메모 최소화해 줘 | desk.windows.put-away {"window":"w2"} | 창을 서랍에 넣었어요.
        메모로 가 줘 | desk.windows.focus {"window":"w2"} | 그 창으로 갔어요.
        터미널로 이동해 줘 | desk.windows.focus {"window":"w3"} | 그 창으로 갔어요.
        메모만 크게 보여 줘 | desk.windows.feature {"windows":["w2"]} | 그 창만 남기고 나머지는 서랍에 넣었어요.
        메모 빼고 다 닫아 줘 | desk.windows.close-all {"except":["w2"]} | 다른 창을 모두 닫았어요.
        브라우저에서 뒤로 가 줘 | endue.browser.back | 뒤로 갔어요.
        메모에서 새 탭 열어 줘 | desk.windows.new-tab {"window":"w2"} | 새 탭을 열었어요.
        "#,
    );
}

#[test]
fn a_line_about_all_the_windows_or_the_desktops_is_the_desks() {
    let rig = Rig::new("desk-line-all");
    rig.speaks("ko");
    rig.all(
        r#"
        화면 바둑판으로 만들어 | desk.windows.tile | 창을 바둑판으로 배열했어요.
        창 계단식으로 배열해 줘 | desk.windows.cascade | 창을 계단식으로 배열했어요.
        창 정리해 줘 | desk.windows.tidy | 창을 정리했어요.
        창 배치 원래대로 돌려줘 | desk.windows.restore-arrangement | 창을 이전 배치로 되돌렸어요.
        열려 있는 창 다 닫아 줘 | desk.windows.close-all | 창을 모두 닫았어요.
        닫은 창 다시 열어 줘 | desk.windows.reopen | 닫은 창을 다시 열었어요.
        새 창 열어 줘 | desk.windows.new | 새 창을 열었어요.
        다음 데스크톱 | desk.shell.desktop-next | 다음 데스크톱으로 갔어요.
        이전 데스크톱으로 가 줘 | desk.shell.desktop-previous | 이전 데스크톱으로 갔어요.
        데스크톱 2번으로 가 줘 | desk.shell.desktop-go {"desktop":2} | 데스크톱을 바꿨어요.
        새 데스크톱 만들어 줘 | desk.shell.desktop-new | 새 데스크톱을 만들었어요.
        "#,
    );
}

#[test]
fn every_language_of_the_desks_asks_for_it() {
    let rig = Rig::new("desk-line-languages");
    for (language, lines) in [
        (
            "en",
            r#"
            close this window | desk.windows.close {"window":"w1"} | Closed the window.
            tile the windows | desk.windows.tile | Tiled the windows.
            go to the next desktop | desk.shell.desktop-next | On the next desktop.
            close Notes | desk.windows.close {"window":"w2"} | Closed the window.
            switch to Terminal | desk.windows.focus {"window":"w3"} | Here it is.
            "#,
        ),
        (
            "ja",
            r#"
            ウィンドウを閉じて | desk.windows.close {"window":"w1"} | ウィンドウを閉じました。
            ウィンドウを整理して | desk.windows.tidy | ウィンドウを整理しました。
            次のデスクトップに移動して | desk.shell.desktop-next | 次のデスクトップに移りました。
            "#,
        ),
        (
            "zh",
            r#"
            关闭窗口 | desk.windows.close {"window":"w1"} | 已关闭窗口。
            平铺窗口 | desk.windows.tile | 已平铺窗口。
            切换到下一个桌面 | desk.shell.desktop-next | 已切换到下一个桌面。
            "#,
        ),
        (
            "fr",
            r#"
            Ferme la fenêtre | desk.windows.close {"window":"w1"} | J’ai fermé la fenêtre.
            Ferme toutes les fenêtres | desk.windows.close-all | J’ai fermé toutes les fenêtres.
            Va au bureau 2 | desk.shell.desktop-go {"desktop":2} | J’ai changé de bureau.
            "#,
        ),
        (
            "de",
            r#"
            Schließ das Fenster | desk.windows.close {"window":"w1"} | Fenster geschlossen.
            Räum die Fenster auf | desk.windows.tidy | Die Fenster sind aufgeräumt.
            Geh zu Terminal | desk.windows.focus {"window":"w3"} | Da ist es.
            "#,
        ),
    ] {
        rig.speaks(language);
        rig.all(lines);
    }
}
