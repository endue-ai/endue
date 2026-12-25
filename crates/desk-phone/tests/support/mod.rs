//! A fake desk and a phone that speaks to the page's server over real TCP, sealing as the page does.

#![allow(dead_code)]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, SystemTime};

use desk_bridge::PhoneStatus;
use desk_core::PhoneHost;
use desk_phone::seal::{Key, Sealed, event_aad, open, reply_aad, request_aad, seal};
use desk_phone::{Desk, DeskEvent, Logged, Options, Phone, Waiting};
use serde_json::{Value, json};

/// A desk that keeps what it was asked and says what the test pushes.
#[derive(Default)]
pub struct FakeDesk {
    pub said: Mutex<Vec<String>>,
    pub stopped: Mutex<Vec<String>>,
    pub waiting: Mutex<Vec<Waiting>>,
    pub logs: Mutex<Vec<Logged>>,
    pub changes: Mutex<Vec<Option<String>>>,
    listeners: Mutex<Vec<Sender<DeskEvent>>>,
    /// Steps pushed before brain.say answers, as a fast brain does.
    pub early: Mutex<Vec<(String, Option<String>)>>,
    /// Lines offered to the runtime first: device, line id, text.
    pub offered: Mutex<Vec<(String, String, String)>>,
    /// How the runtime answers an offered line, from another thread as it would: taken, reply.
    pub verdict: Mutex<Option<(bool, Option<String>)>>,
    /// The host the runtime answers through.
    pub host: Mutex<Option<Weak<Phone>>>,
}

impl FakeDesk {
    pub fn push(&self, event: DeskEvent) {
        for tell in self.listeners.lock().unwrap().iter() {
            let _ = tell.send(event.clone());
        }
    }

    pub fn step(&self, turn: &str, kind: &str, text: Option<&str>) {
        self.push(DeskEvent::Turn(desk_phone::TurnStep {
            turn: turn.to_owned(),
            kind: kind.to_owned(),
            text: text.map(str::to_owned),
        }));
    }

    pub fn logs(&self) -> Vec<Logged> {
        self.logs.lock().unwrap().clone()
    }
}

impl Desk for FakeDesk {
    fn say(&self, text: &str) -> Result<String, String> {
        let mut said = self.said.lock().unwrap();
        said.push(text.to_owned());
        let turn = format!("t-{}", said.len());
        drop(said);
        for (kind, text) in self.early.lock().unwrap().drain(..) {
            self.step(&turn, &kind, text.as_deref());
        }
        Ok(turn)
    }
    fn stop(&self, turn: &str) {
        self.stopped.lock().unwrap().push(turn.to_owned());
    }
    fn waiting(&self) -> Vec<Waiting> {
        self.waiting.lock().unwrap().clone()
    }
    fn language(&self) -> Option<String> {
        Some("ko".to_owned())
    }
    fn log(&self, entry: Logged) {
        self.logs.lock().unwrap().push(entry);
    }
    fn changed(&self, paired: Option<String>) {
        self.changes.lock().unwrap().push(paired);
    }
    fn offer(&self, device: &str, line_id: &str, text: &str) {
        let entry = (device.to_owned(), line_id.to_owned(), text.to_owned());
        self.offered.lock().unwrap().push(entry);
        let verdict = self.verdict.lock().unwrap().clone();
        let host = self.host.lock().unwrap().as_ref().and_then(Weak::upgrade);
        if let (Some((taken, reply)), Some(host)) = (verdict, host) {
            let line_id = line_id.to_owned();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(20));
                assert!(host.line_taken(&line_id, taken, reply));
            });
        }
    }
    fn subscribe(&self) -> Receiver<DeskEvent> {
        let (tell, heard) = mpsc::channel();
        self.listeners.lock().unwrap().push(tell);
        heard
    }
}

pub fn folder(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-phone-{tag}-{nanos}"));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

pub fn options(dir: &std::path::Path) -> Options {
    Options {
        file: Some(dir.join("phone.json")),
        address: Some(Ipv4Addr::LOCALHOST),
        bind: Ipv4Addr::LOCALHOST,
        port: Some(0),
        ..Options::default()
    }
}

/// A desk with the page switched on.
pub fn listening(tag: &str) -> (Arc<FakeDesk>, Arc<Phone>, u16) {
    let desk = Arc::new(FakeDesk::default());
    let phone = Phone::new(desk.clone(), options(&folder(tag)));
    let status = phone.set_enabled(true);
    (desk, phone, port_of(&status))
}

pub fn port_of(status: &PhoneStatus) -> u16 {
    let url = status.url.as_deref().expect("listening");
    let port = url.trim_end_matches('/').rsplit(':').next().unwrap();
    port.parse().unwrap()
}

/// A phone as the page is: its id, the key it made for itself and the QR code's, which only pairs.
#[derive(Clone, Debug)]
pub struct Client {
    pub port: u16,
    pub id: String,
    pub key: Key,
    pub code: Key,
}

/// What came back: the status and the body, opened when it was sealed.
#[derive(Debug)]
pub struct Answer {
    pub status: u16,
    pub body: Value,
}

pub fn now_ms() -> u64 {
    u64::try_from(
        SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_millis(),
    )
    .unwrap()
}

/// One raw request; the status line and the whole answer.
pub fn raw(port: u16, request: &[u8]) -> (u16, String) {
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    stream.write_all(request).unwrap();
    let mut text = String::new();
    let _ = stream.read_to_string(&mut text);
    let status = text
        .split(' ')
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    (status, text)
}

pub fn get(port: u16, path: &str, host: &str) -> (u16, String) {
    raw(
        port,
        format!("GET {path} HTTP/1.1\r\nHost: {host}\r\n\r\n").as_bytes(),
    )
}

/// A POST of `body` as `device`, with the right Host.
pub fn post_raw(port: u16, path: &str, device: &str, body: &str) -> (u16, String) {
    let request = format!(
        "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nX-Desk-Phone: {device}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    raw(port, request.as_bytes())
}

fn body_of(text: &str) -> &str {
    text.split_once("\r\n\r\n").map_or("", |(_, b)| b)
}

impl Client {
    pub fn from_pairing(port: u16, url: &str) -> Self {
        let (_, fragment) = url.split_once('#').unwrap();
        let (id, key) = fragment.split_once('.').unwrap();
        Self {
            port,
            id: id.to_owned(),
            key: Key::random(),
            code: Key::from_text(key).unwrap(),
        }
    }

    /// A phone the desk does not know.
    pub fn stranger(port: u16) -> Self {
        Self {
            port,
            id: "AAAAAAAAAAA".to_owned(),
            key: Key::random(),
            code: Key::random(),
        }
    }

    /// Whoever has this phone's code, and speaks with its key.
    pub fn with_the_code(&self) -> Self {
        Self {
            key: self.code.clone(),
            ..self.clone()
        }
    }

    /// The sealed body of a request to `path` with `fields`, sent at `t`.
    pub fn sealed(&self, path: &str, mut fields: Value, t: u64) -> String {
        fields["t"] = json!(t);
        let sealed = seal(
            &self.key,
            &request_aad(&self.id, "POST", path),
            fields.to_string().as_bytes(),
        );
        serde_json::to_string(&sealed).unwrap()
    }

    pub fn send_body(&self, path: &str, body: &str) -> Answer {
        let (status, text) = post_raw(self.port, path, &self.id, body);
        let body = body_of(&text);
        let value: Value = serde_json::from_str(body).unwrap_or(Value::Null);
        let opened = serde_json::from_value::<Sealed>(value.clone())
            .ok()
            .and_then(|s| open(&self.key, &reply_aad(&self.id, path), &s).ok())
            .map(|plain| serde_json::from_slice(&plain).unwrap());
        Answer {
            status,
            body: opened.unwrap_or(value),
        }
    }

    pub fn post(&self, path: &str, fields: Value) -> Answer {
        self.send_body(path, &self.sealed(path, fields, now_ms()))
    }

    /// Pair with the code's key, handing over the phone's own.
    pub fn pair(&self, name: &str) -> Answer {
        self.pair_as(json!({ "name": name, "key": self.key.to_text() }))
    }

    /// The pairing request with `fields`.
    pub fn pair_as(&self, fields: Value) -> Answer {
        self.with_the_code().post("/api/pair", fields)
    }

    /// Open the page's stream.
    pub fn events(&self) -> Stream {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port)).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let body = self.sealed("/api/events", json!({}), now_ms());
        let request = format!(
            "POST /api/events HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nX-Desk-Phone: {}\r\nContent-Length: {}\r\n\r\n{body}",
            self.port,
            self.id,
            body.len()
        );
        stream.write_all(request.as_bytes()).unwrap();
        let mut reader = BufReader::new(stream);
        let mut line = String::new();
        reader.read_line(&mut line).unwrap();
        assert!(line.starts_with("HTTP/1.1 200"), "{line}");
        loop {
            line.clear();
            reader.read_line(&mut line).unwrap();
            if line == "\r\n" {
                break;
            }
        }
        Stream {
            reader,
            key: self.key.clone(),
            aad: event_aad(&self.id),
            buffered: String::new(),
        }
    }
}

/// The open page's stream, frame by frame.
pub struct Stream {
    reader: BufReader<TcpStream>,
    key: Key,
    aad: String,
    buffered: String,
}

impl Stream {
    /// The next frame; None when the stream ended or nothing came within `wait`.
    pub fn next_within(&mut self, wait: Duration) -> Option<Value> {
        self.reader.get_ref().set_read_timeout(Some(wait)).unwrap();
        loop {
            if let Some(end) = self.buffered.find('\n') {
                let line: String = self.buffered.drain(..=end).collect();
                let sealed: Sealed = serde_json::from_str(line.trim()).unwrap();
                let plain = open(&self.key, &self.aad, &sealed).expect("a frame sealed for us");
                return Some(serde_json::from_slice(&plain).unwrap());
            }
            let mut size = String::new();
            if self.reader.read_line(&mut size).ok()? == 0 {
                return None;
            }
            let size = usize::from_str_radix(size.trim(), 16).ok()?;
            if size == 0 {
                return None;
            }
            let mut chunk = vec![0; size + 2];
            self.reader.read_exact(&mut chunk).ok()?;
            self.buffered
                .push_str(std::str::from_utf8(&chunk[..size]).unwrap());
        }
    }

    pub fn next(&mut self) -> Value {
        self.next_within(Duration::from_secs(5)).expect("a frame")
    }

    /// The next frame of `kind`, skipping pings.
    pub fn next_of(&mut self, kind: &str) -> Value {
        loop {
            let frame = self.next();
            if frame["type"] == kind {
                return frame;
            }
            assert_eq!(frame["type"], "ping", "{frame}");
        }
    }
}

/// A desk listening, with one phone paired: the phone.
pub fn paired(phone: &Phone, port: u16, name: &str) -> Client {
    let pairing = phone.pair().unwrap();
    let client = Client::from_pairing(port, &pairing.url);
    assert_eq!(client.pair(name).status, 200);
    client
}
