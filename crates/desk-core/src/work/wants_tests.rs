//! What a refusal is asked for as, and which is no matter.

use super::*;

fn said(refusals: &[Refusal]) -> Option<String> {
    Wants::of(refusals, Path::new("/Users/a")).told()
}

fn local(port: u16) -> Refusal {
    Refusal::Connect {
        host: "localhost".to_owned(),
        port,
    }
}

fn write(path: &str) -> Refusal {
    Refusal::Write(PathBuf::from(path))
}

fn read(path: &str) -> Refusal {
    Refusal::Read(PathBuf::from(path))
}

#[test]
fn a_refusal_comes_with_what_to_ask_for() {
    let host = |host: &str| Refusal::Connect {
        host: host.to_owned(),
        port: 443,
    };
    let text = said(&[
        write("/Users/a/.cargo/registry/index/x"),
        write("/Users/a/.cargo/.package-cache"),
        host("registry.npmjs.org"),
        host("127.0.0.1"),
    ])
    .unwrap();
    let asks = r#"outside {"hosts":["localhost","registry.npmjs.org"],"write":["~/.cargo"]}"#;
    assert!(text.contains(asks), "{text}");
    let text = said(&[Refusal::Other(
        "network-outbound /private/var/run/mDNSResponder".to_owned(),
    )])
    .unwrap();
    assert!(text.contains(r#"outside {"all":true}"#), "{text}");
    assert!(said(&[]).is_none());
}

#[test]
fn only_what_nothing_smaller_lets_asks_for_everything() {
    for what in [
        "network-outbound /private/var/run/docker.sock",
        "forbidden-exec-sugid /bin/ps",
        "mach-lookup com.apple.SecurityServer",
    ] {
        assert!(takes_all(what), "{what}");
    }
    for what in [
        "mach-lookup com.apple.security.syspolicy.exec",
        "mach-lookup com.apple.analyticsd",
        "file-ioctl /dev/dtracehelper",
    ] {
        assert!(!takes_all(what), "{what}");
    }
}

#[test]
fn what_most_programs_do_without_is_not_told() {
    let quiet = [
        read("/Users/a/.zshrc"),
        read("/Users/a"),
        read("/Users"),
        read("/Users/a/Library/Preferences/com.apple.dt.Xcode.plist"),
        read("/Users/another/Library/Preferences/ByHost"),
        read("/Library/Preferences/com.apple.networkd.plist"),
        read("/Users/a/Library/Caches/com.apple.python/usr/lib/x.pyc"),
        write("/Users/a/Library/Caches/com.apple.python/usr/lib/x.pyc.1"),
        Refusal::Other("mach-lookup com.apple.coreservices.launchservicesd".to_owned()),
    ];
    let home = Path::new("/Users/a");
    let (last, files) = quiet.split_last().unwrap();
    for one in files {
        assert!(!matters(one, home), "{one:?}");
    }
    // A service of the system's is kept, for the runtime's log, and nothing to ask for.
    assert!(matters(last, home));
    assert_eq!(said(std::slice::from_ref(last)), None);
    // A cache of any other tool is told, for the reads and the writes it is.
    let pip = write("/Users/a/Library/Caches/pip/http/1");
    assert!(matters(&pip, home));
    assert_eq!(kept_from(&[pip], home).len(), 1);
}

#[test]
fn a_path_is_asked_for_as_the_folder_that_is_needed_and_a_secret_alone() {
    let home = Path::new("/Users/a");
    for (path, asked) in [
        ("/Users/a/.cargo/registry/x", "~/.cargo"),
        ("/Users/a/Library/Caches/pip/http/1", "~/Library/Caches/pip"),
        ("/Users/a/.config/gh/hosts.yml", "~/.config/gh"),
        ("/Users/a/.gitignore_global", "~/.gitignore_global"),
        ("/Users/a/Project/other/a.txt", "~/Project/other"),
        ("/Users/a/Project/app/.env", "~/Project/app/.env"),
        (
            "/Users/a/Project/app/.git/config",
            "~/Project/app/.git/config",
        ),
        ("/Users/a/note.txt", "~/note.txt"),
        ("/var/db/x/y", "/var/db/x"),
        ("/x", "/x"),
    ] {
        assert_eq!(asked_as(Path::new(path), home), asked, "{path}");
    }
}

#[test]
fn a_free_port_is_asked_for_only_when_no_other_host_is() {
    let asks = |refusals: &[Refusal]| said(refusals).unwrap();
    assert!(asks(&[local(0)]).contains(r#"{"hosts":["localhost"]}"#));
    let pypi = Refusal::Connect {
        host: "pypi.org".to_owned(),
        port: 443,
    };
    assert!(asks(&[local(0), pypi.clone()]).contains(r#"{"hosts":["pypi.org"]}"#));
    let both = asks(&[local(8000), pypi]);
    assert!(
        both.contains(r#"{"hosts":["localhost","pypi.org"]}"#),
        "{both}"
    );
}
