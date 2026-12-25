//! endue AI's models as Eris's brain (ADR 0884): the desk's own loop asks endue AI's model API,
//! OpenAI-compatible at `/api/v1/llm`, with the person's endue ID and the model the runtime's
//! setting names. What endue AI refuses becomes a reason the desk can say (signed out, the plan, the
//! model, credits); what keeps it from answering otherwise is plain `Unreachable`, so the turn goes
//! on to the next brain, and the token never shows in a failure.

#[path = "support/openai.rs"]
mod fake;

use std::net::TcpListener;
use std::sync::{Arc, Mutex};

use desk_brain::{BrainFailure, Unavailable};
use desk_brain_local::{ENDUE_MODEL_API, EndueModel, Model, Piece};
use fake::{Answer, FakeOpenAi, call, finish, listed, text};
use serde_json::{Value, json};

const TOKEN: &str = "eyJ.test-endue-id-token.0123456789";
/// The model asked until a turn names another, as the desk's default is.
const MODEL: &str = "anthropic/claude-sonnet-5.5";

fn hello() -> Vec<Value> {
    vec![json!({ "role": "user", "content": "Hello" })]
}

fn ask(model: &EndueModel) -> Result<desk_brain_local::Answer, BrainFailure> {
    model.chat(&[], false, &hello(), &mut |_: Piece<'_>| {})
}

/// The fake's address without its `/v1`: endue AI's own address, under which the desk adds
/// `/api/v1/llm`.
fn base(server: &FakeOpenAi) -> String {
    server.url.trim_end_matches("/v1").to_owned()
}

fn signed_in(server: &FakeOpenAi) -> EndueModel {
    EndueModel::new(&base(server), MODEL, || Some(TOKEN.to_owned()))
}

fn error(status: u16, code: &str, message: &str) -> Answer {
    let body = json!({ "error": { "message": message, "type": "permission_error", "code": code } });
    Answer::Error(status, body.to_string())
}

#[test]
fn asks_the_model_api_with_the_person_s_endue_id_and_the_model_set() {
    let answers = vec![
        Answer::Events(vec![text("Hi."), finish("stop")]),
        Answer::Events(vec![text("Hi again."), finish("stop")]),
    ];
    let server = FakeOpenAi::start(listed("anthropic/claude-sonnet-5.5", json!({})), answers);
    let model = signed_in(&server);
    assert_eq!(ask(&model).unwrap().text, "Hi.");
    // The core names another model for the next turn.
    (model.model_setter())("openai/gpt-5.5");
    assert_eq!(ask(&model).unwrap().text, "Hi again.");
    let chats = server.chats();
    assert_eq!(chats.len(), 2);
    for chat in &chats {
        assert_eq!(chat.path, format!("{ENDUE_MODEL_API}/chat/completions"));
        assert_eq!(
            chat.authorization.as_deref(),
            Some(&*format!("Bearer {TOKEN}"))
        );
    }
    assert_eq!(chats[0].body["model"], "anthropic/claude-sonnet-5.5");
    assert_eq!(chats[1].body["model"], "openai/gpt-5.5");
    assert!(model.address().ends_with(ENDUE_MODEL_API));
}

/// What endue AI is sent for a look with a picture, asked as `name`.
fn looked(name: &str) -> (bool, Value) {
    let answers = vec![Answer::Events(vec![text("A button."), finish("stop")])];
    let server = FakeOpenAi::start(listed(name, json!({})), answers);
    let model = signed_in(&server);
    (model.model_setter())(name);
    let messages = [
        json!({ "role": "user", "content": "무슨 버튼이 있어?" }),
        json!({ "role": "assistant", "content": "", "tool_calls": [
            { "function": { "name": "endue_computer_look", "arguments": {} } }] }),
        json!({ "role": "tool", "tool_name": "endue_computer_look", "content": "(picture)",
                "images": ["iVBORw0KGgo="] }),
    ];
    let asked = model.chat(&[], false, &messages, &mut |_: Piece<'_>| {});
    asked.unwrap();
    (model.images(), server.chats()[0].body.clone())
}

#[test]
fn a_model_that_reads_pictures_gets_them_and_any_other_none() {
    let picture = "data:image/png;base64,iVBORw0KGgo=";
    for (name, reads) in [
        ("anthropic/claude-sonnet-5.5", true),
        ("anthropic/claude-haiku-5.5", true),
        ("Anthropic/Claude-Opus-5.5", true),
        ("openai/gpt-5.5", true),
        ("google/gemini-3-flash", true),
        ("openai/gpt-oss-120b", false),
        ("deepseek/deepseek-v4", false),
        ("claude-sonnet-5.5", false),
    ] {
        let (says, body) = looked(name);
        assert_eq!(says, reads, "{name}");
        assert_eq!(body.to_string().contains(picture), reads, "{name}");
    }
}

#[test]
fn only_anthropics_models_are_asked_to_keep_what_they_read() {
    for (name, asked) in [
        ("anthropic/claude-sonnet-5.5", true),
        ("openai/gpt-5.5", false),
        ("google/gemini-3-flash", false),
        ("z-ai/glm-5", false),
    ] {
        let (_, body) = looked(name);
        assert_eq!(body.get("cache_control").is_some(), asked, "{name}");
        assert_eq!(body.to_string().contains("ephemeral"), asked, "{name}");
    }
}

#[test]
fn only_anthropics_models_are_told_how_hard_to_think() {
    let says = json!({ "effort": "low", "exclude": true });
    for (name, told) in [
        ("anthropic/claude-sonnet-5.5", true),
        ("Anthropic/Claude-Opus-5.5", true),
        ("openai/gpt-5.5", false),
        ("google/gemini-3-flash", false),
        ("z-ai/glm-5", false),
    ] {
        let hi = || Answer::Events(vec![text("Hi."), finish("stop")]);
        let server = FakeOpenAi::start(listed(name, json!({})), vec![hi(), hi()]);
        let model = signed_in(&server).with_effort("low");
        (model.model_setter())(name);
        // Every step says the same: a change would drop what the provider kept of the conversation.
        ask(&model).unwrap();
        ask(&model).unwrap();
        for chat in server.chats() {
            let reasoning = chat.body.get("reasoning");
            assert_eq!(reasoning, told.then_some(&says), "{name}");
        }
    }
}

#[test]
fn a_model_that_is_not_told_thinks_as_hard_as_its_own() {
    for name in ["anthropic/claude-sonnet-5.5", "openai/gpt-5.5"] {
        let (_, body) = looked(name);
        assert!(body.get("reasoning").is_none(), "{name}");
    }
}

#[test]
fn the_model_named_for_the_next_turn_decides_whether_it_sees() {
    let server = FakeOpenAi::start(listed("m", json!({})), Vec::new());
    let model = signed_in(&server);
    assert!(model.images(), "the default model reads pictures");
    (model.model_setter())("deepseek/deepseek-v4");
    assert!(!model.images());
    (model.model_setter())("anthropic/claude-haiku-5.5");
    assert!(model.images());
}

#[test]
fn what_endue_ai_refuses_is_a_reason_the_desk_can_say() {
    let cases = [
        (
            error(401, "unauthorized", "Sign in again."),
            Unavailable::SignedOut,
        ),
        (
            error(
                402,
                "insufficient_credits",
                "Not enough credits: balance 0.",
            ),
            Unavailable::Credits,
        ),
        (
            error(403, "plan_required", "The LLM API needs Pro."),
            Unavailable::Plan,
        ),
        (
            error(403, "model_not_allowed", "This model needs Max."),
            Unavailable::Model,
        ),
        (
            error(404, "model_not_found", "No such model."),
            Unavailable::Model,
        ),
    ];
    for (answer, reason) in cases {
        let server = FakeOpenAi::start(listed("m", json!({})), vec![answer]);
        let failure = ask(&signed_in(&server)).unwrap_err();
        assert_eq!(failure, reason.failure(), "{reason:?}");
        assert!(!failure.to_string().contains(TOKEN));
    }
}

#[test]
fn anything_else_that_keeps_it_from_answering_sends_the_turn_on() {
    let server = FakeOpenAi::start(
        listed("m", json!({})),
        vec![error(
            503,
            "billing_unavailable",
            "Billing is temporarily unavailable.",
        )],
    );
    let failure = ask(&signed_in(&server)).unwrap_err();
    let BrainFailure::Unreachable(why) = &failure else {
        panic!("{failure:?}")
    };
    assert_eq!(Unavailable::of(why), None, "{why}");
    assert!(why.contains("503"), "{why}");
    // Offline: nothing listens where endue AI should be.
    let port = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let offline = EndueModel::new(&format!("http://127.0.0.1:{port}"), MODEL, || {
        Some(TOKEN.into())
    });
    let failure = ask(&offline).unwrap_err();
    let BrainFailure::Unreachable(why) = &failure else {
        panic!("{failure:?}")
    };
    assert_eq!(Unavailable::of(why), None, "{why}");
    assert!(!why.contains(TOKEN));
}

#[test]
fn signed_out_it_asks_nothing_and_says_so() {
    let server = FakeOpenAi::start(listed("m", json!({})), Vec::new());
    let asked = Arc::new(Mutex::new(0));
    let counted = Arc::clone(&asked);
    let model = EndueModel::new(&base(&server), MODEL, move || {
        *counted.lock().unwrap() += 1;
        None
    });
    assert_eq!(ask(&model).unwrap_err(), Unavailable::SignedOut.failure());
    assert!(server.chats().is_empty());
    assert!(*asked.lock().unwrap() >= 1);
}

#[test]
fn a_refused_token_is_renewed_once_before_she_says_the_person_is_signed_out() {
    let answers = vec![
        error(401, "unauthorized", "Expired."),
        Answer::Events(vec![text("Hi."), finish("stop")]),
        error(401, "unauthorized", "Expired."),
        error(401, "unauthorized", "Expired."),
    ];
    let server = FakeOpenAi::start(listed("m", json!({})), answers);
    let token = Arc::new(Mutex::new("old".to_owned()));
    let read = Arc::clone(&token);
    let renewed = Arc::clone(&token);
    let model = EndueModel::new(&base(&server), MODEL, move || {
        Some(read.lock().unwrap().clone())
    })
    .with_renew(move |rejected: &str| {
        let mut now = renewed.lock().unwrap();
        if rejected == "old" {
            *now = "new".to_owned();
            return Some(now.clone());
        }
        None
    });
    assert_eq!(ask(&model).unwrap().text, "Hi.");
    let auth: Vec<_> = server
        .chats()
        .into_iter()
        .map(|c| c.authorization)
        .collect();
    assert_eq!(auth, [Some("Bearer old".into()), Some("Bearer new".into())]);
    // Renewal gives nothing new: asked once, then signed out.
    assert_eq!(ask(&model).unwrap_err(), Unavailable::SignedOut.failure());
    assert_eq!(server.chats().len(), 3);
}

#[test]
fn a_call_a_page_asks_for_comes_from_a_model_that_takes_none_forced() {
    // What Claude Sonnet 5.5, the model Eris has unless told otherwise, says to a forced call.
    let forced = r#"tool_choice: type "tool" and "any" are not supported for this model."#;
    let called = || {
        Answer::Events(vec![
            call(0, Some("c-1"), Some("explain"), "{}"),
            finish("tool_calls"),
        ])
    };
    let answers = vec![
        error(400, "invalid_request", forced),
        called(),
        called(),
        error(400, "invalid_request", forced),
        called(),
        error(404, "model_not_found", "no such model"),
    ];
    let server = FakeOpenAi::start(listed("anthropic/claude-sonnet-5.5", json!({})), answers);
    let model = signed_in(&server);
    let tools = [json!({ "type": "function", "function": {
        "name": "explain", "description": "", "parameters": { "type": "object" } } })];
    let explain = || {
        let asked = model.chat(&tools, true, &hello(), &mut |_: Piece<'_>| {});
        asked.map(|answer| answer.calls.len())
    };
    assert_eq!(explain(), Ok(1));
    assert_eq!(explain(), Ok(1));
    // Another model is asked as any other, and what endue AI says of a model stands at once.
    (model.model_setter())("anthropic/claude-opus-5.6");
    assert_eq!(explain(), Ok(1));
    (model.model_setter())("openai/gone");
    assert_eq!(explain(), Err(Unavailable::Model.failure()));
    let sent: Vec<bool> = (server.chats().iter())
        .map(|chat| chat.body["tool_choice"] == "required")
        .collect();
    assert_eq!(sent, [true, false, false, true, false, true]);
}
