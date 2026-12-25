//! A line that asks to quit an app names `endue.computer.quit` among the first turn's tools
//! (ADR 0885), on a desk with every built-in app as the errands run it: in the desk's six
//! languages, a Korean line said with a space before its ending included ("꺼 줘"). So does a line
//! about an app that hangs, a slow computer or the microphone name the tool for it (ADR 0931).

#![allow(dead_code)]

mod common;
mod support;

#[path = "errands/counted.rs"]
mod counted;
#[path = "errands/desk.rs"]
mod desk;
#[path = "errands/errand.rs"]
mod errand;
#[path = "errands/fixture.rs"]
mod fixture;
#[path = "errands/run.rs"]
mod run;
#[path = "errands/scripted.rs"]
mod scripted;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;

use common::Echo;

/// The lines of `lines` whose first turn is not offered `tool`.
fn missed(tool: &str, lines: &[&'static str]) -> Vec<&'static str> {
    let echo = Echo::start();
    let mut apps: BTreeMap<String, PathBuf> = BTreeMap::new();
    for command in errand::known().values() {
        if let Some(dir) = &command.dir {
            apps.insert(command.provider.clone(), dir.clone());
        }
    }
    let base = errand::read(&errand::folder().join("computer-quit-sketchpad.json"));
    let folder = run::folder(&format!("named-{tool}"));
    let mut missed = Vec::new();
    for (n, line) in lines.iter().enumerate() {
        let mut errand = base.clone();
        errand.id = format!("quit-{n}");
        errand.line = (*line).to_owned();
        let brain = scripted::Scripted::new(echo.url(), errand.script.clone());
        let home = folder.join(&errand.id);
        run::one(
            &errand,
            brain.clone(),
            &home,
            &apps,
            Duration::from_secs(30),
        );
        let asked = brain.asked.lock().unwrap();
        let first = asked.first().and_then(|turn| turn.tools.clone());
        let named = first
            .unwrap_or_default()
            .iter()
            .any(|offered| offered.name == tool);
        if !named {
            missed.push(*line);
        }
    }
    let _ = std::fs::remove_dir_all(&folder);
    missed
}

#[test]
fn a_line_asking_to_quit_an_app_names_the_quit_tool() {
    let lines = [
        "Finder 종료해 줘",
        "Finder 꺼 줘",
        "사파리 앱 꺼 줘",
        "사파리 꺼줘",
        "메모 앱 닫아 줘",
        "Quit Finder",
        "Close the Safari app",
        "Finder を終了して",
        "退出 Safari",
        "Quitte Safari",
        "Beende Safari",
    ];
    let missed = missed("endue_computer_quit", &lines);
    assert!(missed.is_empty(), "no quit tool for {missed:?}");
}

#[test]
fn a_line_about_an_app_that_hangs_or_a_slow_computer_names_the_tool_for_it() {
    let asked: [(&str, &[&'static str]); 4] = [
        (
            "endue_computer_force-quit",
            &[
                "사파리 강제 종료해 줘",
                "멈춘 앱 강제종료 해줘",
                "Force quit Safari",
                "Safari is not responding, force quit it",
                "Safari を強制終了して",
                "强制退出 Safari",
                "Force Safari à quitter",
                "Safari sofort beenden",
            ],
        ),
        (
            "endue_computer_busy",
            &[
                "맥이 왜 이렇게 느려?",
                "메모리 많이 쓰는 앱 뭐야",
                "What is using so much CPU?",
                "Why is my Mac so slow?",
            ],
        ),
        (
            "endue_system_microphone",
            &[
                "마이크를 에어팟으로 바꿔 줘",
                "Switch the microphone to AirPods",
                "マイクを AirPods にして",
                "把麦克风换成 AirPods",
            ],
        ),
        (
            "endue_system_mic-volume",
            &["마이크 음량 줄여 줘", "Turn the microphone volume down"],
        ),
    ];
    let failed: Vec<_> = asked
        .iter()
        .map(|(tool, lines)| (tool, missed(tool, lines)))
        .filter(|(_, missed)| !missed.is_empty())
        .collect();
    assert!(failed.is_empty(), "not offered: {failed:?}");
    // Named by the line, not offered for any line at all.
    let other = ["오늘 날씨 어때?", "Send Mina the notes", "Open Safari"];
    for tool in ["endue_computer_force-quit", "endue_system_microphone"] {
        assert_eq!(missed(tool, &other), other, "{tool}");
    }
}
