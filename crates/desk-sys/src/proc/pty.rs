//! A process in a PTY (portable-pty): one merged output stream, typed input, a resizable size, and
//! on unix a UTF-8 `LANG` when the environment names no locale (`locale.rs`).

use std::io::{self, Write as _};
use std::path::Path;
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};
use std::thread;

use portable_pty::{CommandBuilder, MasterPty, PtyPair, native_pty_system};

use super::events::{self, Message, OnEvent};
use super::group::Group;
use super::{Launch, PtySize, Signal, SpawnOptions, Stream, program};
use crate::{Error, ErrorCode};

#[cfg(unix)]
mod locale;

pub(super) struct Pty {
    /// None once the program has exited on Windows, where the console is then closed.
    master: Arc<Mutex<Option<Box<dyn MasterPty + Send>>>>,
    writer: Arc<Mutex<Box<dyn io::Write + Send>>>,
    child: child::Handle,
    group: Option<Arc<Group>>,
}

pub(super) fn spawn(
    launch: &Launch,
    cwd: &Path,
    options: &SpawnOptions,
    size: PtySize,
    on_event: OnEvent,
) -> Result<(Option<u32>, Pty), Error> {
    let pair = native_pty_system()
        .openpty(pty_size(size))
        .map_err(|err| pty_error(err, "open a PTY"))?;
    let mut command = CommandBuilder::new(&launch.program);
    command.args(&launch.args);
    // portable-pty would start in the home folder; match the pipe mode instead.
    command.cwd(cwd);
    for name in &options.without {
        command.env_remove(name);
    }
    for (key, value) in program::child_env(&options.env) {
        command.env(key, value);
    }
    #[cfg(unix)]
    if let Some(lang) = locale::lang_for(&options.env, desk_env::named) {
        command.env("LANG", lang);
    }
    for (key, value) in &launch.env {
        command.env(key, value);
    }
    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|err| pty_error(err, &options.program))?;
    let pid = child.process_id();
    let (handle, wait) = child::own(child)?;
    // A program in a PTY leads a session, and with it a group, on its own.
    let group = pid.filter(|_| options.group).map(Group::led_by);
    let pty = Pty::new(handle, group.clone());
    // From here on, dropping `pty` on an error would leave the child running: kill it first.
    let failed = |err: Error| {
        let _ = pty.kill(Signal::Kill);
        err
    };
    let sender = pty.attach(pair, on_event).map_err(failed)?;
    let console = Arc::clone(&pty.master);
    thread::Builder::new()
        .name("desk-proc-wait".to_owned())
        .spawn(move || {
            let exit = wait();
            // A Windows console outlives its program: closing it sends the last frame and ends the
            // output. On unix the output ends once the program and its children let go of the PTY.
            if cfg!(windows) {
                let master = console.lock().unwrap_or_else(|e| e.into_inner()).take();
                drop(master);
            }
            let _ = sender.send(Message::Exited(exit));
            if let Some(group) = group {
                group.end();
            }
        })
        .map_err(|err| failed(Error::io(&err, "events")))?;
    Ok((pid, pty))
}

impl Pty {
    fn new(child: child::Handle, group: Option<Arc<Group>>) -> Self {
        Self {
            master: Arc::new(Mutex::new(None)),
            writer: Arc::new(Mutex::new(Box::new(io::sink()))),
            child,
            group,
        }
    }

    /// Read what the program in `pair` puts out, and keep the desk's side for its input and size.
    fn attach(&self, pair: PtyPair, on_event: OnEvent) -> Result<Sender<Message>, Error> {
        let reader = pair
            .master
            .try_clone_reader()
            .map_err(|err| pty_error(err, "read the PTY"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|err| pty_error(err, "write the PTY"))?;
        *self.master.lock().unwrap_or_else(|e| e.into_inner()) = Some(pair.master);
        *self.writer.lock().unwrap_or_else(|e| e.into_inner()) = writer;
        #[cfg(windows)]
        let reader = super::conpty::Handshake::new(reader, Arc::clone(&self.writer));

        let sender = events::start(1, on_event).map_err(|err| Error::io(&err, "events"))?;
        events::read(reader, Stream::Pty, sender.clone())
            .map_err(|err| Error::io(&err, "events"))?;
        // The desk's copy of the program's side must close, or the PTY never reports its end. Only
        // now: when the program has ended already this copy is the last, and macOS throws away what
        // nobody has read 0.6 s after the last one closes.
        drop(pair.slave);
        Ok(sender)
    }

    pub(super) fn write(&self, data: &[u8]) -> Result<(), Error> {
        let mut writer = self.writer.lock().unwrap_or_else(|e| e.into_inner());
        writer
            .write_all(data)
            .and_then(|()| writer.flush())
            .map_err(|err| Error::io(&err, "the PTY"))
    }

    /// After the program has exited there is nothing left to resize; that is not an error.
    pub(super) fn resize(&self, size: PtySize) -> Result<(), Error> {
        let master = self.master.lock().unwrap_or_else(|e| e.into_inner());
        let Some(master) = master.as_ref() else {
            return Ok(());
        };
        master
            .resize(pty_size(size))
            .map_err(|err| pty_error(err, "resize the PTY"))
    }

    pub(super) fn kill(&self, signal: Signal) -> Result<(), Error> {
        match &self.group {
            Some(group) => group.signal(signal),
            None => self.child.kill(signal),
        }
    }
}

fn pty_size(size: PtySize) -> portable_pty::PtySize {
    portable_pty::PtySize {
        rows: size.rows,
        cols: size.cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// portable-pty reports `anyhow` errors; keep the OS error's code when there is one.
fn pty_error(
    err: impl Into<Box<dyn std::error::Error + Send + Sync>>,
    context: impl std::fmt::Display,
) -> Error {
    let err = err.into();
    match err.downcast_ref::<io::Error>() {
        Some(io) => Error::io(io, context),
        None => Error::new(ErrorCode::IoError, format!("{context}: {err}")),
    }
}

/// Owning the child: on unix portable-pty hands back a `std` child, which `shared_child` waits on
/// and signals without racing its reaping. On Windows the child is a process handle.
#[cfg(unix)]
mod child {
    use std::sync::Arc;

    use shared_child::SharedChild;

    use super::super::{Exit, Signal, exit_of, signal_child};
    use crate::{Error, ErrorCode};

    pub(super) struct Handle(Arc<SharedChild>);

    pub(super) fn own(
        child: Box<dyn portable_pty::Child + Send + Sync>,
    ) -> Result<(Handle, impl FnOnce() -> Exit + Send + 'static), Error> {
        let child: Box<dyn portable_pty::Child> = child;
        let child = match child.downcast::<std::process::Child>() {
            Ok(child) => *child,
            Err(mut child) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Error::new(
                    ErrorCode::Internal,
                    "portable-pty returned a child of an unknown type",
                ));
            }
        };
        let child =
            Arc::new(SharedChild::new(child).map_err(|err| Error::io(&err, "the PTY child"))?);
        let waited = Arc::clone(&child);
        Ok((Handle(child), move || {
            waited.wait().map(exit_of).unwrap_or_default()
        }))
    }

    impl Handle {
        pub(super) fn kill(&self, signal: Signal) -> Result<(), Error> {
            signal_child(&self.0, signal).map_err(|err| Error::io(&err, "kill"))
        }
    }
}

#[cfg(windows)]
mod child {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};

    use portable_pty::ChildKiller;

    use super::super::{Exit, Signal};
    use crate::Error;

    pub(super) struct Handle {
        killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
        exited: Arc<AtomicBool>,
    }

    pub(super) fn own(
        mut child: Box<dyn portable_pty::Child + Send + Sync>,
    ) -> Result<(Handle, impl FnOnce() -> Exit + Send + 'static), Error> {
        let exited = Arc::new(AtomicBool::new(false));
        let handle = Handle {
            killer: Mutex::new(child.clone_killer()),
            exited: Arc::clone(&exited),
        };
        Ok((handle, move || {
            let code = child.wait().map(|status| status.exit_code() as i32).ok();
            exited.store(true, Ordering::SeqCst);
            Exit { code, signal: None }
        }))
    }

    impl Handle {
        /// Windows has no signals: each one terminates the process. The killer holds the process
        /// handle, so the id cannot be reused under it.
        ///
        /// portable-pty 0.9's `WinChildKiller::kill` reads `TerminateProcess` the wrong way round: it
        /// returns `Err(last OS error)` when the call succeeds (a stale error such as "The handle is
        /// invalid") and `Ok(())` when it fails. Its result is read here as it really is.
        pub(super) fn kill(&self, _signal: Signal) -> Result<(), Error> {
            if self.exited.load(Ordering::SeqCst) {
                return Ok(());
            }
            let result = self.killer.lock().unwrap_or_else(|e| e.into_inner()).kill();
            match result {
                Err(_) => Ok(()),
                Ok(()) if self.exited.load(Ordering::SeqCst) => Ok(()),
                Ok(()) => Err(Error::io(
                    &std::io::Error::other("TerminateProcess failed"),
                    "kill",
                )),
            }
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use std::sync::mpsc;
    use std::time::Duration;

    use super::super::Event;
    use super::*;

    /// On a busy computer a short program has ended before the desk's next line runs.
    #[test]
    fn what_a_program_said_before_the_desk_went_on_is_read() {
        let size = PtySize { cols: 80, rows: 24 };
        let pair = native_pty_system().openpty(pty_size(size)).unwrap();
        let mut command = CommandBuilder::new("/bin/echo");
        command.arg("said at once");
        let child = pair.slave.spawn_command(command).unwrap();
        let (handle, wait) = child::own(child).unwrap();
        thread::sleep(Duration::from_millis(200));

        let (heard, events) = mpsc::channel();
        let on_event = Box::new(move |event| heard.send(event).unwrap());
        // Held to the end: closing the desk's side writes a last line, which the terminal echoes.
        let pty = Pty::new(handle, None);
        let sender = pty.attach(pair, on_event).unwrap();
        sender.send(Message::Exited(wait())).unwrap();
        let mut said = Vec::new();
        for event in events {
            match event {
                Event::Output { data, .. } => said.extend(data),
                Event::Exit(exit) => assert_eq!(exit.code, Some(0)),
            }
        }
        assert_eq!(String::from_utf8_lossy(&said), "said at once\r\n");
    }
}
