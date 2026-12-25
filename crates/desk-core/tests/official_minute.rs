//! The minute after the official list could not be had (#1828, ADR 0861): market.list names the
//! same problem and asks nothing for a minute, held in memory only; a kept copy that passes is read
//! at once, and app.install of an official id asks again whatever the minute. Keys are made for the
//! run; the network is a map the test gives and counts. The tests let the minute pass through a seam
//! only a debug build has, so a release build of the tests leaves this file out.

#![cfg(debug_assertions)]

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use std::fs;

use desk_bridge::ErrorCode;
use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::home;

/// The one problem `market.list` names, as text.
fn problem(listed: &Value) -> String {
    let problems = listed["problems"].as_array().unwrap();
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0]["market"], list_url());
    problems[0]["message"].as_str().unwrap().to_owned()
}

#[test]
fn a_list_that_could_not_be_had_is_not_asked_for_again_within_the_minute() {
    let (home, net, key) = (home("minute-down"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    publish_acme(&net, vec![]);
    net.set_down(true);
    let first = list(&core);
    let said = problem(&first);
    assert!(said.contains("could not be reached"), "{said}");
    let asked = net.requests();
    assert_eq!(asked, [list_url()]);
    // Back within the minute: the same problem, and nothing asked.
    net.set_down(false);
    let second = list(&core);
    assert_eq!(problem(&second), said);
    assert_eq!(ids(&second), ["acme.board"]);
    assert_eq!(net.requests(), asked, "no request within the minute");
    // Once the minute has passed, the list is asked for again.
    core.pass_official_minute();
    let third = list(&core);
    assert_eq!(ids(&third), [ASTRO, "acme.board"], "{third}");
    assert_eq!(third["problems"], json!([]));
    let url = list_url();
    assert_eq!(
        net.requests(),
        [url.clone(), url.clone(), format!("{url}.sig")]
    );
}

#[test]
fn the_minute_is_held_in_memory_only() {
    let (home, net, key) = (home("minute-memory"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    publish_acme(&net, vec![]);
    net.set_down(true);
    problem(&list(&core));
    net.set_down(false);
    // Another desk over the same folder, as after a restart, asks at once.
    let restarted = official_desk(&home, &net, &key);
    assert_eq!(ids(&list(&restarted)), [ASTRO, "acme.board"]);
}

#[test]
fn an_install_asks_again_at_once() {
    let (home, net, key) = (home("minute-install"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    publish_acme(&net, vec![]);
    net.set_down(true);
    problem(&list(&core));
    let asked = net.requests().len();
    let refused = install(&core, ASTRO, asks(), None).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound, "{}", refused.message);
    assert!(
        refused.message.contains("could not be reached"),
        "{}",
        refused.message
    );
    assert_eq!(net.requests().len(), asked + 1, "{:?}", net.requests());
    net.set_down(false);
    let app = install(&core, ASTRO, asks(), None).unwrap();
    assert_eq!(app["app"]["id"], ASTRO);
    assert_eq!(installed(&core, ASTRO).as_deref(), Some("1.2.0"));
    // What the install read is kept, so the list reads it, the minute or not.
    net.forget_requests();
    assert_eq!(ids(&list(&core)), [ASTRO, "acme.board"]);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
}

#[test]
fn a_kept_copy_is_read_whatever_the_minute() {
    let (home, net, key) = (home("minute-kept"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    publish_acme(&net, vec![]);
    net.set_down(true);
    problem(&list(&core));
    // A copy that passes is kept meanwhile, as another desk over the folder keeps it.
    let dir = kept_dir(&home);
    fs::create_dir_all(&dir).unwrap();
    let bytes = (net.fetch())(&list_url()).unwrap();
    fs::write(dir.join("release.json"), &bytes).unwrap();
    fs::write(dir.join("release.json.sig"), key.sign(&bytes)).unwrap();
    fs::write(dir.join("release.json.url"), list_url()).unwrap();
    net.forget_requests();
    let listed = list(&core);
    assert_eq!(ids(&listed), [ASTRO, "acme.board"], "{listed}");
    assert_eq!(listed["problems"], json!([]));
    assert!(net.requests().is_empty(), "{:?}", net.requests());
}
