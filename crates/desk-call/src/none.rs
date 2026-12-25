//! The line of a computer that makes no calls: it says so, and dials nothing.

use std::any::Any;
use std::sync::Arc;

use desk_bridge::CallNeed;
use desk_sys::audio::speaker::{OutputDevice, Pull};
use desk_sys::{Error, ErrorCode};

use crate::line::{Line, Look};

pub struct NoLine;

fn none() -> Error {
    Error::new(ErrorCode::Unsupported, "this computer makes no calls")
}

impl Line for NoLine {
    fn needs(&self) -> Vec<CallNeed> {
        vec![CallNeed::Unsupported]
    }

    fn dial(&self, _: &str) -> Result<(), Error> {
        Err(none())
    }

    fn look(&self) -> Look {
        Look::Gone
    }

    fn hang_up(&self) {}

    fn voice(&self) -> Arc<dyn OutputDevice> {
        Arc::new(NoVoice)
    }
}

struct NoVoice;

impl OutputDevice for NoVoice {
    fn open(&self, _: Pull) -> Result<(Box<dyn Any + Send>, u32), Error> {
        Err(none())
    }
}
