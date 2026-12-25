//! A fetch limited by silence rather than by its whole time (issue 1807): a large download on a slow
//! line arrives as long as bytes keep coming, and one that stops fails within the limit, saying so.

use std::time::Duration;

use url::Url;

use super::{Limits, Request, Response, fetch_limited};
use crate::{Error, ErrorCode};

/// `fetch_at_most`, limited by silence rather than by time: the call fails with `timeout` once no
/// byte of the answer, headers or body, has arrived for `stall`, with a line that says the download
/// stalled, naming the host and the limit. It takes as long as the answer keeps coming, unless
/// `request.timeout` is set, which still bounds the whole call. Redirects, the host allowlist and
/// `max` hold as in `fetch_at_most`.
///
/// The limit is ureq's, on the socket, with no watchdog of the desk's own. `timeout_per_read`
/// bounds each transport read (the TLS handshake, the headers, every piece of the body) and
/// `timeout_per_write` each write of the request, each read and write starting it afresh; neither
/// covers resolving the host or the TCP connect, so `timeout_resolve` and `timeout_connect` take
/// the same limit, once each per request. No step of the call can therefore wait longer than
/// `stall` for the other side.
pub fn fetch_with_stall(request: &Request, stall: Duration, max: u64) -> Result<Response, Error> {
    let limits = Limits {
        stall: Some(stall),
        ..Limits::default()
    };
    fetch_limited(request, max, limits)
}

/// The error of a failed call to `url`: one past the stall limit, when there is one, says the
/// download stalled; anything else is as `fetch` answers it.
pub(super) fn call_error(url: &Url, err: &ureq::Error, stall: Option<Duration>) -> Error {
    match (err, stall) {
        (ureq::Error::Timeout(kind), Some(stall)) if *kind != ureq::Timeout::Global => {
            stalled(url, stall)
        }
        _ => super::call_error(url, err),
    }
}

fn stalled(url: &Url, stall: Duration) -> Error {
    let host = url.host_str().unwrap_or_default();
    let port = url
        .port()
        .map(|port| format!(":{port}"))
        .unwrap_or_default();
    let waited = match stall.as_millis() {
        ms if ms % 1000 == 0 => format!("{} s", ms / 1000),
        ms => format!("{ms} ms"),
    };
    let why = format!("{url}: the download stalled: {host}{port} sent nothing for {waited}");
    Error::new(ErrorCode::Timeout, why)
}
