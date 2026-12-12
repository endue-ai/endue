//! Where a heard line goes: run as a command, typed as dictated text, answered to a question
//! that waits, or handed to Eris. The router keeps the listening mode and the learned phrases.

use crate::grammar::{self, Context, Parsed};
use crate::text::{normalize, same, squeeze};
use crate::{AppRef, Command, Lang, ListenOp, numbers};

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
    /// No app has the name heard (`said`); show these to pick from by number.
    Choose {
        /// The word that was heard for the app.
        said: String,
        /// The closest apps.
        apps: Vec<AppRef>,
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
                if self.asking
                    && let Some(answer) = answer(&line, self.lang)
                {
                    return Route::Answer(answer);
                }
                match after_name(text, self.lang) {
                    Some(rest) if !rest.is_empty() && !self.is_command(&line, context) => {
                        Route::Eris(rest)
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
            // Her answer goes on or is said again: a line for her (JV-02c).
            Parsed::Command(Command::GoOn | Command::SayAgain) => {
                Route::Eris(text.trim().to_owned())
            }
            Parsed::Command(command) => self.run(command),
            Parsed::Choose(said, apps) => {
                self.picking = true;
                Route::Choose { said, apps }
            }
            Parsed::Unknown => Route::Eris(text.trim().to_owned()),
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

/// What follows her name at the start of a line, as it was said; `None` when the line does not
/// begin with it. Every language hears the Latin "Eris" too, as a recogniser may write it.
fn after_name(text: &str, lang: Lang) -> Option<String> {
    let names: &[&str] = match lang {
        Lang::Ko => &["에리스야", "에리스"],
        Lang::En => &["hey eris"],
        Lang::Ja => &["エリス"],
        Lang::Zh => &["艾瑞斯", "厄里斯"],
        Lang::Fr => &["éris"],
        Lang::De => &["hey eris", "hallo eris"],
    };
    let text = text.trim_start();
    let lower = text.to_lowercase();
    let name = names
        .iter()
        .chain(&["eris"])
        .find(|name| lower.starts_with(**name))?;
    let rest = text.get(name.len()..)?;
    // Japanese and Chinese set no space after her name.
    let apart = lang.unspaced() && !name.is_ascii()
        || rest.chars().next().is_none_or(|c| !c.is_alphanumeric());
    apart.then(|| {
        rest.trim_start_matches(|c: char| !c.is_alphanumeric())
            .trim_end()
            .to_owned()
    })
}

fn answer(line: &str, lang: Lang) -> Option<Answer> {
    let (yes, no): (&[&str], &[&str]) = match lang {
        Lang::Ko => (
            &["응", "네", "어", "그래", "좋아", "해 줘"],
            &["아니", "아니야", "취소", "하지 마"],
        ),
        Lang::En => (
            &["yes", "yeah", "ok", "okay", "sure", "do it"],
            &["no", "nope", "cancel", "don't"],
        ),
        Lang::Ja => (
            &["はい", "うん", "いいよ", "お願い", "オッケー", "ok"],
            &["いいえ", "いや", "ううん", "キャンセル", "だめ"],
        ),
        Lang::Zh => (
            &["是", "是的", "好", "好的", "可以", "行", "确定"],
            &["不", "不要", "不用", "取消", "算了"],
        ),
        Lang::Fr => (
            &["oui", "ouais", "d'accord", "ok", "vas-y"],
            &["non", "annuler", "annule", "laisse tomber"],
        ),
        Lang::De => (
            &["ja", "jawohl", "okay", "ok", "klar", "mach das"],
            &["nein", "nö", "abbrechen", "lass das"],
        ),
    };
    if yes.iter().any(|word| same(&normalize(word), line)) {
        return Some(Answer::Yes);
    }
    if no.iter().any(|word| same(&normalize(word), line)) {
        return Some(Answer::No);
    }
    // "send forty seven": the number is the line's last words, as many as still say a number.
    // Japanese and Chinese run the words together ("送信四十七"): there, its last characters.
    let words: Vec<&str> = line.split(' ').collect();
    let code = (0..words.len()).find_map(|from| numbers::number(&words[from..].join(" "), lang));
    let unspaced = || {
        let ends = line.char_indices().map(|(at, _)| &line[at..]);
        ends.into_iter().find_map(|end| numbers::number(end, lang))
    };
    code.or_else(|| lang.unspaced().then(unspaced).flatten())
        .map(Answer::Code)
}
