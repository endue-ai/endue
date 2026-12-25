//! What backs every `desk:host` import. desk-core implements it; tests mock it.

use serde_json::Value;

use crate::bindings::{Command, CommandInfo, Decision, DirEntry, Duration, Error, Failure};
use crate::bindings::{FsVersion, Grant};
use crate::bindings::{LogEntry, LogLevel, NotifyLevel, Request, Response, Setting};

/// The desk side of a logic app's imports, one method per bridge method in the WIT. Every call
/// names the calling app; the implementation attaches that app's grant and scope, as the
/// bridge does for any caller, and answers `permission-denied` for anything not granted. JSON that
/// crosses the WIT as text arrives here parsed.
///
/// Calls come from the thread that runs the app, so implementations must be `Send + Sync`.
pub trait Host: Send + Sync + 'static {
    /// bridge: fs.read
    fn fs_read(&self, app: &str, path: &str) -> Result<Vec<u8>, Error>;
    /// bridge: fs.list
    fn fs_list(&self, app: &str, path: &str) -> Result<Vec<DirEntry>, Error>;
    /// bridge: fs.write. Returns the bytes written.
    fn fs_write(
        &self,
        app: &str,
        path: &str,
        contents: &[u8],
        create_dirs: bool,
    ) -> Result<u64, Error>;
    /// bridge: fs.history. The versions the desk kept of the file, newest first, `limit` at most.
    /// A host that keeps no history answers `unsupported`, as by default.
    fn fs_history(
        &self,
        _app: &str,
        _path: &str,
        _limit: Option<u32>,
    ) -> Result<Vec<FsVersion>, Error> {
        Err(unsupported("fs.history"))
    }
    /// bridge: fs.restore. Writes the version back; returns the bytes written. `unsupported` by
    /// default, as `fs_history`.
    fn fs_restore(&self, _app: &str, _path: &str, _version_id: &str) -> Result<u64, Error> {
        Err(unsupported("fs.restore"))
    }
    /// bridge: net.fetch
    fn net_fetch(&self, app: &str, request: Request) -> Result<Response, Error>;
    /// bridge: ui.notify
    fn ui_notify(
        &self,
        app: &str,
        title: &str,
        body: Option<&str>,
        level: NotifyLevel,
    ) -> Result<(), Error>;
    /// bridge: perm.query. The app's own grants.
    fn perm_query(&self, app: &str) -> Vec<Grant>;
    /// bridge: perm.request. Asks the person; `None` means `session`. A refusal is a decision.
    fn perm_request(
        &self,
        app: &str,
        permission: Value,
        reason: &str,
        duration: Option<Duration>,
    ) -> Result<Decision, Error>;
    /// bridge: store.get. `None` when the key was never set.
    fn store_get(&self, app: &str, key: &str) -> Result<Option<Value>, Error>;
    /// bridge: store.set
    fn store_set(&self, app: &str, key: &str, value: Value) -> Result<(), Error>;
    /// bridge: cmd.register. `args_schema` is JSON text the app host has checked.
    fn cmd_register(&self, app: &str, command: Command) -> Result<(), Error>;
    /// bridge: cmd.unregister
    fn cmd_unregister(&self, app: &str, id: &str) -> Result<(), Error>;
    /// bridge: cmd.list. Coverage by the app's `cmd:invoke` grant is the host's to check.
    fn cmd_list(&self, app: &str) -> Result<Vec<CommandInfo>, Error>;
    /// bridge: cmd.invoke. Returns the invocation id.
    fn cmd_invoke(&self, app: &str, id: &str, args: Option<Value>) -> Result<String, Error>;
    /// bridge: cmd.answer
    fn cmd_answer(
        &self,
        app: &str,
        invocation_id: &str,
        outcome: Result<Value, Failure>,
    ) -> Result<(), Error>;
    /// bridge: events.subscribe. Returns the subscription id.
    fn events_subscribe(&self, app: &str, names: &[String]) -> Result<String, Error>;
    /// bridge: events.unsubscribe
    fn events_unsubscribe(&self, app: &str, subscription_id: &str) -> Result<(), Error>;
    /// bridge: settings.get. `owner` `None` is the app's own; `None` when the key was never set.
    fn settings_get(
        &self,
        app: &str,
        key: &str,
        owner: Option<&str>,
    ) -> Result<Option<Value>, Error>;
    /// bridge: settings.set
    fn settings_set(&self, app: &str, key: &str, value: Value) -> Result<(), Error>;
    /// bridge: settings.list. `others` false: the app's own; true: what `settings:read` covers.
    fn settings_list(&self, app: &str, others: bool) -> Result<Vec<Setting>, Error>;
    /// bridge: log.write
    fn log_write(
        &self,
        app: &str,
        level: LogLevel,
        message: &str,
        fields: Option<Value>,
    ) -> Result<(), Error>;
    /// bridge: log.tail. `channel` `None` merges every channel; `count` `None` means 100.
    fn log_tail(
        &self,
        app: &str,
        channel: Option<&str>,
        count: Option<u32>,
    ) -> Result<Vec<LogEntry>, Error>;
}

/// The answer of a method a host does not back.
fn unsupported(method: &str) -> Error {
    Error {
        code: crate::bindings::ErrorCode::Unsupported,
        message: format!("{method} is not served by this host"),
    }
}
