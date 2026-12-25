//! What a line may mean of what is there (ADR 0988): every app that runs, of the others those it names,
//! and the one site it names.

use desk_intent::There;
use desk_spoken::App;

fn app(names: &[&str]) -> App {
    App {
        bundle: format!("app.{}", names.first().unwrap_or(&"none")),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    }
}

fn running() -> Vec<App> {
    vec![
        app(&["Google Chrome", "크롬", "구글 크롬"]),
        app(&["메모", "Notes"]),
        app(&[" "]),
    ]
}

fn closed() -> Vec<App> {
    vec![
        app(&["Adobe Photoshop", "포토샵"]),
        app(&["Google Chrome Canary", "크롬 카나리아"]),
        app(&["Discord", "디스코드"]),
        app(&["네이버 웨일"]),
        app(&["Linear"]),
        app(&["Linear"]),
        app(&["메모"]),
        app(&[]),
    ]
}

fn there(line: &str, lang: &str) -> There {
    There::of((line, lang), &running(), &closed())
}

#[test]
fn of_the_apps_that_do_not_run_only_those_the_line_names_are_told() {
    for (line, lang, named) in [
        ("포토샵이나 좀 켜 볼까", "ko", &["Adobe Photoshop"][..]),
        ("get Adobe Photoshop going", "en", &["Adobe Photoshop"]),
        (
            "포토샵이랑 디스코드 켜 줘",
            "ko",
            &["Adobe Photoshop", "Discord"],
        ),
        // The longer name is meant, and the one that runs is in it.
        ("크롬 카나리아 좀 켜 볼까", "ko", &["Google Chrome Canary"]),
        ("크롬 좀 켜 볼까", "ko", &[]),
        // Two go by the name, which is told once; one runs and is told of already.
        ("Linear 좀 켜 볼까", "ko", &["Linear"]),
        ("메모 좀 켜 볼까", "ko", &[]),
        ("메모리가 부족해", "ko", &[]),
        ("오늘 뭐 하지", "ko", &[]),
        ("", "ko", &[]),
        // A language the desk does not speak has no names to find.
        ("abre Adobe Photoshop", "es", &[]),
    ] {
        let there = there(line, lang);
        assert_eq!(there.closed, named, "{line}");
        assert_eq!(there.running, ["Google Chrome", "메모"], "{line}");
    }
}

#[test]
fn a_name_with_a_sites_in_it_is_the_apps() {
    let site = |line: &str| there(line, "ko").site.map(|site| site.called);
    assert_eq!(site("네이버 좀 볼까").as_deref(), Some("Naver (naver.com)"));
    for line in ["네이버 웨일 좀 켜 볼까", "구글 크롬 좀 앞으로 꺼내 봐"] {
        assert_eq!(site(line), None, "{line}");
    }
    // One of just that name is no reason that the site is not meant.
    assert_eq!(
        site("디스코드 좀 켜 볼까").as_deref(),
        Some("Discord (discord.com)")
    );
    assert_eq!(there("디스코드 좀 켜 볼까", "ko").closed, ["Discord"]);
}

#[test]
fn nothing_there_is_nothing_told() {
    assert_eq!(There::of(("크롬 켜 줘", "ko"), &[], &[]), There::default());
}
