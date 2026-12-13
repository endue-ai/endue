//! Eris's questions on the phone (ADR 0646): the list the runtime published for the open pages
//! (`None` until it publishes one), and the phone lines that wait for the runtime's verdict. While
//! questions are published, a phone's line goes to the runtime first; taken, it answered one and
//! goes no further; not taken, or with no verdict in time, it goes to Eris as before.

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, Sender};

use desk_bridge::PhoneAsk;
use serde_json::{Value, json};

use crate::seal::random_text;
use crate::shared::{Shared, lock};

/// The runtime's verdict on a phone's line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Verdict {
    pub taken: bool,
    pub reply: Option<String>,
}

#[derive(Default)]
pub struct Questions {
    shown: Mutex<Option<Vec<PhoneAsk>>>,
    lines: Mutex<HashMap<String, Sender<Verdict>>>,
}

impl Questions {
    /// Publish `items` in place of the list before: the frame for the open pages.
    pub fn publish(&self, items: Vec<PhoneAsk>) -> Value {
        let frame = json!({ "type": "asks", "items": items });
        *lock(&self.shown) = Some(items);
        frame
    }

    /// The list for a page that opens: null until the runtime published one.
    pub fn shown(&self) -> Value {
        json!(*lock(&self.shown))
    }

    /// Whether questions wait, so a phone's line goes to the runtime first.
    pub fn waiting(&self) -> bool {
        lock(&self.shown)
            .as_ref()
            .is_some_and(|items| !items.is_empty())
    }

    /// A new line waiting for its verdict: its id, and where the verdict comes.
    fn offer(&self) -> (String, Receiver<Verdict>) {
        let (tell, verdict) = mpsc::channel();
        let id = random_text(9);
        lock(&self.lines).insert(id.clone(), tell);
        (id, verdict)
    }

    /// The runtime's verdict on `line_id`; false when no such line waits.
    pub fn verdict(&self, line_id: &str, verdict: Verdict) -> bool {
        let Some(tell) = lock(&self.lines).remove(line_id) else {
            return false;
        };
        tell.send(verdict).is_ok()
    }

    fn forget(&self, line_id: &str) {
        lock(&self.lines).remove(line_id);
    }
}

/// What `/api/say` answers for `text` from `device` at `now`: the runtime's reply when the line
/// answered a question, else the turn it began with Eris, or why it could not.
pub fn say(shared: &Shared, device: &str, text: &str, now: u64) -> Value {
    if shared.questions.waiting() {
        let (line_id, verdict) = shared.questions.offer();
        shared.desk.offer(device, &line_id, text);
        let heard = verdict.recv_timeout(shared.verdict_wait);
        shared.questions.forget(&line_id);
        if let Ok(Verdict { taken: true, reply }) = heard {
            shared.hub.answered(device, text, reply.as_deref());
            return json!({ "answered": true, "reply": reply, "now": now });
        }
    }
    match shared.desk.say(text) {
        Ok(turn) => {
            shared.hub.said(device, text, &turn);
            json!({ "turn": turn, "now": now })
        }
        Err(why) => json!({ "failed": why, "now": now }),
    }
}
