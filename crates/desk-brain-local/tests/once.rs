//! One question to a model of Ollama outside any conversation (ADR 1008): what it is sent, what counts
//! as an answer, and what is left of it when it is stopped.

mod support;

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::thread;
use std::time::{Duration, Instant};

use desk_brain_local::{Held, OllamaOnce, Unanswered, held};
use serde_json::{Value, json};
use support::{FakeOllama, MODEL, Reply, closed_url, done, say};

fn shape() -> Value {
    json!({ "type": "object", "properties": { "go": { "type": "string" } }, "required": ["go"] })
}

/// No model is in memory, then `replies` in order.
fn ollama(replies: Vec<Reply>) -> FakeOllama {
    in_memory(json!([]), replies)
}

/// The same, with `models` in memory already.
fn in_memory(models: Value, replies: Vec<Reply>) -> FakeOllama {
    let running = Reply::Error(200, json!({ "models": models }).to_string());
    FakeOllama::start([running].into_iter().chain(replies).collect())
}

fn once(ollama: &FakeOllama) -> OllamaOnce {
    OllamaOnce::new(&ollama.url, MODEL, Arc::default()).unwrap()
}

fn ask(once: &OllamaOnce) -> Result<Value, Unanswered> {
    once.ask("Answer as JSON.", "OLD: a\nNEW: b", &shape(), 160)
}

fn whole(text: &str) -> Reply {
    Reply::Stream(vec![say(text), done("stop")])
}

#[test]
fn a_question_goes_alone_with_its_shape_and_no_thinking() {
    let ollama = ollama(vec![Reply::Stream(vec![
        say("{\"go\":"),
        say("\"both\"}"),
        done("stop"),
    ])]);
    let model = once(&ollama);
    assert!(model.is_here());
    assert_eq!(ask(&model), Ok(json!({ "go": "both" })));
    let requests = ollama.requests();
    let (path, body) = &requests[1];
    assert_eq!(path, "/api/chat");
    assert_eq!(body["model"], MODEL);
    assert_eq!((&body["think"], &body["format"]), (&json!(false), &shape()));
    assert_eq!(
        body["messages"],
        json!([
            { "role": "system", "content": "Answer as JSON." },
            { "role": "user", "content": "OLD: a\nNEW: b" }
        ])
    );
    assert_eq!(
        body["options"],
        json!({ "num_ctx": 8_192, "num_predict": 160, "temperature": 0 })
    );
    assert!(body.get("tools").is_none());
}

#[test]
fn an_object_is_read_out_of_what_a_model_says_around_it() {
    for said in [
        "```json\n{\"go\": \"same\"}\n```",
        "Here it is: {\"go\": \"same\"}",
        "\n\n {\"go\": \"same\"} ",
    ] {
        let ollama = ollama(vec![whole(said)]);
        assert_eq!(ask(&once(&ollama)), Ok(json!({ "go": "same" })), "{said}");
    }
    for said in ["both", "", "}{", "{\"go\": ", "{go: both}", "하나만 남겨요"] {
        let ollama = ollama(vec![whole(said)]);
        let answer = ask(&once(&ollama));
        assert!(
            matches!(answer, Err(Unanswered::Unread(_))),
            "{said}: {answer:?}"
        );
    }
}

#[test]
fn an_answer_that_was_cut_is_none() {
    let long = Reply::Stream(vec![say("{\"go\":\"both\"}"), done("length")]);
    let answer = ask(&once(&ollama(vec![long])));
    assert!(matches!(answer, Err(Unanswered::Unread(_))), "{answer:?}");
    let cut = Reply::Cut(vec![say("{\"go\":\"both\"}")]);
    let answer = ask(&once(&ollama(vec![cut])));
    assert!(
        matches!(answer, Err(Unanswered::Unreachable(_))),
        "{answer:?}"
    );
}

#[test]
fn a_server_that_refuses_or_is_not_there_says_why() {
    let missing = json!({ "error": "model \"test-model\" not found" }).to_string();
    let ollama = ollama(vec![Reply::Error(404, missing)]);
    let Err(Unanswered::Unreachable(why)) = ask(&once(&ollama)) else {
        panic!("it is refused");
    };
    assert!(why.contains("not found"), "{why}");
    let nobody = OllamaOnce::new(&closed_url(), MODEL, Arc::default()).unwrap();
    assert!(matches!(ask(&nobody), Err(Unanswered::Unreachable(_))));
    assert!(OllamaOnce::new("https://ollama.example", MODEL, Arc::default()).is_err());
}

#[test]
fn a_model_that_was_in_memory_stays_as_it_is_there() {
    let theirs = json!([{ "name": format!("{MODEL}:latest"), "context_length": 65_536 }]);
    let ollama = in_memory(theirs, vec![whole("{\"go\":\"both\"}")]);
    let model = once(&ollama);
    ask(&model).unwrap();
    model.let_go();
    let requests = ollama.requests();
    assert_eq!(requests[1].1["options"]["num_ctx"], 65_536);
    assert_eq!(requests.len(), 2, "nothing takes it out of memory");
}

#[test]
fn a_model_the_questions_brought_in_goes_when_they_are_over() {
    let ollama = ollama(vec![whole("{\"go\":\"both\"}"), whole("")]);
    let model = once(&ollama);
    ask(&model).unwrap();
    model.let_go();
    let gone = ollama.requests().pop().unwrap().1;
    assert_eq!(
        (&gone["keep_alive"], &gone["messages"]),
        (&json!(0), &json!([]))
    );
}

/// An engine that keeps every question would fill the computer's memory with them.
#[test]
fn a_model_that_grows_is_loaded_again() {
    let takes = |size: u64| {
        let models = json!([{ "name": MODEL, "size": size, "context_length": 8_192 }]);
        Reply::Error(200, json!({ "models": models }).to_string())
    };
    let some = |n: usize| (0..n).map(|_| whole("{\"go\":\"both\"}"));
    let replies = some(1).chain([takes(4_000)]).chain(some(4));
    let replies = replies.chain([takes(6_000)]).chain(some(4));
    // It grew by more than half since the first question, so it goes, and begins anew.
    let replies = replies.chain([takes(6_001), whole("")]).chain(some(1));
    let replies = replies.chain([takes(5_000)]).chain(some(4));
    let ollama = ollama(replies.chain([takes(7_000)]).chain(some(1)).collect());
    let model = once(&ollama);
    for n in 0..15 {
        assert_eq!(ask(&model), Ok(json!({ "go": "both" })), "{n}");
    }
    let requests = ollama.requests();
    let goes = |(_, body): &&(String, Value)| body["keep_alive"] == 0;
    assert_eq!(requests.iter().filter(goes).count(), 1);
    let looks = requests.iter().filter(|(path, _)| path == "/api/ps");
    assert_eq!(looks.count(), 6);
}

#[test]
fn a_stop_ends_a_question_that_is_being_thought_about() {
    // A server that reads the question and says nothing until its client is gone.
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", server.local_addr().unwrap());
    let ((asked, is_asked), (left, has_left)) = (channel(), channel());
    thread::spawn(move || {
        for path in ["/api/ps", "/api/chat"] {
            let (mut client, _) = server.accept().unwrap();
            let mut bytes = [0; 4_096];
            let n = client.read(&mut bytes).unwrap();
            assert!(String::from_utf8_lossy(&bytes[..n]).contains(path));
            if path == "/api/ps" {
                let _ = client
                    .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 13\r\n\r\n{\"models\":[]}");
                continue;
            }
            let _ = asked.send(());
            while client.read(&mut bytes).is_ok_and(|n| n > 0) {}
            let _ = left.send(());
        }
    });
    let stop = Arc::new(AtomicBool::new(false));
    let model = OllamaOnce::new(&url, MODEL, Arc::clone(&stop)).unwrap();
    let asking = thread::spawn(move || (ask(&model), Instant::now()));
    is_asked.recv_timeout(Duration::from_secs(10)).unwrap();
    let since = Instant::now();
    stop.store(true, Ordering::SeqCst);
    let (answer, at) = asking.join().unwrap();
    assert_eq!(answer, Err(Unanswered::Stopped));
    assert!(at.duration_since(since) < Duration::from_secs(3));
    has_left
        .recv_timeout(Duration::from_secs(10))
        .expect("the server is told that nobody waits");
}

#[test]
fn a_server_lists_what_it_holds_with_its_digest() {
    let tags = json!({ "models": [
        { "name": "qwen:4b", "digest": "aa11" }, { "model": "gemma:e4b", "digest": "bb22" },
        { "name": "half" }
    ] });
    let ollama = FakeOllama::start(vec![Reply::Error(200, tags.to_string())]);
    let is = |name: &str, digest: &str| Held {
        name: name.to_owned(),
        digest: digest.to_owned(),
    };
    assert_eq!(
        held(&ollama.url).unwrap(),
        [is("qwen:4b", "aa11"), is("gemma:e4b", "bb22")]
    );
    assert!(held(&closed_url()).is_err());
}
