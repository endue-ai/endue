//! What a server says of tokens on the wire (ADR 0893): how many an answer took, in the form each of
//! them gives it, and that a request was longer than its model holds.

#[path = "support/openai.rs"]
mod fake;
mod support;

use desk_brain::Brain;
use desk_brain_local::{LocalBrain, Model, OpenAiCompatible, OpenAiOptions, Used};
use fake::{Answer, FakeOpenAi, finish, listed, text};
use serde_json::{Value, json};
use support::{FakeOllama, Folder, Reply, brain, done, open, say, turn};

fn server(answers: Vec<Answer>) -> (FakeOpenAi, OpenAiCompatible) {
    let server = FakeOpenAi::start(listed("lab-model", json!({})), answers);
    let model = OpenAiCompatible::new(OpenAiOptions::new(&server.url, "lab-model")).unwrap();
    (server, model)
}

fn used(model: &OpenAiCompatible) -> Option<Used> {
    let hello = [json!({ "role": "user", "content": "Hello" })];
    model.chat(&[], false, &hello, &mut |_| {}).unwrap().used
}

#[test]
fn a_server_that_counts_is_believed() {
    let usage = |input: u64, output: u64| {
        json!({ "prompt_tokens": input, "completion_tokens": output,
        "total_tokens": input + output })
    };
    let last = |extra: Value| {
        let mut chunk = json!({ "choices": [] });
        chunk
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        Answer::Events(vec![text("Hi"), finish("stop"), chunk])
    };
    let (server, model) = server(vec![
        last(json!({ "usage": usage(120, 3) })),
        last(json!({ "x_groq": { "usage": usage(121, 4) } })),
        // None yet in every chunk but the last, as some servers send it.
        Answer::Events(vec![
            json!({ "choices": [{ "index": 0, "delta": { "content": "Hi" } }], "usage": null }),
            finish("stop"),
            json!({ "choices": [], "usage": usage(122, 5) }),
        ]),
        Answer::Whole(json!({ "usage": usage(123, 6), "choices": [{ "index": 0,
            "finish_reason": "stop", "message": { "role": "assistant", "content": "Hi" } }] })),
        Answer::Events(vec![text("Hi"), finish("stop")]),
    ]);
    let counted = |input, output| {
        Some(Used {
            input,
            output,
            cached: None,
        })
    };
    assert_eq!(used(&model), counted(120, 3));
    assert_eq!(used(&model), counted(121, 4));
    assert_eq!(used(&model), counted(122, 5));
    assert_eq!(used(&model), counted(123, 6));
    assert_eq!(used(&model), None, "this one does not say");
    // It is not asked to: a server may refuse an option it does not know.
    let asked = server.chats();
    assert!(
        asked
            .iter()
            .all(|chat| chat.body.get("stream_options").is_none())
    );
}

#[test]
fn what_came_from_the_providers_cache_is_told_apart() {
    let said = |details: Value| {
        let mut usage = json!({ "prompt_tokens": 31_204, "completion_tokens": 212 });
        if !details.is_null() {
            usage["prompt_tokens_details"] = details;
        }
        let last = json!({ "choices": [], "usage": usage });
        Answer::Events(vec![text("Hi"), finish("stop"), last])
    };
    let (_server, model) = server(vec![
        said(json!({ "cached_tokens": 29_880, "cache_write_tokens": 1_100 })),
        said(json!({ "cached_tokens": 0 })),
        said(json!({})),
        said(Value::Null),
    ]);
    let cached = [Some(29_880), Some(0), None, None];
    for cached in cached {
        let used = used(&model).unwrap();
        assert_eq!((used.input, used.output), (31_204, 212), "all it was sent");
        assert_eq!(used.cached, cached);
    }
}

#[test]
fn ollama_counts_the_prompt_and_the_answer() {
    let counted = json!({ "message": { "role": "assistant", "content": "" }, "done": true,
        "done_reason": "stop", "prompt_eval_count": 26, "eval_count": 290 });
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![say("Hello"), counted.to_string()]),
        Reply::Stream(vec![say("Hello"), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    let (_, events) = turn(&brain, &session, &lease, "hi");
    let last = events.last().unwrap();
    assert_eq!(last["usage"], json!({ "input": 26, "output": 290 }));
    // One that leaves the prompt out is no count of what was sent.
    let (_, events) = turn(&brain, &session, &lease, "hi");
    assert_eq!(events.last().unwrap()["usage"]["about"], true);
}

#[test]
fn a_server_that_refuses_a_long_conversation_gets_a_shorter_one() {
    let long = "a long answer. ".repeat(2_000);
    let too_long = json!({ "error": { "code": "context_length_exceeded", "message":
        "This model's maximum context length is 8192 tokens. However, your messages resulted in \
         9100 tokens. Please reduce the length of the messages." } });
    let (server, model) = server(vec![
        Answer::Events(vec![text(&long), finish("stop")]),
        Answer::Error(400, too_long.to_string()),
        Answer::Events(vec![text("You asked about the moon."), finish("stop")]),
        Answer::Events(vec![text("It is a star."), finish("stop")]),
        Answer::Events(vec![text("They are far."), finish("stop")]),
    ]);
    let folder = Folder::new();
    let brain = LocalBrain::with_model(folder.path(), "lab", Box::new(model)).unwrap();
    let (session, lease) = open(&brain, "desk-a");
    turn(&brain, &session, &lease, "the moon?").0.unwrap();
    let (answered, events) = turn(&brain, &session, &lease, "and the sun?");
    answered.unwrap();
    assert_eq!(support::text(&events), "It is a star.");
    let kinds = support::kinds(&events);
    assert_eq!(kinds, ["turn.started", "text.delta", "turn.completed"]);
    let window = |brain: &LocalBrain| {
        let session = brain.get_session(&session).unwrap();
        session.capabilities.unwrap().window
    };
    let known = window(&brain).unwrap();
    assert!((1_024..=8_192).contains(&known), "{known}");

    turn(&brain, &session, &lease, "and the stars?").0.unwrap();
    let chats = server.chats();
    assert_eq!(chats.len(), 5, "nothing was refused twice");
    let first = |n: usize| {
        let messages = chats[n].body["messages"].as_array().unwrap();
        messages[0]["content"].as_str().unwrap().to_owned()
    };
    assert!(first(2).contains("summary of this conversation"));
    for n in [3, 4] {
        assert!(
            first(n).ends_with("You asked about the moon."),
            "{}",
            first(n)
        );
        assert!(chats[n].body.to_string().len() < 8_192 * 3);
    }
}
