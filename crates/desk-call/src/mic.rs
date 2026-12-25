//! Her voice as a microphone of this computer, which the call app listens to in place of the person's.

use std::sync::Arc;

use desk_sys::Error;
use desk_sys::audio::speaker::OutputDevice;

pub trait Mic: Send + Sync {
    /// Whether this computer can carry her voice into a call at all.
    fn works(&self) -> bool;
    /// Be there from now on; answers what the call app's menu calls it.
    fn open(&self) -> Result<String, Error>;
    /// Be gone.
    fn close(&self);
    /// Whether an app listens to it now; `None` where that cannot be told.
    fn taken(&self) -> Option<bool>;
    /// A call was answered and did not listen: this way does not work here.
    fn fails(&self);
    /// The microphone the person speaks into, as the menu calls it.
    fn own(&self) -> Option<String>;
    /// The process the other side of the call comes out of.
    fn other_side(&self) -> Option<i32>;
    /// Where what she says is played.
    fn voice(&self) -> Arc<dyn OutputDevice>;
}
