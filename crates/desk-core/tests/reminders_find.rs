//! Acceptance tests of #1496: Eris reads the person's reminders through `desk.reminders.find`, on
//! desk-sys's `FakeCalendar`, never the OS. It is registered only while `desk.reminders` is
//! connected, reads the source at the call, filters by words, list, status and due range, answers
//! every reminder list for a save, and runs for Eris with no prompt while any other agent needs its
//! scope.

mod layer;

use std::sync::Arc;
use std::time::Duration;

use desk_bridge::ErrorCode;
use desk_sys::calendar::fake::FakeCalendar;
use desk_sys::calendar::{Authorization, Calendar, CalendarSource, Change};
use layer::fixtures::{calendars, mac, mac_desk, reminder};
use layer::{DAY, Desk, NOW, time};
use serde_json::{Value, json};

const ERIS: &str = "agent:eris";
const FIND: &str = "desk.reminders.find";

/// The fake Mac with two more lists, Errands (two reminders) and Someday (empty).
fn desk(tag: &str) -> (Desk, Arc<FakeCalendar>) {
    let mut lists = calendars();
    for (id, title) in [("list-errands", "Errands"), ("list-someday", "Someday")] {
        lists.push(Calendar {
            id: id.to_owned(),
            title: title.to_owned(),
            color: None,
        });
    }
    let mut milk = reminder("r-milk", "Buy milk", Some(NOW + DAY), None);
    milk.list = "list-errands".to_owned();
    let mut stamps = reminder("r-stamps", "Stamps", None, None);
    stamps.list = "list-errands".to_owned();
    let mut rent = reminder("r-rent", "Pay rent", Some(NOW + 2 * DAY), None);
    rent.priority = Some(1);
    let lists = mac().with_calendars(lists);
    let calendar = lists.with_lists(&["list-home", "list-errands", "list-someday"]);
    let calendar = calendar.with_reminders(vec![
        milk,
        stamps,
        rent,
        reminder("r-tax", "File taxes", Some(NOW + 20 * DAY), None),
        reminder("r-called", "Call the bank", None, Some(NOW - 2 * DAY)),
    ]);
    mac_desk(tag, calendar)
}

fn connected(tag: &str) -> (Desk, Arc<FakeCalendar>) {
    let (desk, calendar) = desk(tag);
    desk.connect(json!({ "connector": "desk.reminders" }))
        .unwrap();
    (desk, calendar)
}

fn tools(desk: &Desk) -> Vec<Value> {
    let tools = desk.ok(ERIS, "cmd.tools", json!({}));
    tools["tools"].as_array().unwrap().clone()
}

/// cmd.invoke as `caller`, then the cmd.answered that follows: its data. No card may come first.
fn invoked(desk: &Desk, caller: &str, args: Value) -> Value {
    let scope = json!({ "permission": "cmd:invoke", "ids": [FIND] });
    let params = json!({ "id": FIND, "args": args, "scope": scope });
    desk.ok(caller, "cmd.invoke", params);
    loop {
        let delivery = desk.seen.recv_timeout(Duration::from_secs(10));
        let event = serde_json::to_value(delivery.expect("no cmd.answered within 10 s").event);
        let event = event.unwrap();
        assert_ne!(
            event["event"], "perm.approval",
            "the find waits for no card"
        );
        if event["event"] == "cmd.answered" {
            return event["data"].clone();
        }
    }
}

fn find(desk: &Desk, args: Value) -> Value {
    let answered = invoked(desk, ERIS, args);
    assert_eq!(answered["ok"], true, "{answered}");
    answered["result"].clone()
}

fn titles(found: &Value) -> Vec<String> {
    let reminders = found["reminders"].as_array().unwrap();
    reminders
        .iter()
        .map(|r| r["title"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn the_find_is_a_read_only_tool_while_reminders_are_connected() {
    let (desk, _) = desk("reminders-find-tool");
    assert!(tools(&desk).iter().all(|t| t["command"] != FIND));
    desk.connect(json!({ "connector": "desk.reminders" }))
        .unwrap();
    let listed = tools(&desk);
    let tool = listed.iter().find(|t| t["command"] == FIND);
    let tool = tool.expect("the find is among Eris's tools");
    assert_eq!(tool["readOnly"], true, "{tool}");
    // Gone with the instance.
    let scope = json!({ "permission": "connector:manage" });
    let params = json!({ "connector": "desk.reminders", "instance": "default", "scope": scope });
    desk.ok("desk", "connector.disconnect", params);
    assert!(tools(&desk).iter().all(|t| t["command"] != FIND));
}

#[test]
fn the_open_reminders_by_due_date_and_every_list() {
    let (desk, _) = connected("reminders-find-open");
    let found = find(&desk, json!({}));
    assert_eq!(
        titles(&found),
        ["Buy milk", "Pay rent", "File taxes", "Stamps"],
        "due first, undated last: {found}"
    );
    let milk = &found["reminders"][0];
    assert_eq!(milk["id"], "r-milk");
    assert_eq!(milk["list"], "list-errands");
    assert_eq!(milk["listTitle"], "Errands");
    assert_eq!(milk["due"], time(NOW + DAY));
    assert!(milk.get("completed").is_none(), "{milk}");
    let rent = &found["reminders"][1];
    assert_eq!(rent["priority"], 1, "{rent}");
    // Every list, the empty one too, so a save can name one.
    let lists: Vec<&str> = found["lists"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["title"].as_str().unwrap())
        .collect();
    assert_eq!(lists, ["Errands", "Home", "Someday"]);
    assert_eq!(found["more"], 0);
    assert_eq!(found["from"], "reminders");
}

#[test]
fn words_list_status_and_due_range_narrow_it() {
    let (desk, _) = connected("reminders-find-filters");
    // Words in the title, any case, or in the list's title.
    assert_eq!(
        titles(&find(&desk, json!({ "text": "RENT" }))),
        ["Pay rent"]
    );
    assert_eq!(
        titles(&find(&desk, json!({ "text": "errand" }))),
        ["Buy milk", "Stamps"]
    );
    // A list by title (any case) or by id.
    let home = find(&desk, json!({ "list": "home" }));
    assert_eq!(titles(&home), ["Pay rent", "File taxes"]);
    let errands = find(&desk, json!({ "list": "list-errands" }));
    assert_eq!(titles(&errands), ["Buy milk", "Stamps"]);
    // Done ones, and all.
    let done = find(&desk, json!({ "status": "completed" }));
    assert_eq!(titles(&done), ["Call the bank"]);
    assert_eq!(done["reminders"][0]["completed"], time(NOW - 2 * DAY));
    let all = find(&desk, json!({ "status": "all" }));
    assert_eq!(titles(&all).len(), 5);
    // Due within the week: the undated are left out.
    let week = json!({ "dueAfter": time(NOW), "dueBefore": time(NOW + 7 * DAY) });
    assert_eq!(titles(&find(&desk, week)), ["Buy milk", "Pay rent"]);
    // At most the limit, and how many more.
    let one = find(&desk, json!({ "limit": 1 }));
    assert_eq!(titles(&one), ["Buy milk"]);
    assert_eq!(one["more"], 3);
}

#[test]
fn it_reads_the_source_at_the_call() {
    let (desk, calendar) = connected("reminders-find-fresh");
    desk.tick();
    // Added on the phone after the sync.
    let added = Change::AddReminder {
        list: "list-home".to_owned(),
        title: "Water the plants".to_owned(),
        due: None,
        priority: None,
    };
    calendar.save(&[added]).unwrap();
    let found = find(&desk, json!({ "text": "plants" }));
    assert_eq!(titles(&found), ["Water the plants"]);
}

#[test]
fn a_bad_ask_or_no_access_answers_in_words() {
    let (desk, calendar) = connected("reminders-find-refused");
    // Refused at the call by the args' schema, or answered as a failure.
    let failed = |args: Value| {
        let scope = json!({ "permission": "cmd:invoke", "ids": [FIND] });
        let params = json!({ "id": FIND, "args": args, "scope": scope });
        if let Err(refused) = desk.call(ERIS, "cmd.invoke", params.clone()) {
            assert_eq!(
                refused.code,
                ErrorCode::InvalidParams,
                "{}",
                refused.message
            );
            return refused.message;
        }
        let answered = loop {
            let delivery = desk.seen.recv_timeout(Duration::from_secs(10));
            let event = serde_json::to_value(delivery.expect("no answer").event).unwrap();
            if event["event"] == "cmd.answered" {
                break event["data"].clone();
            }
        };
        assert_eq!(answered["ok"], false, "{answered}");
        answered["error"]["message"].as_str().unwrap().to_owned()
    };
    let unknown = failed(json!({ "list": "Groceries" }));
    assert!(unknown.contains("Errands, Home, Someday"), "{unknown}");
    let status = failed(json!({ "status": "soon" }));
    assert!(status.contains("completed"), "{status}");
    let due = failed(json!({ "dueBefore": "tomorrow" }));
    assert!(due.contains("tomorrow"), "{due}");
    // The person took access back in System Settings: nothing reaches the source.
    calendar.set_authorization(Authorization::Denied);
    let reads = calendar.calls();
    let why = failed(json!({}));
    assert!(why.contains("System Settings"), "{why}");
    assert_eq!(calendar.calls(), reads, "nothing reached the source");
}

#[test]
fn another_agent_needs_its_scope() {
    let (desk, _) = connected("reminders-find-scope");
    let scope = json!({ "permission": "cmd:invoke", "ids": [FIND] });
    let params = json!({ "id": FIND, "args": {}, "scope": scope });
    let refused = desk.fails(
        "agent:helper",
        "cmd.invoke",
        params,
        ErrorCode::PermissionDenied,
    );
    assert!(!refused.message.is_empty());
}
