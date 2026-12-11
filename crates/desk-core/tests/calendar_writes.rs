//! Acceptance tests of #1105: writes to the OS calendar through the built-in connectors (ADR 0481),
//! on desk-sys's `FakeCalendar`, never the OS. A connected `desk.calendar` or `desk.reminders`
//! declares its save as an action; a batch waits for one card that names the calendar and its
//! account; a deletion or a change that tells someone waits every time; Undo takes a batch back
//! from the receipt or the desk's undo stack; the first write asks the OS.

mod layer;

use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{BridgeError, ErrorCode};
use desk_sys::calendar::fake::FakeCalendar;
use desk_sys::calendar::{Authorization, CalendarSource, Status};
use layer::fixtures::{by_id, mac, mac_desk};
use layer::{DAY, Desk, HOUR, NOW, time};
use serde_json::{Value, json};

const ERIS: &str = "agent:eris";
const SAVE: &str = "desk.calendar.save";
const REMIND: &str = "desk.reminders.save";

/// The fake Mac of the connector tests, its calendars in iCloud, the weekly review with a guest.
fn desk(tag: &str) -> (Desk, Arc<FakeCalendar>) {
    let calendar = mac()
        .with_accounts(&[("cal-work", "iCloud"), ("list-home", "iCloud")])
        .with_attendees("e-review", &["jun@example.com"]);
    let (desk, calendar) = mac_desk(tag, calendar);
    desk.grant("desk", json!({ "permission": "perm:manage" }));
    (desk, calendar)
}

fn connected(tag: &str) -> (Desk, Arc<FakeCalendar>) {
    let (desk, calendar) = desk(tag);
    desk.connect(json!({ "connector": "desk.calendar" }))
        .unwrap();
    desk.connect(json!({ "connector": "desk.reminders" }))
        .unwrap();
    (desk, calendar)
}

fn invoke(desk: &Desk, caller: &str, id: &str, args: Value) -> Result<Value, BridgeError> {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    desk.call(
        caller,
        "cmd.invoke",
        json!({ "id": id, "args": args, "scope": scope }),
    )
}

/// Eris's call, its card answered `answer`: the card's data, what the command answered and the
/// receipt it left.
fn carded(desk: &Desk, id: &str, args: Value, answer: &str) -> (Value, Value, Option<Value>) {
    let card = std::thread::scope(|s| {
        let core = desk.core.clone();
        let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
        let params = json!({ "id": id, "args": args, "scope": scope });
        let acting = s.spawn(move || layer::call(&core, ERIS, "cmd.invoke", params));
        let (_, card) = desk.wait_for("perm.approval");
        let params = json!({ "approvalId": card["approvalId"], "answer": answer,
            "scope": { "permission": "perm:manage" } });
        desk.ok("desk", "perm.approve", params);
        let started = acting.join().unwrap();
        assert_eq!(started.is_ok(), answer != "deny", "{started:?}");
        card
    });
    if answer == "deny" {
        return (card, Value::Null, None);
    }
    let (result, receipt) = answered_with_receipt(desk);
    (card, result, receipt)
}

/// The next cmd.answered: its result, or a panic with its error.
fn answered(desk: &Desk) -> Value {
    answered_with_receipt(desk).0
}

/// The next cmd.answered's result, and the receipt with a change that came before it.
fn answered_with_receipt(desk: &Desk) -> (Value, Option<Value>) {
    let mut receipt = None;
    loop {
        let delivery = desk.seen.recv_timeout(Duration::from_secs(10));
        let event = serde_json::to_value(delivery.expect("no cmd.answered within 10 s").event);
        let event = event.unwrap();
        let data = event["data"].clone();
        match event["event"].as_str() {
            Some("perm.approval.done") if data["change"].is_string() => receipt = Some(data),
            Some("cmd.answered") => {
                assert_eq!(data["ok"], true, "{data}");
                return (data["result"].clone(), receipt);
            }
            _ => {}
        }
    }
}

fn level(desk: &Desk, level: &str) {
    desk.ok(
        "desk",
        "settings.set",
        json!({ "key": "eris.approvals", "value": level }),
    );
}

fn starts(calendar: &FakeCalendar, id: &str) -> Vec<String> {
    let events = calendar
        .events(&time(NOW - DAY), &time(NOW + 30 * DAY))
        .unwrap();
    events
        .into_iter()
        .filter(|e| e.id == id)
        .map(|e| e.start)
        .collect()
}

#[test]
fn the_connectors_declare_their_actions() {
    let (desk, _) = connected("writes-actions");
    let listed = desk.connectors();
    let actions = |id: &str| by_id(&listed, id)["resources"][0]["actions"].clone();
    assert_eq!(actions("desk.calendar"), json!([SAVE]));
    assert_eq!(actions("desk.reminders"), json!([REMIND]));
    let tools = desk.ok(ERIS, "cmd.tools", json!({}));
    let tools = tools["tools"].as_array().unwrap();
    for id in [SAVE, REMIND] {
        let tool = tools.iter().find(|t| t["command"] == id);
        let tool = tool.unwrap_or_else(|| panic!("{id} is not among Eris's tools"));
        assert_eq!(
            (tool["irreversible"].clone(), tool["granted"].clone()),
            (json!(true), json!(true))
        );
    }
    // Gone with the instance.
    let scope = json!({ "permission": "connector:manage" });
    let params = json!({ "connector": "desk.calendar", "instance": "default", "scope": scope });
    desk.ok("desk", "connector.disconnect", params);
    assert!(
        desk.ok(ERIS, "cmd.tools", json!({}))["tools"]
            .as_array()
            .unwrap()
            .iter()
            .all(|t| t["command"] != SAVE)
    );
}

#[test]
fn a_batch_waits_for_one_card_naming_the_calendar_and_account() {
    let (desk, calendar) = connected("writes-batch");
    desk.tick();
    let standup = time(NOW + 9 * HOUR);
    let args = json!({ "calendar": "Work", "calendarTitle": "Not this", "changes": [
        { "do": "update", "id": "e-standup", "start": time(NOW + 10 * HOUR) },
        { "do": "add", "title": "Lunch", "start": time(NOW + 12 * HOUR), "end": time(NOW + 13 * HOUR) },
        { "do": "add", "title": "Gym", "start": time(NOW + 18 * HOUR), "end": time(NOW + 19 * HOUR) },
    ] });
    let (card, result, _) = carded(&desk, SAVE, args, "once");
    let preview: Value = serde_json::from_str(card["preview"]["text"].as_str().unwrap()).unwrap();
    assert_eq!(
        (preview["calendarTitle"].clone(), preview["account"].clone()),
        (json!("Work"), json!("iCloud"))
    );
    assert!(preview.get("tells").is_none());
    assert_eq!(result["saved"], 3);
    assert_eq!(calendar.saves(), 1);
    assert_eq!(starts(&calendar, "e-standup"), [time(NOW + 10 * HOUR)]);
    assert_ne!(standup, time(NOW + 10 * HOUR));
    let items = desk.items(json!({ "kinds": ["event"] }));
    let titles: Vec<&str> = items.iter().filter_map(|i| i["title"].as_str()).collect();
    assert!(
        titles.contains(&"Lunch") && titles.contains(&"Gym"),
        "{titles:?}"
    );
    assert_eq!(
        by_id(&items, "e-standup")["start"],
        json!(time(NOW + 10 * HOUR))
    );
}

#[test]
fn a_deletion_or_a_change_that_tells_attendees_waits_every_time() {
    let (desk, calendar) = connected("writes-every-time");
    level(&desk, "never");
    // At never an ordinary batch runs without a card.
    let add = json!({ "calendar": "cal-work", "changes": [
        { "do": "add", "title": "Focus", "start": time(NOW + 14 * HOUR), "end": time(NOW + 15 * HOUR) },
    ] });
    assert!(invoke(&desk, ERIS, SAVE, add).is_ok());
    answered(&desk);
    assert!(
        desk.named("perm.approval", Duration::from_millis(50))
            .is_empty()
    );
    // A deletion still waits, and offers no always answer.
    let delete =
        json!({ "calendar": "cal-work", "changes": [{ "do": "delete", "id": "e-standup" }] });
    let (card, ..) = carded(&desk, SAVE, delete, "once");
    assert!(
        card.get("always").is_none() && card.get("task").is_none(),
        "{card}"
    );
    assert!(starts(&calendar, "e-standup").is_empty());
    // Moving the weekly review tells its guest: the card says who, every time.
    let review = format!("e-review@{}", time(NOW + DAY));
    let moved = json!({ "calendar": "cal-work", "changes": [
        { "do": "update", "id": review, "title": "Weekly review (moved)" },
    ] });
    for _ in 0..2 {
        let (card, ..) = carded(&desk, SAVE, moved.clone(), "once");
        let preview: Value =
            serde_json::from_str(card["preview"]["text"].as_str().unwrap()).unwrap();
        assert_eq!(preview["tells"], json!(["jun@example.com"]));
    }
}

#[test]
fn undo_takes_the_batch_back() {
    let (desk, calendar) = connected("writes-undo");
    let moved = json!({ "calendar": "cal-work", "changes": [
        { "do": "update", "id": "e-standup", "start": time(NOW + 11 * HOUR) },
    ] });
    // Eris's save leaves a receipt whose Undo moves it back.
    let (.., receipt) = carded(&desk, SAVE, moved.clone(), "once");
    let receipt = receipt.expect("a receipt");
    assert_eq!(
        (receipt["change"].clone(), receipt["undoable"].clone()),
        (json!("calendar-saved"), json!(true))
    );
    assert_eq!(starts(&calendar, "e-standup"), [time(NOW + 11 * HOUR)]);
    let params =
        json!({ "approvalId": receipt["approvalId"], "scope": { "permission": "perm:manage" } });
    desk.ok("desk", "perm.undoApproval", params);
    assert_eq!(starts(&calendar, "e-standup"), [time(NOW + 9 * HOUR)]);
    // The person's own save goes on the undo stack.
    desk.grant("desk", json!({ "permission": "cmd:invoke", "ids": ["*"] }));
    invoke(&desk, "desk", SAVE, moved).unwrap();
    answered(&desk);
    assert_eq!(starts(&calendar, "e-standup"), [time(NOW + 11 * HOUR)]);
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    let undone = desk.ok("desk", "cmd.undo", json!({ "scope": scope }));
    assert_eq!(undone["undone"]["command"], SAVE);
    answered(&desk);
    assert_eq!(starts(&calendar, "e-standup"), [time(NOW + 9 * HOUR)]);
    // A series deletion offers no Undo.
    let series = json!({ "calendar": "cal-work", "changes": [
        { "do": "delete", "id": format!("e-review@{}", time(NOW + DAY)), "span": "all" },
    ] });
    invoke(&desk, "desk", SAVE, series).unwrap();
    assert!(answered(&desk).get("undo").is_none());
    assert!(starts(&calendar, "e-review").is_empty());
    let undone = desk.ok("desk", "cmd.undo", json!({ "scope": scope }));
    assert!(undone.get("undone").is_none_or(Value::is_null), "{undone}");
}

#[test]
fn the_first_write_asks_the_os() {
    // Connected before, the OS never asked since: the first save asks and goes on at a yes.
    let (desk, _) = connected("writes-ask");
    let add = json!({ "list": "Home", "changes": [{ "do": "add", "title": "Water the plants" }] });
    let fresh = Arc::new(mac());
    let desk = desk.restart(Some(fresh.clone()));
    desk.grant("desk", json!({ "permission": "cmd:invoke", "ids": ["*"] }));
    assert_eq!(fresh.authorization(), Authorization::NotDetermined);
    invoke(&desk, "desk", REMIND, add.clone()).unwrap();
    answered(&desk);
    assert_eq!(fresh.authorization(), Authorization::FullAccess);
    let open = fresh.reminders(Status::Open).unwrap();
    assert!(open.iter().any(|r| r.title == "Water the plants"));
    // Refused: permission_denied, and nothing is saved.
    let refused = Arc::new(mac().with_answer(Authorization::Denied));
    let desk = desk.restart(Some(refused.clone()));
    desk.grant("desk", json!({ "permission": "cmd:invoke", "ids": ["*"] }));
    let error = invoke(&desk, "desk", REMIND, add).unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied, "{}", error.message);
    assert_eq!(refused.saves(), 0);
}

#[test]
fn remind_me_tomorrow_adds_a_reminder() {
    let (desk, calendar) = connected("writes-reminders");
    let tomorrow = time(NOW + DAY);
    let args = json!({ "list": "Home", "changes": [
        { "do": "add", "title": "Ring the bank", "due": tomorrow },
        { "do": "update", "id": "r-rent", "title": "Pay the rent", "priority": null },
        { "do": "complete", "id": "r-rent" },
        { "do": "complete", "id": "r-called", "done": false },
    ] });
    let (card, result, receipt) = carded(&desk, REMIND, args, "once");
    assert_eq!(receipt.expect("a receipt")["change"], "reminders-saved");
    assert_eq!(card["target"], REMIND);
    assert_eq!(result["saved"], 4);
    let all = calendar.reminders(Status::All).unwrap();
    let named = |title: &str| all.iter().find(|r| r.title == title).cloned();
    let call = named("Ring the bank").expect("the new reminder");
    assert_eq!(
        (call.due.as_deref(), call.completed.is_none()),
        (Some(tomorrow.as_str()), true)
    );
    let rent = named("Pay the rent").expect("renamed");
    assert!(rent.completed.is_some() && rent.priority.is_none());
    assert!(
        named("Call the bank").is_some_and(|r| r.completed.is_none()),
        "opened again"
    );
    let delete = json!({ "list": "list-home", "changes": [{ "do": "delete", "id": call.id }] });
    let _ = carded(&desk, REMIND, delete, "once");
    let left = calendar.reminders(Status::All).unwrap();
    assert!(left.iter().all(|r| r.title != "Ring the bank"));
}
