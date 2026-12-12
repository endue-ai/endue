//! Acceptance tests of #1287 (ADR 0640): the person's macOS Shortcuts are listed with their
//! identifiers and run by one, through macOS's own program; off macOS there are none, and the
//! answer says where to turn instead. The arguments and the parser are read on every platform.
//! A run ends at once when its `Stop` is raised (#1313, ADR 0642).

use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use desk_sys::ErrorCode;
use desk_sys::shortcuts::fake::{FakeShortcuts, Run};
use desk_sys::shortcuts::{
    MAX_OUTPUT, Shortcut, Shortcuts, Stop, list_args, not_here, os, output_of, parse_list, run_args,
};

const MOVIE: &str = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";
const MORNING: &str = "11111111-2222-3333-4444-555555555555";

#[test]
fn the_list_reads_each_name_and_its_identifier() {
    let printed = format!(
        "영화 모드 ({MOVIE})\n\nLights (living room) ({MORNING})\nno identifier here\n(  ) \n"
    );
    let listed = parse_list(&printed);
    assert_eq!(
        listed,
        vec![
            Shortcut {
                id: MOVIE.to_owned(),
                name: "영화 모드".to_owned()
            },
            Shortcut {
                id: MORNING.to_owned(),
                name: "Lights (living room)".to_owned()
            },
        ]
    );
    assert_eq!(list_args(), ["list", "--show-identifiers"]);
    // A pair that is not an identifier is part of the name, so such a line names nothing.
    assert!(parse_list("Movie (tonight)").is_empty());
}

#[test]
fn a_run_goes_by_identifier_with_its_output_on_stdout() {
    assert_eq!(run_args(MOVIE, false), ["run", MOVIE, "--output-path", "-"]);
    assert_eq!(
        run_args(MOVIE, true),
        ["run", MOVIE, "--input-path", "-", "--output-path", "-"]
    );
    // What it printed comes back as text: trimmed, cut at a character's end, never binary.
    assert_eq!(
        output_of(b"  It is 3 degrees.\n").as_deref(),
        Some("It is 3 degrees.")
    );
    assert_eq!(output_of(b"\n \n"), None);
    assert_eq!(output_of(&[0x89, b'P', b'N', b'G', 0, 1]), None);
    let long = "가".repeat(MAX_OUTPUT);
    let cut = output_of(long.as_bytes()).unwrap();
    assert!(cut.len() <= MAX_OUTPUT && cut.chars().all(|c| c == '가'));
}

#[test]
fn the_fake_lists_runs_and_keeps_what_ran() {
    let fake = FakeShortcuts::new(&[(MOVIE, "영화 모드"), (MORNING, "Morning")]);
    fake.prints(MORNING, "Good morning");
    let names: Vec<String> = fake.list().unwrap().into_iter().map(|s| s.name).collect();
    assert_eq!(names, ["영화 모드", "Morning"]);
    assert_eq!(
        fake.run(MOVIE, None, &Stop::default()).unwrap().output,
        None
    );
    assert_eq!(
        fake.run(MORNING, Some("today"), &Stop::default())
            .unwrap()
            .output
            .as_deref(),
        Some("Good morning")
    );
    let unknown = fake.run("99999999-2222-3333-4444-555555555555", None, &Stop::new());
    assert_eq!(unknown.unwrap_err().code, ErrorCode::NotFound);
    assert_eq!(
        fake.runs(),
        vec![
            Run {
                id: MOVIE.to_owned(),
                input: None
            },
            Run {
                id: MORNING.to_owned(),
                input: Some("today".to_owned())
            },
        ]
    );
}

#[test]
fn off_macos_there_are_none_and_the_answer_names_the_other_path() {
    let answer = not_here();
    assert_eq!(answer.code, ErrorCode::Unsupported);
    assert!(
        answer.message.contains("Home Assistant"),
        "{}",
        answer.message
    );
    assert!(
        answer.message.contains("Local MCP servers"),
        "{}",
        answer.message
    );
    assert_eq!(os().is_some(), cfg!(target_os = "macos"));
}

#[test]
fn a_run_that_is_stopped_ends_at_once() {
    let fake = Arc::new(FakeShortcuts::new(&[
        (MOVIE, "영화 모드"),
        (MORNING, "Morning"),
    ]));
    fake.holds(MOVIE);
    let stop = Stop::new();
    let running = {
        let (fake, stop) = (Arc::clone(&fake), stop.clone());
        thread::spawn(move || fake.run(MOVIE, None, &stop))
    };
    let start = Instant::now();
    while fake.running() == 0 {
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "the held run never started"
        );
        thread::sleep(Duration::from_millis(2));
    }
    assert!(
        !running.is_finished(),
        "a held run goes on until it is stopped"
    );
    stop.raise();
    let ended = running.join().unwrap();
    assert_eq!(ended.unwrap_err().code, ErrorCode::Cancelled);
    assert!(start.elapsed() < Duration::from_secs(5));
    assert_eq!(fake.running(), 0);

    // A stop raised before the run starts ends it before it runs.
    let raised = Stop::new();
    raised.raise();
    assert!(raised.raised());
    let refused = fake.run(MORNING, None, &raised);
    assert_eq!(refused.unwrap_err().code, ErrorCode::Cancelled);
    let ran: Vec<String> = fake.runs().into_iter().map(|r| r.id).collect();
    assert_eq!(ran, [MOVIE]);
}
