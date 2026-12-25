//! One download of the model (ADR 0457). curl prints what comes and the desk writes it down, so curl
//! ends with the desk, however the desk ends, and the next download goes on from what was written.
use crate::held;
use std::{
    fs::{File, OpenOptions},
    io,
    path::Path,
    process::{Child, Command, ExitStatus, Stdio},
    sync::Mutex,
};

/// How often a file that stopped coming is asked for again.
const TRIES: usize = 3;
/// curl's exit code for a server that sends a file only from its start.
const NO_RANGE: i32 = 33;

/// curl by its full path: the system's own, which Windows ships in System32 since Windows 10.
pub(crate) fn curl() -> Command {
    let mut cmd = Command::new(crate::os_voice::program("curl"));
    cmd.args([
        "-q",
        "--fail",
        "--location",
        "--silent",
        "--show-error",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--connect-timeout",
        "10",
    ]);
    cmd
}

/// The rest of `url`, a file of `size` bytes, after the first `have`.
fn rest(url: &str, size: u64, have: u64) -> Command {
    let mut cmd = curl();
    cmd.args(["--speed-limit", "1000", "--speed-time", "60"])
        .args(["--max-filesize", &size.to_string()]);
    if have > 0 {
        cmd.args(["--continue-at", &have.to_string()]);
    }
    cmd.arg(url);
    cmd
}

#[derive(Default)]
struct Running {
    stopped: bool,
    program: Option<Child>,
}

#[derive(Default)]
pub(crate) struct Transfer(Mutex<Running>);

fn over() -> io::Error {
    io::Error::other("the voice download was stopped")
}

impl Transfer {
    /// End the program that runs now, and start no other.
    pub fn stop(&self) {
        let mut running = held(&self.0);
        running.stopped = true;
        if let Some(mut program) = running.program.take() {
            let _ = program.kill();
            let _ = program.wait();
        }
    }

    pub fn stopped(&self) -> bool {
        held(&self.0).stopped
    }

    /// `url`, a file of `size` bytes, at `path`: what is there already is not asked for again.
    pub fn fetch(&self, url: &str, size: u64, path: &Path) -> io::Result<()> {
        let mut file = OpenOptions::new().create(true).append(true).open(path)?;
        for _ in 0..TRIES {
            let status = self.run(rest(url, size, file.metadata()?.len()), &mut file)?;
            if status.success() {
                return Ok(());
            }
            if status.code() == Some(NO_RANGE) {
                file.set_len(0)?;
            }
        }
        Err(io::Error::other("voice download interrupted"))
    }

    /// Run `program` to its end, and write what it prints to `file` as it comes.
    fn run(&self, mut program: Command, file: &mut File) -> io::Result<ExitStatus> {
        let mut printed = {
            let mut running = held(&self.0);
            if running.stopped {
                return Err(over());
            }
            let mut child = program
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()?;
            let printed = child.stdout.take().ok_or_else(over);
            running.program = Some(child);
            printed?
        };
        let written = io::copy(&mut printed, file);
        drop(printed);
        // Stop may have taken it already.
        let mut child = held(&self.0).program.take().ok_or_else(over)?;
        if written.is_err() {
            let _ = child.kill();
        }
        let status = child.wait()?;
        written.map(|_| status)
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        fs,
        sync::Arc,
        thread,
        time::{Duration, Instant},
    };

    fn sh(script: &str) -> Command {
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", script]);
        cmd
    }

    /// Wait until `done`, for 5 seconds at most.
    fn until(done: impl Fn() -> bool) -> bool {
        let start = Instant::now();
        while !done() {
            if start.elapsed() > Duration::from_secs(5) {
                return false;
            }
            thread::sleep(Duration::from_millis(10));
        }
        true
    }

    #[test]
    fn a_download_goes_on_from_what_came_and_prints_what_comes() {
        let args = |have| {
            let cmd = rest("https://example.com/weights", 5, have);
            let args = cmd.get_args().map(|a| a.to_string_lossy().into_owned());
            args.collect::<Vec<_>>()
        };
        assert!(args(2).windows(2).any(|a| a == ["--continue-at", "2"]));
        assert!(!args(0).contains(&"--continue-at".to_owned()));
        // Without a file of its own to write to, curl ends as soon as nobody reads what it prints.
        assert!(!args(2).iter().any(|a| a.starts_with("--output")));
    }

    #[test]
    fn what_the_program_prints_is_written_after_what_had_come() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("weights");
        fs::write(&path, "he").unwrap();
        let mut file = fs::OpenOptions::new().append(true).open(&path).unwrap();
        let transfer = Transfer::default();
        assert!(transfer.run(sh("printf llo"), &mut file).unwrap().success());
        assert_eq!(fs::read_to_string(&path).unwrap(), "hello");
        let failed = transfer.run(sh("exit 33"), &mut file).unwrap();
        assert_eq!(failed.code(), Some(33));
    }

    #[test]
    fn stop_ends_the_program_keeps_what_came_and_starts_no_other() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("weights");
        let pid = dir.path().join("pid");
        let transfer = Arc::new(Transfer::default());
        let script = format!("echo $$ > {}; printf he; exec sleep 60", pid.display());
        let (one, at) = (Arc::clone(&transfer), path.clone());
        let running = thread::spawn(move || one.run(sh(&script), &mut File::create(at)?));
        assert!(until(|| fs::read_to_string(&path).is_ok_and(|s| s == "he")));
        transfer.stop();
        assert!(running.join().unwrap().is_err() && transfer.stopped());
        assert_eq!(fs::read_to_string(&path).unwrap(), "he");
        let pid = fs::read_to_string(&pid).unwrap();
        let alive = sh(&format!("kill -0 {} 2>/dev/null", pid.trim())).status();
        assert!(!alive.unwrap().success(), "the program still runs");
        let next = transfer.run(sh("printf more"), &mut File::create(&path).unwrap());
        assert!(next.is_err());
    }
}
