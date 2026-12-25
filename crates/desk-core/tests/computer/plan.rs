//! computer.plan (ADR 0885): several acts in one app asked once. The card lists every step; a
//! listed step in that app then runs with no card of its own, each once; a step not listed, an act
//! in another app, a key press after another app came to the front, or anything once the request
//! ended or a step failed asks again. A quit of an app a Mac keeps running (the Finder) offers
//! closing its open windows instead, on one card.

use std::sync::Arc;
use std::sync::mpsc::Receiver;

use desk_brain_endue::HttpBrain;
use desk_bridge::ErrorCode;
use desk_computer::fake::FakeComputer;
use desk_computer::screen::WindowScope;
use desk_computer::{Computer, Rect};
use desk_core::{BrainOptions, Core, Delivery, Language};
use serde_json::{Value, json};

use super::common::Echo;
use super::fake::*;
use super::support::*;

const FINDER: &str = "com.apple.finder";
/// Where the Finder draws the desktop: not one of its windows.
const DESKTOP_LAYER: i32 = -2_147_483_603;

pub(super) fn tool(method: &str, mut params: Value) -> String {
    params["scope"] = control(None);
    format!("tool computer.{method} as mira: {params}")
}

fn close(window: u32) -> String {
    tool("windows.act", json!({ "window": window, "act": "close" }))
}

/// What one turn asked and did: each card it held, and what each tool answered, in order, as
/// `{ ok, message }` read from brain-echo's words ("The … tool said: …" or "… failed: …").
pub(super) struct Played {
    pub(super) cards: Vec<Value>,
    pub(super) results: Vec<Value>,
}

fn answers(text: &str) -> Vec<Value> {
    let marks = [(" tool said: ", true), (" tool failed: ", false)];
    let mut found = Vec::new();
    let mut rest = text;
    loop {
        let next = marks
            .iter()
            .filter_map(|(mark, ok)| rest.find(mark).map(|at| (at, *mark, *ok)))
            .min_by_key(|(at, _, _)| *at);
        let Some((at, mark, ok)) = next else {
            return found;
        };
        rest = &rest[at + mark.len()..];
        let end = rest.find("Let me ask").unwrap_or(rest.len());
        found.push(json!({ "ok": ok, "message": rest[..end].trim() }));
        rest = &rest[end..];
    }
}

/// Say `lines` in one turn, answering each card with what `answer` says for it, until the turn ends.
pub(super) fn play(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    lines: &[String],
    mut answer: impl FnMut(&Value) -> &'static str,
) -> Played {
    let say = json!({ "text": lines.join("\n"), "scope": { "permission": "brain:converse" } });
    let turn = call(core, "desk", "brain.say", say).unwrap()["turnId"].clone();
    let (mut cards, mut text) = (Vec::new(), String::new());
    loop {
        let seen = deliveries
            .recv_timeout(std::time::Duration::from_secs(10))
            .expect("the turn goes on");
        let seen = serde_json::to_value(seen.event).unwrap();
        let data = seen["data"].clone();
        if seen["event"] == "perm.approval" {
            let given = answer(&data);
            let params = json!({ "approvalId": data["approvalId"], "answer": given,
                "scope": manage() });
            call(core, "desk", "perm.approve", params).unwrap();
            cards.push(data);
        } else if seen["event"] == "brain.turn" && data["turnId"] == turn {
            text.push_str(data["text"].as_str().unwrap_or_default());
            if data["kind"] == "completed" {
                let results = answers(&text);
                return Played { cards, results };
            }
        }
    }
}

/// The app a card names, without its bundle id: `Safari` of `Safari (com.apple.Safari)`.
fn name(card: &Value) -> &str {
    let target = card["target"].as_str().unwrap_or_default();
    target.split(" (").next().unwrap_or_default()
}

pub(super) fn desk_with(
    fake: &Arc<FakeComputer>,
    name: &str,
) -> (Echo, Arc<Core>, Receiver<Delivery>) {
    let echo = Echo::start();
    let home = home(name);
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core(&home, fake).with_brain(brain, BrainOptions::default()));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, MIRA, control(None));
    let deliveries = core.events().subscribe_addressed();
    (echo, core, deliveries)
}

/// Safari with three windows (7, 8, 6) in front, TextEdit with one (9).
fn three_safari_windows() -> Arc<FakeComputer> {
    Arc::new(fake_computer().with_windows(vec![
        window(7, 412, "Safari", SAFARI, 0.0),
        window(8, 412, "Safari", SAFARI, 40.0),
        window(6, 412, "Safari", SAFARI, 80.0),
        window(9, 530, "TextEdit", TEXTEDIT, 720.0),
    ]))
}

fn open(fake: &FakeComputer, id: u32) -> bool {
    let all = fake.windows(WindowScope::All).unwrap();
    all.iter().any(|w| w.id == id)
}

fn plan(steps: Value) -> String {
    tool("plan", json!({ "pid": 412, "steps": steps }))
}

#[test]
fn a_plan_asks_once_and_its_listed_steps_pass_without_a_card() {
    let fake = three_safari_windows();
    let (_echo, core, deliveries) = desk_with(&fake, "plan-once");
    let steps = json!([{ "window": 7, "act": "close" }, { "window": 8, "act": "close" },
        { "keys": ["cmd+n"] }]);
    let lines = [
        plan(steps),
        close(7),
        close(8),
        tool("input.keys", json!({ "keys": ["cmd+n"] })),
    ];
    let played = play(&core, &deliveries, &lines, |_| "once");
    assert_eq!(played.cards.len(), 1, "one card: {:?}", played.cards);
    let card = &played.cards[0];
    assert_eq!(card["action"], "computer.plan");
    assert_eq!(name(card), "Safari");
    assert!(card.get("task").is_none(), "a plan is asked once: {card}");
    assert!(card.get("untilStopApp").is_none(), "{card}");
    let listed = card["preview"]["text"].as_str().unwrap_or_default();
    assert!(listed.contains("3"), "it counts its steps: {listed}");
    assert!(
        listed.contains("Safari window"),
        "it names the windows: {listed}"
    );
    assert!(listed.contains("cmd+n"), "it names the chord: {listed}");
    assert_eq!(played.results.len(), 4, "{:?}", played.results);
    assert!(
        played.results.iter().all(|r| r["ok"] == true),
        "{:?}",
        played.results
    );
    assert!(!open(&fake, 7) && !open(&fake, 8), "both closed");
    assert!(open(&fake, 6), "the window not listed stays");
    let keys = fake.posted().len();
    assert_eq!(keys, 4, "one chord: cmd and n, down and up");
}

#[test]
fn a_step_not_listed_and_a_step_taken_twice_ask_again() {
    let fake = three_safari_windows();
    let (_echo, core, deliveries) = desk_with(&fake, "plan-unlisted");
    let lines = [
        plan(json!([{ "window": 7, "act": "minimize" }])),
        tool("windows.act", json!({ "window": 7, "act": "minimize" })),
        tool("windows.act", json!({ "window": 7, "act": "restore" })),
        tool("windows.act", json!({ "window": 7, "act": "minimize" })),
        close(8),
    ];
    let played = play(&core, &deliveries, &lines, |_| "once");
    let asked: Vec<String> = played
        .cards
        .iter()
        .map(|c| c["action"].as_str().unwrap_or_default().to_owned())
        .collect();
    assert_eq!(
        asked,
        [
            "computer.plan",
            "computer.windows.act",
            "computer.windows.act",
            "computer.windows.act"
        ],
        "the restore, the second minimise and the close each ask"
    );
}

#[test]
fn a_key_press_after_another_app_came_to_the_front_asks_again() {
    let fake = three_safari_windows();
    let (_echo, core, deliveries) = desk_with(&fake, "plan-front");
    let lines = [
        plan(json!([{ "keys": ["cmd+w"] }, { "keys": ["cmd+w"] }])),
        tool("input.keys", json!({ "keys": ["cmd+w"] })),
        tool("apps.activate", json!({ "pid": 530 })),
        tool("input.keys", json!({ "keys": ["cmd+w"] })),
    ];
    let played = play(&core, &deliveries, &lines, |_| "once");
    let asked: Vec<(String, String)> = played
        .cards
        .iter()
        .map(|c| {
            let action = c["action"].as_str().unwrap_or_default().to_owned();
            (action, name(c).to_owned())
        })
        .collect();
    let pair = |a: &str, t: &str| (a.to_owned(), t.to_owned());
    assert_eq!(
        asked,
        [
            pair("computer.plan", "Safari"),
            pair("computer.apps.activate", "TextEdit"),
            pair("computer.input.keys", "TextEdit"),
        ],
        "the second chord, with TextEdit in front, is asked for TextEdit"
    );
}

#[test]
fn a_plan_ends_with_its_request_and_when_a_step_fails() {
    let fake = three_safari_windows();
    let (_echo, core, deliveries) = desk_with(&fake, "plan-ends");
    let steps = json!([{ "window": 7, "act": "close" }, { "window": 8, "act": "close" }]);
    let first = play(&core, &deliveries, &[plan(steps), close(7)], |_| "once");
    assert_eq!(first.cards.len(), 1);
    let next = play(&core, &deliveries, &[close(8)], |_| "once");
    assert_eq!(next.cards.len(), 1, "a new request asks again");
    assert_eq!(next.cards[0]["action"], "computer.windows.act");
    // Without Accessibility the chord cannot go out: a listed step fails, and the plan ends with it.
    let fake = Arc::new(
        fake_computer()
            .with_permissions(false, true)
            .with_windows(vec![
                window(7, 412, "Safari", SAFARI, 0.0),
                window(8, 412, "Safari", SAFARI, 40.0),
            ]),
    );
    let (_echo, core, deliveries) = desk_with(&fake, "plan-fails");
    let steps = json!([{ "keys": ["cmd+w"] }, { "window": 8, "act": "close" }]);
    let keys = tool("input.keys", json!({ "keys": ["cmd+w"] }));
    let played = play(
        &core,
        &deliveries,
        &[plan(steps), keys, close(8)],
        |_| "once",
    );
    assert_eq!(played.results[1]["ok"], false, "{:?}", played.results);
    let asked: Vec<&str> = played
        .cards
        .iter()
        .map(|c| c["action"].as_str().unwrap_or_default())
        .collect();
    assert_eq!(asked, ["computer.plan", "computer.windows.act"]);
}

#[test]
fn a_plan_takes_steps_of_one_app_that_it_can_name() {
    let fake = three_safari_windows();
    let (_echo, core, _deliveries) = desk_with(&fake, "plan-bad");
    grant(&core, APP, control(None));
    let ask = |caller: &str, steps: Value| {
        let params = json!({ "pid": 412, "steps": steps, "scope": control(None) });
        call(&core, caller, "computer.plan", params)
    };
    let cases = [
        (
            json!([{ "window": 9, "act": "close" }]),
            "TextEdit's window",
        ),
        (json!([{ "window": 99, "act": "close" }]), "no such window"),
        (json!([{ "window": 7, "act": "frame" }]), "a frame"),
        (json!([{ "window": 7 }]), "a window without its act"),
        (
            json!([{ "keys": ["cmd+w"], "text": "hi" }]),
            "two kinds in one step",
        ),
        (json!([{}]), "nothing"),
        (
            json!([{ "keys": ["cmd+nope+w"] }]),
            "a chord that is not one",
        ),
    ];
    for (steps, why) in cases {
        let refused = ask(MIRA, steps).unwrap_err();
        assert!(
            matches!(refused.code, ErrorCode::InvalidParams | ErrorCode::NotFound),
            "{why}: {refused:?}"
        );
    }
    let mine = ask(APP, json!([{ "window": 7, "act": "close" }])).unwrap_err();
    assert_eq!(
        mine.code,
        ErrorCode::InvalidParams,
        "only an agent's acts are planned"
    );
    let unasked = ask(MIRA, json!([{ "window": 7, "act": "close" }])).unwrap_err();
    assert_eq!(
        unasked.code,
        ErrorCode::InvalidParams,
        "a plan belongs to a request"
    );
    assert!(open(&fake, 7), "nothing closed");
}

/// The Finder (pid 300) with three windows and its desktop, and Safari in front.
fn finder(windows: usize) -> Arc<FakeComputer> {
    let mut all = vec![window(7, 412, "Safari", SAFARI, 0.0)];
    for n in 0..windows {
        let id = 21 + u32::try_from(n).unwrap();
        let mut w = window(id, 300, "Finder", FINDER, 40.0 * n as f64);
        w.title = Some(["Downloads", "Desktop", "Applications"][n % 3].to_owned());
        all.push(w);
    }
    let mut desktop = window(20, 300, "Finder", FINDER, 0.0);
    desktop.layer = DESKTOP_LAYER;
    desktop.bounds = Rect::new(0.0, 0.0, 1440.0, 900.0);
    desktop.title = None;
    all.push(desktop);
    Arc::new(
        fake_computer()
            .with_apps(vec![
                app(412, "Safari", SAFARI, true),
                app(530, "TextEdit", TEXTEDIT, false),
                app(300, "Finder", FINDER, false),
            ])
            .with_windows(all),
    )
}

#[test]
fn quitting_the_finder_offers_closing_its_windows_on_one_card() {
    let fake = finder(3);
    let (_echo, core, deliveries) = desk_with(&fake, "plan-finder");
    core.set_system_language(Language::Ko);
    let lines = [tool("apps.quit", json!({ "pid": 300 }))];
    let played = play(&core, &deliveries, &lines, |_| "once");
    assert_eq!(played.cards.len(), 1, "one card: {:?}", played.cards);
    let card = &played.cards[0];
    assert_eq!(card["action"], "computer.plan", "no quit card: {card}");
    let said = card["preview"]["text"].as_str().unwrap_or_default();
    assert!(said.contains("Finder"), "{said}");
    assert!(
        said.contains("종료할 수 없어요"),
        "in the desk's language: {said}"
    );
    assert!(said.contains("창 3개"), "{said}");
    assert!(said.contains("Downloads"), "{said}");
    assert_eq!(played.results[0]["ok"], true, "{:?}", played.results);
    for id in [21, 22, 23] {
        assert!(!open(&fake, id), "window {id} closed");
    }
    assert!(open(&fake, 20), "the desktop is not a window to close");
    let apps = fake.apps().unwrap();
    assert!(apps.iter().any(|a| a.pid == 300), "the Finder still runs");
    assert!(fake.posted().is_empty(), "no key stands in");
}

#[test]
fn a_finder_with_no_window_and_a_refused_offer_quit_nothing() {
    let fake = finder(0);
    let (_echo, core, deliveries) = desk_with(&fake, "plan-finder-none");
    let lines = [tool("apps.quit", json!({ "pid": 300 }))];
    let played = play(&core, &deliveries, &lines, |_| "once");
    assert!(
        played.cards.is_empty(),
        "nothing to ask: {:?}",
        played.cards
    );
    assert_eq!(played.results[0]["ok"], false);
    let why = played.results[0]["message"].as_str().unwrap_or_default();
    assert!(why.contains("Finder"), "{why}");

    let fake = finder(2);
    let (_echo, core, deliveries) = desk_with(&fake, "plan-finder-no");
    let lines = [tool("apps.quit", json!({ "pid": 300 }))];
    let played = play(&core, &deliveries, &lines, |_| "deny");
    assert_eq!(played.cards.len(), 1);
    assert_eq!(played.results[0]["ok"], false);
    assert!(open(&fake, 21) && open(&fake, 22), "nothing closed");

    // The person's own quit, or an app's: never held, and the Finder's windows stay.
    let fake = finder(2);
    let home = home("plan-finder-app");
    let plain = super::fake::core(&home, &fake);
    grant(&plain, APP, control(None));
    let params = json!({ "pid": 300, "scope": control(None) });
    let refused = call(&plain, APP, "computer.apps.quit", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported);
    assert!(refused.message.contains("Finder"), "{}", refused.message);
    assert!(open(&fake, 21) && open(&fake, 22));
}

#[test]
fn quitting_any_other_app_asks_as_before() {
    let fake = finder(2);
    let (_echo, core, deliveries) = desk_with(&fake, "plan-quit-other");
    let lines = [tool("apps.quit", json!({ "pid": 530 }))];
    let played = play(&core, &deliveries, &lines, |_| "once");
    assert_eq!(played.cards.len(), 1);
    assert_eq!(played.cards[0]["action"], "computer.apps.quit");
    let apps = fake.apps().unwrap();
    assert!(!apps.iter().any(|a| a.pid == 530), "TextEdit quit");
}
