//! What waits for the person: an act kept until a spoken yes or the number on screen, and a
//! number said for a list, the grid or a control.

use desk_memory::learned::{Lesson, MemoryLessonKind};
use desk_spoken::{Answer, Command, Facts, Outcome, Tier, press_tier, tier};

use super::{Heard, Kept, Pending, Session};
use crate::act;
use crate::point;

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
            Kept::Press(element) => {
                let _acting = self.acting();
                let end = act::perform(&self.control, element);
                drop(_acting);
                self.end(&line, end, true)
            }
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

    /// A number was said: an app from the list offered, a cell of the grid, or a control.
    pub(super) fn pick(&self, heard: &str, number: u32) -> Heard {
        let at = number.saturating_sub(1) as usize;
        let choice = self.state().marks.choices.take();
        if let Some((said, apps)) = choice {
            let Some(app) = apps.get(at).cloned() else {
                self.state().marks.choices = Some((said, apps));
                return Heard::Shown(self.show(heard, &Outcome::NotFound(number.to_string())));
            };
            // Next time the word that was heard names this app.
            let word = Lesson::new(MemoryLessonKind::Word, said, app.name.clone());
            let _ = self.lessons.learn(word, "eris");
            let name = app.name.clone();
            return self.run_all(&name, &[Command::OpenApp(app)]);
        }
        if self.state().marks.grid.is_some() {
            let acting = self.acting();
            let (end, finished) =
                point::cell(&self.control, &*self.screen, &mut self.state(), number);
            drop(acting);
            return self.end(heard, end, finished);
        }
        let target = self
            .state()
            .marks
            .numbers
            .iter()
            .find(|(n, ..)| *n == number)
            .cloned();
        let Some((_, element, title)) = target else {
            return Heard::Shown(self.show(heard, &Outcome::NotFound(number.to_string())));
        };
        let said = if title.is_empty() {
            heard.to_owned()
        } else {
            title.clone()
        };
        match press_tier(&title).max(tier(&Command::Pick(number), Facts::default())) {
            Tier::Now => {
                let acting = self.acting();
                let end = act::perform(&self.control, element);
                drop(acting);
                self.end(&said, end, true)
            }
            needs => {
                self.screen.numbers(&[]);
                self.keep(&said, Kept::Press(element), needs)
            }
        }
    }
}
