//! The macOS profile written from a policy (ADR 0505), checked as text on every system.

use std::path::{Path, PathBuf};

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
        ..Rules::default()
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

#[test]
fn a_terminal_keychain_graphics_and_own_folders_are_written_into_the_profile() {
    let plain = seatbelt(&rules());
    // A program in a terminal sets its modes and reads its size on the terminal it was given.
    assert!(plain.contains("(allow file-ioctl (regex #\"^/dev/ttys[0-9]+$\"))"));
    assert!(plain.contains("(literal \"/dev/ptmx\")"));
    // Nothing of the GPU, the keychain or another service unless asked.
    assert!(!plain.contains("iokit-open"));
    assert!(!plain.contains("com.apple.SecurityServer"));
    let asked = Rules {
        services: vec!["ai.endue.desk.surface.42".to_owned()],
        graphics: true,
        keychains: vec![PathBuf::from("/home/a/Library/Keychains")],
        own: vec![PathBuf::from("/home/a/.desk/apps/example")],
        deny: vec![PathBuf::from("/home/a/.desk")],
        ..rules()
    };
    let profile = seatbelt(&asked);
    assert!(profile.contains("(global-name \"ai.endue.desk.surface.42\")"));
    assert!(profile.contains("(iokit-user-client-class \"IOSurfaceRootUserClient\")"));
    assert!(profile.contains("(xpc-service-name \"com.apple.MTLCompilerService\")"));
    // The keychain: its folder read and written, and the security server reachable.
    assert!(profile.contains("(global-name \"com.apple.SecurityServer\")"));
    let write = profile.split("(allow file-write*").nth(1).unwrap();
    let write = &write[..write.find(")\n(").unwrap()];
    assert!(write.contains("/home/a/Library/Keychains"));
    // Its own folder is read past the denials, which come after every other allow.
    let deny = profile.rfind("(deny file-read* file-write*").unwrap();
    let own = profile
        .rfind("(subpath \"/home/a/.desk/apps/example\")")
        .unwrap();
    assert!(own > deny, "its own folder is read past the denials");
    assert!(profile[own..].starts_with("(subpath"));
    assert!(profile[deny..own].contains("(subpath \"/home/a/.desk\")"));
}

#[test]
fn what_another_program_runs_later_is_kept_from_every_write_grant() {
    let kept = Rules {
        write: vec!["/home/a/.claude".to_owned()],
        keep: vec![
            PathBuf::from("/home/a/.claude/settings.json"),
            PathBuf::from("/home/a/.claude/hooks"),
        ],
        ..rules()
    };
    let profile = seatbelt(&kept);
    // After every allow that writes, so no grant lifts it; reading them stays allowed.
    let keep = profile
        .rfind("(deny file-write* (with message \"desk-confine-test-tag\")")
        .unwrap();
    assert!(profile.rfind("(allow file-write*").unwrap() < keep);
    for path in ["/home/a/.claude/settings.json", "/home/a/.claude/hooks"] {
        let filter = format!("(subpath \"{path}\")");
        assert!(profile[keep..].contains(&filter), "{path}");
    }
    assert!(!profile[keep..].contains("file-read*"));
    assert!(!seatbelt(&rules()).contains("(deny file-write*"));
    // Nor is a folder above them, or above a denied path, moved away; the root stays as it is.
    let stay = profile.rfind("(deny file-write-unlink").unwrap();
    assert!(keep < stay);
    for folder in ["/home/a/.claude", "/home/a", "/home/a/Library", "/home"] {
        // Where it is as the system sees it: macOS has a link at `/home`.
        let folder = Path::new(folder);
        let above = folder.parent().unwrap();
        let above = above.canonicalize().unwrap_or(above.into());
        let at = above.join(folder.file_name().unwrap());
        let filter = format!("(literal \"{}\")", at.display());
        assert!(profile[stay..].contains(&filter), "{filter}");
    }
    assert!(!profile[stay..].contains("(literal \"/\")"));
}

#[test]
fn system_reads_are_what_programs_load_and_the_devices_they_use() {
    let profile = seatbelt(&rules());
    // Not the whole of `/Library` or `/dev`.
    assert!(!profile.contains("(subpath \"/Library\")"));
    assert!(!profile.contains("(subpath \"/dev\")"));
    assert!(!profile.contains("Application Support"));
    assert!(profile.contains("(subpath \"/Library/Frameworks\")"));
    for device in [
        "/dev/null",
        "/dev/zero",
        "/dev/random",
        "/dev/urandom",
        "/dev/tty",
    ] {
        assert!(
            profile.contains(&format!("(literal \"{device}\")")),
            "{device}"
        );
    }
}

#[test]
fn a_build_folder_inside_the_desks_folder_is_read_and_written_past_the_denials_and_nothing_else_is()
{
    let build = PathBuf::from("/home/a/.desk/builds/local.weather");
    let profile = seatbelt(&Rules {
        inside: vec![build],
        ..rules()
    });
    let deny = profile.rfind("(deny file-read* file-write*").unwrap();
    let inside = profile
        .rfind("(allow file-read* file-write*\n  (subpath \"/home/a/.desk/builds/local.weather\"))")
        .expect("the build's folder has its own rule");
    assert!(
        inside > deny,
        "the build's folder is reached past the denials"
    );
    // Nothing else of the denied folder is lifted: neither the builds folder around it nor another.
    let after = &profile[deny..];
    assert!(!after.contains("(subpath \"/home/a/.desk/builds\")"));
    assert!(!after.contains("(allow file-read* file-write*\n  (subpath \"/home/a/.desk\")"));
    assert_eq!(after.matches("(allow file-read* file-write*").count(), 1);
}
