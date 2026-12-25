//! A fake messenger on this computer: it answers the Bot API over HTTP as Telegram does, keeps what
//! it was sent and hands out the updates a test writes. And a fake desk that keeps what it heard.
#![allow(dead_code)]

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use desk_bridge::MessengerLineData;
use desk_core::account::Keychain;
use desk_core::{MessengerHost, MessengerMessage};
use desk_messenger::{Desk, Logged, Messenger, Options};
use desk_sys::keychain::fake::FakeKeychain;
use serde_json::{Value, json};

pub const TOKEN: &str = "123456:AAabcdefghijklmnopqrstuvwxyz0123456";
pub const OTHER: &str = "654321:BBabcdefghijklmnopqrstuvwxyz0123456";
/// The person's number, which is their private chat's too.
pub const ME: i64 = 7;

#[derive(Default)]
struct Inside {
    updates: VecDeque<Value>,
    number: i64,
    calls: Vec<(String, Value)>,
    raw: Vec<Vec<u8>>,
    /// Answers that come in place of the usual one: the method, the status and the body.
    refusals: VecDeque<(String, u16, Value)>,
    hook: String,
    token: String,
    sent: u64,
    asked: Vec<i64>,
}

pub struct Telegram {
    inside: Mutex<Inside>,
    came: Condvar,
    pub base: String,
}

impl Telegram {
    pub fn start() -> Arc<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let inside = Inside {
            number: 100,
            token: TOKEN.to_owned(),
            sent: 500,
            ..Inside::default()
        };
        let telegram = Arc::new(Self {
            inside: Mutex::new(inside),
            came: Condvar::new(),
            base,
        });
        let serving = Arc::clone(&telegram);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let serving = Arc::clone(&serving);
                std::thread::spawn(move || while serving.answer(&stream).is_some() {});
            }
        });
        telegram
    }

    fn lock(&self) -> MutexGuard<'_, Inside> {
        self.inside.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn answer(&self, stream: &TcpStream) -> Option<()> {
        let mut reader = BufReader::new(stream);
        let mut line = String::new();
        reader.read_line(&mut line).ok().filter(|n| *n > 0)?;
        let path = line.split(' ').nth(1)?.to_owned();
        let mut size = 0;
        let mut kind = String::new();
        loop {
            let mut header = String::new();
            reader.read_line(&mut header).ok()?;
            let header = header.trim();
            if header.is_empty() {
                break;
            }
            let (name, value) = header.split_once(':')?;
            match name.to_ascii_lowercase().as_str() {
                "content-length" => size = value.trim().parse().ok()?,
                "content-type" => value.trim().clone_into(&mut kind),
                _ => {}
            }
        }
        let mut body = vec![0; size];
        reader.read_exact(&mut body).ok()?;
        let (token, method) = path.strip_prefix("/bot")?.split_once('/')?;
        let (status, answer) = self.told(token, method, &kind, body);
        let text = answer.to_string();
        let head = format!(
            "HTTP/1.1 {status} .\r\ncontent-type: application/json\r\ncontent-length: {}\r\n\r\n",
            text.len()
        );
        let mut out = stream;
        out.write_all(head.as_bytes()).ok()?;
        out.write_all(text.as_bytes()).ok()
    }

    fn told(&self, token: &str, method: &str, kind: &str, body: Vec<u8>) -> (u16, Value) {
        let mut inside = self.lock();
        if token != inside.token {
            return (401, json!({ "ok": false, "error_code": 401 }));
        }
        let params = if kind.starts_with("application/json") {
            serde_json::from_slice(&body).unwrap()
        } else {
            inside.raw.push(body);
            json!(kind)
        };
        if let Some(at) = inside.refusals.iter().position(|(m, ..)| m == method) {
            let (_, status, answer) = inside.refusals.remove(at).unwrap();
            return (status, answer);
        }
        let result = match method {
            "getMe" => {
                json!({ "id": 1, "is_bot": true, "first_name": "Eris", "username": "my_eris_bot" })
            }
            "getWebhookInfo" => json!({ "url": inside.hook }),
            "getUpdates" => return (200, self.updates(inside, &params)),
            "sendMessage" | "sendPhoto" | "sendVideo" => {
                inside.sent += 1;
                json!({ "message_id": inside.sent })
            }
            _ => json!(true),
        };
        if !method.starts_with("get") {
            inside.calls.push((method.to_owned(), params));
            self.came.notify_all();
        }
        (200, json!({ "ok": true, "result": result }))
    }

    /// As the messenger does: an offset forgets what is before it, and the call is held open while
    /// there is nothing to tell.
    fn updates(&self, mut inside: MutexGuard<'_, Inside>, params: &Value) -> Value {
        let offset = params["offset"].as_i64().unwrap();
        inside.asked.push(offset);
        if offset < 0 {
            let last = inside.updates.pop_back();
            inside.updates.clear();
            return json!({ "ok": true, "result": last.into_iter().collect::<Vec<_>>() });
        }
        let number = |update: &Value| update["update_id"].as_i64().unwrap();
        let hold = Duration::from_secs(params["timeout"].as_u64().unwrap());
        let until = Instant::now() + hold.min(Duration::from_millis(400));
        loop {
            inside.updates.retain(|u| number(u) >= offset);
            let left = until.saturating_duration_since(Instant::now());
            if !inside.updates.is_empty() || left.is_zero() {
                let now: Vec<Value> = inside.updates.iter().cloned().collect();
                return json!({ "ok": true, "result": now });
            }
            inside = self.came.wait_timeout(inside, left).unwrap().0;
        }
    }

    /// Hand out `update`, numbered.
    pub fn update(&self, mut update: Value) {
        let mut inside = self.lock();
        inside.number += 1;
        update["update_id"] = json!(inside.number);
        inside.updates.push_back(update);
        self.came.notify_all();
    }

    /// A message from `who` in their private chat, `age` old, with `more` of its fields.
    pub fn message(&self, who: i64, age: Duration, more: Value) {
        let at = SystemTime::now() - age;
        let at = at.duration_since(SystemTime::UNIX_EPOCH).unwrap().as_secs();
        let mut message = json!({
            "message_id": 11, "date": at,
            "chat": { "id": who, "type": "private" },
            "from": { "id": who, "is_bot": false, "first_name": "민지" },
        });
        for (key, value) in more.as_object().unwrap() {
            message[key] = value.clone();
        }
        self.update(json!({ "message": message }));
    }

    pub fn types(&self, who: i64, text: &str) {
        self.message(who, Duration::ZERO, json!({ "text": text }));
    }

    pub fn presses(&self, who: i64, message: u64, choice: &str) {
        self.update(json!({ "callback_query": {
            "id": "q-9", "data": choice,
            "from": { "id": who, "is_bot": false, "first_name": "민지" },
            "message": { "message_id": message, "chat": { "id": who, "type": "private" } },
        }}));
    }

    /// The next call of `method` is answered `status` with `body`.
    pub fn refuse(&self, method: &str, status: u16, body: Value) {
        let refusal = (method.to_owned(), status, body);
        self.lock().refusals.push_back(refusal);
    }

    pub fn hooked(&self, url: &str) {
        url.clone_into(&mut self.lock().hook);
    }

    pub fn token(&self, token: &str) {
        token.clone_into(&mut self.lock().token);
    }

    /// What was called, but for reading: the method and its fields.
    pub fn calls(&self) -> Vec<(String, Value)> {
        self.lock().calls.clone()
    }

    /// The bodies that were forms, as text.
    pub fn forms(&self) -> Vec<String> {
        let raw = self.lock().raw.clone();
        raw.iter()
            .map(|b| String::from_utf8_lossy(b).into_owned())
            .collect()
    }

    /// The offsets asked for.
    pub fn asked(&self) -> Vec<i64> {
        self.lock().asked.clone()
    }
}

/// A desk that keeps what it was told.
#[derive(Default)]
pub struct Heard {
    pub lines: Mutex<Vec<MessengerLineData>>,
    pub changes: Mutex<Vec<bool>>,
    pub log: Mutex<Vec<Logged>>,
}

impl Desk for Heard {
    fn line(&self, line: MessengerLineData) {
        self.lines.lock().unwrap().push(line);
    }

    fn changed(&self, paired: bool) {
        self.changes.lock().unwrap().push(paired);
    }

    fn log(&self, entry: Logged) {
        self.log.lock().unwrap().push(entry);
    }
}

impl Heard {
    pub fn texts(&self) -> Vec<Option<String>> {
        let lines = self.lines.lock().unwrap();
        lines.iter().map(|l| l.text.clone()).collect()
    }
}

/// The fake messenger, the desk and the chat between them.
pub struct Setup {
    pub telegram: Arc<Telegram>,
    pub desk: Arc<Heard>,
    pub keychain: Arc<FakeKeychain>,
    pub messenger: Arc<Messenger>,
    pub options: Options,
}

pub fn setup() -> Setup {
    let telegram = Telegram::start();
    let options = Options {
        base: telegram.base.clone(),
        hold: Duration::from_secs(1),
        ..Options::default()
    };
    with(telegram, options, Arc::new(FakeKeychain::new()))
}

pub fn with(telegram: Arc<Telegram>, options: Options, keychain: Arc<FakeKeychain>) -> Setup {
    let desk = Arc::new(Heard::default());
    let kept: Arc<dyn Keychain> = Arc::clone(&keychain) as _;
    let messenger = Messenger::new(Arc::clone(&desk) as _, Some(kept), options.clone());
    Setup {
        telegram,
        desk,
        keychain,
        messenger,
        options,
    }
}

/// `setup` with the bot connected and the person's chat paired.
pub fn paired() -> Setup {
    let s = setup();
    pair(&s);
    s
}

pub fn pair(s: &Setup) {
    let status = s.messenger.connect(TOKEN).unwrap();
    s.telegram.types(
        ME,
        &format!("/start {}", code(&status.pairing.unwrap().url)),
    );
    until("the chat pairs", || s.messenger.status().person.is_some());
}

/// The code of a pairing's link.
pub fn code(url: &str) -> String {
    url.split_once("?start=").unwrap().1.to_owned()
}

pub fn words(text: &str) -> MessengerMessage {
    MessengerMessage {
        text: text.to_owned(),
        ..MessengerMessage::default()
    }
}

/// Wait up to five seconds for `held`.
pub fn until(what: &str, held: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(5);
    while !held() {
        assert!(Instant::now() < end, "not in five seconds: {what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// A folder of the test's own.
pub fn folder(name: &str) -> std::path::PathBuf {
    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-messenger-{name}-{nanos}"));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}
