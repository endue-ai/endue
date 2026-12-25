//! Core Audio's sound devices on macOS: the output devices (ADR 0660) and the microphones (ADR 0931),
//! those with a stream that way that the system does not hide, each by its UID and name, the default
//! one, and setting it. The public HAL calls only, no private framework. This module is allowed `unsafe` (the workspace
//! denies it elsewhere) for the C calls; nothing unsafe leaves it.
#![allow(unsafe_code)]

use std::ffi::{c_char, c_void};

use super::{Choice, Choices, not_listed};
use crate::{Error, ErrorCode};

/// A property's address.
#[repr(C)]
struct Address {
    selector: u32,
    scope: u32,
    element: u32,
}

const fn code(four: &[u8; 4]) -> u32 {
    u32::from_be_bytes(*four)
}

/// `kAudioObjectSystemObject`.
const SYSTEM: u32 = 1;
const GLOBAL: u32 = code(b"glob");
const OUTPUT: u32 = code(b"outp");
const INPUT: u32 = code(b"inpt");
const MAIN: u32 = 0;
/// `kAudioHardwarePropertyDevices`, `kAudioHardwarePropertyDefaultOutputDevice`,
/// `kAudioHardwarePropertyDefaultInputDevice`.
const DEVICES: u32 = code(b"dev#");
const DEFAULT_OUTPUT: u32 = code(b"dOut");
const DEFAULT_INPUT: u32 = code(b"dIn ");
/// `kAudioDevicePropertyStreams`, `kAudioDevicePropertyDeviceUID`, `kAudioObjectPropertyName`,
/// `kAudioDevicePropertyIsHidden`.
const STREAMS: u32 = code(b"stm#");
const UID: u32 = code(b"uid ");
const NAME: u32 = code(b"lnam");
const HIDDEN: u32 = code(b"hidn");
/// `kCFStringEncodingUTF8`.
const UTF8: u32 = 0x0800_0100;

type CfString = *const c_void;

/// Which way sound goes through a device: the scope of its streams and the system's default.
#[derive(Clone, Copy)]
struct Way {
    scope: u32,
    default: u32,
    /// What `not_found` and a failure call the list and the device.
    list: &'static str,
    device: &'static str,
}

const OUT: Way = Way {
    scope: OUTPUT,
    default: DEFAULT_OUTPUT,
    list: "sound outputs",
    device: "output",
};
const IN: Way = Way {
    scope: INPUT,
    default: DEFAULT_INPUT,
    list: "microphones",
    device: "microphone",
};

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
    fn AudioObjectSetPropertyData(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: u32,
        data: *const c_void,
    ) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFStringGetLength(string: CfString) -> isize;
    fn CFStringGetMaximumSizeForEncoding(length: isize, encoding: u32) -> isize;
    fn CFStringGetCString(string: CfString, buffer: *mut c_char, size: isize, encoding: u32) -> u8;
    fn CFRelease(object: *const c_void);
}

fn address(selector: u32, scope: u32) -> Address {
    Address {
        selector,
        scope,
        element: MAIN,
    }
}

/// The size in bytes of a property, `None` when the object has none.
fn size_of_property(object: u32, address: &Address) -> Option<u32> {
    let mut size = 0u32;
    // SAFETY: the address lives through the call; size is written.
    let status =
        unsafe { AudioObjectGetPropertyDataSize(object, address, 0, std::ptr::null(), &mut size) };
    (status == 0).then_some(size)
}

/// A 32-bit property.
fn u32_of(object: u32, selector: u32) -> Option<u32> {
    let address = address(selector, GLOBAL);
    let mut value = 0u32;
    let mut size = 4u32;
    // SAFETY: value holds the 4 bytes Core Audio is told.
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

/// Every audio device's id.
fn devices() -> Result<Vec<u32>, Error> {
    let failed = || Error::new(ErrorCode::IoError, "Core Audio listed no devices");
    let address = address(DEVICES, GLOBAL);
    let size = size_of_property(SYSTEM, &address).ok_or_else(failed)?;
    let mut ids = vec![0u32; usize::try_from(size).map_err(|_| failed())? / 4];
    let mut size = u32::try_from(ids.len() * 4).map_err(|_| failed())?;
    // SAFETY: ids holds `size` bytes, and Core Audio writes at most that many.
    let status = unsafe {
        AudioObjectGetPropertyData(
            SYSTEM,
            &address,
            0,
            std::ptr::null(),
            &mut size,
            ids.as_mut_ptr().cast(),
        )
    };
    if status != 0 {
        return Err(failed());
    }
    ids.truncate(usize::try_from(size).map_err(|_| failed())? / 4);
    Ok(ids)
}

/// A string property, released after it is copied.
fn string_of(object: u32, selector: u32) -> Option<String> {
    let address = address(selector, GLOBAL);
    let mut string: CfString = std::ptr::null();
    let mut size = u32::try_from(size_of::<CfString>()).ok()?;
    // SAFETY: string holds one pointer, the size Core Audio is told; it hands back an owned string.
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            &address,
            0,
            std::ptr::null(),
            &mut size,
            (&raw mut string).cast(),
        )
    };
    if status != 0 || string.is_null() {
        return None;
    }
    let text = rust_string(string);
    // SAFETY: the string is ours to release, once.
    unsafe { CFRelease(string) };
    text.filter(|text| !text.is_empty())
}

/// A CFString's text.
fn rust_string(string: CfString) -> Option<String> {
    // SAFETY: string is a live CFString; the buffer holds the size asked for.
    unsafe {
        let most = CFStringGetMaximumSizeForEncoding(CFStringGetLength(string), UTF8) + 1;
        let mut buffer = vec![0u8; usize::try_from(most).ok()?];
        if CFStringGetCString(string, buffer.as_mut_ptr().cast(), most, UTF8) == 0 {
            return None;
        }
        let end = buffer.iter().position(|b| *b == 0)?;
        buffer.truncate(end);
        String::from_utf8(buffer).ok()
    }
}

/// Whether a device carries sound that way: it has such a stream and is not hidden.
fn carries(device: u32, way: Way) -> bool {
    let streams = size_of_property(device, &address(STREAMS, way.scope)).is_some_and(|s| s > 0);
    streams && u32_of(device, HIDDEN) != Some(1)
}

/// The devices of a way with their UIDs and the default one's, and each one's id.
fn listed(way: Way) -> Result<(Choices, Vec<u32>), Error> {
    let mut choices = Choices::default();
    let mut ids = Vec::new();
    let default = u32_of(SYSTEM, way.default);
    for device in devices()?.into_iter().filter(|d| carries(*d, way)) {
        let Some(id) = string_of(device, UID) else {
            continue;
        };
        let name = string_of(device, NAME).unwrap_or_else(|| id.clone());
        if default == Some(device) {
            choices.current = Some(id.clone());
        }
        choices.list.push(Choice { id, name });
        ids.push(device);
    }
    Ok((choices, ids))
}

pub(crate) fn outputs() -> Result<Choices, Error> {
    listed(OUT).map(|(choices, _)| choices)
}

pub(crate) fn set_output(uid: &str) -> Result<(), Error> {
    pick(OUT, uid)
}

pub(crate) fn microphones() -> Result<Choices, Error> {
    listed(IN).map(|(choices, _)| choices)
}

pub(crate) fn set_microphone(uid: &str) -> Result<(), Error> {
    pick(IN, uid)
}

/// Make the device of `uid` the system's default that way.
fn pick(way: Way, uid: &str) -> Result<(), Error> {
    let (choices, ids) = listed(way)?;
    let Some(at) = choices.list.iter().position(|c| c.id == uid) else {
        return not_listed(way.list, uid);
    };
    let device = ids[at];
    let address = address(way.default, GLOBAL);
    // SAFETY: device is the 4 bytes Core Audio is told.
    let status = unsafe {
        AudioObjectSetPropertyData(
            SYSTEM,
            &address,
            0,
            std::ptr::null(),
            4,
            (&raw const device).cast(),
        )
    };
    if status != 0 {
        let why = format!("Core Audio did not change the {} ({status})", way.device);
        return Err(Error::new(ErrorCode::IoError, why));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reading changes nothing: the list holds the default output when there is one.
    #[test]
    fn the_outputs_and_the_microphones_are_listed_with_the_default_among_them() {
        for choices in [outputs(), microphones()].into_iter().flatten() {
            if let Some(current) = &choices.current {
                assert!(choices.has(current), "{choices:?}");
            }
            assert!(
                choices
                    .list
                    .iter()
                    .all(|c| !c.id.is_empty() && !c.name.is_empty())
            );
        }
    }

    #[test]
    fn a_microphone_the_system_does_not_list_is_not_found_and_changes_nothing() {
        let Ok(before) = microphones() else { return };
        let none = set_microphone("no-such-microphone").unwrap_err();
        assert_eq!(none.code, ErrorCode::NotFound);
        assert!(none.message.contains("microphones"), "{}", none.message);
        assert_eq!(microphones().unwrap().current, before.current);
    }
}
