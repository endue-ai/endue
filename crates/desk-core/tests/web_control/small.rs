//! Eris presses what costs nothing on a page with no card at her level `important` (ADR 0974); what
//! the page says pays, deletes or sends waits, on a card that names it, once for more of the same in
//! a request, but for a payment. The card is in words, with the whole of a text she sends and never a
//! password. Where the shell can say nothing of the page she asks as before.

use std::path::Path;
use std::sync::mpsc::Receiver;

use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Delivery};

use super::common::Echo;
use super::support::{NeverAsk, app_manage, approve_as_desk, manage, named, set_enabled, wait_for};
use super::*;

/// A desk whose Browser shows a page of `says`, with what Eris is asked to press on it.
struct Desk {
    _echo: Echo,
    pages: Arc<Pages>,
    core: Arc<Core>,
    view: String,
    deliveries: Receiver<Delivery>,
}

const SITE: &str = "https://www.korail.com";

fn desk(says: &[(&str, Value)]) -> Desk {
    let echo = Echo::start();
    let pages = Arc::new(Pages::default());
    *pages.says.lock().unwrap() = says
        .iter()
        .map(|(id, says)| {
            (
                (*id).to_owned(),
                serde_json::from_value(says.clone()).unwrap(),
            )
        })
        .collect();
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = core_with(&pages).with_prompter(NeverAsk);
    let core = Arc::new(core.with_brain(brain, BrainOptions::default()));
    core.route_tools();
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/browser");
    assert!(core.install_app(&app, true).built_in);
    grant(&core, "desk", app_manage());
    set_enabled(&core, BROWSER, true);
    grant(&core, "desk", manage());
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    for name in ["click", "type", "key", "reload"] {
        let command = json!({ "id": format!("endue.browser.{name}"), "title": name });
        call(&core, BROWSER, "cmd.register", command).unwrap();
    }
    let view = view_at(&core, BROWSER, SITE);
    let deliveries = core.events().subscribe_addressed();
    Desk {
        _echo: echo,
        pages,
        core,
        view,
        deliveries,
    }
}

fn button(name: &str) -> Value {
    json!({ "kind": "button", "name": name, "buttons": 2 })
}

/// A command of the Browser's with its args, and the act the app does for it.
type Asked = (&'static str, Value, Value);

impl Desk {
    /// Play one request of Eris's: presses on these refs, as `does`.
    fn presses(
        &self,
        refs: &[&str],
        answer: impl Fn(&Value) -> &'static str,
    ) -> (Vec<Value>, Vec<Result<Value, BridgeError>>) {
        let press = |at: &&str| {
            let action = json!({ "do": "press", "ref": at });
            ("click", json!({ "ref": at }), action)
        };
        self.does(&refs.iter().map(press).collect::<Vec<_>>(), answer)
    }

    /// Play one request of Eris's: these acts, each card answered by what `answer` says. The cards,
    /// and how each act ended.
    fn does(
        &self,
        asked: &[Asked],
        answer: impl Fn(&Value) -> &'static str,
    ) -> (Vec<Value>, Vec<Result<Value, BridgeError>>) {
        let calls = asked
            .iter()
            .map(|(name, args, _)| format!("tool endue_browser_{name} as eris: {args}"));
        let text = calls.collect::<Vec<_>>().join("\n");
        let say = json!({ "text": text, "scope": { "permission": "brain:converse" } });
        let turn = call(&self.core, "desk", "brain.say", say).unwrap()["turnId"].clone();
        let (mut cards, mut ends) = (Vec::new(), Vec::new());
        for (_, _, action) in asked {
            let invoked = wait_for(&self.deliveries, "cmd.invoked");
            let id = invoked.data()["invocationId"].clone();
            let (core, view, id) = (&self.core, &self.view, &id);
            let end = std::thread::scope(|threads| {
                let act = threads.spawn(move || {
                    let params = json!({ "viewId": view, "action": action,
                        "invocationId": id, "scope": control() });
                    call(core, BROWSER, "web.act", params)
                });
                while !act.is_finished() {
                    for card in named(&self.deliveries, "perm.approval") {
                        approve_as_desk(&self.core, &card, answer(card.data()));
                        cards.push(card.data().clone());
                    }
                    std::thread::sleep(std::time::Duration::from_millis(5));
                }
                act.join().unwrap()
            });
            let answered = json!({ "invocationId": id, "result": {} });
            call(&self.core, BROWSER, "cmd.answer", answered).unwrap();
            ends.push(end);
        }
        loop {
            let seen = wait_for(&self.deliveries, "brain.turn");
            if seen.data()["turnId"] == turn && seen.data()["kind"] == "completed" {
                return (cards, ends);
            }
        }
    }
}

#[test]
fn she_searches_with_no_card_and_a_payment_asks_by_its_name_every_time() {
    let desk = desk(&[
        ("e1", button("조회하기")),
        ("e2", button("다음")),
        (
            "e3",
            json!({ "kind": "link", "name": "승차권 예매", "leads": true }),
        ),
        ("e4", button("")),
        ("e5", button("결제하기")),
    ]);
    let (cards, ends) = desk.presses(&["e1", "e2", "e3", "e4"], |_| "deny");
    assert!(cards.is_empty(), "{cards:?}");
    assert!(ends.iter().all(Result::is_ok), "{ends:?}");

    let (cards, ends) = desk.presses(&["e5", "e5"], |_| "once");
    assert_eq!(cards.len(), 2, "each payment asks");
    assert!(ends.iter().all(Result::is_ok), "{ends:?}");
    for card in &cards {
        assert_eq!(card["risk"], "pay");
        assert_eq!(card["target"], SITE);
        let said = "press \"결제하기\" (button) in www.korail.com";
        assert_eq!(card["preview"], json!({ "kind": "input", "text": said }));
    }
    let (_, ends) = desk.presses(&["e5"], |_| "deny");
    assert_eq!(ends[0].as_ref().unwrap_err().code, ErrorCode::Cancelled);
    assert_eq!(desk.pages.asked().len(), 6, "{:?}", desk.pages.asked());
}

#[test]
fn deleting_and_sending_ask_once_in_a_request_and_again_in_the_next() {
    let says = [
        ("e1", button("삭제")),
        ("e2", button("삭제")),
        ("e3", button("게시")),
    ];
    let desk = desk(&says);
    let (cards, ends) = desk.presses(&["e1", "e2", "e3", "e1", "e3"], |_| "once");
    let risks: Vec<&Value> = cards.iter().map(|card| &card["risk"]).collect();
    assert_eq!(risks, ["delete", "send"]);
    assert!(ends.iter().all(Result::is_ok), "{ends:?}");
    let (cards, _) = desk.presses(&["e1"], |_| "once");
    assert_eq!(cards.len(), 1, "another request");
    let level = json!({ "key": "eris.approvals", "value": "every" });
    call(&desk.core, "desk", "settings.set", level).unwrap();
    let (cards, _) = desk.presses(&["e2", "e2"], |_| "once");
    assert_eq!(cards.len(), 2, "at her stricter level each one asks");
}

#[test]
fn an_element_that_changed_while_the_card_waited_is_not_pressed() {
    let desk = desk(&[("e1", button("보내기"))]);
    let (cards, ends) = desk.presses(&["e1"], |_| {
        let pays = serde_json::from_value(button("결제하기")).unwrap();
        desk.pages.says.lock().unwrap().insert("e1".into(), pays);
        "once"
    });
    assert_eq!(cards.len(), 1);
    let changed = ends[0].as_ref().unwrap_err();
    assert_eq!(changed.code, ErrorCode::Cancelled);
    assert!(changed.message.contains("element changed"), "{changed:?}");
    assert!(desk.pages.asked().is_empty());

    let (cards, ends) = desk.presses(&["e9"], |_| "once");
    assert!(cards.is_empty(), "nobody is asked about what is not there");
    assert_eq!(ends[0].as_ref().unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn a_page_the_shell_can_say_nothing_of_asks_as_before() {
    let desk = desk(&[]);
    let (cards, ends) = desk.presses(&["e1"], |_| "once");
    assert_eq!(cards.len(), 1);
    assert_eq!(cards[0]["risk"], Value::Null);
    let said = "press a control that could not be read in www.korail.com";
    assert_eq!(cards[0]["preview"]["text"], said);
    assert!(ends[0].is_ok());
}

#[test]
fn a_card_has_the_whole_of_a_text_she_sends_and_no_password() {
    let field = |name: &str, submit: &str, secret: bool| json!({ "kind": "field", "name": name, "submit": submit, "secret": secret });
    let desk = desk(&[
        ("e5", field("댓글", "등록", false)),
        ("e6", field("비밀번호", "결제하기", true)),
    ]);
    let write = |at: &str, text: &str| -> Asked {
        let args = json!({ "ref": at, "text": text, "submit": true });
        let mut action = args.clone();
        action["do"] = json!("type");
        ("type", args, action)
    };
    let text = "See you at seven. ".repeat(8);
    let (cards, ends) = desk.does(&[write("e5", &text), write("e6", "hunter2")], |_| "once");
    assert!(ends.iter().all(Result::is_ok), "{ends:?}");
    let risks: Vec<&Value> = cards.iter().map(|card| &card["risk"]).collect();
    assert_eq!(risks, ["send", "pay"]);
    let said = cards[0]["preview"]["text"].as_str().unwrap();
    let (line, below) = said.split_once('\n').unwrap();
    assert!(line.contains("into \"댓글\" (field)"), "{line}");
    assert_eq!(below, text.trim());
    let said = cards[1]["preview"]["text"].as_str().unwrap();
    assert!(
        said.contains("hidden text into \"비밀번호\" (password field)"),
        "{said}"
    );
    assert!(!cards[1].to_string().contains("hunter2"));
}

#[test]
fn a_step_that_may_send_a_form_again_is_asked_in_words() {
    let desk = desk(&[]);
    *desk.pages.history.lock().unwrap() = Some(WebHistoryTarget {
        url: format!("{SITE}/paid"),
        current: 1,
        index: 1,
        completion: 1,
        has_post_data: true,
        entry_id: Some(7),
    });
    let reload = json!({ "do": "history", "to": "reload" });
    let (cards, ends) = desk.does(&[("reload", json!({}), reload)], |_| "once");
    assert!(ends[0].is_ok(), "{ends:?}");
    let said = "reload the page (its form may go through again) in www.korail.com";
    assert_eq!(cards[0]["preview"]["text"], said);
}
