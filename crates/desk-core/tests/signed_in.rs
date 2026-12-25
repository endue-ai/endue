//! `just signed-in` (examples/signed_in): a command that asks endue AI as the person, who approves
//! the sign-in once. Against fakes on 127.0.0.1: the command never holds the token, only what a run
//! needs can be asked, answers come back as they arrive, and the sign-in ends with the command.

#[path = "account_auth/fake_bff.rs"]
mod fake_bff;
#[path = "../../desk-brain-local/tests/support/openai.rs"]
mod fake_openai;
#[path = "../examples/signed_in/run.rs"]
mod run;

use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_brain_local::{EndueModel, Model, Piece};
use desk_core::account::AccountOptions;
use desk_platform::Tokens;
use fake_bff::{Bff, Poll};
use fake_openai::{Answer, FakeOpenAi, finish, listed, text};
use run::{STAND_IN, relay};
use serde_json::{Value, json};

/// Asks through the address it was given, writes down all it was told, and ends with 7.
const COMMAND: &str = r#"
import { writeFileSync } from "node:fs";
const { DESK_ENDUE_PLATFORM_URL: at, DESK_ENDUE_TOKEN: token } = process.env;
const ask = async (path) => {
  const answer = await fetch(at + path, { headers: { authorization: `Bearer ${token}` } });
  return { status: answer.status, body: await answer.text() };
};
const models = await ask("/api/v1/llm/models");
const me = await ask("/api/v1/users/me");
writeFileSync(process.argv[1], JSON.stringify({ env: process.env, models, me }));
process.exit(7);
"#;

fn options(bff: &Bff) -> AccountOptions {
    let mut options = AccountOptions::new(bff.url(), bff.auth_url());
    options.interval_unit = Duration::from_millis(10);
    options.retry = vec![Duration::from_millis(5); 3];
    options
}

/// Run `command` signed in at `bff`: how it ended, and what the person was told.
fn run_at(bff: &Bff, command: &[OsString]) -> (Result<i32, String>, String) {
    let told = Mutex::new(String::new());
    let ended = run::run(options(bff), command, |line| {
        let mut told = told.lock().unwrap();
        told.push_str(line);
        told.push('\n');
    });
    (ended, told.into_inner().unwrap())
}

#[test]
fn a_command_asks_endue_ai_as_the_person_and_never_holds_the_token() {
    let bff = Bff::start();
    bff.script().polls = [Poll::Pending, Poll::Approve].into();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("한글 이름.json");
    let mut command: Vec<OsString> = ["node", "--input-type=module", "-e", COMMAND]
        .map(OsString::from)
        .into();
    command.push(file.clone().into());
    let (ended, told) = run_at(&bff, &command);
    assert_eq!(ended, Ok(7), "{told}");
    // The person is told where to approve, which code, and how long that holds.
    let page = format!("{}/device?user_code=WDJB-MJHT", bff.auth_url());
    for words in [&*page, "the code WDJB-MJHT", "within 10 minutes"] {
        assert!(told.contains(words), "{words}: {told}");
    }
    // endue AI was asked with the person's token, in place of the stand-in.
    let asked = bff.seen("/api/v1/llm/models");
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0].headers["authorization"], "Bearer access1");
    let held = std::fs::read_to_string(&file).unwrap();
    let said: Value = serde_json::from_str(&held).unwrap();
    assert_eq!(said["env"]["DESK_ENDUE_TOKEN"], STAND_IN);
    assert_eq!(said["models"]["status"], 404, "the fake's own answer");
    // The rest of the account stays out of reach, though the person is signed in to it.
    assert_eq!(said["me"]["status"], 404);
    let profile = |held: &str| held.contains("ada@example.com");
    assert!(!profile(&held) && !profile(&told));
    for secret in ["access1", "rt1", "id1\""] {
        assert!(!held.contains(secret), "{secret} reached the command");
        assert!(!told.contains(secret), "{secret} was printed");
    }
    // The sign-in ends with the command.
    let ended = bff.seen("/api/v1/auth/logout");
    assert_eq!(ended.len(), 1);
    assert_eq!(ended[0].headers["cookie"], "endue_rt=rt1");
}

#[test]
fn a_sign_in_that_does_not_go_through_runs_nothing() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("ran");
    let command = [
        "node".into(),
        "-e".into(),
        "require('fs').writeFileSync(process.argv[1], '')".into(),
        file.clone().into(),
    ];
    // Turned down in the browser, and never approved in time.
    let turned_down = Bff::start();
    turned_down.script().polls = [Poll::Fail(403, "DEVICE_LOGIN_DENIED")].into();
    let late = Bff::start();
    late.script().expires_in = 0;
    for (bff, words) in [(turned_down, "turned down"), (late, "expired")] {
        let (ended, told) = run_at(&bff, &command);
        let why = ended.unwrap_err();
        assert!(why.contains(words), "{why}: {told}");
        assert!(!file.exists());
    }
    let (ended, _) = run_at(&Bff::start(), &[]);
    assert_eq!(ended, Err("name the command to run".to_owned()));
}

#[test]
fn a_command_that_does_not_start_still_signs_out() {
    let bff = Bff::start();
    bff.script().polls = [Poll::Approve].into();
    let (ended, _) = run_at(&bff, &["no-such-program-anywhere".into()]);
    let why = ended.unwrap_err();
    assert!(
        why.contains("no-such-program-anywhere did not start"),
        "{why}"
    );
    assert_eq!(bff.seen("/api/v1/auth/logout").len(), 1);
}

/// The person's token, renewed into `new` once `old` was refused.
struct Renewed(Mutex<&'static str>);

impl Tokens for Renewed {
    fn token(&self) -> Option<String> {
        Some((*self.0.lock().unwrap()).to_owned())
    }

    fn refresh(&self, rejected: &str) -> Option<String> {
        let mut now = self.0.lock().unwrap();
        let fresh = rejected == "old";
        *now = "new";
        fresh.then(|| "new".to_owned())
    }
}

fn person() -> Arc<dyn Tokens> {
    Arc::new(Renewed(Mutex::new("old")))
}

/// The address of a relay to `server`, whose own address ends with `/v1`.
fn relay_to(server: &FakeOpenAi) -> String {
    relay::start(server.url.trim_end_matches("/v1"), person()).unwrap()
}

fn ask(at: &str) -> Result<String, String> {
    let model = EndueModel::new(at, "anthropic/claude-sonnet-5.5", || Some(STAND_IN.into()));
    let line = json!({ "role": "user", "content": "안녕, 에리스" });
    let answer = model.chat(&[], false, &[line], &mut |_: Piece<'_>| {});
    answer.map(|a| a.text).map_err(|e| e.to_string())
}

#[test]
fn the_desks_own_client_is_answered_through_it_and_a_refused_token_is_renewed_once() {
    let refused = || Answer::Error(401, json!({ "error": { "code": "expired" } }).to_string());
    let answers = vec![
        refused(),
        Answer::Events(vec![text("반가"), text("워요."), finish("stop")]),
        refused(),
    ];
    let server = FakeOpenAi::start(listed("m", json!({})), answers);
    let at = relay_to(&server);
    assert_eq!(ask(&at).unwrap(), "반가워요.");
    // Renewal gives nothing new: endue AI's own refusal comes back.
    assert!(ask(&at).is_err());
    let chats = server.chats();
    let bearers: Vec<_> = chats
        .iter()
        .filter_map(|c| c.authorization.as_deref())
        .collect();
    assert_eq!(bearers, ["Bearer old", "Bearer new", "Bearer new"]);
    assert_eq!(chats[0].path, "/api/v1/llm/chat/completions");
    let line = &chats[1].body["messages"][0]["content"][0]["text"];
    assert_eq!(line, "안녕, 에리스");
}

#[test]
fn an_answer_cut_short_is_not_taken_for_a_whole_one() {
    let server = FakeOpenAi::start(
        listed("m", json!({})),
        vec![Answer::Cut(vec![text("반가")]), Answer::Gone, Answer::Gone],
    );
    let at = relay_to(&server);
    assert!(ask(&at).is_err(), "it broke off in the middle");
    assert!(ask(&at).is_err(), "it never came");
}

/// One request written as it stands, and all that came back.
fn raw(at: &str, request: &str) -> String {
    let host = at.trim_start_matches("http://").split('/').next().unwrap();
    let mut stream = TcpStream::connect(host).unwrap();
    stream.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    answer
}

#[test]
fn only_what_a_run_needs_is_asked_and_only_by_who_knows_the_address() {
    let server = FakeOpenAi::start(listed("m", json!({})), Vec::new());
    let at = relay_to(&server);
    let secret = at.rsplit('/').next().unwrap().to_owned();
    assert_eq!(secret.len(), 32);
    assert_ne!(at, relay_to(&server), "each run has an address of its own");
    let get = |path: &str| raw(&at, &format!("GET {path} HTTP/1.1\r\nHost: x\r\n\r\n"));
    for path in [
        "/".to_owned(),
        "/api/v1/llm/models".to_owned(),
        format!("/{}/api/v1/llm/models", "0".repeat(32)),
        format!("/{secret}"),
        format!("/{secret}/api/v1/users/me"),
        format!("/{secret}/api/v1/auth/refresh"),
        format!("/{secret}/api/v1/llm/../users/me"),
        format!("/{secret}/api/v1/llm/%2e%2e/users/me"),
    ] {
        let answer = get(&path);
        assert!(answer.starts_with("HTTP/1.1 404 "), "{path}: {answer}");
    }
    assert!(server.seen().is_empty(), "endue AI hears of none of them");
    let answer = get(&format!("/{secret}/api/v1/llm/models"));
    assert!(answer.starts_with("HTTP/1.1 200 "), "{answer}");
    // What does not read as a request with a JSON body is refused here too.
    let post = format!("POST /{secret}/api/v1/llm/chat/completions HTTP/1.1\r\n");
    for (body, said) in [("{not json", 9), ("", 40 * 1024 * 1024)] {
        let answer = raw(&at, &format!("{post}Content-Length: {said}\r\n\r\n{body}"));
        assert!(answer.starts_with("HTTP/1.1 400 "), "{said}: {answer}");
    }
    assert!(server.chats().is_empty());
}

#[test]
fn an_answer_comes_back_piece_by_piece_as_it_arrives() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let platform = format!("http://{}", listener.local_addr().unwrap());
    let (heard, go_on) = channel::<()>();
    std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut line = String::new();
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        while reader.read_line(&mut line).unwrap() > 0 && !line.ends_with("\r\n\r\n") {}
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n";
        stream.write_all(head.as_bytes()).unwrap();
        for piece in ["data: one\n\n", ": still thinking\n\n", "data: two\n\n"] {
            stream.write_all(piece.as_bytes()).unwrap();
            // The next piece waits until this one was heard at the other end.
            if go_on.recv_timeout(Duration::from_secs(10)).is_err() {
                return;
            }
        }
    });
    let at = relay::start(&platform, person()).unwrap();
    let (host, path) = at.trim_start_matches("http://").split_once('/').unwrap();
    let mut stream = TcpStream::connect(host).unwrap();
    let limit = Some(Duration::from_secs(10));
    stream.set_read_timeout(limit).unwrap();
    let asked = format!("GET /{path}/api/v1/llm/models HTTP/1.1\r\n\r\n");
    stream.write_all(asked.as_bytes()).unwrap();
    let mut lines = BufReader::new(stream).lines().map(Result::unwrap);
    for piece in ["data: one", ": still thinking", "data: two"] {
        assert!(lines.any(|line| line == piece), "{piece} did not come");
        heard.send(()).unwrap();
    }
    assert_eq!(lines.last().as_deref(), Some(""));
}
