//! A line that asks for an app in words that no list has opens it once the decision model says that it
//! does (ADR 0988). One that does not run is told of where the line names it, and is only opened: what
//! the line asks of its window is never done to the one in front.

mod common;
mod page_desk;
mod quick_desk;
mod support;

use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_intent::fake::FakeDecisions;
use desk_intent::{ACTION, APP};
use page_desk::*;
use serde_json::{Value, json};

/// The apps that run, the desk among them.
const RUNNING: &[&str] = &["endue", "Google Chrome", "Slack"];

/// The person looks at Slack with a decision model that is sure of the row `action` and of the app
/// `app` of its question.
fn picking(tag: &str, action: &str, app: &str) -> (Desk, Arc<FakeDecisions>) {
    deciding(tag, SLACKS, &[(ACTION, action, 0.95), (APP, app, 0.9)])
}

fn opening(command: &str, app: &str) -> Vec<(String, Value)> {
    vec![(command.to_owned(), json!({ "app": app }))]
}

/// What the last question told of the apps, but for the two answers that are none.
fn told(decisions: &FakeDecisions) -> Vec<String> {
    let asked = decisions.asked();
    let apps = &asked.last().unwrap().questions[APP].criteria;
    let apps = apps.iter().filter(|(key, _)| key.starts_with('a'));
    apps.map(|(_, name)| name.clone()).collect()
}

#[test]
fn an_app_that_does_not_run_opens_where_the_line_names_it() {
    let (desk, decisions) = picking("app-closed", desk_intent::OPEN, "a1");
    desk.opens("엣지나 좀 켜 볼까", &opening(OPEN, EDGE));
    // Of what is installed the model was told of that one alone, and by its name.
    assert_eq!(told(&decisions), [&["Microsoft Edge"], RUNNING].concat());
    desk.runs("get Edge going for me", &opening(OPEN, EDGE), "Opened it.");
    // The desk's own.
    desk.opens("브라우저나 좀 켜 볼까", &opening(OURS, "endue.browser"));
}

#[test]
fn an_app_that_runs_is_brought_forward() {
    let (desk, decisions) = picking("app-running", desk_intent::OPEN, "a2");
    desk.opens(
        "크롬 좀 앞으로 꺼내 놔 줄래",
        &opening(OPEN, "Google Chrome"),
    );
    assert_eq!(told(&decisions), RUNNING);
}

#[test]
fn what_is_asked_of_an_app_that_does_not_run_is_not_done_to_the_one_in_front() {
    for (row, line) in [
        ("computer.window.close", "엣지 창 좀 치워 줄래"),
        ("computer.place.left-half", "엣지 좀 왼쪽에 놔 봐 줄래"),
        ("computer.quit", "엣지 이제 필요 없는데"),
    ] {
        let (desk, _) = picking("app-window", row, "a1");
        desk.brains(line);
        // Nor where the model says that the line names one that is not here.
        let (desk, _) = picking("app-other", row, "other");
        desk.brains(line);
    }
}

#[test]
fn an_app_that_may_not_be_meant_is_the_brains() {
    // Two go by the name.
    let (desk, decisions) = picking("app-two", desk_intent::OPEN, "a1");
    desk.brains("Things 좀 켜 볼까 하는데");
    assert_eq!(told(&decisions), [&["Things"], RUNNING].concat());
    // It is named after what the person may want to see.
    let (desk, decisions) = picking("app-thing", desk_intent::OPEN, "none");
    desk.brains("심심한데 사진이나 좀 볼까");
    assert_eq!(told(&decisions), RUNNING);
    // The model is not sure which it is.
    let unsure = [(ACTION, desk_intent::OPEN, 0.95), (APP, "a1", 0.5)];
    let (desk, _) = deciding("app-unsure", SLACKS, &unsure);
    desk.brains("엣지나 좀 켜 볼까");
}

#[test]
fn a_line_read_while_it_was_said_opens_the_app_it_was_told_of() {
    let (desk, decisions) = picking("app-foreseen", desk_intent::OPEN, "a1");
    let line = "엣지나 좀 켜 볼까";
    let words = json!({ "text": line });
    let asked = support::call(&desk.core, "desk", "brain.foresee", words).unwrap();
    assert_eq!(asked["asked"], true);
    let by = Instant::now() + Duration::from_secs(5);
    while decisions.asked().is_empty() {
        assert!(Instant::now() < by, "asked while the line is said");
        std::thread::sleep(Duration::from_millis(5));
    }
    desk.opens(line, &opening(OPEN, EDGE));
    assert_eq!(decisions.asked().len(), 1, "and not asked again");
}
