//! https brains, endue AI among them: the same requests as `http::send`, over rustls with the
//! system's trusted roots (the platform verifier). ureq carries them; its body reader feeds the
//! same JSON and Server-Sent Events readers as plain http. A new connection costs several round
//! trips before anything is asked, so one is kept for the next request (ADR 0981).

use std::io::{self, BufReader};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde_json::Value;
use ureq::http;
use ureq::tls::{RootCerts, TlsConfig};

use crate::here::Here;
use crate::http::{Aside, Endpoint, Response, USER_AGENT, lost};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// How long the brain may take to start answering; a turn's stream then runs as long as it lasts.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(60);
/// How long a quiet connection is kept for the next request. endue AI keeps its end for four minutes
/// (measured 2026-12-25), but some networks on the way forget a connection after two without a word.
const QUIET: Duration = Duration::from_secs(110);

/// ureq's agent, which keeps the connections, the bodies read aside for them, and when and where it
/// was last asked.
struct Kept {
    agent: ureq::Agent,
    aside: Arc<Aside>,
    last: Here,
}

/// The connections kept for the next requests, each of which waits `answer` for its answer to begin.
struct Connections {
    kept: Mutex<Option<Kept>>,
    answer: Duration,
}

static KEPT: Connections = Connections::new(ANSWER_TIMEOUT);

/// Send one request to an https endpoint.
pub(crate) fn send(
    endpoint: &Endpoint,
    token: Option<&str>,
    method: &str,
    path: &str,
    body: Option<&Value>,
) -> io::Result<Response> {
    KEPT.send(endpoint, token, method, path, body)
}

impl Connections {
    const fn new(answer: Duration) -> Self {
        Self {
            kept: Mutex::new(None),
            answer,
        }
    }

    fn lock(&self) -> MutexGuard<'_, Option<Kept>> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The agent with the connections kept so far, or a new one once the computer slept or changed
    /// its network: the other ends are gone, and a request would wait out its time for them.
    fn agent(&self) -> (ureq::Agent, Arc<Aside>) {
        let last = Here::now();
        let mut kept = self.lock();
        let (agent, aside) = kept
            .take()
            .filter(|kept| last.still(&kept.last))
            .map_or_else(
                || (self.agent_anew(), Arc::default()),
                |kept| (kept.agent, kept.aside),
            );
        let asked = (agent.clone(), Arc::clone(&aside));
        *kept = Some(Kept { agent, aside, last });
        asked
    }

    /// An agent that has opened nothing yet.
    fn agent_anew(&self) -> ureq::Agent {
        ureq::Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(0)
            .max_idle_age(QUIET)
            .timeout_connect(Some(CONNECT_TIMEOUT))
            .timeout_recv_response(Some(self.answer))
            .user_agent(USER_AGENT)
            .tls_config(
                TlsConfig::builder()
                    .root_certs(RootCerts::PlatformVerifier)
                    .build(),
            )
            .build()
            .into()
    }

    /// Close every connection that waits for a request, so the next request opens its own.
    fn forget(&self) {
        *self.lock() = None;
    }

    /// Send one request. One that `lost` its connection, or waited for nobody, takes the others kept
    /// with it, for they are as old: asked once more, it goes on a new one.
    fn send(
        &self,
        endpoint: &Endpoint,
        token: Option<&str>,
        method: &str,
        path: &str,
        body: Option<&Value>,
    ) -> io::Result<Response> {
        let mut builder = http::Request::builder()
            .method(method)
            .uri(format!("{}{path}", endpoint.url()))
            .header("accept", "application/json, text/event-stream");
        if let Some(token) = token {
            builder = builder.header("authorization", format!("Bearer {token}"));
        }
        if body.is_some() {
            builder = builder.header("content-type", "application/json");
        }
        let payload = body.map(Value::to_string).unwrap_or_default();
        let request = builder.body(payload).map_err(io::Error::other)?;
        let (agent, aside) = self.agent();
        let response = agent.run(request).map_err(|e| {
            let waited = matches!(e, ureq::Error::Timeout(_));
            let e = e.into_io();
            if waited || lost(&e) {
                self.forget();
            }
            e
        })?;
        let status = response.status().as_u16();
        let content_type = response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let reader = BufReader::new(response.into_body().into_reader());
        let body = Box::new(reader);
        Ok(Response::kept(status, content_type, body, aside))
    }
}

#[cfg(test)]
#[path = "tls_tests.rs"]
mod tests;
