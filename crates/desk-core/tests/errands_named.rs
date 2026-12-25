//! Whether a turn names the command a line needs (ADR 0495), on a desk with every built-in app: each
//! errand of the set (docs/qa/eris-errands.md), played by the scripted brain, and lines in the desk's
//! six languages that name the computer. A line counts when every command it needs is a tool of the
//! first turn by name, or the desk ran it itself with no turn (ADR 0472). Before and after a change
//! to what a turn names, copy the share it prints into that change's ADR:
//! `cargo test -p desk-core --test errands_named -- --nocapture`.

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
use std::path::{Path, PathBuf};
use std::time::Duration;

use common::Echo;
use errand::{Check, Errand};
use serde_json::json;

/// The errands whose lines the desk runs itself, without a brain's turn.
const NO_TURN: &[&str] = &[
    "system-appearance",
    "system-lock",
    "system-volume",
    "system-wifi",
    "windows-close-terminal",
    "windows-tile",
];

/// Lines that name the computer, or ask for a file on it, with the command each needs. The Computer
/// app has more commands than a turn has places, and each has the word in its name.
const COMPUTER: &[(&str, &str)] = &[
    ("Where did I save the budget spreadsheet?", "desk.search"),
    (
        "여권 스캔 어디 있어? 이 컴퓨터 어딘가에 있어.",
        "desk.search",
    ),
    (
        "パスポートのスキャンはどこ？このパソコンのどこかにあるはず。",
        "desk.search",
    ),
    ("帮我在这台电脑上找一下租房合同", "desk.search"),
    (
        "Où est mon scan de passeport ? Il est quelque part sur cet ordinateur.",
        "desk.search",
    ),
    (
        "Wo ist mein Passscan? Er liegt irgendwo auf diesem Computer.",
        "desk.search",
    ),
    ("컴퓨터 소리 좀 줄여 줘", "endue.system.volume"),
    ("把电脑音量调低一点", "endue.system.volume"),
    ("컴퓨터 잠가 줘", "endue.system.lock"),
    ("Lock my computer", "endue.system.lock"),
    ("锁定电脑", "endue.system.lock"),
    ("Sperr den Computer", "endue.system.lock"),
    ("컴퓨터 다시 시작해 줘", "endue.system.restart"),
    ("重启电脑", "endue.system.restart"),
    ("컴퓨터 꺼 줘", "endue.system.shut-down"),
    ("Turn off my computer", "endue.system.shut-down"),
    ("パソコンの電源を切って", "endue.system.shut-down"),
    ("Schalte den Computer aus", "endue.system.shut-down"),
    ("컴퓨터 재워 줘", "endue.system.sleep"),
    ("Mets l'ordinateur en veille", "endue.system.sleep"),
    ("컴퓨터가 안 자게 해 줘", "endue.system.keep-awake"),
    ("Don't let my computer sleep", "endue.system.keep-awake"),
    ("컴퓨터를 다크 모드로 바꿔 줘", "endue.system.appearance"),
    ("이 컴퓨터에서 3000번 포트 누가 써?", "endue.ports.who"),
    ("내 컴퓨터에 있는 최근 메모 보여 줘", "endue.notes.list"),
    // The app of that name still comes for its own work.
    ("컴퓨터 화면 봐 줘", "endue.computer.look"),
    ("Look at my computer screen", "endue.computer.look"),
    ("컴퓨터 어때?", "endue.computer.look"),
];

/// Lines about the person's other apps (ADR 0976). They say what is to be done there and never which
/// buttons, so the command that presses and writes for them comes with every turn.
const IN_APPS: &[&str] = &[
    "카톡에서 민수한테 10분 늦는다고 보내 줘",
    "크롬에서 코레일 들어가서 내일 부산 가는 표 찾아 줘",
    "스포티파이에서 어제 듣던 거 이어서 틀어 줘",
    "Reply to the last mail that Thursday works",
    "Fill in the form on this page with my address",
    "Slackの開発チャンネルに会議は三時からと書いて",
    "在微信里给妈妈发一句晚安",
    "Mets cette chanson dans ma liste de lecture",
    "Trag das Treffen in Teams für Freitag ein",
];

/// What the first turn on a line had: its tools, or, when the desk needed no turn, what it ran.
struct First {
    turn: bool,
    commands: Vec<String>,
}

/// The built-in apps with agent commands, by id, with their folders.
fn every_app() -> BTreeMap<String, PathBuf> {
    let known = errand::known().into_values();
    known
        .filter_map(|command| Some((command.provider, command.dir?)))
        .collect()
}

fn first(errand: &Errand, echo: &Echo, run: &Path, apps: &BTreeMap<String, PathBuf>) -> First {
    let brain = scripted::Scripted::new(echo.url(), errand.script.clone());
    let home = run.join(&errand.id);
    let limit = Duration::from_secs(30);
    let outcome = run::one(errand, brain.clone(), &home, apps, limit);
    let asked = brain.asked.lock().unwrap();
    match asked.first() {
        Some(turn) => First {
            turn: true,
            commands: (turn.tools.iter().flatten())
                .map(|tool| tool.name.clone())
                .collect(),
        },
        None => First {
            turn: false,
            commands: (outcome.ran.iter())
                .map(|(command, _)| command.replace('.', "_"))
                .collect(),
        },
    }
}

/// Those of `needed` that `first` has none of, each the commands any of which will do.
fn missing<'a>(first: &First, needed: &[Vec<&'a str>]) -> Vec<&'a str> {
    let has = |id: &&str| first.commands.contains(&id.replace('.', "_"));
    let lost = needed.iter().filter(|ways| !ways.iter().any(has));
    lost.flatten().copied().collect()
}

#[test]
fn every_errand_has_its_commands_in_the_first_turn() {
    let echo = Echo::start();
    let apps = every_app();
    let folder = run::folder("named");
    let (mut counted, mut no_turn, mut lost) = (0, Vec::new(), Vec::new());
    let mut tools = Vec::new();
    for errand in errand::set() {
        let ran = errand.checks.iter().filter_map(|check| match check {
            Check::Ran(ran) => Some(ran.commands()),
            _ => None,
        });
        let needed: Vec<Vec<&str>> = ran.collect();
        // An errand whose desk lacks an app cannot name that app's commands in its first turn.
        if needed.is_empty() || !errand.missing.is_empty() {
            continue;
        }
        counted += 1;
        let first = first(&errand, &echo, &folder, &apps);
        if !first.turn {
            no_turn.push(errand.id.clone());
        } else {
            tools.push(first.commands.len());
        }
        let missing = missing(&first, &needed);
        let count = first.commands.len();
        println!("{:<28} {count:>2} tools, missing {missing:?}", errand.id);
        if !missing.is_empty() {
            lost.push(format!("{}: {missing:?}", errand.id));
        }
    }
    println!(
        "{} of {counted} errands name every command they need in the first turn, {} need no turn, on {} apps",
        counted - lost.len() - no_turn.len(),
        no_turn.len(),
        apps.len()
    );
    tools.sort_unstable();
    let middle = tools[tools.len() / 2];
    println!("a first turn names {middle} tools, the median, {tools:?}");
    let _ = std::fs::remove_dir_all(&folder);
    assert_eq!(no_turn, NO_TURN);
    assert!(
        lost.is_empty(),
        "a first turn no longer names what these errands need; other commands rank above it for the \
         line (`tool_rank.rs`): {lost:#?}"
    );
}

/// The `lines` whose first turn does not name the command each needs.
fn lost(tag: &str, lines: impl Iterator<Item = (&'static str, &'static str)>) -> Vec<String> {
    let echo = Echo::start();
    let apps = every_app();
    let folder = run::folder(tag);
    let mut lost = Vec::new();
    for (n, (line, needed)) in lines.enumerate() {
        let errand = json!({ "id": format!("{tag}-{n}"), "lang": "en", "line": line,
            "checks": [{ "answer-has": ["ok"] }], "script": { "say": "ok" } });
        let errand: Errand = serde_json::from_value(errand).unwrap();
        let first = first(&errand, &echo, &folder, &apps);
        if !missing(&first, &[vec![needed]]).is_empty() {
            lost.push(format!("{line} ({needed})"));
        }
    }
    let _ = std::fs::remove_dir_all(&folder);
    lost
}

#[test]
fn a_line_that_names_the_computer_still_names_the_command_it_needs() {
    let lost = lost("named-computer", COMPUTER.iter().copied());
    assert!(lost.is_empty(), "{lost:#?}");
}

#[test]
fn a_line_about_another_app_names_the_command_that_works_it() {
    let steps = |line: &&'static str| (*line, "endue.computer.steps");
    let lost = lost("named-apps", IN_APPS.iter().map(steps));
    assert!(lost.is_empty(), "{lost:#?}");
}
