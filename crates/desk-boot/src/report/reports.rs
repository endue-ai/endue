//! Where lines go: to the terminal in a process that starts no desk, to the core's log in one that
//! does, and while that one starts, nowhere yet. A thread of its own hands them to the core, which
//! writes its file with its log locked: the render thread must not wait for that, and whoever says a
//! line may hold a lock that the core needs (ADR 0431).

use std::collections::VecDeque;
use std::fs;
use std::panic::Location;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError, Weak};
use std::time::{Duration, Instant, SystemTime};

use desk_bridge::LogLevel;
use desk_core::Core;
use serde_json::{Map, Value};

use super::limit::Limits;
use super::{Channel, Line, terminal};

/// The longest message, in characters: what log.write takes.
const MESSAGE: usize = 8_000;
/// How many lines wait at most. The oldest ones go first, and are counted.
const WAITING: usize = 1_000;
/// A line that waited longer than this says when it was said.
const LATE: Duration = Duration::from_secs(1);
/// What a start that fails leaves, in the data folder's `logs`, and how much of it at most.
const START_FILE: &str = "start.log";
const START_BYTES: usize = 1_000_000;

/// What says lines, and where they go. A clone is the same one.
#[derive(Clone)]
pub struct Reports(Arc<Shared>);

struct Shared {
    state: Mutex<State>,
    changed: Condvar,
    /// Print each line too.
    echo: bool,
}

#[derive(Default)]
struct State {
    to: To,
    waiting: VecDeque<Said>,
    /// How many lines went because too many waited.
    no_room: u64,
    /// The thread has lines that are not in the log yet.
    writing: bool,
    limits: Limits,
}

#[derive(Default)]
enum To {
    /// This process starts no desk.
    #[default]
    Terminal,
    /// A desk starts, with its data in this folder: lines wait for its core.
    Start(PathBuf),
    Log,
}

/// A line that waits.
struct Said {
    channel: Channel,
    level: LogLevel,
    message: String,
    fields: Map<String, Value>,
    at: SystemTime,
    since: Instant,
    /// It was said before there was a core.
    early: bool,
    printed: bool,
}

impl Reports {
    /// Reports to the terminal, until a desk starts. `echo` prints each line there afterwards too.
    pub fn new(echo: bool) -> Self {
        Self(Arc::new(Shared {
            state: Mutex::default(),
            changed: Condvar::new(),
            echo,
        }))
    }

    /// A desk starts, with its data in `data`. Lines wait for its core from now on, and if what this
    /// answers goes before there is one, they are left in a file.
    #[must_use = "the start ends with it"]
    pub fn start(&self, data: &Path) -> Starting {
        let mut state = self.0.lock();
        if matches!(state.to, To::Terminal) {
            state.to = To::Start(data.to_path_buf());
        }
        Starting(self.clone())
    }

    /// A line for `channel`. Where this is called is what its limit counts by.
    #[track_caller]
    pub fn line(&self, channel: Channel, level: LogLevel, message: impl Into<String>) -> Line<'_> {
        Line {
            reports: self,
            place: Location::caller(),
            channel,
            level,
            message: message.into(),
            fields: Map::new(),
            subject: None,
            fatal: false,
        }
    }

    pub(super) fn say(&self, line: Line<'_>, now: Instant) {
        let mut state = self.0.lock();
        let subject = line.subject.as_deref();
        let left_out = if line.fatal {
            Some(0)
        } else {
            state.limits.allow(line.place, subject, now)
        };
        let Some(left_out) = left_out else { return };
        let (mut message, mut fields) = (cut(line.message), line.fields);
        if left_out > 0 {
            message = format!("{message} ({left_out} more since the last such line)");
            fields.insert("leftOut".to_owned(), left_out.into());
        }
        let to_terminal = matches!(state.to, To::Terminal);
        let printed = self.0.echo || line.fatal || to_terminal;
        let print = printed.then(|| message.clone());
        if !to_terminal {
            state.wait_for_log(Said {
                channel: line.channel,
                level: line.level,
                message,
                fields,
                at: SystemTime::now(),
                since: Instant::now(),
                early: false,
                printed,
            });
        }
        drop(state);
        self.0.changed.notify_all();
        if let Some(message) = print {
            print_line(&message);
        }
    }

    /// Lines go to `core`'s log from now on, with those that waited for it. Only the first core gets
    /// them.
    pub fn connect(&self, core: &Arc<Core>) {
        let mut state = self.0.lock();
        if matches!(state.to, To::Log) {
            return;
        }
        for line in &mut state.waiting {
            line.early = true;
        }
        let (shared, core) = (Arc::clone(&self.0), Arc::downgrade(core));
        let spawned = std::thread::Builder::new()
            .name("desk-reports".to_owned())
            .spawn(move || shared.write_to(&core));
        match spawned {
            Ok(_) => state.to = To::Log,
            Err(why) => {
                let waiting = state.stop_waiting();
                drop(state);
                print_rest(waiting);
                print_line(&format!("nothing is reported to the log ({why})"));
            }
        }
    }

    /// Wait until what was said is in the log, for `limit` at most: whether it is. There is nothing to
    /// wait for where lines do not go to one.
    pub fn flush(&self, limit: Duration) -> bool {
        let began = Instant::now();
        let mut state = self.0.lock();
        while state.writing || (matches!(state.to, To::Log) && !state.waiting.is_empty()) {
            let left = limit.saturating_sub(began.elapsed());
            if left.is_zero() {
                return false;
            }
            let waited = self.0.changed.wait_timeout(state, left);
            state = waited.unwrap_or_else(PoisonError::into_inner).0;
        }
        drop(state);
        // And what was printed, to the terminal that started the desk (ADR 0731).
        desk_sys::stdio::flush(limit.saturating_sub(began.elapsed()))
    }
}

/// A desk that starts. When this goes before its core is there (`Reports::connect`), the start has
/// failed, and leaves its lines in `logs/start.log`.
pub struct Starting(Reports);

impl Starting {
    /// This process is no desk after all: its lines go to the terminal, and none to a file.
    pub fn no_desk(self) {
        let mut state = self.0.0.lock();
        if matches!(state.to, To::Start(_)) {
            let waiting = state.stop_waiting();
            drop(state);
            print_rest(waiting);
        }
    }
}

impl Drop for Starting {
    fn drop(&mut self) {
        let mut state = self.0.0.lock();
        let To::Start(data) = &state.to else { return };
        let logs = data.join("logs");
        let no_room = std::mem::take(&mut state.no_room);
        let waiting = state.stop_waiting();
        drop(state);
        if let Err(why) = leave(&logs, waiting, no_room) {
            print_line(&format!(
                "what this start said is not in {START_FILE} ({why})"
            ));
        }
    }
}

impl State {
    fn wait_for_log(&mut self, line: Said) {
        if self.waiting.len() >= WAITING {
            self.waiting.pop_front();
            self.no_room += 1;
        }
        self.waiting.push_back(line);
    }

    /// Lines go to the terminal from now on. Answers those that wait.
    fn stop_waiting(&mut self) -> VecDeque<Said> {
        self.to = To::Terminal;
        std::mem::take(&mut self.waiting)
    }
}

impl Shared {
    /// Nothing that holds the lock can panic, so it is used as it is if something did.
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The thread: write each line to `core`'s log. Once the core is gone, they go to the terminal.
    fn write_to(&self, core: &Weak<Core>) {
        loop {
            let mut state = self.lock();
            while state.waiting.is_empty() {
                let woken = self.changed.wait(state);
                state = woken.unwrap_or_else(PoisonError::into_inner);
            }
            let no_room = std::mem::take(&mut state.no_room);
            let waiting = std::mem::take(&mut state.waiting);
            state.writing = true;
            let core = core.upgrade();
            let gone = core.is_none();
            if gone {
                state.to = To::Terminal;
            }
            drop(state);
            match core {
                // A quit that waited for `flush` ends the core itself, and not this thread: this one
                // lets go of it first.
                Some(core) => write(&core, lost(no_room).into_iter().chain(waiting)),
                None => print_rest(waiting),
            }
            self.lock().writing = false;
            self.changed.notify_all();
            if gone {
                return;
            }
        }
    }
}

fn write(core: &Core, lines: impl Iterator<Item = Said>) {
    for line in lines {
        let late = line.early || line.since.elapsed() > LATE;
        let said = late.then_some(line.at);
        let channel = line.channel.name();
        core.log_from(channel, line.level, line.message, line.fields, said);
    }
}

/// The line that says how many went for want of room.
fn lost(no_room: u64) -> Option<Said> {
    (no_room > 0).then(|| Said {
        channel: Channel::Boot,
        level: LogLevel::Warn,
        message: format!("{no_room} lines are not in the log: too many waited for it"),
        fields: Map::from_iter([("leftOut".to_owned(), no_room.into())]),
        at: SystemTime::now(),
        since: Instant::now(),
        early: false,
        printed: false,
    })
}

/// Write `lines` to the start's file in `logs`, in the log's own format: the newest, as many as fit.
/// With none there is nothing to write, and the file stays the last failed start's.
fn leave(logs: &Path, mut lines: VecDeque<Said>, no_room: u64) -> std::io::Result<()> {
    lines.extend(lost(no_room));
    let mut left = VecDeque::new();
    let mut size = 0;
    for line in lines.into_iter().rev() {
        let fields = (!line.fields.is_empty()).then_some(line.fields);
        let channel = line.channel.name();
        let entry = Core::log_entry(line.at, channel, line.level, line.message, fields);
        let mut text = serde_json::to_string(&entry)?;
        text.push('\n');
        size += text.len();
        if size > START_BYTES {
            break;
        }
        left.push_front(text);
    }
    if left.is_empty() {
        return Ok(());
    }
    fs::create_dir_all(logs)?;
    fs::write(logs.join(START_FILE), String::from_iter(left))
}

/// `message`, no longer than the log takes one.
fn cut(message: String) -> String {
    match message.char_indices().nth(MESSAGE - 1) {
        Some((at, _)) if message[at..].chars().nth(1).is_some() => format!("{}…", &message[..at]),
        _ => message,
    }
}

fn print_line(message: &str) {
    terminal(format_args!("endue: {message}"));
}

fn print_rest(lines: VecDeque<Said>) {
    for line in lines.iter().filter(|line| !line.printed) {
        print_line(&line.message);
    }
}
