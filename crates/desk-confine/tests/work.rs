//! The confinement of programs that work in a folder (ADR 0892): the profile's text, the variables
//! and the reader their refusals share, checked on every system. What macOS makes of it is in
//! `macos_work.rs`.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use desk_confine::profile::{Rules, seatbelt};
use desk_confine::{Confinement, Ears, HostCheck, OnRefusal, Policy, Refusal, Work};

const SECRETS: (&[&str], &[&str]) = (
    &[r"\.env(\.[^/]+)?", r"id_(rsa|ed25519)", r"(\.ssh)(/.*)?"],
    &[r"\.env\.example"],
);

fn work() -> Work {
    Work {
        temp: PathBuf::from("/scratch/w"),
        secrets: SECRETS,
        sockets: vec![PathBuf::from("/work/app")],
        ..Work::default()
    }
}

fn rules(work: Work) -> Rules {
    Rules {
        read: vec!["/home/a/.cargo".to_owned()],
        write: vec!["/work/app".to_owned(), "/shared/**".to_owned()],
        temp: PathBuf::from("/scratch/w"),
        deny: vec![PathBuf::from("/home/a/.desk")],
        proxy_port: Some(40123),
        tag: "tag-1".to_owned(),
        keep: vec![PathBuf::from("/work/app/.git/hooks")],
        work: Some(work),
        ..Rules::default()
    }
}

/// Where `text` starts in `profile`; it must be there once.
fn at(profile: &str, text: &str) -> usize {
    let found: Vec<usize> = profile.match_indices(text).map(|(at, _)| at).collect();
    assert_eq!(found.len(), 1, "{text} in {profile}");
    found[0]
}

#[test]
fn secrets_stay_shut_inside_granted_folders_and_open_ones_do_not() {
    let profile = seatbelt(&rules(work()));
    let read = at(
        &profile,
        "(allow file-read*\n  (literal \"/home/a/.cargo\")",
    );
    let write = at(&profile, "(allow file-write*\n  (literal \"/work/app\")");
    let shut = at(
        &profile,
        "(deny file-read* file-write* (with message \"tag-1\")\n  (require-all (require-any \
         (regex #\"/(\\.[eE][nN][vV](\\.[^/]+)?)$\") \
         (regex #\"/([iI][dD]_([rR][sS][aA]|[eE][dD]25519))$\") \
         (regex #\"/((\\.[sS][sS][hH])(/.*)?)$\")) \
         (require-not (regex #\"/(\\.[eE][nN][vV]\\.[eE][xX][aA][mM][pP][lL][eE])$\"))))\n\
         (allow file-read-metadata)",
    );
    // The last matching rule wins: grants, then secrets, then the system's own folders and the
    // temporary one, then what no grant lifts.
    assert!(read < shut && write < shut);
    let system = at(&profile, "(subpath \"/System\")");
    let temp = profile.find("(subpath \"/scratch/w\")").unwrap();
    assert!(shut < system && shut < temp);
    let never = at(&profile, "(subpath \"/home/a/.desk\")");
    assert!(never > profile.rfind("(allow").unwrap());
}

#[test]
fn what_the_person_opened_is_read_past_the_secrets_and_only_the_written_ones_change() {
    let opened = Work {
        shut: vec![PathBuf::from("/work/app/.npmrc")],
        open_read: vec![PathBuf::from("/work/app/.env")],
        open_write: vec![PathBuf::from("/work/app/.env.local")],
        ..work()
    };
    let profile = seatbelt(&rules(opened));
    let shut = at(&profile, "(subpath \"/work/app/.npmrc\")");
    let read = at(
        &profile,
        "(allow file-read*\n  (subpath \"/work/app/.env\"))",
    );
    let write = at(
        &profile,
        "(allow file-read* file-write*\n  (subpath \"/work/app/.env.local\"))",
    );
    assert!(shut < read && read < write);
}

#[test]
fn gits_hooks_are_kept_and_its_folder_stays() {
    let profile = seatbelt(&rules(work()));
    let write = at(&profile, "(allow file-write*\n  (literal \"/work/app\")");
    let keep = at(
        &profile,
        "(deny file-write* (with message \"tag-1\")\n  (subpath \"/work/app/.git/hooks\"))",
    );
    let stay = at(&profile, "(deny file-write-unlink (with message \"tag-1\")");
    assert!(write < keep && keep < stay);
    for folder in ["/work/app/.git", "/work/app", "/work"] {
        let filter = format!("(literal \"{folder}\")");
        assert!(profile[stay..].contains(&filter), "{folder}");
    }
    // Nothing later lets them be written again.
    let rest = &profile[keep.max(stay)..];
    assert!(!rest.contains("/work/app\") (subpath"), "{rest}");
}

#[test]
fn local_ports_open_only_when_given_and_sockets_live_in_its_own_folders() {
    let network = |work: Work| -> Vec<String> {
        let profile = seatbelt(&rules(work));
        let lines = profile.lines().filter(|l| l.contains("network"));
        lines.map(str::to_owned).collect()
    };
    let sockets = [
        "(allow network-bind (local unix-socket (subpath \"/scratch/w\")))",
        "(allow network-outbound (remote unix-socket (subpath \"/scratch/w\")))",
        "(allow network-bind (local unix-socket (subpath \"/work/app\")))",
        "(allow network-outbound (remote unix-socket (subpath \"/work/app\")))",
    ];
    let proxy = "(allow network-outbound (remote ip \"localhost:40123\"))";
    let mut shut = vec![proxy];
    shut.extend(sockets);
    assert_eq!(network(work()), shut);
    let mut open = shut.clone();
    open.extend([
        "(allow network-bind (local ip \"*:*\"))",
        "(allow network-inbound (local ip \"localhost:*\"))",
        "(allow network-outbound (remote ip \"localhost:*\"))",
    ]);
    let local = Work {
        local: true,
        ..work()
    };
    assert_eq!(network(local), open);
}

#[test]
fn where_the_users_temporary_folder_is_is_not_told() {
    // Either tells it, and then `mktemp` and `xcrun` write there, past their own.
    let profile = seatbelt(&rules(work()));
    for service in [
        "com.apple.bsd.dirhelper",
        "com.apple.system.opendirectoryd.membership",
    ] {
        assert!(!profile.contains(service), "{service}");
    }
}

#[test]
fn other_programs_get_none_of_it() {
    let profile = seatbelt(&Rules {
        work: None,
        keep: Vec::new(),
        ..rules(work())
    });
    for text in [
        "unix-socket",
        "DNSConfiguration",
        "iokit-open",
        "/work/app/.git",
        "regex #\"/(",
    ] {
        assert!(!profile.contains(text), "{text}");
    }
}

fn policy(temp: &Path, local: bool) -> Policy {
    let none: HostCheck = Arc::new(|_, _| false);
    Policy {
        hosts: Some(none),
        work: Some(Work {
            temp: temp.to_path_buf(),
            local,
            ..Work::default()
        }),
        ..Policy::default()
    }
}

#[test]
fn its_temporary_folder_is_the_callers_and_stays_for_the_next_program() {
    let dir = std::env::temp_dir().join(format!("desk-confine-work-{}", std::process::id()));
    let quiet: OnRefusal = Arc::new(|_| {});
    for local in [false, true] {
        let confinement =
            Confinement::prepare(&policy(&dir, local), Path::new("/home/a"), quiet.clone())
                .unwrap();
        let env = confinement.env();
        let value = |name: &str| {
            let found = env.iter().rfind(|(key, _)| key == name);
            found.map(|(_, value)| value.as_str()).unwrap_or_default()
        };
        assert!(value("TMPDIR").starts_with(&dir.canonicalize().unwrap().display().to_string()));
        assert!(
            value("HTTPS_PROXY").contains("127.0.0.1")
                || value("HTTPS_PROXY").contains("localhost")
        );
        // Its own servers are reached past the proxy, which no other program may do.
        let past = if local { "localhost,127.0.0.1,::1" } else { "" };
        assert_eq!((value("NO_PROXY"), value("no_proxy")), (past, past));
        drop(confinement);
        assert!(dir.is_dir(), "the next program goes on in it");
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn one_reader_tells_each_program_its_own_refusals() {
    let dir = std::env::temp_dir().join(format!("desk-confine-ears-{}", std::process::id()));
    let ears = Ears::open();
    // More than ten, so that one's tag starts as another's.
    let started: Vec<(Confinement, Arc<Mutex<Vec<Refusal>>>)> = (0..12)
        .map(|_| {
            let heard = Arc::new(Mutex::new(Vec::new()));
            let kept = Arc::clone(&heard);
            let on_refusal: OnRefusal = Arc::new(move |refusal| kept.lock().unwrap().push(refusal));
            let policy = policy(&dir, false);
            let started =
                Confinement::prepare_heard(&policy, Path::new("/home/a"), on_refusal, &ears)
                    .unwrap();
            (started, heard)
        })
        .collect();
    for (n, (confinement, _)) in started.iter().enumerate() {
        let tag = confinement.tag();
        ears.entry(&format!(
            "Sandbox: sh(7) deny(1) file-read-data /secret/{n} {tag}"
        ));
    }
    for (n, (_, heard)) in started.iter().enumerate() {
        let path = PathBuf::from(format!("/secret/{n}"));
        assert_eq!(*heard.lock().unwrap(), [Refusal::Read(path)], "{n}");
    }
    // One that ended is told nothing more, and a line of nobody's is nobody's.
    let (first, heard) = started.into_iter().next().unwrap();
    let line = format!(
        "Sandbox: sh(7) deny(1) file-read-data /late {}",
        first.tag()
    );
    drop(first);
    ears.entry(&line);
    ears.entry("Sandbox: sh(7) deny(1) file-read-data /other desk-confine-0-0-0");
    assert_eq!(heard.lock().unwrap().len(), 1);
    std::fs::remove_dir_all(&dir).unwrap();
}
