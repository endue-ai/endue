//! Streamable HTTP to a server on this computer (ADR 0562): a test web server on 127.0.0.1 hands each
//! POSTed message to the stdio fixture and answers its reply as JSON or as an SSE stream, gives a
//! session id and records what the client sends.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_bridge::{BridgeError, BridgeEvent, BridgeRequest, BridgeResponse, Permission};
use desk_core::{Core, Prompter, Roots};
use desk_mcp_client::Supervisor;
use serde_json::{Value, json};

const WAIT: Duration = Duration::from_secs(30);
const FIXTURE: &str = env!("CARGO_BIN_EXE_desk-mcp-fixture");
const SESSION: &str = "session-7f3a";

/// What the test server saw.
#[derive(Default)]
struct Seen {
    /// Each POST's `Mcp-Session-Id` and `MCP-Protocol-Version`, in order.
    posts: Vec<(Option<String>, Option<String>)>,
    /// Each POST's `X-Api-Key`.
    keys: Vec<Option<String>>,
    deletes: Vec<Option<String>>,
}

struct Web {
    port: u16,
    seen: Arc<Mutex<Seen>>,
    _fixture: Arc<Mutex<(Child, ChildStdin, BufReader<ChildStdout>)>>,
}

impl Web {
    fn start(sse: bool) -> Self {
        let mut child = Command::new(FIXTURE)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let stdin = child.stdin.take().unwrap();
        let stdout = BufReader::new(child.stdout.take().unwrap());
        let fixture = Arc::new(Mutex::new((child, stdin, stdout)));
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen = Arc::new(Mutex::new(Seen::default()));
        let (own, served) = (Arc::clone(&seen), Arc::clone(&fixture));
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (seen, fixture) = (Arc::clone(&own), Arc::clone(&served));
                std::thread::spawn(move || serve(stream, sse, &seen, &fixture));
            }
        });
        Self {
            port,
            seen,
            _fixture: fixture,
        }
    }

    fn url(&self) -> String {
        format!("http://localhost:{}/mcp", self.port)
    }
}

type Fixture = Mutex<(Child, ChildStdin, BufReader<ChildStdout>)>;

/// One HTTP/1.1 exchange per connection.
fn serve(mut stream: TcpStream, sse: bool, seen: &Mutex<Seen>, fixture: &Fixture) {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut first = String::new();
    if reader.read_line(&mut first).is_err() {
        return;
    }
    let mut headers = Vec::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.trim().split_once(':') {
            headers.push((name.trim().to_ascii_lowercase(), value.trim().to_owned()));
        }
    }
    let header = |name: &str| {
        headers
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, v)| v.clone())
    };
    if first.starts_with("DELETE") {
        seen.lock().unwrap().deletes.push(header("mcp-session-id"));
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n");
        return;
    }
    let length: usize = header("content-length")
        .and_then(|l| l.parse().ok())
        .unwrap_or(0);
    let mut body = vec![0; length];
    reader.read_exact(&mut body).unwrap();
    let message: Value = serde_json::from_slice(&body).unwrap();
    let posted = (header("mcp-session-id"), header("mcp-protocol-version"));
    seen.lock().unwrap().posts.push(posted);
    seen.lock().unwrap().keys.push(header("x-api-key"));
    let Some(id) = message
        .get("id")
        .filter(|_| message.get("method").is_some())
        .cloned()
    else {
        let _ = fixture_send(fixture, &body, None);
        let _ = stream.write_all(b"HTTP/1.1 202 Accepted\r\ncontent-length: 0\r\n\r\n");
        return;
    };
    let reply = fixture_send(fixture, &body, Some(&id)).unwrap_or_default();
    let session = if message["method"] == "initialize" {
        format!("mcp-session-id: {SESSION}\r\n")
    } else {
        String::new()
    };
    let (kind, text) = if sse {
        (
            "text/event-stream",
            format!("event: message\ndata: {reply}\n\n"),
        )
    } else {
        ("application/json", reply)
    };
    let head = format!(
        "HTTP/1.1 200 OK\r\ncontent-type: {kind}\r\n{session}content-length: {}\r\nconnection: close\r\n\r\n",
        text.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(text.as_bytes());
}

/// Hand a message to the fixture; for a request, its reply.
fn fixture_send(fixture: &Fixture, body: &[u8], id: Option<&Value>) -> Option<String> {
    let mut fixture = fixture.lock().unwrap();
    let (_, stdin, stdout) = &mut *fixture;
    stdin.write_all(body).ok()?;
    stdin.write_all(b"\n").ok()?;
    stdin.flush().ok()?;
    let id = id?;
    loop {
        let mut line = String::new();
        if stdout.read_line(&mut line).ok()? == 0 {
            return None;
        }
        let Ok(reply) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if reply.get("id") == Some(id) {
            return Some(reply.to_string());
        }
    }
}

/// Answers `yes` (or `no`), and counts the net:fetch questions with the hosts they asked for.
#[derive(Clone, Default)]
struct Person {
    no: Arc<AtomicBool>,
    asked: Arc<AtomicUsize>,
    hosts: Arc<Mutex<Vec<String>>>,
}

impl Prompter for Person {
    fn ask(&self, _: &str, permission: &Permission, _: &str) -> bool {
        if let Permission::NetFetch(fetch) = permission {
            self.asked.fetch_add(1, Ordering::SeqCst);
            self.hosts
                .lock()
                .unwrap()
                .extend(fetch.hosts.iter().cloned());
        }
        !self.no.load(Ordering::SeqCst)
    }
}

fn setup(tag: &str) -> (Arc<Core>, PathBuf, Person) {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-mcp-http-{tag}-{nanos}"));
    std::fs::create_dir_all(dir.join("home")).unwrap();
    let person = Person::default();
    let core = Core::new(Roots {
        home: dir.join("home"),
    })
    .with_prompter(person.clone())
    .with_mcp_file(dir.join("mcp-local.json"))
    .with_mcp_keychain(Some(
        Arc::new(desk_sys::keychain::fake::FakeKeychain::new()),
    ));
    for permission in [
        json!({ "permission": "perm:manage" }),
        json!({ "permission": "cmd:invoke", "ids": ["*"] }),
        json!({ "permission": "connector:manage" }),
    ] {
        core.grant("desk", serde_json::from_value(permission).unwrap());
    }
    (Arc::new(core), dir.join("home"), person)
}

fn call(core: &Core, method: &str, mut params: Value) -> Result<Value, BridgeError> {
    if method.starts_with("mcp.") {
        params["scope"] = json!({ "permission": "connector:manage" });
    }
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle("desk", request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

fn state(core: &Core) -> Value {
    let listed = call(core, "mcp.list", json!({})).unwrap();
    let servers = listed["servers"].as_array().unwrap();
    servers
        .iter()
        .find(|s| s["id"] == "web")
        .cloned()
        .unwrap_or(Value::Null)
}

fn until(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + WAIT;
    while !done() {
        assert!(Instant::now() < deadline, "timed out waiting until {what}");
        std::thread::sleep(Duration::from_millis(25));
    }
}

fn add(core: &Core, url: &str) {
    call(core, "mcp.save", json!({ "id": "web", "url": url })).unwrap();
    call(
        core,
        "mcp.setEnabled",
        json!({ "id": "web", "enabled": true }),
    )
    .unwrap();
}

fn echo(core: &Core, text: &str) -> String {
    let id = "mcp.web.echo";
    let events = core.events().subscribe();
    let params = json!({ "id": id, "args": { "text": text }, "scope": { "permission": "cmd:invoke", "ids": [id] } });
    let started = call(core, "cmd.invoke", params).unwrap();
    let invocation = started["invocationId"].as_str().unwrap().to_owned();
    loop {
        if let BridgeEvent::CmdAnswered(answered) = events.recv_timeout(WAIT).unwrap()
            && answered.data.invocation_id == invocation
        {
            return serde_json::to_value(answered.data).unwrap().to_string();
        }
    }
}

fn connects_and_calls(sse: bool) {
    let web = Web::start(sse);
    let (core, home, _) = setup(if sse { "sse" } else { "json" });
    let _supervisor = Supervisor::attach(&core, home);
    add(&core, &web.url());
    until("it is ready", || state(&core)["state"] == "ready");
    assert_eq!(state(&core)["tools"], 5);
    assert!(echo(&core, "over http").contains("over http"));
    let seen = web.seen.lock().unwrap();
    let (first, later) = seen.posts.split_first().unwrap();
    assert_eq!(first, &(None, None), "the handshake carries no session");
    for (session, protocol) in later {
        assert_eq!(session.as_deref(), Some(SESSION));
        assert_eq!(protocol.as_deref(), Some("2025-11-25"));
    }
}

#[test]
fn json_replies_connect_and_call() {
    connects_and_calls(false);
}

#[test]
fn sse_replies_connect_and_call() {
    connects_and_calls(true);
}

#[test]
fn turning_off_ends_the_session() {
    let web = Web::start(false);
    let (core, home, _) = setup("off");
    let _supervisor = Supervisor::attach(&core, home);
    add(&core, &web.url());
    until("it is ready", || state(&core)["state"] == "ready");
    call(
        &core,
        "mcp.setEnabled",
        json!({ "id": "web", "enabled": false }),
    )
    .unwrap();
    until("the session is deleted", || {
        !web.seen.lock().unwrap().deletes.is_empty()
    });
    assert_eq!(
        web.seen.lock().unwrap().deletes[0].as_deref(),
        Some(SESSION)
    );
    assert_eq!(state(&core)["state"], "off");
}

#[test]
fn a_refused_port_fails_with_the_reason() {
    let port = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let (core, home, _) = setup("refused");
    let _supervisor = Supervisor::attach(&core, home);
    let started = Instant::now();
    add(&core, &format!("http://127.0.0.1:{port}/mcp"));
    until("it failed", || state(&core)["state"] == "failed");
    assert!(started.elapsed() < Duration::from_secs(15));
    let why = state(&core)["error"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    assert!(why.contains("cannot reach"), "{why}");
}

#[test]
fn the_person_is_asked_for_the_host() {
    let web = Web::start(false);
    let (core, home, person) = setup("asked");
    person.no.store(true, Ordering::SeqCst);
    let _supervisor = Supervisor::attach(&core, home);
    add(&core, &format!("http://127.0.0.1:{}/mcp", web.port));
    until("it is off", || {
        state(&core)["state"] == "off" && state(&core)["error"].is_string()
    });
    assert_eq!(person.asked.load(Ordering::SeqCst), 1);
    assert_eq!(
        *person.hosts.lock().unwrap(),
        vec![format!("127.0.0.1:{}", web.port)]
    );
    assert!(
        web.seen.lock().unwrap().posts.is_empty(),
        "nothing was sent"
    );
}

#[test]
fn a_secret_header_is_sent() {
    let web = Web::start(false);
    let (core, home, _) = setup("header");
    let _supervisor = Supervisor::attach(&core, home);
    let url = web.url();
    call(&core, "mcp.save", json!({ "id": "web", "url": url })).unwrap();
    let secret = json!({ "id": "web", "name": "X-Api-Key", "value": "local-key" });
    call(&core, "mcp.setSecret", secret).unwrap();
    call(
        &core,
        "mcp.setEnabled",
        json!({ "id": "web", "enabled": true }),
    )
    .unwrap();
    until("it is ready", || state(&core)["state"] == "ready");
    let keys = web.seen.lock().unwrap().keys.clone();
    assert!(!keys.is_empty());
    assert!(
        keys.iter().all(|key| key.as_deref() == Some("local-key")),
        "{keys:?}"
    );
}
