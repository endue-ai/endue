//! computer.verbs and computer.do (ADR 0475): a typed line to Eris takes the ladder a spoken line
//! takes. Each verb's tier decides the card; the paths are scored in the lessons hands-free reads;
//! an app's contributed connector counts as a built-in one; the desk itself is refused.

use std::fs;
use std::path::Path;
use std::sync::Arc;

use desk_brain_endue::HttpBrain;
use desk_bridge::ErrorCode;
use desk_computer::fake::FakeComputer;
use desk_computer::input::Event;
use desk_computer::keys::{Chord, Key};
use desk_core::{BrainOptions, Core};
use desk_memory::learned::{Lessons, LocalLessons, MemoryPathKind};
use serde_json::{Value, json};

use super::common::Echo;
use super::fake::*;
use super::support::*;

const MUSIC: &str = "com.apple.Music";
const MAIL: &str = "com.apple.mail";

/// Safari in front, Music and Mail behind it, and `more`.
fn player_with(more: Vec<desk_computer::apps::App>) -> Arc<FakeComputer> {
    let mut apps = vec![
        app(412, "Safari", SAFARI, true),
        app(530, "TextEdit", TEXTEDIT, false),
        app(640, "Music", MUSIC, false),
        app(650, "Mail", MAIL, false),
    ];
    apps.extend(more);
    Arc::new(
        FakeComputer::new()
            .with_apps(apps)
            .with_windows(vec![window(7, 412, "Safari", SAFARI, 0.0)]),
    )
}

fn player() -> Arc<FakeComputer> {
    player_with(Vec::new())
}

fn chords(fake: &FakeComputer) -> Vec<String> {
    fake.posted()
        .into_iter()
        .filter_map(|event| match event {
            // A chord presses its modifiers first, each a key of its own.
            Event::KeyDown {
                key: Key::Command | Key::Shift | Key::Option | Key::Control,
                ..
            } => None,
            Event::KeyDown { key, modifiers } => Some(format!("{:?}", Chord { modifiers, key })),
            _ => None,
        })
        .collect()
}

fn chord(text: &str) -> String {
    format!("{:?}", Chord::parse(text).unwrap())
}

fn verbs(core: &Core, caller: &str, app: Option<&str>) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = json!({ "scope": see(None) });
    if let Some(app) = app {
        params["app"] = json!(app);
    }
    call(core, caller, "computer.verbs", params)
}

fn verb<'a>(answer: &'a Value, name: &str) -> &'a Value {
    let all = answer["verbs"].as_array().unwrap();
    all.iter()
        .find(|v| v["verb"] == name)
        .unwrap_or_else(|| panic!("no {name}: {answer}"))
}

fn do_verb(core: &Core, caller: &str, params: Value) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = params;
    params["scope"] = control(None);
    call(core, caller, "computer.do", params)
}

#[test]
fn verbs_lists_the_app_in_front_or_the_app_named() {
    let (home, fake) = (home("verbs-list"), player());
    let core = core(&home, &fake);
    let refused = verbs(&core, APP, Some(MUSIC)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    grant(&core, APP, see(None));
    let music = verbs(&core, APP, Some(MUSIC)).unwrap();
    assert_eq!(music["app"]["name"], "Music");
    for name in ["play", "next", "previous"] {
        let v = verb(&music, name);
        assert_eq!(v["tier"], "now", "{name}");
        assert_eq!(v["about"], "unused", "{name}");
        assert_eq!(v["paths"], json!(["keys"]), "{name}");
    }
    let front = verbs(&core, APP, None).unwrap();
    assert_eq!(front["app"]["bundleId"], SAFARI);
    assert_eq!(verb(&front, "go")["about"], "required");
    assert_eq!(verb(&front, "find")["about"], "required");
    assert_eq!(verb(&front, "tab.new")["about"], "unused");
    let mail = verbs(&core, APP, Some(MAIL)).unwrap();
    assert_eq!(verb(&mail, "send")["tier"], "code");
    assert!(fake.acts().is_empty(), "reading verbs acts on nothing");
}

#[test]
fn do_runs_the_ladder_and_answers_the_path_that_worked() {
    let (home, fake) = (home("verbs-do"), player());
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    let done = do_verb(&core, APP, json!({ "app": MUSIC, "verb": "next" })).unwrap();
    assert_eq!(done["done"], true);
    assert_eq!(done["path"], "keys");
    assert_eq!(done["summary"], "next in Music");
    assert_eq!(done["app"]["bundleId"], MUSIC);
    assert_eq!(chords(&fake), [chord("cmd+right")]);
}

#[test]
fn do_brings_the_named_app_forward_first() {
    let (home, fake) = (home("verbs-forward"), player());
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    do_verb(&core, APP, json!({ "app": MUSIC, "verb": "play" })).unwrap();
    let front = fake.running().into_iter().find(|a| a.active).unwrap();
    assert_eq!(front.bundle_id.as_deref(), Some(MUSIC));
    let acts = fake.acts();
    assert!(
        matches!(acts.first(), Some(desk_computer::fake::Call::App(640, _))),
        "activated first: {acts:?}"
    );
    let missing = do_verb(
        &core,
        APP,
        json!({ "app": "com.example.Gone", "verb": "play" }),
    );
    assert_eq!(missing.unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn an_unknown_verb_is_not_found_and_an_app_without_a_connector_gets_the_general_ladder() {
    let (home, fake) = (home("verbs-general"), player());
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    let done = do_verb(&core, APP, json!({ "app": TEXTEDIT, "verb": "tab.new" })).unwrap();
    assert_eq!(done["path"], "keys");
    assert_eq!(chords(&fake), [chord("cmd+t")]);
    let acts = fake.acts().len();
    let none = do_verb(&core, APP, json!({ "app": TEXTEDIT, "verb": "play" })).unwrap_err();
    assert_eq!(none.code, ErrorCode::NotFound);
    let wordless = do_verb(&core, APP, json!({ "app": SAFARI, "verb": "go" })).unwrap_err();
    assert_eq!(
        wordless.code,
        ErrorCode::InvalidParams,
        "go needs an address"
    );
    assert_eq!(fake.acts().len(), acts, "nothing acted");
}

#[test]
fn a_typed_and_a_spoken_verb_learn_from_each_other() {
    let (home, fake) = (home("verbs-learn"), player());
    let core = core(&home, &fake).with_memory_dir(home.join("memory"));
    grant(&core, APP, control(None));
    do_verb(&core, APP, json!({ "app": MUSIC, "verb": "next" })).unwrap();
    let memory = core.memory().expect("the test desk keeps a memory");
    let lessons = LocalLessons::open(memory.dir()).unwrap();
    let ranking = lessons.ranking(MUSIC, "next").unwrap();
    assert_eq!(ranking, [MemoryPathKind::Keys]);
}

fn contribute(core: &Core, home: &Path) {
    let dir = home.join("apps/player");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>player</p>").unwrap();
    let verbs = json!([{ "app": "com.example.Player", "names": ["Player"],
        "verbs": { "shuffle": { "tier": "now", "paths": [{ "keys": "cmd+s" }] },
            "next": { "paths": [{ "keys": "cmd+n" }] } } }]);
    let manifest = json!({ "id": "example.player", "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "contributes": { "computerVerbs": verbs } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
}

#[test]
fn an_installed_apps_verbs_count_as_built_in() {
    let more = vec![app(700, "Player", "com.example.Player", false)];
    let (home, fake) = (home("verbs-brought"), player_with(more));
    let core = core(&home, &fake);
    contribute(&core, &home);
    grant(&core, APP, see(None));
    grant(&core, APP, control(None));
    let listed = verbs(&core, APP, Some("com.example.Player")).unwrap();
    assert_eq!(
        verb(&listed, "shuffle")["tier"],
        "confirm",
        "an app's file asks no less"
    );
    assert_eq!(
        verb(&listed, "next")["tier"],
        "now",
        "the shared table's tier"
    );
    let done = do_verb(
        &core,
        APP,
        json!({ "app": "com.example.Player", "verb": "shuffle" }),
    );
    assert_eq!(done.unwrap()["path"], "keys");
    assert_eq!(chords(&fake), [chord("cmd+s")]);
}

#[test]
fn the_desk_itself_is_refused() {
    let desk = std::process::id() as i32;
    let more = vec![app(desk, "endue", "ai.endue.desk", false)];
    let (home, fake) = (home("verbs-desk"), player_with(more));
    let core = core(&home, &fake);
    grant(&core, MIRA, control(None));
    let refused = do_verb(
        &core,
        MIRA,
        json!({ "app": "ai.endue.desk", "verb": "tab.new" }),
    );
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(fake.acts().is_empty());
}

fn tool(params: Value) -> String {
    let mut params = params;
    params["scope"] = control(None);
    format!("tool computer.do as mira: {params}")
}

#[test]
fn a_now_verb_asks_once_without_an_allowance_and_code_asks_every_time() {
    let echo = Echo::start();
    let (home, fake) = (home("verbs-tiers"), player());
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core(&home, &fake).with_brain(brain, BrainOptions::default()));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, MIRA, control(None));
    let deliveries = core.events().subscribe_addressed();
    let lines = [
        tool(json!({ "app": MUSIC, "verb": "next" })),
        tool(json!({ "app": MUSIC, "verb": "previous" })),
        tool(json!({ "app": MAIL, "verb": "new" })),
        tool(json!({ "app": MAIL, "verb": "send" })),
        tool(json!({ "app": MAIL, "verb": "send" })),
    ];
    let text = lines.join("\n");
    let say = json!({ "text": text, "scope": { "permission": "brain:converse" } });
    call(&core, "desk", "brain.say", say).unwrap();

    let next = wait_for(&deliveries, "perm.approval");
    assert_eq!(next.data()["action"], "computer.do");
    assert_eq!(next.data()["untilStopApp"], "Music");
    approve_as_desk(&core, &next, "app");
    // previous: Music has an allowance now, so no card; new in Mail asks for Mail.
    let new = wait_for(&deliveries, "perm.approval");
    assert_eq!(new.data()["target"], "Mail (com.apple.mail)");
    approve_as_desk(&core, &new, "app");
    let send = wait_for(&deliveries, "perm.approval");
    assert_eq!(send.data()["action"], "computer.do");
    assert!(send.data().get("untilStopApp").is_none(), "{}", send.data());
    assert!(send.data().get("task").is_none(), "{}", send.data());
    approve_as_desk(&core, &send, "once");
    let again = wait_for(&deliveries, "perm.approval");
    assert!(
        again.data()["preview"]["text"]
            .as_str()
            .unwrap()
            .starts_with("send in Mail")
    );
    let before = chords(&fake).len();
    approve_as_desk(&core, &again, "deny");
    loop {
        let seen = wait_for(&deliveries, "brain.turn");
        if seen.data()["kind"] == "completed" {
            break;
        }
    }
    let sent = chords(&fake);
    assert_eq!(sent.len(), before, "a denied send posts nothing");
    assert_eq!(
        sent,
        [
            chord("cmd+right"),
            chord("cmd+left"),
            chord("cmd+n"),
            chord("cmd+shift+d")
        ]
    );
}
