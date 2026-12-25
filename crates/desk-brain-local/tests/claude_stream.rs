//! Claude Code kept running for a conversation (ED-13, ADR 0486), against a fake `claude` that
//! reads stream-json messages on stdin and answers each with the next scripted `result` line. It
//! logs every start, so a test counts how many processes a turn took.
#![cfg(unix)]

mod claude_fake;
mod support;

use std::fs;
use std::thread;
use std::time::{Duration, Instant};

use claude_fake::*;
use desk_brain::{
    Brain, Closes, ContentPart, ContextFact, ImageMediaType, ImagePart, ToolResultRequest,
    TurnContext, TurnRequest,
};
use desk_brain_local::LocalBrain;
use serde_json::{Value, json};
use support::{Folder, kinds, open, submit, text};

/// Say `line` with `tool_name` offered, then answer each call until she speaks: her words.
fn errand(brain: &LocalBrain, ids: (&str, &str), line: &str, tool_name: &str) -> String {
    let state = |asked: &Value| json!({ "branch": "main", "for": asked["call"]["arguments"] });
    answered(brain, ids, line, tool_name, state)
}

/// The same with `answer` for each call.
fn answered(
    brain: &LocalBrain,
    (session, lease): (&str, &str),
    line: &str,
    tool_name: &str,
    answer: impl Fn(&Value) -> Value,
) -> String {
    let mut events = Vec::new();
    let said = request(lease, vec![ContentPart::text(line)], tool_name);
    brain
        .create_turn(session, &said, &mut |e| {
            events.push(serde_json::to_value(e).unwrap());
        })
        .unwrap();
    let turn = events[0]["turnId"].as_str().unwrap().to_owned();
    loop {
        let Some(asked) = events.iter().find(|e| e["type"] == "tool.call") else {
            return text(&events);
        };
        let call_id = asked["call"]["callId"].as_str().unwrap().to_owned();
        let (result, next) = submit(brain, session, &turn, lease, &call_id, answer(asked));
        result.unwrap();
        events = next;
    }
}

#[test]
fn one_process_serves_a_turn_of_many_steps() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[call(1), call(2), call(3), words("Done.")]);
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    let said = errand(
        &brain,
        (&session, &lease),
        "check the repo",
        "endue_git_state",
    );
    assert_eq!(said, "Done.");
    assert_eq!(starts(&program), 1, "one process for four answers");
    let first = message(&program, 0);
    assert!(
        first.starts_with("The conversation so far") && first.contains("Person: check the repo")
    );
    for n in 1..4 {
        let next = message(&program, n);
        assert!(next.starts_with("More of the conversation"), "{next}");
        assert!(
            !next.contains("Person: check the repo"),
            "only what is new: {next}"
        );
        assert!(next.contains("Tool endue_git_state answered:"), "{next}");
    }
}

/// Looks that newer ones took the place of give way together (ADR 0898): a turn on the computer
/// starts the program anew once in five looks at most, not at every step.
/// The desk ends a turn with the words that came with its last call (ADR 0993): the program is not asked
/// again for them, and reads with the next line what the call answered and what was said.
#[test]
fn a_turn_the_desk_ended_goes_on_in_the_same_process() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[call(1), words("네.")]);
    let brain = brain(&folder, &program, Duration::from_secs(60));
    assert_eq!(brain.closes(), Closes::WithCheck);
    let (session, lease) = open(&brain, "desk-a");
    let mut events = Vec::new();
    let said = request(
        &lease,
        vec![ContentPart::text("브랜치 정리해 줘")],
        "endue_git_state",
    );
    brain
        .create_turn(&session, &said, &mut |e| {
            events.push(serde_json::to_value(e).unwrap());
        })
        .unwrap();
    let asked = events.iter().find(|e| e["type"] == "tool.call").unwrap();
    let result = ToolResultRequest {
        lease_id: lease.clone(),
        call_id: asked["call"]["callId"].as_str().unwrap().to_owned(),
        output: json!({ "branch": "main" }),
        content: None,
        is_error: None,
        tools: None,
        work: None,
    };
    let turn = events[0]["turnId"].as_str().unwrap();
    let mut ended = Vec::new();
    let done = brain.end_turn(&session, turn, &result, "정리했어요.", &mut |e| {
        ended.push(serde_json::to_value(e).unwrap());
    });
    assert_eq!(
        (done.unwrap(), text(&ended).as_str()),
        (true, "정리했어요.")
    );
    assert_eq!(read(&program, "count").trim(), "1", "it was not asked");

    let ids = (session.as_str(), lease.as_str());
    assert_eq!(errand(&brain, ids, "고마워", "endue_git_state"), "네.");
    assert_eq!(starts(&program), 1);
    let more = message(&program, 1);
    assert!(more.starts_with("More of the conversation"), "{more}");
    let mut from = 0;
    for part in ["main", "정리했어요.", "고마워"] {
        let at = more[from..].find(part);
        from += at.unwrap_or_else(|| panic!("no {part} in its place: {more}"));
    }
    assert!(
        !more.contains("브랜치 정리해 줘"),
        "it has read that: {more}"
    );
}

#[test]
fn a_turn_of_many_looks_starts_it_again_once() {
    let folder = Folder::new();
    let mut replies: Vec<Value> = (1..=12).map(call).collect();
    replies.push(words("All tidy."));
    let program = fake(folder.path(), &replies);
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    let look = |asked: &Value| {
        let step = &asked["call"]["arguments"]["step"];
        json!({ "about": format!("picture {step}: Mail"), "elements": ["z".repeat(3_000)] })
    };
    let ids = (session.as_str(), lease.as_str());
    let said = answered(&brain, ids, "tidy my mail", "endue_git_state", look);
    assert_eq!(said, "All tidy.");
    assert_eq!(starts(&program), 2, "twelve looks");
    // The ninth look let the first five go; the answer to the tenth is the first asked without them.
    let anew = (1..=12).filter(|n| message(&program, *n).starts_with("The conversation so far"));
    assert_eq!(anew.collect::<Vec<_>>(), [10]);
    let anew = message(&program, 10);
    assert_eq!(anew.matches("An earlier look").count(), 5, "{anew}");
    assert!(
        anew.contains("| (An earlier look; the screen has moved on since.")
            && anew.contains("picture 5: Mail")
    );
    assert_eq!(
        anew.matches("zzz\"]").count(),
        5,
        "the newest five are whole"
    );
}

#[test]
fn the_program_runs_with_no_tools_and_no_sessions_of_its_own() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[words("Hi.")]);
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    errand(&brain, (&session, &lease), "hello", "endue_git_state");
    let args: Vec<String> = read(&program, "args").lines().map(str::to_owned).collect();
    let has = |pair: [&str; 2]| args.windows(2).any(|w| w[0] == pair[0] && w[1] == pair[1]);
    assert!(has(["--input-format", "stream-json"]) && has(["--output-format", "stream-json"]));
    assert!(
        has(["--tools", ""]) && has(["--permission-mode", "dontAsk"]),
        "{args:?}"
    );
    for flag in [
        "-p",
        "--strict-mcp-config",
        "--safe-mode",
        "--no-session-persistence",
    ] {
        assert!(args.iter().any(|a| a == flag), "{flag}: {args:?}");
    }
    assert!(!args.iter().any(|a| a == "--allowedTools"));
}

#[test]
fn a_crash_mid_turn_starts_it_again_from_the_results_it_has() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[call(1), call(2), words("Done.")]);
    fs::write(program.with_file_name("crash-2"), "").unwrap();
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    let said = errand(
        &brain,
        (&session, &lease),
        "check the repo",
        "endue_git_state",
    );
    assert_eq!(said, "Done.");
    assert_eq!(starts(&program), 2, "started again once");
    let again = message(&program, 2);
    assert!(again.starts_with("The conversation so far"), "{again}");
    assert!(again.contains("Person: check the repo"));
    assert_eq!(
        again.matches("Tool endue_git_state answered:").count(),
        2,
        "{again}"
    );
}

/// A turn of two calls told who she is: what each message of the program held of it.
fn told_in_each(crash: bool) -> Vec<usize> {
    let folder = Folder::new();
    let program = fake(folder.path(), &[call(1), call(2), words("Done.")]);
    if crash {
        fs::write(program.with_file_name("crash-1"), "").unwrap();
    }
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    let spoken = ContextFact {
        id: "desk.eris.spoken".to_owned(),
        text: "Your answer is heard.".to_owned(),
    };
    let line = vec![ContentPart::text("check the repo")];
    let said = TurnRequest {
        context: Some(TurnContext {
            facts: Some(vec![spoken]),
            episodes: None,
            working: None,
            work: None,
        }),
        ..request(&lease, line, "endue_git_state")
    };
    let mut events = Vec::new();
    let mut hear = |e| events.push(serde_json::to_value(e).unwrap());
    brain.create_turn(&session, &said, &mut hear).unwrap();
    let turn = events[0]["turnId"].as_str().unwrap().to_owned();
    for _ in 0..2 {
        let asked = events.iter().find(|e| e["type"] == "tool.call").unwrap();
        let id = asked["call"]["callId"].as_str().unwrap().to_owned();
        let (result, next) = submit(&brain, &session, &turn, &lease, &id, json!("main"));
        result.unwrap();
        events = next;
    }
    assert_eq!(text(&events), "Done.");
    let read = (0..3).map(|n| message(&program, n));
    read.map(|m| m.matches("Your answer is heard.").count())
        .collect()
}

#[test]
fn a_kept_process_is_told_of_the_line_once_and_a_new_one_again() {
    assert_eq!(told_in_each(false), [1, 0, 0], "it has read it");
    assert_eq!(told_in_each(true), [1, 1, 0], "the one after it has not");
}

fn wait_for(what: impl Fn() -> bool) -> bool {
    let until = Instant::now() + Duration::from_secs(5);
    while Instant::now() < until {
        if what() {
            return true;
        }
        thread::sleep(Duration::from_millis(20));
    }
    false
}

#[test]
fn an_idle_process_ends() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[words("Hi.")]);
    let brain = brain(&folder, &program, Duration::from_millis(200));
    let (session, lease) = open(&brain, "desk-a");
    errand(&brain, (&session, &lease), "hello", "endue_git_state");
    assert!(
        wait_for(|| read(&program, "ends").lines().count() == 1),
        "ended when idle"
    );

    let other = Folder::new();
    let program = fake(other.path(), &[words("Hi.")]);
    let kept = self::brain(&other, &program, Duration::from_secs(60));
    let (session, lease) = open(&kept, "desk-a");
    errand(&kept, (&session, &lease), "hello", "endue_git_state");
    assert_eq!(read(&program, "ends"), "");
    drop(kept);
    assert!(
        wait_for(|| read(&program, "ends").lines().count() == 1),
        "ended with the desk"
    );
}

#[test]
fn another_conversation_or_other_tools_start_a_fresh_process() {
    let folder = Folder::new();
    let program = fake(
        folder.path(),
        &[words("One."), words("Two."), words("Three.")],
    );
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (first, lease) = open(&brain, "desk-a");
    errand(&brain, (&first, &lease), "hello", "endue_git_state");
    let (second, other_lease) = open(&brain, "desk-b");
    errand(
        &brain,
        (&second, &other_lease),
        "hello there",
        "endue_git_state",
    );
    assert_eq!(starts(&program), 2, "a session it has not read");
    errand(&brain, (&first, &lease), "and now?", "endue_notes_list");
    assert_eq!(starts(&program), 3, "other tools");
}

#[test]
fn a_picture_goes_the_old_way() {
    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    let folder = Folder::new();
    // One run per answer: the fake reads stdin to its end, prints the result and exits.
    let program = fake(folder.path(), &[words("A pixel.")]);
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    let picture = ImagePart::new(ImageMediaType::ImagePng, PNG);
    let parts = vec![
        ContentPart::text("what is this?"),
        ContentPart::Image(picture),
    ];
    let mut events = Vec::new();
    brain
        .create_turn(
            &session,
            &request(&lease, parts, "endue_git_state"),
            &mut |e| {
                events.push(serde_json::to_value(e).unwrap());
            },
        )
        .unwrap();
    assert_eq!(
        kinds(&events),
        ["turn.started", "text.delta", "turn.completed"]
    );
    let args = read(&program, "args");
    assert!(
        args.contains("--allowedTools\nRead\n") && !args.contains("stream-json"),
        "{args}"
    );
}
