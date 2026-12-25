//! The hands-free session: every heard line comes in through [`Session::hear`], which routes it
//! (desk-spoken), asks the tier, acts on the computer (desk-computer) or keeps the act until the
//! person answers, learns from what happened (desk-memory), and says what to show. A line that
//! almost says a command or a name is asked back first, and what the person picks is kept for
//! that wording (`unsure`, ADR 0696).

use std::sync::{Arc, Mutex, MutexGuard};

use desk_computer::Control;
use desk_memory::learned::{Lesson, Lessons, MemoryLessonKind};
use desk_spoken::{
    App, Command, Connectors, Context, Facts, Lang, Outcome, Resolution, Route, Router, Shown,
    Tier, expand, shown, tier_all,
};

use crate::act::{self, End};
use crate::mouse::Act;
use crate::point::Marks;
use crate::screen::Screen;
use desk_sys::system::System;

mod ask;
mod halt;
mod pointing;
mod run;
mod unsure;

pub use halt::Everything;

/// What the caller does after a heard line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Heard {
    /// Nothing: the line is still being said, was typed as dictation, or was not for Eris.
    Quiet,
    /// The line was handled; this is what the person sees.
    Shown(Shown),
    /// Run a turn of Eris with these words.
    Eris { text: String, shown: Shown },
    /// A question back: show it, say it aloud, and hear the answer (ADR 0696).
    Ask(Shown),
}

/// An act that waits for the person's answer.
struct Pending {
    heard: String,
    what: Kept,
    code: Option<u32>,
}

enum Kept {
    Commands(Vec<Command>),
    /// An act of the pointer, what it reached when it was asked about, and the command it is.
    Pointer {
        act: Box<Act>,
        name: Option<String>,
        command: Command,
    },
}

pub(crate) struct State {
    pub router: Router,
    apps: Vec<App>,
    pending: Option<Pending>,
    pub marks: Marks,
    last: Option<Command>,
    dictated: usize,
    heard: String,
    /// The final line before `heard`, for "그건 X라고 해".
    previous: String,
    /// The person's names and phrases, set by the caller (ADR 0696).
    names: Vec<String>,
    phrases: Vec<String>,
}

/// One person's hands-free use of this computer.
pub struct Session {
    lang: Lang,
    control: Arc<Control>,
    connectors: Connectors,
    lessons: Arc<dyn Lessons>,
    system: Arc<dyn System>,
    screen: Arc<dyn Screen>,
    code: Box<dyn Fn() -> u32 + Send + Sync>,
    state: Mutex<State>,
    /// One act at a time; "stop" does not wait for it.
    acting: Mutex<()>,
    /// Whether "stop" was heard since the caller last asked.
    stopped: std::sync::atomic::AtomicBool,
    /// "Stop everything" or "resume" heard since the caller last asked.
    everything: Mutex<Option<Everything>>,
    /// Everything is halted: "계속해" resumes it all instead of going to her (JV-02c).
    halted: std::sync::atomic::AtomicBool,
}

impl Session {
    /// A session over `control`, whose guard and stop flag are the caller's. Learned phrases
    /// are read from `lessons` now; a phrase that no longer parses is left out.
    pub fn new(
        lang: Lang,
        control: Arc<Control>,
        connectors: Connectors,
        lessons: Arc<dyn Lessons>,
        system: Arc<dyn System>,
        screen: Arc<dyn Screen>,
    ) -> Self {
        let mut router = Router::new(lang);
        let context = Context {
            apps: connectors.apps(),
            ..Context::default()
        };
        for lesson in lessons
            .lessons(Some(MemoryLessonKind::Phrase))
            .unwrap_or_default()
        {
            let _ = router.teach(
                &lesson.key,
                lesson.steps.as_deref().unwrap_or_default(),
                &context,
            );
        }
        Self {
            lang,
            control,
            connectors,
            lessons,
            system,
            screen,
            code: Box::new(random_code),
            state: Mutex::new(State {
                router,
                apps: Vec::new(),
                pending: None,
                marks: Marks::default(),
                last: None,
                dictated: 0,
                heard: String::new(),
                previous: String::new(),
                names: Vec::new(),
                phrases: Vec::new(),
            }),
            acting: Mutex::new(()),
            stopped: std::sync::atomic::AtomicBool::new(false),
            everything: Mutex::new(None),
            halted: std::sync::atomic::AtomicBool::new(false),
        }
    }

    /// Choose the number to say from `code` instead of at random, for tests.
    pub fn with_code(mut self, code: impl Fn() -> u32 + Send + Sync + 'static) -> Self {
        self.code = Box::new(code);
        self
    }

    /// The apps installed on this computer, so a line can name one that is not running.
    pub fn set_apps(&self, apps: Vec<App>) {
        self.state().apps = apps;
    }

    /// The person's own names (agents, people, projects, their words) and the phrases they say
    /// whole (their shortcuts'), most wanted first: a line that nearly says one is asked back.
    pub fn set_words(&self, names: Vec<String>, phrases: Vec<String>) {
        let mut state = self.state();
        state.names = names;
        state.phrases = phrases;
    }

    /// How the session listens; the caller sets `Named` while a call holds the microphone.
    pub fn set_mode(&self, mode: desk_spoken::Mode) {
        self.state().router.set_mode(mode);
    }

    /// Whether "stop" was heard since this was last asked, so the caller can stop what else
    /// acts on the computer.
    pub fn took_stop(&self) -> bool {
        self.stopped
            .swap(false, std::sync::atomic::Ordering::SeqCst)
    }

    pub fn mode(&self) -> desk_spoken::Mode {
        self.state().router.mode()
    }

    /// Name `phrase` for `steps`, now and after a restart.
    pub fn teach(&self, phrase: &str, steps: &[String]) -> Result<(), String> {
        let context = self.context(&self.state());
        self.state()
            .router
            .teach(phrase, steps, &context)
            .map_err(|why| format!("{why:?}"))?;
        let lesson = Lesson::new(MemoryLessonKind::Phrase, phrase, "").steps(steps.to_vec());
        self.lessons
            .learn(lesson, "person")
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn show(&self, heard: &str, outcome: &Outcome) -> Shown {
        let shown = shown(heard, outcome, self.lang);
        self.screen.show(&shown);
        shown
    }

    /// Take a heard line. `done` is false while it is still being said; pass a partial only
    /// once it stood unchanged for the hold time. Call from any thread: "stop" is heard while
    /// another line still acts.
    pub fn hear(&self, text: &str, done: bool) -> Heard {
        // What the person taught is put right before the line is read.
        let text = &if done {
            self.corrected(text)
        } else {
            text.to_owned()
        };
        let route = {
            let mut state = self.state();
            let context = if done {
                self.context(&state)
            } else {
                Context::default()
            };
            let route = state.router.hear(text, done, &context);
            if done && !matches!(route, Route::Ignore | Route::Wait) {
                state.previous = std::mem::replace(&mut state.heard, text.trim().to_owned());
            }
            route
        };
        let heard = text.trim();
        match route {
            Route::Wait | Route::Ignore => Heard::Quiet,
            Route::Run(Command::Stop) => self.stop(heard),
            Route::Run(Command::StopAll) => self.everything(heard, Everything::Stop),
            Route::Run(Command::ResumeAll) => self.everything(heard, Everything::Resume),
            Route::Eris(text) => Heard::Eris {
                shown: self.show(heard, &Outcome::WithEris),
                text,
            },
            Route::Text(text) => {
                let _acting = self.acting();
                let typed = format!("{text} ");
                if act::text(&self.control, &typed) == End::Done {
                    self.state().dictated = typed.chars().count();
                }
                Heard::Quiet
            }
            Route::Unsure(question) => self.ask_back(heard, &question),
            Route::Picked { said, choice } => self.picked(&said, choice),
            Route::AsSaid { said, line } => self.as_said(&said, &line),
            Route::Answer(answer) => self.answer(heard, answer),
            Route::Run(command) => self.command(heard, command),
        }
    }

    fn acting(&self) -> MutexGuard<'_, ()> {
        let guard = self
            .acting
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        // The person spoke again: what "stop" held back may run.
        self.control.stop_flag().clear();
        guard
    }

    pub(super) fn stop(&self, heard: &str) -> Heard {
        self.control.stop_flag().raise();
        self.stopped
            .store(true, std::sync::atomic::Ordering::SeqCst);
        self.forget_marks();
        Heard::Shown(self.show(heard, &Outcome::Done))
    }

    /// Drop what waits and what is drawn.
    pub(super) fn forget_marks(&self) {
        let mut state = self.state();
        state.pending = None;
        state.marks = Marks::default();
        state.router.set_asking(false);
        state.router.set_picking(false);
        state.router.drop_question();
        drop(state);
        self.screen.numbers(&[]);
    }

    fn command(&self, heard: &str, command: Command) -> Heard {
        let commands = match command {
            Command::Cancel => {
                self.forget_marks();
                return Heard::Shown(self.show(heard, &Outcome::Done));
            }
            Command::Meant(meant) => return self.meant(heard, &meant),
            Command::More => {
                let last = self.state().last.clone();
                return last.map_or(Heard::Quiet, |last| self.command(heard, last));
            }
            command if pointing::points(&command) => return self.point(heard, command),
            Command::Learned(_, steps) => {
                let context = self.context(&self.state());
                match expand(&steps, self.lang, &context) {
                    Ok(commands) => commands,
                    Err(_) => return Heard::Shown(self.show(heard, &Outcome::Failed)),
                }
            }
            other => vec![other],
        };
        let mut needs = tier_all(&commands, Facts::default());
        for command in &commands {
            if let Command::Verb(verb, _) = command {
                match self.connectors.resolve(self.front().as_deref(), verb) {
                    Resolution::Ladder(ladder) => needs = needs.max(ladder.tier),
                    Resolution::Eris => {
                        let shown = self.show(heard, &Outcome::WithEris);
                        return Heard::Eris {
                            text: heard.to_owned(),
                            shown,
                        };
                    }
                }
            }
        }
        if needs == Tier::Now {
            self.run_all(heard, &commands)
        } else {
            self.keep(heard, Kept::Commands(commands), needs)
        }
    }

    fn front(&self) -> Option<String> {
        self.control
            .computer()
            .focused()
            .ok()
            .and_then(|focus| focus.app.bundle_id)
    }

    fn run_all(&self, heard: &str, commands: &[Command]) -> Heard {
        let acting = self.acting();
        let mut keeps_marks = false;
        for command in commands {
            let end = self.run(command);
            // A number a phrase leaves unsaid is the person's to say.
            keeps_marks = matches!(command, Command::ShowNumbers | Command::ShowGrid)
                || (pointing::points(command) && self.state().marks.on_screen());
            if end != End::Done {
                drop(acting);
                return self.end(heard, end, !keeps_marks);
            }
            if !matches!(command, Command::ShowNumbers | Command::ShowGrid) {
                self.state().last = Some(command.clone());
            }
        }
        drop(acting);
        self.end(heard, End::Done, !keeps_marks)
    }

    fn end(&self, heard: &str, end: End, clear: bool) -> Heard {
        if clear {
            self.forget_marks();
        }
        match end {
            End::Done | End::Stopped => Heard::Shown(self.show(heard, &Outcome::Done)),
            End::NotFound(what) => Heard::Shown(self.show(heard, &Outcome::NotFound(what))),
            End::Failed(_) => Heard::Shown(self.show(heard, &Outcome::Failed)),
            End::Eris => {
                let shown = self.show(heard, &Outcome::WithEris);
                Heard::Eris {
                    text: heard.to_owned(),
                    shown,
                }
            }
        }
    }
}

/// A number from 10 to 99, as the operating system's random source gives it.
fn random_code() -> u32 {
    let mut bytes = [0u8; 4];
    // Without random bytes the number is still asked for; it is only easier to guess.
    let _ = getrandom::fill(&mut bytes);
    10 + u32::from_le_bytes(bytes) % 90
}
