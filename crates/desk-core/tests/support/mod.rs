//! Helpers for the perm and events tests: a home folder, bridge calls as a caller, grants,
//! prompters, an installed app, the addressed deliveries a test has seen, a creeping clock, a clock
//! set by hand and an item index that counts its writes.
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::{BridgeError, BridgeRequest, BridgeResponse, Permission};
use desk_core::{Core, Delivery, Prompter, Roots};
use serde_json::{Value, json};

static COUNTER: AtomicU64 = AtomicU64::new(0);

pub const NOTES: &str = "example.notes";
pub const CALENDAR: &str = "example.calendar";

/// A fresh home folder with `Documents/hello.md` and `Calendar/today.ics` in it.
pub fn home(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let dir = std::env::temp_dir().join(format!("desk-{tag}-{}-{nanos}-{n}", std::process::id()));
    fs::create_dir_all(dir.join("Documents")).unwrap();
    fs::create_dir_all(dir.join("Calendar")).unwrap();
    fs::write(dir.join("Documents/hello.md"), "# Hello").unwrap();
    fs::write(dir.join("Calendar/today.ics"), "BEGIN:VCALENDAR").unwrap();
    dir
}

/// Wait until the system has told of all that was done in `home` so far. The news of a change comes a
/// moment after it, seconds after it in a full run, and a watch begun meanwhile hears of it as new.
pub fn news_told(home: &Path) {
    let last = home.join(".told");
    let (told, news) = mpsc::channel();
    let _watch = desk_sys::fs::watch(home, move |path| {
        let _ = told.send(path);
    })
    .unwrap();
    fs::write(&last, "").unwrap();
    while news.recv_timeout(Duration::from_secs(30)).unwrap() != last {}
}

/// What the runtime's `desk.eris.check` answers, called with `args`: the words of its `answerOf`
/// (packages/runtime/src/eris/check.ts).
pub fn checked(args: &Value) -> Value {
    let parts = args["parts"].as_array().cloned().unwrap_or_default();
    let missing = parts.iter().filter(|part| part["state"] == "missing");
    let missing: Vec<&Value> = missing.map(|part| &part["part"]).collect();
    let say = match (parts.len(), missing.len()) {
        (0, _) => CHECK_SAYS[0],
        (_, 0) => CHECK_SAYS[2],
        _ => CHECK_SAYS[1],
    };
    json!({ "parts": parts.len(), "missing": missing, "say": say })
}

/// What it says when it was given no part, when one is missing and when none is.
pub const CHECK_SAYS: [&str; 3] = [
    "No part was given: call it again with each part of the request and its state.",
    "Fix a missing part once if you can and call this again with every part. Otherwise say plainly what is done and what is missing, never that the task is done, and end with one short sentence on what you checked.",
    "Every part is met. Say what you did, and end with one short sentence on what you checked.",
];

pub fn roots(home: &Path) -> Roots {
    Roots {
        home: home.to_path_buf(),
    }
}

/// One bridge call as `caller`.
pub fn call(core: &Core, caller: &str, method: &str, params: Value) -> Result<Value, BridgeError> {
    let request: BridgeRequest =
        serde_json::from_value(json!({ "id": 1, "method": method, "params": params })).unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(err) => Err(err.error),
    }
}

/// A session grant made as the person would, returning its id.
pub fn grant(core: &Core, caller: &str, permission: Value) -> String {
    let permission: Permission = serde_json::from_value(permission).unwrap();
    core.grant(caller, permission).grant_id
}

pub fn notes_read() -> Value {
    json!({ "permission": "fs:read", "paths": ["~/Documents/**"] })
}

pub fn calendar_read() -> Value {
    json!({ "permission": "fs:read", "paths": ["~/Calendar/**"] })
}

pub fn manage() -> Value {
    json!({ "permission": "perm:manage" })
}

pub fn app_manage() -> Value {
    json!({ "permission": "app:manage" })
}

/// fs.read of `~/Documents/hello.md` under `notes_read()`.
pub fn read_hello(core: &Core, caller: &str) -> Result<Value, BridgeError> {
    call(
        core,
        caller,
        "fs.read",
        json!({ "path": "~/Documents/hello.md", "scope": notes_read() }),
    )
}

/// The caller's grants, as perm.query lists them.
pub fn query(core: &Core, caller: &str) -> Vec<Value> {
    call(core, caller, "perm.query", json!({})).unwrap()["grants"]
        .as_array()
        .unwrap()
        .clone()
}

/// The person says yes to everything.
pub struct SayYes;

impl Prompter for SayYes {
    fn ask(&self, _caller: &str, _permission: &Permission, _reason: &str) -> bool {
        true
    }
}

/// A prompter that must never be asked.
pub struct NeverAsk;

impl Prompter for NeverAsk {
    fn ask(&self, caller: &str, _permission: &Permission, _reason: &str) -> bool {
        panic!("the Prompter was asked for {caller}")
    }
}

/// A delivery as JSON: who it is for and the event.
#[derive(Debug, Clone, PartialEq)]
pub struct Seen {
    pub to: Option<Vec<String>>,
    pub event: Value,
}

impl Seen {
    pub fn name(&self) -> &str {
        self.event["event"].as_str().unwrap_or("")
    }

    pub fn data(&self) -> &Value {
        &self.event["data"]
    }

    pub fn is_for(&self, caller: &str) -> bool {
        self.to
            .as_ref()
            .is_none_or(|to| to.iter().any(|c| c == caller))
    }
}

fn seen(delivery: Delivery) -> Seen {
    Seen {
        to: delivery.to,
        event: serde_json::to_value(delivery.event).unwrap(),
    }
}

/// Everything delivered so far, without waiting.
pub fn drain(deliveries: &Receiver<Delivery>) -> Vec<Seen> {
    std::iter::from_fn(|| deliveries.try_recv().ok())
        .map(seen)
        .collect()
}

/// Every delivery of one event so far.
pub fn named(deliveries: &Receiver<Delivery>, name: &str) -> Vec<Seen> {
    drain(deliveries)
        .into_iter()
        .filter(|d| d.name() == name)
        .collect()
}

/// Wait for the next delivery of `name`, skipping others.
pub fn wait_for(deliveries: &Receiver<Delivery>, name: &str) -> Seen {
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .unwrap_or_else(|_| panic!("no {name} within 10 s"));
        let delivery = seen(delivery);
        if delivery.name() == name {
            return delivery;
        }
    }
}

pub fn strings(items: &[&str]) -> Option<Vec<String>> {
    Some(items.iter().map(|s| s.to_string()).collect())
}

/// Install `example.hello` (a UI app, not built in) from a folder under `home`.
pub fn install_hello(core: &Core, home: &Path) {
    install_hello_declaring(core, home, json!([]));
}

/// Install `example.hello` declaring `permissions`: an app is asked for, granted and allowed only
/// what they cover (ADR 0260).
pub fn install_hello_declaring(core: &Core, home: &Path, permissions: Value) {
    let dir = home.join("apps/hello");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>hello</p>").unwrap();
    let manifest = json!({ "id": "example.hello", "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "permissions": permissions });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
}

/// app.setEnabled as `desk`, which must hold app:manage.
pub fn set_enabled(core: &Core, app: &str, enabled: bool) {
    call(
        core,
        "desk",
        "app.setEnabled",
        json!({ "app": app, "enabled": enabled, "scope": app_manage() }),
    )
    .unwrap();
}

/// perm.approve as `desk` (ADR 0078): `once`, `task` or `deny`.
pub fn approve_as_desk(core: &Core, approval: &Seen, answer: &str) {
    let params = json!({ "approvalId": approval.data()["approvalId"], "answer": answer,
        "scope": manage() });
    call(core, "desk", "perm.approve", params).unwrap();
}

/// Run `act` on another thread, wait for the `perm.approval` the agent's call waits on, answer it
/// as `desk`, and return both (ADR 0078).
pub fn held<T: Send>(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    answer: &str,
    act: impl FnOnce() -> T + Send,
) -> (Seen, T) {
    std::thread::scope(|s| {
        let acting = s.spawn(act);
        let approval = wait_for(deliveries, "perm.approval");
        approve_as_desk(core, &approval, answer);
        (approval, acting.join().unwrap())
    })
}

/// `held`, approved once.
pub fn approved_once<T: Send>(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    act: impl FnOnce() -> T + Send,
) -> T {
    held(core, deliveries, "once", act).1
}

/// A clock that moves a millisecond each time it is read.
pub struct Creeping(pub std::sync::Mutex<SystemTime>);

impl desk_app_host::Clock for Creeping {
    fn now(&self) -> SystemTime {
        let mut at = self.0.lock().unwrap();
        *at += Duration::from_millis(1);
        *at
    }
}

/// A clock the test sets, in seconds past its start.
pub struct Hand {
    start: SystemTime,
    at: std::sync::Mutex<SystemTime>,
}

impl Hand {
    pub fn new(start: SystemTime) -> Self {
        let at = std::sync::Mutex::new(start);
        Self { start, at }
    }

    pub fn set(&self, secs: u64) {
        *self.at.lock().unwrap() = self.start + Duration::from_secs(secs);
    }
}

impl desk_app_host::Clock for Hand {
    fn now(&self) -> SystemTime {
        *self.at.lock().unwrap()
    }
}

/// The item index, counting each write that holds a run of one source.
pub struct Counting {
    inner: desk_index::Index,
    source: &'static str,
    pub writes: std::sync::atomic::AtomicUsize,
}

impl Counting {
    pub fn new(inner: desk_index::Index, source: &'static str) -> Self {
        let writes = std::sync::atomic::AtomicUsize::new(0);
        Self {
            inner,
            source,
            writes,
        }
    }
}

mod counting {
    use std::sync::mpsc::Receiver;

    use desk_bridge::{Item, ItemChange, ItemPage, ItemQuery, ItemSource};
    use desk_index::{DataReadScope, ItemIndex, Limits, Result};

    impl ItemIndex for super::Counting {
        fn upsert(&self, items: &[Item]) -> Result<()> {
            let mine =
                |i: &Item| matches!(i, Item::Run(run) if run.source.connector == self.source);
            if items.iter().any(mine) {
                self.writes.fetch_add(1, super::Ordering::SeqCst);
            }
            self.inner.upsert(items)
        }
        fn remove(&self, source: &ItemSource, ids: &[String]) -> Result<usize> {
            self.inner.remove(source, ids)
        }
        fn clear(&self, source: &ItemSource) -> Result<usize> {
            self.inner.clear(source)
        }
        fn get(&self, s: &ItemSource, id: &str, a: &DataReadScope) -> Result<Option<Item>> {
            self.inner.get(s, id, a)
        }
        fn query(&self, query: &ItemQuery, allowed: &DataReadScope) -> Result<ItemPage> {
            self.inner.query(query, allowed)
        }
        fn count(&self, query: &ItemQuery, allowed: &DataReadScope) -> Result<u64> {
            self.inner.count(query, allowed)
        }
        fn subscribe(&self, q: &ItemQuery, a: &DataReadScope) -> Result<Receiver<Vec<ItemChange>>> {
            self.inner.subscribe(q, a)
        }
        fn counts(&self) -> Result<Vec<(ItemSource, u64)>> {
            self.inner.counts()
        }
        fn set_limits(&self, source: &ItemSource, limits: Limits) {
            self.inner.set_limits(source, limits);
        }
        fn rebuild(&self) -> Result<()> {
            self.inner.rebuild()
        }
    }
}
