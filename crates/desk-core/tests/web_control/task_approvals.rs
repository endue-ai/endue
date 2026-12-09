//! Browser action approvals bind the view and site observed by the core.

use std::path::Path;
use std::sync::mpsc::Receiver;

use desk_brain::{Brain, ClientInfo, CreateSessionRequest};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Delivery};

use super::common::Echo;
use super::support::{NeverAsk, Seen, app_manage, approve_as_desk, manage, set_enabled, wait_for};
use super::*;

fn say(core: &Core, calls: &[(&str, Value)]) -> Value {
    let text = calls
        .iter()
        .map(|(name, args)| format!("tool endue_browser_{name} as mira: {args}"))
        .collect::<Vec<_>>()
        .join("\n");
    call(
        core,
        "desk",
        "brain.say",
        json!({
            "text": text, "scope": { "permission": "brain:converse" }
        }),
    )
    .unwrap()["turnId"]
        .clone()
}

fn complete(deliveries: &Receiver<Delivery>, turn: &Value) {
    loop {
        let seen = wait_for(deliveries, "brain.turn");
        if &seen.data()["turnId"] == turn && seen.data()["kind"] == "completed" {
            break;
        }
    }
}

fn expect_card(deliveries: &Receiver<Delivery>, turn: &Value, target: &str) -> Seen {
    let card = wait_for(deliveries, "perm.approval");
    assert_eq!(card.data()["action"], "web.act");
    assert_eq!(card.data()["caller"], "agent:mira");
    assert_eq!(card.data()["target"], target);
    assert_eq!(&card.data()["task"], turn);
    card
}

#[test]
fn a_task_covers_different_browser_acts_only_in_the_reviewed_view_and_site() {
    let echo = Echo::start();
    let pages = Arc::new(Pages::default());
    let core = Arc::new(core_with(&pages).with_prompter(NeverAsk).with_brain(
        Arc::new(HttpBrain::new(echo.url()).unwrap()),
        BrainOptions::default(),
    ));
    core.route_tools();
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/browser");
    let installed = core.install_app(&app, true);
    assert!(installed.built_in);
    grant(&core, "desk", app_manage());
    set_enabled(&core, BROWSER, true);
    grant(&core, "desk", manage());
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    for name in [
        "click",
        "type",
        "key",
        "navigate-key",
        "select",
        "reload",
        "back",
        "forward",
    ] {
        call(
            &core,
            BROWSER,
            "cmd.register",
            json!({
                "id": format!("endue.browser.{name}"), "title": name,
            }),
        )
        .unwrap();
    }
    let main = view_at(&core, BROWSER, "https://example.com/first");
    let opened = call(
        &core,
        BROWSER,
        "web.open",
        json!({
            "url": "https://example.org/", "surface": "second.endue-browser", "scope": browse(),
        }),
    )
    .unwrap();
    let second = opened["viewId"].as_str().unwrap();
    shows(&core, second, "https://example.org/");
    let deliveries = core.events().subscribe_addressed();
    let calls = [
        ("click", json!({ "ref": "e1" })),
        ("type", json!({ "text": "test" })),
        ("click", json!({ "ref": "e1" })),
        ("click", json!({ "ref": "e1" })),
        ("key", json!({ "key": "Enter" })),
    ];
    let turn = say(&core, &calls);
    let press = json!({ "do": "press", "ref": "e1" });
    std::thread::scope(|threads| {
        let run = |view: &str, action: Value, expected: Option<ErrorCode>| {
            let invoked = wait_for(&deliveries, "cmd.invoked");
            let id = &invoked.data()["invocationId"];
            let params =
                json!({ "viewId": view, "action": action, "invocationId": id, "scope": control() });
            let id = id.clone();
            let core = &core;
            threads.spawn(move || {
                if params["action"]["do"] == "press" {
                    let mut wrong = params.clone();
                    wrong["action"] = json!({ "do": "key", "key": "Tab" });
                    assert_eq!(call(core, BROWSER, "web.act", wrong).unwrap_err().code, ErrorCode::InvalidParams);
                }
                let result = call(core, BROWSER, "web.act", params.clone());
                assert_eq!(call(core, BROWSER, "web.act", params).unwrap_err().code, ErrorCode::InvalidParams);
                let answer = if let Some(code) = expected {
                    assert_eq!(result.unwrap_err().code, code);
                    json!({ "invocationId": id, "error": { "code": "failed", "message": "page moved" } })
                } else {
                    json!({ "invocationId": id, "result": result.unwrap() })
                };
                call(core, BROWSER, "cmd.answer", answer).unwrap();
            })
        };
        let first_act = run(&main, press.clone(), None);
        let first = expect_card(&deliveries, &turn, "https://example.com");
        approve_as_desk(&core, &first, "task");
        first_act.join().unwrap();
        shows(&core, &main, "https://example.com/second");
        run(&main, json!({ "do": "type", "text": "test" }), None)
            .join()
            .unwrap();

        shows(&core, &main, "https://example.net/");
        run(&main, press.clone(), Some(ErrorCode::Cancelled));
        let moved = expect_card(&deliveries, &turn, "https://example.net");
        shows(&core, &main, "https://example.org/");
        approve_as_desk(&core, &moved, "task");

        run(&main, press.clone(), None);
        let new_site = expect_card(&deliveries, &turn, "https://example.org");
        approve_as_desk(&core, &new_site, "task");
        run(second, json!({ "do": "key", "key": "Enter" }), None);
        let other_view = expect_card(&deliveries, &turn, "https://example.org");
        approve_as_desk(&core, &other_view, "task");
        complete(&deliveries, &turn);

        // The task answer lasts while the conversation goes on (ADR 0463): its next turn's act
        // in the reviewed view and site runs without a card.
        let next = say(&core, &calls[..1]);
        run(&main, press, None).join().unwrap();
        complete(&deliveries, &next);

        let quiet = say(
            &core,
            &[
                ("type", json!({ "text": "draft" })),
                ("navigate-key", json!({ "key": "ArrowDown" })),
                ("select", json!({ "ref": "e3", "option": "Small" })),
            ],
        );
        run(&main, json!({ "do": "type", "text": "draft" }), None)
            .join()
            .unwrap();
        run(&main, json!({ "do": "key", "key": "ArrowDown" }), None)
            .join()
            .unwrap();
        run(
            &main,
            json!({ "do": "choose", "ref": "e3", "option": "Small" }),
            None,
        )
        .join()
        .unwrap();
        complete(&deliveries, &quiet);

        // Another conversation: what the task answers approved is gone, so the submit asks.
        let request = CreateSessionRequest {
            title: None,
            client: ClientInfo {
                name: "test".to_owned(),
                version: "0".to_owned(),
            },
        };
        let brain = HttpBrain::new(echo.url()).unwrap();
        core.open_session(&brain.create_session(&request).unwrap().id)
            .unwrap();

        let submit = say(
            &core,
            &[("type", json!({ "text": "send", "submit": true }))],
        );
        run(
            &main,
            json!({ "do": "type", "text": "send", "submit": true }),
            None,
        );
        let card = expect_card(&deliveries, &submit, "https://example.org");
        approve_as_desk(&core, &card, "once");
        complete(&deliveries, &submit);

        let destination = WebHistoryTarget {
            url: "https://example.com/form".into(),
            current: 2,
            index: 1,
            completion: 1,
            has_post_data: false,
            entry_id: Some(22),
        };
        *pages.history.lock().unwrap() = Some(destination.clone());
        let safe = say(&core, &[("back", json!({}))]);
        run(&main, json!({ "do": "history", "to": "back" }), None)
            .join()
            .unwrap();
        complete(&deliveries, &safe);

        *pages.history.lock().unwrap() = Some(WebHistoryTarget {
            has_post_data: true,
            ..destination.clone()
        });
        assert_eq!(
            act(&core, &main, json!({ "do": "history", "to": "reload" }))
                .unwrap_err()
                .code,
            ErrorCode::InvalidParams
        );
        for step in ["reload", "back", "forward"] {
            let replay = say(&core, &[(step, json!({}))]);
            let result = if step == "forward" {
                Some(ErrorCode::Cancelled)
            } else {
                None
            };
            run(&main, json!({ "do": "history", "to": step }), result);
            let card = wait_for(&deliveries, "perm.approval");
            assert_eq!(card.data()["action"], "web.act");
            assert_eq!(card.data()["target"], "https://example.com");
            assert!(card.data()["task"].is_null());
            if step == "forward" {
                pages.history.lock().unwrap().as_mut().unwrap().completion += 1;
            }
            approve_as_desk(&core, &card, "once");
            complete(&deliveries, &replay);
        }
    });
    let asked = pages.asked();
    assert_eq!(asked.len(), 12, "{asked:?}");
    assert!(asked[1].contains("https://example.com/second"), "{asked:?}");
    assert!(
        asked.iter().all(|act| !act.contains("example.net")),
        "{asked:?}"
    );
}
