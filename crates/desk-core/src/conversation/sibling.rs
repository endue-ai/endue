//! A conversation beside the desk's, for a routine (ADR 0500): the same brain, bus, tools and turn
//! numbers, its own session, so a routine's lines never enter the person's thread with Eris.

use std::path::PathBuf;
use std::sync::Arc;
use std::thread;

use desk_bridge::BrainTurnKind;

use super::{Conversation, FAILED_LINE, Sink, Weak};
use crate::desk_context::Line;

impl Conversation {
    /// The connection this brain is, when the person added it (ADR 0712); a sibling keeps it.
    pub(crate) fn connection(&self) -> Option<&str> {
        self.options.connection.as_deref()
    }

    /// A conversation on this one's brain whose session lives in `state_file` (in memory without).
    pub(crate) fn sibling(&self, state_file: Option<PathBuf>) -> Arc<Self> {
        let mut options = self.options.clone();
        options.state_file = state_file;
        let turns = Arc::clone(&self.turns);
        let asks = Arc::clone(&self.asks);
        let sibling = Self::counted(
            self.brain.clone(),
            self.events.clone(),
            options,
            turns,
            asks,
        );
        if let Some(tools) = self.tools.get() {
            sibling.route(Weak::clone(tools));
        }
        sibling
    }

    /// Start a turn on `text` that is no person's line, as brain.say does; `before` hears its id
    /// before the brain can ask for a tool.
    pub(crate) fn say_first(self: &Arc<Self>, text: &str, before: impl FnOnce(&str)) -> String {
        let turn = format!(
            "t{}",
            self.turns
                .fetch_add(1, std::sync::atomic::Ordering::Relaxed)
                + 1
        );
        before(&turn);
        let (this, id, text) = (Arc::clone(self), turn.clone(), text.to_owned());
        let spawned = thread::Builder::new()
            .name("desk-routine-turn".to_owned())
            .spawn(move || {
                crate::official_tools::person_turn(false, None);
                let line = Line {
                    text: &text,
                    primer: None,
                    going: None,
                    desk: None,
                    language: None,
                    attached: &[],
                    spoken: false,
                };
                this.run(&id, line, None, None);
                if let Some(tools) = this.tools.get().and_then(Weak::upgrade) {
                    tools.ended(&id);
                }
            });
        if spawned.is_err() {
            Sink::new(&self.events, &turn).publish(BrainTurnKind::Error, Some(FAILED_LINE));
        }
        turn
    }
}
