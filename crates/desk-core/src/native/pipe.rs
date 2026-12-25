//! A native app's connection on Windows (ADR 0494): one duplex named pipe, opened for overlapped
//! I/O at both ends so a read waiting on one thread never holds up a write on another, as with a
//! Unix socket. The desk creates the pipe under a name no one can guess, opens the other end
//! itself and checks that its own process holds it, then hands that end to the app's process by
//! inheritance; the app finds its value in `DESK_SURFACE_FD` or `DESK_BRIDGE_FD`. Each call waits
//! for its own I/O, so `Pipe` reads and writes like a stream.
#![allow(unsafe_code)]

use std::io::{self, Read, Write};
use std::net::Shutdown;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
use std::ptr;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use windows_sys::Win32::Foundation::{
    ERROR_BROKEN_PIPE, ERROR_IO_PENDING, ERROR_NO_DATA, ERROR_OPERATION_ABORTED,
    ERROR_PIPE_CONNECTED, ERROR_PIPE_NOT_CONNECTED, GENERIC_READ, GENERIC_WRITE, HANDLE,
    INVALID_HANDLE_VALUE,
};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_FLAG_OVERLAPPED, OPEN_EXISTING,
    PIPE_ACCESS_DUPLEX, ReadFile, WriteFile,
};
use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, GetNamedPipeClientProcessId,
    PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_WAIT,
};
use windows_sys::Win32::System::Threading::CreateEventW;

/// The pipe's buffer each way, in bytes.
const BUFFER: u32 = 64 * 1024;

static PIPES: AtomicU64 = AtomicU64::new(0);

struct Inner {
    handle: OwnedHandle,
    /// The desk's end, which can disconnect the app's.
    server: bool,
    closed: AtomicBool,
}

/// One end of a native app's connection. Clones share the end; `shutdown` closes it for all.
#[derive(Clone)]
pub struct Pipe {
    inner: Arc<Inner>,
}

impl Pipe {
    /// A new connection: the desk's end, and the app's end for its process to inherit.
    pub(crate) fn pair() -> io::Result<(Pipe, OwnedHandle)> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_nanos());
        let n = PIPES.fetch_add(1, Ordering::Relaxed);
        let name = format!(
            r"\\.\pipe\endue-native-{}-{n}-{nanos:x}",
            std::process::id()
        );
        let wide: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
        let open = PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | FILE_FLAG_FIRST_PIPE_INSTANCE;
        let mode = PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS;
        // SAFETY: `wide` is a NUL-terminated name that outlives the call; one instance, default
        // security (the desk's own user).
        let server = unsafe {
            CreateNamedPipeW(wide.as_ptr(), open, mode, 1, BUFFER, BUFFER, 0, ptr::null())
        };
        let server = owned(server)?;
        let access = GENERIC_READ | GENERIC_WRITE;
        // SAFETY: as above; the end is opened by this process, not inheritable until the spawn.
        let client = unsafe {
            CreateFileW(
                wide.as_ptr(),
                access,
                0,
                ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_OVERLAPPED,
                ptr::null_mut(),
            )
        };
        let client = owned(client)?;
        connected(&server)?;
        // Only this process may hold the other end: no one connected first under the name.
        let mut pid = 0u32;
        // SAFETY: `server` is a pipe's server end; `pid` outlives the call.
        if unsafe { GetNamedPipeClientProcessId(raw(&server), &mut pid) } == 0 {
            return Err(io::Error::last_os_error());
        }
        if pid != std::process::id() {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "another process connected to a native app's pipe first",
            ));
        }
        Ok((Pipe::new(server, true), client))
    }

    fn new(handle: OwnedHandle, server: bool) -> Pipe {
        Pipe {
            inner: Arc::new(Inner {
                handle,
                server,
                closed: AtomicBool::new(false),
            }),
        }
    }

    /// The app's end of a connection its process inherited, from its handle's value in `var`
    /// (`DESK_SURFACE_FD` or `DESK_BRIDGE_FD`).
    pub fn inherited(var: desk_env::Number) -> io::Result<Pipe> {
        let handle: usize = var.get().filter(|handle| *handle != 0).ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::NotFound,
                format!("{} names no handle", var.name()),
            )
        })?;
        // SAFETY: the desk put the value of a handle this process inherited in `var`, and this
        // takes it once.
        let handle = unsafe { OwnedHandle::from_raw_handle(handle as RawHandle) };
        Ok(Pipe::new(handle, false))
    }

    /// Another reference to the same end.
    pub fn try_clone(&self) -> io::Result<Pipe> {
        Ok(self.clone())
    }

    /// Close the connection for every clone: waiting reads end, later ones read nothing, and
    /// the desk's end disconnects the app's.
    pub fn shutdown(&self, _how: Shutdown) -> io::Result<()> {
        let inner = &self.inner;
        if inner.closed.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        let handle = raw(&inner.handle);
        // SAFETY: `handle` is open while `inner` lives; both calls only end I/O on it.
        unsafe {
            CancelIoEx(handle, ptr::null());
            if inner.server {
                DisconnectNamedPipe(handle);
            }
        }
        Ok(())
    }

    fn closed(&self) -> bool {
        self.inner.closed.load(Ordering::SeqCst)
    }

    /// Run one overlapped read or write and wait for it: the bytes moved.
    fn io(&self, start: impl FnOnce(HANDLE, *mut u32, *mut OVERLAPPED) -> i32) -> io::Result<u32> {
        let handle = raw(&self.inner.handle);
        // SAFETY: a manual-reset event, unnamed, owned by `event` below.
        let event = owned(unsafe { CreateEventW(ptr::null(), 1, 0, ptr::null()) })?;
        // SAFETY: an all-zero OVERLAPPED is a valid start at offset 0.
        let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
        overlapped.hEvent = raw(&event);
        let mut moved = 0u32;
        if start(handle, &mut moved, &mut overlapped) != 0 {
            return Ok(moved);
        }
        let err = io::Error::last_os_error();
        if code(&err) != Some(ERROR_IO_PENDING) {
            return Err(err);
        }
        // SAFETY: `overlapped` and `event` live until the I/O they describe has ended, which
        // this waits for.
        if unsafe { GetOverlappedResult(handle, &overlapped, &mut moved, 1) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(moved)
    }
}

/// The Win32 error code of `err`: `raw_os_error` holds `GetLastError`'s 32 bits as an `i32`.
fn code(err: &io::Error) -> Option<u32> {
    err.raw_os_error().map(i32::cast_unsigned)
}

/// Whether `err` means the other end is gone or this one was shut down.
fn ended(err: &io::Error) -> bool {
    code(err).is_some_and(|code| {
        [
            ERROR_BROKEN_PIPE,
            ERROR_PIPE_NOT_CONNECTED,
            ERROR_NO_DATA,
            ERROR_OPERATION_ABORTED,
        ]
        .contains(&code)
    })
}

/// The bytes a read or write moved, which `len` bounds: exact, since Windows's usize has at least
/// 32 bits.
fn moved(n: u32) -> usize {
    usize::try_from(n).unwrap_or(usize::MAX)
}

impl Read for &Pipe {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.closed() || buf.is_empty() {
            return Ok(0);
        }
        let len = u32::try_from(buf.len()).unwrap_or(u32::MAX);
        let read = self.io(|handle, moved, overlapped| {
            // SAFETY: `buf` holds `len` bytes and outlives the I/O, which `io` waits for.
            unsafe { ReadFile(handle, buf.as_mut_ptr(), len, moved, overlapped) }
        });
        match read {
            Ok(n) => Ok(moved(n)),
            Err(err) if ended(&err) => Ok(0),
            Err(err) => Err(err),
        }
    }
}

impl Write for &Pipe {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if self.closed() {
            return Err(io::ErrorKind::BrokenPipe.into());
        }
        let len = u32::try_from(buf.len()).unwrap_or(u32::MAX);
        let written = self.io(|handle, moved, overlapped| {
            // SAFETY: `buf` holds `len` bytes and outlives the I/O, which `io` waits for.
            unsafe { WriteFile(handle, buf.as_ptr(), len, moved, overlapped) }
        });
        match written {
            Ok(n) => Ok(moved(n)),
            Err(err) if ended(&err) => Err(io::ErrorKind::BrokenPipe.into()),
            Err(err) => Err(err),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Read for Pipe {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        (&*self).read(buf)
    }
}

impl Write for Pipe {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        (&*self).write(buf)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn raw(handle: &OwnedHandle) -> HANDLE {
    handle.as_raw_handle() as HANDLE
}

/// A handle a call returned, or the error it set.
fn owned(handle: HANDLE) -> io::Result<OwnedHandle> {
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: a fresh handle the caller owns and passes on once.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle as RawHandle) })
}

/// Wait for the client of an overlapped server end: here it is already there.
fn connected(server: &OwnedHandle) -> io::Result<()> {
    let handle = raw(server);
    // SAFETY: a manual-reset event, unnamed, owned by `event` below.
    let event = owned(unsafe { CreateEventW(ptr::null(), 1, 0, ptr::null()) })?;
    // SAFETY: an all-zero OVERLAPPED with its event.
    let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
    overlapped.hEvent = raw(&event);
    // SAFETY: `overlapped` outlives the call and any wait below.
    if unsafe { ConnectNamedPipe(handle, &mut overlapped) } != 0 {
        return Ok(());
    }
    let err = io::Error::last_os_error();
    match code(&err) {
        Some(ERROR_PIPE_CONNECTED) => Ok(()),
        Some(ERROR_IO_PENDING) => {
            let mut moved = 0u32;
            // SAFETY: as above; this waits for the connect to end.
            if unsafe { GetOverlappedResult(handle, &overlapped, &mut moved, 1) } == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        }
        _ => Err(err),
    }
}
