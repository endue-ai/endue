//! macOS's own calls for reading the room (ADR 0630). This module is allowed `unsafe` (the
//! workspace denies it elsewhere) for the C calls; nothing unsafe leaves it.
//!
//! - Input timers: CoreGraphics's seconds since the last event of the combined session, any input
//!   or a key press. No permission is needed.
//! - The microphone: Core Audio's process objects (macOS 14 and later): another process than the
//!   desk and its helpers whose input runs. Older systems answer `None`.
//! - The camera: CoreMediaIO's video devices, any of them running somewhere.
//! - The screen captured: CoreGraphics's screen-watcher flag, a private call looked up at run time,
//!   so a system without it answers `None` and nothing breaks.
//! - Locked: the session dictionary's `CGSSessionScreenIsLocked` (ADR 0631); asleep: the main
//!   display asleep.
//! - Where sound goes: the default output device's transport and data source (`output`, ADR 0632).
#![allow(unsafe_code)]

mod output;

use std::ffi::{c_char, c_int, c_void};
use std::sync::OnceLock;

use super::{Readings, Sensor, seconds};

/// A property's address for Core Audio and CoreMediaIO, which share its layout.
#[repr(C)]
struct Address {
    selector: u32,
    scope: u32,
    element: u32,
}

const fn code(four: &[u8; 4]) -> u32 {
    u32::from_be_bytes(*four)
}

/// `kAudioObjectSystemObject` and `kCMIOObjectSystemObject`.
const SYSTEM: u32 = 1;
const GLOBAL: u32 = code(b"glob");
const MAIN: u32 = 0;
/// `kAudioHardwarePropertyProcessObjectList`.
const PROCESSES: u32 = code(b"prs#");
/// `kAudioProcessPropertyPID`.
const PROCESS_PID: u32 = code(b"ppid");
/// `kAudioProcessPropertyIsRunningInput`.
const PROCESS_INPUT: u32 = code(b"piri");
/// `kCMIOHardwarePropertyDevices`.
const DEVICES: u32 = code(b"dev#");
/// `kCMIODevicePropertyDeviceIsRunningSomewhere`.
const RUNNING_SOMEWHERE: u32 = code(b"gone");
/// `kCGEventSourceStateCombinedSessionState`, `kCGAnyInputEventType`, `kCGEventKeyDown`.
const COMBINED: i32 = 0;
const ANY_INPUT: u32 = u32::MAX;
const KEY_DOWN: u32 = 10;

#[link(name = "CoreAudio", kind = "framework")]
unsafe extern "C" {
    fn AudioObjectGetPropertyDataSize(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
    ) -> i32;
    fn AudioObjectGetPropertyData(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
        data: *mut c_void,
    ) -> i32;
}

#[link(name = "CoreMediaIO", kind = "framework")]
unsafe extern "C" {
    fn CMIOObjectGetPropertyDataSize(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
    ) -> i32;
    fn CMIOObjectGetPropertyData(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: u32,
        used: *mut u32,
        data: *mut c_void,
    ) -> i32;
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(state: i32, event_type: u32) -> f64;
    fn CGSessionCopyCurrentDictionary() -> *const c_void;
    fn CGMainDisplayID() -> u32;
    fn CGDisplayIsAsleep(display: u32) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFStringCreateWithCString(
        alloc: *const c_void,
        text: *const c_char,
        encoding: u32,
    ) -> *const c_void;
    fn CFDictionaryGetValue(dictionary: *const c_void, key: *const c_void) -> *const c_void;
    fn CFGetTypeID(object: *const c_void) -> usize;
    fn CFBooleanGetTypeID() -> usize;
    fn CFBooleanGetValue(boolean: *const c_void) -> u8;
    fn CFRelease(object: *const c_void);
}

/// `kCFStringEncodingUTF8`.
const UTF8: u32 = 0x0800_0100;

/// macOS's own calls.
#[derive(Debug)]
pub struct Mac {
    me: i32,
}

impl Mac {
    pub fn new() -> Self {
        Self {
            me: i32::try_from(std::process::id()).unwrap_or(i32::MAX),
        }
    }
}

impl Sensor for Mac {
    fn read(&self) -> Readings {
        Readings {
            idle: since(ANY_INPUT),
            key_idle: since(KEY_DOWN),
            microphone: microphone(self.me),
            camera: camera(),
            screen_captured: screen_watched(),
            presenting: None,
            locked: locked(),
            asleep: asleep(),
            output: output::read(),
        }
    }
}

fn since(event_type: u32) -> Option<std::time::Duration> {
    // SAFETY: a pure query of the window server's timers.
    seconds(unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED, event_type) })
}

fn address(selector: u32) -> Address {
    Address {
        selector,
        scope: GLOBAL,
        element: MAIN,
    }
}

/// The bytes of one 32-bit property value.
const WORD: u32 = 4;

/// How many 32-bit values `bytes` bytes hold.
fn words(bytes: u32) -> Option<usize> {
    Some(usize::try_from(bytes).ok()? / size_of::<u32>())
}

/// The object ids a Core Audio list property holds; `None` when the system has no such property.
fn audio_ids(object: u32, selector: u32) -> Option<Vec<u32>> {
    let address = address(selector);
    let mut size = 0u32;
    // SAFETY: the address lives through the call; size is written.
    let status =
        unsafe { AudioObjectGetPropertyDataSize(object, &address, 0, std::ptr::null(), &mut size) };
    if status != 0 {
        return None;
    }
    let mut ids = vec![0u32; words(size)?];
    let mut size = u32::try_from(ids.len() * size_of::<u32>()).ok()?;
    // SAFETY: ids holds `size` bytes, and Core Audio writes at most that many.
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            &address,
            0,
            std::ptr::null(),
            &mut size,
            ids.as_mut_ptr().cast(),
        )
    };
    if status != 0 {
        return None;
    }
    ids.truncate(words(size)?);
    Some(ids)
}

/// A 32-bit property of a Core Audio object.
fn audio_u32(object: u32, selector: u32) -> Option<u32> {
    let address = address(selector);
    let mut value = 0u32;
    let mut size = WORD;
    // SAFETY: value holds 4 bytes, the size Core Audio is told.
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            &address,
            0,
            std::ptr::null(),
            &mut size,
            (&raw mut value).cast(),
        )
    };
    (status == 0).then_some(value)
}

/// Whether a process other than the desk and its helpers captures from an input now.
fn microphone(me: i32) -> Option<bool> {
    let processes = audio_ids(SYSTEM, PROCESSES)?;
    Some(processes.into_iter().any(|process| {
        let pid = audio_u32(process, PROCESS_PID).and_then(|pid| i32::try_from(pid).ok());
        let input = audio_u32(process, PROCESS_INPUT).is_some_and(|on| on != 0);
        input && pid.is_some_and(|pid| pid != me && parent(pid) != Some(me))
    }))
}

/// The parent of `pid`, from the kernel's process table.
fn parent(pid: i32) -> Option<i32> {
    let mut info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
    let size = c_int::try_from(size_of::<libc::proc_bsdinfo>()).ok()?;
    // SAFETY: info is a zeroed proc_bsdinfo of `size` bytes, which the call fills.
    let read =
        unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDTBSDINFO, 0, (&raw mut info).cast(), size) };
    if read != size {
        return None;
    }
    i32::try_from(info.pbi_ppid).ok()
}

/// Whether any video device runs, for anyone.
fn camera() -> Option<bool> {
    let devices_at = address(DEVICES);
    let mut size = 0u32;
    // SAFETY: the address lives through the call; size is written.
    let status = unsafe {
        CMIOObjectGetPropertyDataSize(SYSTEM, &devices_at, 0, std::ptr::null(), &mut size)
    };
    if status != 0 {
        return None;
    }
    let mut devices = vec![0u32; words(size)?];
    let mut used = 0u32;
    let room = u32::try_from(devices.len() * size_of::<u32>()).ok()?;
    // SAFETY: devices holds `room` bytes; CoreMediaIO writes at most that many.
    let status = unsafe {
        CMIOObjectGetPropertyData(
            SYSTEM,
            &devices_at,
            0,
            std::ptr::null(),
            room,
            &mut used,
            devices.as_mut_ptr().cast(),
        )
    };
    if status != 0 {
        return None;
    }
    devices.truncate(words(used)?);
    let running_at = address(RUNNING_SOMEWHERE);
    Some(devices.into_iter().any(|device| {
        let mut running = 0u32;
        let mut used = 0u32;
        // SAFETY: running holds 4 bytes, the room CoreMediaIO is given.
        let status = unsafe {
            CMIOObjectGetPropertyData(
                device,
                &running_at,
                0,
                std::ptr::null(),
                WORD,
                &mut used,
                (&raw mut running).cast(),
            )
        };
        status == 0 && running != 0
    }))
}

type Watcher = unsafe extern "C" fn() -> bool;

/// CoreGraphics's screen-watcher flag, where this system has it.
fn screen_watched() -> Option<bool> {
    static WATCHER: OnceLock<Option<Watcher>> = OnceLock::new();
    let watcher = WATCHER.get_or_init(|| {
        let name = c"CGSIsScreenWatcherPresent";
        // SAFETY: a lookup by a NUL-terminated name in what the process has loaded.
        let found = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr().cast::<c_char>()) };
        // SAFETY: when present, the symbol is a C function taking nothing and answering a bool.
        (!found.is_null()).then(|| unsafe { std::mem::transmute::<*mut c_void, Watcher>(found) })
    });
    // SAFETY: the function takes nothing and only reads the window server's state.
    watcher.map(|watched| unsafe { watched() })
}

/// Whether the session's screen is locked; `None` outside a window server session.
fn locked() -> Option<bool> {
    // SAFETY: the Copy rule: the dictionary is ours to release; null outside a GUI session.
    let session = unsafe { CGSessionCopyCurrentDictionary() };
    if session.is_null() {
        return None;
    }
    // SAFETY: a C string literal, copied into a CFString we release.
    let key = unsafe {
        CFStringCreateWithCString(std::ptr::null(), c"CGSSessionScreenIsLocked".as_ptr(), UTF8)
    };
    let locked = (!key.is_null()).then(|| {
        // SAFETY: both are live CF objects; the value is borrowed from the dictionary.
        let value = unsafe { CFDictionaryGetValue(session, key) };
        // SAFETY: the value is checked to be a CFBoolean before it is read.
        let on = !value.is_null()
            && unsafe { CFGetTypeID(value) == CFBooleanGetTypeID() }
            && unsafe { CFBooleanGetValue(value) } != 0;
        // SAFETY: the key was created above.
        unsafe { CFRelease(key) };
        on
    });
    // SAFETY: the dictionary was copied above.
    unsafe { CFRelease(session) };
    locked
}

/// Whether the main display sleeps.
fn asleep() -> Option<bool> {
    // SAFETY: plain queries of the display list.
    Some(unsafe { CGDisplayIsAsleep(CGMainDisplayID()) } != 0)
}
