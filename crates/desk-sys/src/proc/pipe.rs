//! A process on plain pipes: stdin, stdout and stderr apart, or the last two in one.

use std::io::{PipeReader, Write as _};
use std::path::Path;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;

use shared_child::SharedChild;

use super::events::{self, Message, OnEvent};
use super::group::Group;
use super::{Launch, Signal, SpawnOptions, Stream, exit_of, program, signal_child};
use crate::{Error, ErrorCode};

pub(super) struct Pipe {
    child: Arc<SharedChild>,
    stdin: Mutex<Option<ChildStdin>>,
    group: Option<Arc<Group>>,
}

pub(super) fn spawn(
    launch: &Launch,
    cwd: &Path,
    options: &SpawnOptions,
    on_event: OnEvent,
) -> Result<(Option<u32>, Pipe), Error> {
    let mut command = Command::new(&launch.program);
    for name in &options.without {
        command.env_remove(name);
    }
    command
        .args(&launch.args)
        .current_dir(cwd)
        .envs(program::child_env(&options.env))
        .envs(launch.env.iter().map(|(k, v)| (k, v)))
        .stdin(Stdio::piped());
    let io = |err: std::io::Error| Error::io(&err, &options.program);
    let merged = options.merged.then(|| one_pipe(&mut command));
    let merged = merged.transpose().map_err(io)?;
    if merged.is_none() {
        command.stdout(Stdio::piped()).stderr(Stdio::piped());
    }
    if options.group {
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        desk_confine::descriptors::standard_only(&mut command);
    }
    let child = Arc::new(SharedChild::spawn(&mut command).map_err(io)?);
    // It holds the end the program writes to: a merged pipe would never come to its own.
    drop(command);
    let group = options.group.then(|| Group::led_by(child.id()));
    let pipe = Pipe {
        child: Arc::clone(&child),
        stdin: Mutex::new(child.take_stdin()),
        group: group.clone(),
    };
    // If a thread cannot start, the child must not outlive the failed spawn, nor stay a zombie.
    let failed = |err: std::io::Error| {
        let _ = pipe.kill(Signal::Kill);
        let _ = child.wait();
        io(err)
    };
    let sender = events::start(2, on_event).map_err(failed)?;
    if let Some(both) = merged {
        events::read(both, Stream::Stdout, sender.clone()).map_err(failed)?;
    } else if let Some(stdout) = child.take_stdout() {
        events::read(stdout, Stream::Stdout, sender.clone()).map_err(failed)?;
    } else {
        let _ = sender.send(Message::Closed);
    }
    if let Some(stderr) = child.take_stderr() {
        events::read(stderr, Stream::Stderr, sender.clone()).map_err(failed)?;
    } else {
        let _ = sender.send(Message::Closed);
    }
    let waited = Arc::clone(&child);
    thread::Builder::new()
        .name("desk-proc-wait".to_owned())
        .spawn(move || {
            // `wait` reaps the child; a failed wait still ends the event stream.
            let exit = waited.wait().map(exit_of).unwrap_or_default();
            let _ = sender.send(Message::Exited(exit));
            if let Some(group) = group {
                group.end();
            }
        })
        .map_err(failed)?;
    Ok((Some(child.id()), pipe))
}

/// Have `command` write its output and its errors to one pipe: the end it is read from.
fn one_pipe(command: &mut Command) -> std::io::Result<PipeReader> {
    let (reader, writer) = std::io::pipe()?;
    command.stdout(writer.try_clone()?).stderr(writer);
    Ok(reader)
}

impl Pipe {
    pub(super) fn write(&self, data: &[u8]) -> Result<(), Error> {
        let mut stdin = self.stdin.lock().unwrap_or_else(|e| e.into_inner());
        let Some(stdin) = stdin.as_mut() else {
            return Err(Error::new(ErrorCode::IoError, "stdin is closed"));
        };
        stdin
            .write_all(data)
            .and_then(|()| stdin.flush())
            .map_err(|err| Error::io(&err, "stdin"))
    }

    /// Close stdin so a program reading to the end sees it. Closing twice does nothing more.
    pub(super) fn close_stdin(&self) {
        self.stdin.lock().unwrap_or_else(|e| e.into_inner()).take();
    }

    pub(super) fn kill(&self, signal: Signal) -> Result<(), Error> {
        match &self.group {
            Some(group) => group.signal(signal),
            None => signal_child(&self.child, signal).map_err(|err| Error::io(&err, "kill")),
        }
    }
}

impl Drop for Pipe {
    fn drop(&mut self) {
        // Close stdin so a program reading it sees the end.
        self.stdin
            .get_mut()
            .unwrap_or_else(|e| e.into_inner())
            .take();
    }
}
