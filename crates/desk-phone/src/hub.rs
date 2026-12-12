//! What the server keeps between requests: each phone's open stream, the turns its phones started
//! (and the steps of turns not yet claimed, since a turn can begin before brain.say answers), the
//! last lines of each phone's conversation for a page that opens again, what waits as last sent,
//! and the request nonces seen inside the clock window, so no request runs twice.

use std::collections::{HashMap, VecDeque};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::desk::{TurnStep, Waiting};

/// How far a phone's clock may be from the desk's.
pub const CLOCK_WINDOW_MS: u64 = 120_000;
/// Lines of each phone's conversation kept for a page that opens again.
const KEPT_LINES: usize = 40;
/// Steps of turns nobody claimed, and how long they are kept.
const EARLY_STEPS: usize = 512;
const EARLY_FOR: Duration = Duration::from_secs(10);

/// What a stream sends.
#[derive(Clone, Debug, PartialEq)]
pub enum Frame {
    Data(Value),
    /// The last frame: why the stream ends (`unpaired`, `off`, `replaced`).
    Bye(&'static str),
}

/// Why a request's time and nonce do not pass.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unfresh {
    /// Its clock is more than the window off the desk's.
    Clock,
    /// Its nonce was seen already.
    Replayed,
}

#[derive(Default)]
struct Turns {
    owner: HashMap<String, String>,
    early: VecDeque<(Instant, TurnStep)>,
}

#[derive(Default)]
pub struct Hub {
    streams: Mutex<HashMap<String, (u64, Sender<Frame>)>>,
    next_stream: Mutex<u64>,
    turns: Mutex<Turns>,
    lines: Mutex<HashMap<String, VecDeque<Value>>>,
    waiting: Mutex<Vec<Waiting>>,
    nonces: Mutex<HashMap<String, u64>>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Hub {
    /// Open `device`'s stream, ending the one it had: its id and what it will send.
    pub fn open(&self, device: &str) -> (u64, Receiver<Frame>) {
        let (tell, frames) = mpsc::channel();
        let id = {
            let mut next = lock(&self.next_stream);
            *next += 1;
            *next
        };
        if let Some((_, old)) = lock(&self.streams).insert(device.to_owned(), (id, tell)) {
            let _ = old.send(Frame::Bye("replaced"));
        }
        (id, frames)
    }

    /// The stream `id` of `device` ended; whether it was the open one.
    pub fn closed(&self, device: &str, id: u64) -> bool {
        let mut streams = lock(&self.streams);
        if streams.get(device).is_some_and(|(open, _)| *open == id) {
            streams.remove(device);
            return true;
        }
        false
    }

    pub fn is_open(&self, device: &str) -> bool {
        lock(&self.streams).contains_key(device)
    }

    /// End `device`'s stream, saying why; forget its turns and lines.
    pub fn end(&self, device: &str, why: &'static str) {
        if let Some((_, stream)) = lock(&self.streams).remove(device) {
            let _ = stream.send(Frame::Bye(why));
        }
        lock(&self.turns).owner.retain(|_, owner| owner != device);
        lock(&self.lines).remove(device);
    }

    /// End every stream, saying why.
    pub fn end_all(&self, why: &'static str) {
        for (_, (_, stream)) in lock(&self.streams).drain() {
            let _ = stream.send(Frame::Bye(why));
        }
    }

    fn send(&self, device: &str, frame: Value) {
        if let Some((_, stream)) = lock(&self.streams).get(device) {
            let _ = stream.send(Frame::Data(frame));
        }
    }

    /// The person said `text` on `device`, and it is turn `turn`: keep the line, claim the turn and
    /// pass on the steps it already took.
    pub fn said(&self, device: &str, text: &str, turn: &str) {
        self.keep(device, json!({ "who": "me", "text": text, "turn": turn }));
        let mut turns = lock(&self.turns);
        turns.owner.insert(turn.to_owned(), device.to_owned());
        let (mine, rest): (VecDeque<_>, VecDeque<_>) =
            turns.early.drain(..).partition(|(_, s)| s.turn == turn);
        turns.early = rest;
        for (_, step) in mine {
            self.step_for(&mut turns, device, step);
        }
    }

    /// Whether `turn` is one `device` started and is still going.
    pub fn owns(&self, device: &str, turn: &str) -> bool {
        lock(&self.turns)
            .owner
            .get(turn)
            .is_some_and(|d| d == device)
    }

    /// A step of a turn: to the phone that started it, else kept a moment for its claim.
    pub fn step(&self, step: TurnStep) {
        let mut turns = lock(&self.turns);
        if let Some(device) = turns.owner.get(&step.turn).cloned() {
            self.step_for(&mut turns, &device, step);
            return;
        }
        let now = Instant::now();
        while turns
            .early
            .front()
            .is_some_and(|(at, _)| now.duration_since(*at) > EARLY_FOR)
            || turns.early.len() >= EARLY_STEPS
        {
            turns.early.pop_front();
        }
        turns.early.push_back((now, step));
    }

    fn step_for(&self, turns: &mut Turns, device: &str, step: TurnStep) {
        let ends = matches!(step.kind.as_str(), "completed" | "error");
        if ends {
            turns.owner.remove(&step.turn);
        }
        self.answer(device, &step);
        self.send(
            device,
            json!({ "type": "turn", "turn": step.turn, "kind": step.kind, "text": step.text }),
        );
    }

    /// Keep her answer as it grows, for a page that opens again.
    fn answer(&self, device: &str, step: &TurnStep) {
        let mut lines = lock(&self.lines);
        let kept = lines.entry(device.to_owned()).or_default();
        let at = kept
            .iter()
            .rposition(|l| l["who"] == "eris" && l["turn"] == step.turn.as_str());
        let text = step.text.clone().unwrap_or_default();
        match (step.kind.as_str(), at) {
            ("delta", Some(i)) => {
                let before = kept[i]["text"].as_str().unwrap_or_default().to_owned();
                kept[i]["text"] = json!(before + &text);
            }
            ("delta" | "error", None) => {
                let failed = step.kind == "error";
                kept.push_back(
                    json!({ "who": "eris", "text": text, "turn": step.turn, "failed": failed }),
                );
            }
            ("error", Some(i)) => {
                kept[i]["text"] = json!(text);
                kept[i]["failed"] = json!(true);
            }
            _ => {}
        }
        while kept.len() > KEPT_LINES {
            kept.pop_front();
        }
    }

    fn keep(&self, device: &str, line: Value) {
        let mut lines = lock(&self.lines);
        let kept = lines.entry(device.to_owned()).or_default();
        kept.push_back(line);
        while kept.len() > KEPT_LINES {
            kept.pop_front();
        }
    }

    /// `device`'s last lines, oldest first.
    pub fn lines(&self, device: &str) -> Vec<Value> {
        lock(&self.lines)
            .get(device)
            .map(|l| l.iter().cloned().collect())
            .unwrap_or_default()
    }

    /// The person said `text` on `device` and it answered one of Eris's questions: keep both lines.
    pub fn answered(&self, device: &str, text: &str, reply: Option<&str>) {
        self.keep(device, json!({ "who": "me", "text": text }));
        if let Some(reply) = reply {
            self.keep(device, json!({ "who": "eris", "text": reply }));
        }
    }

    /// What waits now: sent to every open page when it changed.
    pub fn set_waiting(&self, items: Vec<Waiting>) {
        let mut last = lock(&self.waiting);
        if *last == items {
            return;
        }
        *last = items.clone();
        drop(last);
        self.broadcast(&json!({ "type": "waiting", "items": items }));
    }

    /// `frame` to every open page; how many it reached.
    pub fn broadcast(&self, frame: &Value) -> u64 {
        let streams = lock(&self.streams);
        let sent = streams
            .values()
            .filter(|(_, stream)| stream.send(Frame::Data(frame.clone())).is_ok())
            .count();
        u64::try_from(sent).unwrap_or(u64::MAX)
    }

    /// Whether a request of `device` sent at `t` with `nonce` may run at `now` (ms since the epoch).
    pub fn fresh(&self, device: &str, nonce: &str, t: u64, now: u64) -> Result<(), Unfresh> {
        if t.abs_diff(now) > CLOCK_WINDOW_MS {
            return Err(Unfresh::Clock);
        }
        let mut seen = lock(&self.nonces);
        if seen.len() > 4096 {
            seen.retain(|_, until| *until > now);
        }
        let key = format!("{device}/{nonce}");
        if seen.get(&key).is_some_and(|until| *until > now) {
            return Err(Unfresh::Replayed);
        }
        seen.insert(key, now + 2 * CLOCK_WINDOW_MS);
        Ok(())
    }
}
