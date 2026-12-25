//! A line that asks for a site in words that no list has opens it once the decision model says that it
//! does (ADR 0988): the line says which site and which browser, and it opens where one in the lists'
//! words would.

mod common;
mod page_desk;
mod quick_desk;
mod support;

use std::sync::Arc;

use desk_intent::fake::FakeDecisions;
use desk_intent::{ACTION, APP, CHAT, SITE};
use page_desk::*;
use serde_json::json;

const LINE: &str = "심심한데 유튜브나 좀 볼까";

/// The person looks at the app `front` with a decision model that is sure a site is asked for.
fn looking_at(tag: &str, front: i32) -> (Desk, Arc<FakeDecisions>) {
    deciding(tag, front, &[(ACTION, SITE, 0.95), (APP, "none", 0.9)])
}

#[test]
fn a_site_opens_where_one_in_the_lists_words_would() {
    let (desk, decisions) = looking_at("site-front", CHROMES);
    desk.opens(LINE, &theirs(YOUTUBE, Some(CHROME)));
    // The model was told which site the line names.
    let asked = decisions.asked();
    let action = &asked[0].questions[ACTION].criteria;
    assert!(action[SITE].contains("YouTube (youtube.com)"), "{action:?}");
    desk.runs(
        "put YouTube up for me",
        &theirs(YOUTUBE, Some(CHROME)),
        "Opened it.",
    );
    let (desk, _) = looking_at("site-default", SLACKS);
    desk.opens(LINE, &theirs(YOUTUBE, None));
    let (desk, _) = looking_at("site-ours", me());
    desk.opens(LINE, &ours(YOUTUBE));
}

#[test]
fn the_browser_a_line_names_opens_it() {
    let (desk, _) = looking_at("site-named", SLACKS);
    let chrome = theirs(YOUTUBE, Some(CHROME));
    desk.opens("크롬으로 유튜브나 좀 볼까", &chrome);
    // One of its names is part of another (ADR 0989).
    let line = "I want YouTube up in Google Chrome";
    desk.runs(line, &chrome, "Opened it.");
    // It does not run, so the model was not told of it.
    let safari = theirs(YOUTUBE, Some(SAFARI));
    desk.opens("유튜브나 사파리로 좀 볼까", &safari);
    // Which of two, or what Slack has to do with it, nobody said.
    desk.brains("크롬 말고 사파리로 유튜브나 좀 볼까");
    desk.brains("슬랙 보면서 유튜브나 좀 볼까");
}

#[test]
fn an_app_of_the_sites_name_comes_before_its_page() {
    let (desk, _) = looking_at("site-app", CHROMES);
    let discord = json!({ "app": "com.hnc.Discord" });
    desk.opens("디스코드나 좀 볼까", &[(OPEN.to_owned(), discord)]);
    let web = theirs("https://discord.com/app", Some(CHROME));
    desk.opens("디스코드 사이트나 좀 볼까", &web);
    // Two apps go by the name.
    desk.brains("리니어나 좀 볼까");
}

#[test]
fn what_is_no_site_or_not_sure_is_the_brains() {
    let (desk, decisions) = looking_at("site-none", CHROMES);
    // A line with no site in it, or with two, has no such choice, whatever is answered.
    for line in ["심심한데 뭐나 좀 볼까", "유튜브랑 네이버 중에 뭐가 나아"] {
        desk.brains(line);
        let asked = decisions.asked();
        let action = &asked.last().unwrap().questions[ACTION].criteria;
        assert!(!action.contains_key(SITE), "{line}");
    }
    for answer in [(ACTION, SITE, 0.5), (ACTION, CHAT, 0.95)] {
        let (desk, _) = deciding("site-unsure", CHROMES, &[answer]);
        desk.brains(LINE);
    }
}
