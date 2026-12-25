//! Sandbox refusals read out of system log lines (ADR 0505).

use std::path::PathBuf;

use desk_confine::Refusal;
use desk_confine::refusals::{message, parse};

const TAG: &str = "desk-confine-9-0-abc";

#[test]
fn sandbox_log_lines_become_refusals() {
    let read = format!(
        "2026-12-11 10:00:00.000 E  kernel[0:1a2] (Sandbox) Sandbox: node(4242) deny(1) file-read-data /Users/a/secret.txt {TAG}"
    );
    assert_eq!(
        parse(&read, TAG),
        Some(Refusal::Read(PathBuf::from("/Users/a/secret.txt")))
    );
    let write = format!("Sandbox: probe(77) deny(1) file-write-create /Users/a/out.txt {TAG}");
    assert_eq!(
        parse(&write, TAG),
        Some(Refusal::Write(PathBuf::from("/Users/a/out.txt")))
    );
    let connect = format!("Sandbox: curl(5) deny(1) network-outbound 93.184.216.34:443 {TAG}");
    assert_eq!(
        parse(&connect, TAG),
        Some(Refusal::Connect {
            host: "93.184.216.34".to_owned(),
            port: 443
        })
    );
    let socket =
        format!("Sandbox: curl(5) deny(1) network-outbound /private/var/run/mDNSResponder {TAG}");
    assert!(
        matches!(parse(&socket, TAG), Some(Refusal::Other(text)) if text.contains("mDNSResponder"))
    );
    // A server of its own that may not listen lacks a local port.
    let bind = format!("Sandbox: node(5) deny(1) network-bind *:3000 {TAG}");
    let port = |port| {
        Some(Refusal::Connect {
            host: "localhost".to_owned(),
            port,
        })
    };
    assert_eq!(parse(&bind, TAG), port(3000));
    let inbound = format!("Sandbox: node(5) deny(1) network-inbound 127.0.0.1:5173 {TAG}");
    assert_eq!(parse(&inbound, TAG), port(5173));
    let named = format!("Sandbox: node(5) deny(1) network-bind /work/app/x.sock {TAG}");
    assert!(matches!(parse(&named, TAG), Some(Refusal::Other(text)) if text.contains("x.sock")));
    let other = "Sandbox: other(9) deny(1) file-read-data /Users/a/secret.txt desk-confine-1-0-zzz";
    assert_eq!(parse(other, TAG), None);
}

#[test]
fn an_entry_of_several_lines_is_one_refusal() {
    // macOS 26 puts the profile's message on a line of its own.
    let entry = format!("Sandbox: cat(7) deny(1) file-read-data /Users/a/내 문서/a b.txt\n{TAG}");
    let line = serde_json::json!({ "eventType": "logEvent", "eventMessage": entry }).to_string();
    assert!(!line.contains('\n'), "one line of the stream");
    let said = message(&line).unwrap();
    assert_eq!(said, entry);
    let path = PathBuf::from("/Users/a/내 문서/a b.txt");
    assert_eq!(parse(&said, TAG), Some(Refusal::Read(path)));
    // An operation on nothing in particular has no target.
    let bare = format!("Sandbox: cat(7) deny(1) process-info-listpids\n{TAG}");
    let other = Refusal::Other("process-info-listpids".to_owned());
    assert_eq!(parse(&bare, TAG), Some(other));
    // The stream's first line, a broken one and an entry without words are none.
    let first = format!("Filtering the log data using \"eventMessage CONTAINS \\\"{TAG}\\\"\"");
    for line in [&first, "{\"eventMessage\": \"cut", "{}", "[]", ""] {
        assert_eq!(message(line), None, "{line}");
    }
}
