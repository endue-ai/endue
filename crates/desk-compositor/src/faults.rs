//! What goes wrong on the GPU (#896, ADR 0415). Without a handler wgpu ends the process at the
//! first error nobody catches; here an error is told, or is the answer to what caused it, and the
//! desk goes on.
//!
//! - [`Health::watch`] hears what nothing else catches on a device, and when the device is lost:
//!   each different message is told once, the rest counted.
//! - [`scoped`] makes an error of what a surface's frame or a glyph caused that caller's answer.
//! - [`wait`] waits for the GPU and answers on a device that fails meanwhile. wgpu's own poll
//!   panics then, whatever handler is set, so every wait goes through it.
//!
//! A lost device's errors reach neither a handler nor a scope: [`Health::lost`] says it is lost,
//! and what is asked of it meanwhile does nothing.

use std::fmt;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

/// How long one poll of a [`wait`] for a submission lasts at most. wgpu keeps a lock for as long as
/// it polls, which a present takes alone: another thread's frame waits this long at most, not until
/// the GPU is done (ADR 0416). DX12 drops what is not a whole millisecond of what is left of it, so
/// one would not sleep there.
const SLICE: Duration = if cfg!(windows) {
    Duration::from_millis(2)
} else {
    Duration::from_micros(500)
};

/// The most bytes of an error's message kept.
pub const MESSAGE: usize = 600;
/// The most different messages of one device told: past it they are only counted.
pub const TOLD: usize = 32;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FaultKind {
    /// Something a device does not allow.
    Validation,
    OutOfMemory,
    /// The driver or the backend failed at what it should do.
    Internal,
    /// The device is lost: nothing is drawn on it any more.
    Lost,
}

impl fmt::Display for FaultKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            FaultKind::Validation => "validation error",
            FaultKind::OutOfMemory => "out of memory",
            FaultKind::Internal => "internal error",
            FaultKind::Lost => "device lost",
        })
    }
}

/// An error of the GPU's: its kind, and what it was doing in one line of at most [`MESSAGE`] bytes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Fault {
    pub kind: FaultKind,
    pub message: String,
}

impl Fault {
    fn new(kind: FaultKind, message: &str) -> Fault {
        let mut line = String::new();
        for word in message.split_whitespace() {
            if !line.is_empty() {
                line.push(' ');
            }
            line.push_str(word);
            if line.len() > MESSAGE {
                line.truncate(line.floor_char_boundary(MESSAGE));
                break;
            }
        }
        Fault {
            kind,
            message: line,
        }
    }
}

impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.kind, self.message)
    }
}

impl std::error::Error for Fault {}

impl From<wgpu::Error> for Fault {
    fn from(error: wgpu::Error) -> Fault {
        match &error {
            wgpu::Error::Validation { description, .. } => {
                Fault::new(FaultKind::Validation, description)
            }
            wgpu::Error::Internal { description, .. } => {
                Fault::new(FaultKind::Internal, description)
            }
            wgpu::Error::OutOfMemory { source } => {
                // It has no description: what was being done is in its sources.
                let mut said = source.to_string();
                let mut cause = source.source();
                while let Some(why) = cause {
                    said = format!("{said} {why}");
                    cause = why.source();
                }
                Fault::new(FaultKind::OutOfMemory, &said)
            }
        }
    }
}

/// What a device's errors came to.
#[derive(Default)]
struct Seen {
    told: Mutex<Vec<Fault>>,
    faults: AtomicU64,
    lost: Mutex<Option<String>>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// A device being watched. Every clone is the same watch.
#[derive(Clone)]
pub struct Health(Arc<Seen>);

impl Health {
    /// Watch `device` from now on, in place of wgpu's handler, which panics. `tell` hears each
    /// different error once, and its loss, on whichever thread it came to: one that may hold the
    /// compositor's state, which `tell` must not wait for.
    pub fn watch(
        device: &wgpu::Device,
        tell: impl Fn(&Fault) + Clone + Send + Sync + 'static,
    ) -> Health {
        let seen = Arc::new(Seen::default());
        let (theirs, says) = (Arc::clone(&seen), tell.clone());
        device.on_uncaptured_error(Arc::new(move |error: wgpu::Error| {
            theirs.faults.fetch_add(1, Ordering::Relaxed);
            let fault = Fault::from(error);
            let new = {
                let mut told = locked(&theirs.told);
                let new = told.len() < TOLD && !told.contains(&fault);
                if new {
                    told.push(fault.clone());
                }
                new
            };
            if new {
                says(&fault);
            }
        }));
        let theirs = Arc::clone(&seen);
        device.set_device_lost_callback(move |reason, message| {
            let fault = Fault::new(FaultKind::Lost, &format!("{reason:?} {message}"));
            *locked(&theirs.lost) = Some(fault.message.clone());
            tell(&fault);
        });
        Health(seen)
    }

    /// The errors nothing else caught, those only counted too. A loss is not one.
    pub fn faults(&self) -> u64 {
        self.0.faults.load(Ordering::Relaxed)
    }

    /// Why the device was lost, once it was.
    pub fn lost(&self) -> Option<String> {
        locked(&self.0.lost).clone()
    }
}

/// Do `work` on `device`, an error in it being the answer rather than the watch's to tell. Scopes
/// are a thread's own: what other threads do meanwhile is not in it.
pub fn scoped<T>(device: &wgpu::Device, work: impl FnOnce() -> T) -> Result<T, Fault> {
    let internal = device.push_error_scope(wgpu::ErrorFilter::Internal);
    let memory = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
    let validation = device.push_error_scope(wgpu::ErrorFilter::Validation);
    let done = work();
    // They end in the order they began, backwards. Their answers are there at once.
    let validation = pollster::block_on(validation.pop());
    let memory = pollster::block_on(memory.pop());
    let internal = pollster::block_on(internal.pop());
    // What could not be made is used next: that is refused for what it is, not for why.
    match memory.or(internal).or(validation) {
        Some(error) => Err(error.into()),
        None => Ok(done),
    }
}

/// Wait for the GPU to finish `submission`, or all it was given. A device lost before it did, or
/// while it is waited for, is why it did not. Other threads present meanwhile, unless it is for all
/// of them: what they submit would put its end off, so that wait is in one go.
pub fn wait(
    device: &wgpu::Device,
    submission: Option<wgpu::SubmissionIndex>,
) -> Result<(), String> {
    let timeout = submission.is_some().then_some(SLICE);
    answered(|| {
        loop {
            let polled = device.poll(wgpu::PollType::Wait {
                submission_index: submission.clone(),
                timeout,
            });
            match polled {
                Err(wgpu::PollError::Timeout) => {}
                done => return done,
            }
        }
    })
}

/// What `poll` came to, its panic on a device that failed too.
fn answered(
    poll: impl FnOnce() -> Result<wgpu::PollStatus, wgpu::PollError>,
) -> Result<(), String> {
    // wgpu let go of its locks and told the loss before it panics: there is no state to mend.
    match catch_unwind(AssertUnwindSafe(poll)) {
        Ok(Ok(_)) => Ok(()),
        Ok(Err(why)) => Err(why.to_string()),
        Err(_) => Err("the device failed while it was waited for".to_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::{Fault, FaultKind, MESSAGE, answered};

    #[test]
    fn a_message_is_one_line_cut_between_its_characters() {
        let fault = Fault::new(FaultKind::Validation, "\n\nIn a\n    texture, \t label");
        assert_eq!(fault.to_string(), "validation error: In a texture, label");
        let long = Fault::new(FaultKind::Internal, &"한".repeat(MESSAGE));
        assert!(long.message.len() <= MESSAGE);
        assert!(long.message.chars().all(|c| c == '한'));
        assert!(Fault::new(FaultKind::Lost, "").message.is_empty());
    }

    #[test]
    fn a_poll_that_panics_is_a_wait_that_did_not_finish() {
        assert_eq!(answered(|| Ok(wgpu::PollStatus::QueueEmpty)), Ok(()));
        assert!(answered(|| Err(wgpu::PollError::Timeout)).is_err());
        let failed = answered(|| panic!("Error in Device::poll: a test's"));
        assert!(failed.is_err_and(|why| why.contains("failed")));
    }
}
