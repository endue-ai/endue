//! A program Eris runs in a conversation's folder: what it printed, kept whole and read in parts,
//! whether it has ended and how, and what the confinement refused it. Its output comes on a thread
//! of its own; whoever waits for it waits here.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use desk_confine::Refusal;
use desk_sys::proc::{Event, Exit, Process, Signal, SpawnOptions, spawn};
use desk_work::{Kept, Printed};

use super::pipe;
use crate::sync::lock;

/// How often a wait looks whether its turn was stopped.
const LOOK: Duration = Duration::from_millis(100);
/// How long a program asked to end has before it is made to.
const GRACE: Duration = Duration::from_secs(2);
/// How long after its end its confinement is still held: what it left running ends meanwhile, and the
/// system tells of the last refusals only then.
const HELD: Duration = Duration::from_millis(1500);
/// How soon one refusal follows another, as the system tells of them.
const FOLLOWS: Duration = Duration::from_millis(20);
/// The most refusals kept of one program.
const REFUSED: usize = 64;
/// How much of what a program printed at once the runtime is told, in bytes: the end of it.
const TOLD: usize = 16 << 10;

/// What a program is started as.
pub(super) struct New {
    pub(super) id: String,
    pub(super) conversation: String,
    pub(super) turn: String,
    pub(super) line: String,
    /// The folder it runs in, as people read it.
    pub(super) folder: String,
    pub(super) confined: bool,
    /// Where it leaves the codes of its last pipe.
    pub(super) pipe: Option<PathBuf>,
}

pub(super) struct Program {
    pub(super) new: New,
    pub(super) at: SystemTime,
    started: Instant,
    process: Mutex<Option<Process>>,
    now: Mutex<Now>,
    news: Condvar,
}

/// How it stands.
pub(super) struct Now {
    printed: Printed,
    pub(super) kept: Kept,
    /// The lines answers have shown so far.
    pub(super) shown: usize,
    /// What it printed that the runtime has not been told, the end of it.
    untold: String,
    pub(super) ended: Option<Ended>,
    /// How each program of its last pipe ended, when it has one.
    pub(super) pipe: Vec<i32>,
    /// Somebody ended it.
    pub(super) stopped: bool,
    pub(super) refused: Vec<Refusal>,
    /// When it last printed something.
    last: Instant,
}

/// How a program ended, and after how long.
#[derive(Debug, Clone, Copy)]
pub(super) struct Ended {
    pub(super) exit: Exit,
    pub(super) after: Duration,
}

/// What a wait came to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Waited {
    Ended,
    /// It runs on: the time was up, or what was waited for came.
    Runs,
    /// The turn that waits was stopped.
    Halted,
}

impl Now {
    /// Keep what it printed.
    fn add(&mut self, text: &str) {
        let _ = self.kept.add(text);
        self.untold.push_str(text);
        if self.untold.len() > 4 * TOLD {
            self.untold = end(&self.untold, TOLD).to_owned();
        }
        self.last = Instant::now();
    }

    /// The exit code that says whether it went well: in a pipe, one of its earlier programs' too.
    pub(super) fn code(&self) -> Option<i32> {
        let code = self.ended?.exit.code;
        pipe::failed(&self.pipe, code).or(code)
    }

    /// The line it is writing: a question, or a bar that still moves.
    pub(super) fn unfinished(&self) -> String {
        self.printed.line()
    }

    /// Whether it printed what no answer has shown.
    fn fresh(&self) -> bool {
        self.kept.lines() > self.shown || !self.printed.line().is_empty()
    }
}

impl Program {
    /// Start it; `output` is the file its output is kept in while it is remembered.
    pub(super) fn start(
        new: New,
        output: &Path,
        options: impl FnOnce(&Arc<Self>) -> SpawnOptions,
    ) -> Result<Arc<Self>, String> {
        let kept = Kept::new(output).map_err(|why| format!("its output cannot be kept: {why}"))?;
        let program = Arc::new(Self {
            new,
            at: SystemTime::now(),
            started: Instant::now(),
            process: Mutex::new(None),
            now: Mutex::new(Now {
                printed: Printed::default(),
                kept,
                shown: 0,
                untold: String::new(),
                ended: None,
                pipe: Vec::new(),
                stopped: false,
                refused: Vec::new(),
                last: Instant::now(),
            }),
            news: Condvar::new(),
        });
        let options = options(&program);
        // It is forgotten with the last who holds it, which ends the program.
        let known = Arc::downgrade(&program);
        let process = spawn(&options, move |event| {
            if let Some(program) = known.upgrade() {
                program.heard(event);
            }
        })
        .map_err(|why| format!("it could not start: {}", why.message))?;
        if options.pty.is_none() {
            // It reads nothing: a question it asks ends at once instead of waiting for good.
            let _ = process.close_stdin();
        }
        let over = program.now().ended.is_some();
        *lock(&program.process) = (!over).then_some(process);
        Ok(program)
    }

    pub(super) fn now(&self) -> MutexGuard<'_, Now> {
        lock(&self.now)
    }

    pub(super) fn runs(&self) -> bool {
        self.now().ended.is_none()
    }

    /// How long it has run, or ran.
    pub(super) fn long(&self) -> Duration {
        let ended = self.now().ended.map(|ended| ended.after);
        ended.unwrap_or_else(|| self.started.elapsed())
    }

    fn heard(&self, event: Event) {
        let left = (self.new.pipe.as_deref()).filter(|_| matches!(event, Event::Exit(_)));
        let codes = left.map(pipe::codes).unwrap_or_default();
        let mut now = self.now();
        match event {
            Event::Output { data, .. } => {
                let text = now.printed.more(&data);
                now.add(&text);
                drop(now);
                self.news.notify_all();
            }
            Event::Exit(exit) => {
                let rest = now.printed.end();
                if !rest.is_empty() {
                    now.add(&rest);
                }
                let after = self.started.elapsed();
                now.ended = Some(Ended { exit, after });
                now.pipe = codes;
                drop(now);
                self.news.notify_all();
                // The last event, on a thread of the program's own.
                std::thread::sleep(HELD);
                drop(lock(&self.process).take());
            }
        }
    }

    /// The confinement refused it `refusal`; whether that is news.
    pub(super) fn refused(&self, refusal: &Refusal) -> bool {
        let mut now = self.now();
        let news = now.refused.len() < REFUSED && !now.refused.contains(refusal);
        if news {
            now.refused.push(refusal.clone());
            drop(now);
            self.news.notify_all();
        }
        news
    }

    /// Wait until `done` says so of how it stands, it has ended, `until` has come or `halted`.
    fn wait(
        &self,
        until: Instant,
        halted: &dyn Fn() -> bool,
        done: impl Fn(&Now) -> bool,
    ) -> Waited {
        let mut now = self.now();
        loop {
            if done(&now) {
                return Waited::Runs;
            }
            if now.ended.is_some() {
                return Waited::Ended;
            }
            if halted() {
                return Waited::Halted;
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Waited::Runs;
            }
            let waited = self.news.wait_timeout(now, left.min(LOOK));
            now = waited.unwrap_or_else(|p| p.into_inner()).0;
        }
    }

    /// Wait for its end, until `until`.
    pub(super) fn ends(&self, until: Instant, halted: &dyn Fn() -> bool) -> Waited {
        self.wait(until, halted, |_| false)
    }

    /// Wait until it has printed something new and then nothing for `quiet`.
    pub(super) fn settles(
        &self,
        until: Instant,
        quiet: Duration,
        halted: &dyn Fn() -> bool,
    ) -> Waited {
        self.wait(until, halted, |now| {
            now.ended.is_none() && now.fresh() && now.last.elapsed() >= quiet
        })
    }

    /// Wait for word of what the confinement refused it, which comes a while after: until `tells`
    /// finds something in what was heard and no more follows it, `long` at most.
    pub(super) fn hears_refusals(&self, long: Duration, tells: impl Fn(&[Refusal]) -> bool) {
        let until = Instant::now() + long;
        let mut now = self.now();
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return;
            }
            let (told, heard) = (tells(&now.refused), now.refused.len());
            let long = if told { left.min(FOLLOWS) } else { left };
            let waited = self.news.wait_timeout(now, long);
            now = waited.unwrap_or_else(|p| p.into_inner()).0;
            if told && now.refused.len() == heard {
                return;
            }
        }
    }

    /// What it printed so far needs no answer: one about to come is about what follows.
    pub(super) fn seen_all(&self) {
        let mut now = self.now();
        now.shown = now.kept.lines();
        now.last = Instant::now();
    }

    /// Type `text` into its terminal.
    pub(super) fn write(&self, text: &str) -> Result<(), String> {
        let process = lock(&self.process);
        match process.as_ref().filter(|process| process.has_pty()) {
            Some(process) => (process.write(text.as_bytes())).map_err(|why| why.message),
            None => Err(format!(
                "{} takes no input: only a program started with tty does",
                self.new.id
            )),
        }
    }

    /// End it and all it started, asked first. Whether it still ran.
    pub(super) fn stop(&self) -> bool {
        {
            let mut now = self.now();
            if now.ended.is_some() {
                return false;
            }
            now.stopped = true;
        }
        self.signal(Signal::Term);
        if self.ends(Instant::now() + GRACE, &|| false) != Waited::Ended {
            self.signal(Signal::Kill);
            self.ends(Instant::now() + GRACE, &|| false);
        }
        true
    }

    fn signal(&self, signal: Signal) {
        if let Some(process) = lock(&self.process).as_ref() {
            let _ = process.kill(signal);
        }
    }

    /// What it printed since this was last asked and whether it has ended: waits for either, at most
    /// `long`, and a moment more for what comes with it. For the one who tells the runtime.
    pub(super) fn untold(&self, long: Duration) -> (String, bool) {
        let until = Instant::now() + long;
        let mut now = self.now();
        while now.untold.is_empty() && now.ended.is_none() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return (String::new(), false);
            }
            let waited = self.news.wait_timeout(now, left);
            now = waited.unwrap_or_else(|p| p.into_inner()).0;
        }
        if now.ended.is_none() {
            drop(now);
            std::thread::sleep(LOOK);
            now = self.now();
        }
        let text = std::mem::take(&mut now.untold);
        (end(&text, TOLD).to_owned(), now.ended.is_some())
    }
}

/// The last `most` bytes of `text`, from the start of a character.
fn end(text: &str, most: usize) -> &str {
    let mut from = text.len().saturating_sub(most);
    while !text.is_char_boundary(from) {
        from += 1;
    }
    &text[from..]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn a_refusal_that_tells_nothing_does_not_end_the_wait_for_the_one_that_does() {
        let new = New {
            id: "w-1".to_owned(),
            conversation: "c".to_owned(),
            turn: "t".to_owned(),
            line: "exit 1".to_owned(),
            folder: "~/app".to_owned(),
            confined: true,
            pipe: None,
        };
        let output = std::env::temp_dir().join(crate::unguessable::id("desk-output", 0));
        let line = |_: &Arc<Program>| SpawnOptions {
            program: "/bin/sh".to_owned(),
            args: vec!["-c".to_owned(), "exit 1".to_owned()],
            ..SpawnOptions::default()
        };
        let program = Program::start(new, &output, line).unwrap();
        let soon = || Instant::now() + Duration::from_secs(20);
        assert_eq!(program.ends(soon(), &|| false), Waited::Ended);
        let refusal = |path: &str| Refusal::Read(path.into());
        let (little, much) = (refusal("/little"), refusal("/much"));
        std::thread::scope(|scope| {
            scope.spawn(|| {
                program.refused(&little);
                std::thread::sleep(Duration::from_millis(60));
                program.refused(&much);
            });
            let started = Instant::now();
            program.hears_refusals(Duration::from_secs(20), |heard| heard.contains(&much));
            assert!(started.elapsed() < Duration::from_secs(10));
        });
        assert_eq!(program.now().refused, [little, much]);
    }

    #[test]
    fn the_end_of_a_text_starts_with_a_whole_character() {
        assert_eq!(end("abc", 8), "abc");
        assert_eq!(end("abc", 2), "bc");
        assert_eq!(end("가나다", 4), "다");
        assert_eq!(end("", 4), "");
    }
}
