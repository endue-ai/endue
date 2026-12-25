//! The decision relay (ADR 0462) against a server on this machine: the body the contract asks for,
//! both answers read, and a slow relay given up on at the deadline.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use desk_intent::{Catalogue, Decide, Decision, There, UNSERVED, questions};
use desk_platform::{DECISION_HOLD, DECISION_WAIT, Platform, Tokens};
use serde_json::{Value, json};

struct Account;

impl Tokens for Account {
    fn token(&self) -> Option<String> {
        Some("test-account".into())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

/// Serve one request after `delay` with `reply`; give back what was asked (line, body).
fn serve(reply: Value, delay: Duration, call: impl FnOnce(&Platform)) -> (String, Value) {
    serve_as("200 OK", reply, delay, call)
}

/// As `serve`, answering with `status`.
fn serve_as(
    status: &str,
    reply: Value,
    delay: Duration,
    call: impl FnOnce(&Platform),
) -> (String, Value) {
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", socket.local_addr().unwrap());
    let platform = Platform::new(&base, Arc::new(Account)).unwrap();
    thread::scope(|scope| {
        let server = scope.spawn(move || {
            let (mut stream, _) = socket.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut first = String::new();
            reader.read_line(&mut first).unwrap();
            let mut length = 0;
            let mut line = String::new();
            loop {
                line.clear();
                reader.read_line(&mut line).unwrap();
                if line == "\r\n" || line.is_empty() {
                    break;
                }
                let (key, value) = line.trim().split_once(':').unwrap();
                if key.eq_ignore_ascii_case("content-length") {
                    length = value.trim().parse().unwrap();
                }
            }
            let mut bytes = vec![0; length];
            reader.read_exact(&mut bytes).unwrap();
            thread::sleep(delay);
            let reply = reply.to_string();
            let head = format!(
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                reply.len()
            );
            let _ = stream.write_all(format!("{head}{reply}").as_bytes());
            (first.trim().to_owned(), serde_json::from_slice(&bytes).unwrap())
        });
        call(&platform);
        server.join().unwrap()
    })
}

/// The contract's `DecisionRequest` as a validator.
fn request_schema() -> jsonschema::Validator {
    let spec = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../specs/platform/v0/decisions.openapi.yaml");
    let openapi: Value = yaml_serde::from_str(&std::fs::read_to_string(spec).unwrap()).unwrap();
    let defs = openapi["components"]["schemas"]
        .to_string()
        .replace("#/components/schemas/", "#/$defs/");
    let defs: Value = serde_json::from_str(&defs).unwrap();
    let schema = json!({ "$defs": defs, "$ref": "#/$defs/DecisionRequest" });
    jsonschema::validator_for(&schema).unwrap()
}

#[test]
fn a_decision_posts_the_questions_and_reads_the_answers() {
    let there = There {
        running: vec!["Safari".to_owned(), "Notes".to_owned()],
        ..There::default()
    };
    let request = questions(&Catalogue::builtin(), "put Safari on the left half", &there);
    let decided = json!({ "success": true, "data": {
        "decided": true,
        "answers": { "action": { "choice": "computer.place.left-half", "confidence": 0.93,
            "probabilities": { "computer.place.left-half": 0.95, "chat": 0.02 } } },
        "model": "provider/model-1",
        "ms": 212
    }});
    let mut answer = None;
    let (line, body) = serve(decided, Duration::ZERO, |platform| {
        answer = Some(platform.decide(&request).unwrap());
    });
    assert_eq!(line, "POST /api/v1/ai/desk/decisions HTTP/1.1");
    assert!(request_schema().is_valid(&body), "{body}");
    assert_eq!(body, serde_json::to_value(&request).unwrap());
    let Some(Decision::Decided(decided)) = answer else {
        panic!("decided")
    };
    assert_eq!(decided.model, "provider/model-1");
    assert_eq!(decided.answers["action"].confidence, Some(0.93));
    assert_eq!(decided.answers["action"].choice, "computer.place.left-half");
    assert_eq!(decided.ms, 212);
}

#[test]
fn an_undecided_answer_is_a_success() {
    let request = questions(&Catalogue::builtin(), "too loud", &There::default());
    let undecided =
        json!({ "success": true, "data": { "decided": false, "reason": "notice", "ms": 3 } });
    let mut answer = None;
    serve(undecided, Duration::ZERO, |platform| {
        answer = Some(platform.decide(&request).unwrap())
    });
    let Some(Decision::Undecided(undecided)) = answer else {
        panic!("undecided")
    };
    assert_eq!((undecided.reason.as_str(), undecided.ms), ("notice", 3));
}

#[test]
fn a_slow_relay_is_given_up_on_at_the_calls_wait() {
    let request = questions(&Catalogue::builtin(), "too loud", &There::default());
    let late =
        json!({ "success": true, "data": { "decided": false, "reason": "timeout", "ms": 0 } });
    let mut took = Duration::ZERO;
    let mut failed = None;
    serve(late, DECISION_WAIT * 3, |platform| {
        let start = Instant::now();
        failed = platform.decide_within(&request, DECISION_WAIT).err();
        took = start.elapsed();
    });
    let failed = failed.expect("no answer in time is an error");
    assert_eq!(failed.message, "endue AI did not answer within 600 ms");
    assert!(took < DECISION_WAIT * 2, "took {took:?}");
}

#[test]
fn a_call_runs_past_the_desks_wait_so_a_late_answer_lands() {
    // #1679: the desk stops waiting at DECISION_WAIT, the call goes on to DECISION_HOLD, and the
    // connection it opened is not dropped mid-answer.
    assert!(DECISION_HOLD >= DECISION_WAIT * 4, "{DECISION_HOLD:?}");
    let request = questions(&Catalogue::builtin(), "too loud", &There::default());
    let late =
        json!({ "success": true, "data": { "decided": false, "reason": "timeout", "ms": 900 } });
    let mut answer = None;
    serve(
        late,
        DECISION_WAIT + Duration::from_millis(300),
        |platform| {
            answer = Some(platform.decide(&request));
        },
    );
    assert!(
        matches!(answer, Some(Ok(Decision::Undecided(_)))),
        "{answer:?}"
    );
}

#[test]
fn eight_questions_and_a_context_meet_the_contract_and_a_ninth_does_not() {
    let mut request = questions(&Catalogue::builtin(), "did that work", &There::default());
    let yes_no = request.questions["action"].clone();
    for n in request.questions.len()..8 {
        request.questions.insert(format!("q{n}"), yes_no.clone());
    }
    request.context = Some("Ran system.volume.down; the volume is 30%.".to_owned());
    let undecided =
        json!({ "success": true, "data": { "decided": false, "reason": "timeout", "ms": 500 } });
    let (_, body) = serve(undecided, Duration::ZERO, |platform| {
        platform.decide(&request).unwrap();
    });
    assert_eq!(body["questions"].as_object().unwrap().len(), 8);
    assert_eq!(
        body["context"],
        "Ran system.volume.down; the volume is 30%."
    );
    assert!(request_schema().is_valid(&body), "{body}");
    let mut ninth = body.clone();
    ninth["questions"]["q9"] = ninth["questions"]["action"].clone();
    assert!(
        !request_schema().is_valid(&ninth),
        "a ninth question is over the cap"
    );
    let mut long = body;
    long["context"] = json!("x".repeat(2001));
    assert!(
        !request_schema().is_valid(&long),
        "a context over 2000 characters"
    );
}

#[test]
fn a_line_alone_sends_no_context() {
    let request = questions(&Catalogue::builtin(), "too loud", &There::default());
    let undecided =
        json!({ "success": true, "data": { "decided": false, "reason": "timeout", "ms": 0 } });
    let (_, body) = serve(undecided, Duration::ZERO, |platform| {
        platform.decide(&request).unwrap();
    });
    assert!(body.get("context").is_none(), "{body}");
}

#[test]
fn the_desk_waits_at_most_six_tenths_of_a_second() {
    assert_eq!(DECISION_WAIT, Duration::from_millis(600));
}

#[test]
fn an_endue_ai_without_the_relay_answers_unserved() {
    // A 404: this endue AI serves no decision relay yet (ADR 0462); the desk is told so, as an
    // undecided answer it can act on, not a failure.
    let request = questions(&Catalogue::builtin(), "too loud", &There::default());
    let missing = json!({ "success": false,
        "error": { "code": "NOT_FOUND", "message": "Not found" } });
    let mut answer = None;
    serve_as("404 Not Found", missing, Duration::ZERO, |platform| {
        answer = Some(Decide::decide(platform, &request));
    });
    let Some(Ok(Decision::Undecided(undecided))) = answer else {
        panic!("undecided: {answer:?}")
    };
    assert_eq!(undecided.reason, UNSERVED);
}

/// A relay that keeps its connections, and how many it took.
fn keeping() -> (Platform, Arc<AtomicUsize>) {
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", socket.local_addr().unwrap());
    let opened = Arc::new(AtomicUsize::new(0));
    let count = Arc::clone(&opened);
    thread::spawn(move || {
        for stream in socket.incoming().flatten() {
            count.fetch_add(1, Ordering::SeqCst);
            thread::spawn(move || answer_all(stream));
        }
    });
    let platform = Platform::new(&base, Arc::new(Account)).unwrap();
    (platform, opened)
}

/// Answer every request that comes on `stream` as undecided, until it closes.
fn answer_all(mut stream: TcpStream) {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let (mut line, mut length) = (String::new(), 0);
    loop {
        line.clear();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
            length = value.trim().parse().unwrap();
        }
        if line != "\r\n" {
            continue;
        }
        reader.read_exact(&mut vec![0; length]).unwrap();
        let data = json!({ "decided": false, "reason": "off", "ms": 0 });
        let reply = json!({ "success": true, "data": data }).to_string();
        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", reply.len());
        stream
            .write_all(format!("{head}{reply}").as_bytes())
            .unwrap();
    }
}

#[test]
fn questions_one_after_another_go_on_one_connection() {
    let (platform, opened) = keeping();
    let request = questions(&Catalogue::builtin(), "크롬 켜 줘", &There::default());
    for _ in 0..4 {
        platform.decide(&request).unwrap();
    }
    assert_eq!(opened.load(Ordering::SeqCst), 1);
}
