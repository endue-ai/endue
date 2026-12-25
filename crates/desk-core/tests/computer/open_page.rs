//! computer.pages.open (ADR 0986): a web page opens in the browser named or in the computer's default
//! one, with no key pressed, under computer:control for that browser. Only the web's own addresses
//! go; an app that opens no pages is no browser; an agent's card names the address and the browser,
//! and at Eris's level `important` there is none, for a page costs nothing.

use std::sync::Arc;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::fake::{Call, FakeComputer};
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const ERIS: &str = "agent:eris";
const CHROME: &str = "com.google.Chrome";
const SITE: &str = "https://www.korail.com/";

/// Safari and TextEdit run, Chrome is installed; Chrome and Safari open pages, Chrome by default.
fn browsers() -> Arc<FakeComputer> {
    let fake = fake_computer()
        .with_installed(vec![app(0, "Google Chrome", CHROME, false)])
        .with_browsers(&[CHROME, SAFARI]);
    Arc::new(fake)
}

fn open(core: &Core, who: &str, url: &str, app: Option<&str>) -> Result<Value, BridgeError> {
    let mut params = json!({ "url": url, "scope": control(None) });
    if let Some(app) = app {
        params["app"] = json!(app);
    }
    call(core, who, "computer.pages.open", params)
}

/// The pages opened, each with the browser it went to.
fn opened(fake: &FakeComputer) -> Vec<(String, String)> {
    let visits = fake.calls().into_iter().filter_map(|call| match call {
        Call::Visit(visit) => Some((visit.url, visit.browser.bundle_id)),
        _ => None,
    });
    visits.collect()
}

#[test]
fn a_page_opens_in_the_browser_named_or_the_default_one() {
    let fake = browsers();
    let core = core(&home("page-open"), &fake);
    grant(&core, APP, control(None));
    let done = open(&core, APP, SITE, None).unwrap();
    assert_eq!(done["app"]["bundleId"], CHROME, "started for it");
    assert_eq!(done["app"]["active"], true);
    let done = open(&core, APP, SITE, Some(SAFARI)).unwrap();
    assert_eq!(done["app"]["bundleId"], SAFARI);
    let both = [CHROME, SAFARI].map(|app| (SITE.to_owned(), app.to_owned()));
    assert_eq!(opened(&fake), both);
    assert!(fake.posted().is_empty(), "no key and no press");
}

#[test]
fn only_a_browser_opens_one_and_only_in_the_scope() {
    let fake = browsers();
    let core = core(&home("page-app"), &fake);
    grant(&core, APP, control(None));
    for (app, why) in [
        (TEXTEDIT, "opens no web pages"),
        ("com.example.none", "is installed"),
    ] {
        let refused = open(&core, APP, SITE, Some(app)).unwrap_err();
        assert_eq!(refused.code, ErrorCode::NotFound, "{app}");
        assert!(refused.message.contains(why), "{}", refused.message);
    }
    let narrow = json!({ "url": SITE, "scope": control(Some(&[SAFARI])) });
    let refused = call(&core, APP, "computer.pages.open", narrow).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(opened(&fake).is_empty());
}

#[test]
fn a_computer_that_hands_no_page_over_says_so() {
    let fake = fake();
    let core = core(&home("page-none"), &fake);
    grant(&core, APP, control(None));
    let refused = open(&core, APP, SITE, None).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported, "{}", refused.message);
}

#[test]
fn what_is_no_pages_address_is_refused_before_any_card() {
    let fake = browsers();
    let core = core(&home("page-address"), &fake);
    grant(&core, MIRA, control(None));
    let deliveries = core.events().subscribe_addressed();
    for url in [
        "",
        "korail.com",
        "file:///etc/passwd",
        "javascript:alert(1)",
        "https://",
        "https://bank.example@evil.example/",
        "https://evil.example\\@bank.example/",
        "https://example.com/a b",
        "https://example.com/\u{202e}fdp.exe",
        "https://bank\u{200b}.example/",
    ] {
        let refused = open(&core, MIRA, url, None).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{url}");
    }
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    assert!(opened(&fake).is_empty());
}

#[test]
fn an_agents_card_names_the_address_and_the_browser_and_eris_needs_none() {
    let fake = browsers();
    let core = core(&home("page-card"), &fake);
    grant(&core, MIRA, control(None));
    grant(&core, ERIS, control(None));
    let deliveries = core.events().subscribe_addressed();
    open(&core, ERIS, SITE, None).unwrap();
    assert!(
        named(&deliveries, "perm.approval").is_empty(),
        "a page costs nothing"
    );
    assert_eq!(opened(&fake).len(), 1);

    let far = format!("https://example.com/{}", "길".repeat(100));
    for (url, line) in [
        (SITE, "open \"https://www.korail.com/\" in Google Chrome"),
        (far.as_str(), "길…\" in Google Chrome\nhttps://example.com/"),
    ] {
        let (card, refused) = held(&core, &deliveries, "deny", || open(&core, MIRA, url, None));
        assert_eq!(card.data()["action"], "computer.pages.open");
        assert_eq!(card.data()["target"], "Google Chrome (com.google.Chrome)");
        let shown = card.data()["preview"]["text"].as_str().unwrap().to_owned();
        assert!(shown.contains(line), "{shown}");
        assert!(
            shown.contains(url),
            "the whole address can be read: {shown}"
        );
        assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
    }
    assert_eq!(opened(&fake).len(), 1, "a no opens nothing");
}
