//! Her voice's own process (`desk_sys::audio::own`), as the desk starts, feeds and ends it. It is this
//! very program with one argument, so there is nothing else to install or sign; its input ending is
//! its end, however the desk went.

use std::any::Any;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use desk_sys::audio::speaker::{OutputDevice, Pull};
use desk_sys::{Error, ErrorCode};

/// The argument that makes this program her voice's process.
pub const VOICE_ARG: &str = "--endue-call-voice";
/// How long it may take to be ready.
const READY: Duration = Duration::from_secs(8);
/// How often it is fed, and the most it is given at once: after a stall what is late is let go.
const EVERY: Duration = Duration::from_millis(10);
const MOST: Duration = Duration::from_millis(100);

/// Makes the command that is the process.
pub type Start = Box<dyn Fn() -> std::io::Result<Command> + Send + Sync>;

pub struct Helper {
    start: Start,
    on: Mutex<Option<Running>>,
}

struct Running {
    child: Child,
    feed: Arc<Mutex<ChildStdin>>,
    rate: u32,
}

impl Helper {
    pub fn new(start: Start) -> Self {
        Self {
            start,
            on: Mutex::default(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Option<Running>> {
        self.on.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Start it, and wait until its microphone is there.
    pub fn open(&self) -> Result<(), Error> {
        self.close();
        let mut command = (self.start)().map_err(failed)?;
        command.stdin(Stdio::piped()).stdout(Stdio::piped());
        let mut child = command.stderr(Stdio::null()).spawn().map_err(failed)?;
        let (Some(feed), Some(out)) = (child.stdin.take(), child.stdout.take()) else {
            end(child);
            return Err(gone());
        };
        let (says, said) = mpsc::channel();
        thread::spawn(move || {
            let mut line = String::new();
            let _ = BufReader::new(out).read_line(&mut line);
            let _ = says.send(line);
        });
        let line = said.recv_timeout(READY).unwrap_or_default();
        let Some(rate) = line.trim().parse().ok().filter(|rate| *rate >= 8_000) else {
            end(child);
            return Err(gone());
        };
        *self.lock() = Some(Running {
            child,
            feed: Arc::new(Mutex::new(feed)),
            rate,
        });
        Ok(())
    }

    /// End it: its microphone is gone with it.
    pub fn close(&self) {
        if let Some(running) = self.lock().take() {
            drop(running.feed);
            end(running.child);
        }
    }
}

impl Drop for Helper {
    fn drop(&mut self) {
        self.close();
    }
}

/// Wait for it to end by itself, as it does with its input; else end it.
fn end(mut child: Child) {
    drop(child.stdin.take());
    let until = Instant::now() + Duration::from_secs(1);
    while Instant::now() < until {
        if !matches!(child.try_wait(), Ok(None)) {
            return;
        }
        thread::sleep(EVERY);
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn failed(e: std::io::Error) -> Error {
    Error::new(ErrorCode::IoError, format!("starting her voice: {e}"))
}

fn gone() -> Error {
    Error::new(
        ErrorCode::IoError,
        "her voice could not be made a microphone",
    )
}

/// Feeds it at the pace of its rate while the handle lives.
struct Pump {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Drop for Pump {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl OutputDevice for Helper {
    fn open(&self, mut pull: Pull) -> Result<(Box<dyn Any + Send>, u32), Error> {
        let (feed, rate) = {
            let on = self.lock();
            let on = on.as_ref().ok_or_else(gone)?;
            (Arc::clone(&on.feed), on.rate)
        };
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = Arc::clone(&stop);
        let pump = move || {
            let samples = |time: Duration| time.as_micros() * u128::from(rate) / 1_000_000;
            let (mut start, mut sent) = (Instant::now(), 0);
            while !stopped.load(Ordering::Relaxed) {
                thread::sleep(EVERY);
                let due = samples(start.elapsed()).saturating_sub(sent);
                if due > samples(MOST) {
                    (start, sent) = (Instant::now(), 0);
                    continue;
                }
                sent += due;
                let mut out = vec![0.0; usize::try_from(due).unwrap_or(0)];
                pull(&mut out);
                let bytes: Vec<u8> = out.iter().flat_map(|s| s.to_le_bytes()).collect();
                let mut feed = feed.lock().unwrap_or_else(|e| e.into_inner());
                if feed.write_all(&bytes).and_then(|()| feed.flush()).is_err() {
                    return;
                }
            }
        };
        let thread = thread::Builder::new().name("desk-call-voice".to_owned());
        let thread = thread.spawn(pump).map_err(failed)?;
        let pump = Pump {
            stop,
            thread: Some(thread),
        };
        Ok((Box::new(pump), rate))
    }
}
