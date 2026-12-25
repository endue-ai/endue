//! A conversation is kept short once its turn is over (`Brain::settle`, ADR 1011). With every line of
//! the person's the model reads anew all that is kept, so a conversation has a window of its own,
//! however much more its model holds: past half of it the older part gives way, as it does before a
//! request that would not fit (`room`). The desk asks for it when nobody waits, on a thread of its own:
//! what the person says meanwhile goes on, and only the beginning the notes were written on is replaced.

use std::sync::TryLockError;

use desk_brain::TurnUsage;
use serde_json::Value;

use crate::LocalBrain;
use crate::ask::Took;
use crate::notes;
use crate::room::{GOAL_SHARE, NOTES_SHARE, Plan, When, plan, turns};
use crate::window::{bytes, total};

/// The window of a conversation, in tokens. Half of it is read in a few tenths of a second, and holds
/// some dozens of lines with what they came to.
const TALK: u64 = 64_000;
/// The same for one that works in a folder, where the next line goes on from what was just read and
/// changed there; and the most its notes are written from.
const WORK: u64 = 200_000;
/// It works in one while one of its last so many turns did.
const LATELY: usize = 3;
/// How often in a row its model may write no notes before the desk's own stand in.
const TRIES: usize = 3;

/// The window the conversation `stored` has of one of `window` tokens.
fn own_window(stored: &[Value], window: u64) -> u64 {
    let from = turns(stored).into_iter().rev().nth(LATELY - 1);
    let lately = &stored[from.unwrap_or(0)..];
    window.min(match lately.iter().any(notes::worked) {
        true => WORK,
        false => TALK,
    })
}

impl LocalBrain {
    /// Make the conversation of `session` shorter where it passed half of its window; what that took,
    /// when the model was asked for notes and answered. One conversation at a time, and once: what is
    /// still too long is so after the next turn too.
    pub(crate) fn settled(&self, session: &str) -> Option<TurnUsage> {
        let mut unwritten = match self.settling.try_lock() {
            Ok(unwritten) => unwritten,
            Err(TryLockError::Poisoned(unwritten)) => unwritten.into_inner(),
            Err(TryLockError::WouldBlock) => return None,
        };
        let holds = self.window();
        let (stored, shortened) = self
            .read(|state, _| {
                let stored = state.session(session)?;
                Ok((stored.messages.clone(), stored.shortened))
            })
            .ok()?;
        let window = own_window(&stored, holds);
        let mut took = Took::default();
        let (notes, gone, kept) = match plan(&stored, &[], 0, window, When::Over)? {
            Plan::Short(short) => (Vec::new(), 0, short),
            Plan::Notes { older, kept } => {
                let most = bytes(window, NOTES_SHARE);
                let written = self.notes(&older, holds.min(WORK), most, &mut took);
                *unwritten = if written.is_some() { 0 } else { *unwritten + 1 };
                // While it fits the model there is another try after the next turn.
                let fits = total(&stored) <= bytes(holds, GOAL_SHARE);
                let notes = match written {
                    Some(notes) => notes,
                    None if fits && *unwritten < TRIES => return took.usage(),
                    None if self.backend.reachable().is_err() => return took.usage(),
                    None => notes::listed(&older, most),
                };
                (notes.to_vec(), older.len(), kept)
            }
        };
        let _ = self.change(|state, _| {
            let session = state.session_mut(session)?;
            if session.messages == stored {
                session.shorten([notes, kept].concat());
            } else if gone > 0 && session.shortened == shortened {
                // The next turn began meanwhile, and only added to it.
                let rest = session.messages.split_off(gone);
                session.shorten([notes, rest].concat());
            }
            Ok(())
        });
        took.usage()
    }
}

#[cfg(test)]
#[path = "settle_tests.rs"]
mod tests;
