//! The net side of `Core`: net.fetch over desk-sys `net`. The permission engine checks the URL's host
//! against the `net:fetch` scope before anything connects; the scope's hosts then go to desk-sys as
//! the allowlist, which checks every redirect the same way. Any status is a result; a body that is not
//! UTF-8 comes back as base64. The call waits for the whole response on the caller's thread, as
//! fs.read does: hosts call `Core::handle` off their UI thread. An app Eris made, and a view it
//! supplies, reach only the public internet (`fetch_public`, ADR 0949).

use std::time::Duration;

use base64::Engine as _;
use desk_bridge::{Encoding, ErrorCode, HttpMethod, NetFetchParams, NetFetchResult, Permission};
use desk_sys::net::{self as sysnet, Method, Request};

use crate::approvals::Action;
use crate::handler::{Answer, Core, error, json, sys_error};

impl Core {
    pub(crate) fn net_fetch(&self, caller: &str, params: NetFetchParams) -> Answer {
        let allowed_hosts = params.scope.hosts.clone();
        let scope = Permission::NetFetch(params.scope);
        let body = match (params.body, params.body_encoding.unwrap_or(Encoding::Utf8)) {
            (None, _) => None,
            (Some(text), Encoding::Utf8) => Some(text.into_bytes()),
            (Some(text), Encoding::Base64) => Some(
                base64::engine::general_purpose::STANDARD
                    .decode(text)
                    .map_err(|e| error(ErrorCode::InvalidParams, format!("not base64: {e}")))?,
            ),
        };
        let method = params.method.unwrap_or(HttpMethod::GET);
        let fetch = Action::Fetch {
            method: method_name(method),
            url: &params.url,
        };
        // For a view an app supplies, that app must reach the host too (ADR 0948).
        let supplier = self.check_view(caller, params.view.as_ref(), &scope, &fetch.target())?;
        let made = [Some(caller), supplier.as_deref()]
            .into_iter()
            .flatten()
            .any(|app| self.local_folder_of(app).is_some());
        let approved = self.authorize_action(caller, &scope, fetch)?;
        // An approval authorizes the reviewed host. A redirect must stay there.
        let allowed_hosts = if approved {
            sysnet::exact_host(&params.url).into_iter().collect()
        } else {
            allowed_hosts
        };
        let request = Request {
            url: params.url,
            method: method_of(method),
            headers: params.headers.unwrap_or_default(),
            body,
            timeout: params.timeout_ms.map(Duration::from_millis),
            allowed_hosts,
        };
        let send = if made {
            sysnet::fetch_public
        } else {
            sysnet::fetch
        };
        let response = send(&request).map_err(sys_error)?;
        let (body, body_encoding) = match String::from_utf8(response.body) {
            Ok(text) => (text, Encoding::Utf8),
            Err(err) => (
                base64::engine::general_purpose::STANDARD.encode(err.into_bytes()),
                Encoding::Base64,
            ),
        };
        json(NetFetchResult {
            status: u64::from(response.status),
            headers: response.headers,
            body,
            body_encoding,
        })
    }
}

fn method_name(method: HttpMethod) -> &'static str {
    match method {
        HttpMethod::GET => "GET",
        HttpMethod::HEAD => "HEAD",
        HttpMethod::POST => "POST",
        HttpMethod::PUT => "PUT",
        HttpMethod::PATCH => "PATCH",
        HttpMethod::DELETE => "DELETE",
        HttpMethod::OPTIONS => "OPTIONS",
    }
}

fn method_of(method: HttpMethod) -> Method {
    match method {
        HttpMethod::GET => Method::Get,
        HttpMethod::HEAD => Method::Head,
        HttpMethod::POST => Method::Post,
        HttpMethod::PUT => Method::Put,
        HttpMethod::PATCH => Method::Patch,
        HttpMethod::DELETE => Method::Delete,
        HttpMethod::OPTIONS => Method::Options,
    }
}
