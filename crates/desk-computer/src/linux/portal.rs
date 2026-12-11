//! The XDG desktop portal's request pattern: a method answers at once with a Request object, and
//! the result arrives later as that object's `Response` signal, after the person has answered the
//! portal's dialog. The Request's path is known before the call (the sender and a token of ours),
//! so the driver listens there first and cannot miss the answer.

use std::collections::HashMap;
use std::future::poll_fn;
use std::pin::Pin;
use std::sync::atomic::{AtomicU32, Ordering};

use futures_core::Stream;
use zbus::message::Type;
use zbus::{Connection, MatchRule, MessageStream, OwnedVariant, Variant};

use super::bus;
use crate::{Error, ErrorCode};

pub(crate) const DESKTOP: &str = "org.freedesktop.portal.Desktop";
pub(crate) const PATH: &str = "/org/freedesktop/portal/desktop";

/// A method's options (`a{sv}`).
pub(crate) type Options = HashMap<&'static str, Variant<'static>>;
/// A response's results.
pub(crate) type Results = HashMap<String, OwnedVariant>;

/// The Request object path for a call from `unique_name` with `token`.
pub(crate) fn request_path(unique_name: &str, token: &str) -> String {
    let sender = unique_name.trim_start_matches(':').replace('.', "_");
    format!("/org/freedesktop/portal/desktop/request/{sender}/{token}")
}

/// A token of this process, new for each request and session.
pub(crate) fn token() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(1);
    format!(
        "desk{}_{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )
}

/// A Response's code in words: 0 is success, 1 the person cancelled, 2 anything else (the
/// desktop refused, or has no dialog for it).
pub(crate) fn response(code: u32, what: &str) -> Result<(), Error> {
    match code {
        0 => Ok(()),
        1 => Err(Error::new(
            ErrorCode::Cancelled,
            format!("{what}: the person cancelled the desktop's dialog"),
        )),
        _ => Err(Error::new(
            ErrorCode::PermissionDenied,
            format!(
                "{what}: the desktop refused; allow the desk when the desktop asks, or check its \
                 privacy settings for screen sharing and remote control"
            ),
        )),
    }
}

/// What a call answers when the session has no portal, or the portal lacks the interface.
pub(crate) fn missing(interface: &str, what: &str, error: &zbus::Error) -> Error {
    Error::new(
        ErrorCode::Unsupported,
        format!(
            "{what} needs the desktop portal's {interface}, which this desktop does not offer \
             ({error}); install xdg-desktop-portal and the backend for this desktop \
             (xdg-desktop-portal-gnome or -kde), or use an X11 session"
        ),
    )
}

/// Call `method` of the portal's `interface` with `body`, which `make` builds from options that
/// already hold the handle token, and wait for its Response.
pub(crate) async fn request<B>(
    connection: &Connection,
    interface: &'static str,
    method: &'static str,
    what: &str,
    make: impl FnOnce(Options) -> B,
) -> Result<Results, Error>
where
    B: serde::Serialize + zbus::DynamicType,
{
    let token = token();
    let unique = connection
        .unique_name()
        .map(|name| name.to_string())
        .unwrap_or_default();
    let path = request_path(&unique, &token);
    let rule = MatchRule::builder()
        .msg_type(Type::Signal)
        .interface("org.freedesktop.portal.Request")
        .member("Response")
        .path(path.as_str())
        .build()
        .map_err(|e| bus::failed(what, &e))?;
    let mut stream = MessageStream::for_match_rule(rule, connection, None)
        .await
        .map_err(|e| bus::failed(what, &e))?;
    let mut options = Options::new();
    options.insert("handle_token", Variant::from(token));
    connection
        .call_method(Some(DESKTOP), PATH, Some(interface), method, &make(options))
        .await
        .map_err(|e| match bus::error_name(&e) {
            Some(name)
                if name.starts_with("org.freedesktop.DBus.Error.Unknown")
                    || name == "org.freedesktop.DBus.Error.ServiceUnknown" =>
            {
                missing(interface, what, &e)
            }
            _ => bus::failed(what, &e),
        })?;
    let message = poll_fn(|cx| Pin::new(&mut stream).poll_next(cx))
        .await
        .ok_or_else(|| Error::new(ErrorCode::IoError, format!("{what}: the portal went away")))?
        .map_err(|e| bus::failed(what, &e))?;
    let (code, results): (u32, Results) = message
        .body()
        .deserialize()
        .map_err(|e| bus::failed(what, &e))?;
    response(code, what)?;
    Ok(results)
}

/// The interface's `version` property, `None` when the portal lacks the interface.
pub(crate) async fn version(connection: &Connection, interface: &str) -> Option<u32> {
    let reply = connection
        .call_method(
            Some(DESKTOP),
            PATH,
            Some("org.freedesktop.DBus.Properties"),
            "Get",
            &(interface, "version"),
        )
        .await
        .ok()?;
    u32::try_from(reply.body().deserialize::<OwnedVariant>().ok()?).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_request_path_follows_the_sender() {
        assert_eq!(
            request_path(":1.42", "desk7_3"),
            "/org/freedesktop/portal/desktop/request/1_42/desk7_3"
        );
        let (a, b) = (token(), token());
        assert_ne!(a, b);
        assert!(
            a.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'),
            "{a}"
        );
        assert!(response(0, "a screenshot").is_ok());
        let cancelled = response(1, "a screenshot").unwrap_err();
        assert_eq!(cancelled.code, ErrorCode::Cancelled);
        assert!(
            cancelled.message.contains("cancelled"),
            "{}",
            cancelled.message
        );
        let refused = response(2, "a screenshot").unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied);
        assert!(
            refused.message.contains("allow the desk"),
            "{}",
            refused.message
        );
    }
}
