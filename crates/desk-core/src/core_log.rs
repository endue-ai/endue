//! The log side of `Core`: log.write to the caller's own channel, log.tail under `log:read`,
//! `Core::log` for desk-core's own channel, `core`, and `Core::log_from` for the desk's other ones
//! (ADR 0431). The core stamps each entry with its clock and masks secret-looking fields before the
//! entry reaches the ring, the file (`log.rs`) or the bus, where `log.entry` goes to the subscribers
//! that hold `log:read`.

use crate::perm_log::PERM_CHANNEL;
use std::path::PathBuf;
use std::sync::MutexGuard;
use std::time::SystemTime;

use desk_bridge::{
    BridgeEvent, ErrorCode, EventName, LogEntry, LogEntryEvent, LogLevel, LogReadPermission,
    LogTailParams, LogTailResult, LogWriteParams, LogWriteResult, Permission,
};
use serde_json::{Map, Value};

use crate::handler::{Answer, Core, error, json};
use crate::log::{Log, mask};
use crate::perm::Target;
use crate::time::rfc3339_millis;

/// The longest message log.write takes, in characters.
const MAX_MESSAGE_CHARS: usize = 8_000;

/// How many entries log.tail answers without a `count`, and at most.
const TAIL_DEFAULT: u64 = 100;
const TAIL_MAX: u64 = 1_000;

/// desk-core's own channel.
const CORE_CHANNEL: &str = "core";

impl Core {
    /// Keep the log in `dir` (the app's logs folder) as `desk.log` and `desk.log.1`, and start with
    /// the entries they hold. Without it the log lasts until the core goes.
    pub fn with_log_dir(self, dir: PathBuf) -> Self {
        *self.log_book() = Log::open(dir);
        self
    }

    /// Write to desk-core's own channel, `core`, as log.write does for a caller.
    pub fn log(
        &self,
        level: LogLevel,
        message: impl Into<String>,
        fields: Option<Map<String, Value>>,
    ) {
        self.append(CORE_CHANNEL, level, message.into(), fields);
    }

    /// Write to `channel`, one of the desk's own: its name has no dot, so it is no app's. An entry is
    /// stamped as it is written, and one that had to wait says in `saidAt` when it was `said`.
    pub fn log_from(
        &self,
        channel: &str,
        level: LogLevel,
        message: impl Into<String>,
        mut fields: Map<String, Value>,
        said: Option<SystemTime>,
    ) {
        if let Some(said) = said {
            fields.insert("saidAt".to_owned(), rfc3339_millis(said).into());
        }
        let fields = (!fields.is_empty()).then_some(fields);
        self.append(channel, level, message.into(), fields);
    }

    /// The entry that the log would keep, were it written at `at`: for a start that ends without a
    /// core, which keeps its own.
    pub fn log_entry(
        at: SystemTime,
        channel: &str,
        level: LogLevel,
        message: impl Into<String>,
        fields: Option<Map<String, Value>>,
    ) -> LogEntry {
        LogEntry {
            at: rfc3339_millis(at),
            channel: channel.to_owned(),
            level,
            message: message.into(),
            fields: fields.map(mask),
        }
    }

    pub(crate) fn log_write(&self, caller: &str, params: LogWriteParams) -> Answer {
        let length = params.message.chars().count();
        if !(1..=MAX_MESSAGE_CHARS).contains(&length) {
            return Err(error(
                ErrorCode::InvalidParams,
                format!("a message is 1 to {MAX_MESSAGE_CHARS} characters; this one is {length}"),
            ));
        }
        self.append(caller, params.level, params.message, params.fields);
        json(LogWriteResult {})
    }

    pub(crate) fn log_tail(&self, caller: &str, params: LogTailParams) -> Answer {
        let count = params.count.unwrap_or(TAIL_DEFAULT);
        if !(1..=TAIL_MAX).contains(&count) {
            return Err(error(
                ErrorCode::InvalidParams,
                format!("count is 1 to {TAIL_MAX}; asked {count}"),
            ));
        }
        self.check(caller, &Permission::LogRead(params.scope), &Target::None)?;
        // The permission log names every caller's grants and calls: it is the person's to read,
        // through the app that answers for them (perm:manage), the runtime or the CLI.
        let everything = params.channel.is_none();
        if (everything || params.channel.as_deref() == Some(PERM_CHANNEL))
            && !["desk", "cli"].contains(&caller)
            && (self.permissions())
                .authorize(caller, &crate::core_perm::perm_manage(), &Target::None)
                .is_err()
        {
            if !everything {
                let why = "the permission log is read through the person's permissions app";
                return Err(error(ErrorCode::PermissionDenied, why.to_owned()));
            }
            let mut entries: Vec<_> = (self.log_book().tail(None, TAIL_MAX as usize).into_iter())
                .filter(|entry| entry.channel != PERM_CHANNEL)
                .collect();
            entries.drain(..entries.len().saturating_sub(count as usize));
            return json(LogTailResult { entries });
        }
        let entries = self
            .log_book()
            .tail(params.channel.as_deref(), count as usize);
        json(LogTailResult { entries })
    }

    /// Stamp, mask and keep one entry, then publish it as `log.entry`. The stamp and the ring are
    /// taken under one lock, so write order is time order across channels.
    pub(crate) fn append(
        &self,
        channel: &str,
        level: LogLevel,
        message: String,
        fields: Option<Map<String, Value>>,
    ) {
        let to = self.log_readers();
        let fields = fields.map(mask);
        let mut log = self.log_book();
        let entry = LogEntry {
            at: rfc3339_millis(self.clock.now()),
            channel: channel.to_owned(),
            level,
            message,
            fields,
        };
        log.push(entry.clone());
        self.events().publish_to(
            to,
            BridgeEvent::LogEntry(LogEntryEvent {
                event: Default::default(),
                data: entry,
            }),
        );
    }

    /// The callers subscribed to `log.entry` that hold `log:read`.
    fn log_readers(&self) -> Vec<String> {
        let subscribed = self.recipients(EventName::LogEntry, Vec::new());
        let scope = Permission::LogRead(LogReadPermission {
            permission: Default::default(),
        });
        let permissions = self.permissions();
        subscribed
            .into_iter()
            .filter(|caller| {
                let allowed = permissions.authorize(caller, &scope, &Target::None);
                allowed.is_ok()
            })
            .collect()
    }

    fn log_book(&self) -> MutexGuard<'_, Log> {
        self.log
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
