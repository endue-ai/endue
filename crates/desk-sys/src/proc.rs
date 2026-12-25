//! Process primitives: spawn a program without a shell, in pipes or a PTY, write to it, resize the
//! PTY, signal it, and hear its output and exit; and read the OS process table (`table`), which
//! starts and signals nothing. No permission checks happen here: desk-core authorizes every call
//! first, and says when a program runs confined to what it was granted (`SpawnOptions::confine`,
//! ADR 0590), which the OS then enforces.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::{Error, ErrorCode};

#[cfg(any(fuzzing, windows, test))]
pub(crate) mod conpty;
mod events;
mod group;
mod pipe;
mod program;
mod pty;
mod table;

pub use table::{ProcessInfo, table};

/// What to start. The program runs directly, never through a shell, with the arguments as given.
#[derive(Debug, Clone, Default)]
pub struct SpawnOptions {
    /// A program name looked up on PATH, or a path to the program.
    pub program: String,
    pub args: Vec<String>,
    /// The working folder; the caller's when absent.
    pub cwd: Option<PathBuf>,
    /// Added to the caller's environment.
    pub env: BTreeMap<String, String>,
    /// Variables of the caller's environment it does not get.
    pub without: Vec<String>,
    /// Run in a PTY of this size. Output then arrives on `Stream::Pty`.
    pub pty: Option<PtySize>,
    /// Confined to this policy (ADR 0505, ADR 0590): the program, found as usual, runs under the
    /// system sandbox with its install folder readable, and its children with it. Where the system
    /// cannot confine a process the spawn is `unsupported`, never started unconfined instead, and
    /// the core passes none there for a program an agent, an MCP server or a routine starts only
    /// once the person let it run unconfined (ADR 0691). None: with the OS user's rights.
    pub confine: Option<desk_confine::Confine>,
    /// It leads a process group with all it starts: a signal reaches every one of them, and what it
    /// leaves running ends with it. It gets none of the caller's open files.
    pub group: bool,
    /// Its errors come in one pipe with its output, on `Stream::Stdout`, in the order both were
    /// written, as `2>&1` has them. A PTY has only one of either.
    pub merged: bool,
}

/// What a spawn runs: the program and its arguments, through the sandbox when confined, and the
/// variables the confinement adds after the spawn's own.
pub(crate) struct Launch {
    pub(crate) program: PathBuf,
    pub(crate) args: Vec<String>,
    pub(crate) env: Vec<(String, String)>,
}

/// A terminal size in character cells.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PtySize {
    pub cols: u16,
    pub rows: u16,
}

/// Where output came from. A PTY merges stdout and stderr.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Stream {
    Stdout,
    Stderr,
    Pty,
}

/// Portable signal names. On Windows every one of them terminates the process.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Signal {
    Term,
    Kill,
    Int,
    Hup,
}

/// How a process ended: an exit code, or the signal that ended it. A signal outside `Signal` is
/// reported as code 128 + its number, the way shells do.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Exit {
    pub code: Option<i32>,
    pub signal: Option<Signal>,
}

/// What a running process reports, in order. `Exit` is always the last event.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    Output { stream: Stream, data: Vec<u8> },
    Exit(Exit),
}

/// A running process. Dropping it kills the process (`Signal::Kill`); it is reaped either way, and
/// its `Exit` event still arrives. A confined one keeps its confinement (its proxy, the monitor of
/// its refusals, its temporary folder) until then, and a little after.
pub struct Process {
    pid: Option<u32>,
    inner: Inner,
    confinement: Option<desk_confine::Confinement>,
}

enum Inner {
    Pipe(pipe::Pipe),
    Pty(pty::Pty),
}

/// Start a process. `on_event` runs on a thread of its own and receives the output, then the exit;
/// it is dropped after the exit.
pub fn spawn(
    options: &SpawnOptions,
    on_event: impl FnMut(Event) + Send + 'static,
) -> Result<Process, Error> {
    validate(options)?;
    let cwd = match &options.cwd {
        Some(cwd) => cwd.clone(),
        None => std::env::current_dir().map_err(|err| Error::io(&err, "the current folder"))?,
    };
    let program = program::resolve(&options.program, &cwd, &options.env)?;
    let confinement = match &options.confine {
        Some(confine) => Some(
            confine
                .start(&program)
                .map_err(|err| Error::io(&err, "confine the program"))?,
        ),
        None => None,
    };
    let launch = match &confinement {
        Some(confinement) => {
            let (sandbox, args) = confinement.command(&program, &options.args);
            Launch {
                program: sandbox,
                args,
                env: confinement.env(),
            }
        }
        None => Launch {
            program,
            args: options.args.clone(),
            env: Vec::new(),
        },
    };
    let (pid, inner) = match options.pty {
        None => {
            let (pid, pipe) = pipe::spawn(&launch, &cwd, options, Box::new(on_event))?;
            (pid, Inner::Pipe(pipe))
        }
        Some(size) => {
            let (pid, pty) = pty::spawn(&launch, &cwd, options, size, Box::new(on_event))?;
            (pid, Inner::Pty(pty))
        }
    };
    Ok(Process {
        pid,
        inner,
        confinement,
    })
}

impl Process {
    /// The OS process id, when known.
    pub fn pid(&self) -> Option<u32> {
        self.pid
    }

    /// Write to the process's stdin, or type into its PTY.
    pub fn write(&self, data: &[u8]) -> Result<(), Error> {
        match &self.inner {
            Inner::Pipe(pipe) => pipe.write(data),
            Inner::Pty(pty) => pty.write(data),
        }
    }

    /// Whether the process runs in a PTY.
    pub fn has_pty(&self) -> bool {
        matches!(self.inner, Inner::Pty(_))
    }

    /// Close stdin, so a program that reads to the end of its input sees it; a later write is
    /// `IoError`. A PTY has no stdin apart from the terminal: `Unsupported`.
    pub fn close_stdin(&self) -> Result<(), Error> {
        match &self.inner {
            Inner::Pipe(pipe) => {
                pipe.close_stdin();
                Ok(())
            }
            Inner::Pty(_) => Err(Error::new(
                ErrorCode::Unsupported,
                "a process in a PTY has no stdin to close",
            )),
        }
    }

    /// Resize the PTY. A process started without one gives `unsupported`.
    pub fn resize(&self, size: PtySize) -> Result<(), Error> {
        check_size(size)?;
        match &self.inner {
            Inner::Pipe(_) => Err(Error::new(
                ErrorCode::Unsupported,
                "the process was started without a PTY",
            )),
            Inner::Pty(pty) => pty.resize(size),
        }
    }

    /// Send `signal`. Signalling a process that has already exited does nothing.
    pub fn kill(&self, signal: Signal) -> Result<(), Error> {
        match &self.inner {
            Inner::Pipe(pipe) => pipe.kill(signal),
            Inner::Pty(pty) => pty.kill(signal),
        }
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.kill(Signal::Kill);
        if let Some(confinement) = self.confinement.take() {
            confinement.linger();
        }
    }
}

fn validate(options: &SpawnOptions) -> Result<(), Error> {
    let invalid = |why: String| Err(Error::new(ErrorCode::InvalidParams, why));
    if options.program.is_empty() || options.program.contains('\0') {
        return invalid(format!("bad program name {:?}", options.program));
    }
    if options.args.iter().any(|arg| arg.contains('\0')) {
        return invalid("an argument holds a NUL byte".to_owned());
    }
    for (key, value) in &options.env {
        if key.is_empty() || key.contains(['=', '\0']) || value.contains('\0') {
            return invalid(format!("bad environment variable {key:?}"));
        }
        if loads_code(key) {
            return invalid(format!(
                "{key} makes the program load other code: a spawn may not set it"
            ));
        }
    }
    if let Some(size) = options.pty {
        check_size(size)?;
    }
    if let Some(cwd) = &options.cwd {
        check_cwd(cwd)?;
    }
    Ok(())
}

/// Whether an environment variable makes the system's loader put other code into the program: the
/// dynamic loader's own (macOS `DYLD_*`, Linux and the BSDs `LD_*`), whatever the program is.
fn loads_code(key: &str) -> bool {
    let upper = key.to_ascii_uppercase();
    upper.starts_with("DYLD_") || upper.starts_with("LD_")
}

fn check_size(size: PtySize) -> Result<(), Error> {
    if size.cols == 0 || size.rows == 0 {
        return Err(Error::new(
            ErrorCode::InvalidParams,
            format!("a PTY needs at least one column and one row, not {size:?}"),
        ));
    }
    Ok(())
}

fn check_cwd(cwd: &Path) -> Result<(), Error> {
    match std::fs::metadata(cwd) {
        Ok(meta) if meta.is_dir() => Ok(()),
        Ok(_) => Err(Error::new(
            ErrorCode::InvalidParams,
            format!("{}: not a folder", cwd.display()),
        )),
        Err(err) => Err(Error::io(&err, cwd.display())),
    }
}

/// The exit of a process the OS reports with a `std` status.
fn exit_of(status: std::process::ExitStatus) -> Exit {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt as _;
        if let Some(number) = status.signal() {
            let signal = match number {
                libc::SIGTERM => Signal::Term,
                libc::SIGKILL => Signal::Kill,
                libc::SIGINT => Signal::Int,
                libc::SIGHUP => Signal::Hup,
                other => {
                    return Exit {
                        code: Some(128 + other),
                        signal: None,
                    };
                }
            };
            return Exit {
                code: None,
                signal: Some(signal),
            };
        }
    }
    Exit {
        code: status.code(),
        signal: None,
    }
}

/// Send `signal` to a child that `shared_child` owns, race-free against its reaping.
fn signal_child(child: &shared_child::SharedChild, signal: Signal) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use shared_child::unix::SharedChildExt as _;
        let number = match signal {
            Signal::Term => libc::SIGTERM,
            Signal::Kill => libc::SIGKILL,
            Signal::Int => libc::SIGINT,
            Signal::Hup => libc::SIGHUP,
        };
        child.send_signal(number)
    }
    #[cfg(not(unix))]
    {
        let _ = signal;
        child.kill()
    }
}
