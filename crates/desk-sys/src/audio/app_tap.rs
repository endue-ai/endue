//! One app's sound on macOS 14.2 and later (ADR 0850): a Core Audio process tap. The app's process,
//! and those of its helpers that share its bundle id, are translated to Core Audio's process objects;
//! a private tap mixes what they play down to mono, unmuted, so the person still hears it (but
//! for the other side of a call of Eris's, which is `quiet`, ADR 0966); a private
//! aggregate device holds the tap alone (no microphone, no output), and its IO proc hands each
//! cycle's float samples to the pipeline and does nothing else. Dropping the capture stops the IO
//! and destroys the proc, the device and the tap, in that order.
//!
//! macOS asks the person (System Audio Recording) the first time the device runs, with the app's
//! `NSAudioCaptureUsageDescription`; a refusal, or a missing description, delivers zeros, and no API
//! reads the grant. Helpers that start playing after the tap was made are not heard.
//!
//! Like `audio/avfoundation.rs`, this module is allowed `unsafe` (the workspace denies it everywhere
//! else): Core Audio is a C API and objc2 marks every call `unsafe`. Each block calls a function
//! with the arguments Core Audio documents, and nothing unsafe leaves the module.
#![allow(unsafe_code)]

use std::ffi::{CStr, c_void};
use std::mem::size_of;
use std::ptr::{self, NonNull};
use std::sync::atomic::{AtomicU64, Ordering};

use objc2::AnyThread;
use objc2::rc::Retained;
use objc2_core_audio::{
    AudioDeviceCreateIOProcID, AudioDeviceDestroyIOProcID, AudioDeviceIOProcID, AudioDeviceStart,
    AudioDeviceStop, AudioHardwareCreateAggregateDevice, AudioHardwareCreateProcessTap,
    AudioHardwareDestroyAggregateDevice, AudioHardwareDestroyProcessTap, AudioObjectID,
    AudioObjectSetPropertyData, CATapDescription, CATapMuteBehavior,
    kAudioAggregateDeviceIsPrivateKey, kAudioAggregateDeviceIsStackedKey,
    kAudioAggregateDeviceNameKey, kAudioAggregateDevicePropertyTapList,
    kAudioAggregateDeviceSubDeviceListKey, kAudioAggregateDeviceUIDKey, kAudioTapPropertyFormat,
    kAudioTapPropertyUID,
};
use objc2_core_audio_types::{
    AudioBufferList, AudioStreamBasicDescription, AudioTimeStamp, kAudioFormatFlagIsFloat,
    kAudioFormatFlagIsNonInterleaved, kAudioFormatLinearPCM,
};
use objc2_core_foundation::{CFArray, CFDictionary, CFNumber, CFString, CFType};
use objc2_foundation::{NSArray, NSNumber};

use super::app::{AppSound, AppTarget};
use super::pipeline::{self, Feed};
use super::{Authorization, Capture, CaptureOptions, OnEvent, check};
use crate::{Error, ErrorCode};

mod objects;
#[cfg(feature = "audio")]
pub(super) mod own;
use objects::{address, bytes, get, processes_of, string};

/// What the aggregate device is called, where a person could see it (it is private).
const NAME: &str = "endue subtitles";

/// Core Audio's process taps, where this macOS has them.
pub(super) struct Tap;

impl Tap {
    /// The taps on macOS 14.2 and later; `None` before.
    pub(super) fn here() -> Option<Self> {
        objc2::available!(macos = 14.2).then_some(Self)
    }
}

impl AppSound for Tap {
    fn capture(
        &self,
        app: &AppTarget,
        sample_rate: u32,
        on_event: OnEvent,
    ) -> Result<Capture, Error> {
        let options = CaptureOptions {
            device: None,
            sample_rate,
        };
        // The grant cannot be read: a refusal is heard as silence.
        check(&options, Authorization::Authorized)?;
        let processes = processes_of(app);
        if processes.is_empty() {
            return Err(Error::new(
                ErrorCode::NotFound,
                format!("process {} plays no sound this Mac can hear", app.pid),
            ));
        }
        let tapped = Tapped::open(&processes, app.quiet)?;
        let format = tapped.format()?;
        // Non-interleaved, each buffer holds one channel: the first is heard alone.
        let interleaved = format.mFormatFlags & kAudioFormatFlagIsNonInterleaved == 0;
        let channels = match interleaved {
            true => u16::try_from(format.mChannelsPerFrame.max(1)).unwrap_or(1),
            false => 1,
        };
        let rate = rate_of(format.mSampleRate)?;
        let (feed, pending) = pipeline::prepare(rate, channels, sample_rate)?;
        let running = tapped.run(feed)?;
        let worker = pending.start(on_event)?;
        Ok(Capture::new(Box::new(running), worker))
    }
}

/// A tap and its aggregate device, destroyed when dropped.
struct Tapped {
    tap: AudioObjectID,
    device: AudioObjectID,
}

impl Tapped {
    fn open(processes: &[AudioObjectID], quiet: bool) -> Result<Self, Error> {
        let numbers: Vec<Retained<NSNumber>> =
            processes.iter().map(|&p| NSNumber::new_u32(p)).collect();
        let numbers = NSArray::from_retained_slice(&numbers);
        // SAFETY: a new description of the given process objects, set up before the tap is made.
        let description = unsafe {
            let description =
                CATapDescription::initMonoMixdownOfProcesses(CATapDescription::alloc(), &numbers);
            description.setPrivate(true);
            description.setMuteBehavior(match quiet {
                true => CATapMuteBehavior::MutedWhenTapped,
                false => CATapMuteBehavior::Unmuted,
            });
            description
        };
        let mut tap: AudioObjectID = 0;
        // SAFETY: a live description; the id is written to a live u32.
        let status = unsafe { AudioHardwareCreateProcessTap(Some(&*description), &mut tap) };
        if status != 0 || tap == 0 {
            return Err(failed("making the tap", status));
        }
        let mut tapped = Self { tap, device: 0 };
        let uid = string(tap, kAudioTapPropertyUID)
            .ok_or_else(|| Error::new(ErrorCode::IoError, "the tap has no uid"))?;
        tapped.device = aggregate()?;
        let taps = CFArray::<CFString>::from_retained_objects(&[CFString::from_str(&uid)]);
        let list = address(kAudioAggregateDevicePropertyTapList);
        let taps_ref: &CFArray<CFString> = &taps;
        // SAFETY: the tap list of the new device, set to an array of one tap uid; Core Audio reads
        // a CFArrayRef from the pointer it is given.
        let status = unsafe {
            AudioObjectSetPropertyData(
                tapped.device,
                NonNull::from(&list),
                0,
                ptr::null(),
                bytes(size_of::<*const c_void>()),
                NonNull::from(&taps_ref).cast(),
            )
        };
        if status != 0 {
            return Err(failed("adding the tap to its device", status));
        }
        Ok(tapped)
    }

    /// The format the tap delivers.
    fn format(&self) -> Result<AudioStreamBasicDescription, Error> {
        let mut format = AudioStreamBasicDescription {
            mSampleRate: 0.0,
            mFormatID: 0,
            mFormatFlags: 0,
            mBytesPerPacket: 0,
            mFramesPerPacket: 0,
            mBytesPerFrame: 0,
            mChannelsPerFrame: 0,
            mBitsPerChannel: 0,
            mReserved: 0,
        };
        get(self.tap, kAudioTapPropertyFormat, None, &mut format)
            .map_err(|status| failed("reading the tap's format", status))?;
        let float = format.mFormatID == kAudioFormatLinearPCM
            && format.mFormatFlags & kAudioFormatFlagIsFloat != 0
            && format.mBitsPerChannel == 32;
        if !float || format.mSampleRate < 1.0 {
            return Err(Error::new(
                ErrorCode::Unsupported,
                format!(
                    "the tap delivers {} Hz of format {:#x}, not 32-bit float",
                    format.mSampleRate, format.mFormatID
                ),
            ));
        }
        Ok(format)
    }

    /// Start the device's IO into `feed`.
    fn run(self, feed: Feed) -> Result<Running, Error> {
        let feed = Box::into_raw(Box::new(feed));
        let mut proc_id: AudioDeviceIOProcID = None;
        // SAFETY: the device is live; `feed` stays alive until the proc is destroyed (`Running`).
        let status = unsafe {
            AudioDeviceCreateIOProcID(
                self.device,
                Some(io_proc),
                feed.cast(),
                NonNull::from(&mut proc_id),
            )
        };
        let running = Running {
            tapped: self,
            proc_id,
            feed,
        };
        if status != 0 || running.proc_id.is_none() {
            return Err(failed("making the IO proc", status));
        }
        // SAFETY: a live device and the proc made for it above.
        let status = unsafe { AudioDeviceStart(running.tapped.device, running.proc_id) };
        if status != 0 {
            return Err(failed("starting the tap", status));
        }
        Ok(running)
    }
}

impl Drop for Tapped {
    fn drop(&mut self) {
        // SAFETY: the device and the tap were made here and are destroyed once.
        unsafe {
            if self.device != 0 {
                AudioHardwareDestroyAggregateDevice(self.device);
            }
            AudioHardwareDestroyProcessTap(self.tap);
        }
    }
}

/// A running tap: the capture's device side. Dropping it stops the IO first.
struct Running {
    tapped: Tapped,
    proc_id: AudioDeviceIOProcID,
    feed: *mut Feed,
}

// SAFETY: the feed is touched by the IO proc and by `drop`, which stops the proc before it frees
// the feed; the ids are plain numbers.
unsafe impl Send for Running {}

impl Drop for Running {
    fn drop(&mut self) {
        // SAFETY: stops and destroys the proc made for this device; after `AudioDeviceStop`
        // returns, the proc is not called again, so the feed can go.
        unsafe {
            if self.proc_id.is_some() {
                AudioDeviceStop(self.tapped.device, self.proc_id);
                AudioDeviceDestroyIOProcID(self.tapped.device, self.proc_id);
            }
            drop(Box::from_raw(self.feed));
        }
    }
}

/// The device's IO: each cycle's first input buffer, float samples, into the feed. Never blocks.
unsafe extern "C-unwind" fn io_proc(
    _device: AudioObjectID,
    _now: NonNull<AudioTimeStamp>,
    input: NonNull<AudioBufferList>,
    _input_time: NonNull<AudioTimeStamp>,
    _output: NonNull<AudioBufferList>,
    _output_time: NonNull<AudioTimeStamp>,
    client: *mut c_void,
) -> i32 {
    // SAFETY: `client` is the feed `run` handed over, alive until the proc is destroyed; the
    // buffer list and its first buffer are Core Audio's for this cycle, `mDataByteSize` bytes of
    // 32-bit floats, as the tap's format says.
    unsafe {
        let Some(feed) = client.cast::<Feed>().as_ref() else {
            return 0;
        };
        let list = input.as_ref();
        if list.mNumberBuffers == 0 {
            return 0;
        }
        let buffer = &list.mBuffers[0];
        if buffer.mData.is_null() || buffer.mDataByteSize == 0 {
            return 0;
        }
        let count = usize::try_from(buffer.mDataByteSize).unwrap_or(0) / size_of::<f32>();
        let samples = std::slice::from_raw_parts(buffer.mData.cast::<f32>(), count);
        feed.push(samples, |sample| sample);
    }
    0
}

/// A private aggregate device with no sub-device, which the tap is added to.
fn aggregate() -> Result<AudioObjectID, Error> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    let uid = format!("ai.endue.desk.subtitles.{}.{n}", std::process::id());
    let key = |k: &CStr| CFString::from_str(k.to_str().unwrap_or_default());
    let keys = [
        key(kAudioAggregateDeviceNameKey),
        key(kAudioAggregateDeviceUIDKey),
        key(kAudioAggregateDeviceSubDeviceListKey),
        key(kAudioAggregateDeviceIsPrivateKey),
        key(kAudioAggregateDeviceIsStackedKey),
    ];
    let name = CFString::from_str(NAME);
    let uid = CFString::from_str(&uid);
    let none = CFArray::<CFType>::from_objects(&[]);
    let yes = CFNumber::new_i32(1);
    let no = CFNumber::new_i32(0);
    let values: [&CFType; 5] = [&name, &uid, &none, &yes, &no];
    let keys: Vec<&CFString> = keys.iter().map(|k| &**k).collect();
    let description = CFDictionary::<CFString, CFType>::from_slices(&keys, &values);
    let opaque: &CFDictionary = AsRef::<CFDictionary>::as_ref(&*description);
    let mut device: AudioObjectID = 0;
    // SAFETY: a dictionary of the keys Core Audio documents; the id is written to a live u32.
    let status = unsafe { AudioHardwareCreateAggregateDevice(opaque, NonNull::from(&mut device)) };
    if status != 0 || device == 0 {
        return Err(failed("making the tap's device", status));
    }
    Ok(device)
}

/// The rates an output device runs at, which a tap takes.
const RATES: [u32; 12] = [
    8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000, 176_400, 192_000,
];

/// The tap's rate as a whole number of Hz: one of `RATES`.
fn rate_of(rate: f64) -> Result<u32, Error> {
    RATES
        .into_iter()
        .find(|known| (f64::from(*known) - rate).abs() < 1.0)
        .ok_or_else(|| Error::new(ErrorCode::Unsupported, format!("the tap runs at {rate} Hz")))
}

fn failed(doing: &str, status: i32) -> Error {
    Error::new(
        ErrorCode::IoError,
        format!("Core Audio: {doing} failed ({status})"),
    )
}
