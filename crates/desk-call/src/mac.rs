//! The Mac's side of a call (ADR 0966): her microphone, and the link that dials. A virtual microphone
//! the person installed is used where there is one, since every call app takes those; else her voice's
//! own process is one, and the first call that does not take it says so.

use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use desk_sys::audio::own::{self, Loopback};
use desk_sys::audio::speaker::OutputDevice;
use desk_sys::audio::{loopback, output_named};
use desk_sys::{Error, ErrorCode};

use crate::helper::{Helper, VOICE_ARG};
use crate::line::Line;
use crate::mic::Mic;
use crate::none::NoLine;
use crate::panel::APPS;
use crate::phone::{Phone, Waits};

/// The person's iPhone through this Mac, or no line before macOS 14.2.
pub(crate) fn line() -> Arc<dyn Line> {
    if !own::here() {
        return Arc::new(NoLine);
    }
    let mic = Arc::new(MacMic::default());
    let computer = desk_computer::os();
    Arc::new(Phone::new(computer, mic, Box::new(dial), Waits::default()))
}

/// Open `link` as a press on a number in a page does: the system's call app dials it.
fn dial(link: &str) -> Result<(), Error> {
    let failed = |why: String| Error::new(ErrorCode::IoError, format!("opening the call: {why}"));
    let mut open = Command::new("/usr/bin/open");
    let done = open.arg(link).status().map_err(|e| failed(e.to_string()))?;
    match done.success() {
        true => Ok(()),
        false => Err(failed(done.to_string())),
    }
}

struct MacMic {
    helper: Arc<Helper>,
    /// The virtual microphone in use for this call.
    virtual_one: Mutex<Option<Loopback>>,
    /// A call did not listen to her own one.
    failed: AtomicBool,
}

impl Default for MacMic {
    fn default() -> Self {
        let start = || {
            let mut command = Command::new(std::env::current_exe()?);
            command.arg(VOICE_ARG);
            Ok(command)
        };
        Self {
            helper: Arc::new(Helper::new(Box::new(start))),
            virtual_one: Mutex::default(),
            failed: AtomicBool::new(false),
        }
    }
}

impl MacMic {
    fn virtual_one(&self) -> MutexGuard<'_, Option<Loopback>> {
        self.virtual_one.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl Mic for MacMic {
    fn works(&self) -> bool {
        !self.failed.load(Ordering::Relaxed) || loopback().is_some()
    }

    fn open(&self) -> Result<String, Error> {
        let found = loopback();
        let name = match &found {
            Some(found) => found.name.clone(),
            None => {
                self.helper.open()?;
                own::NAME.to_owned()
            }
        };
        *self.virtual_one() = found;
        Ok(name)
    }

    fn close(&self) {
        self.virtual_one().take();
        self.helper.close();
    }

    fn taken(&self) -> Option<bool> {
        match self.virtual_one().as_ref() {
            Some(found) => own::listens(&found.uid),
            None => own::taken(own::UID),
        }
    }

    fn fails(&self) {
        if self.virtual_one().is_none() {
            self.failed.store(true, Ordering::Relaxed);
        }
    }

    fn own(&self) -> Option<String> {
        own::input_name()
    }

    fn other_side(&self) -> Option<i32> {
        own::other_side(&APPS)
    }

    fn voice(&self) -> Arc<dyn OutputDevice> {
        match self.virtual_one().as_ref() {
            Some(found) => output_named(&found.name),
            None => Arc::clone(&self.helper) as Arc<dyn OutputDevice>,
        }
    }
}
