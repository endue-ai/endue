//! Eris's brain on an OpenAI-compatible server (LM Studio, llama.cpp, vLLM, a key the person
//! holds): the stream, the conversation in OpenAI's form, the key, what sends a turn on to the
//! next brain, the window, the settings' check and a whole turn through `LocalBrain` (#1410).

#[path = "support/openai.rs"]
mod fake;
mod support;

use desk_brain::{BrainFailure, StopReason};
use desk_brain_local::{Call, LocalBrain, Model, OpenAiCompatible, OpenAiOptions, Piece};
use fake::{Answer, FakeOpenAi, call, finish, listed, text};
use serde_json::{Map, Value, json};
use support::{Folder, closed_url, kinds, open, submit, turn};

const KEY: &str = "sk-test-key-0123456789";

fn model(url: &str) -> OpenAiCompatible {
    OpenAiCompatible::new(OpenAiOptions::new(url, "lab-model")).unwrap()
}

fn keyed(url: &str) -> OpenAiCompatible {
    let options = OpenAiOptions::new(url, "lab-model").with_key(|| Some(KEY.to_owned()));
    OpenAiCompatible::new(options).unwrap()
}

fn tool(name: &str) -> Value {
    json!({ "type": "function",
            "function": { "name": name, "description": "A tool.", "parameters": { "type": "object" } } })
}

/// Ask `model` once, gathering what it streamed: `None` for the opening, then each text.
fn ask(
    model: &dyn Model,
    tools: &[Value],
    required: bool,
    messages: &[Value],
) -> (
    Result<desk_brain_local::Answer, BrainFailure>,
    Vec<Option<String>>,
) {
    let mut pieces = Vec::new();
    let answer = model.chat(tools, required, messages, &mut |piece| match piece {
        Piece::Opened => pieces.push(None),
        Piece::Text(text) => pieces.push(Some(text.to_owned())),
    });
    (answer, pieces)
}

fn hello() -> Vec<Value> {
    vec![json!({ "role": "user", "content": "Hello" })]
}

fn object(value: Value) -> Map<String, Value> {
    value.as_object().unwrap().clone()
}

#[test]
fn streams_text_and_a_tool_call_split_over_chunks() {
    let server = FakeOpenAi::start(
        listed("lab-model", json!({})),
        vec![Answer::Events(vec![
            text("Let me "),
            text("look."),
            call(0, Some("c-1"), Some("desk-run"), "{\"comm"),
            call(0, None, None, "and\":\"files.newest\"}"),
            call(1, Some("c-2"), Some("desk-tools"), ""),
            finish("tool_calls"),
        ])],
    );
    let (answer, pieces) = ask(&model(&server.url), &[tool("desk-run")], false, &hello());
    let answer = answer.unwrap();
    assert_eq!(
        pieces,
        [None, Some("Let me ".to_owned()), Some("look.".to_owned())]
    );
    assert_eq!(answer.text, "Let me look.");
    assert_eq!(
        answer.calls,
        [
            Call {
                name: "desk-run".to_owned(),
                arguments: object(json!({ "command": "files.newest" })),
            },
            Call {
                name: "desk-tools".to_owned(),
                arguments: Map::new(),
            },
        ]
    );
    assert_eq!(answer.stop, StopReason::ToolCall);

    let length = FakeOpenAi::start(
        listed("lab-model", json!({})),
        vec![
            Answer::Events(vec![text("Long"), finish("length")]),
            Answer::Whole(json!({ "choices": [{ "index": 0, "finish_reason": "stop",
                "message": { "role": "assistant", "content": "Whole answer." } }] })),
        ],
    );
    let answer = ask(&model(&length.url), &[], false, &hello()).0.unwrap();
    assert_eq!(answer.stop, StopReason::MaxTokens);
    let (answer, pieces) = ask(&model(&length.url), &[], false, &hello());
    assert_eq!(answer.unwrap().text, "Whole answer.");
    assert_eq!(pieces, [None, Some("Whole answer.".to_owned())]);
}

#[test]
fn only_a_server_that_takes_it_is_asked_to_keep_what_it_read() {
    let messages = [
        json!({ "role": "system", "content": "Your tools." }),
        json!({ "role": "user", "content": "창을 정리해 줘" }),
    ];
    let answers = || vec![Answer::Events(vec![text("ok"), finish("stop")])];
    let plain = FakeOpenAi::start(listed("lab-model", json!({})), answers());
    ask(&model(&plain.url), &[tool("look")], false, &messages)
        .0
        .unwrap();
    assert!(!plain.chats()[0].body.to_string().contains("cache_control"));

    let keeping = FakeOpenAi::start(listed("lab-model", json!({})), answers());
    let options = OpenAiOptions::new(&keeping.url, "lab-model").with_cache(true);
    let model = OpenAiCompatible::new(options).unwrap();
    ask(&model, &[tool("look")], false, &messages).0.unwrap();
    let body = &keeping.chats()[0].body;
    let kept = json!({ "type": "ephemeral" });
    assert_eq!(body["cache_control"], kept);
    for at in 0..2 {
        assert_eq!(body["messages"][at]["content"][0]["cache_control"], kept);
    }
    assert_eq!(body["tools"], json!([tool("look")]));
}

#[test]
fn the_conversation_goes_out_in_openai_form() {
    let server = FakeOpenAi::start(
        listed("lab-model", json!({})),
        vec![
            Answer::Events(vec![text("ok"), finish("stop")]),
            Answer::Events(vec![text("ok"), finish("stop")]),
        ],
    );
    let messages = vec![
        json!({ "role": "system", "content": "Background." }),
        json!({ "role": "user", "content": "Open it" }),
        json!({ "role": "assistant", "content": "", "tool_calls": [
            { "function": { "name": "desk-run", "arguments": { "command": "a" } } },
            { "function": { "name": "desk-tools", "arguments": {} } },
        ] }),
        json!({ "role": "tool", "tool_name": "desk-run", "content": "done" }),
        json!({ "role": "tool", "tool_name": "desk-tools", "content": "list" }),
        json!({ "role": "user", "content": "Thanks", "images": ["iVBORw0KGgo="] }),
    ];
    let tools = [tool("desk-run")];
    ask(&model(&server.url), &tools, true, &messages).0.unwrap();
    let body = &server.chats()[0].body;
    assert_eq!(body["model"], "lab-model");
    assert_eq!(body["stream"], true);
    assert_eq!(body["tool_choice"], "required");
    assert_eq!(body["tools"], json!(tools));
    let sent = body["messages"].as_array().unwrap();
    assert_eq!(
        sent[0],
        json!({ "role": "system", "content": "Background." })
    );
    assert_eq!(sent[1], json!({ "role": "user", "content": "Open it" }));
    let calls = sent[2]["tool_calls"].as_array().unwrap();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0]["type"], "function");
    assert_eq!(calls[0]["function"]["name"], "desk-run");
    let arguments: Value =
        serde_json::from_str(calls[0]["function"]["arguments"].as_str().unwrap()).unwrap();
    assert_eq!(arguments, json!({ "command": "a" }));
    assert_ne!(calls[0]["id"], calls[1]["id"]);
    assert_eq!(sent[3]["role"], "tool");
    assert_eq!(sent[3]["tool_call_id"], calls[0]["id"]);
    assert_eq!(sent[3]["content"], "done");
    assert_eq!(sent[4]["tool_call_id"], calls[1]["id"]);
    // A model that does not read pictures gets the words only.
    assert_eq!(sent[5], json!({ "role": "user", "content": "Thanks" }));

    let seeing = OpenAiOptions::new(&server.url, "lab-model").with_images(true);
    let seeing = OpenAiCompatible::new(seeing).unwrap();
    assert!(seeing.images());
    ask(&seeing, &[], false, &messages[5..]).0.unwrap();
    let body = &server.chats()[1].body;
    assert!(body.get("tool_choice").is_none(), "{body}");
    assert!(body.get("tools").is_none(), "{body}");
    assert_eq!(
        body["messages"][0]["content"],
        json!([
            { "type": "text", "text": "Thanks" },
            { "type": "image_url", "image_url": { "url": "data:image/png;base64,iVBORw0KGgo=" } },
        ])
    );
}

#[test]
fn the_key_goes_as_a_bearer_and_never_into_a_failure() {
    let refusal = json!({ "error": { "message": format!("Incorrect API key provided: {}", &KEY[..12]),
                                    "type": "invalid_request_error" } });
    let server = FakeOpenAi::start(
        listed("lab-model", json!({})),
        vec![
            Answer::Events(vec![text("hi"), finish("stop")]),
            Answer::Error(401, refusal.to_string()),
        ],
    );
    let model = keyed(&server.url);
    ask(&model, &[], false, &hello()).0.unwrap();
    assert_eq!(
        server.chats()[0].authorization.as_deref(),
        Some(format!("Bearer {KEY}").as_str())
    );
    match ask(&model, &[], false, &hello()).0 {
        Err(BrainFailure::Unreachable(why)) => {
            assert!(!why.contains("sk-"), "{why}");
            assert!(!why.contains("test-key"), "{why}");
            assert!(why.contains("401"), "{why}");
        }
        other => panic!("expected Unreachable, got {other:?}"),
    }
    assert!(!model.address().contains("sk-"));

    let open_server = FakeOpenAi::start(
        listed("lab-model", json!({})),
        vec![Answer::Events(vec![text("hi"), finish("stop")])],
    );
    ask(&self::model(&open_server.url), &[], false, &hello())
        .0
        .unwrap();
    assert_eq!(open_server.chats()[0].authorization, None);
}

#[test]
fn what_this_server_cannot_answer_goes_to_the_next_brain() {
    let refusals = [
        (
            404,
            r#"{"error":{"message":"model 'lab-model' not found"}}"#,
        ),
        (401, r#"{"error":{"message":"no key"}}"#),
        (403, r#"{"error":{"message":"forbidden"}}"#),
        (429, r#"{"error":{"message":"rate limit reached"}}"#),
        (500, "upstream failed"),
        (
            400,
            r#"{"error":{"message":"this model does not support tools"}}"#,
        ),
    ];
    for (status, body) in refusals {
        let server = FakeOpenAi::start(
            listed("lab-model", json!({})),
            vec![Answer::Error(status, body.to_owned())],
        );
        let (answer, pieces) = ask(&model(&server.url), &[tool("desk-run")], false, &hello());
        assert!(
            matches!(answer, Err(BrainFailure::Unreachable(_))),
            "{status}: {answer:?}"
        );
        assert!(
            pieces.is_empty(),
            "nothing reaches the turn before it is accepted"
        );
    }
    let cut = FakeOpenAi::start(
        listed("lab-model", json!({})),
        vec![Answer::Cut(vec![text("Half")])],
    );
    let answer = ask(&model(&cut.url), &[], false, &hello()).0;
    assert!(
        matches!(answer, Err(BrainFailure::Unreachable(_))),
        "{answer:?}"
    );

    let nowhere = model(&format!("{}/v1", closed_url()));
    assert!(matches!(
        nowhere.reachable(),
        Err(BrainFailure::Unreachable(_))
    ));
    assert!(matches!(
        ask(&nowhere, &[], false, &hello()).0,
        Err(BrainFailure::Unreachable(_))
    ));
    let listing = FakeOpenAi::listing_fails(401, r#"{"error":{"message":"no key"}}"#, vec![]);
    assert!(matches!(
        model(&listing.url).reachable(),
        Err(BrainFailure::Unreachable(_))
    ));
    let fine = FakeOpenAi::start(listed("lab-model", json!({})), vec![]);
    model(&fine.url).reachable().unwrap();
    assert_eq!(fine.seen()[0].path, "/v1/models");
}

#[test]
fn the_window_is_the_set_one_else_the_listed_one() {
    let listing = FakeOpenAi::start(
        listed("lab-model", json!({ "context_length": 32768 })),
        vec![],
    );
    assert_eq!(model(&listing.url).window(), Some(32768));
    let set = OpenAiOptions::new(&listing.url, "lab-model").with_window(8192);
    assert_eq!(OpenAiCompatible::new(set).unwrap().window(), Some(8192));

    let lm_studio = FakeOpenAi::start(
        listed("lab-model", json!({ "max_context_length": 4096 })),
        vec![],
    );
    assert_eq!(model(&lm_studio.url).window(), Some(4096));
    let silent = FakeOpenAi::start(listed("lab-model", json!({})), vec![]);
    assert_eq!(model(&silent.url).window(), None);
    let other = FakeOpenAi::start(
        listed("another-model", json!({ "context_length": 1024 })),
        vec![],
    );
    assert_eq!(model(&other.url).window(), None);
}

#[test]
fn check_says_it_answers_lists_models_and_calls_a_tool() {
    let server = FakeOpenAi::start(
        listed("lab-model", json!({ "context_length": 16384 })),
        vec![
            Answer::Events(vec![
                call(0, Some("c-1"), Some("desk_check"), "{\"ok\":true}"),
                finish("tool_calls"),
            ]),
            Answer::Events(vec![text("I cannot call tools."), finish("stop")]),
        ],
    );
    let checked = keyed(&server.url).check();
    assert!(checked.ok, "{checked:?}");
    assert_eq!(checked.models, ["lab-model"]);
    assert!(checked.listed);
    assert_eq!(checked.tools, Some(true));
    assert_eq!(checked.window, Some(16384));
    assert_eq!(checked.error, None);
    let probe = &server.chats()[0].body;
    assert_eq!(probe["tool_choice"], "required");
    assert_eq!(probe["tools"][0]["function"]["name"], "desk_check");

    let words = keyed(&server.url).check();
    assert!(words.ok);
    assert_eq!(words.tools, Some(false));

    let refused = FakeOpenAi::listing_fails(401, r#"{"error":{"message":"bad key"}}"#, vec![]);
    let checked = keyed(&refused.url).check();
    assert!(!checked.ok);
    assert_eq!(checked.tools, None);
    let why = checked.error.unwrap();
    assert!(why.contains("401") && !why.contains("sk-"), "{why}");

    let nowhere = model(&format!("{}/v1", closed_url())).check();
    assert!(!nowhere.ok);
    assert!(nowhere.error.is_some());
}

#[test]
fn a_local_brain_on_an_openai_server_runs_a_turn_with_a_tool() {
    let server = FakeOpenAi::start(
        listed("lab-model", json!({})),
        vec![
            Answer::Events(vec![
                text("Checking. "),
                call(0, Some("c-1"), Some("echo"), "{\"text\":\"a\"}"),
                finish("tool_calls"),
            ]),
            Answer::Events(vec![text("Done."), finish("stop")]),
        ],
    );
    let folder = Folder::new();
    let brain =
        LocalBrain::with_model(folder.path(), "lab-model", Box::new(keyed(&server.url))).unwrap();
    let (session, lease) = open(&brain, "desk-a");
    let (result, events) = turn(&brain, &session, &lease, "check");
    result.unwrap();
    assert_eq!(
        kinds(&events),
        ["turn.started", "text.delta", "tool.call", "turn.completed"]
    );
    assert_eq!(events[2]["call"]["name"], "echo");
    assert_eq!(events[2]["call"]["arguments"], json!({ "text": "a" }));
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    let call_id = events[2]["call"]["callId"].as_str().unwrap().to_owned();

    let (result, events) = submit(&brain, &session, &turn_id, &lease, &call_id, json!("a"));
    result.unwrap();
    assert_eq!(kinds(&events), ["text.delta", "turn.completed"]);
    assert_eq!(events[1]["stopReason"], "end_turn");

    let sent = server.chats()[1].body["messages"].clone();
    let sent = sent.as_array().unwrap();
    assert_eq!(sent[0], json!({ "role": "user", "content": "check" }));
    assert_eq!(sent[1]["role"], "assistant");
    assert_eq!(sent[1]["content"], "Checking. ");
    assert_eq!(sent[2]["role"], "tool");
    assert_eq!(sent[2]["tool_call_id"], sent[1]["tool_calls"][0]["id"]);
    assert_eq!(sent[2]["content"], "a");
    assert_eq!(brain.base_url(), server.url);
}
