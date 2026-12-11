//! The macOS profile written from a policy (ADR 0505), checked as text on every system.

use std::path::PathBuf;

use desk_confine::profile::{Rules, filter, seatbelt};

fn rules() -> Rules {
    Rules {
        read: vec!["/work/notes/**".to_owned()],
        write: vec!["/work/out".to_owned()],
        runtime: vec![PathBuf::from("/opt/tools")],
        temp: PathBuf::from("/scratch/confined-1"),
        deny: vec![
            PathBuf::from("/home/a/Library/Keychains"),
            PathBuf::from("/home/a/.desk"),
            PathBuf::from("/home/a/.desk/desk.sock"),
        ],
        proxy_port: Some(40123),
        tag: "desk-confine-test-tag".to_owned(),
    }
}

#[test]
fn grants_become_the_only_allowed_folders() {
    let profile = seatbelt(&rules());
    assert!(
        profile.starts_with("(version 1)\n(deny default (with message \"desk-confine-test-tag\"))")
    );
    assert!(profile.contains("(subpath \"/work/notes\")"));
    // The root folder itself, which every program reads as it starts, and nothing under it.
    assert!(profile.contains("(literal \"/\")"));
    assert!(!profile.contains("(subpath \"/\")"));
    assert!(profile.contains("(literal \"/work/out\") (subpath \"/work/out\")"));
    assert!(profile.contains("(subpath \"/opt/tools\")"));
    // Writes: its own temporary folder and the write grant, nothing read-only.
    let write = profile.split("(allow file-write*").nth(1).unwrap();
    let write = &write[..write.find(")\n(").unwrap()];
    assert!(write.contains("/scratch/confined-1"));
    assert!(write.contains("/work/out"));
    assert!(!write.contains("/work/notes"));
    assert!(!write.contains("/home/a"));
    // The denials come after every allow, so no grant lifts them.
    let deny = profile.rfind("(deny file-read* file-write*").unwrap();
    assert!(profile.rfind("(allow").unwrap() < deny);
    for path in [
        "/home/a/Library/Keychains",
        "/home/a/.desk",
        "/home/a/.desk/desk.sock",
    ] {
        assert!(
            profile[deny..].contains(&format!("(subpath \"{path}\")")),
            "{path}"
        );
    }
    // The keychain's service is never reachable.
    assert!(!profile.contains("com.apple.SecurityServer"));
    assert!(!profile.contains("com.apple.securityd"));
}

#[test]
fn path_patterns_become_rules() {
    assert_eq!(filter("/a/b/**"), "(subpath \"/a/b\")");
    assert_eq!(filter("/a/b"), "(literal \"/a/b\") (subpath \"/a/b\")");
    assert_eq!(filter("/a/*.md"), "(regex #\"^/a/[^/]*\\.md$\")");
    assert_eq!(filter("/a/**/x"), "(regex #\"^/a/.*/x$\")");
}

#[test]
fn network_is_only_the_proxy_or_none() {
    let profile = seatbelt(&rules());
    let network: Vec<&str> = profile.lines().filter(|l| l.contains("network")).collect();
    assert_eq!(
        network,
        ["(allow network-outbound (remote ip \"localhost:40123\"))"]
    );
    let none = seatbelt(&Rules {
        proxy_port: None,
        ..rules()
    });
    assert!(!none.contains("network"));
}
