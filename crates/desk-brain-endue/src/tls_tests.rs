//! The kept connections, asked over plain http so a server here can stand for endue AI: how many
//! its requests open, and what becomes of one that ends.

use std::io::{BufRead, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::json;

use super::*;

/// What the server does with the connection a request came on.
#[derive(Clone, Copy)]
enum After {
    /// End the answer's body this long after `[DONE]`, and wait for the next request.
    Ends(Duration),
    /// The same at once, and close the connection.
    Closes,
    /// Answer the connection's first request, and close at the next without an answer.
    ClosesAtTheNext,
    /// Answer the connection's first request and never the next, as nobody does at the other end of
    /// a connection the network lost.
    NobodyIsThere,
}

fn connections() -> Connections {
    Connections::new(Duration::from_secs(5))
}

/// A server that answers each request with a streamed chat completion, on connections it keeps as
/// endue AI's does.
struct Server {
    endpoint: Endpoint,
    opened: Arc<AtomicUsize>,
    asked: Arc<AtomicUsize>,
}

impl Server {
    fn start(after: After) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1", listener.local_addr().unwrap());
        let (opened, asked) = (Arc::default(), Arc::default());
        let (open, ask) = (Arc::clone(&opened), Arc::clone(&asked));
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                AtomicUsize::fetch_add(&open, 1, Ordering::SeqCst);
                let ask = Arc::clone(&ask);
                thread::spawn(move || serve(&stream, after, &ask));
            }
        });
        Self {
            endpoint: Endpoint::parse(&url).unwrap(),
            opened,
            asked,
        }
    }

    fn opened(&self) -> usize {
        self.opened.load(Ordering::SeqCst)
    }

    /// Ask on `connections` and read the answer to its `[DONE]`.
    fn answers(&self, connections: &Connections) -> io::Result<()> {
        let mut events = self.ask(connections)?.events();
        while let Some(data) = events.next() {
            if data? == "[DONE]" {
                events.over();
                return Ok(());
            }
        }
        panic!("the answer was not whole");
    }

    fn ask(&self, connections: &Connections) -> io::Result<Response> {
        let body = json!({ "stream": true });
        connections.send(&self.endpoint, Some("t"), "POST", "/chat", Some(&body))
    }
}

fn serve(mut stream: &TcpStream, after: After, asked: &AtomicUsize) {
    let mut reader = BufReader::new(stream);
    for nth in 0.. {
        if !request(&mut reader) {
            return;
        }
        asked.fetch_add(1, Ordering::SeqCst);
        match after {
            After::ClosesAtTheNext if nth > 0 => {
                let _ = stream.shutdown(Shutdown::Both);
                return;
            }
            After::NobodyIsThere if nth > 0 => continue,
            _ => {}
        }
        let done = "data: {}\n\ndata: [DONE]\n\n";
        let head =
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked";
        let _ = write!(stream, "{head}\r\n\r\n{:x}\r\n{done}\r\n", done.len());
        if let After::Ends(late) = after {
            thread::sleep(late);
        }
        let _ = stream.write_all(b"0\r\n\r\n");
        if matches!(after, After::Closes) {
            let _ = stream.shutdown(Shutdown::Both);
            return;
        }
    }
}

/// Read one request; false once the connection is over.
fn request(reader: &mut impl BufRead) -> bool {
    let mut length = 0;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return false;
        }
        if line == "\r\n" {
            break;
        }
        if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
            length = value.trim().parse().unwrap();
        }
    }
    reader.read_exact(&mut vec![0; length]).is_ok()
}

/// Long enough for the rest of a body to be read here, and for a close to be seen.
fn a_moment() {
    thread::sleep(Duration::from_millis(100));
}

#[test]
fn a_turns_answers_come_on_one_connection() {
    let server = Server::start(After::Ends(Duration::ZERO));
    let kept = connections();
    for _ in 0..5 {
        server.answers(&kept).unwrap();
        a_moment();
    }
    assert_eq!(
        (server.asked.load(Ordering::SeqCst), server.opened()),
        (5, 1)
    );
}

#[test]
fn an_answer_read_whole_leaves_its_connection_for_the_request_that_follows() {
    // As the model list does, read when a line begins (ADR 0982).
    let server = Server::start(After::Ends(Duration::ZERO));
    let kept = connections();
    server.ask(&kept).unwrap().text().unwrap();
    server.answers(&kept).unwrap();
    assert_eq!(server.opened(), 1);
}

#[test]
fn nobody_waits_for_the_end_of_a_body_whose_answer_is_whole() {
    let late = Duration::from_millis(600);
    let server = Server::start(After::Ends(late));
    let kept = connections();
    let started = Instant::now();
    server.answers(&kept).unwrap();
    assert!(started.elapsed() < late / 2, "{:?}", started.elapsed());
    // The next request does not wait for it either: it opens its own.
    server.answers(&kept).unwrap();
    assert!(started.elapsed() < late, "{:?}", started.elapsed());
    assert_eq!(server.opened(), 2);
    thread::sleep(late + Duration::from_millis(200));
    server.answers(&kept).unwrap();
    assert_eq!(server.opened(), 2, "both were kept once their bodies ended");
}

#[test]
fn an_answer_the_person_cut_off_closes_its_connection() {
    let server = Server::start(After::Ends(Duration::ZERO));
    let kept = connections();
    let mut events = server.ask(&kept).unwrap().events();
    assert_eq!(events.next().unwrap().unwrap(), "{}");
    // Dropped before it was whole: the server is to stop, so nothing more is read.
    drop(events);
    a_moment();
    server.answers(&kept).unwrap();
    assert_eq!(server.opened(), 2);
}

#[test]
fn a_connection_the_server_closed_is_not_asked_on_again() {
    let server = Server::start(After::Closes);
    let kept = connections();
    for _ in 0..3 {
        server.answers(&kept).unwrap();
        a_moment();
    }
    assert_eq!(server.opened(), 3);
}

#[test]
fn a_request_whose_connection_closed_under_it_goes_on_a_new_one_when_asked_again() {
    let server = Server::start(After::ClosesAtTheNext);
    let kept = connections();
    server.answers(&kept).unwrap();
    a_moment();
    let failed = server.answers(&kept).unwrap_err();
    assert!(lost(&failed), "{failed:?}");
    server.answers(&kept).unwrap();
    assert_eq!(server.opened(), 2);
}

#[test]
fn a_request_nobody_answered_takes_the_other_connections_with_it() {
    let server = Server::start(After::NobodyIsThere);
    let kept = Connections::new(Duration::from_millis(300));
    server.answers(&kept).unwrap();
    a_moment();
    let failed = server.answers(&kept).unwrap_err();
    assert!(!lost(&failed), "it is not asked again unasked: {failed:?}");
    server.answers(&kept).unwrap();
    assert_eq!(server.opened(), 2);
}

#[test]
fn no_connection_is_kept_over_the_computers_sleep() {
    let server = Server::start(After::Ends(Duration::ZERO));
    let kept = connections();
    server.answers(&kept).unwrap();
    a_moment();
    let hour = Duration::from_secs(3600);
    if let Some(kept) = kept.lock().as_mut() {
        kept.last = kept.last.before_sleeping(hour);
    }
    server.answers(&kept).unwrap();
    assert_eq!(server.opened(), 2);
}

#[test]
fn a_connection_that_never_opened_is_not_one_that_was_lost() {
    let nobody = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1", nobody.local_addr().unwrap());
    drop(nobody);
    let endpoint = Endpoint::parse(&url).unwrap();
    let failed = connections().send(&endpoint, None, "GET", "/models", None);
    let failed = failed.err().unwrap();
    assert!(!lost(&failed), "{failed:?}");
}
