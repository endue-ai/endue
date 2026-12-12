//! A fixture process started confined by the macOS sandbox (ADR 0505): a read, a write and a
//! connection outside its grants are refused, inside them allowed, and its children are confined
//! with it. macOS only; elsewhere nothing confines yet.
#![cfg(target_os = "macos")]

use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use desk_confine::{Confinement, HostCheck, OnRefusal, Policy, install_folder};

const PROBE: &str = env!("CARGO_BIN_EXE_desk-confine-fixture");

fn folder(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-confine-macos-{tag}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir.canonicalize().unwrap()
}

fn home() -> PathBuf {
    std::env::home_dir().unwrap()
}

/// Run the probe confined to read `granted/in`, write `granted/out` and reach `127.0.0.1`: true
/// when it worked, false when it ran and was refused. A probe that could not even run fails the test,
/// so a refusal is never a program the sandbox killed as it started.
fn probe(granted: &Path, hosts: bool, args: &[&str]) -> bool {
    let check: HostCheck = Arc::new(|host, _| host == "127.0.0.1");
    let policy = Policy {
        read: vec![format!("{}/in/**", granted.display())],
        write: vec![format!("{}/out/**", granted.display())],
        hosts: hosts.then_some(check),
        deny: Vec::new(),
        runtime: install_folder(Path::new(PROBE), &home())
            .into_iter()
            .collect(),
        ..Policy::default()
    };
    let quiet: OnRefusal = Arc::new(|_| {});
    let confinement = Confinement::start(&policy, &home(), quiet).unwrap();
    let args: Vec<String> = args.iter().map(|a| (*a).to_owned()).collect();
    let (program, args) = confinement.command(Path::new(PROBE), &args);
    let output = Command::new(program)
        .args(args)
        .envs(confinement.env())
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&output.stdout).into_owned();
    eprintln!("{said}{}", String::from_utf8_lossy(&output.stderr));
    let worked = output.status.success() && said.starts_with("ok");
    assert!(
        worked || said.starts_with("refused:"),
        "the probe did not run: {:?} {said}",
        output.status
    );
    worked
}

fn setup(tag: &str) -> (PathBuf, PathBuf) {
    let granted = folder(tag);
    std::fs::create_dir_all(granted.join("in")).unwrap();
    std::fs::create_dir_all(granted.join("out")).unwrap();
    std::fs::write(granted.join("in/note.txt"), "inside").unwrap();
    let outside = folder(&format!("{tag}-outside"));
    std::fs::write(outside.join("secret.txt"), "outside").unwrap();
    (granted, outside)
}

fn local_port() -> (TcpListener, String) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = listener.local_addr().unwrap().port().to_string();
    (listener, port)
}

#[test]
fn read_write_and_connect_outside_grants_are_refused() {
    let (granted, outside) = setup("refused");
    let secret = outside.join("secret.txt");
    assert!(!probe(&granted, true, &["read", secret.to_str().unwrap()]));
    let written = outside.join("written.txt");
    assert!(!probe(
        &granted,
        true,
        &["write", written.to_str().unwrap()]
    ));
    assert!(!written.exists());
    let into_read_only = granted.join("in/new.txt");
    assert!(!probe(
        &granted,
        true,
        &["write", into_read_only.to_str().unwrap()]
    ));
    let (_listener, port) = local_port();
    // Straight to the host, around the proxy: the sandbox refuses it.
    assert!(!probe(&granted, true, &["connect", "127.0.0.1", &port]));
    // Through the proxy to a host the grants miss.
    assert!(!probe(&granted, true, &["proxied", "localhost", &port]));
    // No hosts at all: not even the proxy.
    assert!(!probe(&granted, false, &["proxied", "127.0.0.1", &port]));
    let keychains = home().join("Library/Keychains");
    assert!(!probe(
        &granted,
        true,
        &[
            "read",
            keychains.join("login.keychain-db").to_str().unwrap()
        ]
    ));
}

#[test]
fn inside_grants_they_are_allowed() {
    let (granted, _) = setup("allowed");
    let note = granted.join("in/note.txt");
    assert!(probe(&granted, true, &["read", note.to_str().unwrap()]));
    let out = granted.join("out/made.txt");
    assert!(probe(&granted, true, &["write", out.to_str().unwrap()]));
    assert_eq!(std::fs::read_to_string(out).unwrap(), "probe");
    let (_listener, port) = local_port();
    assert!(probe(&granted, true, &["proxied", "127.0.0.1", &port]));
}

#[test]
fn children_are_confined_with_it() {
    let (granted, outside) = setup("children");
    let secret = outside.join("secret.txt");
    assert!(!probe(
        &granted,
        true,
        &["child", "read", secret.to_str().unwrap()]
    ));
    let note = granted.join("in/note.txt");
    assert!(probe(
        &granted,
        true,
        &["child", "read", note.to_str().unwrap()]
    ));
}
