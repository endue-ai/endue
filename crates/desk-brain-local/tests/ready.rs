//! A line for a brain begins (ADR 0982): one that is asked over a network lists its models, at most
//! once a minute, so that the list is there and its connection open by the time the line is. Nothing
//! is asked while nobody is signed in, or of a model on this computer, and a server that is gone or
//! refuses the list leaves the line as it was.

#[path = "support/openai.rs"]
mod fake;
mod support;

use desk_brain::Brain;
use desk_brain_local::{ENDUE_MODEL_API, EndueModel, LocalBrain, OpenAiCompatible, OpenAiOptions};
use fake::{Answer, FakeOpenAi, finish, listed, text};
use serde_json::{Value, json};
use support::{FakeOllama, Folder, closed_url, open, turn};

const MODEL: &str = "anthropic/claude-sonnet-5.5";
const LIST: &str = "GET /models";
const CHAT: &str = "POST /chat/completions";

fn list() -> Value {
    listed(MODEL, json!({ "context_length": 200_000 }))
}

fn said() -> Vec<Answer> {
    vec![Answer::Events(vec![text("안녕하세요"), finish("stop")])]
}

/// Eris's brain on endue AI's models at `url`, signed in or not.
fn endue(folder: &Folder, url: &str, signed_in: bool) -> LocalBrain {
    let base = url.trim_end_matches("/v1");
    let model = EndueModel::new(base, MODEL, move || signed_in.then(|| "a-token".to_owned()));
    LocalBrain::with_model(folder.path(), MODEL, Box::new(model)).unwrap()
}

/// Say a line to `brain`: whether it was answered.
fn say(brain: &LocalBrain) -> bool {
    let (session, lease) = open(brain, "desk-a");
    turn(brain, &session, &lease, "안녕?").0.is_ok()
}

/// What `server` was asked, in order.
fn asked(server: &FakeOpenAi) -> Vec<String> {
    let short = |path: &str| path.replace(ENDUE_MODEL_API, "").replace("/v1", "");
    let seen = server.seen();
    seen.iter()
        .map(|s| format!("{} {}", s.method, short(&s.path)))
        .collect()
}

#[test]
fn lines_that_begin_have_the_models_listed_once_a_minute_before_any_is_asked() {
    let server = FakeOpenAi::start(list(), said());
    let folder = Folder::new();
    let brain = endue(&folder, &server.url, true);
    for _ in 0..5 {
        brain.ready();
    }
    assert_eq!(asked(&server), [LIST]);
    let named = server.seen()[0].authorization.clone();
    assert_eq!(named.as_deref(), Some("Bearer a-token"));
    // The line itself finds the list there.
    assert!(say(&brain));
    brain.ready();
    assert_eq!(asked(&server), [LIST, CHAT]);
}

#[test]
fn nobody_signed_in_asks_nothing() {
    let server = FakeOpenAi::start(list(), said());
    let folder = Folder::new();
    let brain = endue(&folder, &server.url, false);
    brain.ready();
    assert!(!say(&brain));
    assert_eq!(asked(&server), [""; 0]);
}

#[test]
fn a_list_that_is_refused_or_a_server_that_is_gone_leaves_the_line_as_it_was() {
    let refusing = FakeOpenAi::listing_fails(503, "busy", said());
    let folder = Folder::new();
    let brain = endue(&folder, &refusing.url, true);
    brain.ready();
    assert!(say(&brain));
    // The line does not ask for what was refused a moment ago; the next one that begins does.
    assert_eq!(asked(&refusing), [LIST, CHAT]);
    brain.ready();
    assert_eq!(asked(&refusing), [LIST, CHAT, LIST]);
    let folder = Folder::new();
    let gone = endue(&folder, &closed_url(), true);
    gone.ready();
    assert!(!say(&gone));
}

#[test]
fn a_server_of_the_persons_own_is_readied_too_and_a_model_on_this_computer_is_not() {
    let server = FakeOpenAi::start(list(), said());
    let folder = Folder::new();
    let model = OpenAiCompatible::new(OpenAiOptions::new(&server.url, MODEL)).unwrap();
    let brain = LocalBrain::with_model(folder.path(), MODEL, Box::new(model)).unwrap();
    brain.ready();
    assert_eq!(asked(&server), [LIST]);
    assert!(say(&brain));
    let ollama = FakeOllama::start(Vec::new());
    let folder = Folder::new();
    support::brain(&ollama.url, &folder).ready();
    assert!(ollama.requests().is_empty());
}
