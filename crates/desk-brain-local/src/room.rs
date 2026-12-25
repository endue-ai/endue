//! Room in the model's window for a turn to go on (ADR 0487, ADR 0893). Before a request that would
//! pass what may be sent the kept conversation is made shorter, for good: what is sent again and
//! again stays the same from one request to the next. First the older tool results go as digests,
//! which costs nothing. When that is not enough the model writes notes, and they stand in for all
//! that comes before the last quarter of the window; the person's line of the turn always stays, word
//! for word. Once a turn is over the same is done past half of a window of the conversation's own
//! (`settle`, ADR 1011).

use serde_json::Value;

use crate::LocalBrain;
use crate::ask::Took;
use crate::desk_words::again;
use crate::model::Piece;
use crate::notes;
use crate::window::{SEND_SHARE, bytes, digest, total, weight};

/// What is left after making room is half of the window at most, and what stays as it was a quarter.
pub const GOAL_SHARE: (u64, u64) = (1, 2);
const RECENT_SHARE: (u64, u64) = (1, 4);
/// The notes take at most an eighth of it.
pub const NOTES_SHARE: (u64, u64) = (1, 8);

/// When there is to be more room.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum When {
    /// Before a request, when it would not fit.
    Full,
    /// The model refused the request as too long.
    Refused,
    /// The turn is over: nobody waits, so the next one begins with room (`settle`).
    Over,
}

/// What becomes of a kept conversation.
#[derive(Debug, PartialEq)]
pub enum Plan {
    /// It goes on as this.
    Short(Vec<Value>),
    /// Notes stand in for `older`, and `kept` follows them.
    Notes { older: Vec<Value>, kept: Vec<Value> },
}

/// How `stored` gets shorter so that it fits `window` with `next`, what the turn adds to it, and
/// `beside`, the bytes that go with them. None when it fits, or when nothing in it can go.
pub fn plan(
    stored: &[Value],
    next: &[Value],
    beside: usize,
    window: u64,
    when: When,
) -> Option<Plan> {
    let size = |stored: &[Value]| total(stored) + total(next) + beside;
    let goal = bytes(window, GOAL_SHARE);
    let most = match when {
        When::Full => bytes(window, SEND_SHARE),
        When::Refused => 0,
        When::Over => goal,
    };
    if size(stored) <= most {
        return None;
    }
    let recent = bytes(window, RECENT_SHARE).saturating_sub(total(next));
    let short = shortened(stored, recent);
    let shorter = short.as_deref().unwrap_or(stored);
    if size(shorter) > goal {
        let (older, kept) = parted((stored, shorter), next, recent, when);
        // Where little fits, notes are not written anew at every step.
        let enough = when == When::Refused || total(&older) > bytes(window, NOTES_SHARE);
        if enough && notes::worth(&older) {
            return Some(Plan::Notes { older, kept });
        }
    }
    short.map(Plan::Short)
}

/// `stored` with the tool results older than its last `recent` bytes as digests; none when there is
/// nothing to shorten.
fn shortened(stored: &[Value], recent: usize) -> Option<Vec<Value>> {
    let from = since(stored, recent);
    let mut short = stored.to_vec();
    let mut any = false;
    for (at, message) in short.iter_mut().enumerate().take(from) {
        if let Some(result) = digest(stored, at) {
            *message = result;
            any = true;
        }
    }
    any.then_some(short)
}

/// Where the last `recent` bytes of `stored` begin.
fn since(stored: &[Value], recent: usize) -> usize {
    let mut left = recent;
    let mut from = stored.len();
    while from > 0 && weight(&stored[from - 1]) <= left {
        left -= weight(&stored[from - 1]);
        from -= 1;
    }
    from
}

fn is_line(message: &Value) -> bool {
    message["role"] == "user" && !notes::are_notes(message)
}

/// Where the turns of `stored` begin.
pub fn turns(stored: &[Value]) -> Vec<usize> {
    let lines = (0..stored.len()).filter(|at| is_line(&stored[*at]));
    lines.filter(|at| !again(stored, *at)).collect()
}

/// `stored` as what notes stand in for and what follows them, that with its older results as in
/// `shorter`. What follows begins with a line of the person's: an earlier turn's when the last
/// `recent` bytes hold whole turns, else this turn's own, with those of its calls that fit after it. A
/// turn that is over is not parted, however long it is.
fn parted(
    (stored, shorter): (&[Value], &[Value]),
    next: &[Value],
    recent: usize,
    when: When,
) -> (Vec<Value>, Vec<Value>) {
    let from = since(stored, recent);
    let turns = turns(stored);
    // This turn's line is the last one, unless the turn is only now beginning.
    let line = match when {
        _ if next.iter().any(is_line) => None,
        When::Over => turns.last().copied(),
        When::Full | When::Refused => stored.iter().rposition(is_line),
    };
    let line = line.unwrap_or(stored.len());
    if from <= line || when == When::Over {
        let whole = turns.into_iter().find(|at| (from..line).contains(at));
        let at = whole.unwrap_or(line);
        return (stored[..at].to_vec(), shorter[at..].to_vec());
    }
    // Never between calls and their results: an answer of hers begins what follows the line.
    let answer = (from..stored.len()).find(|at| stored[*at]["role"] == "assistant");
    let at = answer.unwrap_or(stored.len());
    let kept = [&stored[line..=line], &stored[at..]].concat();
    // The line stays: with nothing after it to tell of, only what came before it is.
    let older = if at > line + 1 { at } else { line };
    (stored[..older].to_vec(), kept)
}

impl LocalBrain {
    /// Make the kept conversation of session `session` shorter where `next` and `beside` do not fit
    /// with it, and add what that took to `took`. A model that cannot be reached leaves it as it was:
    /// what is asked next says so.
    pub(crate) fn make_room(
        &self,
        session: &str,
        next: &[Value],
        beside: usize,
        when: When,
        took: &mut Took,
    ) {
        let window = self.window();
        let stored = self.read(|state, _| Ok(state.session(session)?.messages.clone()));
        let Ok(stored) = stored else { return };
        let shorter = match plan(&stored, next, beside, window, when) {
            Some(Plan::Short(short)) => short,
            Some(Plan::Notes { older, kept }) => {
                let most = bytes(window, NOTES_SHARE);
                let notes = match self.notes(&older, window, most, took) {
                    Some(notes) => notes,
                    None if self.backend.reachable().is_err() => return,
                    None => notes::listed(&older, most),
                };
                notes.into_iter().chain(kept).collect()
            }
            None => return,
        };
        let _ = self.change(|state, _| {
            let session = state.session_mut(session)?;
            // It was made shorter meanwhile: this is no longer what it says.
            if session.messages == stored {
                session.shorten(shorter);
            }
            Ok(())
        });
    }

    /// The notes the model writes on `older`, within `most` bytes, with what they took added to `took`;
    /// none when it writes none. It reads `older` in half of `window`.
    pub(crate) fn notes(
        &self,
        older: &[Value],
        window: u64,
        most: usize,
        took: &mut Took,
    ) -> Option<[Value; 2]> {
        let request = notes::request(older, bytes(window, GOAL_SHARE));
        let answer = self
            .backend
            .chat(&[], false, &request, &mut |_: Piece<'_>| {})
            .ok()?;
        took.answered(total(&request), &answer);
        let wrote = answer.calls.is_empty() && !answer.text.trim().is_empty();
        wrote.then(|| notes::written(&answer.text, most))
    }
}

#[cfg(test)]
#[path = "room_tests.rs"]
mod tests;
