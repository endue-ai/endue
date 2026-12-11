//! Sandbox refusals read out of system log lines (ADR 0505).

use std::path::PathBuf;

use desk_confine::Refusal;
use desk_confine::refusals::parse;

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
    let other = "Sandbox: other(9) deny(1) file-read-data /Users/a/secret.txt desk-confine-1-0-zzz";
    assert_eq!(parse(other, TAG), None);
}
