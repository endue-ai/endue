//! The Computer app beside the core, as the desk's window runs it: Node runs its own files
//! (`app.mjs`) and its bridge calls and events go over a pipe, a line each. What each act was asked
//! and answered is kept, with its places in screen points, and what each of her calls failed on.

use std::io::{BufRead as _, BufReader, Write as _};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_bridge::{BridgeRequest, BridgeResponse};
use desk_core::Core;
use serde_json::{Value, json};

/// The app's id, which its bridge calls are made as.
pub const COMPUTER: &str = "endue.computer";

/// A bridge call of the app's that acts, or its answer to a call of hers that failed.
#[derive(Debug, Clone)]
pub struct Made {
    pub method: String,
    pub params: Value,
    /// The invocation it was made for.
    pub invocation: String,
    /// Why it was refused, or what the answer says went wrong.
    pub failed: Option<String>,
}

pub struct App {
    program: Child,
    input: Arc<Mutex<ChildStdin>>,
    made: Arc<Mutex<Vec<Made>>>,
}

pub const ANSWER: &str = "cmd.answer";
const ACTS: [&str; 6] = [
    "computer.input.",
    "computer.ax.perform",
    "computer.ax.set",
    "computer.do",
    "computer.plan",
    "computer.windows.act",
];

fn write(input: &Mutex<ChildStdin>, message: &Value) {
    let mut input = input.lock().unwrap_or_else(|e| e.into_inner());
    // The app may have ended with the desk: nobody waits for this line then.
    let _ = writeln!(input, "{message}");
}

impl App {
    /// The app started on `core`, once it registered its commands.
    pub fn start(core: &Arc<Core>) -> Self {
        let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/computer_tasks/app.mjs");
        let mut program = Command::new("node")
            .args(["--no-warnings".as_ref(), file.as_os_str()])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("node runs the Computer app (Node 22 or later)");
        let input = Arc::new(Mutex::new(program.stdin.take().expect("a pipe to the app")));
        let said = program.stdout.take().expect("a pipe from the app");
        let made: Arc<Mutex<Vec<Made>>> = Arc::default();
        let (ready, up) = channel();
        let (core, answers, kept) = (core.clone(), input.clone(), made.clone());
        std::thread::spawn(move || {
            for line in BufReader::new(said).lines().map_while(Result::ok) {
                let message: Value = serde_json::from_str(&line).expect("a line of the app's");
                if message["ready"] == true {
                    let _ = ready.send(());
                    continue;
                }
                // Side by side, as the desk's own window calls: Stop comes while an act runs.
                let (core, answers, kept) = (core.clone(), answers.clone(), kept.clone());
                std::thread::spawn(move || answer(&core, message, &answers, &kept));
            }
        });
        up.recv_timeout(Duration::from_secs(20))
            .expect("the Computer app registers its commands");
        Self {
            program,
            input,
            made,
        }
    }

    /// Hand the app an event the core sent it.
    pub fn hear(&self, event: &Value) {
        write(&self.input, event);
    }

    /// The acts it asked the core for and the answers that failed since the last call, in order.
    pub fn made(&self) -> Vec<Made> {
        std::mem::take(&mut *self.made.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

/// One bridge call of the app's, made and answered.
fn answer(core: &Core, message: Value, answers: &Mutex<ChildStdin>, made: &Mutex<Vec<Made>>) {
    let id = message["id"].clone();
    let (method, params) = (message["method"].clone(), message["params"].clone());
    let method = method.as_str().unwrap_or_default().to_owned();
    let request: BridgeRequest = match serde_json::from_value(message) {
        Ok(request) => request,
        Err(e) => {
            let why = format!("{method} is not a call of the bridge's: {e}");
            let error = json!({ "code": "invalid_params", "message": why });
            return write(answers, &json!({ "id": id, "error": error }));
        }
    };
    let wrong = params["error"]["message"].as_str().map(str::to_owned);
    let response = core.handle(COMPUTER, request);
    let failed = match &response {
        BridgeResponse::BridgeFailure(refused) => Some(refused.error.message.clone()),
        BridgeResponse::BridgeSuccess(_) => None,
    };
    let acts = ACTS.iter().any(|act| method.starts_with(act));
    if acts || (method == ANSWER && wrong.is_some()) {
        let invocation = params["invocationId"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        let one = Made {
            failed: if acts { failed } else { wrong },
            method,
            params,
            invocation,
        };
        made.lock().unwrap_or_else(|e| e.into_inner()).push(one);
    }
    write(
        answers,
        &serde_json::to_value(&response).expect("an answer is JSON"),
    );
}

impl Drop for App {
    fn drop(&mut self) {
        let _ = self.program.kill();
        let _ = self.program.wait();
    }
}
