use std::fs;
use std::path::Path;

use desk_bridge::AppManifest;
use serde_json::Value;

use super::*;

/// The computer app's own command that comes first for `line`, with what its manifest and its
/// messages in every language call it.
fn best_of_computer(line: &str) -> String {
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    let read = |file: &str| -> Value {
        serde_json::from_str(&fs::read_to_string(app.join(file)).unwrap()).unwrap()
    };
    let manifest: AppManifest = serde_json::from_value(read("app.json")).unwrap();
    let messages =
        ["en", "ko", "ja", "zh", "fr", "de"].map(|l| read(&format!("messages/{l}.json")));
    let commands = manifest.contributes.unwrap().commands.unwrap();
    let asked = terms(line);
    let agents = commands
        .iter()
        .filter(|command| command.agent == Some(true));
    let ranked = agents.map(|command| {
        let titled = |all: &Value| {
            let key = command.title_message.as_deref()?;
            Some(all[key].as_str()?.to_owned())
        };
        let words: Vec<String> = messages.iter().filter_map(titled).collect();
        let info = CommandInfo {
            id: command.id.clone(),
            title: command.title.clone(),
            description: command.description.clone(),
            keywords: command.keywords.clone(),
            args_schema: None,
            when: None,
            provider: "endue.computer".to_owned(),
            undo: None,
            result_schema: None,
            agent: Some(true),
            read_only: None,
            irreversible: None,
            risk: None,
        };
        (Said::of(&info, &words).score(&asked), info.id)
    });
    let mut ranked: Vec<_> = ranked.collect();
    // The first of equals, as registered, comes first.
    ranked.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
    ranked.swap_remove(0).1
}

#[test]
fn a_page_is_read_whole_and_the_words_on_the_screen_where_they_are() {
    for line in [
        "이 페이지 요약해줘",
        "크롬에 열린 기사 번역해줘",
        "Summarize this article",
        "この記事を要約して",
        "总结这个网页",
        "Résumer cette page",
        "Fass diese Seite zusammen",
    ] {
        assert_eq!(best_of_computer(line), "endue.computer.page", "{line}");
    }
    for line in ["화면에 적힌 글자 읽어줘", "Read the words on the screen"] {
        assert_eq!(best_of_computer(line), "endue.computer.read", "{line}");
    }
}

#[test]
fn latin_words_lose_their_endings_and_stop_words() {
    assert_eq!(terms("Opening the Notes"), ["open", "not"]);
    assert_eq!(terms("open a note"), ["open", "not"]);
}

#[test]
fn wide_runs_become_pairs_and_two_lone_characters_pair_across_a_space() {
    assert_eq!(terms("노트에 추가해 줘"), ["노트", "트에", "추가", "가해"]);
    assert_eq!(
        terms("ノートに追加"),
        ["ノー", "ート", "トに", "に追", "追加"]
    );
    assert_eq!(terms("앱 꺼 줘"), ["앱꺼", "꺼줘"]);
    assert_eq!(terms("사파리 꺼줘"), ["사파", "파리", "꺼줘"]);
    // Runs of two or more stay apart, a lone character after one too ("여줘" would match every
    // line that ends so), and a Latin word or a mark breaks the space between.
    assert_eq!(terms("노트 추가"), ["노트", "추가"]);
    assert_eq!(terms("목록 보여 줘"), ["목록", "보여"]);
    assert_eq!(terms("Finder 꺼 줘"), ["find", "꺼줘"]);
    assert_eq!(terms("앱, 꺼"), Vec::<String>::new());
    assert_eq!(terms("줘"), Vec::<String>::new());
}

#[test]
fn a_shared_beginning_counts_as_part() {
    assert_eq!(meets("shelv", "shelf"), PART);
    assert_eq!(meets("open", "open"), WHOLE);
    assert_eq!(meets("not", "now"), 0);
    assert_eq!(meets("노트", "노래"), 0);
}
