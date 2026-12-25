//! Acceptance tests: a command goes by its name in the desk's language (ADR 0250) wherever the
//! person reads it. The core names its own from its catalogs, and an endue connector app's, which
//! has no page that would, from the app's: in the list the palette shows (cmd.list) and in the
//! title of an agent's run. In every language, in one the person picks while the desk runs, and as
//! its provider named it where nobody has a word for it.

mod layer;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_core::Language;
use desk_sys::contacts::fake::FakeContacts;
use desk_sys::scripting::fake::FakeScripting;
use desk_sys::shortcuts::fake::FakeShortcuts;
use layer::fixtures::mac;
use layer::{Desk, temp};
use serde_json::{Value, json};

const ERIS: &str = "agent:eris";
const MOVIE: &str = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";
const MOVIE_RUN: &str = "desk.shortcuts.run-0a1b2c3d";
/// What the person called the shortcut, braces and all.
const MOVIE_NAME: &str = "영화 {name} 100%";
/// The built-in apps the core registers commands for, as they have no page.
const CONNECTORS: [&str; 3] = ["chat-accounts", "mail-accounts", "social"];

fn built_in(app: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps")
        .join(app)
}

/// A Mac's desk in `language` with all the core registers a command for: apps to script, a shortcut
/// the person chose, a calendar, reminders, contacts and the connector apps.
fn desk(tag: &str, language: Option<Language>) -> Desk {
    let desk = Desk::built(tag, |core, _| {
        let core = core
            .with_calendar(Arc::new(mac()))
            .with_contacts(Arc::new(FakeContacts::new()))
            .with_scripting(Arc::new(FakeScripting::new()))
            .with_shortcuts(Arc::new(FakeShortcuts::new(&[(MOVIE, MOVIE_NAME)])));
        if let Some(language) = language {
            core.set_system_language(language);
        }
        for app in CONNECTORS.into_iter().chain(["shortcuts"]) {
            assert_eq!(core.install_app(&built_in(app), true).error, None);
        }
        core
    });
    for connector in ["desk.calendar", "desk.reminders", "desk.contacts"] {
        desk.connect(json!({ "connector": connector })).unwrap();
    }
    let chosen = json!([{ "id": MOVIE, "name": MOVIE_NAME, "tier": "now", "phrases": [] }]);
    let params = json!({ "key": "chosen", "value": chosen });
    desk.ok("endue.shortcuts", "settings.set", params);
    desk
}

/// The commands of `answer`, by id.
fn by_id(answer: &Value) -> BTreeMap<String, Value> {
    let commands = answer["commands"].as_array().unwrap().iter();
    commands
        .map(|c| (c["id"].as_str().unwrap().to_owned(), c.clone()))
        .collect()
}

/// The commands as the palette lists them, by id.
fn listed(desk: &Desk) -> BTreeMap<String, Value> {
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    desk.grant("desk", scope.clone());
    by_id(&desk.ok("desk", "cmd.list", json!({ "scope": scope })))
}

fn title<'a>(listed: &'a BTreeMap<String, Value>, id: &str) -> &'a str {
    let command = listed.get(id).unwrap_or_else(|| panic!("no command {id}"));
    command["title"].as_str().unwrap()
}

fn cores(command: &Value) -> bool {
    command["provider"].as_str().unwrap().starts_with("desk.")
}

/// What `title` says before its colon and after it, for one that leads with its app's name.
fn halves(title: &str) -> Option<(&str, &str)> {
    let (lead, does) = title.split_once([':', '：'])?;
    Some((lead.trim(), does.trim()))
}

#[test]
fn every_command_of_the_core_is_named_in_each_language() {
    let english = listed(&desk("names-en", Some(Language::En)));
    let own = english.values().filter(|c| cores(c)).count();
    assert!(own >= 30, "only {own} commands of the core's own");
    for language in &Language::ALL[1..] {
        let names = listed(&desk("names", Some(*language)));
        assert!(names.keys().eq(english.keys()), "{language:?}");
        for (id, command) in names.iter().filter(|(_, c)| cores(c)) {
            let (own, theirs) = (title(&names, id), title(&english, id));
            assert_ne!(own, theirs, "{id} has no name in {language:?}");
            // "Mail: Find messages": the row of her work shows the two apart, in every language.
            assert_eq!(halves(own).is_some(), halves(theirs).is_some(), "{own}");
            if let Some((lead, does)) = halves(own) {
                assert!(!lead.is_empty() && lead.chars().count() <= 40, "{own}");
                assert!(!does.is_empty(), "{own}");
            }
            // What an agent reads of it stays in English.
            assert_eq!(command["description"], english[id]["description"], "{id}");
        }
    }
}

#[test]
fn a_name_is_what_the_mac_calls_the_app_and_a_shortcut_keeps_the_persons() {
    let ko = listed(&desk("names-ko", Some(Language::Ko)));
    assert_eq!(title(&ko, "desk.apple-notes.find"), "메모: 메모 찾기");
    assert_eq!(title(&ko, "desk.work.read"), "작업 폴더: 파일 읽기");
    assert_eq!(title(&ko, "desk.reminders.find"), "미리 알림 찾기");
    assert_eq!(title(&ko, MOVIE_RUN), format!("단축어: {MOVIE_NAME}"));
    let fr = listed(&desk("names-fr", Some(Language::Fr)));
    let find = title(&fr, "desk.apple-notes.find");
    assert_eq!(find, "Notes\u{a0}: rechercher des notes");
    assert_eq!(
        title(&fr, MOVIE_RUN),
        format!("Raccourci\u{a0}: {MOVIE_NAME}")
    );
}

#[test]
fn a_connector_apps_command_is_named_by_the_apps_catalog() {
    for language in Language::ALL {
        let names = listed(&desk("names-apps", Some(language)));
        for app in CONNECTORS {
            let read = |file: String| -> Value {
                serde_json::from_slice(&fs::read(built_in(app).join(file)).unwrap()).unwrap()
            };
            let manifest = read("app.json".to_owned());
            let words = read(format!("messages/{}.json", language.code()));
            let commands = manifest["contributes"]["commands"].as_array().unwrap();
            assert!(!commands.is_empty());
            for command in commands {
                let own = title(&names, command["id"].as_str().unwrap());
                let key = command["titleMessage"].as_str().unwrap();
                assert_eq!(own, words[key], "{key} of {app} in {language:?}");
            }
        }
    }
}

#[test]
fn a_name_follows_the_language_the_person_picks_while_the_desk_runs() {
    let desk = desk("names-change", None);
    let ids = ["desk.safari.tabs", "endue.social.post.reply"];
    let names = |desk: &Desk| {
        let listed = listed(desk);
        ids.map(|id| title(&listed, id).to_owned())
    };
    let english = ["Safari: List the open tabs", "Reply to a post"];
    assert_eq!(names(&desk), english, "a desk that knows no language");
    let speak = |value: Value| {
        let params = json!({ "key": "language", "value": value });
        desk.ok("desk", "settings.set", params);
    };
    speak(json!("ko"));
    let korean = names(&desk);
    assert_eq!(korean[0], "Safari: 열린 탭 목록");
    assert_ne!(korean[1], english[1]);
    speak(json!("de"));
    let german = names(&desk);
    assert_eq!(german[0], "Safari: offene Tabs auflisten");
    assert_ne!(german[1], korean[1]);
    // A language the desk does not speak is English, as everywhere on it.
    speak(json!("tlh"));
    assert_eq!(names(&desk), english);
}

#[test]
fn a_views_catalog_calls_them_what_the_list_does() {
    let desk = desk("names-catalog", Some(Language::Zh));
    let listed = listed(&desk);
    assert_eq!(
        title(&listed, "desk.safari.tabs"),
        "Safari：列出打开的标签页"
    );
    assert_eq!(by_id(&desk.ok("desk", "catalog.get", json!({}))), listed);
}

/// An app of two commands: one its catalog names in Korean alone, one it has no words for.
fn app(root: &Path) -> PathBuf {
    let dir = root.join("example.words");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::create_dir_all(dir.join("messages")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>words</p>").unwrap();
    fs::write(
        dir.join("messages/en.json"),
        r#"{ "command.one": "Say one" }"#,
    )
    .unwrap();
    fs::write(
        dir.join("messages/ko.json"),
        r#"{ "command.one": "하나 말하기" }"#,
    )
    .unwrap();
    fs::write(dir.join("messages/fr.json"), "{ not json").unwrap();
    let manifest = json!({ "id": "example.words", "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "messages": "messages", "contributes": { "commands": [
            { "id": "example.words.one", "title": "Say one", "titleMessage": "command.one" },
            { "id": "example.words.two", "title": "Say two" } ] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    dir
}

#[test]
fn a_title_of_the_apps_own_choosing_stays_and_so_does_one_without_a_word() {
    let folder = temp("names-own-app");
    let says = |language: Language, one: &str| -> [String; 2] {
        let desk = Desk::built("names-own", |core, _| {
            core.set_system_language(language);
            assert_eq!(core.install_app(&app(&folder), false).error, None);
            core
        });
        for (id, title) in [("example.words.one", one), ("example.words.two", "Say two")] {
            let params = json!({ "id": id, "title": title });
            desk.ok("example.words", "cmd.register", params);
        }
        let listed = listed(&desk);
        ["example.words.one", "example.words.two"].map(|id| title(&listed, id).to_owned())
    };
    assert_eq!(says(Language::Ko, "Say one"), ["하나 말하기", "Say two"]);
    // The app named it itself, for what it will do now.
    assert_eq!(
        says(Language::Ko, "Say 1 again"),
        ["Say 1 again", "Say two"]
    );
    // No catalog in that language, and one that does not read: the title it came with.
    assert_eq!(says(Language::De, "Say one"), ["Say one", "Say two"]);
    assert_eq!(says(Language::Fr, "Say one"), ["Say one", "Say two"]);
}

#[test]
fn an_updated_apps_command_goes_by_its_new_words() {
    let folder = temp("names-update-app");
    let dir = app(&folder);
    let desk = Desk::built("names-update", |core, _| {
        core.set_system_language(Language::Ko);
        core
    });
    let named = |words: &str| {
        fs::write(dir.join("messages/ko.json"), words).unwrap();
        assert_eq!(desk.core.install_app(&dir, false).error, None);
        let params = json!({ "id": "example.words.one", "title": "Say one" });
        desk.ok("example.words", "cmd.register", params);
        title(&listed(&desk), "example.words.one").to_owned()
    };
    assert_eq!(named(r#"{ "command.one": "하나 말하기" }"#), "하나 말하기");
    assert_eq!(
        named(r#"{ "command.one": "한 번 말하기" }"#),
        "한 번 말하기"
    );
    assert_eq!(named("{}"), "Say one", "the word is gone from the update");
}

#[test]
fn an_agents_run_is_titled_as_the_list_names_its_command() {
    let desk = desk("names-run", Some(Language::Ja));
    let id = "desk.shortcuts.list";
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    let params = json!({ "id": id, "args": {}, "scope": scope });
    desk.ok(ERIS, "cmd.invoke", params);
    let runs = desk.items(json!({ "kinds": ["run"] }));
    let titles: Vec<&str> = runs.iter().map(|r| r["title"].as_str().unwrap()).collect();
    assert_eq!(titles, [title(&listed(&desk), id)]);
    assert_eq!(titles, ["ショートカット: 自分のショートカットの一覧"]);
}
