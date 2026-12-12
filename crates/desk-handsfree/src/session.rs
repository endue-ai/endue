//! The hands-free session: every heard line comes in through [`Session::hear`], which routes it
//! (desk-spoken), asks the tier, acts on the computer (desk-computer) or keeps the act until the
//! person answers, learns from what happened (desk-memory), and says what to show.

use std::sync::{Arc, Mutex, MutexGuard};

use desk_computer::ax::ElementRef;
use desk_computer::{Control, Rect};
use desk_memory::learned::{Lesson, Lessons, MemoryLessonKind};
use desk_spoken::{
    App, AppRef, Command, Connectors, Context, Facts, Lang, Outcome, Resolution, Route, Router,
    Shown, Tier, expand, shown, tier_all,
};

use crate::act::{self, End};
use crate::screen::Screen;
use desk_sys::system::System;

mod ask;
mod halt;
mod run;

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
}

/// An act that waits for the person's answer.
struct Pending {
    heard: String,
    what: Kept,
    code: Option<u32>,
}

enum Kept {
    Commands(Vec<Command>),
    Press(ElementRef),
}

#[derive(Default)]
pub(crate) struct Marks {
    /// The numbers on screen and what each stands on.
    pub numbers: Vec<(u32, ElementRef, String)>,
    /// The apps offered for a misheard name, and the word that was heard.
    pub choices: Option<(String, Vec<AppRef>)>,
    /// The grid's area and how often it was narrowed.
    pub grid: Option<(Rect, u8)>,
}

pub(crate) struct State {
    pub router: Router,
    apps: Vec<App>,
    pending: Option<Pending>,
    pub marks: Marks,
    last: Option<Command>,
    dictated: usize,
    heard: String,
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

    /// The apps a line may name: the installed and running ones and the connectors', each also
    /// under the words it was misheard as before.
    fn context(&self, state: &State) -> Context {
        let mut apps = state.apps.clone();
        for running in self.control.computer().apps().unwrap_or_default() {
            if let Some(bundle) = running.bundle_id.filter(|_| running.regular) {
                apps.push(App {
                    bundle,
                    names: vec![running.name],
                });
            }
        }
        apps.extend(self.connectors.apps());
        for lesson in self
            .lessons
            .lessons(Some(MemoryLessonKind::Word))
            .unwrap_or_default()
        {
            let meant = lesson.value.to_lowercase();
            for app in &mut apps {
                if app.names.iter().any(|name| name.to_lowercase() == meant) {
                    app.names.push(lesson.key.clone());
                }
            }
        }
        Context {
            apps,
            halted: self.halted.load(std::sync::atomic::Ordering::SeqCst),
        }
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
        let route = {
            let mut state = self.state();
            let context = if done {
                self.context(&state)
            } else {
                Context::default()
            };
            let route = state.router.hear(text, done, &context);
            if done && !matches!(route, Route::Ignore | Route::Wait) {
                state.heard = text.trim().to_owned();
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
            Route::Choose { said, apps } => {
                let names: Vec<String> = apps.iter().map(|app| app.name.clone()).collect();
                self.screen.list(&names);
                self.state().marks.choices = Some((said.clone(), apps));
                Heard::Shown(self.show(heard, &Outcome::NotFound(said)))
            }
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
        drop(state);
        self.screen.numbers(&[]);
    }

    fn command(&self, heard: &str, command: Command) -> Heard {
        let commands = match command {
            Command::Cancel => {
                self.forget_marks();
                return Heard::Shown(self.show(heard, &Outcome::Done));
            }
            Command::Pick(number) => return self.pick(heard, number),
            Command::More => match self.state().last.clone() {
                Some(last) => vec![last],
                None => return Heard::Quiet,
            },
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
            keeps_marks = matches!(command, Command::ShowNumbers | Command::ShowGrid);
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
