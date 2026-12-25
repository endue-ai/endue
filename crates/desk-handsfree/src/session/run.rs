//! One command of the grammar as acts on the computer.

use desk_spoken::{Command, ListenOp, Resolution, examples, phrases};

use super::Session;
use crate::act::{self, End};
use crate::{ladder, point, system};

impl Session {
    pub(super) fn run(&self, command: &Command) -> End {
        let control = &self.control;
        match command {
            Command::OpenApp(app) => act::open(control, app),
            Command::SwitchApp(app) => act::switch(control, app),
            Command::QuitApp(app) => act::quit(control, app.as_ref()),
            Command::Window(op) => act::window(control, *op),
            Command::ShowNumbers => point::numbers(control, &*self.screen, &mut self.state()),
            Command::ShowGrid => point::grid(control, &*self.screen, &mut self.state()),
            // Said by itself, a line that points asks first (`pointing`); here it is a step.
            Command::Pick(_)
            | Command::Press(_)
            | Command::Click(..)
            | Command::Drag(..)
            | Command::Grab(_)
            | Command::Drop(_) => self.step(command),
            Command::Scroll(dir, amount) => act::scroll(control, *dir, *amount),
            Command::Keys(chord) => act::keys(control, chord),
            Command::Type(text) => act::text(control, text),
            Command::Fix(op) => {
                let typed = std::mem::take(&mut self.state().dictated);
                act::fix(control, *op, typed)
            }
            Command::Undo => act::keys(control, "cmd+z"),
            Command::System(op) => system::run(&*self.system, *op),
            Command::Listen(ListenOp::WhatCanISay) => {
                let said = phrases(self.lang).into_iter();
                let said = said.chain(examples(self.lang).iter().copied());
                let items: Vec<String> = said.map(str::to_owned).collect();
                self.screen.list(&items);
                End::Done
            }
            Command::Dictation(_) | Command::Listen(_) => End::Done,
            Command::Verb(verb, said) => {
                match self.connectors.resolve(self.front().as_deref(), verb) {
                    Resolution::Ladder(found) => ladder::run(
                        control,
                        &*self.lessons,
                        self.front().as_deref(),
                        verb,
                        found,
                        said.as_deref(),
                    ),
                    Resolution::Eris => End::Eris,
                }
            }
            // Routed before a command reaches here.
            Command::Stop
            | Command::StopAll
            | Command::ResumeAll
            | Command::Cancel
            | Command::More
            | Command::Learned(..)
            | Command::Meant(_) => End::Done,
            // Hers: a learned phrase that names one hands the line to her.
            Command::GoOn | Command::SayAgain => End::Eris,
        }
    }
}
