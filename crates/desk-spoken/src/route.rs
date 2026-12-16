//! Where a heard line goes: run as a command, typed as dictated text, answered to a question
//! that waits, or handed to Eris. The router keeps the listening mode and the learned phrases.

use crate::grammar::{self, Context, Parsed};
use crate::text::{normalize, same, squeeze};
use crate::unsure::{self, Choice, Pick, Question};
pub(crate) use crate::yes_no::{after_name, answer};
use crate::{Command, Lang, ListenOp, numbers};

/// How Eris listens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Every line is a command or goes to Eris.
    Command,
    /// Lines are text; only "end dictation", "stop" and "stop everything" are commands.
    Dictation,
    /// Only the wake word, "stop" and "stop everything" are heard.
    Resting,
    /// Only lines that begin with her name are heard, as during a call.
    Named,
}

/// The person's answer to a question that waits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answer {
    /// Go on.
    Yes,
    /// Do not.
    No,
    /// Go on, with this number. The caller checks it against the one on screen.
    Code(u32),
}

/// Where a heard line goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Route {
    /// Run it now, without a model.
    Run(Command),
    /// Hand these words to Eris.
    Eris(String),
    /// Type these dictated words.
    Text(String),
    /// The line almost says a command or a name: ask this question, with one or two choices,
    /// before anything acts (ADR 0696).
    Unsure(Question),
    /// The person picked `choice` for what was heard as `said`: remember it, then hear its line.
    Picked {
        /// What was heard.
        said: String,
        /// What the person meant.
        choice: Choice,
    },
    /// The person meant what was heard: remember `said` as theirs, and hand `line` to Eris.
    AsSaid {
        /// What was heard and meant.
        said: String,
        /// The line it was heard in.
        line: String,
    },
    /// The answer to the question that waits. It never reaches a model.
    Answer(Answer),
    /// The line is still being said.
    Wait,
    /// Nothing to do.
    Ignore,
}

/// A phrase the person named for a run of lines.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Learned {
    /// What the person says.
    pub phrase: String,
    /// The lines it stands for, each one a command of the grammar.
    pub steps: Vec<String>,
}

/// Why a phrase was not learned.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TeachError {
    /// The phrase is empty or already a command.
    Phrase,
    /// There are no steps, or more than sixteen.
    Steps,
    /// This step (from 0) is not a command of the grammar.
    Step(usize),
}

const MAX_STEPS: usize = 16;

/// Decides where each heard line goes.
#[derive(Debug, Clone)]
pub struct Router {
    lang: Lang,
    mode: Mode,
    asking: bool,
    picking: bool,
    /// The question that waits for the person's answer.
    question: Option<Question>,
    /// The partial line that already ran, and what it ran, until its final words come.
    committed: Option<(String, Command)>,
    learned: Vec<Learned>,
}

impl Router {
    /// A router that listens for commands in `lang`.
    pub fn new(lang: Lang) -> Self {
        Self {
            lang,
            mode: Mode::Command,
            asking: false,
            picking: false,
            question: None,
            committed: None,
            learned: Vec::new(),
        }
    }

    /// How it listens now.
    pub fn mode(&self) -> Mode {
        self.mode
    }

    /// Change how it listens: the caller does when a call starts or ends.
    pub fn set_mode(&mut self, mode: Mode) {
        self.mode = mode;
    }

    /// Say whether numbers are on screen to pick from. Without them a number alone is nothing
    /// to act on and is ignored; "number 12" still picks. Offering a choice turns it on.
    pub fn set_picking(&mut self, picking: bool) {
        self.picking = picking;
    }

    /// Say whether a question waits for the person's answer.
    pub fn set_asking(&mut self, asking: bool) {
        self.asking = asking;
    }

    /// Drop the question that waits, if any.
    pub fn drop_question(&mut self) {
        self.question = None;
    }

    /// The question that waits for the person's answer.
    pub fn question(&self) -> Option<&Question> {
        self.question.as_ref()
    }

    /// The learned phrases.
    pub fn learned(&self) -> &[Learned] {
        &self.learned
    }

    /// Learn `phrase` for `steps`; a phrase learned before is replaced.
    pub fn teach(
        &mut self,
        phrase: &str,
        steps: &[String],
        context: &Context,
    ) -> Result<(), TeachError> {
        let phrase = normalize(phrase);
        if phrase.is_empty() || grammar::parse(&phrase, self.lang, context) != Parsed::Unknown {
            return Err(TeachError::Phrase);
        }
        if steps.is_empty() || steps.len() > MAX_STEPS {
            return Err(TeachError::Steps);
        }
        expand(steps, self.lang, context).map_err(TeachError::Step)?;
        self.learned.retain(|known| !same(&known.phrase, &phrase));
        self.learned.push(Learned {
            phrase,
            steps: steps.to_vec(),
        });
        Ok(())
    }

    /// Forget a learned phrase; `false` when it was not known.
    pub fn forget(&mut self, phrase: &str) -> bool {
        let before = self.learned.len();
        let phrase = normalize(phrase);
        self.learned.retain(|known| !same(&known.phrase, &phrase));
        self.learned.len() != before
    }

    /// Route what was heard. `done` is false while the line is still being said: then only a
    /// command no longer line can change runs, and the final words of that line are ignored.
    /// A recogniser's partial words flicker, so the caller passes a partial only once it has
    /// stood unchanged for its hold time.
    pub fn hear(&mut self, text: &str, done: bool, context: &Context) -> Route {
        if !done {
            return self.hear_partial(text);
        }
        let line = normalize(text);
        // The final words of a line that already ran as a partial. A recogniser that starts
        // over never sends them, so another line is heard as itself. "Stop" that went on to
        // "stop everything" runs again as the longer command.
        if let Some((ran, command)) = self.committed.take()
            && squeeze(&line).starts_with(&ran)
        {
            let all = Parsed::Command(Command::StopAll);
            return if command == Command::Stop && grammar::parse(&line, self.lang, context) == all {
                self.run(Command::StopAll)
            } else {
                Route::Ignore
            };
        }
        if line.is_empty() {
            return Route::Ignore;
        }
        match self.mode {
            Mode::Resting => match grammar::parse(&line, self.lang, context) {
                Parsed::Command(
                    command @ (Command::Stop | Command::StopAll | Command::Listen(ListenOp::Wake)),
                ) => self.run(command),
                _ => Route::Ignore,
            },
            Mode::Dictation => match grammar::parse(&line, self.lang, context) {
                Parsed::Command(
                    command @ (Command::Stop | Command::StopAll | Command::Dictation(false)),
                ) => self.run(command),
                _ => Route::Text(text.trim().to_owned()),
            },
            Mode::Named => match after_name(text, self.lang) {
                Some(rest) if rest.is_empty() => Route::Ignore,
                Some(rest) => self.command(&rest, context),
                None => Route::Ignore,
            },
            Mode::Command => {
                if let Some(route) = self.answer_question(text, context) {
                    return route;
                }
                if self.asking
                    && let Some(answer) = answer(&line, self.lang)
                {
                    return Route::Answer(answer);
                }
                match after_name(text, self.lang) {
                    Some(rest) if !rest.is_empty() && !self.is_command(&line, context) => {
                        self.unknown(&rest, context)
                    }
                    _ => self.command(text, context),
                }
            }
        }
    }

    fn hear_partial(&mut self, text: &str) -> Route {
        let Some(command) = grammar::settled(text, self.lang) else {
            return Route::Wait;
        };
        // Go on and say again are hers, and what "go on" means waits for the halt (JV-02c).
        if matches!(command, Command::GoOn | Command::SayAgain) {
            return Route::Wait;
        }
        let stops = matches!(command, Command::Stop | Command::StopAll);
        let heard = match self.mode {
            Mode::Command => !self.asking || stops,
            Mode::Dictation | Mode::Resting => stops,
            // During a call "stop everything" needs her name, as every other line does.
            Mode::Named => command == Command::Stop,
        };
        if !heard {
            return Route::Wait;
        }
        self.committed = Some((squeeze(&normalize(text)), command.clone()));
        self.run(command)
    }

    /// The answer to the question that waits: a choice, "그건 X라고 해", or what was heard was
    /// meant; any other line drops the question and is heard as itself.
    fn answer_question(&mut self, text: &str, context: &Context) -> Option<Route> {
        let question = self.question.take()?;
        match unsure::pick(text, &question, self.lang) {
            Some(Pick::Choice(at)) => {
                return Some(Route::Picked {
                    said: question.said,
                    choice: question.choices[at].clone(),
                });
            }
            Some(Pick::AsSaid) => {
                return Some(Route::AsSaid {
                    said: question.said,
                    line: question.line,
                });
            }
            None => {}
        }
        if let Parsed::Command(Command::Meant(meant)) = grammar::parse(text, self.lang, context) {
            let line = unsure::replaced(&question.line, &question.said, &meant);
            return Some(Route::Picked {
                said: question.said,
                choice: Choice { label: meant, line },
            });
        }
        None
    }

    /// A line the grammar does not cover: one of the person's own phrases goes to Eris as said;
    /// a line that almost says a command or a name is asked about; the rest goes to Eris.
    fn unknown(&mut self, text: &str, context: &Context) -> Route {
        let line = normalize(text);
        if context
            .phrases
            .iter()
            .any(|phrase| same(&normalize(phrase), &line))
        {
            return Route::Eris(text.trim().to_owned());
        }
        match unsure::question(text, self.lang, context, &self.learned) {
            Some(question) => self.ask(question),
            None => Route::Eris(text.trim().to_owned()),
        }
    }

    fn ask(&mut self, question: Question) -> Route {
        self.question = Some(question.clone());
        Route::Unsure(question)
    }

    fn is_command(&self, line: &str, context: &Context) -> bool {
        matches!(grammar::parse(line, self.lang, context), Parsed::Command(_))
    }

    fn command(&mut self, text: &str, context: &Context) -> Route {
        let line = normalize(text);
        if let Some(known) = self.learned.iter().find(|known| same(&known.phrase, &line)) {
            return Route::Run(Command::Learned(known.phrase.clone(), known.steps.clone()));
        }
        match grammar::parse(&line, self.lang, context) {
            Parsed::Command(Command::Pick(_))
                if !self.picking && numbers::number(&line, self.lang).is_some() =>
            {
                Route::Ignore
            }
            // The word that was meant keeps the case it was said in ("Seed").
            Parsed::Command(Command::Meant(_)) => match grammar::parse(text, self.lang, context) {
                Parsed::Command(meant @ Command::Meant(_)) => self.run(meant),
                _ => Route::Ignore,
            },
            // Her answer goes on or is said again: a line for her (JV-02c).
            Parsed::Command(Command::GoOn | Command::SayAgain) => {
                Route::Eris(text.trim().to_owned())
            }
            Parsed::Command(command) => self.run(command),
            // A word the person keeps as said is no app's slip.
            Parsed::Choose(said, _) if unsure::known(&said, context) => {
                Route::Eris(text.trim().to_owned())
            }
            Parsed::Choose(said, apps) => {
                let names = apps.into_iter().map(|app| app.name).collect();
                self.ask(unsure::ask_about(&said, text, names))
            }
            Parsed::Unknown => self.unknown(text, context),
        }
    }

    fn run(&mut self, command: Command) -> Route {
        match command {
            Command::Dictation(on) => {
                self.mode = if on { Mode::Dictation } else { Mode::Command };
            }
            Command::Listen(ListenOp::Rest) => self.mode = Mode::Resting,
            Command::Listen(ListenOp::Wake) if self.mode == Mode::Resting => {
                self.mode = Mode::Command
            }
            _ => {}
        }
        Route::Run(command)
    }
}

/// The commands a learned phrase's steps stand for, or the first step (from 0) that is none.
pub fn expand(steps: &[String], lang: Lang, context: &Context) -> Result<Vec<Command>, usize> {
    steps
        .iter()
        .enumerate()
        .map(|(at, step)| match grammar::parse(step, lang, context) {
            Parsed::Command(command) => Ok(command),
            _ => Err(at),
        })
        .collect()
}
