//! A conversation within its model's window (ADR 0487, ADR 0893): the session states the window, the
//! turn's oldest results give way to digests while the person's line and the newest result go whole,
//! and a long conversation's older turns are folded into a summary the model wrote after its turn.
//! How a turn goes on past its window, and a model that refuses what it states, is `long.rs`.

mod support;

use desk_brain::Brain;
use desk_brain_local::{DEFAULT_WINDOW, LocalBrain, LocalBrainOptions};
use serde_json::{Value, json};
use support::{FakeOllama, Folder, MODEL, Reply, calls, done, open, say, submit, turn};

fn opened(ollama: &FakeOllama, folder: &Folder, window: Option<u64>) -> LocalBrain {
    let tools = vec![json!({ "type": "function",
        "function": { "name": "read", "parameters": { "type": "object" } } })];
    let mut options = LocalBrainOptions::new(MODEL)
        .with_base_url(&ollama.url)
        .with_tools(tools);
    if let Some(tokens) = window {
        options = options.with_window(tokens);
    }
    LocalBrain::open(folder.path(), options).unwrap()
}

fn page(n: usize) -> String {
    format!("page {n}\n{}", format!("words of page {n}. ").repeat(200))
}

fn content(message: &Value) -> &str {
    message["content"].as_str().unwrap()
}

#[test]
fn a_session_states_its_window() {
    let ollama = FakeOllama::holding(vec![Reply::Stream(vec![say("hi"), done("stop")])], 4_096);
    let folder = Folder::new();
    let brain = opened(&ollama, &folder, None);
    let (session, _) = open(&brain, "desk-a");
    let shown = brain.get_session(&session).unwrap();
    assert_eq!(
        shown.capabilities.unwrap().window,
        Some(4_096),
        "the model's own is smaller"
    );

    let ollama = FakeOllama::holding(vec![Reply::Stream(vec![say("hi"), done("stop")])], 131_072);
    let other = Folder::new();
    let brain = opened(&ollama, &other, None);
    let (session, _) = open(&brain, "desk-a");
    let shown = brain.get_session(&session).unwrap();
    assert_eq!(
        shown.capabilities.unwrap().window,
        Some(DEFAULT_WINDOW),
        "num_ctx is smaller"
    );
}

#[test]
fn the_oldest_results_give_way_to_a_digest() {
    /// Holds three of the four pages.
    const WINDOW: u64 = 6_144;
    let ask =
        |n: usize| Reply::Stream(vec![calls(&[("read", json!({ "page": n }))]), done("stop")]);
    let ollama = FakeOllama::start(vec![
        ask(1),
        ask(2),
        ask(3),
        ask(4),
        Reply::Stream(vec![say("Read all four."), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = opened(&ollama, &folder, Some(WINDOW));
    let (session, lease) = open(&brain, "desk-a");

    let (result, mut events) = turn(&brain, &session, &lease, "read the four pages");
    result.unwrap();
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    for n in 1..=4 {
        let call = events.iter().find(|e| e["type"] == "tool.call").unwrap();
        let call_id = call["call"]["callId"].as_str().unwrap().to_owned();
        let (result, next) = submit(&brain, &session, &turn_id, &lease, &call_id, json!(page(n)));
        result.unwrap();
        events = next;
    }

    let requests = ollama.requests();
    let (_, last) = requests.last().unwrap();
    assert_eq!(last["options"]["num_ctx"], WINDOW);
    let messages = last["messages"].as_array().unwrap();
    let line = messages.iter().find(|m| m["role"] == "user").unwrap();
    assert_eq!(
        content(line),
        "read the four pages",
        "the person's line goes whole"
    );
    let results: Vec<&Value> = messages.iter().filter(|m| m["role"] == "tool").collect();
    assert_eq!(results.len(), 4);
    assert_eq!(content(results[3]), page(4), "the newest result goes whole");
    let first = content(results[0]);
    assert!(first.starts_with("(Shortened to keep this turn"), "{first}");
    assert!(
        first.contains("read with {\"page\":1} worked. It began:\npage 1\n"),
        "{first}"
    );
    assert!(
        first.ends_with("Call it again to read it in full."),
        "{first}"
    );
    let sent: usize = messages.iter().map(|m| m.to_string().len()).sum();
    assert!(
        sent as u64 <= WINDOW * 3 * 3 / 4,
        "within the send share: {sent}"
    );
}

/// What the model is asked with grows by what is new alone, but once in a while, when the looks it
/// no longer needs give way together (ADR 0898), window or not.
#[test]
fn looks_the_screen_moved_on_from_go_as_a_line() {
    let ask = |n: usize| Reply::Stream(vec![calls(&[("read", json!({ "n": n }))]), done("stop")]);
    let mut replies: Vec<Reply> = (1..=10).map(ask).collect();
    replies.push(Reply::Stream(vec![say("Tidy."), done("stop")]));
    let ollama = FakeOllama::start(replies);
    let folder = Folder::new();
    let brain = opened(&ollama, &folder, Some(131_072));
    let (session, lease) = open(&brain, "desk-a");
    let (result, mut events) = turn(&brain, &session, &lease, "tidy my mail");
    result.unwrap();
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    for n in 1..=10 {
        let call = events.iter().find(|e| e["type"] == "tool.call").unwrap();
        let call_id = call["call"]["callId"].as_str().unwrap().to_owned();
        let look = json!({ "about": format!("picture {n}: 메일"), "page": page(n) });
        let (result, next) = submit(&brain, &session, &turn_id, &lease, &call_id, look);
        result.unwrap();
        events = next;
    }

    // What each request sent, the desk's own lines with the conversation.
    let requests: Vec<Vec<Value>> = (ollama.requests().iter())
        .map(|(_, body)| body["messages"].as_array().unwrap().clone())
        .collect();
    let anew: Vec<usize> = (1..requests.len())
        .filter(|at| !requests[*at].starts_with(&requests[at - 1]))
        .collect();
    assert_eq!((requests.len(), anew), (11, vec![10]), "once in ten looks");
    let results: Vec<&str> = (requests[10].iter())
        .filter(|m| m["role"] == "tool")
        .map(content)
        .collect();
    assert_eq!(
        results[0],
        "(An earlier look; the screen has moved on since. Look again to act on it.) picture 1: 메일"
    );
    let lines = results
        .iter()
        .filter(|r| r.starts_with("(An earlier look"))
        .count();
    assert_eq!((lines, results.len()), (5, 10));
}

#[test]
fn older_turns_are_folded_into_a_summary() {
    // More than half of the window, less than what one request may fill.
    let long = "a long answer. ".repeat(900);
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![say(&long), done("stop")]),
        Reply::Stream(vec![say("Yes."), done("stop")]),
        Reply::Stream(vec![
            say("You asked about the moon; I told you at length."),
            done("stop"),
        ]),
        Reply::Stream(vec![say("Bright."), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = opened(&ollama, &folder, Some(8_192));
    let (session, lease) = open(&brain, "desk-a");

    turn(&brain, &session, &lease, "tell me about the moon")
        .0
        .unwrap();
    assert_eq!(brain.settle(&session), None);
    assert_eq!(
        ollama.requests().len(),
        1,
        "nothing before the first turn to fold"
    );
    turn(&brain, &session, &lease, "and the sun?").0.unwrap();
    assert_eq!(ollama.requests().len(), 2, "the turn does not wait for it");
    assert!(brain.settle(&session).is_some());
    let requests = ollama.requests();
    assert_eq!(requests.len(), 3, "the second turn, then the summary");
    let asked = requests[2].1["messages"].as_array().unwrap();
    assert!(content(asked.last().unwrap()).contains("summary of this conversation"));
    assert!(
        requests[2].1.get("tools").is_none(),
        "the summary is written without tools"
    );

    turn(&brain, &session, &lease, "and the stars?").0.unwrap();
    let requests = ollama.requests();
    let all = requests[3].1["messages"].as_array().unwrap();
    let sent: Vec<&Value> = all.iter().filter(|m| m["role"] != "system").collect();
    assert_eq!(sent.len(), 5, "{sent:?}");
    assert!(
        content(sent[0]).starts_with("(Earlier in this conversation, in a summary you wrote:)")
    );
    assert!(content(sent[0]).contains("the moon"));
    assert!(
        !sent.iter().any(|m| content(m) == long),
        "the older turn is folded"
    );
    assert_eq!(
        content(sent[2]),
        "and the sun?",
        "the last turn stays whole"
    );
    assert_eq!(content(sent[3]), "Yes.");
    assert_eq!(content(sent[4]), "and the stars?");
}
