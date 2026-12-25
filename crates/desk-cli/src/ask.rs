//! `endue ask <line>` (ED-16, ADR 0496): the running desk's agent loop takes the line as an agent's
//! own turn (`brain.run`), with standard input and `--file`s attached, and the CLI follows the turn
//! to its end. Text mode streams the answer to stdout and each step to stderr; `--json` prints one
//! line per step and a last one with `done`. Exit codes: 0 done, 1 failed (no desk, no brain, the
//! turn failed), 2 bad input, 3 still waiting for the person after `--wait` seconds: the act stays
//! held on the desk for them to approve or deny.

use std::io::{self, IsTerminal, Read, Write};
use std::path::Path;
use std::process::ExitCode;
use std::thread::sleep;
use std::time::{Duration, Instant};

use base64::Engine;
use desk_bridge::{BrainTurnData, BrainTurnKind, BridgeEvent, BridgeRequest, BridgeResponse};
use desk_ipc::Client;
use serde_json::{Value, json};

use crate::args::Ask;

/// The longest line `brain.run` takes, in characters (specs/bridge/v0/brain.schema.json).
const MOST_TEXT: usize = 32_000;
/// How many files go with one line at most.
const MOST_FILES: usize = 10;
/// How long `--wait` is when not given, in seconds.
const WAIT: u64 = 60;
/// How long `--start` waits for the desk's socket.
const START: Duration = Duration::from_secs(30);

pub fn run(ask: Ask, json: bool) -> ExitCode {
    let out = Out { json };
    let text = match line(&ask.line) {
        Ok(text) => text,
        Err(why) => return out.fail(2, "usage", &why, None),
    };
    let attachments = match attached(&ask.files) {
        Ok(attachments) => attachments,
        Err(why) => return out.fail(2, "usage", &why, None),
    };
    let mut client = match connect(ask.start) {
        Ok(client) => client,
        Err(why) => return out.fail(1, "no_desk", &why, None),
    };
    let agent = ask.agent.as_deref().unwrap_or("cli");
    if let Err((code, why)) = answer(client.become_agent(1, agent)) {
        let status = if code == "invalid_params" { 2 } else { 1 };
        return out.fail(status, &code, &why, None);
    }
    let mut params = json!({ "text": text, "scope": { "permission": "brain:converse" } });
    if !attachments.is_empty() {
        params["attachments"] = Value::Array(attachments);
    }
    let request = json!({ "id": 2, "method": "brain.run", "params": params });
    let request: BridgeRequest = match serde_json::from_value(request) {
        Ok(request) => request,
        Err(why) => return out.fail(2, "usage", &why.to_string(), None),
    };
    // A first turn of an agent the person has not granted brain:converse waits for their answer
    // on the desk before brain.run answers at all.
    let wait = Duration::from_secs(ask.wait.unwrap_or(WAIT));
    let _ = client.set_read_timeout(Some(wait));
    let called = client.call(request);
    let _ = client.set_read_timeout(None);
    let called = match called {
        Err(why) if timed_out(&why) => return out.held(None, wait),
        called => called,
    };
    let turn = match answer(called) {
        Ok(result) => result["turnId"].as_str().unwrap_or_default().to_owned(),
        Err((code, why)) => {
            let status = if code == "invalid_params" { 2 } else { 1 };
            return out.fail(status, &code, &why, None);
        }
    };
    follow(&mut client, &turn, wait, out)
}

/// Follow the turn `turn` to its end, printing as it goes.
fn follow(client: &mut Client, turn: &str, wait: Duration, out: Out) -> ExitCode {
    let mut said = String::new();
    let mut waiting = false;
    loop {
        let event = match client.next_event() {
            Ok(event) => event,
            Err(why) if waiting && timed_out(&why) => return out.held(Some(turn), wait),
            Err(why) => return out.fail(1, "io_error", &format!("lost the desk: {why}"), None),
        };
        let BridgeEvent::BrainTurn(event) = event else {
            continue;
        };
        let data = event.data;
        if data.turn_id != turn {
            continue;
        }
        if waiting && data.kind != BrainTurnKind::Waiting {
            waiting = false;
            let _ = client.set_read_timeout(None);
        }
        match data.kind {
            BrainTurnKind::Delta => {
                let text = data.text.unwrap_or_default();
                out.delta(&text);
                said.push_str(&text);
            }
            BrainTurnKind::Tool | BrainTurnKind::ToolResult => out.step(&data),
            BrainTurnKind::Waiting => {
                waiting = true;
                let _ = client.set_read_timeout(Some(wait));
                out.step(&data);
            }
            BrainTurnKind::Offline | BrainTurnKind::Online => out.step(&data),
            BrainTurnKind::Completed => return out.done(turn, &said),
            BrainTurnKind::Error => {
                let why = data.text.as_deref().unwrap_or("the turn failed");
                let reason = data.reason.map(|reason| serde_json::to_value(reason).ok());
                return out.fail(1, "failed", why, reason.flatten());
            }
            BrainTurnKind::Started => {}
        }
    }
}

/// The line, with standard input after it when something is piped in.
fn line(line: &str) -> Result<String, String> {
    let mut text = line.to_owned();
    let stdin = io::stdin();
    if !stdin.is_terminal() {
        let mut piped = String::new();
        stdin
            .lock()
            .read_to_string(&mut piped)
            .map_err(|why| format!("could not read standard input: {why}"))?;
        if !piped.trim().is_empty() {
            text = format!("{text}\n\n{}", piped.trim_end());
        }
    }
    if text.chars().count() > MOST_TEXT {
        return Err(format!(
            "the line and standard input run past {MOST_TEXT} characters"
        ));
    }
    Ok(text)
}

/// Each `--file` as bytes the brain sees (`BrainAttachedBytes`).
fn attached(files: &[std::path::PathBuf]) -> Result<Vec<Value>, String> {
    if files.len() > MOST_FILES {
        return Err(format!("at most {MOST_FILES} --file go with one line"));
    }
    let base64 = base64::engine::general_purpose::STANDARD;
    files
        .iter()
        .map(|path| {
            let bytes =
                std::fs::read(path).map_err(|why| format!("--file {}: {why}", path.display()))?;
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            let data = base64.encode(bytes);
            Ok(json!({ "name": name, "mediaType": desk_core::media_type(&name), "data": data }))
        })
        .collect()
}

/// The desk at its socket; with `start`, the installed desk started in the background when none
/// answers, and waited for.
fn connect(start: bool) -> Result<Client, String> {
    let path = desk_ipc::socket_path()
        .ok_or("no data folder to find the desk socket in; set DESK_SOCKET")?;
    let gone = |why: &io::Error| {
        matches!(
            why.kind(),
            io::ErrorKind::NotFound | io::ErrorKind::ConnectionRefused
        )
    };
    let missing = |path: &Path| {
        format!(
            "no desk is running at {}; start endue, or pass --start",
            path.display()
        )
    };
    match Client::connect(&path) {
        Ok(client) => return Ok(client),
        Err(why) if gone(&why) && start => {}
        Err(why) if gone(&why) => return Err(missing(&path)),
        Err(why) => {
            return Err(format!(
                "could not reach the desk at {}: {why}",
                path.display()
            ));
        }
    }
    crate::open::start_background()?;
    let since = Instant::now();
    while since.elapsed() < START {
        sleep(Duration::from_millis(250));
        if let Ok(client) = Client::connect(&path) {
            return Ok(client);
        }
    }
    Err(format!(
        "started endue, but no desk answered at {} within 30 s",
        path.display()
    ))
}

/// A call's result, or its failure as (code, message).
fn answer(response: io::Result<BridgeResponse>) -> Result<Value, (String, String)> {
    match response {
        Ok(BridgeResponse::BridgeSuccess(success)) => Ok(success.result),
        Ok(BridgeResponse::BridgeFailure(failure)) => {
            let code = serde_json::to_value(failure.error.code).ok();
            let code = code.as_ref().and_then(Value::as_str).unwrap_or("failed");
            Err((code.to_owned(), failure.error.message))
        }
        Err(why) => Err(("io_error".to_owned(), format!("lost the desk: {why}"))),
    }
}

fn timed_out(why: &io::Error) -> bool {
    matches!(
        why.kind(),
        io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
    )
}

/// What the CLI prints, as text or as JSON lines.
#[derive(Clone, Copy)]
struct Out {
    json: bool,
}

impl Out {
    fn delta(self, text: &str) {
        if !self.json {
            let mut stdout = io::stdout().lock();
            let _ = stdout.write_all(text.as_bytes());
            let _ = stdout.flush();
        }
    }

    fn step(self, data: &BrainTurnData) {
        let step = serde_json::to_value(data.kind).unwrap_or_default();
        let step = step.as_str().unwrap_or_default();
        if self.json {
            let mut line = json!({ "step": step });
            if let Some(tool) = &data.tool {
                line["command"] = json!(tool.command);
                line["provider"] = json!(tool.provider);
                for (key, value) in [("title", json!(tool.title)), ("ok", json!(tool.ok))] {
                    if !value.is_null() {
                        line[key] = value;
                    }
                }
                if let Some(message) = &tool.message {
                    line["message"] = json!(message);
                }
            }
            if let Some(text) = &data.text {
                line["text"] = json!(text);
            }
            println!("{line}");
            return;
        }
        let name = crate::name();
        match (&data.tool, data.kind) {
            (Some(tool), BrainTurnKind::ToolResult) => {
                let how = match (tool.ok, &tool.message) {
                    (Some(false), Some(message)) => format!("failed: {message}"),
                    (Some(false), None) => "failed".to_owned(),
                    _ => "done".to_owned(),
                };
                eprintln!("{name}: {} {how}", tool.command);
            }
            (Some(tool), _) => eprintln!("{name}: runs {}", tool.command),
            (None, _) => eprintln!("{name}: {step}: {}", data.text.as_deref().unwrap_or("")),
        }
    }

    fn done(self, turn: &str, said: &str) -> ExitCode {
        if self.json {
            println!(
                "{}",
                json!({ "done": true, "turnId": turn, "answer": said })
            );
        } else if !said.ends_with('\n') {
            println!();
        }
        ExitCode::SUCCESS
    }

    fn held(self, turn: Option<&str>, wait: Duration) -> ExitCode {
        let held = match turn {
            Some(_) => "the act stays held on the desk",
            None => "the desk still asks them to let this agent talk",
        };
        let why = format!(
            "still waiting for the person after {} s; {held}",
            wait.as_secs()
        );
        if self.json {
            println!(
                "{}",
                json!({ "done": false, "waiting": true, "turnId": turn, "message": why })
            );
        } else {
            eprintln!("{}: {why}", crate::name());
        }
        ExitCode::from(3)
    }

    fn fail(self, status: u8, code: &str, why: &str, reason: Option<Value>) -> ExitCode {
        if self.json {
            let mut line = json!({ "done": false, "error": { "code": code, "message": why } });
            if let Some(reason) = reason {
                line["reason"] = reason;
            }
            println!("{line}");
        } else {
            eprintln!("{}: ask: {why}", crate::name());
        }
        ExitCode::from(status)
    }
}
