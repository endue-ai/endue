//! Claude Code kept running for a conversation (ED-13, ADR 0486): `claude -p` reading the
//! conversation as stream-json messages on stdin and answering each with a `result` line, with the
//! same flags as one run per answer (no tools, no MCP, nothing saved, no prompts). A process is
//! reused while its arguments (the turn's tools, schema and model) are the same and the
//! conversation it has read is the start of the one asked about: it is then sent only what is new.
//! Otherwise a new one starts with the whole transcript. One that dies mid-turn is started again
//! with the whole transcript, results included, so the turn goes on. A process ends when it has
//! been idle for `idle`, when another conversation needs its place (`MOST_LIVE`), and when the
//! brain is dropped (the desk quits).

use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, Weak};
use std::thread;
use std::time::{Duration, Instant};

use desk_brain::BrainFailure;
use serde_json::{Value, json};

use crate::claude::Output;
use crate::claude_prompt::{self, key};

/// How many processes live at once: a conversation and one more.
pub(crate) const MOST_LIVE: usize = 2;
/// How much of a process's error output is kept, for the error a failure says.
const STDERR_KEPT: usize = 8 * 1024;

/// One running Claude Code.
struct Live {
    child: Child,
    /// Closed when it ends, so it can finish on its own before it is stopped.
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
    stderr: Arc<Mutex<String>>,
    args: Vec<String>,
    /// The keys of the conversation's messages it has read or answered, oldest first.
    seen: Vec<u64>,
    last: Instant,
}

/// How long an ending process may take to leave on its own once its stdin is closed.
const LEAVE: Duration = Duration::from_secs(2);

impl Drop for Live {
    fn drop(&mut self) {
        drop(self.stdin.take());
        let until = Instant::now() + LEAVE;
        while matches!(self.child.try_wait(), Ok(None)) && Instant::now() < until {
            thread::sleep(Duration::from_millis(10));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// A process lent to one answer, given back with `Streams::keep`.
pub(crate) struct Lent(Live);

/// The processes of one brain.
pub(crate) struct Streams {
    live: Mutex<Vec<Live>>,
    idle: Duration,
}

impl Streams {
    /// The processes of a brain, and a thread that ends those idle for `idle` while it lives.
    pub(crate) fn new(idle: Duration) -> Arc<Self> {
        let streams = Arc::new(Self {
            live: Mutex::new(Vec::new()),
            idle,
        });
        let weak = Arc::downgrade(&streams);
        let every = (idle / 4).clamp(Duration::from_millis(10), Duration::from_secs(30));
        let _ = thread::Builder::new()
            .name("claude-idle".to_owned())
            .spawn(move || reap(&weak, every));
        streams
    }

    /// Answer `messages` with a process started with `args` in `folder`: the `result` line, and
    /// the process to give back with `keep`. A process that dies before it answers is started
    /// again once with the whole transcript.
    pub(crate) fn answer(
        &self,
        program: &Path,
        args: &[String],
        messages: &[Value],
        (folder, timeout): (&Path, Duration),
    ) -> Result<(Output, Lent), BrainFailure> {
        let keys: Vec<(usize, u64)> = (messages.iter().enumerate())
            .filter_map(|(at, m)| key(m).map(|k| (at, k)))
            .collect();
        let reused = self.take(args, &keys);
        let mut live = match reused {
            Some((live, after)) => {
                let text = claude_prompt::more(messages, after);
                match ask(live, &text, timeout) {
                    Ok(done) => return Ok(done),
                    // It died: the turn goes on in a new one, from what it already has.
                    Err(Died(_)) => self.start(program, args, folder)?,
                }
            }
            None => self.start(program, args, folder)?,
        };
        live.seen = keys.iter().map(|(_, k)| *k).collect();
        ask(live, &claude_prompt::transcript(messages), timeout).map_err(|Died(why)| why)
    }

    /// Give `lent` back after its answer, which the conversation now holds as `answered`.
    pub(crate) fn keep(&self, Lent(mut live): Lent, answered: &Value) {
        live.seen.extend(key(answered));
        live.last = Instant::now();
        let mut all = self.live.lock().unwrap_or_else(|p| p.into_inner());
        all.push(live);
        let mut gone = Vec::new();
        while all.len() > MOST_LIVE {
            let oldest = (0..all.len()).min_by_key(|&at| all[at].last).unwrap_or(0);
            gone.push(all.remove(oldest));
        }
        drop(all);
        drop(gone);
    }

    /// The live process for `args` whose conversation starts this one, and the index of the last
    /// message it has read.
    fn take(&self, args: &[String], keys: &[(usize, u64)]) -> Option<(Live, usize)> {
        let mut all = self.live.lock().unwrap_or_else(|p| p.into_inner());
        // One that has ended on its own has nothing left to stop.
        all.retain_mut(|live| matches!(live.child.try_wait(), Ok(None)));
        let fits = |live: &Live| {
            !live.seen.is_empty()
                && live.args == args
                && live.seen.len() < keys.len()
                && live.seen.iter().zip(keys).all(|(seen, (_, k))| seen == k)
        };
        let at = all.iter().position(fits)?;
        let live = all.remove(at);
        let after = keys[live.seen.len() - 1].0;
        let mut live = live;
        live.seen = keys.iter().map(|(_, k)| *k).collect();
        Some((live, after))
    }

    fn start(&self, program: &Path, args: &[String], folder: &Path) -> Result<Live, BrainFailure> {
        let name = program.display();
        let mut child = Command::new(program)
            .args(args)
            .current_dir(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| BrainFailure::Unreachable(format!("Claude Code at {name}: {e}")))?;
        let gone = || BrainFailure::Unreachable(format!("Claude Code at {name} has no pipes"));
        let stdin = child.stdin.take().ok_or_else(gone)?;
        let stdout = child.stdout.take().ok_or_else(gone)?;
        let stderr = Arc::new(Mutex::new(String::new()));
        let (send, lines) = mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if send.send(line).is_err() {
                    break;
                }
            }
        });
        if let Some(mut pipe) = child.stderr.take() {
            let kept = Arc::clone(&stderr);
            thread::spawn(move || {
                let mut chunk = [0u8; 1024];
                while let Ok(n @ 1..) = pipe.read(&mut chunk) {
                    let mut kept = kept.lock().unwrap_or_else(|p| p.into_inner());
                    if kept.len() < STDERR_KEPT {
                        kept.push_str(&String::from_utf8_lossy(&chunk[..n]));
                    }
                }
            });
        }
        Ok(Live {
            child,
            stdin: Some(stdin),
            lines,
            stderr,
            args: args.to_vec(),
            seen: Vec::new(),
            last: Instant::now(),
        })
    }
}

impl Drop for Streams {
    fn drop(&mut self) {
        let all = std::mem::take(&mut *self.live.lock().unwrap_or_else(|p| p.into_inner()));
        drop(all);
    }
}

/// The process died before it answered; why, as the one run per answer would say it.
struct Died(BrainFailure);

/// Send `text` as the person's next message and read until the `result` line.
fn ask(mut live: Live, text: &str, timeout: Duration) -> Result<(Output, Lent), Died> {
    let message = json!({ "type": "user", "message": { "role": "user", "content": text } });
    let sent = match live.stdin.as_mut() {
        Some(pipe) => writeln!(pipe, "{message}").and_then(|()| pipe.flush()),
        None => Err(std::io::ErrorKind::BrokenPipe.into()),
    };
    let deadline = Instant::now() + timeout;
    let mut printed = String::new();
    loop {
        if sent.is_err() {
            return Err(died(&mut live, &printed));
        }
        let left = deadline.saturating_duration_since(Instant::now());
        match live.lines.recv_timeout(left) {
            Ok(line) => {
                let result = serde_json::from_str::<Value>(&line)
                    .is_ok_and(|v| v.get("type").and_then(Value::as_str) == Some("result"));
                if result {
                    let stderr = live.stderr.lock().map(|s| s.clone()).unwrap_or_default();
                    let output = Output {
                        success: true,
                        stdout: line,
                        stderr,
                    };
                    return Ok((output, Lent(live)));
                }
                if printed.len() < STDERR_KEPT && !line.trim_start().starts_with('{') {
                    printed.push_str(&line);
                    printed.push('\n');
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                let late = format!("Claude Code did not answer within {timeout:?}");
                return Err(Died(BrainFailure::Unreachable(late)));
            }
            Err(RecvTimeoutError::Disconnected) => return Err(died(&mut live, &printed)),
        }
    }
}

/// Why a process that ended without an answer stopped: what it printed, else its error output.
fn died(live: &mut Live, printed: &str) -> Died {
    let _ = live.child.wait();
    let stderr = live.stderr.lock().map(|s| s.clone()).unwrap_or_default();
    let output = Output {
        success: false,
        stdout: String::new(),
        stderr: format!("{printed}{stderr}"),
    };
    Died(crate::claude::read(&output, true).err().unwrap_or_else(|| {
        BrainFailure::Unreachable("Claude Code stopped without an answer".to_owned())
    }))
}

/// End the processes idle for longer than their brain allows, every `every`, while it lives.
fn reap(streams: &Weak<Streams>, every: Duration) {
    loop {
        thread::sleep(every);
        let Some(streams) = streams.upgrade() else {
            return;
        };
        let idle = streams.idle;
        let mut all = streams.live.lock().unwrap_or_else(|p| p.into_inner());
        let (kept, idle): (Vec<Live>, Vec<Live>) = std::mem::take(&mut *all)
            .into_iter()
            .partition(|live| live.last.elapsed() < idle);
        *all = kept;
        // They end without the lock, so a conversation is not held up meanwhile.
        drop(all);
        drop(idle);
    }
}
