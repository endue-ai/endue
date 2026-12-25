//! Hands-free use of this computer (ADR 0444). A [`Session`] takes every heard line: a command of
//! the grammar acts at once through `desk-computer`'s `Control`, a verb goes down its app's
//! ladder, an act that matters waits for a spoken yes or the number on screen, and only what the
//! grammar does not cover comes back as a turn for Eris. What happened is learned through
//! `desk-memory`'s `Lessons`, and the person is shown one line. It acts wherever computer use
//! does; [`computer_use`] says where it does not, and there a command goes to Eris.

mod act;
mod here;
mod ladder;
mod mouse;
mod point;
mod screen;
mod session;
mod system;

pub use act::End;
/// What a session acts on the computer itself through (ADR 0465).
pub use desk_sys::system::System;
pub use here::computer_use;
pub use ladder::climb;
pub use screen::{NoScreen, Screen, Tag};
pub use session::{Everything, Heard, Session};
