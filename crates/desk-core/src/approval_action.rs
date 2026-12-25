//! What an approval is about (ADR 0078): the agent's call (`fs.write`, `proc.spawn`, `net.fetch`,
//! `cmd.invoke`, `memory.remember`, `computer.*`, `system.act`; a command line Eris runs in her
//! folder is a `proc.spawn`), its target, what a `task` answer approves for the rest of the
//! conversation and what an `always` answer keeps (ADR 0464), and the `perm.approval` it shows, with
//! its preview (`approval_preview`).

use std::collections::BTreeMap;
use std::path::Path;

use desk_bridge::{
    ApprovalAction, ApprovalRisk, CmdInvokePermission, PermApprovalData, Permission,
    ProcSpawnPermission,
};
use serde_json::{Map, Value};

use crate::approval_preview::{
    command_preview, fact_preview, input_preview, url_preview, write_preview,
};
use crate::approval_provider::TERMINAL_RUN;
use crate::approvals::Asks::{self, Each};
use crate::core_app_build::approval as build;
use crate::perm::Target;
use crate::work::Asked;

/// An agent's call that may need the person's approval, with what its preview is made of.
pub(crate) enum Action<'a> {
    Write {
        path: &'a str,
        file: &'a Path,
        bytes: &'a [u8],
    },
    Spawn {
        command: &'a str,
        args: &'a [String],
        /// The folder it starts in, as the call names it; the home folder when absent.
        cwd: Option<&'a str>,
        /// The variables the call sets on top of the desk's.
        env: Option<&'a BTreeMap<String, String>>,
    },
    /// A command line Eris runs in her conversation's folder (ADR 0892).
    Line(&'a Asked),
    Fetch {
        method: &'a str,
        url: &'a str,
    },
    Invoke {
        id: &'a str,
        args: Option<&'a Map<String, Value>>,
    },
    /// memory.remember: a fact to keep in the person's memory (ADR 0096).
    Remember {
        text: &'a str,
    },
    Web {
        view: &'a str,
        site: &'a str,
        summary: &'a str,
        detail: Option<&'a str>,
        risk: Option<ApprovalRisk>,
        asks: Asks,
    },
    /// An act on the computer (ADR 0123): its method, the app it reaches (`app`, its bundle id when
    /// known; `label`, its name in words) and what it does in words.
    Computer {
        method: ApprovalAction,
        app: Option<&'a str>,
        name: Option<&'a str>,
        label: &'a str,
        summary: &'a str,
        /// The whole text it types, when the summary cuts it (ADR 0896).
        detail: Option<&'a str>,
        /// What it may cost: why the card asks every time.
        risk: Option<ApprovalRisk>,
        /// For what a yes to it stands, or that it may need none (ADR 0974).
        asks: Asks,
    },
    /// system.act (ADR 0465): an agent's restart, shut-down or log-out, or (ADR 0470) the lock, sleep
    /// or display sleep `endue.system` runs for it when the person's line did not ask for it, by its
    /// name; its scope's groups were checked before. Approved once at a time, never for a task or
    /// always. `note`, what the card says besides (ADR 0471: Wi-Fi off on a remote brain).
    System {
        act: &'a str,
        note: Option<&'a str>,
    },
}

/// The commands of the built-ins that end the person's work (ADR 0470) or delete it for good
/// (emptying the Trash, ADR 0662): an agent's call waits for the person every time, at every
/// approval level, once at a time.
pub(crate) const ENDS_WORK: [&str; 4] = [
    "endue.system.restart",
    "endue.system.shut-down",
    "endue.system.log-out",
    "endue.computer.empty-trash",
];

impl<'a> Action<'a> {
    /// Whether this call ends the person's work: an agent's restart, shut-down or log-out, as a
    /// command of `endue.system` or as system.act.
    pub(crate) fn ends_work(&self) -> bool {
        match self {
            Self::Invoke { id, .. } => ENDS_WORK.contains(id),
            Self::System { act, .. } => matches!(*act, "restart" | "shut-down" | "log-out"),
            _ => false,
        }
    }

    /// Whether a `task` answer can be narrowed to this act's one target (`task_scope`): a computer
    /// act that reaches no known app cannot, so it is offered and approved once at a time, and a
    /// task answer never covers every app (ADR 0367). A Terminal run narrows to its one program
    /// (ADR 0464).
    pub(crate) fn narrows(&self) -> bool {
        if self.every_time() {
            return false;
        }
        if let Self::Invoke {
            id: TERMINAL_RUN,
            args,
        } = self
        {
            return terminal_program(*args).is_some();
        }
        if self.ends_work() {
            return false;
        }
        !matches!(
            self,
            Self::Computer { app: None, .. }
                | Self::Computer {
                    method: ApprovalAction::ComputerAppsQuit,
                    ..
                }
                | Self::Computer { asks: Each, .. }
                | Self::System { .. }
        ) && !matches!(
            self,
            Self::Web { site: "", .. } | Self::Web { asks: Each, .. }
        )
    }

    /// Whether it waits for the person every time, whatever the level, an always grant or a
    /// conversation answer: a calendar batch that deletes or tells someone (ADR 0481), a command
    /// line that cannot be taken back (ADR 0892), a forced quit, which loses what the app has not
    /// saved (ADR 0931), and an app handed to a coding agent, which spends their usage (ADR 0952).
    pub(crate) fn every_time(&self) -> bool {
        match self {
            Self::Invoke { id, args } => {
                build::every_time(id) || crate::calendar_writes::every_time(id, *args)
            }
            Self::Line(asked) => asked.once(),
            Self::Computer { method, risk, .. } => {
                *method == ApprovalAction::ComputerAppsQuit && *risk == Some(ApprovalRisk::Delete)
            }
            _ => false,
        }
    }

    /// The scope an `always` answer keeps as an always grant of the agent, when this act can take
    /// one (ADR 0464): what a task answer narrows to, a Terminal run's one program as a
    /// `proc:spawn` scope. Never an act on the computer, a spawn that sets variables (they can make
    /// the same program do something else) or a site the desk cannot name exactly.
    pub(crate) fn always_scope(&self, scope: &Permission) -> Option<Permission> {
        match self {
            Self::Computer { .. } | Self::System { .. } | Self::Line(_) => None,
            _ if self.ends_work() => None,
            Self::Spawn { env: Some(env), .. } if !env.is_empty() => None,
            Self::Invoke {
                id: TERMINAL_RUN,
                args,
            } => terminal_program(*args).map(|program| {
                Permission::ProcSpawn(ProcSpawnPermission {
                    permission: Default::default(),
                    commands: vec![program.to_owned()],
                    pty: None,
                    unconfined: None,
                })
            }),
            Self::Web { .. } if !matches!(scope, Permission::WebControl(w) if w.hosts.is_some()) => {
                None
            }
            _ => self.narrows().then(|| self.task_scope(scope)),
        }
    }

    pub(crate) fn page(&self) -> Option<(&'a str, &'a str)> {
        match *self {
            Self::Web { view, site, .. } => Some((view, site)),
            _ => None,
        }
    }

    pub(crate) fn allowance_app(&self) -> Option<(&'a str, &'a str)> {
        match *self {
            Self::Computer {
                app: Some(app),
                name: Some(name),
                ..
            } if self.narrows() => Some((app, name)),
            _ => None,
        }
    }

    pub(crate) fn kind(&self) -> ApprovalAction {
        match self {
            Self::Write { .. } => ApprovalAction::FsWrite,
            Self::Spawn { .. } | Self::Line(_) => ApprovalAction::ProcSpawn,
            Self::Fetch { .. } => ApprovalAction::NetFetch,
            Self::Invoke { .. } => ApprovalAction::CmdInvoke,
            Self::Remember { .. } => ApprovalAction::MemoryRemember,
            Self::Web { .. } => ApprovalAction::WebAct,
            Self::Computer { method, .. } => *method,
            Self::System { .. } => ApprovalAction::SystemAct,
        }
    }

    pub(crate) fn target(&self) -> Target<'a> {
        match *self {
            Self::Write { path, .. } => Target::Path(path),
            Self::Spawn { command, .. } => Target::Command(command),
            Self::Line(asked) => Target::Path(asked.folder()),
            Self::Fetch { url, .. } => Target::Url(url),
            Self::Invoke { id, .. } => Target::CommandId(id),
            Self::Remember { .. } => Target::None,
            Self::Web { site, .. } => Target::Url(site),
            Self::Computer { app, .. } => Target::App(app),
            Self::System { .. } => Target::None,
        }
    }

    pub(crate) fn target_text(&self) -> &'a str {
        match *self {
            Self::Write { path, .. } => path,
            Self::Spawn { command, .. } => command,
            Self::Line(asked) => asked.runs(),
            Self::Fetch { url, .. } => url,
            Self::Invoke { id, .. } => id,
            Self::Remember { text } => text,
            Self::Web { site, .. } => {
                if site.is_empty() {
                    "the current page"
                } else {
                    site
                }
            }
            Self::Computer { label, .. } => label,
            Self::System { act, .. } => act,
        }
    }

    /// The method name, as the log and the messages say it.
    pub(crate) fn method(&self) -> &'static str {
        match self.kind() {
            ApprovalAction::FsWrite => "fs.write",
            ApprovalAction::ProcSpawn => "proc.spawn",
            ApprovalAction::NetFetch => "net.fetch",
            ApprovalAction::CmdInvoke => "cmd.invoke",
            ApprovalAction::WebAct => "web.act",
            ApprovalAction::MemoryRemember => "memory.remember",
            ApprovalAction::ComputerInputClick => "computer.input.click",
            ApprovalAction::ComputerInputMove => "computer.input.move",
            ApprovalAction::ComputerInputDrag => "computer.input.drag",
            ApprovalAction::ComputerInputScroll => "computer.input.scroll",
            ApprovalAction::ComputerInputType => "computer.input.type",
            ApprovalAction::ComputerInputKeys => "computer.input.keys",
            ApprovalAction::ComputerAxPerform => "computer.ax.perform",
            ApprovalAction::ComputerAxSet => "computer.ax.set",
            ApprovalAction::ComputerAppsLaunch => "computer.apps.launch",
            ApprovalAction::ComputerAppsActivate => "computer.apps.activate",
            ApprovalAction::ComputerAppsQuit => "computer.apps.quit",
            ApprovalAction::ComputerDo => "computer.do",
            ApprovalAction::ComputerWindowsAct => "computer.windows.act",
            ApprovalAction::ComputerPlan => "computer.plan",
            ApprovalAction::ComputerFilesOpen => "computer.files.open",
            ApprovalAction::ComputerPagesOpen => "computer.pages.open",
            ApprovalAction::SystemAct => "system.act",
        }
    }

    /// What else a `task` answer holds to besides its scope: a spawn's folder and the variables it
    /// sets, so "Allow for this task" never covers a spawn in another folder or with other variables
    /// than the one the person saw; a line's programs and what it reaches.
    pub(crate) fn context(&self) -> Option<String> {
        if let Self::Invoke {
            id: TERMINAL_RUN,
            args,
        } = self
        {
            return terminal_program(*args).map(str::to_owned);
        }
        if let Self::Line(asked) = self {
            return Some(asked.context());
        }
        let Self::Spawn { cwd, env, .. } = self else {
            return None;
        };
        let set: Vec<String> = env
            .iter()
            .flat_map(|e| e.iter())
            .map(|(name, value)| format!("{name}={value}"))
            .collect();
        Some(format!("{}\0{}", cwd.unwrap_or("~"), set.join("\0")))
    }

    /// What a `task` answer approves for the rest of the task: a write's or a fetch's scope, the one
    /// command of a spawn, the one id of a command, the one app of a computer act.
    pub(crate) fn task_scope(&self, scope: &Permission) -> Permission {
        match (self, scope) {
            (Self::Computer { app: Some(app), .. }, Permission::ComputerControl(s)) => {
                let mut one = s.clone();
                one.apps = Some(vec![(*app).to_owned()]);
                Permission::ComputerControl(one)
            }
            (Self::Spawn { command, .. }, Permission::ProcSpawn(s)) => {
                let mut one = s.clone();
                one.commands = vec![(*command).to_owned()];
                Permission::ProcSpawn(one)
            }
            (Self::Invoke { id, .. }, _) => Permission::CmdInvoke(CmdInvokePermission {
                permission: Default::default(),
                ids: vec![(*id).to_owned()],
            }),
            _ => scope.clone(),
        }
    }

    pub(crate) fn data(
        &self,
        caller: &str,
        scope: &Permission,
        id: &str,
        task: Option<&str>,
    ) -> PermApprovalData {
        let (preview, size) = match *self {
            Self::Write { path, file, bytes } => {
                (write_preview(path, file, bytes), Some(bytes.len() as u64))
            }
            Self::Spawn {
                command,
                args,
                cwd,
                env,
            } => (Some(command_preview(command, args, cwd, env)), None),
            Self::Line(asked) => (Some(asked.preview()), None),
            Self::Fetch { method, url } => (Some(url_preview(method, url)), None),
            Self::Invoke { id, args } => (Some(build::preview(id, args)), None),
            Self::Remember { text } => (Some(fact_preview(text)), None),
            Self::System { note, .. } => (note.map(|note| input_preview(note, None)), None),
            Self::Computer {
                summary, detail, ..
            }
            | Self::Web {
                summary, detail, ..
            } => (Some(input_preview(summary, detail)), None),
        };
        let risk = match self {
            Self::Computer { risk, .. } | Self::Web { risk, .. } => *risk,
            Self::System { act: "record", .. } => Some(ApprovalRisk::Record),
            _ => None,
        };
        let work = match self {
            Self::Line(asked) => Some(asked.data()),
            _ => None,
        };
        PermApprovalData {
            approval_id: id.to_owned(),
            caller: caller.to_owned(),
            action: self.kind(),
            permission: scope.clone(),
            target: self.target_text().to_owned(),
            preview,
            size,
            task: task.map(str::to_owned),
            turn: None,
            until_stop_app: None,
            always: None,
            risk,
            work,
        }
    }
}

/// The one program a Terminal run starts, as its args name it (`command`, without arguments).
pub(crate) fn terminal_program(args: Option<&Map<String, Value>>) -> Option<&str> {
    args?
        .get("command")?
        .as_str()
        .filter(|program| !program.trim().is_empty())
}

#[cfg(test)]
#[path = "approval_action_tests.rs"]
mod tests;
