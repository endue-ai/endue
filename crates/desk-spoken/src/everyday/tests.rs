use super::*;
use crate::App;
use std::collections::BTreeSet;

fn written(lang: Lang) -> &'static str {
    match lang {
        Lang::Ko => include_str!("ko.txt"),
        Lang::En => include_str!("en.txt"),
        Lang::Ja => include_str!("ja.txt"),
        Lang::Zh => include_str!("zh.txt"),
        Lang::Fr => include_str!("fr.txt"),
        Lang::De => include_str!("de.txt"),
    }
}

/// Each way to ask in the table of `lang`, with the act it is written for.
fn ways(lang: Lang) -> impl Iterator<Item = (Act, String)> {
    let lines = written(lang).lines().filter(|line| !line.starts_with('#'));
    let acts = lines.filter_map(|line| line.split_once(" | "));
    acts.filter(|(act, _)| !["before", "after", "drop"].contains(act))
        .flat_map(|(act, ways)| ways_of(ways).into_iter().map(|way| (Act::read(act), way)))
}

fn context() -> Context {
    let app = |bundle: &str, names: &[&str]| App {
        bundle: bundle.to_owned(),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    };
    Context {
        apps: vec![
            app("com.google.Chrome", &["Google Chrome", "Chrome", "크롬"]),
            app("com.apple.finder", &["Finder", "파인더", "访达"]),
            app("com.microsoft.VSCode", &["Code", "VS Code"]),
        ],
        ..Context::default()
    }
}

/// What a line asks for, as a table writes it, and in which app.
pub(super) fn asked(line: &str, desk: Lang) -> String {
    let Some(said) = everyday(line, desk, &context()) else {
        return "none".to_owned();
    };
    let on = said.on.map(|on| if on { " on" } else { " off" });
    let number = said.number.map(|number| format!(" {number}"));
    let app = said.app.map(|app| format!(" in {}", app.name));
    [
        said.act.to_owned(),
        on.unwrap_or_default().to_owned(),
        number.unwrap_or_default(),
        app.unwrap_or_default(),
    ]
    .concat()
}

#[test]
fn each_way_in_a_table_asks_for_the_act_it_is_written_for() {
    let zed = App {
        bundle: "dev.zed.Zed".to_owned(),
        names: vec!["Zed".to_owned()],
    };
    let context = Context {
        apps: vec![zed],
        ..Context::default()
    };
    for lang in Lang::ALL {
        for (act, way) in ways(lang) {
            assert_eq!(
                way.matches('{').count().max(1),
                1,
                "{way}: one slot at most"
            );
            let line = way.replace("{}", "Zed").replace("{n}", "30");
            let said = read(&line, lang, &context)
                .unwrap_or_else(|| panic!("{lang:?}: {line} asks for {act:?}"));
            assert_eq!((said.act, said.on), (act.key, act.on), "{lang:?}: {line}");
            let number = way.contains("{n}").then_some(30).or(act.number);
            assert_eq!(said.number, number, "{lang:?}: {line}");
            assert_eq!(said.app.is_some(), way.contains("{}"), "{line}");
        }
    }
}

#[test]
fn the_tables_ask_for_the_same_acts_in_the_same_shape() {
    let shape = |lang| -> BTreeSet<(&str, bool, bool)> {
        ways(lang)
            .map(|(act, way)| {
                let number = act.number.is_some() || way.contains("{n}");
                // One window or any, and so many agents or all, is a matter of the words, not of the act.
                let either = ["computer.window.close", "desk.windows.open-agents"];
                let number = number && !either.contains(&act.key);
                (act.key, act.on.is_some(), number)
            })
            .collect()
    };
    let korean = shape(Lang::Ko);
    assert!(korean.len() > 30, "{korean:?}");
    let keys: BTreeSet<&str> = korean.iter().map(|(key, ..)| *key).collect();
    assert_eq!(keys.len(), korean.len(), "an act always takes the same");
    for lang in Lang::ALL {
        assert_eq!(shape(lang), korean, "{lang:?}");
        let table = table(lang);
        assert!(
            !table.before.is_empty() && !table.after.is_empty(),
            "{lang:?}"
        );
        for word in [&table.before, &table.after, &table.drop]
            .into_iter()
            .flatten()
        {
            assert_eq!(*word, normalize(word), "{lang:?}: as a line is compared");
        }
    }
}

#[test]
fn a_line_asks_for_it_however_it_is_put() {
    for (lang, line, act) in [
        (Lang::Ko, "새 탭 열어 줘", "computer.tab.new"),
        (Lang::Ko, "새탭열어줘", "computer.tab.new"),
        (Lang::Ko, "에리스, 새 탭 좀 열어 줄래?", "computer.tab.new"),
        (Lang::Ko, "뒤로 가 줘", "computer.back"),
        (Lang::Ko, "뒤로", "computer.back"),
        (Lang::Ko, "새로고침 한번 해 줘", "computer.reload"),
        (Lang::Ko, "스크롤 조금만 내려 줘", "computer.scroll.down"),
        (Lang::Ko, "이제 맨 위로 올려 줘.", "computer.scroll.top"),
        (Lang::Ko, "창 하나 닫아 줘", "none"),
        (Lang::Ko, "여기 전체 선택해 줘", "computer.select-all"),
        (Lang::Ko, "저장해 놔", "computer.save"),
        (Lang::Ko, "볼륨 삼십으로 해 줘", "system.volume.set 30"),
        (Lang::Ko, "볼륨 30%", "system.volume.set 30"),
        (Lang::Ko, "소리 최대로 올려", "system.volume.set 100"),
        (Lang::Ko, "와이파이 다시 켜 줘", "system.wifi on"),
        (Lang::Ko, "Wi-Fi 꺼 줘", "system.wifi off"),
        (Lang::Ko, "노래 멈춰 줘", "system.play-pause"),
        (Lang::Ko, "화면 캡처해 줘", "system.screenshot"),
        (Lang::Ko, "맥 전체를 다크 모드로 바꿔 줘", "system.dark"),
        (
            Lang::En,
            "Could you open a new tab, please?",
            "computer.tab.new",
        ),
        (
            Lang::En,
            "hey Eris, can you scroll down a bit?",
            "computer.scroll.down",
        ),
        (Lang::En, "go back", "computer.back"),
        (Lang::En, "Refresh the page now", "computer.reload"),
        (
            Lang::En,
            "set the volume to fifty percent",
            "system.volume.set 50",
        ),
        (Lang::En, "turn the Wi-Fi off", "system.wifi off"),
        (Lang::En, "pause", "system.play-pause"),
        (Lang::En, "Switch the whole Mac to dark mode", "system.dark"),
        (Lang::Ja, "新しいタブを開いてください", "computer.tab.new"),
        (
            Lang::Ja,
            "もう少し下にスクロールしてくれる？",
            "computer.scroll.down",
        ),
        (Lang::Ja, "音量を30%にして", "system.volume.set 30"),
        (Lang::Ja, "音量を三十にして", "system.volume.set 30"),
        (Lang::Ja, "Wi-Fiを切って", "system.wifi off"),
        (Lang::Zh, "请帮我打开一个新标签页", "computer.tab.new"),
        (Lang::Zh, "能不能往下滚动一点？", "computer.scroll.down"),
        (Lang::Zh, "把音量调到百分之三十", "system.volume.set 30"),
        (Lang::Zh, "刷新一下", "computer.reload"),
        (
            Lang::Fr,
            "Peux-tu ouvrir un nouvel onglet ?",
            "computer.tab.new",
        ),
        (Lang::Fr, "Mets le volume à 30 %", "system.volume.set 30"),
        (Lang::Fr, "coupe le Wi-Fi s’il te plaît", "system.wifi off"),
        (
            Lang::De,
            "Kannst du bitte einen neuen Tab öffnen?",
            "computer.tab.new",
        ),
        (
            Lang::De,
            "Stell die Lautstärke auf dreißig Prozent",
            "system.volume.set 30",
        ),
        (Lang::De, "WLAN ausschalten", "system.wifi off"),
    ] {
        assert_eq!(asked(line, lang), act, "{line}");
    }
}

#[test]
fn a_line_that_may_mean_something_else_or_more_is_none() {
    for (lang, line) in [
        (Lang::Ko, "닫아 줘"),
        (Lang::Ko, "꺼 줘"),
        (Lang::Ko, "내려 줘"),
        (Lang::Ko, "취소해 줘"),
        (Lang::Ko, "되돌려 줘"),
        (Lang::Ko, "앞으로"),
        (Lang::Ko, "앞으로 존댓말로 해 줘"),
        (Lang::Ko, "다음 페이지"),
        (Lang::Ko, "이거 복사해 줘"),
        (Lang::Ko, "메시지 복사해 줘"),
        (Lang::Ko, "저장하고 닫아 줘"),
        (Lang::Ko, "저장하지 마"),
        (Lang::Ko, "저장했어?"),
        (Lang::Ko, "음소거?"),
        (Lang::Ko, "새 탭 열어서 네이버 가 줘"),
        (Lang::Ko, "탭 다 닫아 줘"),
        (Lang::Ko, "화면 내려 줘"),
        (Lang::Ko, "음악 틀어 줘"),
        (Lang::Ko, "볼륨 10 올려 줘"),
        (Lang::Ko, "볼륨 300으로 해 줘"),
        (Lang::Ko, "볼륨"),
        // The desk has a look of its own.
        (Lang::Ko, "다크 모드로 바꿔 줘"),
        (Lang::En, "switch to dark mode"),
        (Lang::De, "wechsle in den Dunkelmodus"),
        (Lang::Ko, "에리스"),
        (Lang::Ko, ""),
        (Lang::En, "close it"),
        (Lang::En, "undo"),
        (Lang::En, "next page"),
        (Lang::En, "don't close the tab"),
        (Lang::En, "save the password"),
        (Lang::En, "copy the file to the desktop"),
        (Lang::En, "scroll down and click Next"),
        (Lang::En, "mute?"),
        (Lang::En, "how do I open a new tab?"),
        (Lang::En, "turn the volume to 101"),
        (Lang::Ja, "閉じて"),
        (Lang::Ja, "元に戻して"),
        (Lang::Zh, "关掉"),
        (Lang::Zh, "撤销"),
        (Lang::Fr, "ferme"),
        (Lang::Fr, "annule"),
        (Lang::De, "mach zu"),
        (Lang::De, "rückgängig machen"),
    ] {
        assert_eq!(asked(line, lang), "none", "{line}");
    }
}
