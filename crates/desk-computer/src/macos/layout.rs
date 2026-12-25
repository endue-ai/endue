//! The keys of the keyboard layout in use (ADR 0899), from Text Input Sources: a shortcut presses
//! the key that types its letter here, with Command held, as the person's own hands would. An input
//! method such as Korean answers the Latin layout its shortcuts use. TIS answers on the main
//! thread only, so the read is sent there and waited for a short while; without an answer the US
//! layout's keys stand, as before.

use std::ffi::c_void;
use std::ptr::NonNull;
use std::sync::{Mutex, mpsc};
use std::time::{Duration, Instant};

use dispatch2::DispatchQueue;
use objc2::MainThreadMarker;
use objc2_core_foundation::{CFData, CFRetained, CFString, CFType};

use crate::keys::Layout;

/// How long a read waits for the main thread.
const WAIT: Duration = Duration::from_millis(500);
/// How long an answer stands: the person may change the layout, but not between a key's press and
/// its release.
const KEEP: Duration = Duration::from_secs(2);
/// The key codes of an ANSI, ISO or JIS keyboard's characters: letters, digits and symbols.
const CODES: std::ops::RangeInclusive<u16> = 0..=0x5E;
/// `kUCKeyActionDisplay`: what a key shows, pressing nothing.
const DISPLAY: u16 = 3;
/// `kUCKeyTranslateNoDeadKeysMask`.
const NO_DEAD_KEYS: u32 = 1;
/// `cmdKey` and `shiftKey` as `UCKeyTranslate` takes them: shifted down by eight bits.
const COMMAND: u32 = 1;
const SHIFT: u32 = 2;

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    static kTISPropertyUnicodeKeyLayoutData: &'static CFString;
    fn TISCopyCurrentASCIICapableKeyboardLayoutInputSource() -> *mut CFType;
    fn TISGetInputSourceProperty(source: &CFType, key: &CFString) -> *const CFData;
    fn LMGetKbdType() -> u8;
    fn UCKeyTranslate(
        layout: *const c_void,
        code: u16,
        action: u16,
        modifiers: u32,
        keyboard: u32,
        options: u32,
        dead: *mut u32,
        room: usize,
        length: *mut usize,
        text: *mut u16,
    ) -> i32;
}

/// The character `code` types on `layout` with `modifiers`, if it types one.
fn typed(layout: &CFData, keyboard: u32, code: u16, modifiers: u32) -> Option<char> {
    let mut dead = 0u32;
    let mut length = 0usize;
    let mut text = [0u16; 4];
    // SAFETY: `layout` holds the UCKeyboardLayout the system made and stays alive for the call; the
    // out-pointers are valid and `room` is the buffer's own length.
    let status = unsafe {
        UCKeyTranslate(
            layout.byte_ptr().cast::<c_void>(),
            code,
            DISPLAY,
            modifiers,
            keyboard,
            NO_DEAD_KEYS,
            &mut dead,
            text.len(),
            &mut length,
            text.as_mut_ptr(),
        )
    };
    let text = text.get(..length).filter(|_| status == 0)?;
    let mut chars = char::decode_utf16(text.iter().copied());
    match (chars.next(), chars.next()) {
        (Some(Ok(c)), None) if !c.is_control() && !c.is_whitespace() => Some(c),
        _ => None,
    }
}

fn read(_: MainThreadMarker) -> Option<Layout> {
    // SAFETY: a copy function that takes nothing; the +1 source it answers is taken over.
    let source = NonNull::new(unsafe { TISCopyCurrentASCIICapableKeyboardLayoutInputSource() })
        .map(|source| unsafe { CFRetained::from_raw(source) })?;
    // SAFETY: a live input source and the framework's own key; the data it answers belongs to the
    // source, which outlives this function's use of it.
    let layout =
        unsafe { TISGetInputSourceProperty(&source, kTISPropertyUnicodeKeyLayoutData).as_ref() }?;
    // SAFETY: takes nothing and reads the keyboard's type.
    let keyboard = u32::from(unsafe { LMGetKbdType() });
    let keys = CODES
        .map(|code| {
            let plain = typed(layout, keyboard, code, COMMAND);
            // With Command some layouts drop Shift: what Shift alone types is the symbol's key.
            let shifted = typed(layout, keyboard, code, SHIFT);
            (code, plain, shifted)
        })
        .collect();
    Some(Layout::new(keys)).filter(Layout::is_usable)
}

/// The last layout read, and when.
static LAST: Mutex<Option<(Instant, Option<Layout>)>> = Mutex::new(None);

/// The key to press for the chord's key `c`, and whether with Shift, on the layout in use.
pub(super) fn press(c: char, shift: bool) -> Option<(u16, bool)> {
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if last.as_ref().is_none_or(|(at, _)| at.elapsed() >= KEEP) {
        *last = Some((Instant::now(), current()));
    }
    last.as_ref()?.1.as_ref()?.press(c, shift)
}

fn current() -> Option<Layout> {
    if let Some(mtm) = MainThreadMarker::new() {
        return read(mtm);
    }
    let (send, receive) = mpsc::channel();
    DispatchQueue::main().exec_async(move || {
        // SAFETY: a block the main queue runs is on the main thread.
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let _ = send.send(read(mtm));
    });
    receive.recv_timeout(WAIT).unwrap_or_default()
}
