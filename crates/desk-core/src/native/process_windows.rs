//! A native app's process (Windows, ADR 0494): started with two named pipes it inherits, the
//! surface connection and the bridge connection, their handles' values in its environment; watched
//! until it ends. The desk keeps the other ends: the shell speaks `specs/surface` on the first, the
//! core serves the bridge on the second as the app (`bridge.rs`). The process runs in a job object
//! of its own, so whatever it starts ends with it. Stopping closes both pipes, which asks the
//! process to exit, and terminates the job once its grace has passed; that end reads as
//! `Exit::Signal(9)`, as a kill does on Unix.
#![allow(unsafe_code)]

use std::io;
use std::net::Shutdown;
use std::os::windows::io::{AsRawHandle, OwnedHandle};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use desk_surface::env;
use windows_sys::Win32::Foundation::{HANDLE, HANDLE_FLAG_INHERIT, SetHandleInformation};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject, TerminateJobObject,
};

use super::pipe::Pipe;
use super::{Ended, Exit, NativeLaunch};
use crate::handler::Core;

/// How often the watcher looks whether the process ended.
const LOOK: Duration = Duration::from_millis(20);
/// The exit code a terminated job's processes get.
const TERMINATED: u32 = 1;

struct Watched {
    child: Mutex<Child>,
    job: Job,
    /// The desk asked it to stop.
    asked: AtomicBool,
    /// The desk terminated its job.
    killed: AtomicBool,
    /// It ended (the watcher saw it).
    ended: AtomicBool,
}

impl Watched {
    fn child(&self) -> MutexGuard<'_, Child> {
        self.child.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn kill(&self) {
        self.killed.store(true, Ordering::SeqCst);
        if !self.job.terminate() {
            let _ = self.child().kill();
        }
    }
}

/// A running native app. Dropping it stops it.
pub struct NativeProcess {
    watched: Arc<Watched>,
    pid: u32,
    grace: Duration,
    /// The desk's end of the surface connection, until the shell takes it.
    surface: Option<Pipe>,
    /// Kept to close the connections when it stops.
    closers: Vec<Pipe>,
}

impl NativeProcess {
    /// Start `launch` with `extra` in its environment. The bridge connection is served as the
    /// app from now on; `ended` hears once how it ended.
    pub fn start(
        core: &Arc<Core>,
        launch: &NativeLaunch,
        extra: &[(String, String)],
        ended: impl FnOnce(Ended) + Send + 'static,
    ) -> io::Result<NativeProcess> {
        let (surface, surface_child) = Pipe::pair()?;
        let (bridge, bridge_child) = Pipe::pair()?;
        let job = Job::new()?;
        let value = |end: &OwnedHandle| end.as_raw_handle().addr().to_string();
        let mut command = Command::new(&launch.program);
        command
            .args(&launch.args)
            .current_dir(&launch.dir)
            .stdin(Stdio::null())
            .env(env::APP_ID, &launch.app)
            .env(env::SURFACE_FD, value(&surface_child))
            .env(env::BRIDGE_FD, value(&bridge_child))
            .envs(extra.iter().map(|(k, v)| (k, v)));
        let child = {
            // Inheritable only for this spawn, so no other process the desk starts holds them.
            let _inherit = Inheritable::set(&[&surface_child, &bridge_child])?;
            command.spawn()?
        };
        // The child's ends are the child's now: the desk keeps its own.
        drop((surface_child, bridge_child));
        let mut child = child;
        if let Err(err) = job.assign(&child) {
            let _ = child.kill();
            return Err(err);
        }
        let pid = child.id();
        let closers = vec![surface.try_clone()?, bridge.try_clone()?];
        super::bridge::serve(Arc::clone(core), launch.app.clone(), bridge)?;
        let watched = Arc::new(Watched {
            child: Mutex::new(child),
            job,
            asked: AtomicBool::new(false),
            killed: AtomicBool::new(false),
            ended: AtomicBool::new(false),
        });
        watch(Arc::clone(&watched), ended)?;
        Ok(NativeProcess {
            watched,
            pid,
            grace: launch.grace,
            surface: Some(surface),
            closers,
        })
    }

    /// The process id.
    pub fn pid(&self) -> u32 {
        self.pid
    }

    /// The desk's end of the surface connection (once).
    pub fn take_surface(&mut self) -> Option<Pipe> {
        self.surface.take()
    }

    /// Whether the process ended.
    pub fn has_ended(&self) -> bool {
        self.watched.ended.load(Ordering::SeqCst)
    }

    /// Ask it to stop: both connections close, and its job is terminated if it still runs after
    /// its grace.
    pub fn stop(&self) {
        if self.watched.asked.swap(true, Ordering::SeqCst) {
            return;
        }
        for pipe in &self.closers {
            let _ = pipe.shutdown(Shutdown::Both);
        }
        let watched = Arc::clone(&self.watched);
        let grace = self.grace;
        let _ = thread::Builder::new()
            .name("desk-native-stop".to_owned())
            .spawn(move || {
                let until = Instant::now() + grace;
                while Instant::now() < until {
                    if watched.ended.load(Ordering::SeqCst) {
                        return;
                    }
                    thread::sleep(LOOK);
                }
                if !watched.ended.load(Ordering::SeqCst) {
                    watched.kill();
                }
            });
    }

    /// Kill it now (the desk quits, or the person stopped it).
    pub fn kill(&self) {
        self.watched.asked.store(true, Ordering::SeqCst);
        for pipe in &self.closers {
            let _ = pipe.shutdown(Shutdown::Both);
        }
        if !self.watched.ended.load(Ordering::SeqCst) {
            self.watched.kill();
        }
    }
}

impl Drop for NativeProcess {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Watch the process until it ends, then say how.
fn watch(watched: Arc<Watched>, ended: impl FnOnce(Ended) + Send + 'static) -> io::Result<()> {
    thread::Builder::new()
        .name("desk-native-watch".to_owned())
        .spawn(move || {
            let status = loop {
                match watched.child().try_wait() {
                    Ok(Some(status)) => break Some(status),
                    Ok(None) => {}
                    Err(_) => break None,
                }
                thread::sleep(LOOK);
            };
            watched.ended.store(true, Ordering::SeqCst);
            let exit = if watched.killed.load(Ordering::SeqCst) {
                Exit::Signal(9)
            } else {
                Exit::Code(status.and_then(|s| s.code()).unwrap_or(-1))
            };
            ended(Ended {
                exit,
                asked: watched.asked.load(Ordering::SeqCst),
            });
        })
        .map(drop)
}

/// A job object that ends its processes when it is terminated or closed.
struct Job(OwnedHandle);

impl Job {
    fn new() -> io::Result<Job> {
        // SAFETY: an unnamed job with default security.
        let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if job.is_null() {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: a fresh handle this takes once.
        let job = Job(unsafe { std::os::windows::io::FromRawHandle::from_raw_handle(job) });
        // SAFETY: an all-zero limit information is valid; only the flag is set.
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        // The structure's size, which no Windows structure takes past 32 bits.
        let size = u32::try_from(std::mem::size_of_val(&limits)).unwrap_or(u32::MAX);
        // SAFETY: `limits` is the class's struct and outlives the call.
        let set = unsafe {
            SetInformationJobObject(
                job.raw(),
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size,
            )
        };
        if set == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(job)
    }

    fn raw(&self) -> HANDLE {
        self.0.as_raw_handle() as HANDLE
    }

    fn assign(&self, child: &Child) -> io::Result<()> {
        // SAFETY: both handles are open: the job's and the child's process handle.
        if unsafe { AssignProcessToJobObject(self.raw(), child.as_raw_handle() as HANDLE) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    /// End every process in the job; `false` if Windows refused.
    fn terminate(&self) -> bool {
        // SAFETY: the job's handle is open.
        unsafe { TerminateJobObject(self.raw(), TERMINATED) != 0 }
    }
}

/// Handles marked inheritable until dropped.
struct Inheritable<'a>(Vec<&'a OwnedHandle>);

impl<'a> Inheritable<'a> {
    fn set(handles: &[&'a OwnedHandle]) -> io::Result<Inheritable<'a>> {
        let mut marked = Inheritable(Vec::new());
        for handle in handles {
            inherit(handle, true)?;
            marked.0.push(handle);
        }
        Ok(marked)
    }
}

impl Drop for Inheritable<'_> {
    fn drop(&mut self) {
        for handle in &self.0 {
            let _ = inherit(handle, false);
        }
    }
}

fn inherit(handle: &OwnedHandle, on: bool) -> io::Result<()> {
    let flags = if on { HANDLE_FLAG_INHERIT } else { 0 };
    // SAFETY: the handle is open; only its inherit flag changes.
    let set = unsafe {
        SetHandleInformation(handle.as_raw_handle() as HANDLE, HANDLE_FLAG_INHERIT, flags)
    };
    if set == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}
