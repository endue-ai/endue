//! What an approval is about (ADR 0078): the agent's call (`fs.write`, `proc.spawn`, `net.fetch`,
//! `cmd.invoke`, `memory.remember`, `computer.*`, `system.act`), its target, what a `task` answer
//! approves for the rest of the conversation and what an `always` answer keeps (ADR 0464), and the
//! `perm.approval` it shows, with its preview (`approval_preview`).

use std::collections::BTreeMap;
use std::path::Path;

use desk_bridge::{
    ApprovalAction, ApprovalPreview, ApprovalPreviewKind, CmdInvokePermission, PermApprovalData,
    Permission, ProcSpawnPermission,
};
use serde_json::{Map, Value};

use crate::approval_preview::{
    args_preview, command_preview, fact_preview, url_preview, write_preview,
};
use crate::approval_provider::TERMINAL_RUN;
use crate::perm::Target;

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
        once: bool,
    },
    /// An act on the computer (ADR 0123): its method, the app it reaches (`app`, its bundle id when
    /// known; `label`, its name in words) and what it does in words.
    Computer {
        method: ApprovalAction,
        app: Option<&'a str>,
        name: Option<&'a str>,
        label: &'a str,
        summary: &'a str,
        /// Asked at every call, never for a task or an app: a verb whose tier confirms (ADR 0475).
        each: bool,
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
                | Self::Computer { each: true, .. }
                | Self::System { .. }
        ) && !matches!(
            self,
            Self::Web { site: "", .. } | Self::Web { once: true, .. }
        )
    }

    /// Whether it waits for the person every time, whatever the level, an always grant or a
    /// conversation answer: a calendar batch that deletes or tells someone (ADR 0481).
    pub(crate) fn every_time(&self) -> bool {
        matches!(self, Self::Invoke { id, args } if crate::calendar_writes::every_time(id, *args))
    }

    /// The scope an `always` answer keeps as an always grant of the agent, when this act can take
    /// one (ADR 0464): what a task answer narrows to, a Terminal run's one program as a
    /// `proc:spawn` scope. Never an act on the computer, a spawn that sets variables (they can make
    /// the same program do something else) or a site the desk cannot name exactly.
    pub(crate) fn always_scope(&self, scope: &Permission) -> Option<Permission> {
        match self {
            Self::Computer { .. } | Self::System { .. } => None,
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
            Self::Spawn { .. } => ApprovalAction::ProcSpawn,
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
            ApprovalAction::ComputerFilesOpen => "computer.files.open",
            ApprovalAction::SystemAct => "system.act",
        }
    }

    /// What else a `task` answer holds to besides its scope: a spawn's folder and the variables it
    /// sets, so "Allow for this task" never covers a spawn in another folder or with other variables
    /// than the one the person saw.
    pub(crate) fn context(&self) -> Option<String> {
        if let Self::Invoke {
            id: TERMINAL_RUN,
            args,
        } = self
        {
            return terminal_program(*args).map(str::to_owned);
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
            Self::Fetch { method, url } => (Some(url_preview(method, url)), None),
            Self::Invoke { args, .. } => (Some(args_preview(args)), None),
            Self::Remember { text } => (Some(fact_preview(text)), None),
            Self::System { note, .. } => (note.map(input_preview), None),
            Self::Computer { summary, .. } | Self::Web { summary, .. } => {
                (Some(input_preview(summary)), None)
            }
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
            until_stop_app: None,
            always: None,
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

/// An act on the computer in words, as the card shows it.
fn input_preview(text: &str) -> ApprovalPreview {
    let text = text.to_owned();
    ApprovalPreview {
        kind: ApprovalPreviewKind::Input,
        text,
        truncated: None,
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::Action;

    #[test]
    fn a_task_holds_a_spawn_to_its_folder_and_its_variables() {
        let args = ["status".to_owned()];
        let env = BTreeMap::from([("GIT_DIR".to_owned(), ".git".to_owned())]);
        let other = BTreeMap::from([("GIT_DIR".to_owned(), "elsewhere".to_owned())]);
        let spawn = |cwd: Option<&'static str>, env| Action::Spawn {
            command: "git",
            args: &args,
            cwd,
            env,
        };
        let seen = spawn(Some("~/repo"), Some(&env)).context();
        // Another value, another folder or no variables at all is another action.
        assert_ne!(spawn(Some("~/repo"), Some(&other)).context(), seen);
        assert_eq!(spawn(Some("~/repo"), Some(&env)).context(), seen);
        assert_ne!(spawn(Some("~/else"), Some(&env)).context(), seen);
        assert_ne!(spawn(Some("~/repo"), None).context(), seen);
        let write = Action::Remember { text: "x" };
        assert_eq!(write.context(), None);
    }

    #[test]
    fn a_calendar_batch_that_deletes_or_tells_someone_never_narrows() {
        let args = |value: serde_json::Value| value.as_object().cloned();
        let moved = args(serde_json::json!({ "changes": [{ "do": "update", "id": "e" }] }));
        let told = args(serde_json::json!({ "changes": [{ "do": "update" }], "tells": ["jun"] }));
        let gone = args(serde_json::json!({ "changes": [{ "do": "delete", "id": "e" }] }));
        let save = |args| Action::Invoke {
            id: "desk.calendar.save",
            args,
        };
        assert!(save(moved.as_ref()).narrows() && !save(moved.as_ref()).every_time());
        for waits in [told.as_ref(), gone.as_ref()] {
            assert!(save(waits).every_time() && !save(waits).narrows());
        }
        // Another command's args never make it wait every time.
        let other = Action::Invoke {
            id: "example.notes.delete",
            args: gone.as_ref(),
        };
        assert!(!other.every_time());
    }

    #[test]
    fn a_terminal_run_narrows_to_its_one_program() {
        let run = |args: serde_json::Value| args.as_object().cloned();
        let git = run(serde_json::json!({ "command": "git", "args": ["status"] }));
        let other = run(serde_json::json!({ "command": "git", "args": ["log"], "cwd": "~/else" }));
        let rm = run(serde_json::json!({ "command": "rm", "args": ["-rf", "x"] }));
        let none = run(serde_json::json!({ "args": ["x"] }));
        let invoke = |args| Action::Invoke {
            id: super::TERMINAL_RUN,
            args,
        };
        assert!(invoke(git.as_ref()).narrows());
        assert!(!invoke(none.as_ref()).narrows());
        // A task answer for git covers git with other args, in another folder; never rm.
        assert_eq!(
            invoke(git.as_ref()).context(),
            invoke(other.as_ref()).context()
        );
        assert_ne!(
            invoke(git.as_ref()).context(),
            invoke(rm.as_ref()).context()
        );
        let scope = desk_bridge::Permission::CmdInvoke(desk_bridge::CmdInvokePermission {
            permission: Default::default(),
            ids: vec![super::TERMINAL_RUN.to_owned()],
        });
        let kept = invoke(git.as_ref()).always_scope(&scope).unwrap();
        assert_eq!(
            serde_json::to_value(kept).unwrap(),
            serde_json::json!({ "permission": "proc:spawn", "commands": ["git"] })
        );
        assert!(invoke(none.as_ref()).always_scope(&scope).is_none());
    }
}
