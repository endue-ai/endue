//! An official app the person asked for installs at once (ADR 0901): when Eris installs, in the
//! person's own turn, the candidate the desk offered for their words (ADR 0867), the call runs with
//! no approval card and its `cmd.invoked` carries `officialAsked`, so the runtime installs it with
//! the permissions it declares and offers Undo. At the strictest level (`every`) the person is
//! still asked, and every other install waits for its card and the market's review as before.

mod common;
#[path = "common/official.rs"]
mod official;
#[path = "common/official_candidates.rs"]
mod official_candidates;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use desk_core::Language;
use official_candidates::{Desk, Opt, Ran, desk, step};
use serde_json::{Value, json};
use support::{call, grant};

const DOCKER: &str = "endue.docker";
const LINE: &str = "list my docker containers";
const INSTALL: &str = "desk.market.install";

/// The desk's setting for Eris's approval level (ADR 0464).
fn level(desk: &Desk, level: &str) {
    let params = json!({ "key": "eris.approvals", "value": level });
    call(&desk.core, "desk", "settings.set", params).unwrap();
}

/// Eris installs `id` as an app in a turn on `line`; the install answers that it installed.
fn installs(desk: &Desk, line: &str, id: &str) -> Ran {
    let args = json!({ "kind": "app", "id": id });
    desk.brain
        .script(vec![step(official_candidates::INSTALL, args)]);
    let answer = |command: &str| match command {
        INSTALL => json!({ "id": id, "installed": true }),
        _ => json!({}),
    };
    desk.say_as("desk", line, json!({}), &answer)
}

/// The install's `cmd.invoked`.
fn invoked(ran: &Ran) -> &Value {
    let found = ran.invoked.iter().find(|i| i["id"] == INSTALL);
    found.unwrap_or_else(|| panic!("no install was invoked: {ran:?}"))
}

/// Whether a card was asked for the install.
fn carded(ran: &Ran) -> bool {
    (ran.approvals.iter()).any(|a| a.to_string().contains(INSTALL))
}

#[test]
fn an_official_app_the_person_asked_for_installs_without_a_card() {
    let desk = desk("at-once-important", &[]);
    let ran = installs(&desk, LINE, DOCKER);
    let install = invoked(&ran);
    assert_eq!(install["officialAsked"], true, "{install}");
    assert_eq!(install["caller"], "agent:eris", "{install}");
    assert!(!carded(&ran), "{:?}", ran.approvals);
    assert_eq!(desk.last_output()["installed"], true);
    // In Korean words too.
    let desk = official_candidates::desk("at-once-ko", &[Opt::Language(Language::Ko)]);
    let ran = installs(&desk, "도커 컨테이너 목록 보여 줘", DOCKER);
    assert_eq!(invoked(&ran)["officialAsked"], true, "{ran:?}");
    assert!(!carded(&ran), "{:?}", ran.approvals);
}

#[test]
fn at_never_it_installs_at_once_too() {
    let desk = desk("at-once-never", &[]);
    level(&desk, "never");
    let ran = installs(&desk, LINE, DOCKER);
    assert_eq!(invoked(&ran)["officialAsked"], true, "{ran:?}");
    assert!(!carded(&ran), "{:?}", ran.approvals);
}

#[test]
fn at_every_the_person_is_still_asked() {
    let desk = desk("at-once-every", &[]);
    level(&desk, "every");
    let ran = installs(&desk, LINE, DOCKER);
    let install = invoked(&ran);
    assert!(install.get("officialAsked").is_none(), "{install}");
    assert!(carded(&ran), "{:?}", ran.approvals);
}

#[test]
fn a_market_app_still_waits_for_its_review() {
    let desk = desk("at-once-market", &[]);
    let ran = installs(
        &desk,
        "install the example clock from the market",
        "example.clock",
    );
    let install = invoked(&ran);
    assert!(install.get("officialAsked").is_none(), "{install}");
    assert!(carded(&ran), "{:?}", ran.approvals);
    // An official id the person's words did not bring is refused before it is invoked.
    let ran = installs(&desk, "thanks", DOCKER);
    assert!(ran.invoked.is_empty(), "{ran:?}");
    official_candidates::assert_refused(&desk.last_output(), "not asked");
}

#[test]
fn the_persons_own_install_is_as_before() {
    let desk = desk("at-once-person", &[]);
    // The person's own words made Docker a candidate of this turn; the desk's own cmd.invoke of
    // the install, as Settings › Market or the palette makes it, is no agent's and carries nothing.
    desk.say(LINE);
    let scope = json!({ "permission": "cmd:invoke", "ids": [INSTALL] });
    let args = json!({ "kind": "app", "id": DOCKER });
    grant(&desk.core, "desk", scope.clone());
    let params = json!({ "id": INSTALL, "args": args, "scope": scope });
    call(&desk.core, "desk", "cmd.invoke", params).unwrap();
    let ran = desk.until(&|_| json!({ "installed": true }), &|event| {
        event["event"] == "cmd.invoked" && event["data"]["id"] == INSTALL
    });
    let install = invoked(&ran);
    assert_eq!(install["caller"], "desk", "{install}");
    assert!(install.get("officialAsked").is_none(), "{install}");
}
