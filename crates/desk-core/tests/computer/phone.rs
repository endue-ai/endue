//! The person's iPhone in its mirror (ADR 0954): the card and the act name what the phone's screen
//! says at the place, one allowance covers the presses after it, paying, ordering and a passcode are
//! refused before any card, and the keys the person asked with hold nothing up.

use std::sync::Arc;
use std::time::Duration;

use desk_brain_endue::HttpBrain;
use desk_bridge::ErrorCode;
use desk_computer::fake::FakeComputer;
use desk_computer::screen::{Screenshot, Target, Window};
use desk_computer::text::TextLine;
use desk_computer::{Rect, SystemClock};
use desk_core::{BrainOptions, Core};
use serde_json::json;

use super::app_approvals::{complete, say, tool};
use super::common::Echo;
use super::fake::*;
use super::support::*;

const MIRROR: &str = "com.apple.ScreenContinuity";
/// How far above and below a place the phone's words are read.
const BAND: f64 = 60.0;

fn line(text: &str, x: f64, y: f64) -> TextLine {
    TextLine {
        text: text.to_owned(),
        frame: Rect::new(x - 40.0, y - 9.0, 80.0, 18.0),
        confidence: Some(1.0),
    }
}

/// The phone in its window in front, with a cart that is ready to pay for.
pub(super) fn phone() -> FakeComputer {
    let bounds = Rect::new(900.0, 0.0, 320.0, 700.0);
    let mirror = Window {
        bounds,
        ..window(5, 77, "iPhone Mirroring", MIRROR, 900.0)
    };
    let shot = Screenshot::solid(bounds, 0.1, [9, 9, 9, 255]).unwrap();
    let near = |y: f64| {
        let (top, bottom) = ((y - BAND).max(0.0), (y + BAND).min(700.0));
        Target::Region(Rect::new(900.0, top, 320.0, bottom - top))
    };
    let places = [200.0, 300.0, 640.0];
    let fake = fake_computer()
        .with_apps(vec![
            app(77, "iPhone Mirroring", MIRROR, true),
            app(530, "TextEdit", TEXTEDIT, false),
        ])
        .with_windows(vec![mirror])
        .with_screenshot(Target::Window(5), shot.clone())
        .with_text(vec![
            line("주문내역", 1060.0, 200.0),
            line("같은 메뉴 담기", 1060.0, 300.0),
            line("21,000원 결제하기", 1060.0, 640.0),
        ]);
    places
        .into_iter()
        .fold(fake, |fake, y| fake.with_screenshot(near(y), shot.clone()))
}

fn seat(name: &str, fake: FakeComputer) -> (Core, Arc<FakeComputer>) {
    let fake = Arc::new(fake);
    let core = core(&home(name), &fake);
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    for who in [MIRA, APP] {
        grant(&core, who, control(None));
    }
    (core, fake)
}

fn press(y: f64) -> serde_json::Value {
    json!({ "x": 1060.0, "y": y, "scope": control(None) })
}

#[test]
fn a_card_names_the_words_and_one_allowance_covers_the_presses_after_it() {
    let echo = Echo::start();
    let (core, fake) = seat(
        "computer-phone-turn",
        phone().with_clock(Arc::new(SystemClock::new())),
    );
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core.with_brain(brain, BrainOptions::default()));
    core.route_tools();
    let deliveries = core.events().subscribe_addressed();
    // The line was typed: its Return is no work of the person's that her press has to wait for.
    fake.touch();
    let at = |y: f64| tool("input.click", json!({ "x": 1060.0, "y": y }));
    let turn = say(
        &core,
        vec![
            at(200.0),
            at(300.0),
            at(640.0),
            tool("input.type", json!({ "text": "김치찌개" })),
        ],
    );
    let card = wait_for(&deliveries, "perm.approval");
    assert_eq!(card.data()["untilStopApp"], "iPhone Mirroring");
    let act = card.data()["preview"]["text"].as_str().unwrap().to_owned();
    assert!(act.contains("주문내역"), "{act}");
    assert!(card.data()["risk"].is_null(), "{:?}", card.data());
    approve_as_desk(&core, &card, "app");
    complete(&deliveries, &turn);
    assert!(named(&deliveries, "perm.approval").is_empty(), "one card");
    // Both presses and the word went to the phone; the payment did not.
    assert_eq!(fake.typed(), "김치찌개");
    let runs = runs(&core);
    let states: Vec<_> = runs.iter().map(|r| r["state"].as_str().unwrap()).collect();
    assert_eq!(states, ["done", "done", "failed", "done"], "{runs:?}");
    let refused = runs[2]["result"].as_str().unwrap();
    assert!(refused.contains("the person's"), "{refused}");
}

#[test]
fn paying_is_refused_before_any_card_whoever_the_agent_acts_through() {
    let (core, fake) = seat("computer-phone-pays", phone());
    let deliveries = core.events().subscribe_addressed();
    for method in ["computer.input.click", "computer.input.move"] {
        let answer = call(&core, MIRA, method, press(640.0));
        if method.ends_with("move") {
            // Pointing at it is no press.
            answer.unwrap();
            continue;
        }
        let refused = answer.unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied);
        assert!(refused.message.contains("the person's"), "{refused:?}");
    }
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    let downs = |fake: &FakeComputer| {
        let posted = format!("{:?}", fake.posted());
        posted.matches("Down").count()
    };
    assert_eq!(downs(&fake), 0);
    // The person's own app may: it is not an agent.
    call(&core, APP, "computer.input.click", press(640.0)).unwrap();
    assert_eq!(downs(&fake), 1);
}

#[test]
fn a_phone_that_cannot_be_read_takes_no_press_of_hers() {
    let unread = fake_computer()
        .with_apps(vec![app(77, "iPhone Mirroring", MIRROR, true)])
        .with_windows(vec![window(5, 77, "iPhone Mirroring", MIRROR, 900.0)]);
    let (core, fake) = seat("computer-phone-unread", unread);
    let refused = call(&core, MIRA, "computer.input.click", press(200.0)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(refused.message.contains("could not read"), "{refused:?}");
    assert!(!refused.message.contains("the person's"), "no hand-over");
    std::thread::sleep(Duration::from_millis(1));
    assert!(fake.posted().is_empty());
}
