//! `fetch_kept` (ADR 0981): which connection a call goes on. The server is an in-process
//! `TcpListener` on 127.0.0.1 that keeps its connections and counts them; nothing here touches the
//! network.
#![cfg(feature = "net")]

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::Duration;

use desk_sys::net::{MAX_BODY_BYTES, MAX_QUIET, Request, fetch, fetch_kept};

/// A server that answers `ok` on every connection for as long as it is asked, and how many it took.
fn server() -> (Request, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let opened = Arc::new(AtomicUsize::new(0));
    let count = Arc::clone(&opened);
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            count.fetch_add(1, Ordering::SeqCst);
            thread::spawn(move || answer(&stream));
        }
    });
    let request = Request {
        url: format!("http://{address}/"),
        timeout: Some(Duration::from_secs(5)),
        allowed_hosts: vec![address.to_string()],
        ..Request::default()
    };
    (request, opened)
}

fn answer(mut stream: &TcpStream) {
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        if line == "\r\n" {
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok");
        }
    }
}

#[test]
fn a_call_goes_on_a_connection_that_was_quiet_no_longer_than_it_allows() {
    let (request, opened) = server();
    let kept = |quiet| {
        let answer = fetch_kept(&request, MAX_BODY_BYTES, quiet).unwrap();
        assert_eq!((answer.status, answer.body.as_slice()), (200, &b"ok"[..]));
        opened.load(Ordering::SeqCst)
    };
    let quiet = || thread::sleep(Duration::from_millis(150));
    assert_eq!(kept(MAX_QUIET), 1);
    quiet();
    assert_eq!(kept(MAX_QUIET), 1);
    // The other calls take the same connection, as long as it was not quiet for theirs.
    quiet();
    fetch(&request).unwrap();
    assert_eq!(kept(MAX_QUIET), 1);
    // One quiet for longer than the call allows is left, and the call opens its own.
    quiet();
    assert_eq!(kept(Duration::from_millis(50)), 2);
    assert_eq!(kept(MAX_QUIET), 2);
}

#[test]
fn a_call_holds_to_its_hosts_and_its_most_as_any_other() {
    let (request, opened) = server();
    let elsewhere = Request {
        allowed_hosts: vec!["endue.example".to_owned()],
        ..request.clone()
    };
    fetch_kept(&elsewhere, MAX_BODY_BYTES, MAX_QUIET).unwrap_err();
    assert_eq!(opened.load(Ordering::SeqCst), 0);
    fetch_kept(&request, 1, MAX_QUIET).unwrap_err();
}
