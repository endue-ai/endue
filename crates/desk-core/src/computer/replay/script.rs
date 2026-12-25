//! The steps of an errand done by one of the desk's app scripts (ADR 0765), in its replay
//! (ADR 0960): a message found, written or sent in Mail leaves pictures of Mail's window as an act
//! there does, so what she did can be seen again. A verb with a phrase in `words.txt` is a step; a
//! read changes nothing in the window, so it has one picture, taken once it is answered. Nothing is
//! recorded outside a turn, where the app has no window on the screen, or where its text cannot be
//! read, for then nothing says what to hide.

use std::sync::Arc;
use std::time::Instant;

use desk_bridge::ErrorCode;
use desk_computer::Computer;
use desk_computer::apps::App;
use desk_computer::ax::{Budget, ElementRef};

use super::record::Pending;
use crate::agents::agent_of;
use crate::computer::act::Reach;
use crate::computer::runs::Ended;
use crate::computer::words::{find, say};
use crate::handler::{Core, error};

/// How far the look at whether the app's text can be read goes.
const READABLE: Budget = Budget::new(2, 20).bare();

/// A script's step on its way into its replay.
pub(crate) struct Step {
    computer: Arc<dyn Computer>,
    pending: Pending,
    said: String,
    app: App,
    since: Instant,
}

impl Core {
    /// Before the script command `id` runs in the app `bundle` for `agent` in the turn `turn`; its
    /// window is pictured first when the script `writes`, and what the acts before it left is looked
    /// at before it does (ADR 0979).
    pub(crate) fn script_begins(
        &self,
        turn: (&str, &str),
        verb: (&str, &str),
        writes: bool,
    ) -> Option<Step> {
        let step = self.script_step(turn, verb, writes);
        if writes {
            self.computer.after.goes(true);
        }
        let since = Instant::now();
        step.map(|step| Step { since, ..step })
    }

    fn script_step(
        &self,
        (turn, caller): (&str, &str),
        (id, bundle): (&str, &str),
        writes: bool,
    ) -> Option<Step> {
        let agent = agent_of(caller)?;
        let what = find(self.eris_language(), &format!("script.{id}"))?;
        if !self.replays_on() {
            return None;
        }
        let computer = self.computer.computer().ok()?;
        // Agents kept to one window: its pictures would be of that window, not of this app.
        if self.only(computer.as_ref()).ok()?.is_some() {
            return None;
        }
        let of_it = |app: &App| app.bundle_id.as_deref() == Some(bundle);
        let app = computer.apps().ok()?.into_iter().find(of_it)?;
        let pid = app.pid;
        let who = (turn, agent);
        let mut pending =
            self.replay_begins(computer.as_ref(), who, &Reach::Pid(pid), Some(pid))?;
        if !pending.of_a_window() {
            return None;
        }
        if writes {
            self.replay_pictures(computer.as_ref(), &mut pending);
        }
        let in_app = [("what", what), ("app", app.name.as_str())];
        Some(Step {
            said: say(self.eris_language(), "in", &in_app),
            computer,
            pending,
            app,
            since: Instant::now(),
        })
    }

    /// After it, `failed` saying why it did not work.
    pub(crate) fn script_ends(&self, step: Step, failed: Option<String>) {
        let ms = u64::try_from(step.since.elapsed().as_millis()).ok();
        let app = ElementRef::app(step.app.pid);
        if step.computer.tree(&app, READABLE).is_err() {
            return;
        }
        let failed = failed.map(|why| error(ErrorCode::Internal, why));
        let ended = Ended {
            ms,
            ..Ended::of(&step.said, &step.app.name)
        };
        let outcome = failed.as_ref().map_or(Ok(()), Err);
        let said = (step.said.as_str(), Some(step.app.name.as_str()));
        self.replay_after(step.pending, said, None, (&ended, outcome));
    }
}
