//! A request whose connection closed before any answer came (ADR 0981): how a kept connection ends.
//! It is asked once more, on a new one.

#[path = "support/openai.rs"]
mod fake;

use desk_brain::BrainFailure;
use desk_brain_local::{Model, OpenAiCompatible, OpenAiOptions};
use fake::{Answer, FakeOpenAi, finish, listed, text};
use serde_json::json;

fn server(answers: Vec<Answer>) -> FakeOpenAi {
    FakeOpenAi::start(listed("lab-model", json!({})), answers)
}

/// Ask the model behind `server` once, with a key.
fn ask(server: &FakeOpenAi) -> Result<String, BrainFailure> {
    let options = OpenAiOptions::new(&server.url, "lab-model").with_key(|| Some("k-1".to_owned()));
    let model = OpenAiCompatible::new(options).unwrap();
    let hello = [json!({ "role": "user", "content": "안녕" })];
    let answer = model.chat(&[], false, &hello, &mut |_| ())?;
    Ok(answer.text)
}

fn whole() -> Answer {
    Answer::Events(vec![text("hi"), finish("stop")])
}

#[test]
fn a_request_without_any_answer_is_asked_once_more_as_it_was() {
    let closed = server(vec![Answer::Gone, whole()]);
    assert_eq!(ask(&closed).unwrap(), "hi");
    let chats = closed.chats();
    assert_eq!(chats.len(), 2);
    assert_eq!(chats[0].body, chats[1].body);
    assert_eq!(chats[0].authorization, chats[1].authorization);
}

#[test]
fn it_is_not_asked_a_third_time() {
    let gone = server(vec![Answer::Gone, Answer::Gone, whole()]);
    let failed = ask(&gone).unwrap_err();
    assert!(matches!(failed, BrainFailure::Unreachable(_)), "{failed:?}");
    assert_eq!(gone.chats().len(), 2);
}

#[test]
fn an_answer_that_began_or_a_refusal_is_not_asked_for_again() {
    // Its words are said already.
    let cut = server(vec![Answer::Cut(vec![text("Half")]), whole()]);
    assert!(ask(&cut).is_err());
    assert_eq!(cut.chats().len(), 1);
    let refused = server(vec![Answer::Error(503, "busy".to_owned()), whole()]);
    assert!(ask(&refused).is_err());
    assert_eq!(refused.chats().len(), 1);
}
