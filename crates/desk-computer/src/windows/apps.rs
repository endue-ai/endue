//! Apps on Windows are processes that own a visible top-level window. Their `bundle_id` is the
//! executable's file name (`notepad.exe`), which is also what a launch names. Activate restores and
//! brings the main window forward, Hide minimizes the windows, Quit posts `WM_CLOSE` to them, as
//! their Close button does; nothing here ends a process.
#![allow(unsafe_code)]

use std::collections::BTreeMap;
use std::thread;
use std::time::{Duration, Instant};

use ::windows::Win32::Foundation::{
    ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, HWND, LPARAM, WPARAM,
};
use ::windows::Win32::System::Threading::{
    AttachThreadInput, GetCurrentThreadId, GetProcessId, WaitForInputIdle,
};
use ::windows::Win32::UI::Shell::{
    SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    ShellExecuteExW,
};
use ::windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, PostMessageW, SW_MINIMIZE,
    SW_RESTORE, SW_SHOWNORMAL, SetForegroundWindow, ShowWindowAsync, WM_CLOSE,
};
use ::windows::core::{HSTRING, Owned, PCWSTR, w};

use super::launch::{executable, same_program};
use super::screen::{self, Top};
use super::{coords, process};
use crate::apps::{App, AppOp, Launch};
use crate::{Error, ErrorCode, not_found};

/// How long a launched program may take to show a window.
const LAUNCH_WAIT: Duration = Duration::from_secs(30);
const POLL: Duration = Duration::from_millis(100);

fn app(pid: i32, windows: &[&Top], front: i32) -> App {
    let image = process::image(pid);
    App {
        pid,
        name: image
            .as_deref()
            .map(process::display_name)
            .unwrap_or_default(),
        bundle_id: image.as_deref().and_then(process::file_name),
        path: image,
        active: pid == front,
        hidden: !windows.is_empty() && windows.iter().all(|w| w.minimized || w.cloaked),
        regular: windows.iter().any(|w| w.main()),
    }
}

fn front_pid() -> i32 {
    // SAFETY: a plain window query.
    process::of_window(unsafe { GetForegroundWindow() })
}

/// Every process with a visible top-level window, in the order of its frontmost one.
pub(super) fn running() -> Vec<App> {
    let tops = screen::top_level();
    let mut order: Vec<i32> = Vec::new();
    let mut by_pid: BTreeMap<i32, Vec<&Top>> = BTreeMap::new();
    for top in tops.iter().filter(|t| t.pid > 0) {
        by_pid.entry(top.pid).or_default().push(top);
        if !order.contains(&top.pid) {
            order.push(top.pid);
        }
    }
    let front = front_pid();
    order
        .into_iter()
        .map(|pid| app(pid, &by_pid[&pid], front))
        .collect()
}

/// The app of `pid`, with or without windows.
pub(super) fn describe(pid: i32) -> Result<App, Error> {
    process::exists(pid)?;
    let tops = screen::top_level();
    let mine: Vec<&Top> = tops.iter().filter(|t| t.pid == pid).collect();
    Ok(app(pid, &mine, front_pid()))
}

/// Bring a window forward. Windows lets only the foreground process take the foreground, so the
/// call joins the foreground thread's input for the moment it asks.
pub(super) fn bring_forward(hwnd: HWND) -> Result<(), Error> {
    // SAFETY: window and thread queries; the input attachment is undone before returning.
    unsafe {
        let front = GetForegroundWindow();
        let theirs = GetWindowThreadProcessId(front, None);
        let ours = GetCurrentThreadId();
        let attached =
            theirs != 0 && theirs != ours && AttachThreadInput(ours, theirs, true).as_bool();
        let _ = BringWindowToTop(hwnd);
        let ok = SetForegroundWindow(hwnd).as_bool();
        if attached {
            let _ = AttachThreadInput(ours, theirs, false);
        }
        if ok || GetForegroundWindow() == hwnd {
            Ok(())
        } else {
            Err(Error::new(
                ErrorCode::IoError,
                "Windows kept the window from coming forward; it lets only the app in front give the foreground away",
            ))
        }
    }
}

pub(super) fn act(pid: i32, op: AppOp) -> Result<App, Error> {
    process::may_drive(pid, &format!("{} the app of pid {pid}", op.verb()))?;
    let before = describe(pid)?;
    let tops = screen::top_level();
    let windows: Vec<&Top> = tops.iter().filter(|t| t.pid == pid && !t.owned).collect();
    if windows.is_empty() {
        return Err(not_found(format!(
            "the app of pid {pid} has no window to {}",
            op.verb()
        )));
    }
    // SAFETY: each call is one message or show command to a window of the app.
    unsafe {
        match op {
            AppOp::Activate => {
                for window in windows.iter().filter(|w| w.minimized) {
                    let _ = ShowWindowAsync(window.hwnd, SW_RESTORE);
                }
                let main = windows.iter().find(|w| w.main()).unwrap_or(&windows[0]);
                bring_forward(main.hwnd)?;
            }
            AppOp::Hide => {
                for window in &windows {
                    let _ = ShowWindowAsync(window.hwnd, SW_MINIMIZE);
                }
            }
            AppOp::ForceQuit => return AppOp::unforced(),
            AppOp::Quit => {
                for window in &windows {
                    PostMessageW(Some(window.hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)).map_err(
                        |e| {
                            Error::new(
                                ErrorCode::IoError,
                                format!(
                                    "Windows did not ask the app of pid {pid} to close: {}",
                                    e.message()
                                ),
                            )
                        },
                    )?;
                }
                return Ok(before);
            }
        }
    }
    describe(pid)
}

/// The app running `program` with a window, if any.
fn running_program(program: &str) -> Option<App> {
    running()
        .into_iter()
        .find(|app| same_program(app.bundle_id.as_deref(), program))
}

pub(super) fn launch(launch: &Launch) -> Result<App, Error> {
    let program = executable(launch)?;
    if let Some(app) = running_program(&program) {
        return act(app.pid, AppOp::Activate);
    }
    let file = HSTRING::from(program.as_str());
    let mut info = SHELLEXECUTEINFOW {
        cbSize: coords::byte_size::<SHELLEXECUTEINFOW>(),
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_FLAG_NO_UI | SEE_MASK_NOASYNC,
        lpVerb: w!("open"),
        lpFile: PCWSTR(file.as_ptr()),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    // SAFETY: `info` is filled as the call expects; `file` outlives it; the process handle it
    // answers is ours to close.
    let started = unsafe { ShellExecuteExW(&mut info) };
    if let Err(error) = started {
        let missing = [ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND]
            .iter()
            .any(|code| error.code() == code.to_hresult());
        return Err(if missing {
            not_found(format!(
                "no program {program} is installed (App Paths and PATH have none)"
            ))
        } else {
            Error::new(
                ErrorCode::IoError,
                format!("Windows did not launch {program}: {}", error.message()),
            )
        });
    }
    let pid = if info.hProcess.is_invalid() {
        None
    } else {
        // SAFETY: the process handle the shell answered, closed when `process` drops.
        let process = unsafe { Owned::new(info.hProcess) };
        unsafe {
            WaitForInputIdle(
                *process,
                u32::try_from(LAUNCH_WAIT.as_millis()).unwrap_or(u32::MAX),
            );
            i32::try_from(GetProcessId(*process))
                .ok()
                .filter(|pid| *pid != 0)
        }
    };
    // A program may hand its window to another process (a store app's alias, a single instance
    // already running), so look for its pid or its file name until a window shows.
    let deadline = Instant::now() + LAUNCH_WAIT;
    loop {
        let apps = running();
        let found = apps.iter().find(|app| Some(app.pid) == pid).or_else(|| {
            apps.iter()
                .find(|app| same_program(app.bundle_id.as_deref(), &program))
        });
        if let Some(app) = found {
            return Ok(app.clone());
        }
        if Instant::now() >= deadline {
            return Err(Error::new(
                ErrorCode::Timeout,
                format!("{program} showed no window in {LAUNCH_WAIT:?}"),
            ));
        }
        thread::sleep(POLL);
    }
}
