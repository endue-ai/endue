//! An app is told by its window: once there is one, and read once where nothing is still to come. It is
//! told of the last act of an answer.

use std::cell::Cell;

use desk_computer::front::Front;
use serde_json::{Value, json};

use super::page_desk::{CHROMES, SLACKS};
use super::rig::*;
use super::support::call;

#[test]
fn an_app_is_told_by_its_window_once_there_is_one() {
    let nothing = || Ok(Front::default());
    let late = vec![nothing(), no_answer(), nothing(), shows("general", "")];
    let rows = [
        ("late", open("app", "Slack"), late, json!("general")),
        (
            "file",
            open("file", "/tmp/회의록.txt"),
            vec![shows("회의록.txt", "")],
            json!("회의록.txt"),
        ),
        // It shows none, as an app of the menu bar.
        ("none", open("app", "Slack"), vec![nothing()], Value::Null),
    ];
    for (tag, act, fronts, window) in rows {
        let eris = Eris::on(&format!("led-app-{tag}"), vec![vec![act]]);
        let told = eris.led(SLACKS, fronts);
        assert_eq!(told["shows"]["window"], window, "{tag}");
        assert_eq!(told.get("shows").is_some(), !window.is_null(), "{tag}");
    }
}

#[test]
fn what_is_there_at_once_is_read_once() {
    let rows = [
        ("switch", switch(), SLACKS, shows("general", ""), "general"),
        ("verb", does("save", ""), SLACKS, shows("저장", ""), "저장"),
        // A browser's own page has no address to tell.
        ("tab", does("tab.new", ""), CHROMES, new_tab(), "새 탭"),
    ];
    for (tag, act, pid, front, window) in rows {
        let eris = Eris::on(&format!("led-once-{tag}"), vec![vec![act]]);
        let calls = Cell::new(0);
        eris.plays(&|_| {
            eris.fake.comes_to(pid, vec![front.clone(), no_answer()]);
            calls.set(eris.fake.calls().len());
            Ok(reached(pid))
        });
        assert_eq!(eris.read(0)["shows"], json!({ "window": window }), "{tag}");
        assert_eq!(eris.read_since(calls.get()), [pid], "{tag}");
    }
}

#[test]
fn only_the_last_act_of_an_answer_is_told_where_it_led() {
    let progress = ("desk_eris_progress", json!({ "doing": "여는 중" }));
    let script = vec![
        vec![switch(), open("url", KORAIL), progress],
        vec![switch(), look()],
    ];
    let eris = Eris::on("led-last", script);
    let progress = json!({ "id": "desk.eris.progress", "title": "Progress", "agent": true,
        "description": "Tell how far along you are." });
    call(&eris.desk.0, "desk", "cmd.register", progress).unwrap();
    eris.plays(&|id| {
        let pid = if id.ends_with(".open") {
            CHROMES
        } else {
            SLACKS
        };
        if pid == CHROMES {
            eris.fake.comes_to(CHROMES, vec![korail()]);
        }
        Ok(reached(pid))
    });
    // The page, with only a word on the way after it, and not the switch that she looked after.
    let told = (0..5).map(|at| eris.read(at).get("shows").is_some());
    let told: Vec<bool> = told.collect();
    assert_eq!(told, [false, true, false, false, false]);
    assert_eq!(eris.read(1)["shows"]["page"], KORAIL);
}

#[test]
fn a_title_is_one_line_and_a_long_one_is_cut() {
    let (long, cut) = ("가".repeat(300), format!("{}…", "가".repeat(199)));
    let rows = [
        ("lines", "회의록\n  \u{202e}2월 3일\t", "회의록 2월 3일"),
        ("long", &long, &cut),
    ];
    for (tag, title, window) in rows {
        let eris = Eris::on(&format!("led-title-{tag}"), vec![vec![switch()]]);
        let told = eris.led(SLACKS, vec![shows(title, "")]);
        assert_eq!(told["shows"], json!({ "window": window }), "{tag}");
    }
    // Hidden characters alone are no title.
    let eris = Eris::on("led-title-hidden", vec![vec![switch()]]);
    let told = eris.led(SLACKS, vec![shows("\u{200b}\u{202e}", "")]);
    assert!(told.get("shows").is_none(), "{told}");
}
