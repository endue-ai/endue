//! A turn the desk stopped in the middle of (ADR 0507): when the conversations open, the current
//! conversation's last turn that has the person's line, and maybe steps, but no answer is ended
//! with an error line marked `cut`, naming what it had done. It is never run again; the runtime has
//! Eris say it once.

use desk_bridge::BrainConversationLineKind as Kind;

use crate::conversations::Conversations;
use crate::conversations_turn::{line, now};

impl Conversations {
    /// End the current conversation's cut turn, if it has one.
    pub(crate) fn end_cut_turn(&mut self) {
        let Some(id) = self.current().map(str::to_owned) else {
            return;
        };
        let Some(lines) = self.lines(&id) else { return };
        let Some(last) = lines.last() else { return };
        if !matches!(last.kind, Kind::Person | Kind::Step) {
            return;
        }
        let turn = last.turn_id.clone().unwrap_or_default();
        let done: Vec<String> = (lines.iter())
            .filter(|l| l.kind == Kind::Step && l.turn_id.as_deref() == Some(turn.as_str()))
            .filter(|l| l.ok != Some(false))
            .filter_map(|l| l.title.clone().or_else(|| l.command.clone()))
            .collect();
        let done = if done.is_empty() {
            "nothing yet".to_owned()
        } else {
            done.join(", ")
        };
        let mut cut = line(Kind::Error, &turn);
        cut.text = Some(format!(
            "This turn was cut short when endue stopped. Done: {done}. Not done: the rest, and the answer."
        ));
        cut.cut = Some(desk_bridge::True);
        self.append(&id, cut, now());
    }
}
