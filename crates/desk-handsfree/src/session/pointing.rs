//! Lines that point (ADR 0900): a number, a name or the pointer's own place, pressed, clicked twice
//! or with the right button, or dragged to another. What an act reaches is read before it runs: one
//! that sends, pays or destroys is kept for the person's answer, however it was pointed at, and
//! is made only while that is still there.

use desk_spoken::{Click, Command, Facts, Outcome, Spot, Tier, called, number, tier};

use super::{Heard, Kept, Session};
use crate::act::{self, End};
use crate::mouse::{Act, about};
use crate::point::{self, Target};

/// What a line that points comes to.
enum Aimed {
    /// An act, ready to run.
    Act(Box<Act>),
    /// Nothing yet: the next number says where, and what is on screen stays.
    Waits,
}

/// Whether a command points.
pub(super) fn points(command: &Command) -> bool {
    matches!(
        command,
        Command::Pick(_)
            | Command::Press(_)
            | Command::Click(..)
            | Command::Drag(..)
            | Command::Grab(_)
            | Command::Drop(_)
    )
}

impl Session {
    pub(super) fn point(&self, heard: &str, command: Command) -> Heard {
        let command = self.on_marks(command);
        let act = match self.aim(&command) {
            Ok(Aimed::Act(act)) => act,
            Ok(Aimed::Waits) => return Heard::Shown(self.show(heard, &Outcome::Done)),
            // Nothing is called just that: Eris finds what is meant (ADR 0977).
            Err(End::NotFound(_)) if matches!(command, Command::Press(_)) => {
                return self.end(heard, End::Eris, false);
            }
            // What is on screen stays: another number may be said.
            Err(end) => return self.end(heard, end, false),
        };
        let reach = act.reach(&self.control);
        let picked = matches!(command, Command::Pick(_));
        let said = about(heard, reach.name.as_deref(), picked);
        if reach.tier == Tier::Now {
            let acting = self.acting();
            let end = act.run(&self.control);
            drop(acting);
            return self.pointed(&said, end, command);
        }
        self.screen.numbers(&[]);
        let kept = Kept::Pointer {
            act,
            name: reach.name,
            command,
        };
        self.keep(&said, kept, reach.tier)
    }

    /// The person said yes to `act`, which reached `name` when it was asked about: another
    /// control may stand there by now.
    pub(super) fn point_as_asked(
        &self,
        said: &str,
        act: &Act,
        name: Option<String>,
        command: Command,
    ) -> Heard {
        let acting = self.acting();
        let end = if act.reach(&self.control).name == name {
            act.run(&self.control)
        } else {
            End::NotFound(name.unwrap_or_default())
        };
        drop(acting);
        self.pointed(said, end, command)
    }

    /// A step of a phrase the person taught, which was allowed as a whole: one that turns out to
    /// reach what asks for more than the phrase did does not run.
    pub(super) fn step(&self, command: &Command) -> End {
        let act = match self.aim(command) {
            Ok(Aimed::Act(act)) => act,
            Ok(Aimed::Waits) => return End::Done,
            Err(end) => return end,
        };
        if act.reach(&self.control).tier > tier(command, Facts::default()) {
            return End::Failed("it has to be said by itself".to_owned());
        }
        let end = act.run(&self.control);
        self.forget_marks();
        end
    }

    /// While numbers are on screen "7 눌러" is the number, not a control called "7".
    fn on_marks(&self, command: Command) -> Command {
        match &command {
            Command::Press(name) if self.state().marks.on_screen() => {
                number(name, self.lang).map_or(command, Command::Pick)
            }
            _ => command,
        }
    }

    fn aim(&self, command: &Command) -> Result<Aimed, End> {
        let act = match command {
            Command::Pick(number) => return self.pick(*number),
            Command::Grab(number) => return self.grab(*number),
            Command::Press(name) => Act::Click(Click::Once, self.named(name, false)?),
            Command::Click(kind, Spot::Named(name)) => Act::Click(*kind, self.named(name, true)?),
            Command::Click(kind, Spot::Number(number)) => Act::Click(*kind, self.at(*number)?),
            Command::Click(kind, Spot::Here) => {
                let marks = &mut self.state().marks;
                if marks.on_screen() {
                    marks.click = Some(*kind);
                    return Ok(Aimed::Waits);
                }
                let at = self.control.computer().pointer_position()?;
                Act::Click(*kind, Target::Place(at))
            }
            Command::Drag(from, to) => Act::Drag(self.at(*from)?, self.at(*to)?),
            Command::Drop(number) => {
                let held = self.state().marks.held.clone();
                let held = held.ok_or_else(|| End::Failed("nothing is held".to_owned()))?;
                Act::Drag(held, self.at(*number)?)
            }
            _ => return Ok(Aimed::Waits),
        };
        Ok(Aimed::Act(Box::new(act)))
    }

    fn at(&self, number: u32) -> Result<Target, End> {
        let target = self.state().marks.at(number);
        target.ok_or_else(|| End::NotFound(number.to_string()))
    }

    /// A number alone: the cells inside that one while the grid is still wide, else the act it is
    /// for: the drop of what is held, the click that was said before it, or a press.
    fn pick(&self, number: u32) -> Result<Aimed, End> {
        let cells = self.state().marks.narrow(number);
        if let Some(cells) = cells {
            self.screen.numbers(&cells);
            return Ok(Aimed::Waits);
        }
        let target = self.at(number)?;
        let marks = &self.state().marks;
        Ok(Aimed::Act(Box::new(match &marks.held {
            Some(held) => Act::Drag(held.clone(), target),
            None => Act::Click(marks.click.unwrap_or(Click::Once), target),
        })))
    }

    /// Take hold of what `number` stands on. Where it goes may be anywhere, so a narrowed grid is
    /// laid again.
    fn grab(&self, number: u32) -> Result<Aimed, End> {
        let held = self.at(number)?;
        let state = &mut self.state();
        state.marks.held = Some(held);
        if state.marks.is_grid() {
            match point::grid(&self.control, &*self.screen, state) {
                End::Done => {}
                end => return Err(end),
            }
        }
        Ok(Aimed::Waits)
    }

    /// The control called `name`, as said or without the words around it ("저장 버튼"). `any` takes
    /// what is clicked and not pressed, such as a file in a list.
    fn named(&self, name: &str, any: bool) -> Result<Target, End> {
        for called in called(name, self.lang) {
            match act::named(&self.control, &called, None, any) {
                Ok((element, title)) => return Ok(Target::Control(element, title)),
                Err(End::NotFound(_)) => {}
                Err(end) => return Err(end),
            }
        }
        Err(End::NotFound(name.to_owned()))
    }

    /// An act of the pointer ended. "Once more" makes it again, but for one on a number: the
    /// numbers go away with it.
    fn pointed(&self, said: &str, end: End, command: Command) -> Heard {
        let end = match end {
            End::NotFound(what) if what.trim().is_empty() => End::NotFound(said.to_owned()),
            end => end,
        };
        let again = matches!(
            command,
            Command::Press(_) | Command::Click(_, Spot::Here | Spot::Named(_))
        );
        if end == End::Done && again {
            self.state().last = Some(command);
        }
        self.end(said, end, true)
    }
}
