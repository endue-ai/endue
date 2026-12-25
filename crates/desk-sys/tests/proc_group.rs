//! A program that leads a group (`SpawnOptions::group`, ADR 0892): a signal reaches what it started,
//! what it left running ends with it, asked first and then made to; one started without some of this
//! process's variables; and one whose errors come with its output. With a shell, so on unix.
#![cfg(all(feature = "proc", unix))]

use std::collections::BTreeMap;
use std::process::Command;
use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};

use desk_sys::proc::{Event, Exit, Process, PtySize, Signal, SpawnOptions, spawn};

const WAIT: Duration = Duration::from_secs(30);

fn line(line: &str, pty: bool) -> SpawnOptions {
    SpawnOptions {
        program: "/bin/sh".to_owned(),
        args: vec!["-c".to_owned(), line.to_owned()],
        pty: pty.then_some(PtySize { cols: 80, rows: 24 }),
        group: true,
        ..SpawnOptions::default()
    }
}

fn start(options: &SpawnOptions) -> (Process, Receiver<Event>) {
    let (sender, receiver) = mpsc::channel();
    let process = spawn(options, move |event| {
        let _ = sender.send(event);
    });
    (process.unwrap(), receiver)
}

/// The number the program prints first: a program it started.
fn child_of(events: &Receiver<Event>) -> u32 {
    let mut text = String::new();
    while !text.contains('\n') {
        match events.recv_timeout(WAIT).unwrap() {
            Event::Output { data, .. } => text.push_str(&String::from_utf8_lossy(&data)),
            Event::Exit(exit) => panic!("{exit:?} after {text:?}"),
        }
    }
    text.lines().next().unwrap().trim().parse().unwrap()
}

/// The output until the exit, and the exit.
fn finish(events: &Receiver<Event>) -> (String, Exit) {
    let mut text = String::new();
    loop {
        match events.recv_timeout(WAIT).unwrap() {
            Event::Output { data, .. } => text.push_str(&String::from_utf8_lossy(&data)),
            Event::Exit(exit) => return (text, exit),
        }
    }
}

fn running(pid: u32) -> bool {
    let ps = Command::new("ps")
        .args(["-o", "stat=", "-p", &pid.to_string()])
        .output()
        .unwrap();
    let state = String::from_utf8_lossy(&ps.stdout).trim().to_owned();
    !state.is_empty() && !state.starts_with('Z')
}

fn ends(pid: u32) {
    let end = Instant::now() + WAIT;
    while running(pid) {
        assert!(Instant::now() < end, "{pid} still runs");
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn a_signal_reaches_what_the_program_started() {
    for pty in [false, true] {
        let (process, events) = start(&line("sleep 60 & echo $!; wait", pty));
        let child = child_of(&events);
        assert!(running(child));
        process.kill(Signal::Term).unwrap();
        let (_, exit) = finish(&events);
        assert_ne!(exit.code, Some(0));
        ends(child);
        // Ended long ago: nothing is signalled, and nothing is wrong.
        process.kill(Signal::Kill).unwrap();
    }
}

#[test]
fn what_it_left_running_ends_with_it() {
    for pty in [false, true] {
        let (_process, events) = start(&line("sleep 60 & echo $!", pty));
        let child = child_of(&events);
        assert_eq!(finish(&events).1.code, Some(0));
        ends(child);
    }
}

#[test]
fn one_that_does_not_listen_is_made_to_end() {
    let stubborn = "sh -c 'trap \"\" TERM HUP; while :; do sleep 1; done' & echo $!";
    let (_process, events) = start(&line(stubborn, false));
    let child = child_of(&events);
    assert_eq!(finish(&events).1.code, Some(0));
    ends(child);
}

#[test]
fn dropping_it_ends_all_of_it() {
    let (process, events) = start(&line("sleep 60 & echo $!; wait", false));
    let child = child_of(&events);
    drop(process);
    ends(child);
}

#[test]
fn a_program_alone_is_signalled_alone() {
    let mut alone = line("sleep 5 & echo $!; wait", false);
    alone.group = false;
    let (process, events) = start(&alone);
    let child = child_of(&events);
    process.kill(Signal::Kill).unwrap();
    std::thread::sleep(Duration::from_millis(200));
    assert!(running(child), "only the program itself was signalled");
    Command::new("kill")
        .arg(child.to_string())
        .status()
        .unwrap();
}

#[test]
fn it_starts_without_the_named_variables_but_with_those_given() {
    for pty in [false, true] {
        let mut options = line("echo \"[$CARGO_PKG_NAME|$CARGO_PKG_VERSION]\"", pty);
        options.without = vec![
            "CARGO_PKG_NAME".to_owned(),
            "CARGO_PKG_VERSION".to_owned(),
            "NOT_SET_AT_ALL".to_owned(),
        ];
        options.env = BTreeMap::from([("CARGO_PKG_VERSION".to_owned(), "mine".to_owned())]);
        let (_process, events) = start(&options);
        let (text, _) = finish(&events);
        assert_eq!(text.trim(), "[|mine]");
    }
}

#[test]
fn errors_come_with_the_output_in_the_order_both_were_written() {
    let count = "i=0; while [ $i -lt 300 ]; do echo o$i; echo e$i >&2; i=$((i+1)); done; exit 3";
    let options = SpawnOptions {
        merged: true,
        ..line(count, false)
    };
    let (process, events) = start(&options);
    let expected: String = (0..300).map(|i| format!("o{i}\ne{i}\n")).collect();
    let (text, exit) = finish(&events);
    assert!(text == expected, "{text}");
    assert_eq!(exit.code, Some(3));
    drop(process);
}
