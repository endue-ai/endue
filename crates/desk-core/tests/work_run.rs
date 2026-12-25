//! Running command lines in the folder a conversation works in (ADR 0892), through turns with a
//! scripted brain: what an answer says, what goes on after it and what ends a program. The lines use
//! the shell's own words where they can: this computer may confine nothing, and any other program
//! then waits for the person.
#![cfg(unix)]

mod support;
mod work_desk;

use std::time::{Duration, Instant};

use serde_json::json;
use support::*;
use work_desk::lines::*;
use work_desk::*;

#[test]
fn an_answer_says_how_it_ended_what_it_printed_and_what_it_changed() {
    let desk = working("run-answer", "");
    let events = desk.core.events().subscribe_addressed();
    let command = "echo 하나; echo two >&2; echo x > made.txt; exit 3";
    let steps = desk.say("해봐", vec![calls(RUN, line(command)), says("끝.")]);
    let (said, failed) = desk.result();
    assert!(!failed, "a line that ran is no failed call: {said}");
    assert!(said.starts_with("Exit code 3 after 0."), "{said}");
    assert!(said.contains("\n하나\ntwo\n"), "{said}");
    assert!(
        said.contains("[changed in the folder: A made.txt]"),
        "{said}"
    );
    let gist = steps.iter().find_map(|step| step["tool"]["gist"].as_str());
    assert!(gist.is_some_and(|gist| gist.ends_with("✗ 3")), "{gist:?}");

    let run = told(&events, "started")["run"].clone();
    assert_eq!(
        (&run["command"], &run["folder"]),
        (&json!(command), &json!(APP))
    );
    let mut printed = String::new();
    let ended = loop {
        let data = wait_for(&events, "work.run").data().clone();
        match data["kind"].as_str().unwrap() {
            "output" => printed.push_str(data["text"].as_str().unwrap()),
            _ => break data,
        }
    };
    assert_eq!(printed, "하나\ntwo\n");
    assert_eq!(
        (&ended["code"], &ended["runId"]),
        (&json!(3), &run["runId"])
    );
    assert!(ended.get("stopped").is_none());
}

#[test]
fn a_failure_is_told_through_the_pipe_that_shortens_what_it_printed() {
    let desk = working("run-pipe", "allow ls");
    let command = "for n in 1 2 3; do echo \"test $n failed\"; done | while read a; do echo $a; done; \
                   (echo ok; exit 3) | while read a; do echo $a; done";
    let steps = desk.say("해봐", vec![calls(RUN, line(command)), says("끝.")]);
    let (said, failed) = desk.result();
    assert!(
        !failed && said.starts_with("Exit code 0 after 0."),
        "{said}"
    );
    let told = "s. That is the last program's of its pipe: they ended with 3, 0.\ntest 1 failed\n";
    assert!(said.contains(told), "{said}");
    let gist = steps.iter().find_map(|step| step["tool"]["gist"].as_str());
    assert!(gist.is_some_and(|gist| gist.ends_with("✗ 3")), "{gist:?}");
    // Nothing is said of one that went well, and nothing of it is left where it ran.
    let (said, _) = desk.runs(RUN, line("echo a | while read a; do echo $a; done; ls -A"));
    let (how, printed) = said.split_once('\n').unwrap();
    assert!(
        how.starts_with("Exit code 0 after ") && how.ends_with(" s."),
        "{said}"
    );
    assert!(
        printed.starts_with("a\n") && !printed.contains("pipe-"),
        "{said}"
    );
}

#[test]
fn the_files_a_line_changed_are_told_and_the_line_is_among_her_acts() {
    let desk = working("run-files", "");
    let events = desk.core.events().subscribe_addressed();
    let command = "echo y >> README.md; echo z > new.txt";
    let (said, _) = desk.runs(RUN, line(command));
    assert!(said.contains("[nothing printed]"), "{said}");
    let files = wait_for(&events, "work.files").data().clone();
    assert_eq!(files["runId"], "w-1");
    let listed = files["files"].as_array().unwrap().iter();
    let listed: Vec<(&str, &str)> = listed
        .map(|file| {
            (
                file["path"].as_str().unwrap(),
                file["change"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(listed, [("README.md", "changed"), ("new.txt", "added")]);
    let acts = call(&desk.core, "desk", "brain.acts", json!({})).unwrap();
    let text = acts.to_string();
    assert!(
        text.contains(command) && text.contains("desk.work.run"),
        "{text}"
    );
    // Nothing changed and nothing dangerous: no act.
    desk.runs(RUN, line("echo only words"));
    let acts = call(&desk.core, "desk", "brain.acts", json!({})).unwrap();
    assert!(!acts.to_string().contains("only words"), "{acts}");
}

#[test]
fn all_it_printed_is_kept_and_read_on_where_the_answer_left_out() {
    let desk = working("run-kept", "");
    let count = "i=0; while [ $i -lt 3000 ]; do i=$((i+1)); echo \"line $i\"; done";
    let (said, _) = desk.runs(RUN, line(count));
    assert!(
        said.contains("\nline 1\n") && said.contains("line 3000"),
        "{said}"
    );
    assert!(!said.contains("\nline 1500\n"));
    assert!(
        said.contains("are left out: desk_work_output {\"id\":\"w-1\",\"from\":"),
        "{said}"
    );
    let (said, failed) = desk.runs(OUTPUT, json!({ "id": "w-1", "from": 1500 }));
    assert!(!failed && said.contains("line 1500\nline 1501\n"), "{said}");
    assert!(said.contains("of 3000: read on with"), "{said}");
    let (said, _) = desk.runs(OUTPUT, json!({ "id": "w-1", "from": 4000 }));
    assert!(
        said.contains("it printed 3000 lines; there is no line 4000"),
        "{said}"
    );
    // What is looked for is found wherever it is, and said to be nowhere.
    let find = |find: &str, from: usize| {
        let (said, failed) = desk.runs(OUTPUT, json!({ "id": "w-1", "find": find, "from": from }));
        assert!(
            !failed && said.starts_with("w-1: Exit code 0 after "),
            "{said}"
        );
        said.split_once('\n').unwrap().1.to_owned()
    };
    assert_eq!(
        find("^line (7|1500)$", 1),
        "7: line 7\n1500: line 1500\n\
         [2 of its 3000 lines: from, without find, shows what is around one]"
    );
    assert!(find("^line", 11).starts_with("11: line 11\n12: line 12\n"));
    assert!(find("^line", 11).ends_with("\n[400 of 2990 lines that match: go on with from 411]"));
    // One it cannot read is said to be so before that nothing matches.
    let unread = find("^(?!line)", 1);
    let (first, then) = unread.split_once('\n').unwrap();
    assert!(
        first.starts_with("[The pattern is no regular expression"),
        "{unread}"
    );
    assert_eq!(then, "[none of its 3000 lines matches]");
    // Asked with nothing new since: it has ended, and there is nothing to add.
    let (said, _) = desk.runs(OUTPUT, json!({ "id": "w-1", "wait": 5 }));
    assert!(
        said.contains("Exit code 0") && said.contains("[nothing printed]"),
        "{said}"
    );
}

#[test]
fn a_line_that_is_not_over_in_its_time_runs_on_until_it_is_stopped() {
    let desk = working("run-on", "allow sleep");
    let begun = Instant::now();
    let args = with(&format!("echo begun; {BEATS}"), json!({ "seconds": 1 }));
    let (said, failed) = desk.runs(RUN, args);
    assert!(!failed && said.starts_with("Runs on as w-1, 1."), "{said}");
    assert!(
        said.contains("\nbegun") && begun.elapsed() < Duration::from_secs(8),
        "{said}"
    );
    assert!(beats(&desk, "beat"), "it goes on after the turn");

    let runs = desk.ask("work.get", json!({})).unwrap()["runs"].clone();
    assert_eq!(
        (runs.as_array().unwrap().len(), &runs[0]["runId"]),
        (1, &json!("w-1"))
    );
    let (said, _) = desk.runs(OUTPUT, json!({ "id": "w-1" }));
    assert!(
        said.starts_with("w-1 runs, ") && said.contains("[nothing printed]"),
        "{said}"
    );
    let programs = desk.told()["programs"].clone();
    assert_eq!(
        (&programs[0]["id"], &programs[0]["minutes"]),
        (&json!("w-1"), &json!(0))
    );

    let (said, failed) = desk.runs(STOP, json!({ "id": "w-1" }));
    assert!(!failed && said.starts_with("w-1: Stopped after "), "{said}");
    assert!(!beats(&desk, "beat"), "it and all it started ended");
    let runs = desk.ask("work.get", json!({})).unwrap()["runs"].clone();
    assert_eq!(runs, json!([]));
    let (said, failed) = desk.runs(STOP, json!({ "id": "w-7" }));
    assert!(
        failed && said.contains("there is no program w-7, and none runs"),
        "{said}"
    );
}

#[test]
fn one_in_the_background_is_answered_once_it_said_something_or_failed() {
    let desk = working("run-behind", "allow sleep");
    let begun = Instant::now();
    let server = with(
        "echo ready on 5173; sleep 60",
        json!({ "background": true }),
    );
    let (said, _) = desk.runs(RUN, server);
    assert!(
        said.contains("Runs on as w-1") && said.contains("ready on 5173"),
        "{said}"
    );
    assert!(
        begun.elapsed() < Duration::from_secs(4),
        "{:?}",
        begun.elapsed()
    );
    let fails = with(
        "echo no such port >&2; exit 4",
        json!({ "background": true }),
    );
    let (said, _) = desk.runs(RUN, fails);
    assert!(
        said.starts_with("Exit code 4") && said.contains("no such port"),
        "{said}"
    );
    // The person ends the first from the desk.
    let events = desk.core.events().subscribe_addressed();
    let stopped = desk.ask("work.stop", json!({ "runId": "w-1" })).unwrap();
    assert_eq!(stopped["stopped"], true);
    assert_eq!(told(&events, "ended")["stopped"], true);
    let again = desk.ask("work.stop", json!({ "runId": "w-1" })).unwrap();
    assert_eq!(again["stopped"], false);
    let apps = json!({ "runId": "w-1", "scope": { "permission": "brain:converse" } });
    assert!(call(&desk.core, "example.app", "work.stop", apps).is_err());
}

#[test]
fn a_program_with_a_terminal_is_typed_into_and_one_without_reads_nothing() {
    let desk = working("run-tty", "");
    let asks = "printf 'Name? '; read name; echo \"hi $name\"";
    let (said, _) = desk.runs(RUN, with(asks, json!({ "tty": true })));
    assert!(
        said.contains("Runs on as w-1") && said.contains("Name?"),
        "{said}"
    );
    let (said, failed) = desk.runs(SEND, json!({ "id": "w-1", "text": "에이다\n" }));
    assert!(
        !failed && said.contains("hi 에이다") && said.contains("Exit code 0"),
        "{said}"
    );
    let (said, failed) = desk.runs(SEND, json!({ "id": "w-1", "text": "x\n" }));
    assert!(failed && said.contains("w-1 has ended"), "{said}");

    let (said, _) = desk.runs(RUN, line("read name; echo \"got:$name.\""));
    assert!(
        said.starts_with("Exit code 0") && said.contains("got:."),
        "{said}"
    );
}

#[test]
fn each_line_is_a_new_shell_in_the_folder_or_the_one_named_in_it() {
    let desk = working("run-where", "");
    let app = desk.app().display().to_string();
    let (said, _) = desk.runs(RUN, line("cd src && x=1 && pwd"));
    assert!(said.contains(&format!("{app}/src")), "{said}");
    let (said, _) = desk.runs(RUN, line("pwd; echo \"x=$x.\""));
    assert!(said.contains(&format!("{app}\nx=.")), "{said}");
    let (said, _) = desk.runs(RUN, with("pwd", json!({ "folder": "src" })));
    assert!(said.contains(&format!("{app}/src")), "{said}");
    for folder in ["..", "~/Documents", "README.md", "none"] {
        let (said, failed) = desk.runs(RUN, with("pwd", json!({ "folder": folder })));
        assert!(failed, "{folder}: {said}");
    }
}

#[test]
fn stopping_the_turn_ends_the_line_it_runs_and_the_one_that_waits_for_the_person() {
    let desk = working("run-stop", "allow sleep");
    grant(&desk.core, "desk", manage());
    let events = desk.core.events().subscribe_addressed();
    let turn = desk.begin("해봐", vec![calls(RUN, line(BEATS)), says("끝.")]);
    if !CONFINED {
        // It writes a file by redirection, which waits where nothing confines it.
        answer(&desk, &events, "once");
    }
    told(&events, "started");
    assert!(beats(&desk, "beat"));
    desk.ask("brain.stop", json!({ "turnId": turn })).unwrap();
    assert_eq!(told(&events, "ended")["stopped"], true);
    assert!(!beats(&desk, "beat"));

    let turn = desk.begin("지워", vec![calls(RUN, line("rm -rf src")), says("끝.")]);
    let card = wait_for(&events, "perm.approval").data().clone();
    desk.ask("brain.stop", json!({ "turnId": turn })).unwrap();
    let settled = wait_for(&events, "perm.settled").data().clone();
    assert_eq!(settled["id"], card["approvalId"]);
    std::thread::sleep(Duration::from_millis(200));
    assert!(desk.app().join("src/main.rs").exists());
}

#[test]
fn programs_end_with_the_folder_with_everything_and_with_the_desk() {
    let desk = working("run-ends", "allow sleep");
    let behind = |desk: &Desk| {
        desk.runs(RUN, with(BEATS, json!({ "background": true })));
        assert!(beats(desk, "beat"));
    };
    let ends = |desk: &Desk| {
        let started = Instant::now();
        while beats(desk, "beat") {
            assert!(started.elapsed() < Duration::from_secs(6), "it still runs");
        }
    };
    behind(&desk);
    desk.ask("work.clear", json!({})).unwrap();
    ends(&desk);
    desk.give(APP, "edit");
    behind(&desk);
    call(&desk.core, "desk", "brain.halt", json!({})).unwrap();
    ends(&desk);
    call(&desk.core, "desk", "brain.halt", json!({ "resume": true })).unwrap();
    // The person takes the permission back in the Permissions app.
    behind(&desk);
    let managing = grant(&desk.core, "desk", manage());
    let hers = query(&desk.core, ERIS).into_iter();
    let hers = hers.map(|grant| grant["grantId"].as_str().unwrap().to_owned());
    // The desk's own goes last: while it has it, what waits comes as an approval to it.
    for id in hers.chain([managing]) {
        let params = json!({ "grantId": id, "scope": manage() });
        call(&desk.core, "desk", "perm.revoke", params).unwrap();
    }
    ends(&desk);
    desk.give(APP, "edit");
    behind(&desk);
    desk.core.quit_work();
    assert!(!beats(&desk, "beat"), "it has ended when the desk goes");
}
