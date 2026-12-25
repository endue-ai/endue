//! Core Audio's objects for the tap (ADR 0850): the process objects of an app and its helpers, and
//! reading one property of an object, a fixed-size value or a CFString the caller owns.
//!
//! Allowed `unsafe` as its parent is: each block reads a property into memory of the size Core
//! Audio documents for it.
#![allow(unsafe_code)]

use std::ffi::c_void;
use std::mem::size_of;
use std::ptr::{self, NonNull};

use objc2_core_audio::{
    AudioObjectGetPropertyData, AudioObjectGetPropertyDataSize, AudioObjectID,
    AudioObjectPropertyAddress, kAudioHardwarePropertyProcessObjectList,
    kAudioHardwarePropertyTranslatePIDToProcessObject, kAudioObjectPropertyElementMain,
    kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject, kAudioProcessPropertyBundleID,
    kAudioProcessPropertyPID,
};
use objc2_core_foundation::{CFRetained, CFString};

use super::super::app::AppTarget;

/// The system object, as an object id.
pub(super) const SYSTEM: AudioObjectID = kAudioObjectSystemObject as AudioObjectID;

/// The process objects of `app`: its own, and every one whose bundle id is its or under it.
pub(super) fn processes_of(app: &AppTarget) -> Vec<AudioObjectID> {
    let mut found = Vec::new();
    let mut own: AudioObjectID = 0;
    let pid = app.pid;
    if get(
        SYSTEM,
        kAudioHardwarePropertyTranslatePIDToProcessObject,
        Some(&pid),
        &mut own,
    )
    .is_ok()
        && own != 0
    {
        found.push(own);
    }
    let Some(bundle) = app.bundle_id.as_deref().filter(|b| !b.is_empty()) else {
        return found;
    };
    let helper = format!("{bundle}.");
    for object in process_objects() {
        if found.contains(&object) {
            continue;
        }
        let mut pid: i32 = 0;
        let alive = get(object, kAudioProcessPropertyPID, None, &mut pid).is_ok() && pid > 0;
        let id = string(object, kAudioProcessPropertyBundleID).unwrap_or_default();
        if alive && (id == bundle || id.starts_with(&helper)) {
            found.push(object);
        }
    }
    found
}

/// Every process object Core Audio knows.
pub(super) fn process_objects() -> Vec<AudioObjectID> {
    list(
        SYSTEM,
        kAudioHardwarePropertyProcessObjectList,
        kAudioObjectPropertyScopeGlobal,
    )
}

/// The device whose lasting id is `uid`.
#[cfg(feature = "audio")]
pub(super) fn device_with(uid: &str) -> Option<AudioObjectID> {
    use objc2_core_audio::{kAudioDevicePropertyDeviceUID, kAudioHardwarePropertyDevices};
    let devices = list(
        SYSTEM,
        kAudioHardwarePropertyDevices,
        kAudioObjectPropertyScopeGlobal,
    );
    let mut devices = devices.into_iter();
    devices.find(|d| string(*d, kAudioDevicePropertyDeviceUID).is_some_and(|id| id == uid))
}

/// The objects `selector` of `object` lists.
pub(super) fn list(object: AudioObjectID, selector: u32, scope: u32) -> Vec<AudioObjectID> {
    let address = AudioObjectPropertyAddress {
        mSelector: selector,
        mScope: scope,
        mElement: kAudioObjectPropertyElementMain,
    };
    let mut size: u32 = 0;
    // SAFETY: a size query of a property that lists objects, written to a live u32.
    let status = unsafe {
        AudioObjectGetPropertyDataSize(
            object,
            NonNull::from(&address),
            0,
            ptr::null(),
            NonNull::from(&mut size),
        )
    };
    if status != 0 {
        return Vec::new();
    }
    let mut list: Vec<AudioObjectID> = vec![0; ids(size)];
    let mut size = bytes(list.len() * size_of::<AudioObjectID>());
    // SAFETY: the list has room for `size` bytes of object ids.
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            NonNull::from(&address),
            0,
            ptr::null(),
            NonNull::from(&mut size),
            NonNull::from(list.as_mut_slice()).cast(),
        )
    };
    if status != 0 {
        return Vec::new();
    }
    list.truncate(ids(size));
    list
}

/// The address of `selector` on an object as a whole.
pub(super) fn address(selector: u32) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress {
        mSelector: selector,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain,
    }
}

/// Read a fixed-size property of `object` into `out`, with an i32 qualifier where it takes one.
pub(super) fn get<T>(
    object: AudioObjectID,
    selector: u32,
    qualifier: Option<&i32>,
    out: &mut T,
) -> Result<(), i32> {
    let address = address(selector);
    let mut size = bytes(size_of::<T>());
    let (qualifier_size, qualifier) = match qualifier {
        Some(q) => (bytes(size_of::<i32>()), ptr::from_ref(q).cast::<c_void>()),
        None => (0, ptr::null()),
    };
    // SAFETY: `out` has room for `size` bytes, the qualifier is a live i32 or none.
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            NonNull::from(&address),
            qualifier_size,
            qualifier,
            NonNull::from(&mut size),
            NonNull::from(out).cast(),
        )
    };
    if status == 0 { Ok(()) } else { Err(status) }
}

/// A CFString property of `object`, which the caller owns once read.
pub(super) fn string(object: AudioObjectID, selector: u32) -> Option<String> {
    let mut raw: *const CFString = ptr::null();
    get(object, selector, None, &mut raw).ok()?;
    // SAFETY: Core Audio hands over a retained CFString, or null.
    let owned = NonNull::new(raw.cast_mut()).map(|p| unsafe { CFRetained::from_raw(p) })?;
    Some(owned.to_string())
}

/// A size in bytes as Core Audio takes it; none of the desk's is near 4 GiB.
pub(super) fn bytes(size: usize) -> u32 {
    u32::try_from(size).unwrap_or(u32::MAX)
}

/// How many object ids `size` bytes hold.
fn ids(size: u32) -> usize {
    usize::try_from(size).unwrap_or(0) / size_of::<AudioObjectID>()
}
