//! Answers too long for what a brain holds, kept whole (ADR 0893). The turn cuts one on a line (ADR
//! 0487), and `desk.work.output` reads on from there as in what a program printed, so that no command
//! runs again for the rest of its answer. The last few are kept, of all conversations together, each
//! for the one it was given in and for as long as the desk runs.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use desk_bridge::CommandInfo;
use desk_work::{Kept, Room};
use serde_json::{Map, Value};

use super::Seat;
use super::answer::{Args, Done};
use super::commands::{OUTPUT, is_work_command};
use super::said::{self, Show};
use crate::handler::Core;
use crate::sync::lock;

/// How many are kept; the oldest go.
const MOST: usize = 40;
/// How the id of one begins; a program's begins with `w-`.
const MARK: &str = "a-";

struct Answer {
    n: u64,
    conversation: String,
    kept: Kept,
    /// The last line that was shown.
    shown: AtomicUsize,
}

#[derive(Default)]
pub(super) struct Answers {
    came: AtomicU64,
    all: Mutex<VecDeque<Arc<Answer>>>,
}

/// The number of a kept answer's id.
fn number(id: &str) -> Option<u64> {
    id.trim().strip_prefix(MARK)?.parse().ok()
}

/// Whether `id` is that of a kept answer, not of a program.
pub(super) fn is_answer(id: &str) -> bool {
    number(id).is_some()
}

/// Whether a call of `info` with `args` reads on in a kept answer, which may be of any command.
pub(crate) fn reads_answer(info: &CommandInfo, args: Option<&Map<String, Value>>) -> bool {
    let id = args.and_then(|args| args.get("id")?.as_str());
    is_work_command(info) && info.id == OUTPUT && id.is_some_and(is_answer)
}

impl Answers {
    fn keep(&self, conversation: &str, text: &str) -> std::io::Result<Arc<Answer>> {
        let path = std::env::temp_dir().join(crate::unguessable::id("desk-answer", 0));
        let mut kept = Kept::new(&path)?;
        kept.add(text)?;
        let answer = Arc::new(Answer {
            n: self.came.fetch_add(1, Ordering::Relaxed) + 1,
            conversation: conversation.to_owned(),
            kept,
            shown: AtomicUsize::new(0),
        });
        let mut all = lock(&self.all);
        all.push_back(Arc::clone(&answer));
        let extra = all.len().saturating_sub(MOST);
        all.drain(..extra);
        Ok(answer)
    }

    /// Whether any answer of `conversation` is kept.
    pub(super) fn any(&self, conversation: &str) -> bool {
        let all = lock(&self.all);
        all.iter().any(|one| one.conversation == conversation)
    }

    fn find(&self, conversation: &str, id: &str) -> Result<Arc<Answer>, String> {
        let theirs =
            |one: &&Arc<Answer>| one.conversation == conversation && Some(one.n) == number(id);
        let found = lock(&self.all).iter().find(theirs).cloned();
        found.ok_or_else(|| {
            format!("{id} is not kept any more: ask again for what you need, less at a time")
        })
    }

    fn forget(&self, conversation: &str) {
        lock(&self.all).retain(|one| one.conversation != conversation);
    }
}

impl Seat {
    /// Conversations `ids` are gone, and the answers kept for them.
    pub(crate) fn forget_answers(&self, ids: &[String]) {
        for id in ids {
            self.answers.forget(id);
        }
    }
}

impl Answer {
    fn id(&self) -> String {
        format!("{MARK}{}", self.n)
    }

    /// Its lines from `from` on, or from the first one not shown yet, and how to read on after them.
    fn part(&self, from: Option<usize>, room: Room) -> Result<String, String> {
        let from = from.unwrap_or_else(|| self.shown.load(Ordering::Relaxed) + 1);
        let part = (self.kept.from(from, room))
            .map_err(|why| format!("{} cannot be read back: {why}", self.id()))?;
        let total = part.total;
        if part.to == 0 {
            return Err(format!(
                "{} has {total} lines: there is nothing from {from} on",
                self.id()
            ));
        }
        self.shown.fetch_max(part.to, Ordering::Relaxed);
        if part.to == total {
            return Ok(part.text);
        }
        let next = said::reads_on(&self.id(), part.to + 1);
        let text = part.text.strip_suffix('\n').unwrap_or(&part.text);
        let to = part.to;
        Ok(if from == 1 {
            format!(
                "{text}\n[line {to} of {total}, to keep the turn within the model's window. The \
                 answer is kept whole: read on with {next}, or give it find for the lines that \
                 match, and do not run the command again for the rest.]"
            )
        } else {
            format!("{text}\n[line {to} of {total}: read on with {next}]")
        })
    }
}

impl Core {
    /// `text`, an answer to a call of turn `turn` that is longer than `bytes`, cut within them and
    /// kept whole. None when it belongs to no conversation, whose later calls would read on in it.
    pub(crate) fn keep_long(&self, turn: &str, text: &str, bytes: usize) -> Option<String> {
        let conversation = self.conversation_of(turn)?;
        let offered = self.works(turn) || self.work.answers.any(&conversation);
        let answer = self.work.answers.keep(&conversation, text).ok()?;
        let lines = usize::MAX;
        let part = answer.part(Some(1), Room { lines, bytes }).ok()?;
        if !offered {
            // What reads on in it goes with this very answer.
            self.work.told_anew(turn);
        }
        Some(part)
    }

    /// `output` of a kept answer of turn `turn`'s conversation.
    pub(super) fn read_on(&self, turn: Option<&str>, args: &Args<'_>) -> Result<Done, String> {
        let conversation = turn.and_then(|turn| self.conversation_of(turn));
        let (Some(turn), Some(conversation)) = (turn, conversation) else {
            return Err("only a conversation with the person has answers kept".to_owned());
        };
        let id = args.text("id").unwrap_or_default();
        let answer = self.work.answers.find(&conversation, id)?;
        let room = said::room(self.work.holds(turn));
        let show = Show::asked(args);
        let text = match show.find {
            Some(find) => said::matching(&answer.kept, &answer.id(), find, show.from, room)?,
            None => answer.part(show.from, room)?,
        };
        Ok(Done::said(text, answer.id()))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const ROOM: Room = Room {
        lines: 10,
        bytes: 10_000,
    };

    fn rows(count: usize) -> String {
        (1..=count).map(|n| format!("줄 {n}\n")).collect()
    }

    #[test]
    fn a_call_reads_on_in_an_answer_by_the_id_it_names() {
        let reads = |command: &str, provider: &str, args: Option<Value>| {
            let info = json!({ "id": command, "provider": provider, "title": "t" });
            let args = args.map(|args| args.as_object().unwrap().clone());
            reads_answer(&serde_json::from_value(info).unwrap(), args.as_ref())
        };
        let work = super::super::commands::PROVIDER;
        assert!(reads(OUTPUT, work, Some(json!({ "id": "a-2" }))));
        for args in [
            None,
            Some(json!({})),
            Some(json!({ "id": "w-2" })),
            Some(json!({ "id": 2 })),
        ] {
            assert!(!reads(OUTPUT, work, args.clone()), "{args:?}");
        }
        let answer = Some(json!({ "id": "a-2" }));
        assert!(!reads("desk.work.stop", work, answer.clone()));
        assert!(!reads(OUTPUT, "endue.notes", answer));
    }

    #[test]
    fn an_answer_is_read_on_from_where_it_stopped_to_its_end() {
        let answers = Answers::default();
        let answer = answers.keep("c-1", &rows(25)).unwrap();
        assert!(is_answer(&answer.id()) && !is_answer("w-1") && !is_answer("a-x"));
        let first = answer.part(Some(1), ROOM).unwrap();
        assert!(first.starts_with("줄 1\n") && first.contains("줄 10\n[line 10 of 25"));
        assert!(
            first.contains(r#"desk_work_output {"id":"a-1","from":11}"#),
            "{first}"
        );
        let second = answer.part(None, ROOM).unwrap();
        assert!(second.starts_with("줄 11\n"), "{second}");
        assert!(second.ends_with(
            "[line 20 of 25: read on with desk_work_output {\"id\":\"a-1\",\"from\":21}]"
        ));
        let last = answer.part(None, ROOM).unwrap();
        assert_eq!(last, "줄 21\n줄 22\n줄 23\n줄 24\n줄 25\n");
        let none = answer.part(None, ROOM).unwrap_err();
        assert!(none.contains("has 25 lines"), "{none}");
        // Any part can be read again.
        assert!(answer.part(Some(3), ROOM).unwrap().starts_with("줄 3\n"));
    }

    #[test]
    fn the_last_few_are_kept_each_for_its_conversation() {
        let answers = Answers::default();
        let path = |answer: &Answer| answer.kept.path().to_path_buf();
        let first = path(&answers.keep("c-1", "one").unwrap());
        assert!(answers.find("c-1", " a-1 ").is_ok());
        assert!(
            answers.find("c-2", "a-1").is_err(),
            "another conversation's"
        );
        for _ in 0..MOST {
            answers.keep("c-2", "more").unwrap();
        }
        let gone = answers.find("c-1", "a-1").err().unwrap();
        assert!(gone.contains("not kept any more"), "{gone}");
        assert!(!answers.any("c-1") && !first.exists());

        let last = path(&answers.find("c-2", "a-41").unwrap());
        assert!(last.is_file());
        answers.forget("c-2");
        assert!(!answers.any("c-2") && !last.exists());
    }
}
