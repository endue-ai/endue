//! Crash reports reach endue's platform (ADR 0826): a post is a JSON `CrashUpload` to
//! `/api/v1/crash-reports`, the platform's 202 marks the report sent, and a 503 leaves it for the
//! next try. A server on the loopback stands in for the platform.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::mpsc;

use desk_boot::crash_upload::{endpoint, post};
use desk_crash::{Context, Crashes, Report};
use serde_json::Value;

/// One request, as the server read it: its first line, its headers (lowercase names) and its body.
struct Seen {
    line: String,
    headers: Vec<(String, String)>,
    body: Value,
}

/// A server that answers each request with `status`; the requests come out of the receiver.
fn platform(status: &'static str) -> (String, mpsc::Receiver<Seen>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else { return };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            let mut headers = Vec::new();
            loop {
                let mut header = String::new();
                reader.read_line(&mut header).unwrap();
                let header = header.trim_end();
                if header.is_empty() {
                    break;
                }
                let (name, value) = header.split_once(':').unwrap();
                headers.push((name.to_ascii_lowercase(), value.trim().to_owned()));
            }
            let length: usize = headers
                .iter()
                .find(|(name, _)| name == "content-length")
                .map_or(0, |(_, v)| v.parse().unwrap());
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            let answer = format!(
                "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{{}}"
            );
            let mut stream = stream;
            stream.write_all(answer.as_bytes()).unwrap();
            let body = serde_json::from_slice(&body).unwrap_or(Value::Null);
            let _ = tx.send(Seen {
                line: line.trim_end().to_owned(),
                headers,
                body,
            });
        }
    });
    (base, rx)
}

fn data(tag: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-boot-upload-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

#[test]
fn a_report_allowed_to_go_is_posted_as_json_and_marked_sent() {
    let (base, seen) = platform("202 Accepted");
    let dir = data("sent");
    let crashes = Crashes::in_data(&dir);
    let context = Context::new("0.5.0", None, None);
    crashes
        .write(&Report::webview("TypeError: x", "", &context))
        .unwrap();
    crashes.allow(true).unwrap();

    let url = endpoint(&base);
    let round = crashes.send_all(|body| post(&url, body));
    assert_eq!(round.sent, 1, "{round:?}");
    let request = seen.recv().unwrap();
    assert_eq!(request.line, "POST /api/v1/crash-reports HTTP/1.1");
    let header = |name: &str| {
        let found = request.headers.iter().find(|(n, _)| n == name);
        found.map(|(_, v)| v.as_str())
    };
    assert_eq!(header("content-type"), Some("application/json"));
    assert_eq!(header("authorization"), None, "the desk sends no account");
    assert_eq!(header("cookie"), None);
    assert_eq!(request.body["install"], crashes.install().unwrap());
    assert_eq!(request.body["report"]["message"], "TypeError: x");
    assert_eq!(request.body["report"]["id"].as_str().unwrap().len(), 32);

    assert!(
        crashes.outbox().is_empty(),
        "a report sent is not sent again"
    );
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_platform_that_is_down_leaves_the_report_for_the_next_try() {
    let (base, seen) = platform("503 Service Unavailable");
    let dir = data("later");
    let crashes = Crashes::in_data(&dir);
    crashes.allow(true).unwrap();
    let context = Context::new("0.5.0", None, None);
    crashes
        .write(&Report::start("no data folder", &context))
        .unwrap();

    let url = endpoint(&base);
    let round = crashes.send_all(|body| post(&url, body));
    assert_eq!(round.waiting, 1, "{round:?}");
    assert!(seen.recv().is_ok());
    assert_eq!(crashes.outbox().len(), 1);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn nothing_reaches_the_platform_before_the_person_allows_it() {
    let (base, seen) = platform("202 Accepted");
    let dir = data("unasked");
    let crashes = Crashes::in_data(&dir);
    let context = Context::new("0.5.0", None, None);
    crashes.write(&Report::webview("e", "", &context)).unwrap();
    let url = endpoint(&base);
    let round = crashes.send_all(|body| post(&url, body));
    assert_eq!(round.sent, 0);
    assert!(
        seen.recv_timeout(std::time::Duration::from_millis(200))
            .is_err()
    );
    std::fs::remove_dir_all(dir).unwrap();
}
