//! D-Bus for the driver: zbus on a Tokio runtime of the driver's own (one worker thread, kept for
//! the life of the process), so a blocking `Computer` call works from any thread, one that drives
//! a runtime of its own included. A call hands its future to that runtime and waits for the
//! answer within a time limit; the future is dropped when the limit passes.

use std::future::Future;
use std::sync::{OnceLock, mpsc};
use std::time::Duration;

use tokio::runtime::Runtime;
use zbus::Connection;

use crate::{Error, ErrorCode};

/// How long one D-Bus message may take before it answers `timeout`: a hung app must not stall a
/// walk of its tree, as on macOS (1.5 s there).
pub(crate) const CALL_TIMEOUT: Duration = Duration::from_millis(1_500);

fn runtime() -> Result<&'static Runtime, Error> {
    static RUNTIME: OnceLock<Result<Runtime, String>> = OnceLock::new();
    RUNTIME
        .get_or_init(|| {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(1)
                .thread_name("desk-computer d-bus")
                .enable_all()
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| Error::new(ErrorCode::IoError, format!("starting D-Bus: {e}")))
}

/// Run `future` on the driver's runtime and wait for it, at most `limit`.
pub(crate) fn run<T, F>(limit: Duration, what: &str, future: F) -> Result<T, Error>
where
    T: Send + 'static,
    F: Future<Output = Result<T, Error>> + Send + 'static,
{
    let (answer, answered) = mpsc::sync_channel(1);
    runtime()?.spawn(async move {
        let result = tokio::time::timeout(limit, future).await;
        let _ = answer.send(result);
    });
    match answered.recv() {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err(Error::new(
            ErrorCode::Timeout,
            format!("{what}: no answer within {} s", limit.as_secs_f32()),
        )),
        Err(_) => Err(Error::new(
            ErrorCode::Internal,
            format!("{what}: the D-Bus thread ended"),
        )),
    }
}

/// The session bus, opened on the driver's runtime.
pub(crate) fn session() -> Result<Connection, Error> {
    run(Duration::from_secs(10), "opening the session bus", async {
        zbus::connection::Builder::session()
            .method_timeout(CALL_TIMEOUT)
            .build()
            .await
            .map_err(|e| {
                Error::new(
                    ErrorCode::Unsupported,
                    format!(
                        "computer use on Linux needs the D-Bus session bus, which cannot be \
                         reached: {e}"
                    ),
                )
            })
    })
}

/// A connection to the bus at `address`, such as the accessibility bus.
pub(crate) async fn connect(address: &str, timeout: Duration) -> zbus::Result<Connection> {
    zbus::connection::Builder::address(address)
        .method_timeout(timeout)
        .build()
        .await
}

/// The D-Bus name of an error reply, such as `org.freedesktop.DBus.Error.UnknownObject`.
pub(crate) fn error_name(error: &zbus::Error) -> Option<String> {
    use zbus::DBusError as _;
    match error {
        zbus::Error::MethodError(name, _, _) => Some(name.to_string()),
        zbus::Error::FDO(error) => Some(error.name().to_string()),
        _ => None,
    }
}

/// A D-Bus error in words: what was asked, and the bus's answer, under the closest code.
pub(crate) fn failed(what: &str, error: &zbus::Error) -> Error {
    let name = error_name(error).unwrap_or_default();
    let code = match name.trim_start_matches("org.freedesktop.") {
        "DBus.Error.UnknownObject" | "DBus.Error.ServiceUnknown" | "DBus.Error.NameHasNoOwner" => {
            ErrorCode::NotFound
        }
        "DBus.Error.UnknownMethod"
        | "DBus.Error.UnknownInterface"
        | "DBus.Error.UnknownProperty"
        | "DBus.Error.NotSupported" => {
            return Error::new(
                ErrorCode::Unsupported,
                format!("{what}: the app does not support it ({name})"),
            );
        }
        "DBus.Error.AccessDenied" | "portal.Error.NotAllowed" => ErrorCode::PermissionDenied,
        "DBus.Error.NoReply" | "DBus.Error.Timeout" => ErrorCode::Timeout,
        "DBus.Error.InvalidArgs" | "portal.Error.InvalidArgument" => ErrorCode::InvalidParams,
        _ => ErrorCode::IoError,
    };
    Error::new(code, format!("{what}: {error}"))
}
