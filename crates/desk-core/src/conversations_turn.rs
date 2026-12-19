//! Recording a `brain.say` turn in its conversation (ADR 0506): the person's line when it is said,
//! then, from the turn's `brain.turn` events on a thread of its own, each step (the command, its
//! title and whether it worked) and the answer or the error, and the brain session it went on in.
//! Every brain is recorded the same way, because only the events are read.

use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;

use desk_bridge::{
    BrainConversationLine, BrainConversationLineKind as Kind, BrainName, BrainTurnKind, BridgeEvent,
};

use crate::conversation::Conversation;
use crate::conversations::Conversations;
use desk_index::ItemIndex;

/// What a turn's recorder needs, none of it behind the core.
pub(crate) struct Recorder {
    pub store: Arc<Mutex<Conversations>>,
    pub index: Option<Arc<dyn ItemIndex>>,
    pub conversation: Arc<Conversation>,
    pub brain: Option<BrainName>,
    /// Days to keep conversations; 0 keeps them until deleted.
    pub keep_days: u64,
}

/// The seconds since the epoch now.
pub(crate) fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

pub(crate) fn line(kind: Kind, turn: &str) -> BrainConversationLine {
    BrainConversationLine {
        at: crate::time::rfc3339_now(),
        kind,
        text: None,
        command: None,
        title: None,
        ok: None,
        attachments: None,
        brain: None,
        turn_id: Some(turn.to_owned()),
        cut: None,
    }
}

pub(crate) fn lock(store: &Mutex<Conversations>) -> MutexGuard<'_, Conversations> {
    store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Recorder {
    /// Keep the person's `text`, with the names of what they `attached`, in the current conversation,
    /// and hear turn `turn` out on a thread of its own from `events`, subscribed before it started.
    pub(crate) fn said(
        self,
        turn: &str,
        text: &str,
        attached: Vec<String>,
        events: Receiver<BridgeEvent>,
    ) {
        let id = {
            let mut store = lock(&self.store);
            let id = store.current_or_new(now());
            let mut person = line(Kind::Person, turn);
            person.text = Some(text.to_owned());
            person.attachments = (!attached.is_empty()).then_some(attached);
            store.append(&id, person, now());
            id
        };
        self.indexed(&id);
        let turn = turn.to_owned();
        let _ = thread::Builder::new()
            .name("desk-conversation".to_owned())
            .spawn(move || self.hear(&id, &turn, &events));
    }

    fn hear(&self, id: &str, turn: &str, events: &Receiver<BridgeEvent>) {
        let mut answer = String::new();
        while let Ok(event) = events.recv() {
            let BridgeEvent::BrainTurn(event) = event else {
                continue;
            };
            let data = event.data;
            if data.turn_id != turn {
                continue;
            }
            match data.kind {
                BrainTurnKind::Delta => answer.push_str(data.text.as_deref().unwrap_or_default()),
                BrainTurnKind::ToolResult => {
                    let Some(tool) = data.tool else { continue };
                    let mut step = line(Kind::Step, turn);
                    step.command = Some(tool.command);
                    step.title = tool.title;
                    step.ok = Some(tool.ok != Some(false));
                    lock(&self.store).append(id, step, now());
                }
                BrainTurnKind::Completed | BrainTurnKind::Error => {
                    let kind = if data.kind == BrainTurnKind::Error {
                        Kind::Error
                    } else {
                        Kind::Eris
                    };
                    let text = match kind {
                        Kind::Error => data.text.unwrap_or_default(),
                        _ => std::mem::take(&mut answer),
                    };
                    let mut said = line(kind, turn);
                    said.text = Some(text);
                    said.brain = self.brain;
                    // Never wait for the brain with the history locked. The desk needs that
                    // history to return from brain.say before it can answer an outstanding tool.
                    let session = self.conversation.recording_session();
                    let removed = {
                        let mut store = lock(&self.store);
                        store.append(id, said, now());
                        store.went_on_in(id, self.brain, session);
                        store.prune(self.keep_days, now())
                    };
                    self.unindexed(&removed);
                    self.indexed(id);
                    return;
                }
                _ => {}
            }
        }
    }

    fn indexed(&self, id: &str) {
        let Some(index) = &self.index else { return };
        let item = crate::core_conversations::item(&lock(&self.store), id);
        if let Some(item) = item {
            let _ = index.upsert(&[item]);
        }
    }

    fn unindexed(&self, ids: &[String]) {
        if let Some(index) = &self.index {
            crate::core_conversations::unindex(index.as_ref(), ids);
        }
    }
}
