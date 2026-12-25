//! What waits for the person: an act kept until a spoken yes or the number on screen.

use desk_spoken::{Answer, Outcome, Tier};

use super::{Heard, Kept, Pending, Session};

impl Session {
    pub(super) fn answer(&self, heard: &str, answer: Answer) -> Heard {
        let Some(pending) = self.state().pending.take() else {
            return Heard::Quiet;
        };
        let go = match (answer, pending.code) {
            (Answer::No, _) => {
                self.forget_marks();
                return Heard::Shown(self.show(heard, &Outcome::Done));
            }
            (Answer::Yes, None) => true,
            (Answer::Code(said), Some(code)) => said == code,
            _ => false,
        };
        if !go {
            // Not the answer this act waits for: it goes on waiting, with the same number.
            let outcome = pending.code.map_or(Outcome::AskedYes, Outcome::AskedCode);
            let shown = self.show(&pending.heard, &outcome);
            self.state().pending = Some(pending);
            return Heard::Shown(shown);
        }
        self.state().router.set_asking(false);
        let line = pending.heard.clone();
        match pending.what {
            Kept::Commands(commands) => self.run_all(&line, &commands),
            Kept::Pointer { act, name, command } => self.point_as_asked(&line, &act, name, command),
        }
    }

    pub(super) fn keep(&self, heard: &str, what: Kept, tier: Tier) -> Heard {
        let code = (tier == Tier::Code).then(|| (self.code)());
        let outcome = code.map_or(Outcome::AskedYes, Outcome::AskedCode);
        let mut state = self.state();
        state.pending = Some(Pending {
            heard: heard.to_owned(),
            what,
            code,
        });
        state.router.set_asking(true);
        drop(state);
        Heard::Shown(self.show(heard, &outcome))
    }
}
