//! Wasmtime host for logic apps and Wasm connectors, and later the supervisor for MCP tool
//! apps (MCP runs inside desk-vm).
//!
//! Logic apps are Wasm components of the `desk:host` world (specs/wit). [`LogicHost`] installs,
//! starts and reloads them and delivers commands and events to them, each in its own store with
//! memory and time limits; every import goes through [`Imports`] to a [`Host`], which desk-core
//! implements. Wasm connectors are components of the `desk:connector` world: [`ConnectorHost`]
//! keeps their instances, syncs them on a [`Clock`] and hands what they bring to an [`IndexSink`].
//! Both hosts measure each app's [`Usage`]: memory, guest time, calls and imports.
//! [`harness`] runs either kind's tests against a scripted desk (`desk app test`).

mod bindings;
mod clock;
mod connector;
mod connector_bindings;
#[cfg(any(fuzzing, test))]
pub mod fuzzing;
pub mod harness;
mod host;
mod imports;
mod limits;
mod logic;
mod manifest;
mod periodic;
mod sink;
mod state;
mod usage;

pub use bindings::Setting;
pub use bindings::{
    Command, CommandInfo, Decision, DirEntry, Duration, EntryKind, Error, ErrorCode,
};
pub use bindings::{
    Failure, FailureCode, FsVersion, Grant, LogEntry, LogLevel, NotifyLevel, Request, Response,
};
pub use clock::{Clock, SystemClock, rfc3339};
pub use connector::{ConnectorHost, check_instance_id, check_instance_settings};
pub use host::Host;
pub use imports::Imports;
pub use limits::{Limits, TICK};
pub use logic::{AppError, LogicHost};
pub use periodic::PeriodicThread;
pub use sink::IndexSink;
pub use usage::Usage;

pub const NAME: &str = env!("CARGO_PKG_NAME");
