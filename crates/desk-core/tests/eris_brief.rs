//! Acceptance tests of #1500 on the errands' desks and scripted brain (docs/qa/eris-errands.md):
//! each read's items carry a cite (label and ref); `desk.eris.reconcile` groups what agrees and
//! marks what does not; `desk.eris.brief` refuses a line with no source or with a ref no read of
//! the task gave and writes nothing, then writes the file with its sources listed; and the brief,
//! a change, is checked before she says she is done (ADR 0671). Apple Mail's items are cited too,
//! on desk-sys's `FakeScripting`.

mod common;
mod layer;
mod support;

#[allow(dead_code)]
#[path = "errands/counted.rs"]
mod counted;
#[allow(dead_code)]
#[path = "errands/desk.rs"]
mod desk;
#[allow(dead_code)]
#[path = "errands/errand.rs"]
mod errand;
#[allow(dead_code)]
#[path = "errands/fixture.rs"]
mod fixture;
#[allow(dead_code)]
#[path = "errands/run.rs"]
mod run;
#[allow(dead_code)]
#[path = "errands/scripted.rs"]
mod scripted;

use std::fs;
use std::sync::Arc;
use std::time::Duration;

use common::Echo;
use desk_brain::Brain;
use desk_core::{CHECK_COMMAND, CHECK_LINE, RefuseAll};
use desk_sys::scripting::MAIL_FIND;
use desk_sys::scripting::fake::FakeScripting;
use errand::Errand;
use run::Status;
use scripted::Scripted;
use serde_json::{Value, json};

const LIMIT: Duration = Duration::from_secs(30);
const MEETING: &str = "endue.calendar:ev-1";
const MAIL: &str = "endue.mail:m-7";

/// "Prepare tomorrow's investor meeting": the calendar and a mail read, their times put together,
/// a brief refused (a line with no source, a made-up ref), then written with a conflict left in.
fn errand() -> Errand {
    let errand = json!({
        "id": "brief-investor-meeting",
        "lang": "ko",
        "line": "내일 투자자 미팅 준비해 줘",
        "settings": { "language": "ko" },
        "answers": {
            "endue.calendar.events": { "timeZone": "Asia/Seoul", "items": [
                { "id": "ev-1", "title": "투자자 미팅", "start": "2026-12-16T10:00:00+09:00",
                  "end": "2026-12-16T11:00:00+09:00" }] },
            "endue.mail.find": { "messages": [
                { "id": "m-7", "from": "김 팀장 <kim@example.com>", "subject": "내일 미팅",
                  "receivedAt": "2026-12-14T08:30:00Z", "snippet": "11시에 뵙겠습니다" }] }
        },
        "checks": [{ "ran": "endue.mail.find" }, { "answer-has": ["브리핑"] }],
        "script": {
            "calls": [
                { "command": "endue.calendar.events",
                  "args": { "from": "2026-12-16T00:00:00+09:00", "to": "2026-12-17T00:00:00+09:00" } },
                { "command": "endue.mail.find", "args": { "text": "미팅" } },
                { "command": "desk.eris.reconcile", "args": { "records": [
                    { "key": "미팅 시간", "value": "10:00", "source": MEETING },
                    { "key": "미팅 시간", "value": "11:00", "source": MAIL },
                    { "key": "장소", "value": "본사", "source": MAIL }] } },
                { "command": "desk.eris.brief", "args": { "title": "투자자 미팅 준비",
                    "lines": [
                        { "text": "투자자 미팅은 내일이에요", "sources": [] },
                        { "text": "자료는 공유 폴더에", "sources": ["file:~/Documents/deck.pdf"] }] } },
                { "command": "desk.eris.brief", "args": { "title": "투자자 미팅 준비",
                    "lines": [
                        { "text": "투자자 미팅은 내일 본사에서", "sources": [MEETING, MAIL] },
                        { "text": "시간: 캘린더 10시, 메일 11시", "sources": [MEETING, MAIL],
                          "conflict": true }] } }
            ],
            "say": "브리핑을 문서 폴더에 써 두었어요."
        }
    });
    serde_json::from_value(errand).expect("the errand reads")
}

#[test]
fn a_brief_cites_what_the_task_read_and_is_checked_before_she_says_done() {
    let echo = Echo::start();
    let errand = errand();
    let brains: std::sync::Mutex<Vec<Arc<Scripted>>> = Default::default();
    let folder = run::folder("brief");
    let report = run::all("scripted", None, &[errand], &folder, LIMIT, |errand, _| {
        let brain = Scripted::turns(echo.url(), &scripted::played(errand));
        brains.lock().unwrap().push(brain.clone());
        brain as Arc<dyn Brain>
    });
    let outcome = &report.errands[0];
    assert_eq!(outcome.status, Status::Done, "{:?}", outcome.reason);
    let brain = brains.lock().unwrap()[0].clone();
    let results = brain.results.lock().unwrap().clone();

    // Each read's items carry a cite: a label a person reads and the ref.
    let event = &results[0]["items"][0]["cite"];
    assert_eq!(event["ref"], MEETING, "{}", results[0]);
    assert_eq!(event["label"], "Calendar · 투자자 미팅 · 2026-12-16 10:00");
    let mail = &results[1]["messages"][0]["cite"];
    assert_eq!(mail["ref"], MAIL, "{}", results[1]);
    assert_eq!(mail["label"], "Mail · 김 팀장 · 2026-12-14");

    // What agrees is one; what differs is a conflict, each side with its source.
    let together = &results[2];
    assert_eq!(together["conflicts"], 1, "{together}");
    let time = &together["groups"][0];
    assert_eq!(time["agreed"], false);
    assert_eq!(
        time["values"][1]["sources"][0]["label"],
        "Mail · 김 팀장 · 2026-12-14"
    );
    assert_eq!(together["groups"][1]["agreed"], true);
    assert_eq!(together["unknown"], json!([]));

    // A line with no source, or a ref no read gave, is refused and nothing is written.
    let refused = results[3]["error"]["message"].as_str().unwrap_or_default();
    assert!(refused.contains("line 1 names no source"), "{}", results[3]);
    assert!(
        refused.contains("file:~/Documents/deck.pdf, which no read"),
        "{refused}"
    );

    // Then the brief is written, every line pointing to its sources, listed at the end.
    let written = &results[4];
    assert_eq!(
        written["path"], "~/Documents/투자자 미팅 준비.md",
        "{written}"
    );
    assert_eq!(written["lines"][1]["sources"], json!([1, 2]));
    assert_eq!(written["conflicts"], 1);
    let documents = folder.join("brief-investor-meeting/Documents");
    let files: Vec<_> = fs::read_dir(&documents).unwrap().flatten().collect();
    assert_eq!(files.len(), 1, "only the brief that passed is written");
    let text = fs::read_to_string(documents.join("투자자 미팅 준비.md")).unwrap();
    assert!(
        text.starts_with("# 투자자 미팅 준비\n\n- 투자자 미팅은 내일 본사에서 [1][2]\n"),
        "{text}"
    );
    assert!(
        text.contains("- ⚠ 서로 다름: 시간: 캘린더 10시, 메일 11시 [1][2]\n"),
        "{text}"
    );
    assert!(text.contains("1. Calendar · 투자자 미팅 · 2026-12-16 10:00 (`endue.calendar:ev-1`)"));
    assert!(
        text.contains("2. Mail · 김 팀장 · 2026-12-14 (`endue.mail:m-7`)"),
        "{text}"
    );

    // The brief changed something: she was asked to check before her words reached the person.
    let asked = brain.asked.lock().unwrap().clone();
    let checks = asked
        .iter()
        .filter(|r| r.message.content.iter().any(|p| p.text == CHECK_LINE));
    assert_eq!(checks.count(), 1, "asked to check once");
    assert!(outcome.ran.iter().any(|(id, _)| id == CHECK_COMMAND));
    assert!(outcome.words.contains("브리핑을"), "{}", outcome.words);
}

#[test]
fn apple_mails_items_are_cited() {
    let found = json!({ "messages": [{ "id": 101, "from": "Kim Lee <kim@example.com>",
        "date": "2026-12-14T09:12:00.000Z", "subject": "Q4", "source": "mail:101" }], "more": 0 });
    let fake = Arc::new(FakeScripting::new().answering(&MAIL_FIND, found));
    let desk = layer::Desk::built("brief-cite-mail", move |core, _| {
        core.with_scripting(fake).with_prompter(RefuseAll)
    });
    let id = "desk.apple-mail.find";
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    let params = json!({ "id": id, "args": { "limit": 5 }, "scope": scope });
    desk.ok("agent:eris", "cmd.invoke", params);
    let (_, answered) = desk.wait_for("cmd.answered");
    let message: &Value = &answered["result"]["messages"][0];
    assert_eq!(
        message["cite"],
        json!({ "label": "Mail · Kim Lee · 2026-12-14", "ref": "mail:101" })
    );
    assert!(message.get("source").is_none(), "{message}");
}
