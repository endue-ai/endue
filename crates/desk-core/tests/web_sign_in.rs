//! The desk's Browser signed in as the desk's account (ADR 0777), against the in-process fake
//! platform: a page of the endue web the Browser goes to from elsewhere loads through the web's
//! sign-in page, once the code endue AI minted for the desk's session is in the views' cookie jar.
//! Another caller, a page off the web, a view already on the web, a signed-out desk, a sign-in
//! that cannot be had or planted and one that leads elsewhere all load the page as it was asked
//! for.

mod support;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_bridge::{WebActResult, WebAction, WebReadResult, WebStep};
use desk_core::account::{Account, AccountOptions, NetIdClient};
use desk_core::{Core, WebCookie, WebError, WebPlace, WebState, WebViews, studio_tokens};
use desk_platform::Platform;
use desk_platform::fake::FakePlatform;
use serde_json::{Value, json};
use support::{call, grant, home, named, roots};

const BROWSER: &str = "endue.browser";
const OTHER: &str = "example.other";
const SURFACE: &str = "main.endue-browser";
const LINKS: &str = "/api/v1/auth/web-handoff";
const PAGE: &str = "https://endue.ai/agents/ag_1/conversations/c_1";
const HOP: &str = "https://endue.ai/auth/handoff#next=%2Fagents%2Fag_1%2Fconversations%2Fc_1";
const COOKIE_PATH: &str = "/api/v1/auth/web-handoff";

/// A shell that records the addresses it was asked to show and the cookies it was given; one
/// whose cookie jar is `locked` takes none.
#[derive(Default)]
struct Shown {
    asked: Mutex<Vec<String>>,
    cookies: Mutex<Vec<WebCookie>>,
    locked: bool,
}

impl Shown {
    fn asked(&self) -> Vec<String> {
        self.asked.lock().unwrap().clone()
    }

    fn note(&self, what: String) {
        self.asked.lock().unwrap().push(what);
    }
}

impl WebViews for Shown {
    fn open(&self, _: &str, _: &str, url: Option<&str>) -> Result<(), WebError> {
        self.note(format!("open {}", url.unwrap_or("-")));
        Ok(())
    }

    fn place(&self, _: &str, _: WebPlace) -> Result<(), WebError> {
        Ok(())
    }

    fn load(&self, _: &str, url: &str) -> Result<(), WebError> {
        self.note(format!("load {url}"));
        Ok(())
    }

    fn go(&self, _: &str, _: WebStep) -> Result<(), WebError> {
        Ok(())
    }

    fn focus(&self, _: &str) -> Result<(), WebError> {
        Ok(())
    }

    fn close(&self, _: &str) {}

    fn set_cookie(&self, cookie: &WebCookie) -> Result<(), WebError> {
        if self.locked {
            return Err(WebError::Failed("the cookie jar is locked".to_owned()));
        }
        self.cookies.lock().unwrap().push(cookie.clone());
        Ok(())
    }

    fn read(&self, view: &str, _: &str, _: u64, _: u64) -> Result<WebReadResult, WebError> {
        Err(WebError::NotFound(format!("no page in {view}")))
    }

    fn act(&self, view: &str, _: &str, _: &WebAction) -> Result<WebActResult, WebError> {
        Err(WebError::NotFound(format!("no page in {view}")))
    }
}

/// The desk's account at `home`: signed in with `token-1` when `signed_in`.
fn account(home: &Path, fake: &FakePlatform, signed_in: bool) -> Arc<Account> {
    let dir = home.join("data");
    fs::create_dir_all(&dir).unwrap();
    let file = dir.join("account.json");
    if signed_in {
        let saved = json!({ "version": 2, "note": "test", "accessToken": "token-1",
            "refreshCookie": "rt-1", "issuedAt": 1_767_225_300_u64, "expiresAt": 4_102_444_800_u64 });
        fs::write(&file, saved.to_string()).unwrap();
    }
    let mut options = AccountOptions::new(fake.url(), "http://127.0.0.1:9");
    options.file = Some(file);
    options.retry = vec![Duration::from_millis(5); 3];
    Account::open(options, NetIdClient)
}

/// A desk on `fake` whose shell is `shown`, with the Browser and another caller free to browse.
fn desk(tag: &str, fake: &FakePlatform, shown: &Arc<Shown>, signed_in: bool) -> Core {
    let home = home(tag);
    let account = account(&home, fake, signed_in);
    let platform = Platform::new(fake.url(), studio_tokens(&account)).unwrap();
    let core = Core::new(roots(&home))
        .with_account(account)
        .with_platform(platform);
    core.set_web_views(Some(shown.clone()));
    for caller in [BROWSER, OTHER] {
        grant(&core, caller, any());
    }
    core
}

/// A fake platform that mints a sign-in through `link` for every page.
fn minting(link: &str) -> FakePlatform {
    let fake = FakePlatform::start();
    let cookie = json!({ "name": "endue_handoff", "path": COOKIE_PATH });
    let answer = json!({ "url": link, "code": "c0de", "cookie": cookie, "expires_in": 60 });
    fake.state().reply_to("POST", LINKS, answer);
    fake
}

fn any() -> Value {
    json!({ "permission": "web:browse" })
}

fn open(core: &Core, caller: &str, url: &str) -> String {
    let params = json!({ "url": url, "surface": SURFACE, "scope": any() });
    let opened = call(core, caller, "web.open", params).unwrap();
    opened["viewId"].as_str().unwrap().to_owned()
}

fn load(core: &Core, caller: &str, view: &str, url: &str) {
    let params = json!({ "viewId": view, "url": url, "scope": any() });
    call(core, caller, "web.load", params).unwrap();
}

/// The view shows `url` now, as the shell says.
fn at(core: &Core, view: &str, url: &str) {
    let state = WebState {
        url: url.to_owned(),
        ..WebState::default()
    };
    core.web_changed(view, state);
}

#[test]
fn a_page_of_the_web_opens_signed_in_through_a_one_time_sign_in() {
    let fake = minting(HOP);
    let shown = Arc::new(Shown::default());
    let core = desk("web-sign-in", &fake, &shown, true);
    let events = core.events().subscribe_addressed();
    let view = open(&core, BROWSER, PAGE);
    assert_eq!(shown.asked(), [format!("open {HOP}")]);
    let asked = fake.seen_at("POST", LINKS);
    assert_eq!(asked.len(), 1);
    assert_eq!(
        asked[0].body,
        json!({ "next": "/agents/ag_1/conversations/c_1" })
    );
    assert_eq!(asked[0].headers["authorization"], "Bearer token-1");
    assert_eq!(asked[0].headers["cookie"], "endue_rt=rt-1");
    // The code is in the views' cookie jar, on the platform's sign-in endpoint, before the page.
    let planted = shown.cookies.lock().unwrap().clone();
    assert_eq!(
        planted,
        [WebCookie {
            url: format!("{}{COOKIE_PATH}", fake.url()),
            name: "endue_handoff".to_owned(),
            value: "c0de".to_owned(),
            path: COOKIE_PATH.to_owned(),
            expires_in: 60,
        }]
    );
    // Nothing of it reaches the Browser.
    at(&core, &view, HOP);
    let heard = named(&events, "web.changed");
    assert!(!heard[0].data().to_string().contains("c0de"));
    // On the web now: its next page goes as it is, with no second link.
    at(&core, &view, PAGE);
    load(&core, BROWSER, &view, "https://endue.ai/agents/ag_2");
    assert_eq!(shown.asked()[1], "load https://endue.ai/agents/ag_2");
    // From another site, the web is signed in to again.
    at(&core, &view, "https://example.com/");
    load(&core, BROWSER, &view, "https://endue.ai");
    assert_eq!(shown.asked()[2], format!("load {HOP}"));
    let asked = fake.seen_at("POST", LINKS);
    assert_eq!(asked.len(), 2);
    assert_eq!(asked[1].body, json!({ "next": "/" }));
}

#[test]
fn only_the_browsers_pages_of_the_web_are_signed_in() {
    let fake = minting(HOP);
    let shown = Arc::new(Shown::default());
    let core = desk("web-sign-in-only", &fake, &shown, true);
    open(&core, OTHER, PAGE);
    open(&core, BROWSER, "https://example.com/");
    open(&core, BROWSER, "https://endue.ai.example.com/");
    open(&core, BROWSER, "https://endue.ai/auth/login?next=%2F");
    open(&core, BROWSER, "https://endue.live/");
    let view = open(&core, BROWSER, "https://example.org/");
    load(&core, BROWSER, &view, "http://endue.ai/");
    assert!(fake.seen_at("POST", LINKS).is_empty());
    assert_eq!(
        shown.asked(),
        [
            format!("open {PAGE}"),
            "open https://example.com/".to_owned(),
            "open https://endue.ai.example.com/".to_owned(),
            "open https://endue.ai/auth/login?next=%2F".to_owned(),
            "open https://endue.live/".to_owned(),
            "open https://example.org/".to_owned(),
            "load http://endue.ai/".to_owned(),
        ]
    );
}

#[test]
fn a_signed_out_desk_asks_for_no_link() {
    let fake = minting(HOP);
    let shown = Arc::new(Shown::default());
    let core = desk("web-sign-in-out", &fake, &shown, false);
    open(&core, BROWSER, PAGE);
    assert!(fake.seen_at("POST", LINKS).is_empty());
    assert_eq!(shown.asked(), [format!("open {PAGE}")]);
}

#[test]
fn without_a_sign_in_the_page_opens_as_it_was_asked_for() {
    // endue AI has no sign-in links.
    let fake = FakePlatform::start();
    fake.state().fail_at(LINKS, 404, "NOT_FOUND", "Cannot POST");
    let shown = Arc::new(Shown::default());
    let core = desk("web-sign-in-none", &fake, &shown, true);
    open(&core, BROWSER, PAGE);
    assert_eq!(fake.seen_at("POST", LINKS).len(), 1);
    assert_eq!(shown.asked(), [format!("open {PAGE}")]);
    // A cookie jar that takes no cookie.
    let fake = minting(HOP);
    let locked = Arc::new(Shown {
        locked: true,
        ..Shown::default()
    });
    let core = desk("web-sign-in-locked", &fake, &locked, true);
    open(&core, BROWSER, PAGE);
    assert_eq!(locked.asked(), [format!("open {PAGE}")]);
    // A sign-in through anywhere but the web's own sign-in page is not followed.
    for elsewhere in [
        "https://example.com/auth/handoff#next=%2F",
        "https://endue.ai/agents/ag_1",
        "https://endue.ai.example.com/auth/handoff#next=%2F",
    ] {
        let fake = minting(elsewhere);
        let shown = Arc::new(Shown::default());
        let core = desk("web-sign-in-elsewhere", &fake, &shown, true);
        open(&core, BROWSER, PAGE);
        assert_eq!(fake.seen_at("POST", LINKS).len(), 1);
        assert_eq!(shown.asked(), [format!("open {PAGE}")], "{elsewhere}");
        assert!(shown.cookies.lock().unwrap().is_empty(), "{elsewhere}");
    }
}
