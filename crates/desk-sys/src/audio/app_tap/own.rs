//! The microphone made of this process's own sound (`audio::own`, ADR 0966), and what Core Audio
//! tells of who listens to whom. A public tap that mutes this process for the room, in a public
//! aggregate device that holds nothing else, which every app sees as a microphone.
//!
//! Allowed `unsafe` as its parent is: each block calls a function with what Core Audio documents.
#![allow(unsafe_code)]

use std::ffi::CStr;
use std::io::{Read, Write};
use std::ptr::NonNull;
use std::sync::{Arc, Mutex};

use objc2::AnyThread;
use objc2_core_audio::{
    AudioHardwareCreateAggregateDevice, AudioHardwareCreateProcessTap,
    AudioHardwareDestroyAggregateDevice, AudioHardwareDestroyProcessTap, AudioObjectID,
    CATapDescription, CATapMuteBehavior, kAudioAggregateDeviceIsPrivateKey,
    kAudioAggregateDeviceNameKey, kAudioAggregateDeviceTapAutoStartKey,
    kAudioAggregateDeviceTapListKey, kAudioAggregateDeviceUIDKey,
    kAudioDevicePropertyDeviceIsRunningSomewhere, kAudioHardwarePropertyDefaultInputDevice,
    kAudioHardwarePropertyTranslatePIDToProcessObject, kAudioObjectPropertyName,
    kAudioObjectPropertyScopeInput, kAudioProcessPropertyBundleID, kAudioProcessPropertyDevices,
    kAudioProcessPropertyIsRunningInput, kAudioProcessPropertyIsRunningOutput,
    kAudioProcessPropertyPID, kAudioSubTapDriftCompensationKey, kAudioSubTapUIDKey,
    kAudioTapPropertyUID,
};
use objc2_core_foundation::{CFArray, CFDictionary, CFNumber, CFString, CFType};
use objc2_foundation::{NSArray, NSNumber, NSString};

use super::failed;
use super::objects::{SYSTEM, device_with, get, list, process_objects, string};
use crate::audio::own::{Floats, Jitter};
use crate::audio::speaker::{OutputDevice, Pull};
use crate::audio::system_out::SystemOutput;
use crate::{Error, ErrorCode};

/// The process a call's sound comes out of, whichever app shows the call.
const CALLS: &str = "com.apple.avconferenced";

/// Whether this macOS can make such a microphone.
pub fn here() -> bool {
    objc2::available!(macos = 14.2)
}

/// Be the microphone `name` until `input` ends: say the rate on `ready`, then play what comes.
pub fn serve(
    name: &str,
    uid: &str,
    mut input: impl Read,
    mut ready: impl Write,
) -> Result<(), Error> {
    if !here() {
        let why = "a microphone of the desk's own needs macOS 14.2 or later";
        return Err(Error::new(ErrorCode::Unsupported, why));
    }
    let _own = Own::open(name, uid)?;
    let jitter: Arc<Mutex<Option<Jitter>>> = Arc::default();
    let playing = Arc::clone(&jitter);
    // Silence counts as playing: the device runs from its first moment to its last.
    let pull: Pull = Box::new(move |out| match playing.lock() {
        Ok(mut jitter) => match jitter.as_mut() {
            Some(jitter) => jitter.fill(out),
            None => out.fill(0.0),
        },
        Err(_) => out.fill(0.0),
    });
    let (_stream, rate) = SystemOutput::default().open(pull)?;
    if let Ok(mut jitter) = jitter.lock() {
        *jitter = Some(Jitter::new(rate));
    }
    let broken = |e: std::io::Error| Error::new(ErrorCode::IoError, format!("her voice: {e}"));
    writeln!(ready, "{rate}").map_err(broken)?;
    ready.flush().map_err(broken)?;
    let (mut floats, mut bytes) = (Floats::default(), [0_u8; 4096]);
    loop {
        let read = input.read(&mut bytes).map_err(broken)?;
        if read == 0 {
            return Ok(());
        }
        let samples = floats.take(bytes.get(..read).unwrap_or_default());
        if let Ok(mut jitter) = jitter.lock()
            && let Some(jitter) = jitter.as_mut()
        {
            jitter.push(samples);
        }
    }
}

/// Whether an app listens to the device `uid` now; `None` while there is no such device.
pub fn taken(uid: &str) -> Option<bool> {
    let device = device_with(uid)?;
    let mut runs: u32 = 0;
    get(
        device,
        kAudioDevicePropertyDeviceIsRunningSomewhere,
        None,
        &mut runs,
    )
    .ok()?;
    Some(runs != 0)
}

/// Whether the call listens to the device `uid`, which others may use too; `None` where it does not
/// tell which microphone it has.
pub fn listens(uid: &str) -> Option<bool> {
    let device = device_with(uid)?;
    let call = calls()?;
    let mut runs: u32 = 0;
    get(call, kAudioProcessPropertyIsRunningInput, None, &mut runs).ok()?;
    let has = list(
        call,
        kAudioProcessPropertyDevices,
        kAudioObjectPropertyScopeInput,
    );
    (runs != 0 && !has.is_empty()).then(|| has.contains(&device))
}

/// The process the other side of a call comes out of: the system's own for calls, or the first of
/// `apps` that plays.
pub fn other_side(apps: &[&str]) -> Option<i32> {
    let plays = |object: AudioObjectID| {
        let mut runs: u32 = 0;
        get(
            object,
            kAudioProcessPropertyIsRunningOutput,
            None,
            &mut runs,
        )
        .is_ok()
            && runs != 0
    };
    let call = calls();
    if let Some(call) = call.filter(|call| plays(*call)) {
        return pid(call);
    }
    let app = process_objects().into_iter().find(|object| {
        let id = string(*object, kAudioProcessPropertyBundleID).unwrap_or_default();
        apps.contains(&id.as_str()) && plays(*object)
    });
    app.or(call).and_then(pid)
}

/// What the person's own microphone is called.
pub fn input_name() -> Option<String> {
    let mut device: AudioObjectID = 0;
    get(
        SYSTEM,
        kAudioHardwarePropertyDefaultInputDevice,
        None,
        &mut device,
    )
    .ok()?;
    string(device, kAudioObjectPropertyName).filter(|name| !name.is_empty())
}

fn calls() -> Option<AudioObjectID> {
    process_objects()
        .into_iter()
        .find(|object| string(*object, kAudioProcessPropertyBundleID).is_some_and(|id| id == CALLS))
}

fn pid(object: AudioObjectID) -> Option<i32> {
    let mut pid: i32 = 0;
    get(object, kAudioProcessPropertyPID, None, &mut pid).ok()?;
    (pid > 0).then_some(pid)
}

/// The tap of this process and its device, destroyed when dropped.
struct Own {
    tap: AudioObjectID,
    device: AudioObjectID,
}

impl Own {
    fn open(name: &str, uid: &str) -> Result<Self, Error> {
        // One an earlier process could not take back.
        if let Some(old) = device_with(uid) {
            // SAFETY: a device of this uid is the desk's own.
            unsafe { AudioHardwareDestroyAggregateDevice(old) };
        }
        let me = i32::try_from(std::process::id()).unwrap_or(0);
        let mut process: AudioObjectID = 0;
        let found = get(
            SYSTEM,
            kAudioHardwarePropertyTranslatePIDToProcessObject,
            Some(&me),
            &mut process,
        );
        if found.is_err() || process == 0 {
            return Err(failed("finding this process", found.err().unwrap_or(0)));
        }
        let processes = NSArray::from_retained_slice(&[NSNumber::new_u32(process)]);
        // SAFETY: a new description of this process, set up before the tap is made.
        let description = unsafe {
            let description =
                CATapDescription::initMonoMixdownOfProcesses(CATapDescription::alloc(), &processes);
            description.setName(&NSString::from_str(name));
            description.setPrivate(false);
            // Nothing of it is heard in the room, whether an app listens or not.
            description.setMuteBehavior(CATapMuteBehavior::Muted);
            description
        };
        let mut own = Self { tap: 0, device: 0 };
        // SAFETY: a live description; the id is written to a live u32.
        let status = unsafe { AudioHardwareCreateProcessTap(Some(&*description), &mut own.tap) };
        if status != 0 || own.tap == 0 {
            return Err(failed("making her tap", status));
        }
        let tap = string(own.tap, kAudioTapPropertyUID)
            .ok_or_else(|| Error::new(ErrorCode::IoError, "her tap has no uid"))?;
        own.device = device(name, uid, &tap)?;
        Ok(own)
    }
}

impl Drop for Own {
    fn drop(&mut self) {
        // SAFETY: the device and the tap were made here and are destroyed once.
        unsafe {
            if self.device != 0 {
                AudioHardwareDestroyAggregateDevice(self.device);
            }
            if self.tap != 0 {
                AudioHardwareDestroyProcessTap(self.tap);
            }
        }
    }
}

/// A public device that holds the tap `tap` alone.
fn device(name: &str, uid: &str, tap: &str) -> Result<AudioObjectID, Error> {
    let key = |k: &CStr| CFString::from_str(k.to_str().unwrap_or_default());
    let (yes, no) = (CFNumber::new_i32(1), CFNumber::new_i32(0));
    let (tap_uid, drift) = (
        key(kAudioSubTapUIDKey),
        key(kAudioSubTapDriftCompensationKey),
    );
    let tap = CFString::from_str(tap);
    let tapped: [&CFType; 2] = [&tap, &yes];
    let tapped = CFDictionary::<CFString, CFType>::from_slices(&[&*tap_uid, &*drift], &tapped);
    let tapped: &CFType = AsRef::<CFType>::as_ref(&*tapped);
    let taps = CFArray::<CFType>::from_objects(&[tapped]);
    let keys = [
        key(kAudioAggregateDeviceNameKey),
        key(kAudioAggregateDeviceUIDKey),
        key(kAudioAggregateDeviceIsPrivateKey),
        key(kAudioAggregateDeviceTapAutoStartKey),
        key(kAudioAggregateDeviceTapListKey),
    ];
    let (name, uid) = (CFString::from_str(name), CFString::from_str(uid));
    let values: [&CFType; 5] = [&name, &uid, &no, &yes, &taps];
    let keys: Vec<&CFString> = keys.iter().map(|k| &**k).collect();
    let description = CFDictionary::<CFString, CFType>::from_slices(&keys, &values);
    let opaque: &CFDictionary = AsRef::<CFDictionary>::as_ref(&*description);
    let mut device: AudioObjectID = 0;
    // SAFETY: a dictionary of the keys Core Audio documents; the id is written to a live u32.
    let status = unsafe { AudioHardwareCreateAggregateDevice(opaque, NonNull::from(&mut device)) };
    if status != 0 || device == 0 {
        return Err(failed("making her microphone", status));
    }
    Ok(device)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_device_that_is_not_there_is_taken_by_nobody() {
        assert_eq!(taken("ai.endue.desk.no.such.device"), None);
        assert_eq!(listens("ai.endue.desk.no.such.device"), None);
    }
}
