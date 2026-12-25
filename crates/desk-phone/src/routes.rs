//! What the server answers (ADR 0645). `GET /` is the page. Every `POST /api/*` names its phone in
//! `X-Desk-Phone` and is sealed with that phone's key: `pair` (with the code's key, once, and the
//! phone's own in it), `hello`, `say`, `stop` and `events`, a stream of sealed frames. Only a peer on
//! the local network with a Host header that names an address is answered. A request a phone sealed,
//! served or refused, is one entry of the permission log; the rest are told as [`crate::told`] says.

use std::net::TcpStream;
use std::sync::Arc;
use std::sync::mpsc::RecvTimeoutError;
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};

use crate::http::{self, Request, Unread};
use crate::hub::{Frame, Unfresh};
use crate::lan::{host_ok, is_local};
use crate::pairing::{millis, rfc3339};
use crate::questions;
use crate::seal::{Key, Sealed, event_aad, open, reply_aad, request_aad, seal};
use crate::shared::{Holder, Shared, lock};
use crate::store::{Device, MAX_DEVICES};
use crate::told::Outcome::{self, Refused, Served, Streamed};
use crate::told::Whose::{self, Anyones, Phones};
use crate::told::{target, tell};

/// How long a whole request may take to arrive, and an answer to leave.
const IO_TIMEOUT: Duration = Duration::from_secs(10);
/// How often a quiet stream says it is still there.
const PING: Duration = Duration::from_secs(20);
/// The longest line a phone may say.
const MAX_LINE: usize = 4000;

/// Answer a connection the server will not serve at once, on the accept thread, before a byte of
/// it is read and without a thread of its own: true when `busy` (as many served as it serves) or
/// its peer is not on the local network. One that sends slowly holds neither a thread nor a slot.
pub fn turn_away(shared: &Shared, stream: &TcpStream, busy: bool) -> bool {
    let local = stream.peer_addr().is_ok_and(|a| is_local(a.ip()));
    if !busy && local {
        return false;
    }
    let _ = stream.set_nonblocking(true);
    let (status, error, reason) = if busy {
        (503, "busy", "busy")
    } else {
        (403, "local network only", "not-local")
    };
    let _ = refuse(stream, status, error);
    tell(shared, "phone", "-".to_owned(), Anyones, Refused(reason));
    true
}

/// Serve one connection.
pub fn serve(shared: &Arc<Shared>, stream: &TcpStream) {
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));
    let request = match http::read(stream, IO_TIMEOUT) {
        Ok(request) => request,
        Err(unread) => {
            let (status, reason) = match unread {
                Unread::TooLarge => (413, "too-large"),
                Unread::Malformed | Unread::Gone => (400, "malformed"),
            };
            if unread != Unread::Gone {
                let _ = refuse(stream, status, "bad request");
            }
            return tell(shared, "phone", "-".to_owned(), Anyones, Refused(reason));
        }
    };
    let target = target(&request.method, &request.path);
    let now = SystemTime::now();
    let named = request
        .header("x-desk-phone")
        .filter(|d| shared.holder(d, now).is_some())
        .map(str::to_owned);
    let caller = named
        .as_ref()
        .map_or("phone".to_owned(), |d| format!("phone:{d}"));
    let (whose, outcome) = route(shared, stream, &request, named.as_deref(), now);
    tell(shared, &caller, target, whose, outcome);
}

fn route(
    shared: &Arc<Shared>,
    stream: &TcpStream,
    request: &Request,
    device: Option<&str>,
    now: SystemTime,
) -> (Whose, Outcome) {
    let turned_away = |status, error, why| {
        let _ = refuse(stream, status, error);
        (Anyones, Refused(why))
    };
    let peer = stream.peer_addr().map(|a| a.ip());
    if !peer.is_ok_and(is_local) {
        return turned_away(403, "local network only", "not-local");
    }
    if !request.header("host").is_some_and(host_ok) {
        return turned_away(403, "local network only", "host");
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
                return turned_away(500, "the page did not build", "malformed");
            };
            let headers = [("Content-Security-Policy", page.csp.as_str())];
            let html = page.html.as_bytes();
            let _ = http::answer(stream, 200, "text/html; charset=utf-8", &headers, html);
            (Anyones, Served)
        }
        ("POST", path) if api.contains(&path) => {
            let Some(device) = device else {
                return turned_away(401, "unpaired", "unpaired");
            };
            match opened(shared, stream, request, device, now) {
                Ok(opened) => (Phones, answer(shared, stream, path, device, &opened, now)),
                Err(why) => (Anyones, Refused(why)),
            }
        }
        (_, path) if path == "/" || api.contains(&path) => {
            turned_away(405, "method not allowed", "malformed")
        }
        _ => turned_away(404, "not found", "not-found"),
    }
}

/// What a phone's own request holds.
struct Opened {
    /// The key it was sealed with, and its answer is.
    key: Key,
    /// That is the code's, not a paired phone's.
    pairing: bool,
    body: Value,
    /// The desk's time then, in milliseconds.
    at: u64,
}

/// A sealed request of `device`, opened and checked fresh; one that is not is refused here, and why
/// is what the log says.
fn opened(
    shared: &Shared,
    stream: &TcpStream,
    request: &Request,
    device: &str,
    now: SystemTime,
) -> Result<Opened, &'static str> {
    let path = request.path.as_str();
    let unpaired = |why| {
        let _ = refuse(stream, 401, "unpaired");
        Err(why)
    };
    let (key, pairing) = match shared.holder(device, now) {
        Some(Holder::Paired(key)) if path != "/api/pair" => (key, false),
        Some(Holder::Pairing(key)) if path == "/api/pair" => (key, true),
        _ => return unpaired("unpaired"),
    };
    let Ok(envelope) = serde_json::from_slice::<Sealed>(&request.body) else {
        return unpaired("sealed");
    };
    let Ok(plain) = open(&key, &request_aad(device, "POST", path), &envelope) else {
        return unpaired("sealed");
    };
    let at = millis(now);
    let body = serde_json::from_slice::<Value>(&plain).unwrap_or_default();
    let Some(t) = body["t"].as_u64() else {
        let _ = refuse(stream, 400, "bad request");
        return Err("malformed");
    };
    match shared.hub.fresh(device, &envelope.n, t, at) {
        Ok(()) => Ok(Opened {
            key,
            pairing,
            body,
            at,
        }),
        Err(Unfresh::Clock) => {
            let clock = json!({ "error": "clock", "now": at });
            let _ = reply(stream, 409, &key, device, path, clock);
            Err("clock")
        }
        Err(Unfresh::Replayed) => unpaired("replayed"),
    }
}

/// Answer a phone's own request.
fn answer(
    shared: &Arc<Shared>,
    stream: &TcpStream,
    path: &str,
    device: &str,
    opened: &Opened,
    now: SystemTime,
) -> Outcome {
    let Opened { key, body, at, .. } = opened;
    if opened.pairing {
        return pair(shared, stream, key, device, body, now);
    }
    shared.saw(device, now);
    let said = match path {
        "/api/hello" => hello(shared, device, *at),
        "/api/say" => {
            let text = body["text"].as_str().unwrap_or_default().trim();
            if text.is_empty() || text.chars().count() > MAX_LINE {
                let _ = refuse(stream, 400, "bad request");
                return Refused("malformed");
            }
            questions::say(shared, device, text, *at)
        }
        "/api/stop" => {
            let turn = body["turn"].as_str().unwrap_or_default();
            let mine = shared.hub.owns(device, turn);
            if mine {
                shared.desk.stop(turn);
            }
            json!({ "stopped": mine, "now": at })
        }
        _ => return events(shared, stream, key, device),
    };
    let _ = reply(stream, 200, key, device, path, said);
    Served
}

/// The code's phone pairs: it becomes a paired phone and the code ends. The key it speaks with from
/// now on is its own, made on the phone and sent sealed with the code's: a code is shown on a screen,
/// where others may see it or a camera keep it, so its key does nothing once a phone has paired.
fn pair(
    shared: &Shared,
    stream: &TcpStream,
    key: &Key,
    device: &str,
    body: &Value,
    now: SystemTime,
) -> Outcome {
    let name = name_of(body["name"].as_str().unwrap_or_default());
    let own = body["key"].as_str().and_then(Key::from_text);
    let Some(own) = own.filter(|own| own != key) else {
        let _ = refuse(stream, 400, "bad request");
        return Refused("malformed");
    };
    {
        let mut store = lock(&shared.store);
        // Two phones may have scanned the code: the first to come here takes it.
        if store.file.devices.len() >= MAX_DEVICES || !shared.take_pending(device) {
            let _ = refuse(stream, 401, "unpaired");
            return Refused("unpaired");
        }
        store.file.devices.push(Device {
            id: device.to_owned(),
            name,
            key: own.to_text(),
            paired_at: rfc3339(now),
            seen_at: None,
        });
        let _ = store.save();
    }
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

/// What a page that opens is told: the desk's time and language, its name, its last lines, what
/// waits and Eris's questions.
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
        "asks": shared.questions.shown(),
    })
}

/// The phone's own name for itself, as one line that shows all it holds: 64 characters at most.
fn name_of(said: &str) -> String {
    let name = desk_text::line(said, 64);
    if name.is_empty() {
        "Phone".to_owned()
    } else {
        name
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
    tell(
        shared,
        &caller,
        "POST /api/events".to_owned(),
        Phones,
        Served,
    );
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
