#[path = "space_contracts.rs"]
mod space_contracts;

use desk_platform::{Platform, Tokens};
use serde_json::Value;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;

struct Account;
impl Tokens for Account {
    fn token(&self) -> Option<String> {
        Some("test-account".into())
    }
    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

/// Serve a single account request and verify the wire format before returning its response. It is
/// one the space's contracts name.
pub fn exchange<T>(
    verb: &str,
    path: &str,
    request: Value,
    status: u16,
    response: Value,
    call: impl FnOnce(&Platform) -> T,
) -> T {
    space_contracts::named(verb, path);
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let platform = Platform::new(
        &format!("http://{}", socket.local_addr().unwrap()),
        Arc::new(Account),
    )
    .unwrap();
    thread::scope(|scope| {
        let server = scope.spawn(move || {
            let (mut stream, _) = socket.accept().unwrap();
            let mut reader = BufReader::new(&stream);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert_eq!(line.trim(), format!("{verb} {path} HTTP/1.1"));
            let mut length = 0;
            let mut authenticated = false;
            loop {
                line.clear();
                assert!(reader.read_line(&mut line).unwrap() > 0);
                if line == "\r\n" { break; }
                let (key, value) = line.trim().split_once(':').unwrap();
                if key.eq_ignore_ascii_case("content-length") { length = value.trim().parse().unwrap(); }
                if key.eq_ignore_ascii_case("authorization") { authenticated = value.trim() == "Bearer test-account"; }
            }
            assert!(authenticated);
            let mut bytes = vec![0; length];
            reader.read_exact(&mut bytes).unwrap();
            let body = if bytes.is_empty() { Value::Null } else { serde_json::from_slice(&bytes).unwrap() };
            assert_eq!(body, request);
            let reply = if status == 204 { String::new() } else { response.to_string() };
            write!(stream, "HTTP/1.1 {status} Test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len()).unwrap();
        });
        let result = call(&platform);
        server.join().unwrap();
        result
    })
}
