//! Running an agent program once: its arguments, stdin written and closed, stdout and stderr read
//! until it exits or its time is up (Claude Code's one run per answer, and Codex's).

use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use desk_brain::BrainFailure;

/// What a run printed, and whether it exited well.
pub(crate) struct Output {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

/// A program a brain runs once per answer, as people name it in errors.
pub(crate) struct Program<'a> {
    pub path: &'a Path,
    pub name: &'a str,
    pub timeout: Duration,
}

/// Run `program` in `folder` with `args`, `stdin` written and closed, until it exits or its
/// timeout passes (then it is stopped).
pub(crate) fn run_program(
    options: &Program<'_>,
    args: &[String],
    stdin: &str,
    folder: &Path,
) -> Result<Output, BrainFailure> {
    let (name, program) = (options.name, options.path.display().to_string());
    let mut child = Command::new(options.path)
        .args(args)
        .current_dir(folder)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| BrainFailure::Unreachable(format!("{name} at {program}: {e}")))?;
    let input = child.stdin.take().map(|mut pipe| {
        let text = stdin.to_owned();
        thread::spawn(move || {
            let _ = pipe.write_all(text.as_bytes());
        })
    });
    let reader = |pipe: Option<Box<dyn Read + Send>>| {
        thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut pipe) = pipe {
                let _ = pipe.read_to_string(&mut text);
            }
            text
        })
    };
    let stdout = reader(
        child
            .stdout
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    );
    let stderr = reader(
        child
            .stderr
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    );
    let deadline = Instant::now() + options.timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
            Ok(None) | Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                let late = format!("{name} did not answer within {:?}", options.timeout);
                return Err(BrainFailure::Unreachable(late));
            }
        }
    };
    if let Some(input) = input {
        let _ = input.join();
    }
    Ok(Output {
        success: status.success(),
        stdout: stdout.join().unwrap_or_default(),
        stderr: stderr.join().unwrap_or_default(),
    })
}
