//! A line begins (ADR 0982): a HEAD to the decision relay leaves a connection open for the question
//! that follows. It names nobody, whatever answers it will do, and one that finds the other end of a
//! kept connection gone leaves that one, so the question is not the call that finds out.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use desk_intent::{Catalogue, Decide, Decision, DecisionRequest, There, questions};
use desk_platform::{DECISION_WAIT, Platform, Tokens};
use serde_json::json;

const QUESTION: &str = "POST /api/v1/ai/desk/decisions HTTP/1.1";
const BEGINS: &str = "HEAD /api/v1/ai/desk/decisions HTTP/1.1";

struct Account;

impl Tokens for Account {
    fn token(&self) -> Option<String> {
        Some("test-account".into())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

/// How the relay behaves on its connections.
#[derive(Clone, Copy)]
enum Relay {
    /// It keeps them and answers a HEAD with this status.
    Keeps(&'static str),
    /// It closes each one after its first answer, without a word before.
    Closes,
    /// Its first connection hears nothing after the first answer, and does not say so.
    Lost,
}

/// A relay on this machine: what it was asked, head and all, and how many connections it took.
struct Server {
    platform: Platform,
    heads: Arc<Mutex<Vec<String>>>,
    opened: Arc<AtomicUsize>,
}

impl Server {
    fn start(relay: Relay) -> Self {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", socket.local_addr().unwrap());
        let (opened, heads) = (Arc::new(AtomicUsize::new(0)), Arc::default());
        let (count, kept) = (Arc::clone(&opened), Arc::clone(&heads));
        thread::spawn(move || {
            for stream in socket.incoming().flatten() {
                let first = count.fetch_add(1, Ordering::SeqCst) == 0;
                let kept = Arc::clone(&kept);
                thread::spawn(move || answer(stream, relay, first, &kept));
            }
        });
        let platform = Platform::new(&base, Arc::new(Account)).unwrap();
        Self {
            platform,
            heads,
            opened,
        }
    }

    fn opened(&self) -> usize {
        self.opened.load(Ordering::SeqCst)
    }

    /// The first line of each request so far.
    fn asked(&self) -> Vec<String> {
        let heads = self.heads.lock().unwrap();
        heads
            .iter()
            .map(|h| h.lines().next().unwrap().to_owned())
            .collect()
    }
}

/// Answer the requests that come on `stream`, as `relay` does on its `first` connection or a later one.
fn answer(mut stream: TcpStream, relay: Relay, first: bool, heads: &Mutex<Vec<String>>) {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    for nth in 0.. {
        let (mut head, mut line, mut length) = (String::new(), String::new(), 0);
        while line != "\r\n" {
            line.clear();
            if reader.read_line(&mut line).unwrap_or(0) == 0 {
                return;
            }
            if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                length = value.trim().parse().unwrap();
            }
            head.push_str(&line);
        }
        reader.read_exact(&mut vec![0; length]).unwrap();
        if first && nth > 0 && matches!(relay, Relay::Lost) {
            // Nobody is there: the request is read by nothing and answered by nothing.
            thread::sleep(Duration::from_secs(5));
            return;
        }
        let begins = head.starts_with("HEAD ");
        heads.lock().unwrap().push(head);
        let data = json!({ "decided": false, "reason": "off", "ms": 0 });
        let reply = json!({ "success": true, "data": data }).to_string();
        let status = match relay {
            Relay::Keeps(status) if begins => status,
            _ => "200 OK",
        };
        // The answer to a HEAD says how long its body would be, and has none.
        let body = if begins { "" } else { &reply };
        let head = format!(
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\n\r\n",
            reply.len()
        );
        stream
            .write_all(format!("{head}{body}").as_bytes())
            .unwrap();
        if matches!(relay, Relay::Closes) {
            return;
        }
    }
}

fn question() -> DecisionRequest {
    questions(&Catalogue::builtin(), "크롬 켜 줘", &There::default())
}

/// Ask the question within what the desk waits for an answer.
fn decided(platform: &Platform) -> bool {
    let answer = platform.decide_within(&question(), DECISION_WAIT);
    matches!(answer, Ok(Decision::Undecided(_)))
}

#[test]
fn the_question_goes_on_the_connection_that_was_opened_as_the_line_began() {
    // endue AI answers the path's POST alone, so a HEAD is refused one way or another.
    for status in [
        "405 Method Not Allowed",
        "404 Not Found",
        "401 Unauthorized",
        "200 OK",
    ] {
        let server = Server::start(Relay::Keeps(status));
        server.platform.ready();
        assert!(decided(&server.platform), "{status}");
        server.platform.ready();
        assert!(decided(&server.platform), "{status}");
        assert_eq!(server.asked(), [BEGINS, QUESTION, BEGINS, QUESTION]);
        assert_eq!(server.opened(), 1, "{status}");
    }
}

#[test]
fn it_says_nothing_of_the_person_or_the_line() {
    let server = Server::start(Relay::Keeps("405 Method Not Allowed"));
    server.platform.ready();
    let heads = server.heads.lock().unwrap().clone();
    let names: Vec<String> = heads[0]
        .lines()
        .skip(1)
        .filter_map(|line| Some(line.split_once(':')?.0.to_ascii_lowercase()))
        .collect();
    for name in &names {
        let plain = ["accept", "accept-encoding", "host", "user-agent"].contains(&name.as_str());
        assert!(plain, "{name}: {}", heads[0]);
    }
    assert!(!heads[0].contains("test-account"), "{}", heads[0]);
}

#[test]
fn a_connection_the_other_end_closed_is_not_the_questions_to_find() {
    let server = Server::start(Relay::Closes);
    server.platform.ready();
    thread::sleep(Duration::from_millis(50));
    server.platform.ready();
    thread::sleep(Duration::from_millis(50));
    assert!(decided(&server.platform));
    assert_eq!(server.asked(), [BEGINS, BEGINS, QUESTION]);
}

#[test]
fn a_connection_lost_without_a_word_is_left_by_the_line_and_not_by_its_question() {
    let server = Server::start(Relay::Lost);
    assert!(decided(&server.platform));
    // The computer slept, the network changed: the next line begins on what is no longer there.
    let platform = server.platform.with_timeout(Duration::from_millis(400));
    let began = Instant::now();
    platform.ready();
    assert!(
        began.elapsed() < Duration::from_secs(2),
        "{:?}",
        began.elapsed()
    );
    assert!(decided(&platform));
    assert_eq!(server.opened.load(Ordering::SeqCst), 2);
    // A question that comes with no word before it is lost with the connection.
    let alone = Server::start(Relay::Lost);
    assert!(decided(&alone.platform));
    assert!(!decided(&alone.platform));
}

#[test]
fn a_question_asked_before_it_was_answered_does_not_wait_for_it() {
    // The first connection answers one request and then nothing: the HEAD hangs on it.
    let server = Arc::new(Server::start(Relay::Lost));
    assert!(decided(&server.platform));
    let behind = Arc::clone(&server);
    let begun = thread::spawn(move || behind.platform.ready());
    thread::sleep(Duration::from_millis(100));
    assert!(decided(&server.platform));
    assert_eq!(server.opened(), 2);
    drop(begun);
}

#[test]
fn an_endue_ai_out_of_reach_is_no_error() {
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", socket.local_addr().unwrap());
    drop(socket);
    let platform = Platform::new(&base, Arc::new(Account)).unwrap();
    platform.ready();
    assert!(!decided(&platform));
}
