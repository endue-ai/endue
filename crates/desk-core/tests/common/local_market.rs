//! A market on this computer for the submission tests (ADR 0967), in the test code only: an HTTP
//! server on a loopback address that takes `POST /submissions`, checks the submission as a market
//! would (its shape, the bundle's sha256, the bundle as a desk reads it, the publishing id, a
//! picture of the trial and what the trial reported) and lists what passes in the signed market of
//! `signed_market.rs`, its index signed with the key the test made. Another desk reads that market.
//! It answers what a test tells it to instead, to try the desk's side of the exchange.
#![allow(dead_code)]

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use base64::Engine as _;
use desk_bridge::{AppBundle, MarketSubmission};
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};

use super::signed_market::{INDEX, Key, MARKET, Web, withdraw};

/// When the market signs its index (the signed market's clock in these tests).
pub const SIGNED_AT: u64 = 1_000;
/// The names no market of a person's lists (ADR 0843).
const KEPT: [&str; 4] = ["local.", "market.", "desk.", "endue."];

/// What the market answers.
#[derive(Clone)]
pub enum Answering {
    /// It checks each submission, and lists what passes.
    Checks,
    /// It sends every request elsewhere on this computer, with 307.
    Redirect,
    /// It answers this status and body.
    Plain(u16, Vec<u8>),
}

/// One request the market received.
#[derive(Clone, Debug)]
pub struct Seen {
    pub method: String,
    pub path: String,
    pub headers: BTreeMap<String, String>,
    pub body: Vec<u8>,
}

pub struct LocalMarket {
    /// The market's address, ending in `/`.
    pub url: String,
    at: SocketAddr,
    seen: Arc<Mutex<Vec<Seen>>>,
    stop: Arc<AtomicBool>,
    serving: Option<JoinHandle<()>>,
}

impl LocalMarket {
    /// A market on 127.0.0.1 that lists in `web`, signing with `key`.
    pub fn start(web: &Web, key: &Arc<Key>, answering: Answering) -> Self {
        Self::start_at("127.0.0.1:0", web, key, answering).expect("127.0.0.1")
    }

    /// A market at `address`, or None where this computer has no such address (no IPv6, say).
    pub fn start_at(
        address: &str,
        web: &Web,
        key: &Arc<Key>,
        answering: Answering,
    ) -> Option<Self> {
        let listener = TcpListener::bind(address).ok()?;
        let at = listener.local_addr().ok()?;
        let url = format!("http://{at}/");
        let seen = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let market = Market {
            web: web.clone(),
            key: key.clone(),
            listed: Vec::new(),
            answering,
            redirect: format!("http://{at}/elsewhere"),
        };
        let (kept, stopped) = (seen.clone(), stop.clone());
        let serving = std::thread::spawn(move || serve(&listener, market, &kept, &stopped));
        Some(Self {
            url,
            at,
            seen,
            stop,
            serving: Some(serving),
        })
    }

    /// Every request it received, in order.
    pub fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }
}

impl Drop for LocalMarket {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        let _ = TcpStream::connect(self.at);
        if let Some(serving) = self.serving.take() {
            let _ = serving.join();
        }
    }
}

struct Market {
    web: Web,
    key: Arc<Key>,
    listed: Vec<Value>,
    answering: Answering,
    redirect: String,
}

fn serve(listener: &TcpListener, mut market: Market, seen: &Mutex<Vec<Seen>>, stop: &AtomicBool) {
    for stream in listener.incoming() {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        let Ok(mut stream) = stream else { continue };
        let Some(request) = read(&mut stream) else {
            continue;
        };
        seen.lock().unwrap().push(request.clone());
        let (status, headers, body) = market.answer(&request);
        let mut text = format!("HTTP/1.1 {status} {}\r\n", reason(status));
        for (name, value) in headers {
            text.push_str(&format!("{name}: {value}\r\n"));
        }
        text.push_str(&format!(
            "Content-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        ));
        let _ = stream.write_all(text.as_bytes());
        let _ = stream.write_all(&body);
    }
}

/// One HTTP/1.1 request: its line, headers and a body of Content-Length bytes.
fn read(stream: &mut TcpStream) -> Option<Seen> {
    let mut reader = BufReader::new(stream.try_clone().ok()?);
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let (method, path) = (parts.next()?.to_owned(), parts.next()?.to_owned());
    let mut headers = BTreeMap::new();
    loop {
        let mut header = String::new();
        reader.read_line(&mut header).ok()?;
        let header = header.trim_end();
        if header.is_empty() {
            break;
        }
        let (name, value) = header.split_once(':')?;
        headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_owned());
    }
    let length: usize = headers
        .get("content-length")
        .and_then(|n| n.parse().ok())
        .unwrap_or(0);
    let mut body = vec![0; length];
    reader.read_exact(&mut body).ok()?;
    Some(Seen {
        method,
        path,
        headers,
        body,
    })
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        307 => "Temporary Redirect",
        404 => "Not Found",
        _ => "Answer",
    }
}

type Answer = (u16, Vec<(&'static str, String)>, Vec<u8>);

impl Market {
    fn answer(&mut self, request: &Seen) -> Answer {
        let json_type = vec![("Content-Type", "application/json".to_owned())];
        match &self.answering {
            Answering::Redirect => (307, vec![("Location", self.redirect.clone())], Vec::new()),
            Answering::Plain(status, body) => (*status, json_type, body.clone()),
            Answering::Checks if request.method == "POST" && request.path == "/submissions" => {
                let result = self.check(&request.body);
                (200, json_type, serde_json::to_vec(&result).unwrap())
            }
            Answering::Checks => (404, json_type, b"{}".to_vec()),
        }
    }

    /// The market's checks of one submission: listed when it passes, refused with why when not.
    fn check(&mut self, body: &[u8]) -> Value {
        let refused = |why: String| json!({ "state": "refused", "reasons": [why] });
        let submission: MarketSubmission = match serde_json::from_slice(body) {
            Ok(submission) => submission,
            Err(e) => return refused(format!("not a submission: {e}")),
        };
        let bytes = submission.bundle.as_bytes();
        if sha256_hex(bytes) != submission.sha256 {
            return refused("the bundle's bytes do not have the sha256 it names".to_owned());
        }
        let bundle: AppBundle = match serde_json::from_slice(bytes) {
            Ok(bundle) => bundle,
            Err(e) => return refused(format!("not a .desk-app: {e}")),
        };
        let (id, version) = (bundle.manifest.id.clone(), bundle.manifest.version.clone());
        if let Some(kept) = KEPT.iter().find(|kept| id.starts_with(*kept)) {
            return refused(format!("{id} is inside {kept}, which no market lists"));
        }
        let png = submission.trial.picture.as_deref().map(|picture| {
            base64::engine::general_purpose::STANDARD
                .decode(picture)
                .unwrap_or_default()
        });
        if !png.is_some_and(|png| png.starts_with(b"\x89PNG\r\n\x1a\n")) {
            return refused("no picture of its trial".to_owned());
        }
        let report = submission.trial.report.unwrap_or_default();
        let problems = report.get("problems").and_then(Value::as_array);
        if report.get("blank") == Some(&json!(true)) || problems.is_some_and(|p| !p.is_empty()) {
            return refused("its trial found problems".to_owned());
        }
        let raw: Value = serde_json::from_slice(bytes).unwrap_or_default();
        let url = format!("bundles/{}.desk-app", submission.sha256);
        self.web.put(&format!("{MARKET}{url}"), bytes.to_vec());
        let publisher = id.split('.').next().unwrap_or_default().to_owned();
        self.listed.retain(|entry| entry["id"] != id);
        self.listed.push(json!({
            "id": id, "kind": "app", "name": bundle.manifest.name, "version": version,
            "publisher": publisher, "license": "MIT", "url": url, "sha256": submission.sha256,
            "size": bytes.len(), "permissions": raw["manifest"]["permissions"].clone()
                .as_array().cloned().unwrap_or_default()
        }));
        let index = json!({ "format": "desk-market-index/1", "entries": self.listed });
        let index = serde_json::to_vec(&index).unwrap();
        self.web.put(INDEX, index.clone());
        let signature = self.key.sign(&index, "index.json", SIGNED_AT);
        self.web.put(&format!("{INDEX}.minisig"), signature);
        withdraw(&self.web, &self.key, &[], SIGNED_AT);
        json!({ "state": "listed", "id": id, "version": version, "sha256": submission.sha256 })
    }
}
