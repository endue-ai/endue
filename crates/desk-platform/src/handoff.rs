//! A one-time sign-in for the desk's Browser (ADR 0777): endue AI mints, for the session the desk
//! holds, a code that signs one browser in as the account, and the page of the endue web that
//! takes it and then opens `next`. The code goes to that browser as a cookie the desk plants
//! itself, never in an address, so a link alone signs nobody in. It works once and for a minute;
//! nothing of it is ever logged.

use std::time::Duration;

use desk_sys::net::{MAX_BODY_BYTES, Method};
use serde::Deserialize;
use serde_json::json;

use crate::Platform;
use crate::error::{PlatformError, Result};
use crate::http::unwrap;

const WEB_HANDOFF: &str = "/api/v1/auth/web-handoff";
/// The desk's refresh cookie (identity-service `REFRESH_COOKIE`): the session the browser joins.
const REFRESH_COOKIE: &str = "endue_rt";
/// How long the Browser waits for a sign-in before it goes to the page without one.
const LINK_TIMEOUT: Duration = Duration::from_secs(3);

/// The cookie the code goes in, on the platform's host.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct HandoffCookie {
    pub name: String,
    pub path: String,
}

/// A sign-in for one browser: plant `code` as `cookie`, then open `url`.
#[derive(Clone, PartialEq, Eq, Deserialize)]
pub struct WebLink {
    /// The endue web's page that takes the code, then opens the page asked for.
    pub url: String,
    pub code: String,
    pub cookie: HandoffCookie,
    /// Seconds it works for.
    #[serde(default)]
    pub expires_in: u64,
}

impl std::fmt::Debug for WebLink {
    /// Never the code: it signs in whoever holds it.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("WebLink")
            .field("url", &self.url)
            .field("code", &"…")
            .field("cookie", &self.cookie)
            .field("expires_in", &self.expires_in)
            .finish()
    }
}

impl Platform {
    /// A one-time sign-in to the web, as the session whose refresh cookie is `refresh`, that then
    /// opens `next`: a path on the web (one leading slash).
    pub fn web_link(&self, next: &str, refresh: &str) -> Result<WebLink> {
        let body = json!({ "next": next });
        let mut request = self.request(
            Method::Post,
            WEB_HANDOFF,
            Some(&body),
            LINK_TIMEOUT,
            "application/json",
        );
        let cookie = format!("{REFRESH_COOKIE}={refresh}");
        request.headers.insert("cookie".to_owned(), cookie);
        let reply = self.authenticated(request, MAX_BODY_BYTES)?;
        let what = "sign-in link";
        let value =
            serde_json::from_slice(&reply.body).map_err(|e| PlatformError::unexpected(what, e))?;
        serde_json::from_value(unwrap(value)?).map_err(|e| PlatformError::unexpected(what, e))
    }
}
