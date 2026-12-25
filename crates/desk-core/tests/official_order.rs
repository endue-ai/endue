//! The person's own words win over the order (#1932, ADR 0907): a line that asks Eris to make an
//! app offers no official app, so none installs at once against it and an official install is
//! refused; a line that asks her to look in the market offers none either, and an official app she
//! installs from her search waits for its card and the market's review, as a market app does.
//! Words that use "make" for something else, and a plain request, are as before.

mod common;
#[path = "common/official.rs"]
mod official;
#[path = "common/official_candidates.rs"]
mod official_candidates;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use official_candidates::{Desk, Ran, assert_refused, candidates, desk, step};
use serde_json::{Value, json};

const DOCKER: &str = "endue.docker";
const INSTALL: &str = "desk.market.install";

/// Eris installs Docker in a turn on `line`; the install answers that it installed.
fn installs_docker(desk: &Desk, line: &str) -> Ran {
    let args = json!({ "kind": "app", "id": DOCKER });
    desk.brain
        .script(vec![step(official_candidates::INSTALL, args)]);
    let answer = |command: &str| match command {
        INSTALL => json!({ "id": DOCKER, "installed": true }),
        _ => json!({}),
    };
    desk.say_as("desk", line, json!({}), &answer)
}

fn invoked(ran: &Ran) -> Option<&Value> {
    ran.invoked.iter().find(|i| i["id"] == INSTALL)
}

fn carded(ran: &Ran) -> bool {
    (ran.approvals.iter()).any(|a| a.to_string().contains(INSTALL))
}

#[test]
fn asking_to_make_an_app_offers_no_official_one() {
    let desk = desk("order-make", &[]);
    for line in [
        "Make me an app that lists my docker containers",
        "도커 컨테이너 보는 앱 만들어 줘",
    ] {
        let ran = installs_docker(&desk, line);
        assert!(candidates(&desk.last_tools()).is_empty(), "{line}");
        assert!(invoked(&ran).is_none(), "{line}: {ran:?}");
        assert!(!carded(&ran), "{line}");
        assert_refused(&desk.last_output(), line);
    }
}

#[test]
fn asking_for_the_market_offers_none_and_its_install_is_reviewed() {
    let desk = desk("order-market", &[]);
    for line in ["마켓에서 도커 찾아 줘", "Find docker in the market"] {
        let ran = installs_docker(&desk, line);
        assert!(candidates(&desk.last_tools()).is_empty(), "{line}");
        let install = invoked(&ran).unwrap_or_else(|| panic!("{line}: {ran:?}"));
        assert!(install.get("officialAsked").is_none(), "{line}: {install}");
        assert_eq!(install["args"], json!({ "kind": "app", "id": DOCKER }));
        assert!(carded(&ran), "{line}: {:?}", ran.approvals);
    }
}

#[test]
fn other_words_keep_the_order() {
    let desk = desk("order-plain", &[]);
    for line in [
        "List my docker containers.",
        "Make a short list of my docker containers",
        "도커 컨테이너를 정리해서 목록으로 만들어 줘",
    ] {
        let ran = installs_docker(&desk, line);
        let first = candidates(&desk.last_tools()).first().cloned();
        assert_eq!(first.as_deref(), Some(DOCKER), "{line}");
        let install = invoked(&ran).unwrap_or_else(|| panic!("{line}: {ran:?}"));
        assert_eq!(install["officialAsked"], true, "{line}: {install}");
        assert!(!carded(&ran), "{line}");
    }
}

#[test]
fn the_market_words_of_one_turn_do_not_carry_to_the_next() {
    let desk = desk("order-next", &[]);
    installs_docker(&desk, "마켓에서 도커 찾아 줘");
    let ran = installs_docker(&desk, "thanks");
    assert!(invoked(&ran).is_none(), "{ran:?}");
    assert_refused(&desk.last_output(), "thanks");
}
