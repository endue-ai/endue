//! A page is told once it has come and stands still, and one that does not come is said not to have.

use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use serde_json::json;

use super::closing_desk::{LINE, until_over};
use super::page_desk::{CHROMES, SAFARI, SLACKS, computer};
use super::rig::*;
use super::support::call;

#[test]
fn a_page_is_told_once_it_has_come() {
    let sign_in = "https://accounts.example/signin?continue=mail";
    let found = "https://www.google.com/search?q=%EB%82%A0%EC%94%A8";
    let there = "https://news.example/today";
    let rows = [
        // The page before it still shows, then an empty tab.
        (
            "asked",
            open("url", KORAIL),
            vec![news(), new_tab(), korail()],
            ("레츠코레일", KORAIL),
        ),
        // Without its scheme, as people write it.
        (
            "verb",
            does("go", "korail.com"),
            vec![news(), korail()],
            ("레츠코레일", KORAIL),
        ),
        // It leads on to another site.
        (
            "led-on",
            open("url", "https://mail.example/"),
            vec![news(), shows("로그인", sign_in)],
            ("로그인", "https://accounts.example/signin"),
        ),
        // Words are looked up.
        (
            "words",
            does("go", "날씨"),
            vec![news(), shows("날씨 - Google 검색", found)],
            ("날씨 - Google 검색", "https://www.google.com/search"),
        ),
        // The page that shows already, and one that ends where the tab before it was.
        ("there", open("url", NEWS), vec![news()], ("뉴스", there)),
        (
            "ends-there",
            open("url", "https://news.example/"),
            vec![new_tab(), news()],
            ("뉴스", there),
        ),
        (
            "back",
            does("back", ""),
            vec![news(), news(), korail()],
            ("레츠코레일", KORAIL),
        ),
        // A browser that is too busy to answer has not left the page before it by that.
        (
            "busy",
            open("url", KORAIL),
            [vec![news(), no_answer()], vec![news(); 6], vec![korail()]].concat(),
            ("레츠코레일", KORAIL),
        ),
    ];
    for (tag, act, fronts, (window, page)) in rows {
        let eris = Eris::on(&format!("led-{tag}"), vec![vec![act]]);
        let told = eris.led(CHROMES, fronts);
        let shows = json!({ "window": window, "page": page });
        assert_eq!(told["shows"], shows, "{tag}");
        // The rest of the answer stands.
        assert_eq!(told["outcome"], "changed", "{tag}");
    }
}

#[test]
fn a_page_that_does_not_come_is_said_not_to_have() {
    for (tag, act) in [("page", open("url", KORAIL)), ("back", does("back", ""))] {
        let eris = Eris::on(&format!("led-never-{tag}"), vec![vec![act]]);
        let began = Instant::now();
        let told = eris.led(CHROMES, vec![news()]);
        assert!(began.elapsed() >= MOST, "{tag}");
        // She reads what is there in its place, and that it is not the page she asked for.
        assert_eq!(told["shows"]["page"], "https://news.example/today", "{tag}");
        let note = told["shows"]["note"].as_str().unwrap();
        assert!(note.contains("has not come up yet"), "{tag}: {note}");
    }
}

#[test]
fn a_browser_that_has_just_started_is_given_time_for_its_old_pages() {
    let eris = Eris::on("led-started", vec![vec![open("url", KORAIL)]]);
    eris.plays(&|_| {
        let safari = eris.fake.starts(SAFARI).unwrap();
        // The page it had open comes up first.
        let fronts = [vec![news(); 5], vec![korail()]].concat();
        eris.fake.comes_to(safari.pid, fronts);
        Ok(reached(safari.pid))
    });
    let told = json!({ "window": "레츠코레일", "page": KORAIL });
    assert_eq!(eris.read(0)["shows"], told);
}

#[test]
fn a_browser_that_tells_no_page_tells_its_window() {
    let fake = computer(CHROMES, SLACKS).with_front(CHROMES, shows("뉴스", ""));
    let eris = Eris::with("led-unread", vec![vec![open("url", KORAIL)]], fake);
    let told = eris.led(CHROMES, vec![shows("뉴스", ""), shows("레츠코레일", "")]);
    // The page cannot be said to have come, nor not to have.
    assert_eq!(told["shows"], json!({ "window": "레츠코레일" }));
}

#[test]
fn a_stop_ends_the_wait_for_a_page() {
    let eris = Eris::on("led-stop", vec![vec![open("url", KORAIL)]]);
    let core = &eris.desk.0;
    let scope = json!({ "permission": "brain:converse" });
    let said = json!({ "text": LINE, "scope": scope });
    let said = call(core, "desk", "brain.say", said).unwrap();
    let stop = json!({ "turnId": said["turnId"], "scope": scope });
    let began = Instant::now();
    until_over((core, &eris.desk.1), &said, &|_, _| {
        let (core, stop) = (Arc::clone(core), stop.clone());
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(300));
            call(&core, "desk", "brain.stop", stop).unwrap();
        });
        Ok(reached(CHROMES))
    });
    // The page is read no more once the wait has seen the stop, and her brain is told nothing.
    thread::sleep(Duration::from_millis(300));
    let reads = eris.read_since(0).len();
    thread::sleep(Duration::from_millis(400));
    assert_eq!(eris.read_since(0).len(), reads);
    assert!(began.elapsed() < MOST, "{:?}", began.elapsed());
    assert!(eris.brain.results.lock().unwrap().is_empty());
}
