//! `fetch_with_stall` (issue 1807): a fetch limited by silence, not by its whole time. An answer that
//! keeps coming arrives however long it takes; one that stops, before or after its headers, fails
//! with `timeout` after about the stall limit. Redirects, the host allowlist and the body cap hold as
//! in `fetch_at_most`. The servers are in-process `TcpListener`s on 127.0.0.1; nothing here touches
//! the network. Limits are in milliseconds with generous upper bounds, for a loaded machine.
#![cfg(feature = "net")]

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use desk_sys::ErrorCode;
use desk_sys::net::{MAX_BODY_BYTES, Method, Request, fetch, fetch_at_most, fetch_with_stall};

const STALL: Duration = Duration::from_millis(500);

/// A server that reads each request's head and hands the connection and the path to `answer`, on a
/// thread of its own. Counts the connections it accepted.
fn serve(answer: impl Fn(TcpStream, String) + Send + Sync + 'static) -> (u16, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let accepted = Arc::new(AtomicUsize::new(0));
    let count = accepted.clone();
    let answer = Arc::new(answer);
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else { return };
            count.fetch_add(1, Ordering::SeqCst);
            let answer = answer.clone();
            thread::spawn(move || {
                let _ = stream.set_nodelay(true);
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut path = String::new();
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line.trim_end().is_empty() {
                        break;
                    }
                    if path.is_empty() {
                        path = line.split_whitespace().nth(1).unwrap_or("/").to_owned();
                    }
                }
                answer(stream, path);
            });
        }
    });
    (port, accepted)
}

fn head(length: usize) -> String {
    format!("HTTP/1.1 200 OK\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n")
}

/// `bytes` bytes, one every `every`, after the headers.
fn trickle(bytes: usize, every: Duration) -> u16 {
    serve(move |mut stream, _| {
        if stream.write_all(head(bytes).as_bytes()).is_err() {
            return;
        }
        for _ in 0..bytes {
            thread::sleep(every);
            if stream.write_all(b"x").is_err() {
                return;
            }
        }
    })
    .0
}

fn request(port: u16, timeout: Option<Duration>) -> Request {
    Request {
        url: format!("http://127.0.0.1:{port}/bundle"),
        method: Method::Get,
        headers: BTreeMap::new(),
        body: None,
        timeout,
        allowed_hosts: vec![format!("127.0.0.1:{port}")],
    }
}

/// The call fails with `timeout` no sooner than the stall limit and no later than twice it.
fn assert_stalled(request: &Request) {
    let started = Instant::now();
    let err = fetch_with_stall(request, STALL, MAX_BODY_BYTES).unwrap_err();
    let took = started.elapsed();
    assert_eq!(err.code, ErrorCode::Timeout, "{err:?}");
    assert!(
        took >= STALL * 9 / 10,
        "failed after {took:?}, before the limit"
    );
    assert!(
        took <= STALL * 2,
        "failed after {took:?}, not within twice the limit"
    );
}

#[test]
fn a_slow_answer_that_keeps_coming_arrives() {
    // 200 bytes, one every 10 ms: two seconds at least, never 500 ms without a byte.
    let port = trickle(200, Duration::from_millis(10));
    let started = Instant::now();
    let response = fetch_with_stall(&request(port, None), STALL, MAX_BODY_BYTES).unwrap();
    assert_eq!(response.status, 200);
    assert_eq!(response.body, vec![b'x'; 200], "the body arrives whole");
    assert!(
        started.elapsed() > STALL * 2,
        "it took longer than any limit"
    );

    let whole = fetch(&request(port, Some(Duration::from_secs(1)))).unwrap_err();
    assert_eq!(
        whole.code,
        ErrorCode::Timeout,
        "a whole-call limit of a second fails the same answer"
    );
}

#[test]
fn an_answer_that_stops_fails_as_stalled() {
    let (port, _) = serve(|mut stream, _| {
        let _ = stream.write_all(head(1000).as_bytes());
        let _ = stream.write_all(&[b'x'; 10]);
        thread::sleep(Duration::from_secs(10));
    });
    assert_stalled(&request(port, None));
}

#[test]
fn a_server_silent_before_its_headers_fails_as_stalled() {
    let (port, _) = serve(|_stream, _| thread::sleep(Duration::from_secs(10)));
    assert_stalled(&request(port, None));
}

#[test]
fn a_whole_call_limit_still_holds_beside_the_stall_limit() {
    let port = trickle(200, Duration::from_millis(10));
    let started = Instant::now();
    let err = fetch_with_stall(
        &request(port, Some(Duration::from_millis(300))),
        STALL,
        MAX_BODY_BYTES,
    )
    .unwrap_err();
    assert_eq!(err.code, ErrorCode::Timeout, "{err:?}");
    assert!(started.elapsed() < Duration::from_secs(2));
}

#[test]
fn a_redirect_and_the_host_allowlist_hold() {
    let (to, _) = serve(|mut stream, path| {
        let body = format!("at {path}");
        let _ = stream.write_all(head(body.len()).as_bytes());
        let _ = stream.write_all(body.as_bytes());
    });
    let (outside, reached) = serve(|mut stream, _| {
        let _ = stream.write_all(head(2).as_bytes());
        let _ = stream.write_all(b"no");
    });
    let redirect = move |target: u16| {
        move |mut stream: TcpStream, _: String| {
            let moved = format!(
                "HTTP/1.1 302 Found\r\nlocation: http://127.0.0.1:{target}/moved\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"
            );
            let _ = stream.write_all(moved.as_bytes());
        }
    };
    let (from, _) = serve(redirect(to));
    let mut allowed = request(from, None);
    allowed.allowed_hosts.push(format!("127.0.0.1:{to}"));
    let response = fetch_with_stall(&allowed, STALL, MAX_BODY_BYTES).unwrap();
    assert_eq!(
        (response.status, response.body),
        (200, b"at /moved".to_vec()),
        "a redirect to an allowed host is followed"
    );

    let (away, _) = serve(redirect(outside));
    let err = fetch_with_stall(&request(away, None), STALL, MAX_BODY_BYTES).unwrap_err();
    assert_eq!(err.code, ErrorCode::PermissionDenied, "{err:?}");
    assert_eq!(
        reached.load(Ordering::SeqCst),
        0,
        "the other host is never connected to"
    );
    let err = fetch_with_stall(&request(away, None), STALL, MAX_BODY_BYTES).unwrap_err();
    let first = fetch_at_most(&request(away, None), MAX_BODY_BYTES).unwrap_err();
    assert_eq!(err.code, first.code, "as fetch_at_most refuses it");
}

#[test]
fn the_body_cap_holds() {
    const MAX: u64 = 1000;
    let sized = |size: usize| {
        serve(move |mut stream, _| {
            let _ = stream.write_all(head(size).as_bytes());
            let _ = stream.write_all(&vec![b'x'; size]);
        })
        .0
    };
    let big = sized(4000);
    let err = fetch_with_stall(&request(big, None), STALL, MAX).unwrap_err();
    let capped = fetch_at_most(&request(big, None), MAX).unwrap_err();
    assert_eq!(err.code, capped.code, "{err:?} is not {capped:?}");

    let small = sized(MAX as usize / 2);
    let response = fetch_with_stall(&request(small, None), STALL, MAX).unwrap();
    assert_eq!(
        response.body.len(),
        MAX as usize / 2,
        "a body within the cap comes whole"
    );
}
