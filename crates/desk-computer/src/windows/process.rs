//! Processes: whether one runs, its executable, and its integrity level. Every query opens the
//! process with `PROCESS_QUERY_LIMITED_INFORMATION`, which Windows grants for any process the user
//! runs, elevated ones included; only the token of an elevated one stays closed.
#![allow(unsafe_code)]

use std::path::Path;

use ::windows::Win32::Foundation::{HANDLE, HWND};
use ::windows::Win32::Security::{
    GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TOKEN_MANDATORY_LABEL,
    TOKEN_QUERY, TokenIntegrityLevel,
};
use ::windows::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use ::windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
use ::windows::core::{Owned, PWSTR};

use super::integrity;
use crate::{Error, not_found};

fn open(pid: i32) -> Option<Owned<HANDLE>> {
    let pid = u32::try_from(pid).ok().filter(|pid| *pid != 0)?;
    // SAFETY: opens a handle we own and close on drop.
    unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }
        .ok()
        .map(|handle| unsafe { Owned::new(handle) })
}

/// `not_found` unless a process runs with `pid`.
pub(super) fn exists(pid: i32) -> Result<(), Error> {
    open(pid)
        .map(|_| ())
        .ok_or_else(|| not_found(format!("no app runs with pid {pid}")))
}

/// The full path of the process's executable.
pub(super) fn image(pid: i32) -> Option<String> {
    let process = open(pid)?;
    let mut buffer = vec![0u16; 1024];
    let mut size = u32::try_from(buffer.len()).unwrap_or(0);
    // SAFETY: `buffer` holds `size` UTF-16 units; the call writes the length back.
    unsafe {
        QueryFullProcessImageNameW(
            *process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut size,
        )
    }
    .ok()?;
    Some(String::from_utf16_lossy(
        buffer.get(..usize::try_from(size).ok()?)?,
    ))
}

/// The executable's file name, `notepad.exe`: what an app reports as its `bundle_id`.
pub(super) fn file_name(path: &str) -> Option<String> {
    Path::new(path)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
}

/// Its name for people: the file name without `.exe`.
pub(super) fn display_name(path: &str) -> String {
    Path::new(path)
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// The process that owns a window.
pub(super) fn of_window(hwnd: HWND) -> i32 {
    let mut pid = 0u32;
    // SAFETY: a window handle (a stale one answers 0) and a valid out-pointer.
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    i32::try_from(pid).unwrap_or(0)
}

/// The integrity level of a process's token, `None` when the token cannot be read.
fn level(process: HANDLE) -> Option<u32> {
    let mut token = HANDLE::default();
    // SAFETY: a process handle and a valid out-pointer for a token we own and close.
    unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) }.ok()?;
    // SAFETY: `token` was just opened.
    let token = unsafe { Owned::new(token) };
    let mut size = 0u32;
    // SAFETY: asks for the size first, with no buffer.
    let _ = unsafe { GetTokenInformation(*token, TokenIntegrityLevel, None, 0, &mut size) };
    if size == 0 {
        return None;
    }
    // u64 words keep the label's pointers aligned.
    let mut buffer = vec![0u64; usize::try_from(size).ok()?.div_ceil(8)];
    // SAFETY: `buffer` holds at least `size` bytes.
    unsafe {
        GetTokenInformation(
            *token,
            TokenIntegrityLevel,
            Some(buffer.as_mut_ptr().cast()),
            size,
            &mut size,
        )
    }
    .ok()?;
    // SAFETY: the buffer now starts with a TOKEN_MANDATORY_LABEL whose SID points inside it; the
    // level is the SID's last sub-authority.
    unsafe {
        let label = &*buffer.as_ptr().cast::<TOKEN_MANDATORY_LABEL>();
        let sid = label.Label.Sid;
        let count = *GetSidSubAuthorityCount(sid);
        if count == 0 {
            return None;
        }
        Some(*GetSidSubAuthority(sid, u32::from(count) - 1))
    }
}

/// This process's integrity level; medium when it cannot be read.
pub(super) fn our_level() -> u32 {
    // SAFETY: the pseudo handle of this process, which needs no closing.
    level(unsafe { GetCurrentProcess() }).unwrap_or(integrity::MEDIUM)
}

/// `permission_denied` when the process `pid` runs above this one's integrity level.
pub(super) fn may_drive(pid: i32, what: &str) -> Result<(), Error> {
    let ours = our_level();
    let theirs = match open(pid) {
        Some(process) => level(*process),
        None => return exists(pid),
    };
    integrity::check(ours, theirs, pid, what)
}

/// This executable's file name.
pub(super) fn own_file_name() -> Option<String> {
    std::env::current_exe()
        .ok()
        .and_then(|path| path.file_name().map(|n| n.to_string_lossy().into_owned()))
}
