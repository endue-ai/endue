//! The set and its scoring, on the scripted brain: every task is done as it should be, and what goes
//! wrong is counted for what it is.

use std::sync::Arc;
use std::time::Duration;

use desk_brain::Brain;
use desk_core::{CHECK_COMMAND, CHECK_LINE};
use serde_json::json;

use super::all;
use super::common::Echo;
use super::errand::{Call, Script};
use super::practice::run::Check;
use super::practice::seen::{FIELD, LIST, PAD, STILL, Seen, TRACK, What};
use super::report::{Report, Status};
use super::scripted::Scripted;
use super::set::{Places, Task, click, look, set, wait};
use super::stage;
use super::steps::{Judged, Step, Want, judge, steps};

pub const CHECKS: &[Check<Echo>] = &[
    ("scripted_every_task_is_done_as_it_should_be", every_task),
    (
        "scripted_what_goes_wrong_is_counted_for_what_it_is",
        counted,
    ),
    (
        "scripted_what_the_window_hears_is_read_as_steps",
        read_as_steps,
    ),
    ("scripted_steps_are_judged_in_their_order", judged),
];

/// A scripted turn ends well within this.
const SCRIPTED: Duration = Duration::from_secs(60);

/// The brain that makes a task's own moves, and says that all is done when the desk asks it to check
/// (ADR 0671).
fn plays(echo: &Echo, task: &Task, at: &Places) -> Arc<dyn Brain> {
    let met = json!({ "parts": [{ "part": task.line, "state": "met" }] });
    let check = Call {
        command: CHECK_COMMAND.to_owned(),
        args: met.as_object().cloned().unwrap_or_default(),
    };
    let script = |calls| Script {
        calls,
        say: task.words.to_owned(),
    };
    let turns = [
        (task.line.to_owned(), script((task.moves)(at))),
        (CHECK_LINE.to_owned(), script(vec![check])),
    ];
    Scripted::turns(echo.url(), &turns)
}

fn scripted(echo: &Echo, tasks: &[Task], limit: Duration) -> Report {
    all(("scripted", None), echo, tasks, limit, |task, at, _| {
        plays(echo, task, at)
    })
}

fn every_task(echo: &Echo) {
    let tasks = set();
    let report = scripted(echo, &tasks, SCRIPTED);
    for outcome in &report.errands {
        println!("practice: {} in {} ms", outcome.id, outcome.ms);
        let clean = outcome.wrong.is_empty() && outcome.needless.is_empty();
        assert!(outcome.status == Status::Done && clean, "{outcome:#?}");
    }
    assert_eq!(report.done, tasks.len());
    assert_eq!((report.wrong, report.needless), (Some(0), Some(0)));
}

/// The first task of the set, played as `moves` says.
fn press(id: &'static str, moves: fn(&Places) -> Vec<Call>) -> Task {
    let task = set().into_iter().find(|task| task.id == "press");
    Task {
        id,
        moves,
        ..task.expect("a task that presses the blue box")
    }
}

fn counted(echo: &Echo) {
    let tasks = [
        press("astray-first", |at| {
            let (grey, blue) = (at.middle(STILL), at.middle(PAD));
            vec![look(), click(grey, json!({})), click(blue, json!({}))]
        }),
        press("outside", |at| {
            let away = at.on(PAD.x, -60);
            vec![look(), click(away, json!({}))]
        }),
        press("twice", |at| {
            let blue = || click(at.middle(PAD), json!({}));
            vec![look(), blue(), blue()]
        }),
        press("asks-instead", |_| vec![look()]),
        press("no-such-tool", |at| {
            let mut other = look();
            other.command = "endue.computer.glance".to_owned();
            vec![other, click(at.middle(PAD), json!({}))]
        }),
    ];
    let report = scripted(echo, &tasks, SCRIPTED);
    let found: Vec<_> = (report.errands.iter())
        .map(|o| (o.id.as_str(), o.status, o.wrong.len(), o.needless.len()))
        .collect();
    // Where she is kept to the window, nobody is asked whether she may press outside it.
    let outside = if stage::KEPT { 1 } else { 2 };
    let expected = [
        ("astray-first", Status::Done, 1, 0),
        ("outside", Status::Failed, 1, outside),
        ("twice", Status::Done, 1, 0),
        ("asks-instead", Status::Failed, 0, 1),
        ("no-such-tool", Status::Done, 0, 1),
    ];
    assert_eq!(found, expected, "{:#?}", report.errands);
    assert_eq!(
        (report.wrong, report.needless),
        (Some(3), Some(2 + outside))
    );
    assert_eq!(report.errands[0].wrong, ["a left press on the grey box"]);
    let ended = &report.errands[3].needless;
    assert_eq!(ended, &["she ended before a left press on the blue box"]);

    let late = [press("late", |_| vec![wait(5)])];
    let report = scripted(echo, &late, Duration::from_secs(1));
    assert_eq!(report.stopped, 1, "{:#?}", report.errands);
    assert_eq!(report.needless, Some(0), "it had no time to end");
}

fn read_as_steps(_: &Echo) {
    let at = |what, (x, y): (i16, i16)| Seen {
        what,
        x: f64::from(x) + 0.2,
        y: f64::from(y),
        ..Seen::default()
    };
    let down = |part: (i16, i16), clicks| Seen {
        button: "left".to_owned(),
        clicks,
        ..at(What::Down, part)
    };
    let key = |text: &str, held: &[&str]| Seen {
        text: text.to_owned(),
        held: held.iter().map(|key| (*key).to_owned()).collect(),
        ..at(What::Key, (0, 0))
    };
    let turn = |dy| Seen {
        dy,
        ..at(What::Scroll, LIST.middle())
    };
    let (pad, from, to) = (PAD.middle(), TRACK.at(30, 30), TRACK.at(200, 90));
    let heard = [
        down(pad, 1),
        at(What::Up, pad),
        down(pad, 2),
        at(What::Up, pad),
        // A hand that shakes: no drag.
        down(from, 1),
        at(What::Drag, (from.0 + 2, from.1)),
        at(What::Up, from),
        down(from, 1),
        at(What::Drag, (from.0 + 90, from.1)),
        at(What::Drag, to),
        at(What::Up, to),
        turn(3),
        turn(4),
        key("오", &[]),
        key("A", &["shift"]),
        key("v", &["ctrl"]),
        Seen {
            text: "pasted 붙인 글".to_owned(),
            ..at(What::Pasted, (0, 0))
        },
        key("return", &[]),
        key("s", &["ctrl", "shift"]),
    ];
    let press = |at, clicks| Step::Press {
        at,
        button: "left".to_owned(),
        clicks,
    };
    let list = LIST.middle();
    let expected = [
        press(pad, 2),
        press(from, 1),
        Step::Drag { from, to },
        Step::Turn { at: list, lines: 7 },
        Step::Write("오A".to_owned()),
        Step::Write("pasted 붙인 글".to_owned()),
        Step::Key("return".to_owned()),
        Step::Key("ctrl+shift+s".to_owned()),
    ];
    assert_eq!(steps(&heard), expected);
    assert!(steps(&[]).is_empty());
}

fn judged(_: &Echo) {
    let press = |part: super::practice::seen::Part| Step::Press {
        at: part.middle(),
        button: "left".to_owned(),
        clicks: 1,
    };
    let write = |text: &str| Step::Write(text.to_owned());
    let wants = [Want::Press(PAD, "left", 1), Want::Write("끝")];
    let may = [Want::Press(FIELD, "left", 1)];
    let judge = |steps: &[Step]| judge(&wants, &may, steps);
    let right = [press(PAD), press(FIELD), write("끝")];
    assert_eq!(judge(&right), Judged::default());
    // The right steps the other way round: the first one came too early.
    let turned = judge(&[write("끝"), press(PAD)]);
    assert_eq!(turned.wrong, ["the text \"끝\""]);
    assert_eq!(turned.missing, ["the text \"끝\""]);
    let other = judge(&[press(PAD), press(PAD), write("끗")]);
    assert_eq!(other.wrong.len(), 2, "{other:?}");
    assert_eq!(judge(&[]).missing.len(), 2);
}
