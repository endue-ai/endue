//! Hearing a confined process's refusals on macOS: `log stream` filtered to the entries that carry
//! its profile's tag, each handed on to be parsed into a refusal. The stream ends with the
//! confinement, and with the desk: a desk that quits while a confined run goes on (ADR 0580) keeps no
//! stream behind.

use std::io::{BufRead, BufReader};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, channel};
use std::thread;
use std::time::Duration;

/// The stream runs under a shell that ends it once the shell's input closes: when the confinement
/// is dropped, or when the desk ends in any way (a quit, a crash), as the OS then closes the desk's
/// end. A stream started straight from the desk outlived it for good.
const WATCH: &str =
    r#"/usr/bin/log "$@" & stream=$!; read -r line; kill "$stream" 2>/dev/null; wait "$stream""#;

/// How long `ready` waits for the stream's first line, which it writes as it starts.
const READY: Duration = Duration::from_secs(1);

pub(crate) struct Monitor {
    child: Child,
    /// The shell's input: the stream lasts while this end is open.
    input: Option<ChildStdin>,
    /// Told once the stream has written its first line.
    started: Mutex<Receiver<()>>,
}

impl Monitor {
    /// Read the entries that hold `tag` from now on, each told to `on_entry`.
    pub(crate) fn start(
        tag: &str,
        on_entry: impl Fn(&str) + Send + 'static,
    ) -> std::io::Result<Self> {
        let predicate = format!("eventMessage CONTAINS \"{tag}\"");
        let mut command = Command::new("/bin/sh");
        command
            // One line an entry: a refusal and the tag after it may be two lines of text.
            .args(["-c", WATCH, "sh", "stream", "--style", "ndjson"])
            .args(["--predicate", &predicate])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        // Nor does it hold the desk's descriptors, among them its DevTools port.
        crate::descriptors::standard_only(&mut command);
        let mut child = command.spawn()?;
        let input = child.stdin.take();
        let stdout = child.stdout.take();
        let (first, started) = channel();
        thread::Builder::new()
            .name("desk-confine-log".to_owned())
            .spawn(move || {
                let Some(stdout) = stdout else { return };
                for line in BufReader::new(stdout).lines() {
                    let Ok(line) = line else { break };
                    let _ = first.send(());
                    if let Some(entry) = crate::refusals::message(&line) {
                        on_entry(&entry);
                    }
                }
            })?;
        Ok(Self {
            child,
            input,
            started: Mutex::new(started),
        })
    }

    /// Wait until the stream has started, a second at most.
    pub(crate) fn ready(&self) {
        let started = self.started.lock().unwrap_or_else(|p| p.into_inner());
        let _ = started.recv_timeout(READY);
    }
}

impl Drop for Monitor {
    fn drop(&mut self) {
        // Its input closing ends the stream, then the shell.
        drop(self.input.take());
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::Monitor;
    use std::process::Command;
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

    /// The processes whose command line names `tag`: the shell and its stream.
    fn running(tag: &str) -> usize {
        let out = Command::new("/usr/bin/pgrep").args(["-f", tag]).output();
        out.map(|o| String::from_utf8_lossy(&o.stdout).lines().count())
            .unwrap_or_default()
    }

    fn until(what: &str, test: impl Fn() -> bool) {
        let end = Instant::now() + Duration::from_secs(10);
        while !test() {
            assert!(Instant::now() < end, "{what}");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn the_stream_ends_once_the_desks_end_of_its_input_closes() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let tag = format!("desk-confine-monitor-test-{}-{nanos:x}", std::process::id());
        let mut monitor = Monitor::start(&tag, |_| {}).unwrap();
        until("the stream never started", || running(&tag) == 2);
        // As the OS closes it when the desk ends, whatever happened to the monitor.
        drop(monitor.input.take());
        until("the stream outlived its input", || running(&tag) == 0);
        drop(monitor);
    }
}
