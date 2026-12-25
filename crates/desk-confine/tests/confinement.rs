//! One confinement as a program gets it (ADR 0505, ADR 0590): its temporary folder goes with it
//! unless its program outlives the desk, its proxy can listen again on the port it was given, the
//! keychain is shut unless its policy opens it, and a program inside an app reads that app.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_confine::{
    Confine, Confinement, HostCheck, OnRefusal, Policy, Proxy, app_bundle, install_folder,
    installed_in,
};

fn quiet() -> OnRefusal {
    Arc::new(|_| {})
}

#[test]
fn its_temporary_folder_goes_with_it_unless_its_program_outlives_the_desk() {
    let home = Path::new("/home/a");
    let gone = Confinement::prepare(&Policy::default(), home, quiet()).unwrap();
    let temp = gone.temp_dir().to_path_buf();
    assert!(temp.is_dir());
    drop(gone);
    assert!(!temp.exists());
    let mut kept = Confinement::prepare(&Policy::default(), home, quiet()).unwrap();
    kept.persist();
    let temp = kept.temp_dir().to_path_buf();
    drop(kept);
    assert!(
        temp.is_dir(),
        "a program that outlives the desk keeps its folder"
    );
    std::fs::remove_dir_all(temp).unwrap();
}

#[test]
fn its_proxy_listens_again_on_the_port_it_was_given() {
    let check: HostCheck = Arc::new(|_, _| false);
    let first = Proxy::start(check.clone(), quiet()).unwrap();
    let port = first.port();
    drop(first);
    // The first one's thread lets go of the port once it saw it was stopped.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    let again = loop {
        match Proxy::start_on(port, check.clone(), quiet()) {
            Ok(again) => break again,
            Err(_) if std::time::Instant::now() < deadline => {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            Err(why) => panic!("the port was not free again: {why}"),
        }
    };
    assert_eq!(again.port(), port);
}

#[test]
fn the_keychain_is_shut_unless_the_policy_opens_it() {
    let home = Path::new("/home/a");
    let shut = Confinement::prepare(&Policy::default(), home, quiet()).unwrap();
    let deny = shut
        .profile()
        .rfind("(deny file-read* file-write*")
        .unwrap();
    assert!(shut.profile()[deny..].contains("/home/a/Library/Keychains"));
    let policy = Policy {
        keychain: true,
        ..Policy::default()
    };
    let open = Confinement::prepare(&policy, home, quiet()).unwrap();
    assert!(!open.profile().contains("(deny file-read* file-write*"));
    assert!(
        open.profile()
            .contains("(global-name \"com.apple.SecurityServer\")")
    );
}

#[test]
fn a_program_reads_its_install_folder_and_the_app_it_is_inside_of() {
    let program = Path::new("/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex");
    assert_eq!(
        app_bundle(program),
        Some(PathBuf::from("/Applications/ChatGPT.app"))
    );
    assert_eq!(app_bundle(Path::new("/opt/homebrew/bin/codex")), None);
    let confine = Confine {
        policy: Policy::default(),
        home: PathBuf::from("/home/a"),
        on_refusal: quiet(),
        ears: None,
    };
    match confine.start(program) {
        // Where the system confines: the app is read with the program's own folder.
        Ok(confinement) => {
            assert!(
                confinement
                    .profile()
                    .contains("/Applications/ChatGPT.app\")")
            );
            assert!(confinement.profile().contains("codex-cli\")"));
        }
        Err(why) => assert_eq!(why.kind(), std::io::ErrorKind::Unsupported),
    }
}

/// A program in `~/bin` reads `~/bin` alone, also when the home folder is reached through a link:
/// the system sees the program's real path, and the home's is compared with it.
#[cfg(unix)]
#[test]
fn a_program_in_the_home_folder_never_reads_all_of_it_through_a_link() {
    let base = std::env::temp_dir().join(format!("desk-confine-link-{}", std::process::id()));
    let real = base.join("real");
    std::fs::create_dir_all(real.join("bin")).unwrap();
    std::fs::write(real.join("bin/tool"), "").unwrap();
    std::fs::write(real.join("tool"), "").unwrap();
    let home = base.join("home");
    let _ = std::fs::remove_file(&home);
    std::os::unix::fs::symlink(&real, &home).unwrap();
    let bin = real.join("bin").canonicalize().unwrap();
    let through_link = install_folder(&home.join("bin/tool"), &home);
    let real_path = install_folder(&real.join("bin/tool"), &home);
    // One right in it has no folder of its own: it reads itself.
    let right_in = install_folder(&home.join("tool"), &home);
    let tool = real.join("tool").canonicalize().unwrap();
    std::fs::remove_dir_all(&base).unwrap();
    assert_eq!(through_link, Some(bin.clone()));
    assert_eq!(real_path, Some(bin));
    assert_eq!(right_in, Some(tool));
}

#[test]
fn no_program_opens_a_whole_disk_or_the_folder_homes_are_in() {
    let home = Path::new("/no-such/people/me");
    for (dir, read) in [
        ("/opt/tool/bin", Some("/opt/tool")),
        ("/opt/tool", Some("/opt/tool")),
        ("/bin", Some("/bin")),
        ("/no-such/people/bin", Some("/no-such/people/bin")),
        ("/no-such/people/me/bin", Some("/no-such/people/me/bin")),
        ("/Volumes/Work/bin", Some("/Volumes/Work/bin")),
        ("/Volumes/Work/tool/bin", Some("/Volumes/Work/tool")),
        ("/Volumes/Work", None),
        ("/no-such/people/me", None),
        ("/no-such/people", None),
        ("/", None),
    ] {
        assert_eq!(
            installed_in(Path::new(dir), home),
            read.map(PathBuf::from),
            "{dir}"
        );
    }
    let program = Path::new("/no-such-program");
    assert_eq!(install_folder(program, home), Some(program.to_path_buf()));
}
