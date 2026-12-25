//! The tabs of any browser as a command (ADR 0898), on desk-sys's `FakeScripting` and desk-computer's
//! fake: the browser named, the one in front (behind the desk too), or the only one open, each asked
//! of macOS by itself; and none for an agent of a browser the person keeps to themselves, or of any
//! app while agents are kept to one window.

mod layer;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use desk_computer::Rect;
use desk_computer::apps::App as Running;
use desk_computer::fake::FakeComputer;
use desk_computer::screen::Window;
use desk_core::RefuseAll;
use desk_sys::scripting::fake::FakeScripting;
use desk_sys::scripting::{App, BROWSER_TABS, Consent, SAFARI_READ, SAFARI_TABS};
use layer::Desk;
use serde_json::{Value, json};

const ERIS: &str = "agent:eris";
const TABS: &str = "desk.browser.tabs";
const PAGE: &str = "endue.computer";

/// Scripts of which only `open` are running.
fn open(open: &[App]) -> FakeScripting {
    let closed = App::ALL.iter().filter(|app| !open.contains(app));
    let answer = |title: &str| json!({ "tabs": [{ "title": title }], "more": 0, "private": 0 });
    let fake = FakeScripting::new()
        .answering(&BROWSER_TABS, answer("견적서"))
        .answering(&SAFARI_TABS, answer("Safari's"));
    closed.fold(fake, |fake, app| {
        fake.with_consent(*app, Consent::NotRunning)
    })
}

/// The apps with a window each, the first in front.
fn computer(apps: &[(i32, &str, &str)]) -> Arc<FakeComputer> {
    let app = |n: usize, (pid, name, bundle): &(i32, &str, &str)| Running {
        pid: *pid,
        name: (*name).to_owned(),
        bundle_id: Some((*bundle).to_owned()),
        path: None,
        active: n == 0,
        hidden: false,
        regular: true,
    };
    let window = |(pid, name, bundle): &(i32, &str, &str)| Window {
        id: u32::try_from(*pid).unwrap() % 100_000,
        pid: *pid,
        app: (*name).to_owned(),
        bundle_id: Some((*bundle).to_owned()),
        title: Some(format!("{name} window")),
        bounds: Rect::new(0.0, 0.0, 700.0, 800.0),
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    };
    let fake = FakeComputer::new()
        .with_apps(apps.iter().enumerate().map(|(n, a)| app(n, a)).collect())
        .with_windows(apps.iter().map(window).collect());
    Arc::new(fake)
}

fn desk(
    tag: &str,
    fake: FakeScripting,
    computer: Option<Arc<FakeComputer>>,
) -> (Desk, Arc<FakeScripting>) {
    let fake = Arc::new(fake);
    let shared = fake.clone();
    let desk = Desk::built(tag, move |core, _| {
        let core = core.with_scripting(shared).with_prompter(RefuseAll);
        match computer {
            Some(computer) => core.with_computer(computer),
            None => core,
        }
    });
    (desk, fake)
}

/// `caller`'s call of `id`, which waits for no card: what it answered.
fn ran(desk: &Desk, caller: &str, id: &str, args: Value) -> Value {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    if caller == "desk" {
        desk.grant("desk", scope.clone());
    }
    desk.ok(
        caller,
        "cmd.invoke",
        json!({ "id": id, "args": args, "scope": scope }),
    );
    loop {
        let delivery = desk.seen.recv_timeout(Duration::from_secs(10));
        let event = serde_json::to_value(delivery.expect("no cmd.answered within 10 s").event);
        let event = event.unwrap();
        assert_ne!(event["event"], "perm.approval", "a read waits for no card");
        if event["event"] == "cmd.answered" {
            return event["data"].clone();
        }
    }
}

fn tabs(desk: &Desk, args: Value) -> Value {
    ran(desk, ERIS, TABS, args)
}

fn failure(answer: &Value) -> String {
    assert_eq!(answer["ok"], false, "{answer}");
    answer["error"]["message"].as_str().unwrap().to_owned()
}

const CHROME: (i32, &str, &str) = (700, "Google Chrome", "com.google.Chrome");
const SAFARI: (i32, &str, &str) = (412, "Safari", "com.apple.Safari");
const NOTES: (i32, &str, &str) = (530, "Notes", "com.apple.Notes");

#[test]
fn the_browser_named_is_listed_with_its_own_script() {
    let (desk, fake) = desk("browsers-named", open(&[App::Safari, App::Whale]), None);
    let whale = tabs(
        &desk,
        json!({ "browser": "whale", "text": "견적", "allow": true }),
    );
    assert_eq!(whale["ok"], true, "{whale}");
    assert_eq!(whale["result"]["from"], "whale");
    assert_eq!(whale["result"]["tabs"][0]["title"], "견적서");
    let safari = tabs(&desk, json!({ "browser": "safari", "limit": 5 }));
    assert_eq!(safari["result"]["from"], "safari");
    let runs = fake.runs();
    assert_eq!(
        (runs[0].script, runs[1].script),
        ("browser.tabs", "safari.tabs")
    );
    let whale = json!({ "text": "견적", "bundle": "com.naver.Whale", "name": "Whale" });
    assert_eq!(
        runs[0].params, whale,
        "what only the desk reads never reaches the script"
    );
    assert_eq!(runs[1].params, json!({ "limit": 5 }));
    let closed = failure(&tabs(&desk, json!({ "browser": "arc" })));
    assert!(closed.contains("Arc is not open"), "{closed}");
}

#[test]
fn without_a_name_it_is_the_one_in_front_or_the_only_one_open() {
    let both = [App::Safari, App::Chrome, App::Notes];
    let front = computer(&[CHROME, SAFARI]);
    let (chrome, _) = desk("browsers-front", open(&both), Some(front));
    assert_eq!(tabs(&chrome, json!({}))["result"]["from"], "chrome");

    // The person types to Eris in the desk, over Safari.
    let own = i32::try_from(std::process::id()).unwrap();
    let behind = computer(&[(own, "endue", "ai.endue.desk"), SAFARI, CHROME]);
    let (safari, _) = desk("browsers-behind", open(&both), Some(behind));
    assert_eq!(tabs(&safari, json!({}))["result"]["from"], "safari");

    let notes = || Some(computer(&[NOTES, SAFARI, CHROME]));
    let (two, fake) = desk("browsers-two", open(&both), notes());
    let which = failure(&tabs(&two, json!({})));
    assert!(which.contains("safari, chrome"), "{which}");
    assert!(fake.runs().is_empty());
    let (one, _) = desk("browsers-one", open(&[App::Chrome, App::Notes]), notes());
    assert_eq!(tabs(&one, json!({}))["result"]["from"], "chrome");
    let (none, _) = desk("browsers-none", open(&[App::Notes]), None);
    let closed = failure(&tabs(&none, json!({})));
    assert!(closed.contains("No browser is open"), "{closed}");
}

#[test]
fn macos_is_asked_for_each_browser_by_itself() {
    let fake = open(&[App::Chrome, App::Edge]).with_consent(App::Edge, Consent::NotAsked);
    let (desk, fake) = desk("browsers-asked", fake, None);
    assert_eq!(tabs(&desk, json!({ "browser": "chrome" }))["ok"], true);
    let why = failure(&tabs(&desk, json!({ "browser": "edge" })));
    assert!(
        why.contains("Microsoft Edge") && why.contains(TABS),
        "{why}"
    );
    assert_eq!(fake.asked(), 0);
    let allowed = tabs(&desk, json!({ "browser": "edge", "allow": true }));
    assert_eq!(allowed["result"]["from"], "edge");
    assert_eq!(fake.asked(), 1);
}

#[test]
fn a_browser_kept_to_the_person_is_listed_for_nobody_else() {
    let fake = open(&[App::Safari, App::Chrome]).answering(&SAFARI_READ, json!({ "text": "글" }));
    let (desk, fake) = desk("browsers-kept", fake, Some(computer(&[NOTES])));
    let list = json!({ "key": "eris.seen-skip", "value": "safari" });
    desk.ok("desk", "settings.set", list);
    let named = json!({ "browser": "safari" });
    for (id, args) in [
        (TABS, named.clone()),
        ("desk.safari.tabs", json!({})),
        ("desk.safari.read", json!({})),
    ] {
        let why = failure(&ran(&desk, ERIS, id, args));
        assert!(why.contains("kept to the person"), "{id}: {why}");
    }
    assert!(fake.runs().is_empty());
    assert_eq!(tabs(&desk, json!({ "browser": "chrome" }))["ok"], true);
    // The person, from the palette.
    assert_eq!(ran(&desk, "desk", TABS, named)["ok"], true);
}

#[test]
fn agents_kept_to_one_window_reach_no_app_by_a_script() {
    let fake = open(&[App::Safari, App::Chrome, App::Notes]);
    let (desk, fake) = desk("browsers-only", fake, Some(computer(&[CHROME, NOTES])));
    let bundle = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(desk.core.install_app(&bundle, true).built_in);
    desk.grant("desk", json!({ "permission": "app:manage" }));
    desk.ok(
        "desk",
        "app.setEnabled",
        json!({ "app": PAGE, "enabled": true, "scope": { "permission": "app:manage" } }),
    );
    let control = json!({ "permission": "computer:control" });
    desk.grant(PAGE, control.clone());
    let window = |id: Option<u32>| {
        let mut params = json!({ "scope": control });
        if let Some(id) = id {
            params["window"] = json!(id);
        }
        desk.ok(PAGE, "computer.only", params);
    };
    window(Some(700));
    for (id, args) in [
        (TABS, json!({})),
        ("desk.apple-notes.find", json!({ "text": "a" })),
    ] {
        let why = failure(&ran(&desk, ERIS, id, args));
        assert!(why.contains("keeps you to one window"), "{id}: {why}");
    }
    assert!(fake.runs().is_empty());
    assert_eq!(ran(&desk, "desk", TABS, json!({}))["ok"], true);
    window(None);
    assert_eq!(tabs(&desk, json!({}))["ok"], true);
}
