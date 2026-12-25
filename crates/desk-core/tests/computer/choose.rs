//! Which control a step means (ADR 0976): the computer app asks the decision model for Eris on endue
//! AI's brain, and is told a control only when the model is as sure as the scored threshold asks. What
//! goes out is the step, where it is to be done and the controls; what the log keeps names none.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{BridgeError, ErrorCode};
use desk_core::Core;
use desk_intent::fake::FakeDecisions;
use desk_intent::{ControlThresholds, Decision, Scored, Thresholds, UNSERVED};
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

pub(super) const PAGE: &str = "endue.computer";
pub(super) const ERIS: &str = "agent:eris";
const LOOK: &str = "endue.computer.look";
pub(super) const MODEL: &str = "provider/model-1";
const AROUND: &str = "The app in front is Mail, its window “새로운 메시지”.";
const CONTROLS: [&str; 3] = ["Button: 보내기", "TextField: 받는 사람:", "Button: 첨부"];

/// Scored in Korean and English; what was tried in Japanese gave no threshold.
pub(super) fn thresholds(threshold: f64) -> Thresholds {
    let scored = Scored {
        model: MODEL.into(),
        threshold,
        stricter: 0.95,
        false_acts: 0.0,
        acts: 0.8,
        examples: 58,
    };
    Thresholds(BTreeMap::from([
        ("ko".to_owned(), Some(scored.clone())),
        ("en".to_owned(), Some(scored)),
        ("ja".to_owned(), None),
    ]))
}

fn picks(model: &str, key: &str, sure: f64) -> Decision {
    Decision::picked(model, &[("control_1", key, sure)])
}

/// A desk with the computer app on, whose decisions come from `decisions`; its turns go to another
/// brain than endue AI's when `beside`.
fn desk(tag: &str, decisions: &Arc<FakeDecisions>, beside: bool) -> Core {
    desk_held_to(tag, decisions, beside, thresholds(0.8))
}

/// The same, its picks held to `thresholds`.
pub(super) fn desk_held_to(
    tag: &str,
    decisions: &Arc<FakeDecisions>,
    beside: bool,
    thresholds: impl Into<ControlThresholds>,
) -> Core {
    let asked: Arc<FakeDecisions> = Arc::clone(decisions);
    let core = core(&home(tag), &fake()).with_control_thresholds(thresholds);
    let core = match beside {
        true => core.with_decisions_beside(asked, Thresholds::default()),
        false => core.with_decisions(asked, Thresholds::default()),
    };
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    grant(&core, "desk", app_manage());
    grant(&core, "desk", json!({ "permission": "log:read" }));
    assert!(core.install_app(&app, true).built_in);
    set_enabled(&core, PAGE, true);
    for who in [PAGE, APP, MIRA] {
        grant(&core, who, see(None));
    }
    let register = json!({ "id": LOOK, "title": "look" });
    call(&core, PAGE, "cmd.register", register).unwrap();
    core
}

/// An invocation of the app's by `agent`.
pub(super) fn invoked(core: &Core, agent: &str) -> String {
    let ids = json!({ "permission": "cmd:invoke", "ids": [LOOK] });
    grant(core, agent, ids.clone());
    let run = call(
        core,
        agent,
        "cmd.invoke",
        json!({ "id": LOOK, "scope": ids }),
    );
    run.unwrap()["invocationId"].as_str().unwrap().to_owned()
}

fn choose_as(
    core: &Core,
    who: &str,
    step: &str,
    invocation: Option<&str>,
) -> Result<Value, BridgeError> {
    let mut params =
        json!({ "step": step, "around": AROUND, "controls": CONTROLS, "scope": see(None) });
    if let Some(id) = invocation {
        params["invocationId"] = json!(id);
    }
    call(core, who, "computer.choose", params)
}

/// What Eris's step comes to.
fn choose(core: &Core, step: &str) -> Value {
    let invocation = invoked(core, ERIS);
    choose_as(core, PAGE, step, Some(&invocation)).unwrap()
}

#[test]
fn a_sure_pick_is_told_by_its_place_and_logged_without_a_name() {
    let decisions = Arc::new(FakeDecisions::answering(picks(MODEL, "c001", 0.93)));
    let core = desk("choose-sure", &decisions, false);
    assert_eq!(choose(&core, "메일 보내 줘"), json!({ "chosen": 0 }));
    let asked = decisions.asked();
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0].text, "메일 보내 줘");
    assert_eq!(asked[0].context.as_deref(), Some(AROUND));
    let criteria = &asked[0].questions["control_1"].criteria;
    assert_eq!(criteria["c001"], CONTROLS[0]);
    assert_eq!(criteria.len(), CONTROLS.len() + 1, "and none of them");

    let params =
        json!({ "channel": "brain", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(&core, "desk", "log.tail", params).unwrap();
    let entries = tail["entries"].as_array().unwrap();
    let line = entries.iter().find(|e| e["fields"]["controls"] == 3);
    let line = line.expect("the pick is in the log");
    assert_eq!(line["fields"]["sure"], 0.93);
    assert!(line["fields"]["ms"].is_u64());
    let said = line.to_string();
    for word in ["메일", "보내", "Mail", "새로운"] {
        assert!(!said.contains(word), "{said}");
    }
}

#[test]
fn a_pick_below_the_threshold_is_none() {
    let decisions = Arc::new(FakeDecisions::answering(picks(MODEL, "c001", 0.79)));
    let core = desk("choose-unsure", &decisions, false);
    let unsure = json!({ "why": "unsure" });
    assert_eq!(choose(&core, "보내기"), unsure);
    // Exactly as sure as asked is enough; another version of the model has to be surer.
    decisions.set(picks(MODEL, "c003", 0.8));
    assert_eq!(choose(&core, "보내기"), json!({ "chosen": 2 }));
    decisions.set(picks("provider/model-2", "c003", 0.9));
    assert_eq!(choose(&core, "보내기"), unsure);
    decisions.set(picks(MODEL, "none", 0.99));
    assert_eq!(choose(&core, "보내기"), unsure, "none of them");
    decisions.set(picks(MODEL, "c004", 0.99));
    assert_eq!(choose(&core, "보내기"), unsure, "there is no fourth");
}

#[test]
fn an_answer_that_does_not_come_in_time_is_late() {
    let slow = FakeDecisions::answering(picks(MODEL, "c001", 0.99));
    let slow = Arc::new(slow.after(Duration::from_millis(1_800)));
    let core = desk("choose-late", &slow, false);
    assert_eq!(choose(&core, "보내기"), json!({ "why": "late" }));
    let failing = Arc::new(FakeDecisions::failing());
    let core = desk("choose-failed", &failing, false);
    assert_eq!(choose(&core, "보내기"), json!({ "why": "late" }));
}

#[test]
fn a_relay_that_is_not_served_is_left_alone() {
    let decisions = Arc::new(FakeDecisions::answering(Decision::undecided(UNSERVED)));
    let core = desk("choose-unserved", &decisions, false);
    assert_eq!(choose(&core, "보내기"), json!({ "why": "late" }));
    assert_eq!(choose(&core, "보내기"), json!({ "why": "off" }));
    assert_eq!(decisions.asked().len(), 1);
}

#[test]
fn only_eris_on_endue_ais_brain_has_a_window_asked_about() {
    let off = json!({ "why": "off" });
    let sure = || Arc::new(FakeDecisions::answering(picks(MODEL, "c001", 0.99)));
    let decisions = sure();
    let core = desk("choose-whose", &decisions, false);
    // A language the model was not scored in, another agent's step, and nobody's.
    for step in ["「送信」を押す", "点击发送", "Нажми Send"] {
        assert_eq!(choose(&core, step), off, "{step}");
    }
    let miras = invoked(&core, MIRA);
    let of = |invocation| choose_as(&core, PAGE, "보내기", invocation).unwrap();
    assert_eq!(of(Some(&miras)), off);
    assert_eq!(of(None), off);
    assert!(decisions.asked().is_empty());

    // Another brain's turn, also when the person lets short lines be asked about (ADR 0805).
    let decisions = sure();
    let core = desk("choose-beside", &decisions, true);
    let on = json!({ "key": "brain.endue-decisions", "value": true });
    call(&core, "desk", "settings.set", on).unwrap();
    assert_eq!(choose(&core, "보내기"), off);
    assert!(decisions.asked().is_empty());
}

#[test]
fn no_other_app_and_no_agent_asks() {
    let decisions = Arc::new(FakeDecisions::answering(picks(MODEL, "c001", 0.99)));
    let core = desk("choose-who", &decisions, false);
    for who in [APP, MIRA, "desk"] {
        let refused = choose_as(&core, who, "보내기", None).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{who}");
    }
    assert!(decisions.asked().is_empty());
}
