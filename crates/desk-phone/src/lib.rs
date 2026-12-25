//! The page a paired phone opens on the local network to talk and type to Eris (ADR 0645). Off by
//! default; a QR code pairs one phone, once, with the key in its URL fragment; every request and answer
//! is sealed with a key the phone made for itself then; only the local network and only paired phones
//! are answered; every request a phone sealed is one entry of the permission log, and so are some of
//! what anyone else sends; what waits on the person and her answers reach the open page, and so do
//! her questions and what she would say first while the person is away (ADR 0646).
//!
//! The boot makes a [`Phone`] over a [`CoreDesk`] and attaches it to the core with
//! `Core::set_phone`, which answers the runtime's phone.* from it.

mod core_desk;
pub mod desk;
pub mod http;
mod hub;
pub mod lan;
pub mod page;
pub mod pairing;
mod phone;
mod questions;
mod routes;
pub mod seal;
mod server;
mod shared;
pub mod store;
pub mod told;

pub use core_desk::CoreDesk;
pub use desk::{Desk, DeskEvent, Logged, TurnStep, Waiting};
pub use hub::CLOCK_WINDOW_MS;
pub use phone::{Options, Phone};
