//! What the core tells the person on the status line is in the desk's language (ADR 0250): an agent
//! refused outside its allowlist, setting values that fell back, and a brain Eris cannot use. The
//! names the person needs to find them again (the agent, the permission, the file and its line)
//! stay as they are written.

#[path = "brain_connections/harness.rs"]
mod harness;

mod common;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use common::Echo;
use desk_core::{Brains, Core, Delivery, Language};
use harness::{Lab, core_on, set, status};
use serde_json::{Value, json};
use support::*;

/// The core's notices since the last look, each its title and its body.
fn told(deliveries: &Receiver<Delivery>) -> Vec<(String, String)> {
    let notices = named(deliveries, "ui.notified");
    let text = |notice: &Value, key: &str| notice[key].as_str().unwrap().to_owned();
    (notices.iter())
        .map(|notice| notice.data())
        .filter(|data| data["caller"] == "core")
        .map(|data| (text(data, "title"), text(data, "body")))
        .collect()
}

fn one(deliveries: &Receiver<Delivery>) -> (String, String) {
    let mut told = told(deliveries);
    assert_eq!(told.len(), 1, "{told:?}");
    told.remove(0)
}

/// A core whose init.yaml says `init`, in `language`.
fn core(tag: &str, init: &str, language: Option<Language>) -> (Core, Receiver<Delivery>) {
    let home = home(tag);
    let file = home.join("init.yaml");
    fs::write(&file, init).unwrap();
    let core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_init_file(file);
    if let Some(language) = language {
        core.set_system_language(language);
    }
    grant(&core, "desk", manage());
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

#[test]
fn an_agent_refused_outside_its_allowlist() {
    let notes =
        "agents:\n  mira:\n    allow:\n      - { permission: fs:write, paths: [\"~/Notes/**\"] }\n";
    let mut titles = Vec::new();
    for language in [None].into_iter().chain(Language::ALL.map(Some)) {
        let (core, deliveries) = core("notices-agent", notes, language);
        let scope = json!({ "permission": "fs:write", "paths": ["~/Desktop/**"] });
        let params = json!({ "path": "~/Desktop/x.txt", "content": "hi", "scope": scope });
        call(&core, "agent:mira", "fs.write", params).unwrap_err();
        let (title, body) = one(&deliveries);
        assert!(title.contains("mira"), "{title}");
        for name in [
            "fs:write",
            "~/Desktop/x.txt",
            "agents.mira.allow",
            "init.yaml",
        ] {
            assert!(body.contains(name), "{name} in {body}");
        }
        assert!(!body.contains(['{', '}']), "{body}");
        titles.push(title);
    }
    assert_eq!(
        titles[0], "Agent mira was refused",
        "no language is English"
    );
    assert_eq!(titles[1], titles[0]);
    assert_eq!(titles[2], "에이전트 mira의 요청을 거부했습니다");
    titles.remove(0);
    titles.dedup();
    assert_eq!(titles.len(), Language::ALL.len(), "{titles:?}");
}

fn with_themes(core: &Core) {
    for name in ["theme", "notify"] {
        let app = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../apps")
            .join(name);
        assert_eq!(core.install_app(&app, true).error, None);
    }
}

#[test]
fn setting_values_that_fell_back_are_counted_as_the_language_counts() {
    let one_wrong = "version: 0\nsettings:\n  desk.theme.scheme: purple\n";
    let two_wrong = format!("{one_wrong}  desk.notify.dnd: \"yes\"\n");
    for (language, single, double) in [
        (
            Language::En,
            "A setting value is not used",
            "2 setting values are not used",
        ),
        (
            Language::Ko,
            "쓸 수 없는 설정값이 1개 있습니다",
            "쓸 수 없는 설정값이 2개 있습니다",
        ),
        (
            Language::Ja,
            "使えない設定値が 1 件あります",
            "使えない設定値が 2 件あります",
        ),
        (
            Language::Zh,
            "有 1 个设置值未被使用",
            "有 2 个设置值未被使用",
        ),
        (
            Language::Fr,
            "Une valeur de réglage n’est pas utilisée",
            "2 valeurs de réglage ne sont pas utilisées",
        ),
        (
            Language::De,
            "Ein Einstellungswert wird nicht verwendet",
            "2 Einstellungswerte werden nicht verwendet",
        ),
    ] {
        for (init, title) in [(one_wrong, single), (two_wrong.as_str(), double)] {
            let (core, deliveries) = core("notices-settings", init, Some(language));
            with_themes(&core);
            call(&core, "desk", "init.get", json!({})).unwrap();
            let (said, body) = one(&deliveries);
            assert_eq!(said, title);
            assert!(body.contains("init.yaml:3: desk.theme.scheme: "), "{body}");
        }
    }
}

#[test]
fn a_brain_eris_cannot_use_and_who_answers_instead() {
    let echo = Echo::start();
    let mut seen = Vec::new();
    for language in Language::ALL {
        let brains = Brains::default()
            .with_endue(harness::named("endue", echo.url()))
            .with_connections(Arc::new(Lab::default()));
        let (core, deliveries) = core_on(brains, &home("notices-brain"));
        core.set_system_language(language);
        set(&core, "use", json!("connection:gone"));
        status(&core);
        let (title, body) = one(&deliveries);
        // The setting and its value as the person wrote them, then who answers.
        let (wrong, next) = body.split_once('\n').expect(&body);
        assert!(
            wrong.contains("brain.use") && wrong.contains("connection:gone"),
            "{body}"
        );
        assert!(!next.is_empty(), "{body}");
        seen.push((title, next.to_owned()));
    }
    let english = "Eris's brain setting is not used";
    assert_eq!(
        seen[0],
        (
            english.to_owned(),
            "The next brain answers instead.".to_owned()
        )
    );
    assert_eq!(seen[1].1, "다음 두뇌가 대신 답합니다.");
    seen.sort();
    seen.dedup_by(|a, b| a.0 == b.0 || a.1 == b.1);
    assert_eq!(seen.len(), Language::ALL.len(), "{seen:?}");
}
