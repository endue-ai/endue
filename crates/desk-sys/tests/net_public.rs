//! desk-sys `fetch_public` (feature `net`, ADR 0949): a fetch for an app Eris made never reaches
//! this computer, by address or by `localhost`, even where its hosts allow it; `fetch` of the same
//! URL does. Every server is an in-process `TcpListener` on 127.0.0.1; nothing here touches the
//! network.

use std::io::{BufRead, BufReader, ErrorKind, Write};
use std::net::TcpListener;
use std::thread;
use std::time::Duration;

use desk_sys::ErrorCode;
use desk_sys::net::{Request, fetch, fetch_public, private};

/// A listener nobody accepts on: any connection attempt stays in its backlog.
fn untouched() -> (TcpListener, u16) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    (listener, port)
}

fn assert_no_connection(listener: &TcpListener) {
    thread::sleep(Duration::from_millis(100));
    listener.set_nonblocking(true).unwrap();
    match listener.accept() {
        Err(err) if err.kind() == ErrorKind::WouldBlock => {}
        other => panic!("the listener was reached: {other:?}"),
    }
}

fn request(url: String, host: String) -> Request {
    Request {
        url,
        allowed_hosts: vec![host],
        timeout: Some(Duration::from_secs(10)),
        ..Request::default()
    }
}

#[test]
fn a_public_fetch_never_reaches_this_computer_where_its_hosts_allow_it() {
    for name in ["127.0.0.1", "localhost", "[::1]"] {
        let (listener, port) = untouched();
        let url = format!("http://{name}:{port}/");
        let err = fetch_public(&request(url, format!("{name}:{port}"))).unwrap_err();
        assert_eq!(
            err.code,
            ErrorCode::PermissionDenied,
            "{name}: {}",
            err.message
        );
        assert_no_connection(&listener);
    }
}

#[test]
fn fetch_of_the_same_url_reaches_it() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut line = String::new();
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
            line.clear();
        }
        let answer = "HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: 2\r\n\r\nok";
        stream.write_all(answer.as_bytes()).unwrap();
    });
    let url = format!("http://127.0.0.1:{port}/");
    let response = fetch(&request(url, format!("127.0.0.1:{port}"))).unwrap();
    assert_eq!(response.body, b"ok");
    assert!(private("127.0.0.1".parse().unwrap()));
}
