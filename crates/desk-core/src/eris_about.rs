//! What Eris knows of the app she lives in and the computer it runs on (ADR 0795). Each of her
//! turns carries two facts beside her character: `desk.about.app` (the build's version and commit,
//! its update channel and state, how long the desk has run) and `desk.about.computer` (the OS and
//! its version, the model, chip, cores and memory, then the battery, the disk's free space, the
//! memory in use and its pressure, the load, the time since start, the displays and the time zone). She answers
//! "which version is this", "how is the battery" or "how long has the Mac been on" from them, and
//! `desk.about.read` gives the same facts as numbers, read afresh, with the Wi-Fi network.
//!
//! What the computer is (`System::machine`) is read once, on a thread of its own at start, since
//! the model's name may take `system_profiler` a moment; a turn before it is read goes without it.
//! How the computer is doing is read on the turn and used again for FRESH. Nothing is kept on disk;
//! no computer name, serial number, hardware id, address or account is read (desk-sys `machine`).

use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use desk_brain::{ContextFact, TurnContext};
use desk_bridge::{
    CmdAnswerParams, CmdInvokedData, CommandFailure, CommandFailureCode, CommandInfo,
};
use desk_sys::system::Machine;
use serde_json::{Value, json};

use crate::eris_about_words::{App, Now, WORKSPACE, answer, app_line, computer_line};
use crate::handler::Core;
use crate::time::rfc3339_millis;

/// The facts' ids: the local brains put `desk.about.` under a heading of its own.
pub(crate) const APP_FACT: &str = "desk.about.app";
pub(crate) const COMPUTER_FACT: &str = "desk.about.computer";
/// The command, and the core as its provider.
pub(crate) const READ: &str = "desk.about.read";
const PROVIDER: &str = "desk.about";
/// How long one reading of how the computer is doing serves the turns after it.
const FRESH: Duration = Duration::from_secs(10);

/// What the computer is, as far as it has been read.
#[derive(Debug, Default)]
enum Kept {
    #[default]
    Unread,
    Reading,
    Read(Option<Box<Machine>>),
}

/// The build, when it started, what the computer is and the last reading of how it is doing.
pub(crate) struct About {
    build: OnceLock<(String, Option<String>)>,
    started: SystemTime,
    since: Instant,
    machine: Mutex<Kept>,
    now: Mutex<Option<(Instant, Now)>>,
}

impl Default for About {
    fn default() -> Self {
        Self {
            build: OnceLock::new(),
            started: SystemTime::now(),
            since: Instant::now(),
            machine: Mutex::default(),
            now: Mutex::default(),
        }
    }
}

impl About {
    /// The desk's version as `Core::with_build` named it; the workspace's development build when
    /// never told.
    pub(crate) fn version(&self) -> String {
        match self.build.get() {
            Some((version, _)) if !version.is_empty() => version.clone(),
            _ => WORKSPACE.to_owned(),
        }
    }
}

/// A build's commit as the desk takes it: 7 to 40 hex digits, lowercase.
fn commit_of(commit: Option<&str>) -> Option<String> {
    let commit = commit?.trim().to_ascii_lowercase();
    let hex = commit.chars().all(|c| c.is_ascii_hexdigit());
    (hex && (7..=40).contains(&commit.len())).then_some(commit)
}

/// Whether `info` is `desk.about.read`, which Eris runs without a scope prompt: it only reads.
pub(crate) fn is_about_command(info: &CommandInfo) -> bool {
    info.provider == PROVIDER && info.id == READ
}

fn info() -> CommandInfo {
    let args = json!({ "type": "object", "properties": {}, "additionalProperties": false });
    let words = [
        "version",
        "update",
        "battery",
        "memory",
        "disk",
        "storage",
        "uptime",
        "mac",
        "computer",
        "macOS",
        "chip",
        "버전",
        "업데이트",
        "배터리",
        "메모리",
        "디스크",
        "저장 공간",
        "사양",
        "맥",
        "컴퓨터",
        "バージョン",
        "バッテリー",
        "メモリ",
        "版本",
        "电池",
        "内存",
        "batterie",
        "mémoire",
        "Akku",
        "Speicher",
    ];
    CommandInfo {
        id: READ.to_owned(),
        title: "About: this app and this computer".to_owned(),
        description: Some(
            "Read, afresh, what this endue app is (version, commit, update channel and state, \
             when it started) and what the computer is and how it is doing: OS and version, \
             model, chip, cores, memory in use and its pressure, battery, free disk space, load, \
             time since start, displays, time zone and the Wi-Fi network. Reads only."
                .to_owned(),
        ),
        keywords: Some(words.map(str::to_owned).to_vec()),
        args_schema: args.as_object().cloned(),
        when: None,
        provider: PROVIDER.to_owned(),
        undo: None,
        result_schema: None,
        agent: Some(true),
        read_only: Some(true),
        irreversible: None,
        risk: None,
    }
}

impl Core {
    /// Name the build this desk is (`DESK_VERSION`, `DESK_BUILD_COMMIT`), for what Eris knows of
    /// it; a desk never told is the workspace's development build.
    pub fn with_build(self, version: &str, commit: Option<&str>) -> Self {
        let version = version.trim().trim_start_matches('v');
        let version = if version.is_empty() {
            WORKSPACE
        } else {
            version
        };
        let _ = self
            .about
            .build
            .set((version.to_owned(), commit_of(commit)));
        self
    }

    /// Register `desk.about.read` and read what the computer is on a thread of its own
    /// (`start_connectors`).
    pub(crate) fn start_about(&self) {
        let _ = self.register_info(info());
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return;
        };
        {
            let mut kept = self
                .about
                .machine
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            if !matches!(*kept, Kept::Unread) {
                return;
            }
            *kept = Kept::Reading;
        }
        std::thread::spawn(move || core.read_machine());
    }

    /// Read what the computer is and keep it.
    fn read_machine(&self) -> Option<Machine> {
        let machine = self.system().machine().ok();
        let mut kept = self
            .about
            .machine
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        *kept = Kept::Read(machine.clone().map(Box::new));
        machine
    }

    /// What the computer is: as kept, read now when nobody has started reading it, none while
    /// the start's read is going on.
    fn machine_kept(&self) -> Option<Machine> {
        {
            let mut kept = self
                .about
                .machine
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            match &*kept {
                Kept::Read(machine) => return machine.as_deref().cloned(),
                Kept::Reading => return None,
                Kept::Unread => *kept = Kept::Reading,
            }
        }
        self.read_machine()
    }

    /// How the computer is doing: the last reading while it is fresh (or always, with `afresh`
    /// false), else a new one.
    fn now_read(&self, afresh: bool) -> Now {
        let mut last = self
            .about
            .now
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if let Some((at, now)) = last.as_ref()
            && !afresh
            && at.elapsed() < FRESH
        {
            return now.clone();
        }
        let system = self.system();
        let displays = self
            .computer
            .computer()
            .ok()
            .and_then(|c| c.displays().ok());
        let now = Now {
            load: system.load().ok(),
            power: system.power().ok(),
            disk: system.disk().ok(),
            displays: displays.unwrap_or_default(),
            zone: crate::local_time::zone(),
        };
        *last = Some((Instant::now(), now.clone()));
        now
    }

    /// The build, its updates and how long it has run.
    fn app_now(&self) -> App {
        let (version, commit) = self.about.build.get().cloned().unwrap_or_default();
        App {
            version: if version.is_empty() {
                WORKSPACE.to_owned()
            } else {
                version
            },
            commit,
            update: self.updater.as_ref().map(desk_update::Updater::status),
            running: self.about.since.elapsed(),
        }
    }

    /// The facts of a turn of hers, after the others: what she lives in and what it runs on.
    pub(crate) fn with_about(&self, context: Option<TurnContext>) -> Option<TurnContext> {
        let mut context = context.unwrap_or(TurnContext {
            facts: None,
            episodes: None,
            working: None,
            work: None,
        });
        let app = self.app_now();
        let machine = self.machine_kept();
        let now = self.now_read(false);
        let facts = context.facts.get_or_insert_with(Vec::new);
        facts.retain(|fact| !fact.id.starts_with("desk.about."));
        facts.push(ContextFact {
            id: APP_FACT.to_owned(),
            text: app_line(&app),
        });
        if let Some(text) = computer_line(machine.as_ref(), &now) {
            facts.push(ContextFact {
                id: COMPUTER_FACT.to_owned(),
                text,
            });
        }
        Some(context)
    }

    /// `desk.about.read`'s answer, read afresh.
    fn about_answer(&self) -> Value {
        let app = self.app_now();
        let machine = self.machine_kept();
        let now = self.now_read(true);
        let wifi = self.system().wifi().ok().flatten().map(|wifi| {
            let mut out = json!({ "on": wifi.on });
            if let Some(network) = wifi.network {
                out["network"] = json!(network);
            }
            out
        });
        let started = rfc3339_millis(self.about.started);
        answer(&app, &started, machine.as_ref(), &now, wifi)
    }

    /// Answer `desk.about.read` on a thread of its own. False for any other command.
    pub(crate) fn invoke_about(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if provider != PROVIDER || data.id != READ {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let data = data.clone();
        std::thread::spawn(move || reply(&core, &data));
        true
    }
}

/// Read and answer one invocation, as its provider would.
fn reply(core: &Arc<Core>, data: &CmdInvokedData) {
    let given = data.args.as_ref().is_some_and(|args| !args.is_empty());
    let (result, error) = if given {
        let message = format!("{READ} takes no arguments");
        let code = CommandFailureCode::Failed;
        (None, Some(CommandFailure { code, message }))
    } else {
        (Some(core.about_answer()), None)
    };
    let params = CmdAnswerParams {
        invocation_id: data.invocation_id.clone(),
        result,
        error,
        focus: None,
        gist: None,
    };
    // Cancelled meanwhile: nobody waits for the answer.
    let _ = core.cmd_answer(PROVIDER, params);
}
