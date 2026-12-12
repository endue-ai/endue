//! MCP's Streamable HTTP transport to a server on this computer (ADR 0562), from the client's side,
//! under the same [`Connection`] the stdio transport uses. Each JSON-RPC message the connection
//! writes is POSTed on a thread of its own; the server's reply, a JSON body or a request-scoped SSE
//! stream, is handed to the connection's reader as lines, as a stdio server would write them. The
//! session id the server gives (`Mcp-Session-Id`) and the protocol version agreed in the handshake go
//! with every later request; notifications go in order, each request on a thread of its own. The client connects to 127.0.0.1 only, through no proxy, following no
//! redirect. A request the server cannot be reached for fails at once with the reason, and the
//! connection ends, as a stdio server's does when it exits. Closing ends the session with `DELETE`.

use std::io::{BufRead, BufReader, PipeWriter, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use serde_json::{Value, json};
use ureq::Agent;

use crate::rpc::{Connection, Sink};

/// The largest reply or SSE event read.
const BODY_MAX: u64 = 16 * 1024 * 1024;
/// How long connecting to the local server may take.
const CONNECT_WAIT: Duration = Duration::from_secs(5);
/// The JSON-RPC code of a request that could not be delivered.
const UNREACHABLE: i64 = -32000;

/// One server's HTTP session.
pub struct Link {
    agent: Agent,
    url: String,
    /// Headers sent with every request: the server's secrets (ADR 0564).
    headers: Vec<(String, String)>,
    session: Mutex<Option<String>>,
    protocol: Mutex<Option<String>>,
    /// Where replies go to the connection's reader; None once closed.
    out: Mutex<Option<PipeWriter>>,
    closed: AtomicBool,
}

impl Link {
    /// Open a connection to the server at `url` (already a 127.0.0.1 address), sending `headers`
    /// with every request.
    pub fn connect(
        url: &str,
        headers: Vec<(String, String)>,
        sink: Sink,
    ) -> std::io::Result<(Arc<Self>, Arc<Connection>)> {
        let config = Agent::config_builder()
            .proxy(None)
            .max_redirects(0)
            .http_status_as_error(false)
            .timeout_connect(Some(CONNECT_WAIT))
            .build();
        let (reader, writer) = std::io::pipe()?;
        let link = Arc::new(Self {
            agent: Agent::new_with_config(config),
            url: url.to_owned(),
            headers,
            session: Mutex::new(None),
            protocol: Mutex::new(None),
            out: Mutex::new(Some(writer)),
            closed: AtomicBool::new(false),
        });
        let input = Poster {
            link: Arc::clone(&link),
            line: Vec::new(),
        };
        let connection = Connection::start(reader, input, sink)?;
        Ok((link, connection))
    }

    /// End the session: `DELETE` it when the server gave one, and end the connection's reader.
    pub fn close(&self) {
        if self.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        lock(&self.out).take();
        if let Some(session) = lock(&self.session).clone() {
            let mut request = self
                .agent
                .delete(&self.url)
                .header("mcp-session-id", &session);
            for (name, value) in &self.headers {
                request = request.header(name, value);
            }
            let _ = request.call();
        }
    }

    /// POST one message and hand on what the server answers.
    fn post(&self, line: &str) {
        let message: Value = serde_json::from_str(line).unwrap_or(Value::Null);
        let id = message
            .get("id")
            .filter(|_| message.get("method").is_some());
        let mut request = self
            .agent
            .post(&self.url)
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream");
        for (name, value) in &self.headers {
            request = request.header(name, value);
        }
        if let Some(session) = lock(&self.session).clone() {
            request = request.header("mcp-session-id", &session);
        }
        if let Some(protocol) = lock(&self.protocol).clone() {
            request = request.header("mcp-protocol-version", &protocol);
        }
        let response = match request.send(line) {
            Ok(response) => response,
            Err(why) => {
                self.fail(id, &format!("cannot reach {}: {why}", self.url));
                return self.close();
            }
        };
        let status = response.status().as_u16();
        if let Some(session) = response.headers().get("mcp-session-id")
            && let Ok(session) = session.to_str()
        {
            *lock(&self.session) = Some(session.to_owned());
        }
        if status == 404 && lock(&self.session).is_some() {
            self.fail(id, "the server ended the session");
            return self.close();
        }
        if !(200..300).contains(&status) {
            return self.fail(id, &format!("the server answered HTTP {status}"));
        }
        let stream = response
            .headers()
            .get("content-type")
            .and_then(|kind| kind.to_str().ok())
            .is_some_and(|kind| kind.starts_with("text/event-stream"));
        let body = response.into_body().into_reader();
        if stream {
            self.events(body);
        } else {
            let mut text = String::new();
            if body.take(BODY_MAX).read_to_string(&mut text).is_ok() && !text.trim().is_empty() {
                self.emit(&text);
            }
        }
    }

    /// Hand on each `data` of an SSE stream as one message.
    fn events(&self, body: impl Read) {
        let mut reader = BufReader::new(body.take(BODY_MAX));
        let mut data = String::new();
        let mut line = String::new();
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            let text = line.trim_end_matches(['\r', '\n']);
            if text.is_empty() {
                if !data.is_empty() {
                    self.emit(&data);
                    data.clear();
                }
            } else if let Some(field) = text.strip_prefix("data:") {
                if !data.is_empty() {
                    data.push('\n');
                }
                data.push_str(field.strip_prefix(' ').unwrap_or(field));
            }
        }
        if !data.is_empty() {
            self.emit(&data);
        }
    }

    /// Give the reader one message as a line. The handshake's answer sets the protocol version.
    fn emit(&self, text: &str) {
        let Ok(value) = serde_json::from_str::<Value>(text) else {
            return;
        };
        if let Some(version) = value
            .pointer("/result/protocolVersion")
            .and_then(Value::as_str)
        {
            *lock(&self.protocol) = Some(version.to_owned());
        }
        let mut line = value.to_string();
        line.push('\n');
        if let Some(out) = lock(&self.out).as_mut() {
            let _ = out.write_all(line.as_bytes());
        }
    }

    /// Fail the request `id` (if the message was one) with `why`.
    fn fail(&self, id: Option<&Value>, why: &str) {
        if let Some(id) = id {
            let error = json!({ "jsonrpc": "2.0", "id": id,
                "error": { "code": UNREACHABLE, "message": why } });
            self.emit(&error.to_string());
        }
    }
}

/// The connection's input: each line written is POSTed on its own thread.
struct Poster {
    link: Arc<Link>,
    line: Vec<u8>,
}

impl Write for Poster {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        if self.link.closed.load(Ordering::SeqCst) {
            return Err(std::io::ErrorKind::BrokenPipe.into());
        }
        self.line.extend_from_slice(bytes);
        while let Some(end) = self.line.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = self.line.drain(..=end).collect();
            let line = String::from_utf8_lossy(&line).trim().to_owned();
            if line.is_empty() {
                continue;
            }
            // A notification is short and goes in order (`notifications/initialized` before
            // anything else); a request may take minutes, so it runs on its own thread.
            if notification(&line) {
                self.link.post(&line);
                continue;
            }
            let link = Arc::clone(&self.link);
            thread::Builder::new()
                .name("desk-mcp-http".to_owned())
                .spawn(move || link.post(&line))?;
        }
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl Drop for Poster {
    /// The connection closed its input: the session ends.
    fn drop(&mut self) {
        self.link.close();
    }
}

/// Whether `line` is a notification: a method and no id.
fn notification(line: &str) -> bool {
    serde_json::from_str::<Value>(line)
        .is_ok_and(|message| message.get("method").is_some() && message.get("id").is_none())
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
