//! What macOS makes of the confinement of programs that work in a folder (ADR 0892): git works and
//! its hooks stay, secrets are not read, a program's own port and sockets open only as given, and
//! the refusals of a program that ends at once are heard. macOS only.
#![cfg(target_os = "macos")]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_confine::{Confinement, Ears, HostCheck, OnRefusal, Policy, Refusal, Work};

const PROBE: &str = env!("CARGO_BIN_EXE_desk-confine-fixture");
const SECRETS: (&[&str], &[&str]) = (&[r"\.env(\.[^/]+)?"], &[r"\.env\.example"]);

/// A folder to work in, `app` with a repository, and what programs may do there.
struct Bench {
    dir: PathBuf,
    app: PathBuf,
    policy: Policy,
    ears: Arc<Ears>,
    heard: Arc<Mutex<Vec<Refusal>>>,
}

fn bench(tag: &str) -> Bench {
    // Under `/tmp`, whose short names a socket's path needs.
    let dir = PathBuf::from("/tmp").join(format!("desk-work-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let app = dir.join("app");
    std::fs::create_dir_all(&app).unwrap();
    let dir = dir.canonicalize().unwrap();
    let app = dir.join("app");
    let git = Command::new("/usr/bin/git")
        .args(["init", "-q"])
        .current_dir(&app)
        .status();
    assert!(git.unwrap().success());
    std::fs::create_dir_all(app.join(".git/hooks")).unwrap();
    std::fs::write(app.join(".env"), "TOKEN=abc123\n").unwrap();
    std::fs::write(app.join(".env.example"), "TOKEN=\n").unwrap();
    std::fs::write(dir.join("outside.txt"), "outside\n").unwrap();
    let refused: HostCheck = Arc::new(|_, _| false);
    let probe = Path::new(PROBE).parent().unwrap().to_path_buf();
    let policy = Policy {
        write: vec![app.display().to_string()],
        hosts: Some(refused),
        runtime: vec![probe],
        keep: vec![app.join(".git/hooks"), app.join(".git/config")],
        work: Some(Work {
            temp: dir.join("t"),
            secrets: SECRETS,
            sockets: vec![app.clone()],
            ..Work::default()
        }),
        ..Policy::default()
    };
    Bench {
        dir,
        app,
        policy,
        ears: Ears::open(),
        heard: Arc::default(),
    }
}

impl Bench {
    /// Run a shell line confined in the folder: whether it worked, and what it printed.
    fn line(&self, line: &str) -> (bool, String) {
        let kept = Arc::clone(&self.heard);
        let on_refusal: OnRefusal = Arc::new(move |refusal| kept.lock().unwrap().push(refusal));
        let home = std::env::home_dir().unwrap();
        let confinement =
            Confinement::heard_by(&self.policy, &home, on_refusal, Some(&self.ears)).unwrap();
        let args = ["-c".to_owned(), line.to_owned()];
        let (program, args) = confinement.command(Path::new("/bin/bash"), &args);
        let output = Command::new(program)
            .args(args)
            .envs(confinement.env())
            // The person's own settings may name files or a key that nothing here lets git read.
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .current_dir(&self.app)
            .output()
            .unwrap();
        confinement.linger();
        let mut said = String::from_utf8_lossy(&output.stdout).into_owned();
        said.push_str(&String::from_utf8_lossy(&output.stderr));
        eprintln!("$ {line}\n{said}");
        (output.status.success(), said)
    }

    fn works(&self, line: &str) -> String {
        let (worked, said) = self.line(line);
        assert!(worked, "{line}: {said}");
        said
    }

    fn refused(&self, line: &str) {
        let (worked, said) = self.line(line);
        assert!(!worked, "{line}: {said}");
        assert!(said.contains("not permitted"), "{line}: {said}");
    }

    fn work(&mut self) -> &mut Work {
        self.policy.work.as_mut().unwrap()
    }
}

impl Drop for Bench {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn git_commits_and_its_hooks_settings_and_place_stay() {
    let bench = bench("git");
    bench.works("echo hello > a.txt && git add a.txt");
    bench.works("git -c user.name=a -c user.email=a@example.com commit -q -m one");
    assert!(bench.works("git log --oneline").contains("one"));
    bench.works("git switch -q -c next && git stash list");
    bench.refused("echo 'echo hi' > .git/hooks/pre-commit");
    bench.refused("echo '[core]' >> .git/config");
    bench.refused("mv .git .elsewhere");
    // Nor the folder around it, out to a place where another may be written.
    bench.refused("mv ../app \"$TMPDIR/app\"");
    assert!(!bench.app.join(".git/hooks/pre-commit").exists());
    assert!(bench.app.join(".git/HEAD").exists());
}

#[test]
fn what_is_kept_by_its_ending_is_kept_everywhere() {
    let mut bench = bench("ending");
    bench.policy.keep_ending = &[r"\.git(/(hooks|config)(/.*)?)?"];
    bench.refused("mkdir -p deep && mkdir deep/.git");
    bench.refused("mkdir -p \"$TMPDIR/x\" && mkdir \"$TMPDIR/x/.GIT\"");
    bench.works("echo hello > a.txt && git add a.txt");
    bench.works("git -c user.name=a -c user.email=a@example.com commit -q -m one");
    bench.works("git branch config && mkdir -p src/hooks && echo x > src/config");
}

#[test]
fn files_outside_and_secrets_inside_are_not_read_unless_opened() {
    let mut bench = bench("secrets");
    bench.refused("cat ../outside.txt");
    bench.refused("echo x > ../new.txt");
    bench.refused("cat .env");
    bench.refused("cat .ENV");
    bench.refused("echo more >> .env");
    // That it is there is no secret, nor is the example beside it.
    assert!(bench.works("ls -la").contains(".env"));
    assert!(bench.works("cat .env.example").contains("TOKEN="));
    let env = bench.app.join(".env");
    bench.work().open_read = vec![env.clone()];
    assert!(bench.works("cat .env").contains("abc123"));
    bench.refused("echo more >> .env");
    bench.work().open_write = vec![env];
    bench.works("echo more >> .env");
}

#[test]
fn its_own_ports_open_when_given_and_its_sockets_in_what_it_writes() {
    let mut bench = bench("local");
    let serve = format!("'{PROBE}' serve");
    assert!(!bench.line(&serve).0);
    let app = bench.app.display().to_string();
    bench.works(&format!("'{PROBE}' socket '{app}/x.sock'"));
    bench.works(&format!("'{PROBE}' socket \"${{TMPDIR}}x.sock\""));
    let outside = bench.dir.join("x.sock").display().to_string();
    assert!(!bench.line(&format!("'{PROBE}' socket '{outside}'")).0);
    bench.work().local = true;
    bench.works(&serve);
}

#[test]
fn a_program_that_ends_at_once_is_heard() {
    let bench = bench("heard");
    let outside = bench.dir.join("outside.txt");
    let wait = Instant::now() + Duration::from_secs(5);
    // The first one of all, before anything else took time.
    bench.refused("cat ../outside.txt");
    while !bench
        .heard
        .lock()
        .unwrap()
        .contains(&Refusal::Read(outside.clone()))
    {
        assert!(Instant::now() < wait, "{:?}", bench.heard.lock().unwrap());
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn a_persons_development_tools_run() {
    let bench = bench("tools");
    // Each of these asks for something a plain program does not: a temporary file where the system
    // has them, a terminal of its own, a process list of its children, who the person is.
    let temp = bench.dir.join("t").display().to_string();
    for line in ["mktemp", "mktemp -d", "mktemp -t x"] {
        assert!(bench.works(line).starts_with(&temp), "{line}");
    }
    bench.works("perl -e 'print \"hi\\n\"' && awk 'BEGIN { print 1 }' && sed -n 1p .env.example");
    bench.works("sleep 0.1 & wait; id -un; id -Gn; ls -le; date; uname -a; sw_vers");
}

#[test]
fn apples_compilers_build_with_their_caches_in_the_temporary_folder() {
    let bench = bench("compilers");
    // Without them `/usr/bin/clang` opens a window that offers to install them.
    let there = Command::new("/usr/bin/xcode-select").arg("-p").output();
    if !there.is_ok_and(|out| out.status.success()) {
        return;
    }
    bench.works("echo 'int main(void) { return 0; }' > a.c && clang a.c -o a && ./a");
    // What `xcrun` found is kept for the next line.
    assert!(bench.dir.join("t/xcrun_db").is_file());
    let swift = "echo 'print(\"hi\")' > b.swift && swiftc b.swift -o b && ./b";
    let caches = "export CLANG_MODULE_CACHE_PATH=\"${TMPDIR}clang\"";
    assert!(bench.works(&format!("{caches}; {swift}")).contains("hi"));
}
