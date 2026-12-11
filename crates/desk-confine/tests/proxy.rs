//! The proxy a confined process reaches the network through (ADR 0505).

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;

use desk_confine::proxy::Proxy;
use desk_confine::{HostCheck, OnRefusal, Refusal};

/// A local server that answers every connection with one line and closes.
fn server() -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut buf = [0u8; 1024];
            let _ = stream.read(&mut buf);
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
        }
    });
    port
}

fn proxy(allowed: &'static str) -> (Proxy, Arc<Mutex<Vec<Refusal>>>) {
    let refused = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&refused);
    let check: HostCheck = Arc::new(move |host, _| host == allowed);
    let on: OnRefusal = Arc::new(move |r| seen.lock().unwrap().push(r));
    (Proxy::start(check, on).unwrap(), refused)
}

fn ask(proxy: &Proxy, request: &str) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", proxy.port())).unwrap();
    stream.write_all(request.as_bytes()).unwrap();
    let mut answer = Vec::new();
    let mut buf = [0u8; 1024];
    // Read until the far side closes or a full answer has come.
    while let Ok(n) = stream.read(&mut buf) {
        if n == 0 {
            break;
        }
        answer.extend_from_slice(&buf[..n]);
        if String::from_utf8_lossy(&answer).contains("hello")
            || String::from_utf8_lossy(&answer).contains("\r\n\r\n")
                && !request.contains("127.0.0.1")
        {
            break;
        }
    }
    String::from_utf8_lossy(&answer).into_owned()
}

#[test]
fn refuses_a_host_outside_the_grants_and_reports_it() {
    let (proxy, refused) = proxy("127.0.0.1");
    let answer = ask(
        &proxy,
        "CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n",
    );
    assert!(answer.starts_with("HTTP/1.1 403"), "{answer}");
    let answer = ask(
        &proxy,
        "GET http://Example.com/x HTTP/1.1\r\nHost: example.com\r\n\r\n",
    );
    assert!(answer.starts_with("HTTP/1.1 403"), "{answer}");
    let refused = refused.lock().unwrap().clone();
    assert_eq!(
        refused,
        [
            Refusal::Connect {
                host: "example.com".to_owned(),
                port: 443
            },
            Refusal::Connect {
                host: "example.com".to_owned(),
                port: 80
            },
        ]
    );
}

#[test]
fn tunnels_a_granted_host() {
    let port = server();
    let (proxy, refused) = proxy("127.0.0.1");
    let mut stream = TcpStream::connect(("127.0.0.1", proxy.port())).unwrap();
    write!(stream, "CONNECT 127.0.0.1:{port} HTTP/1.1\r\n\r\n").unwrap();
    let mut buf = [0u8; 39];
    stream.read_exact(&mut buf).unwrap();
    assert_eq!(&buf, b"HTTP/1.1 200 Connection Established\r\n\r\n");
    stream.write_all(b"GET / HTTP/1.1\r\n\r\n").unwrap();
    let mut rest = String::new();
    stream.read_to_string(&mut rest).unwrap();
    assert!(rest.ends_with("hello"), "{rest}");
    let answer = ask(
        &proxy,
        &format!("GET http://127.0.0.1:{port}/ HTTP/1.1\r\nHost: x\r\n\r\n"),
    );
    assert!(answer.ends_with("hello"), "{answer}");
    assert!(refused.lock().unwrap().is_empty());
}
