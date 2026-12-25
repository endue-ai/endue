//! Who a confined program runs for (ADR 0590): its holder, under whose name its refusals go to the
//! `perm` log, whose grants it reaches and who may let it run unconfined. Whatever its policy says,
//! the desk's own folders stay out of its reach. A program that failed after the sandbox refused it
//! something no grant allows (`Refusal::Other`) is offered to run unconfined, on the card an MCP
//! server that cannot work confined gets (ADR 0505).

use std::path::PathBuf;
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use desk_bridge::{GrantDuration, Permission, ProcSpawnPermission};
use desk_confine::{Confine, Ears, OnRefusal, Policy, Refusal};

use crate::handler::Core;

/// The refusals no grant allows that a confined program heard, the newest last.
pub(crate) type Heard = Arc<Mutex<Vec<String>>>;

/// How many such refusals are kept for the card.
const HEARD_MAX: usize = 5;

/// How long after a failed program the card waits: the system log reaches the desk a little
/// after the program ended.
const OFFER_AFTER: Duration = Duration::from_millis(1200);

/// The desk's data folder, inside the person's (macOS) `Application Support`.
const DESK_DATA: &str = "Library/Application Support/ai.endue.desktop";

/// A program that works in a conversation's folder (ADR 0892): its policy, what hears its refusals
/// and what they are told to, which answers whether one is news and so goes to the log.
pub(crate) struct WorkConfine {
    pub(crate) holder: &'static str,
    pub(crate) policy: Policy,
    pub(crate) ears: Arc<Ears>,
    pub(crate) news: Box<dyn Fn(&Refusal) -> bool + Send + Sync>,
}

impl Core {
    pub(crate) fn confine_work(&self, work: WorkConfine) -> Confine {
        let WorkConfine {
            holder,
            mut policy,
            ears,
            news,
        } = work;
        policy.deny.extend(self.desk_folders());
        let core = self.me.get().cloned().unwrap_or_default();
        let on_refusal: OnRefusal = Arc::new(move |refusal| {
            if news(&refusal)
                && let Some(core) = core.upgrade()
            {
                core.log_confined_refusal(holder, &refusal);
            }
        });
        Confine {
            policy,
            home: self.home().to_path_buf(),
            on_refusal,
            ears: Some(ears),
        }
    }

    /// `policy` for a process confined as `holder`: the desk's own folders denied, and each
    /// refusal on the `perm` log under `holder`.
    pub fn confine_as(self: &Arc<Self>, holder: &str, policy: Policy) -> Confine {
        self.confine_for(holder, policy, Arc::downgrade(self)).0
    }

    /// `confine_as` through the core as shared (`route_tools`), with what it heard that no grant
    /// allows.
    pub(crate) fn confine_heard(&self, holder: &str, policy: Policy) -> (Confine, Heard) {
        let core = self.me.get().cloned().unwrap_or_default();
        self.confine_for(holder, policy, core)
    }

    fn confine_for(&self, holder: &str, mut policy: Policy, core: Weak<Self>) -> (Confine, Heard) {
        for folder in self.desk_folders() {
            if !policy.deny.contains(&folder) {
                policy.deny.push(folder);
            }
        }
        let heard = Heard::default();
        let kept = Arc::clone(&heard);
        let owner = holder.to_owned();
        let on_refusal: OnRefusal = Arc::new(move |refusal| {
            if let Some(core) = core.upgrade() {
                core.log_confined_refusal(&owner, &refusal);
            }
            if let Refusal::Other(what) = refusal {
                let mut kept = kept.lock().unwrap_or_else(|p| p.into_inner());
                kept.push(what);
                let len = kept.len();
                if len > HEARD_MAX {
                    kept.drain(..len - HEARD_MAX);
                }
            }
        });
        let confine = Confine {
            policy,
            home: self.home().to_path_buf(),
            on_refusal,
            ears: None,
        };
        (confine, heard)
    }

    /// What no confined program reaches: the desk's data folder (its grants, its keys, the runs'
    /// records), every folder `fs.*` keeps as the desk's own (`~/.desk` with init.yaml, whose
    /// allowlists cap the agents, and the data folder where the desk was started with another),
    /// the local agents' copies when kept elsewhere, and the desk's socket. A confined program
    /// reaches no less than a bridge call of its holder would be refused.
    fn desk_folders(&self) -> Vec<PathBuf> {
        let mut folders = vec![self.home().join(DESK_DATA)];
        for dir in &self.private_dirs {
            if !folders.contains(dir) {
                folders.push(dir.clone());
            }
        }
        let agents = self.local_agents.as_ref();
        let data = agents.and_then(|a| a.options.data.as_deref());
        folders.extend(data.and_then(|d| d.parent()).map(PathBuf::from));
        let socket = desk_env::DESK_SOCKET.get();
        folders.extend(socket.filter(|s| !s.as_os_str().is_empty()));
        folders
    }

    /// Whether `holder` was let run `command` unconfined: it holds a lasting `proc:spawn` grant
    /// with `unconfined` that covers it, and, for an app, its manifest declares one.
    pub(crate) fn runs_unconfined(&self, holder: &str, command: &str) -> bool {
        let scope = unconfined_scope(command);
        !self.undeclared(holder, &scope) && self.lasting_grant(holder, &scope).is_some()
    }

    /// A confined program of `holder` running `command` failed: when the sandbox refused it
    /// something no grant allows, ask the person whether it may run unconfined from now on.
    pub(crate) fn offer_unconfined(&self, holder: &str, command: &str, heard: &Heard) {
        let Some(core) = self.me.get().cloned() else {
            return;
        };
        let (holder, command, heard) = (holder.to_owned(), command.to_owned(), Arc::clone(heard));
        let _ = std::thread::Builder::new()
            .name("desk-confine-offer".to_owned())
            .spawn(move || {
                std::thread::sleep(OFFER_AFTER);
                let refused = std::mem::take(&mut *heard.lock().unwrap_or_else(|p| p.into_inner()));
                let Some(core) = core.upgrade() else {
                    return;
                };
                if refused.is_empty() || core.runs_unconfined(&holder, &command) {
                    return;
                }
                let reason = unconfined_reason(&command, &refused);
                let scope = unconfined_scope(&command);
                let _ = core.ask(&holder, &scope, &reason, GrantDuration::Always);
            });
    }
}

/// The scope that lets `command` run unconfined.
pub(crate) fn unconfined_scope(command: &str) -> Permission {
    Permission::ProcSpawn(ProcSpawnPermission {
        permission: Default::default(),
        commands: vec![command.to_owned()],
        pty: None,
        unconfined: Some(true),
    })
}

/// What the card says, as an MCP server's does.
fn unconfined_reason(command: &str, refused: &[String]) -> String {
    format!(
        "{command} cannot work confined to what it was granted: the sandbox refused it {}, which \
         no grant allows. Run it unconfined? It will run with your full rights: every file you can \
         open, every host and your other apps' data, as any program you start yourself.",
        refused.join(", ")
    )
}
