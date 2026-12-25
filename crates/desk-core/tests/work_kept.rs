//! Long answers kept whole (ADR 0893): what was cut of one is read on in without its command, in the
//! conversation it was given in, and what a program printed or a file holds is shown as far as her
//! brain's window goes.

mod support;
mod work_desk;

use std::fs;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use desk_core::Language;
use serde_json::{Value, json};
use support::*;
use work_desk::*;

const MAIL: &str = "example.mail";
const LATEST: &str = "example_mail_latest";
const OUTPUT: &str = "desk_work_output";

/// An app whose one command answers `answer`, and how often it was asked.
fn mail(desk: &Desk, answer: Value) -> Arc<AtomicUsize> {
    let dir = desk.home.join("apps/mail");
    put(&dir, "ui/index.html", "<p>mail</p>");
    let command = json!({ "id": "example.mail.latest", "title": "Latest mail", "agent": true,
        "readOnly": true, "description": "The newest messages in the inbox." });
    let manifest = json!({ "id": MAIL, "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "contributes": { "commands": [command] } });
    put(&dir, "app.json", manifest.to_string());
    desk.core.install_app(&dir, false);
    let command = json!({ "id": "example.mail.latest", "title": "Latest mail" });
    call(&desk.core, MAIL, "cmd.register", command).unwrap();

    let asked = Arc::new(AtomicUsize::new(0));
    let (times, events) = (Arc::clone(&asked), desk.core.events().subscribe_addressed());
    let core = Arc::downgrade(&desk.core);
    std::thread::spawn(move || {
        while let Ok(delivery) = events.recv() {
            let seen = serde_json::to_value(&delivery.event).unwrap();
            if seen["event"] != "cmd.invoked" || seen["data"]["id"] != "example.mail.latest" {
                continue;
            }
            let Some(core) = core.upgrade() else { return };
            times.fetch_add(1, Ordering::SeqCst);
            let id = &seen["data"]["invocationId"];
            let answered = json!({ "invocationId": id, "result": answer });
            call(&core, MAIL, "cmd.answer", answered).unwrap();
        }
    });
    asked
}

/// 900 messages: about 60,000 bytes once laid out.
fn messages() -> Value {
    let message = |n| json!({ "subject": format!("편지 {n}"), "from": "a@example.com" });
    json!({ "messages": (1..=900).map(message).collect::<Vec<_>>() })
}

/// The lines an answer shows, and what is said after them when it was cut.
fn parts(said: &str) -> (String, Option<&str>) {
    match said.rsplit_once('\n') {
        Some((shown, tail)) if tail.starts_with("[line ") => (format!("{shown}\n"), Some(tail)),
        _ => (said.to_owned(), None),
    }
}

/// The line an answer says to read on from.
fn next(tail: &str) -> u64 {
    let (_, from) = tail.split_once("\"from\":").unwrap();
    let digits: String = from.chars().take_while(char::is_ascii_digit).collect();
    digits.parse().unwrap()
}

/// Whether `tools` begin with the desk's own and what reads on in a long answer, the ranked after.
fn reads_on(tools: &[String]) -> bool {
    let at = |name: &str| tools.iter().position(|tool| tool == name);
    at(OUTPUT).is_some_and(|output| Some(output) < at(LATEST) && output <= 3)
}

#[test]
fn a_long_answer_is_read_to_its_end_without_its_command() {
    let desk = desk("work-kept-read");
    let asked = mail(&desk, messages());
    desk.say(
        "what is new?",
        vec![calls(LATEST, json!({})), says("Done.")],
    );
    assert!(!desk.offered().contains(&OUTPUT.to_owned()));
    let result = desk.results().remove(0);
    // What reads on in it comes with it, before any command that is ranked.
    let tools = result.tools.unwrap().into_iter().map(|tool| tool.name);
    assert!(reads_on(&tools.collect::<Vec<_>>()));
    let first = result.output.as_str().unwrap();
    assert!(first.len() < 16_400, "{}", first.len());
    let (mut whole, tail) = parts(first);
    let mut from = next(tail.unwrap());

    let mut pages = 0;
    loop {
        let (said, failed) = desk.runs(OUTPUT, json!({ "id": "a-1", "from": from }));
        assert!(!failed, "{said}");
        assert!(reads_on(&desk.offered()));
        pages += 1;
        let (shown, tail) = parts(&said);
        whole.push_str(&shown);
        match tail {
            Some(tail) => from = next(tail),
            None => break,
        }
    }
    assert!(whole == serde_json::to_string_pretty(&messages()).unwrap());
    assert!(pages >= 2, "{pages}");
    assert_eq!(asked.load(Ordering::SeqCst), 1, "the app was asked once");

    let (said, failed) = desk.runs(OUTPUT, json!({ "id": "a-1", "find": "편지 77?\"" }));
    let found: Vec<&str> = said.lines().collect();
    assert!(!failed && found.len() == 3, "{said}");
    assert!(found[0].ends_with("\"subject\": \"편지 7\""), "{said}");
    assert!(found[2].starts_with("[2 of its "), "{said}");
    let (said, failed) = desk.runs(OUTPUT, json!({ "id": "a-1", "from": 99_999 }));
    assert!(failed && said.contains("nothing from 99999 on"), "{said}");
    let (said, failed) = desk.runs(OUTPUT, json!({ "id": "a-7" }));
    assert!(
        failed && said.contains("a-7 is not kept any more"),
        "{said}"
    );
    // Without a folder she has no program to read either.
    let (said, failed) = desk.runs(OUTPUT, json!({ "id": "w-1" }));
    assert!(failed && said.contains("has no folder"), "{said}");
}

#[test]
fn the_step_that_reads_on_names_no_folder_and_is_the_persons_language() {
    let desk = desk("work-kept-step");
    mail(&desk, messages());
    let read = |id: &str| calls(OUTPUT, json!({ "id": id }));
    let shown = |answer: &str| {
        let steps = desk.say(
            "what is new?",
            vec![calls(LATEST, json!({})), read(answer), says("Done.")],
        );
        let shown: Vec<Value> = (steps.iter())
            .filter(|step| {
                step["kind"] == "tool-result" && step["tool"]["command"] == "desk.work.output"
            })
            .map(|step| step["tool"].clone())
            .collect();
        assert_eq!(shown.len(), 1, "{steps:?}");
        shown[0].clone()
    };
    let step = shown("a-1");
    assert_eq!(step["title"], "Long answer: read on");
    assert_eq!((&step["ok"], &step["gist"]), (&json!(true), &json!("a-1")));
    desk.core.set_system_language(Language::Ko);
    assert_eq!(shown("a-2")["title"], "긴 답변: 이어 읽기");
    // A program's output is the folder's, whatever became of the program.
    assert_eq!(shown("w-1")["title"], "작업 폴더: 프로그램 출력 읽기");
}

#[test]
fn an_answer_is_kept_for_its_conversation_and_goes_with_it() {
    let desk = desk("work-kept-whose");
    mail(&desk, messages());
    desk.runs(LATEST, json!({}));
    let first = desk.conversation();

    desk.ask("brain.conversations.new", json!({})).unwrap();
    let (said, failed) = desk.runs(OUTPUT, json!({ "id": "a-1" }));
    assert!(failed && said.contains("not kept any more"), "{said}");
    assert!(!desk.offered().contains(&OUTPUT.to_owned()));

    let one = json!({ "conversationId": first });
    desk.ask("brain.conversations.resume", one.clone()).unwrap();
    let (_, failed) = desk.runs(OUTPUT, json!({ "id": "a-1" }));
    assert!(!failed && reads_on(&desk.offered()));
    desk.ask("brain.conversations.delete", one).unwrap();
    let (_, failed) = desk.runs(OUTPUT, json!({ "id": "a-1" }));
    assert!(failed);
}

#[test]
fn in_a_folder_what_reads_on_is_there_already() {
    let desk = desk("work-kept-folder");
    let asked = mail(&desk, json!("한 줄이 아주 길다. ".repeat(3_000)));
    desk.give(APP, "read");
    desk.say(
        "what is new?",
        vec![calls(LATEST, json!({})), says("Done.")],
    );
    let result = desk.results().remove(0);
    assert_eq!((result.tools, result.work), (None, None), "nothing is new");
    // One line, longer than any answer: it is read on in all the same.
    let (mut whole, tail) = parts(result.output.as_str().unwrap());
    let mut from = next(tail.unwrap());
    while let (said, false) = desk.runs(OUTPUT, json!({ "id": "a-1", "from": from })) {
        let (shown, tail) = parts(&said);
        whole.push_str(&shown);
        let Some(tail) = tail else { break };
        from = next(tail);
    }
    // The line ends between the parts are only shown there.
    assert!(whole.replace('\n', "") == "한 줄이 아주 길다. ".repeat(3_000));
    assert_eq!(asked.load(Ordering::SeqCst), 1);
}

/// A window of 8,192 tokens: an answer on the folder has 3,072 bytes.
const SMALL: u64 = 8_192;
const HOLDS: usize = 3_072;

#[test]
#[cfg(unix)]
fn a_small_window_still_shows_how_a_program_ended() {
    let desk = desk("work-kept-run");
    desk.give(APP, "edit");
    *desk.brain.window.lock().unwrap() = Some(SMALL);
    let count = "i=0; while [ $i -lt 3000 ]; do i=$((i+1)); echo \"line $i\"; done; exit 3";
    let (said, _) = desk.runs("desk_work_run", json!({ "command": count }));
    assert!(said.len() <= HOLDS, "{}", said.len());
    assert!(
        said.starts_with("Exit code 3 after ") && said.contains("\nline 1\n"),
        "{said}"
    );
    assert!(
        said.contains("line 3000") && said.contains("are left out: desk_work_output"),
        "{said}"
    );
    let (said, _) = desk.runs(OUTPUT, json!({ "id": "w-1", "from": 1000 }));
    assert!(
        said.len() <= HOLDS && said.contains("\nline 1000\n"),
        "{said}"
    );
    assert!(
        said.ends_with("}]") && said.contains("of 3000: read on with"),
        "{said}"
    );
}

#[test]
fn a_small_window_shows_a_file_page_by_page_and_lets_no_unread_one_be_replaced() {
    let desk = desk("work-kept-pages");
    desk.give(APP, "edit");
    *desk.brain.window.lock().unwrap() = Some(SMALL);
    let text: String = (1..=200)
        .map(|n| format!("line {n} of the notes\n"))
        .collect();
    put(&desk.app(), "notes.txt", &text);
    let (said, _) = desk.runs("desk_work_read", json!({ "path": "notes.txt" }));
    assert!(said.len() <= HOLDS, "{}", said.len());
    let (_, on) = said.rsplit_once("read on with from ").unwrap();
    let from: usize = on.trim_end_matches(']').parse().unwrap();
    assert!((50..200).contains(&from), "{from}");
    // She has not seen all of it.
    let all = json!({ "path": "notes.txt", "content": "new\n" });
    let (said, failed) = desk.runs("desk_work_write", all.clone());
    assert!(failed && said.contains("desk_work_read"), "{said}");
    let mut from = Some(from);
    while let Some(line) = from {
        let (said, _) = desk.runs(
            "desk_work_read",
            json!({ "path": "notes.txt", "from": line }),
        );
        let on = said.rsplit_once("read on with from ");
        from = on.map(|(_, on)| on.trim_end_matches(']').parse().unwrap());
    }
    let (said, failed) = desk.runs("desk_work_write", all);
    assert!(!failed, "{said}");
    assert_eq!(
        fs::read_to_string(desk.app().join("notes.txt")).unwrap(),
        "new\n"
    );
}
