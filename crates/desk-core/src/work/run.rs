//! Running a command line in the folder (`run`) and what comes after: reading on in what it printed
//! (`output`), typing into its terminal (`send`) and ending it (`stop`). A line that is not over in
//! its time goes on, and its id reaches it. It runs confined where this computer confines (`policy`),
//! after the person let it when it waits for them (`asked`).

use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_bridge::{WorkFileChange, WorkFileChangeKind};
use desk_sys::proc::{PtySize, SpawnOptions};
use desk_work::command::Line;
use desk_work::{Fate, Place, Sight};

use super::answer::{Args, Done};
use super::commands::{RUN, STOP, WAITS, tool};
use super::pipe;
use super::program::{New, Program, Waited};
use super::programs::MOST;
use super::reach::Reach;
use super::refused;
use super::said::{self, Show};
use super::shell::{Confined, shell, variables, withheld};
use super::{Bench, ERIS, wants};
use crate::confine::WorkConfine;
use crate::core_acts::Kind;
use crate::handler::Core;
use crate::local_agents::run_path;
use crate::prompt_text::plain_reason;

/// How long a line runs before the answer goes without its end.
const SECONDS: usize = 120;
/// How long one started in the background is watched, for one that fails at once.
const FIRST: Duration = Duration::from_secs(3);
/// How long a program that printed something is quiet before it is taken to have said it.
const QUIET: Duration = Duration::from_millis(700);
const TERMINAL: PtySize = PtySize {
    cols: 120,
    rows: 40,
};
/// The most changed files named in an answer.
const NAMED: usize = 20;

/// The seconds she asked to wait, at most what one call may take.
fn seconds_of(asked: usize) -> Duration {
    Duration::from_secs(u64::try_from(asked.min(WAITS)).unwrap_or_default())
}

/// What one line is started with.
struct Start<'a> {
    bench: &'a Bench,
    line: &'a str,
    place: &'a Place,
    reach: &'a Reach,
    tty: bool,
}

impl Core {
    pub(super) fn run_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let line = args.text("command").unwrap_or_default().trim();
        if line.is_empty() {
            return Err("there is no command to run".to_owned());
        }
        let place = (bench.folder.place(args.text("folder").unwrap_or(".")))
            .map_err(|why| format!("{why}: a command runs in the folder"))?;
        if !place.path.is_dir() {
            return Err(format!("{} is no folder to run in", place.shown));
        }
        let running = self.work.programs.running(Some(&bench.conversation));
        if running.len() >= MOST {
            let ids = running
                .iter()
                .map(|one| one.new.id.as_str())
                .collect::<Vec<_>>();
            return Err(format!(
                "{MOST} programs run already ({}): end one with {} first",
                ids.join(", "),
                tool(STOP)
            ));
        }
        let mut reach = self.reach_of(bench, args.object("outside"))?;
        let why = args
            .text("why")
            .map(plain_reason)
            .filter(|why| !why.is_empty());
        let folder = self.tilde(&place.path);
        let read = self.may_run(bench, line, &folder, &mut reach, why)?;
        let (background, tty) = (args.is("background"), args.is("tty"));
        let start = Start {
            bench,
            line,
            place: &place,
            reach: &reach,
            tty,
        };
        let halted = self.turn_halted(&bench.turn);
        // A program in the background changes files at any time; nobody can tell which are its.
        let before = (!background)
            .then(|| Sight::of(&bench.folder, &halted))
            .flatten();
        let program = self.start_line(&start, &folder)?;
        let now = Instant::now();
        let waited = if background || tty {
            program.settles(now + FIRST, QUIET, &halted)
        } else {
            let seconds = args.number("seconds").unwrap_or(SECONDS).max(1);
            program.ends(now + seconds_of(seconds), &halted)
        };
        if waited == Waited::Halted {
            program.stop();
        }
        let files = before.map(|before| self.changed_by(bench, &program, &before));
        self.keep_line(
            bench,
            &program,
            &read,
            &reach,
            files.as_deref().unwrap_or_default(),
        );
        if waited == Waited::Halted {
            return Err("stopped: the command was ended".to_owned());
        }
        // The system tells what the confinement refused only a while after.
        if let Some(long) = refused::waits(&program, self.home()) {
            program.hears_refusals(long, |heard| refused::tells(heard, self.home()));
        }
        let room = said::room(bench.holds);
        let (mut text, gist) = said::told(&program, &Show::default(), room, true, self.home());
        if let Some(files) = files.filter(|files| !files.is_empty()) {
            text.push_str(&said::changed(&files, NAMED));
        }
        Ok(Done::said(text, gist))
    }

    /// Start a line, confined where this computer confines unless the person let it run with their
    /// full rights, and tell the runtime.
    fn start_line(&self, start: &Start<'_>, folder: &str) -> Result<Arc<Program>, String> {
        let Start { bench, reach, .. } = start;
        let path = self.local_agents.as_deref().and_then(run_path);
        let shell = shell(path.as_deref())?;
        let temp = self.work.programs.temp(&bench.conversation)?;
        let confined = self.confines_work() && !reach.all;
        let ears = confined.then(|| self.work.ears(&bench.turn));
        let id = self.work.programs.name();
        let (line, pipe) = pipe::leaves_codes(&shell, start.line, &temp, &id).map_or_else(
            || (start.line.to_owned(), None),
            |(line, codes)| (line, Some(codes)),
        );
        let new = New {
            id,
            conversation: bench.conversation.clone(),
            turn: bench.turn.clone(),
            line: start.line.to_owned(),
            folder: folder.to_owned(),
            confined,
            pipe,
        };
        let output = std::env::temp_dir().join(crate::unguessable::id("desk-output", 0));
        let home = desk_work::real(self.home());
        let inside = confined.then(|| Confined {
            caches: &temp,
            hosts: !reach.hosts.is_empty(),
        });
        let program = Program::start(new, &output, |program| {
            let known = Arc::downgrade(program);
            let confine = ears.map(|ears| {
                self.confine_work(WorkConfine {
                    holder: ERIS,
                    policy: self.work_policy(bench, reach, &temp, path.as_deref()),
                    ears,
                    news: Box::new(move |refusal| {
                        let program = || known.upgrade();
                        wants::matters(refusal, &home)
                            && program().is_some_and(|program| program.refused(refusal))
                    }),
                })
            });
            SpawnOptions {
                program: shell.display().to_string(),
                args: vec!["-c".to_owned(), line],
                cwd: Some(start.place.path.clone()),
                env: variables(path.clone(), self.home(), inside.as_ref()),
                without: withheld(desk_env::names(), reach.all),
                pty: start.tty.then_some(TERMINAL),
                confine,
                group: true,
                merged: true,
            }
        })?;
        self.work.programs.keep(Arc::clone(&program));
        self.follow(&program);
        Ok(program)
    }

    /// The files of the folder that changed since `before`, told to the runtime as `program`'s.
    fn changed_by(&self, bench: &Bench, program: &Program, before: &Sight) -> Vec<WorkFileChange> {
        let Some(after) = Sight::of(&bench.folder, &|| false) else {
            return Vec::new();
        };
        let files: Vec<WorkFileChange> = (before.until(&after, &bench.folder).into_iter())
            .map(|(path, fate)| WorkFileChange {
                path,
                change: match fate {
                    Fate::Added => WorkFileChangeKind::Added,
                    Fate::Changed => WorkFileChangeKind::Changed,
                    Fate::Deleted => WorkFileChangeKind::Deleted,
                },
                to: None,
                added: None,
                removed: None,
            })
            .collect();
        if !files.is_empty() {
            self.tell_files(&bench.turn, Some(&program.new.id), files.clone());
        }
        files
    }

    /// Among what her request did, a line that changed files or could not be taken back.
    fn keep_line(
        &self,
        bench: &Bench,
        program: &Program,
        read: &Line,
        reach: &Reach,
        files: &[WorkFileChange],
    ) {
        if files.is_empty() && !reach.all && read.dangers().is_empty() {
            return;
        }
        let line = desk_text::line(&program.new.line, 80);
        self.her_work(&bench.turn, RUN, &line, Kind::Cannot);
    }

    pub(super) fn output_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let program = self.program_of(bench, args)?;
        let show = Show::asked(args);
        let wait = args.number("wait").unwrap_or_default();
        if wait > 0 && show.from.is_none() {
            let halted = self.turn_halted(&bench.turn);
            let until = Instant::now() + seconds_of(wait);
            if program.settles(until, QUIET, &halted) == Waited::Halted {
                return Err("stopped".to_owned());
            }
        }
        Ok(self.told(bench, &program, &show))
    }

    pub(super) fn send_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let program = self.program_of(bench, args)?;
        if !program.runs() {
            return Err(format!(
                "{} has ended: it reads nothing more",
                program.new.id
            ));
        }
        // What it had printed before is no answer to this.
        program.seen_all();
        program.write(args.text("text").unwrap_or_default())?;
        let halted = self.turn_halted(&bench.turn);
        program.settles(Instant::now() + FIRST, QUIET, &halted);
        Ok(self.told(bench, &program, &Show::default()))
    }

    pub(super) fn stop_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let program = self.program_of(bench, args)?;
        program.stop();
        Ok(self.told(bench, &program, &Show::default()))
    }

    fn told(&self, bench: &Bench, program: &Program, show: &Show<'_>) -> Done {
        let room = said::room(bench.holds);
        let (text, gist) = said::told(program, show, room, false, self.home());
        Done::said(text, gist)
    }

    fn program_of(&self, bench: &Bench, args: &Args<'_>) -> Result<Arc<Program>, String> {
        let id = args.text("id").unwrap_or_default();
        let found = self.work.programs.find(&bench.conversation, id);
        found.ok_or_else(|| {
            let running = self.work.programs.running(Some(&bench.conversation));
            let ids: Vec<&str> = running.iter().map(|one| one.new.id.as_str()).collect();
            match ids.as_slice() {
                [] => format!("there is no program {id}, and none runs"),
                ids => format!("there is no program {id}; running: {}", ids.join(", ")),
            }
        })
    }
}
