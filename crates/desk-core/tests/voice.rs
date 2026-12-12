//! voice.* on desk-computer's fake (ADR 0444): the runtime hands a heard line over and the
//! computer is acted on with no approval card; no other caller may; what matters waits for the
//! spoken number; a line the grammar does not cover comes back for Eris; numbers go to the
//! runtime alone; "stop" stops agents too until the person asks Eris again. A spoken system act
//! goes through desk-sys's system (ADR 0465), here its fake. A line is heard in each of the desk's
//! six languages (ADR 0493). Nothing posts real input and no system command runs.

// The fixture the computer.* tests share; this file uses part of it.
#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::fake::Call;
use desk_core::Core;
use desk_sys::system::fake::{Call as SystemCall, FakeSystem};
use desk_sys::system::{Act, Appearance};
use fake::*;
use serde_json::{Value, json};
use support::*;

fn hear(core: &Core, text: &str, lang: &str) -> Value {
    call(
        core,
        "desk",
        "voice.hear",
        json!({ "text": text, "final": true, "lang": lang }),
    )
    .unwrap()
}

#[test]
fn only_the_runtime_hands_heard_lines_over() {
    let (home, fake) = (home("voice-callers"), fake());
    let core = core(&home, &fake);
    for caller in [APP, MIRA, "cli", "agent:eris"] {
        let params = json!({ "text": "scroll down", "final": true, "lang": "en" });
        let refused = call(&core, caller, "voice.hear", params).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
        let refused = call(&core, caller, "voice.mode", json!({ "lang": "en" })).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
    }
    assert!(fake.acts().is_empty());
    // A desk without a driver has no hands-free use.
    let bare = Core::new(roots(&home));
    let none = call(&bare, "desk", "voice.mode", json!({ "lang": "en" })).unwrap_err();
    assert_eq!(none.code, ErrorCode::Unsupported);
}

#[test]
fn a_spoken_command_acts_at_once_without_a_card() {
    let (home, fake) = (home("voice-acts"), fake());
    let system = Arc::new(FakeSystem::new());
    let core = core(&home, &fake).with_system(system.clone());
    let approvals = core.events().subscribe_addressed();

    let done = hear(&core, "scroll down", "en");
    assert_eq!(
        done,
        json!({ "heard": "shown", "line": "“scroll down”", "mark": "done", "mode": "command" })
    );
    assert_eq!(fake.acts().len(), 1);
    hear(&core, "volume down", "en");
    assert_eq!(system.calls(), [SystemCall::Volume(40)]);
    assert!(named(&approvals, "perm.approval").is_empty());

    // Still being said: only a settled command runs, and its final words are not run again.
    let partial = json!({ "text": "scroll", "final": false, "lang": "en" });
    assert_eq!(
        call(&core, "desk", "voice.hear", partial).unwrap()["heard"],
        "quiet"
    );
    assert_eq!(fake.acts().len(), 1);
}

/// #1180: a desk in Japanese, Chinese, French or German gives spoken commands in its own language.
#[test]
fn a_spoken_command_acts_in_each_new_desk_language() {
    let (home, fake) = (home("voice-languages"), fake());
    let core = core(&home, &fake);
    let approvals = core.events().subscribe_addressed();
    for (lang, line) in [
        ("ja", "下にスクロール"),
        ("zh", "向下滚动"),
        ("fr", "défile vers le bas"),
        ("de", "nach unten scrollen"),
    ] {
        let acts = fake.acts().len();
        let done = hear(&core, line, lang);
        assert_eq!(done["heard"], "shown", "{lang}: {done}");
        assert_eq!(done["mark"], "done", "{lang}: {done}");
        assert_eq!(fake.acts().len(), acts + 1, "{lang}: it acts once");
        let mode = call(&core, "desk", "voice.mode", json!({ "lang": lang })).unwrap();
        assert_eq!(mode, json!({ "mode": "command" }), "{lang}");
    }
    assert!(named(&approvals, "perm.approval").is_empty());
}

#[test]
fn what_matters_waits_for_the_number_and_the_rest_is_for_eris() {
    let (home, fake) = (home("voice-tiers"), fake());
    let core = core(&home, &fake);
    let acts = fake.acts().len();
    // Restart confirms with a word; "cancel" drops it.
    assert_eq!(hear(&core, "restart", "en")["mark"], "asking");
    assert_eq!(hear(&core, "cancel", "en")["mark"], "done");
    assert_eq!(fake.acts().len(), acts);

    let eris = hear(&core, "어제 지민이 보낸 견적서 찾아 줘", "ko");
    assert_eq!(eris["heard"], "eris");
    assert_eq!(eris["text"], "어제 지민이 보낸 견적서 찾아 줘");
    assert_eq!(eris["mark"], "working");

    let mode = call(
        &core,
        "desk",
        "voice.mode",
        json!({ "lang": "ko", "mode": "named" }),
    )
    .unwrap();
    assert_eq!(mode, json!({ "mode": "named" }));
    assert_eq!(hear(&core, "아래로", "ko")["heard"], "quiet");
    assert_eq!(hear(&core, "에리스, 아래로", "ko")["heard"], "shown");
}

#[test]
fn stop_stops_agents_too_until_the_person_asks_eris_again() {
    let (home, fake) = (home("voice-stop"), fake());
    let core = core(&home, &fake);
    assert!(!core.computer_stopped());
    assert_eq!(hear(&core, "stop", "en")["mark"], "done");
    assert!(core.computer_stopped());
    // The person's own next command runs, and agents stay stopped.
    let acts = fake.acts().len();
    hear(&core, "scroll down", "en");
    assert_eq!(fake.acts().len(), acts + 1);
    assert!(core.computer_stopped());
    // Asking Eris lets her use the computer again.
    assert_eq!(
        hear(&core, "summarise this page for me", "en")["heard"],
        "eris"
    );
    assert!(!core.computer_stopped());
    assert!(matches!(fake.acts().last(), Some(Call::Post(_))));
}

/// #1260: "stop" and "rest" end the conversation, so the runtime opens no follow-up window; any
/// other line leaves `ends` out.
#[test]
fn stop_and_rest_end_the_conversation() {
    let (home, fake) = (home("voice-ends"), fake());
    let core = core(&home, &fake);
    assert_eq!(hear(&core, "scroll down", "en").get("ends"), None);
    assert_eq!(hear(&core, "stop", "en")["ends"], true);
    assert_eq!(hear(&core, "scroll down", "en").get("ends"), None);
    let rest = hear(&core, "eris rest", "en");
    assert_eq!(
        (&rest["ends"], &rest["mode"]),
        (&json!(true), &json!("resting"))
    );
    // Resting, a line is not heard, so it ends nothing.
    let quiet = hear(&core, "scroll down", "en");
    assert_eq!(
        (&quiet["heard"], quiet.get("ends")),
        (&json!("quiet"), None)
    );
}

#[test]
fn numbers_go_to_the_runtime_alone() {
    let (home, fake) = (home("voice-numbers"), fake());
    let core = core(&home, &fake);
    let addressed = core.events().subscribe_addressed();
    hear(&core, "grid", "en");
    let numbers = wait_for(&addressed, "voice.numbers");
    assert!(numbers.is_for("desk"));
    assert_eq!(numbers.data()["tags"].as_array().map(Vec::len), Some(9));
    // The router gives it to no other caller.
    assert!(!numbers.is_for(APP) && !numbers.is_for(MIRA));
}

#[test]
fn a_spoken_system_act_goes_through_desk_sys() {
    let (home, fake) = (home("voice-system"), fake());
    let system = Arc::new(FakeSystem::new());
    let core = core(&home, &fake).with_system(system.clone());
    let approvals = core.events().subscribe_addressed();

    // Now, with no card: the person's own act (ADR 0444).
    assert_eq!(hear(&core, "volume up", "en")["mark"], "done");
    assert_eq!(hear(&core, "dark mode on", "en")["mark"], "done");
    assert_eq!(hear(&core, "lock screen", "en")["mark"], "done");
    assert_eq!(
        system.calls(),
        [
            SystemCall::Volume(60),
            SystemCall::Appearance(Appearance::Dark),
            SystemCall::Act(Act::Lock),
        ]
    );
    // Restart keeps its spoken confirmation and acts on the yes.
    assert_eq!(hear(&core, "restart", "en")["mark"], "asking");
    assert_eq!(system.acts(), [Act::Lock]);
    assert_eq!(hear(&core, "yes", "en")["mark"], "done");
    assert_eq!(system.acts(), [Act::Lock, Act::Restart]);
    assert!(named(&approvals, "perm.approval").is_empty());

    // The brightness has no function in desk-sys: the line is Eris's.
    assert_eq!(hear(&core, "brighter", "en")["heard"], "eris");
    assert_eq!(system.calls().len(), 4);
}
