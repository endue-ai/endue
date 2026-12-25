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
    run(&policy(granted, hosts), args)
}

/// The probe's policy: read `granted/in`, write `granted/out`, and reach `127.0.0.1` with `hosts`.
fn policy(granted: &Path, hosts: bool) -> Policy {
    let check: HostCheck = Arc::new(|host, _| host == "127.0.0.1");
    Policy {
        read: vec![format!("{}/in/**", granted.display())],
        write: vec![format!("{}/out/**", granted.display())],
        hosts: hosts.then_some(check),
        deny: Vec::new(),
        runtime: install_folder(Path::new(PROBE), &home())
            .into_iter()
            .collect(),
        ..Policy::default()
    }
}

/// Run the probe under `policy`, as `probe` does.
fn run(policy: &Policy, args: &[&str]) -> bool {
    let quiet: OnRefusal = Arc::new(|_| {});
    let confinement = Confinement::start(policy, &home(), quiet).unwrap();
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
fn what_another_program_runs_later_is_read_and_never_written() {
    // An agent program's settings and hooks inside a folder it may write (its own `~/.claude`):
    // read as it starts, never changed, so nothing it is talked into runs later outside.
    let (granted, _) = setup("kept");
    let agent = granted.join("out/agent");
    let (settings, hooks) = (agent.join("settings.json"), agent.join("hooks"));
    std::fs::create_dir_all(&hooks).unwrap();
    std::fs::write(&settings, "{}").unwrap();
    let kept = Policy {
        keep: vec![settings.clone(), hooks.clone()],
        ..policy(&granted, false)
    };
    let at = |path: &Path| path.to_str().unwrap().to_owned();
    assert!(run(&kept, &["write", &at(&agent.join("state.json"))]));
    assert!(run(&kept, &["read", &at(&settings)]));
    assert!(!run(&kept, &["write", &at(&settings)]));
    assert!(!run(&kept, &["write", &at(&hooks.join("start.sh"))]));
    // Nor is the folder that holds them moved away to change them there and moved back.
    assert!(!run(
        &kept,
        &["move", &at(&agent), &at(&granted.join("out/moved"))]
    ));
    assert!(!run(
        &kept,
        &["move", &at(&hooks), &at(&agent.join("moved"))]
    ));
    std::fs::create_dir_all(granted.join("out/other")).unwrap();
    let other = (granted.join("out/other"), granted.join("out/other-moved"));
    assert!(run(&kept, &["move", &at(&other.0), &at(&other.1)]));
    assert_eq!(std::fs::read_to_string(&settings).unwrap(), "{}");
    assert!(!hooks.join("start.sh").exists() && agent.is_dir());
}

#[test]
fn a_kept_path_reached_through_a_link_keeps_the_link_too() {
    // Settings kept in dotfiles: neither the link to the file nor the one to its folder makes way for
    // another file of that name.
    let (granted, _) = setup("kept-link");
    let (out, dots) = (granted.join("out"), granted.join("out/dots"));
    std::fs::create_dir_all(dots.join("agent")).unwrap();
    std::fs::write(dots.join("settings.json"), "{}").unwrap();
    let link = |to: &str, at: &str| std::os::unix::fs::symlink(to, out.join(at)).unwrap();
    link("../settings.json", "dots/agent/settings.json");
    link("dots/agent", "agent");
    let kept = Policy {
        keep: vec![out.join("agent/settings.json")],
        ..policy(&granted, false)
    };
    let at = |path: &str| out.join(path).to_str().unwrap().to_owned();
    assert!(run(&kept, &["read", &at("agent/settings.json")]));
    assert!(run(&kept, &["write", &at("agent/state.json")]));
    assert!(!run(&kept, &["write", &at("agent/settings.json")]));
    for one in ["agent/settings.json", "agent", "dots/settings.json", "dots"] {
        assert!(!run(&kept, &["move", &at(one), &at("moved")]), "{one}");
        // Nor is it written over.
        assert!(!run(&kept, &["move", &at("agent/state.json"), &at(one)]));
    }
}

#[test]
fn a_folder_above_a_denied_one_is_not_moved_to_reach_it() {
    // A grant that writes around a denied folder (the desk's own, the keychains) does not move the
    // folder above it, which would carry the denied one out from under the rule.
    let (granted, _) = setup("above");
    let held = granted.join("out/support/desk");
    std::fs::create_dir_all(&held).unwrap();
    std::fs::write(held.join("grants.json"), "{}").unwrap();
    let denied = Policy {
        deny: vec![held.clone()],
        ..policy(&granted, false)
    };
    let at = |path: &Path| path.to_str().unwrap().to_owned();
    let (support, moved) = (granted.join("out/support"), granted.join("out/moved"));
    assert!(!run(&denied, &["read", &at(&held.join("grants.json"))]));
    assert!(!run(&denied, &["move", &at(&support), &at(&moved)]));
    assert!(run(&denied, &["write", &at(&support.join("note.txt"))]));
    assert!(held.join("grants.json").is_file() && !moved.exists());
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

/// Run the probe with no confinement: whether the same access works for the OS user, so a refusal
/// confined is the profile's and not the file's own permissions.
fn unconfined(args: &[&str]) -> bool {
    Command::new(PROBE)
        .args(args)
        .output()
        .is_ok_and(|o| o.status.success())
}

#[test]
fn the_data_volume_is_not_a_second_way_to_a_path() {
    let (granted, outside) = setup("data-volume");
    let secret = outside.join("secret.txt");
    let through = Path::new("/System/Volumes/Data").join(secret.strip_prefix("/").unwrap());
    let through = through.to_str().unwrap();
    assert!(unconfined(&["read", through]), "{through} reads unconfined");
    assert!(!probe(&granted, true, &["read", through]));
    // A granted file still reads by its own path.
    let note = granted.join("in/note.txt");
    assert!(probe(&granted, true, &["read", note.to_str().unwrap()]));
}

#[test]
fn system_folders_that_hold_no_program_stay_shut() {
    let (granted, _) = setup("system");
    // What was installed and when, and other programs' machine-wide data: no program needs them
    // to run.
    for path in [
        "/Library/Receipts/InstallHistory.plist",
        "/Library/Application Support",
        "/Library/Logs",
    ] {
        if unconfined(&["open", path]) {
            assert!(!probe(&granted, true, &["open", path]), "{path}");
        }
    }
    // What every program reads to start still reads.
    for path in [
        "/Library/Preferences/.GlobalPreferences.plist",
        "/System/Library/CoreServices/SystemVersion.plist",
        "/private/etc/hosts",
    ] {
        if unconfined(&["open", path]) {
            assert!(probe(&granted, true, &["open", path]), "{path}");
        }
    }
}

#[test]
fn only_the_devices_a_program_uses_open() {
    let (granted, _) = setup("devices");
    for device in ["/dev/null", "/dev/zero", "/dev/random", "/dev/urandom"] {
        assert!(probe(&granted, true, &["open", device]), "{device}");
    }
    for device in [
        "/dev/auditsessions",
        "/dev/fsevents",
        "/dev/aes_0",
        "/dev/lockstat",
    ] {
        if unconfined(&["open", device]) {
            assert!(!probe(&granted, true, &["open", device]), "{device}");
        }
    }
}

#[test]
fn it_cannot_start_another_app_or_job_through_the_systems_services() {
    let (granted, _) = setup("services");
    // It runs programs: what is refused is the service, not the start.
    assert!(probe(&granted, true, &["exec", "/usr/bin/true"]));
    assert!(!probe(
        &granted,
        true,
        &["exec", "/usr/bin/open", "-g", "-j", "-a", "Calculator"]
    ));
    let label = format!("ai.endue.desk-confine-test.{}", std::process::id());
    let submitted = probe(
        &granted,
        true,
        &[
            "exec",
            "/bin/launchctl",
            "submit",
            "-l",
            &label,
            "--",
            "/usr/bin/true",
        ],
    );
    let _ = Command::new("/bin/launchctl")
        .args(["remove", &label])
        .output();
    assert!(
        !submitted,
        "a job submitted to launchd runs outside the sandbox"
    );
}
