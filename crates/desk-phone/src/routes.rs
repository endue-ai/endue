//! What the server answers (ADR 0645). `GET /` is the page. Every `POST /api/*` names its phone in
//! `X-Desk-Phone` and is sealed with that phone's key: `pair` (with the pairing's key, once),
//! `hello`, `say`, `stop` and `events`, a stream of sealed frames. Only a peer on the local network
//! with a Host header that names an address is answered, and every request, served or refused, is
//! one entry of the permission log.

use std::net::TcpStream;
use std::sync::Arc;
use std::sync::mpsc::RecvTimeoutError;
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};

use crate::desk::Logged;
use crate::http::{self, Request, Unread};
use crate::hub::{Frame, Unfresh};
use crate::lan::{host_ok, is_local};
use crate::pairing::{millis, rfc3339};
use crate::seal::{Key, Sealed, event_aad, open, reply_aad, request_aad, seal};
use crate::shared::{Holder, Shared, lock};
use crate::store::{Device, MAX_DEVICES};

/// How long a request may take to arrive, and an answer to leave.
const IO_TIMEOUT: Duration = Duration::from_secs(10);
/// How often a quiet stream says it is still there.
const PING: Duration = Duration::from_secs(20);
/// The longest line a phone may say.
const MAX_LINE: usize = 4000;

/// What came of a request, for the log: served, refused for a reason, or logged already (a
/// stream, logged when it opens, since it may then stay open for hours).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Outcome {
    Served,
    Refused(&'static str),
    Streamed,
}
use Outcome::{Refused, Served, Streamed};

/// Serve one connection.
pub fn serve(shared: &Arc<Shared>, stream: &TcpStream, busy: bool) {
    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));
    let request = match http::read(stream) {
        Ok(request) => request,
        Err(unread) => {
            let (status, reason) = match unread {
                Unread::TooLarge => (413, "too-large"),
                Unread::Malformed | Unread::Gone => (400, "malformed"),
            };
            if unread != Unread::Gone {
                let _ = refuse(stream, status, "bad request");
            }
            return log(shared, "phone", "-".to_owned(), Refused(reason));
        }
    };
    let target = format!("{} {}", request.method, request.path);
    let now = SystemTime::now();
    let named = request
        .header("x-desk-phone")
        .filter(|d| shared.holder(d, now).is_some())
        .map(str::to_owned);
    let caller = named
        .as_ref()
        .map_or("phone".to_owned(), |d| format!("phone:{d}"));
    let outcome = route(shared, stream, &request, named.as_deref(), busy, now);
    log(shared, &caller, target, outcome);
}

fn log(shared: &Shared, caller: &str, target: String, outcome: Outcome) {
    let (allowed, reason) = match outcome {
        Served => (true, None),
        Refused(reason) => (false, Some(reason)),
        Streamed => return,
    };
    shared.desk.log(Logged {
        caller: caller.to_owned(),
        target,
        allowed,
        reason,
    });
}

fn route(
    shared: &Arc<Shared>,
    stream: &TcpStream,
    request: &Request,
    device: Option<&str>,
    busy: bool,
    now: SystemTime,
) -> Outcome {
    if busy {
        let _ = refuse(stream, 503, "busy");
        return Refused("busy");
    }
    let peer = stream.peer_addr().map(|a| a.ip());
    if !peer.is_ok_and(is_local) {
        let _ = refuse(stream, 403, "local network only");
        return Refused("not-local");
    }
    if !request.header("host").is_some_and(host_ok) {
        let _ = refuse(stream, 403, "local network only");
        return Refused("host");
    }
    let api = [
        "/api/pair",
        "/api/hello",
        "/api/say",
        "/api/stop",
        "/api/events",
    ];
    match (request.method.as_str(), request.path.as_str()) {
        ("GET", "/") => {
            let Some(page) = &shared.page else {
                let _ = refuse(stream, 500, "the page did not build");
                return Refused("malformed");
            };
            let headers = [("Content-Security-Policy", page.csp.as_str())];
            let html = page.html.as_bytes();
            let _ = http::answer(stream, 200, "text/html; charset=utf-8", &headers, html);
            Served
        }
        ("POST", path) if api.contains(&path) => match device {
            Some(device) => sealed(shared, stream, request, device, now),
            None => {
                let _ = refuse(stream, 401, "unpaired");
                Refused("unpaired")
            }
        },
        (_, path) if path == "/" || api.contains(&path) => {
            let _ = refuse(stream, 405, "method not allowed");
            Refused("malformed")
        }
        _ => {
            let _ = refuse(stream, 404, "not found");
            Refused("not-found")
        }
    }
}

/// A sealed request of `device`: opened, checked fresh, then answered.
fn sealed(
    shared: &Arc<Shared>,
    stream: &TcpStream,
    request: &Request,
    device: &str,
    now: SystemTime,
) -> Outcome {
    let path = request.path.as_str();
    let (key, pairing) = match shared.holder(device, now) {
        Some(Holder::Paired(key)) if path != "/api/pair" => (key, false),
        Some(Holder::Pairing(key)) if path == "/api/pair" => (key, true),
        _ => {
            let _ = refuse(stream, 401, "unpaired");
            return Refused("unpaired");
        }
    };
    let Ok(envelope) = serde_json::from_slice::<Sealed>(&request.body) else {
        let _ = refuse(stream, 401, "unpaired");
        return Refused("sealed");
    };
    let Ok(plain) = open(&key, &request_aad(device, "POST", path), &envelope) else {
        let _ = refuse(stream, 401, "unpaired");
        return Refused("sealed");
    };
    let Ok(body) = serde_json::from_slice::<Value>(&plain) else {
        let _ = refuse(stream, 400, "bad request");
        return Refused("malformed");
    };
    let Some(t) = body["t"].as_u64() else {
        let _ = refuse(stream, 400, "bad request");
        return Refused("malformed");
    };
    let at = millis(now);
    match shared.hub.fresh(device, &envelope.n, t, at) {
        Ok(()) => {}
        Err(Unfresh::Clock) => {
            let clock = json!({ "error": "clock", "now": at });
            let _ = reply(stream, 409, &key, device, path, clock);
            return Refused("clock");
        }
        Err(Unfresh::Replayed) => {
            let _ = refuse(stream, 401, "unpaired");
            return Refused("replayed");
        }
    }
    if pairing {
        return pair(shared, stream, &key, device, &body, now);
    }
    shared.saw(device, now);
    let answer = match path {
        "/api/hello" => hello(shared, device, at),
        "/api/say" => {
            let text = body["text"].as_str().unwrap_or_default().trim();
            if text.is_empty() || text.chars().count() > MAX_LINE {
                let _ = refuse(stream, 400, "bad request");
                return Refused("malformed");
            }
            match shared.desk.say(text) {
                Ok(turn) => {
                    shared.hub.said(device, text, &turn);
                    json!({ "turn": turn, "now": at })
                }
                Err(why) => json!({ "failed": why, "now": at }),
            }
        }
        "/api/stop" => {
            let turn = body["turn"].as_str().unwrap_or_default();
            let mine = shared.hub.owns(device, turn);
            if mine {
                shared.desk.stop(turn);
            }
            json!({ "stopped": mine, "now": at })
        }
        _ => return events(shared, stream, &key, device),
    };
    let _ = reply(stream, 200, &key, device, path, answer);
    Served
}

/// The pairing's phone pairs: it becomes a paired phone and the pairing ends.
fn pair(
    shared: &Shared,
    stream: &TcpStream,
    key: &Key,
    device: &str,
    body: &Value,
    now: SystemTime,
) -> Outcome {
    let name = name_of(body["name"].as_str().unwrap_or_default());
    {
        let mut store = lock(&shared.store);
        if store.file.devices.len() >= MAX_DEVICES {
            let _ = refuse(stream, 401, "unpaired");
            return Refused("unpaired");
        }
        store.file.devices.push(Device {
            id: device.to_owned(),
            name: name.clone(),
            key: key.to_text(),
            paired_at: rfc3339(now),
            seen_at: None,
        });
        let _ = store.save();
    }
    *lock(&shared.pending) = None;
    shared.saw(device, now);
    shared.desk.changed(Some(device.to_owned()));
    let at = millis(now);
    let _ = reply(
        stream,
        200,
        key,
        device,
        "/api/pair",
        hello(shared, device, at),
    );
    Served
}

/// What a page that opens is told: the desk's time and language, its name, its last lines and
/// what waits.
fn hello(shared: &Shared, device: &str, now: u64) -> Value {
    let name = lock(&shared.store).device(device).map(|d| d.name.clone());
    let waiting = shared.desk.waiting();
    shared.hub.set_waiting(waiting.clone());
    json!({
        "type": "hello",
        "now": now,
        "lang": shared.desk.language(),
        "name": name,
        "lines": shared.hub.lines(device),
        "waiting": waiting,
    })
}

/// The phone's own name for itself, made safe to show: no control characters, 64 at most.
fn name_of(said: &str) -> String {
    let name: String = said.chars().filter(|c| !c.is_control()).take(64).collect();
    let name = name.trim();
    if name.is_empty() {
        "Phone".to_owned()
    } else {
        name.to_owned()
    }
}

/// The open page's stream: sealed frames, one a line, until the page or the desk ends it.
fn events(shared: &Arc<Shared>, stream: &TcpStream, key: &Key, device: &str) -> Outcome {
    if http::begin_chunks(stream, "application/x-ndjson").is_err() {
        return Refused("malformed");
    }
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));
    let (id, frames) = shared.hub.open(device);
    shared.desk.changed(None);
    let hello = hello(shared, device, millis(SystemTime::now()));
    let aad = event_aad(device);
    let mut seq = 0_u64;
    let mut send = |mut frame: Value| {
        seq += 1;
        frame["seq"] = json!(seq);
        let sealed = seal(key, &aad, frame.to_string().as_bytes());
        let mut line = serde_json::to_vec(&sealed).unwrap_or_default();
        line.push(b'\n');
        http::chunk(stream, &line)
    };
    // Logged as it opens: it may then stay open for hours.
    let caller = format!("phone:{device}");
    log(shared, &caller, "POST /api/events".to_owned(), Served);
    if send(hello).is_ok() {
        loop {
            let sent = match frames.recv_timeout(PING) {
                Ok(Frame::Data(frame)) => send(frame),
                Ok(Frame::Bye(why)) => {
                    let _ = send(json!({ "type": "bye", "why": why }));
                    break;
                }
                Err(RecvTimeoutError::Timeout) => {
                    send(json!({ "type": "ping", "now": millis(SystemTime::now()) }))
                }
                Err(RecvTimeoutError::Disconnected) => break,
            };
            if sent.is_err() {
                break;
            }
        }
    }
    let _ = http::end(stream);
    if shared.hub.closed(device, id) {
        shared.desk.changed(None);
    }
    // Logged at the start; the caller logs nothing more for it.
    Streamed
}

fn reply(
    stream: &TcpStream,
    status: u16,
    key: &Key,
    device: &str,
    path: &str,
    value: Value,
) -> std::io::Result<()> {
    let sealed = seal(key, &reply_aad(device, path), value.to_string().as_bytes());
    let body = serde_json::to_vec(&sealed).unwrap_or_default();
    http::answer(stream, status, "application/json", &[], &body)
}

fn refuse(stream: &TcpStream, status: u16, error: &str) -> std::io::Result<()> {
    let body = json!({ "error": error }).to_string();
    http::answer(stream, status, "application/json", &[], body.as_bytes())
}
