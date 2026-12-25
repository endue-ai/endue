//! A peer on the local network cannot hold the desk with connections: a request must arrive whole
//! within its time, however slowly it trickles in, and a connection past the 32 served at once is
//! answered at once, before it says anything, with no thread of its own. Nor can it fill the
//! permission log, or write what it likes there: what a paired phone did is always in it.

mod support;

use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::thread;
use std::time::{Duration, Instant};

use desk_phone::http::{self, Unread};
use desk_phone::told::{MANY, MOST};
use serde_json::json;
use support::{Client, get, listening, now_ms, paired, raw};

#[test]
fn a_request_trickled_in_ends_at_its_time() {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    let sender = thread::spawn(move || {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        // A byte every 50 ms: each read gets something, the whole never arrives.
        for byte in b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Slow: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        {
            if stream.write_all(&[*byte]).is_err() {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
    });
    let (stream, _) = listener.accept().unwrap();
    let started = Instant::now();
    assert_eq!(
        http::read(&stream, Duration::from_millis(600)),
        Err(Unread::Gone)
    );
    let took = started.elapsed();
    assert!(took < Duration::from_secs(2), "{took:?}");
    drop(stream);
    sender.join().unwrap();
}

#[test]
fn connections_past_the_limit_are_turned_away_before_they_speak() {
    let (desk, _phone, port) = listening("flood");
    let connect = || TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
    // Thirty-two that say nothing hold every slot.
    let held: Vec<TcpStream> = (0..32).map(|_| connect()).collect();
    thread::sleep(Duration::from_millis(200));
    let started = Instant::now();
    for _ in 0..50 {
        let mut extra = connect();
        extra
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let mut said = String::new();
        let _ = extra.read_to_string(&mut said);
        assert!(said.starts_with("HTTP/1.1 503"), "{said:?}");
    }
    let took = started.elapsed();
    assert!(took < Duration::from_secs(5), "{took:?}");
    let busy = desk
        .logs()
        .iter()
        .filter(|l| l.reason == Some("busy"))
        .count();
    assert_eq!(busy, 50);
    // Once they go, the page is served again.
    drop(held);
    let page = format!("127.0.0.1:{port}");
    let until = Instant::now() + Duration::from_secs(5);
    while get(port, "/", &page).0 != 200 {
        assert!(Instant::now() < until, "the page never came back");
        thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn strangers_cannot_push_the_phones_entries_out_of_the_log() {
    let (desk, phone, port) = listening("many");
    let host = format!("127.0.0.1:{port}");
    let client = paired(&phone, port, "iPhone · Safari");
    let kept = client.sealed("/api/say", json!({ "text": "once" }), now_ms());
    assert_eq!(client.send_body("/api/say", &kept).status, 200);
    // Anything a neighbour may send: pages, unknown paths, no seal, another key, the phone's own
    // request again, which its id in the clear makes look like the phone's.
    let stranger = Client::stranger(port);
    let forged = Client {
        key: stranger.key.clone(),
        ..client.clone()
    };
    let most = usize::try_from(MOST).unwrap();
    for n in 0..most {
        match n % 5 {
            0 => assert_eq!(get(port, "/", &host).0, 200),
            1 => assert_eq!(get(port, &format!("/x{n}"), &host).0, 404),
            2 => assert_eq!(stranger.post("/api/hello", json!({})).status, 401),
            3 => assert_eq!(forged.post("/api/hello", json!({})).status, 401),
            _ => assert_eq!(client.send_body("/api/say", &kept).status, 401),
        }
    }
    let told = desk.logs();
    // The pairing and the line, then the strangers' up to the last, which says there are more.
    assert_eq!(told.len(), 2 + most);
    assert_eq!(told.last().unwrap().reason, Some(MANY));
    assert_eq!(told.iter().filter(|l| l.reason == Some(MANY)).count(), 1);
    for _ in 0..20 {
        assert_eq!(get(port, "/", &host).0, 200);
        assert_eq!(client.send_body("/api/say", &kept).status, 401);
    }
    assert_eq!(desk.logs().len(), told.len());
    // The phone's own requests are told as ever, the refused one too.
    assert_eq!(client.post("/api/hello", json!({})).status, 200);
    assert_eq!(client.post("/api/say", json!({ "text": " " })).status, 400);
    let me = format!("phone:{}", client.id);
    let last: Vec<_> = desk.logs().split_off(told.len());
    let seen: Vec<_> = last
        .iter()
        .map(|l| (l.caller.as_str(), l.target.as_str(), l.reason))
        .collect();
    assert_eq!(
        seen,
        [
            (me.as_str(), "POST /api/hello", None),
            (me.as_str(), "POST /api/say", Some("malformed")),
        ]
    );
}

#[test]
fn what_a_stranger_asks_for_is_told_short_and_plain() {
    let (desk, _phone, port) = listening("plain");
    let path = format!("/\u{1b}[2J\u{202e}{}", "a".repeat(9000));
    let request = format!("GETTINGLONG {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n");
    assert_eq!(raw(port, request.as_bytes()).0, 404);
    let logs = desk.logs();
    assert_eq!(logs.len(), 1);
    assert_eq!(
        logs[0].target,
        format!("GETTINGL… /?[2J?{}…", "a".repeat(58))
    );
}
