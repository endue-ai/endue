//! The review of an app Eris makes (#2016, ADR 0949): the first time it asks for a permission it
//! declares after a save, the person answers one perm.prompt for everything it declares, each
//! permission marked new against the version they last allowed. Allow grants all of it, always,
//! until the next save, after a restart too; Don't allow grants nothing, and its requests are
//! refused without a prompt until the next save, after a restart too. app.review puts it in front
//! again from Settings, where Don't allow takes back what Allow gave. An app with no permissions
//! needs no review.

mod made;

use desk_bridge::ErrorCode;
use made::*;
use serde_json::{Value, json};

const OPEN_METEO: &str = "api.open-meteo.com";

/// Weather reads the calendar and reaches one host; its forecast only reads.
fn weather(core: &desk_core::Core, hosts_: &[&str]) {
    let permissions = json!([calendar_read(), hosts(hosts_)]);
    save(
        core,
        made(permissions, json!([command("forecast", reads())])),
    )
    .unwrap();
}

/// `caller` asks for `permission` on a thread, and the review it raises comes out.
fn asked_for(
    core: &desk_core::Core,
    deliveries: &std::sync::mpsc::Receiver<desk_core::Delivery>,
    permission: Value,
    decide: impl FnOnce(&Seen) -> bool,
) -> Value {
    std::thread::scope(|s| {
        let asking = s.spawn(|| ask(core, APP, permission));
        let prompt = wait_for(deliveries, "perm.prompt");
        let granted = decide(&prompt);
        answer(core, &prompt.data()["promptId"], granted).unwrap();
        asking.join().unwrap().unwrap()
    })
}

#[test]
fn the_first_request_after_a_save_raises_one_review_of_everything_declared() {
    let home = home("review-first");
    let (core, deliveries) = desk(&home);
    weather(&core, &[OPEN_METEO]);
    let (first, second) = std::thread::scope(|s| {
        let first = s.spawn(|| ask(&core, APP, hosts(&[OPEN_METEO])));
        let prompt = wait_for(&deliveries, "perm.prompt");
        let data = prompt.data().clone();
        assert_eq!(data["caller"], APP);
        assert_eq!(data["permission"], hosts(&[OPEN_METEO]));
        assert_eq!(data["duration"], "always");
        assert_eq!(
            data["review"],
            json!({
                "permissions": [
                    { "permission": calendar_read(), "new": true },
                    { "permission": hosts(&[OPEN_METEO]), "new": true }
                ],
                "hosts": [OPEN_METEO],
                "commands": [{ "id": FORECAST, "title": "The forecast", "readOnly": true }]
            })
        );
        // It goes to the holders of perm:manage alone, who answer for the person.
        assert_eq!(prompt.to, made::support::strings(&[RUNTIME]));
        // A second request while it is out waits for the same review.
        let second = s.spawn(|| ask(&core, APP, calendar_read()));
        no_prompt(&deliveries);
        answer(&core, &data["promptId"], true).unwrap();
        (
            first.join().unwrap().unwrap(),
            second.join().unwrap().unwrap(),
        )
    });
    assert_eq!(first["granted"], true);
    assert_eq!(first["grant"]["permission"], hosts(&[OPEN_METEO]));
    assert_eq!(second["granted"], true);
    assert_eq!(second["grant"]["permission"], calendar_read());
    let held: Vec<(Value, Value)> = grants(&core)
        .iter()
        .map(|g| (g["permission"].clone(), g["duration"].clone()))
        .collect();
    assert_eq!(
        held,
        [
            (calendar_read(), json!("always")),
            (hosts(&[OPEN_METEO]), json!("always"))
        ]
    );
    no_prompt(&deliveries);
}

#[test]
fn an_allow_stands_after_a_restart_and_a_save_asks_again_marking_what_changed() {
    let home = home("review-restart");
    {
        let (core, deliveries) = desk(&home);
        weather(&core, &[OPEN_METEO]);
        let granted = asked_for(&core, &deliveries, calendar_read(), |_| true);
        assert_eq!(granted["granted"], true);
    }
    let (core, deliveries) = desk(&home);
    let again = ask(&core, APP, hosts(&[OPEN_METEO])).unwrap();
    assert_eq!(again["granted"], true);
    no_prompt(&deliveries);
    // A new version takes the grants back; what it declares as before is not new.
    weather(&core, &[OPEN_METEO, "tiles.example.org"]);
    assert!(grants(&core).is_empty());
    let both = hosts(&[OPEN_METEO, "tiles.example.org"]);
    let granted = asked_for(&core, &deliveries, both.clone(), |prompt| {
        assert_eq!(
            prompt.data()["review"]["permissions"],
            json!([
                { "permission": calendar_read(), "new": false },
                { "permission": both, "new": true }
            ])
        );
        true
    });
    assert_eq!(granted["granted"], true);
}

#[test]
fn dont_allow_grants_nothing_and_holds_until_the_next_save_after_a_restart_too() {
    let home = home("review-refused");
    {
        let (core, deliveries) = desk(&home);
        weather(&core, &[OPEN_METEO]);
        let refused = asked_for(&core, &deliveries, hosts(&[OPEN_METEO]), |_| false);
        assert_eq!(refused, json!({ "granted": false }));
        assert!(grants(&core).is_empty());
        let again = ask(&core, APP, calendar_read()).unwrap();
        assert_eq!(
            again,
            json!({ "granted": false, "reason": "review-refused" })
        );
        no_prompt(&deliveries);
    }
    let (core, deliveries) = desk(&home);
    let after = ask(&core, APP, hosts(&[OPEN_METEO])).unwrap();
    assert_eq!(
        after,
        json!({ "granted": false, "reason": "review-refused" })
    );
    no_prompt(&deliveries);
    // The next save asks again; the version refused was never allowed, so all is new.
    weather(&core, &[OPEN_METEO]);
    let granted = asked_for(&core, &deliveries, calendar_read(), |prompt| {
        let all_new = prompt.data()["review"]["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .all(|p| p["new"] == true);
        assert!(all_new);
        true
    });
    assert_eq!(granted["granted"], true);
}

#[test]
fn app_review_puts_it_in_front_again_and_dont_allow_there_takes_the_grants_back() {
    let home = home("review-again");
    let (core, deliveries) = desk(&home);
    weather(&core, &[OPEN_METEO]);
    asked_for(&core, &deliveries, calendar_read(), |_| true);
    assert_eq!(grants(&core).len(), 2);
    let review = |core: &desk_core::Core| {
        let params = json!({ "app": APP, "scope": made::support::app_manage() });
        call(core, RUNTIME, "app.review", params).unwrap()
    };
    assert_eq!(review(&core), json!({ "asked": true }));
    let prompt = wait_for(&deliveries, "perm.prompt");
    assert_eq!(prompt.data()["caller"], APP);
    let listed_ = &prompt.data()["review"]["permissions"];
    assert!(
        listed_
            .as_array()
            .unwrap()
            .iter()
            .all(|p| p["new"] == false)
    );
    // Asked again while it is out, it stays one review.
    assert_eq!(review(&core), json!({ "asked": true }));
    no_prompt(&deliveries);
    answer(&core, &prompt.data()["promptId"], false).unwrap();
    assert!(grants(&core).is_empty());
    let refused = ask(&core, APP, calendar_read()).unwrap();
    assert_eq!(refused["reason"], "review-refused");
    assert_eq!(review(&core), json!({ "asked": true }));
    let prompt = wait_for(&deliveries, "perm.prompt");
    answer(&core, &prompt.data()["promptId"], true).unwrap();
    assert_eq!(ask(&core, APP, calendar_read()).unwrap()["granted"], true);
    // An app with nothing to review, or that is no made app, is not asked about.
    let params = json!({ "app": "endue.notes", "scope": made::support::app_manage() });
    assert_eq!(
        call(&core, RUNTIME, "app.review", params).unwrap(),
        json!({ "asked": false })
    );
    let unscoped = call(
        &core,
        APP,
        "app.review",
        json!({ "app": APP, "scope": made::support::app_manage() }),
    );
    assert_eq!(unscoped.unwrap_err().code, ErrorCode::PermissionDenied);
}

#[test]
fn revoking_one_of_its_grants_brings_the_review_back_at_next_use() {
    let home = home("review-revoked");
    let (core, deliveries) = desk(&home);
    weather(&core, &[OPEN_METEO]);
    asked_for(&core, &deliveries, calendar_read(), |_| true);
    let first = grants(&core)[0]["grantId"].clone();
    call(&core, APP, "perm.revoke", json!({ "grantId": first })).unwrap();
    let granted = asked_for(&core, &deliveries, hosts(&[OPEN_METEO]), |prompt| {
        assert!(prompt.data()["review"].is_object());
        true
    });
    assert_eq!(granted["granted"], true);
    assert_eq!(grants(&core).len(), 2);
}

#[test]
fn no_approval_level_skips_the_review() {
    let home = home("review-level");
    let (core, deliveries) = desk(&home);
    let level = json!({ "key": "eris.approvals", "value": "never" });
    call(&core, RUNTIME, "settings.set", level).unwrap();
    weather(&core, &[OPEN_METEO]);
    register(&core, &[FORECAST]);
    let waits = invoke(&core, ERIS, FORECAST).unwrap_err();
    assert_eq!(waits.code, ErrorCode::PermissionDenied);
    let prompt = wait_for(&deliveries, "perm.prompt");
    assert!(prompt.data()["review"].is_object());
    // Her own answer is no answer: answering takes perm:manage, which only the person can give her.
    let hers = json!({ "promptId": prompt.data()["promptId"], "granted": true,
        "duration": "always", "scope": { "permission": "perm:manage" } });
    let refused = std::thread::scope(|s| {
        let answering = s.spawn(|| call(&core, ERIS, "perm.answer", hers));
        let asked = wait_for(&deliveries, "perm.prompt");
        assert_eq!(asked.data()["caller"], ERIS);
        assert_eq!(asked.data()["permission"]["permission"], "perm:manage");
        answer(&core, &asked.data()["promptId"], false).unwrap();
        answering.join().unwrap()
    });
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(grants(&core).is_empty());
    answer(&core, &prompt.data()["promptId"], true).unwrap();
    assert!(invoke(&core, ERIS, FORECAST).unwrap()["invocationId"].is_string());
}

#[test]
fn an_app_with_no_permissions_needs_no_review_and_asks_for_nothing() {
    let home = home("review-none");
    let (core, deliveries) = desk(&home);
    save(
        &core,
        made(json!([]), json!([command("forecast", json!({}))])),
    )
    .unwrap();
    let undeclared = ask(&core, APP, calendar_read()).unwrap();
    assert_eq!(
        undeclared,
        json!({ "granted": false, "reason": "undeclared" })
    );
    register(&core, &[FORECAST]);
    assert!(invoke(&core, ERIS, FORECAST).unwrap()["invocationId"].is_string());
    no_prompt(&deliveries);
}
