//! Primitives: fs (notify), proc (portable-pty), net, shell (links and files handed to the system),
//! calendar (EventKit), contacts (Contacts, read only), notification (UserNotifications, toasts, freedesktop), login (start at
//! login), clipboard (text, NSPasteboard and user32), audio (cpal, wake word), speech (on-device
//! recognition), hands (the camera's hand points), attention (what the computer tells of the person),
//! keychain (secrets in the OS keychain) and system
//! (sound, appearance, power and the session), each behind a cargo feature.
//! No permission checks happen here: desk-core authorizes every call first.
pub const NAME: &str = env!("CARGO_PKG_NAME");

mod error;
pub use error::{Error, ErrorCode};

#[cfg(feature = "attention")]
pub mod attention;
#[cfg(feature = "audio-api")]
pub mod audio;
#[cfg(feature = "calendar")]
pub mod calendar;
#[cfg(feature = "clipboard")]
pub mod clipboard;
#[cfg(feature = "contacts")]
pub mod contacts;
#[cfg(feature = "fs")]
pub mod fs;
#[cfg(all(feature = "net", feature = "proc", any(fuzzing, test)))]
pub mod fuzzing;
#[cfg(feature = "hands")]
pub mod hands;
#[cfg(feature = "keychain")]
pub mod keychain;
#[cfg(feature = "login")]
pub mod login;
#[cfg(feature = "net")]
pub mod net;
#[cfg(feature = "notification")]
pub mod notification;
#[cfg(feature = "proc")]
pub mod proc;

pub mod search;
#[cfg(feature = "shell")]
pub mod shell;
#[cfg(feature = "audio-api")]
pub mod speech;
#[cfg(feature = "system")]
pub mod system;
