//! The folder a conversation works in, as the person gives and takes it: `work.get`, `work.set` and
//! `work.clear`, which only the person's own surfaces call, and the question Eris asks for one. What
//! nobody works in as a whole is refused to both: a disk, the home folder or one above it, the
//! system's folders, those that hold keys, and the desk's own.

use std::path::Path;

use desk_bridge::{
    BrainConversePermission, BridgeError, BridgeEvent, ErrorCode, Grant, GrantChange,
    GrantDuration, Permission, WorkAccess, WorkChangedData, WorkChangedEvent, WorkClearParams,
    WorkClearResult, WorkFolder, WorkGetParams, WorkGetResult, WorkSetParams, WorkSetResult,
};
use desk_work::Folder;

use super::{ERIS, store, work_scope};
use crate::agent_run_fields::work_tree;
use crate::conversations_turn::now;
use crate::conversations_work::Work;
use crate::core_perm::{Decision, refusal};
use crate::handler::{Answer, Core, denied, error, json};
use crate::perm::{Denied, Target, covers};
use crate::prompt_text::{plain_reason, plain_scope};

/// The runtime, which shows the folder and hears that it changed.
pub(super) const RUNTIME: &str = "desk";
/// The most folders worked in before that `work.get` answers.
const RECENT: usize = 8;
/// Folders of the system, with all that is in them.
const SYSTEM: [&str; 12] = [
    "/Applications",
    "/Library",
    "/System",
    "/bin",
    "/boot",
    "/dev",
    "/etc",
    "/private/etc",
    "/proc",
    "/sbin",
    "/sys",
    "/usr",
];
/// Folders in the home folder that hold keys, logins and other programs' data, with all in them.
const KEYS: [&str; 6] = [".aws", ".docker", ".gnupg", ".kube", ".ssh", "Library"];

impl Core {
    /// Whether `caller` is the person at the desk: the runtime, or the built-in Eris app.
    pub(super) fn at_the_desk(
        &self,
        caller: &str,
        scope: BrainConversePermission,
    ) -> Result<(), BridgeError> {
        self.check(caller, &Permission::BrainConverse(scope), &Target::None)?;
        if caller == RUNTIME || self.trusted_builtin(caller, "endue.eris") {
            return Ok(());
        }
        let only = "only the person gives Eris a folder, at the desk".to_owned();
        Err(error(ErrorCode::PermissionDenied, only))
    }

    pub(crate) fn eris_work_get(&self, caller: &str, params: WorkGetParams) -> Answer {
        self.at_the_desk(caller, params.scope)?;
        let recent = store(&self.conversations).worked_in();
        let recent = recent.iter().map(|work| self.described_folder(work));
        json(WorkGetResult {
            folder: self.folder_now(),
            recent: recent
                .filter(|folder| folder.missing != Some(true))
                .take(RECENT)
                .collect(),
            confined: self.confines_work(),
            runs: self.work_runs(),
        })
    }

    /// The person chose the folder: that is the permission, and nothing is asked.
    pub(crate) fn eris_work_set(&self, caller: &str, params: WorkSetParams) -> Answer {
        self.at_the_desk(caller, params.scope)?;
        let (folder, _) = self.workable(&params.path)?;
        let scope = work_scope(&folder, params.access);
        if let Some(why) = self.capped(ERIS, &scope) {
            return Err(denied(Denied {
                reason: refusal(ERIS, Some(why)),
                permission: scope,
            }));
        }
        let conversation = store(&self.conversations).current_or_new(now());
        let work = Work {
            folder,
            access: params.access,
        };
        if store(&self.conversations).work_of(&conversation) != Some(&work) {
            self.leave_folder(&conversation, None);
        }
        let keep = params.keep == Some(true);
        if params.keep == Some(false) {
            self.end_grants(|grant| {
                grant.duration == GrantDuration::Always && covers(&grant.permission, &scope)
            });
        }
        let held = self.lasting_grant(ERIS, &scope);
        if held.is_none_or(|grant| keep && grant.duration != GrantDuration::Always) {
            let duration = if keep {
                GrantDuration::Always
            } else {
                GrantDuration::Session
            };
            self.grant_for(ERIS, scope, duration);
        }
        self.work_in(&conversation, Some(work.clone()));
        json(WorkSetResult {
            folder: self.described_folder(&work),
        })
    }

    pub(crate) fn eris_work_clear(&self, caller: &str, params: WorkClearParams) -> Answer {
        self.at_the_desk(caller, params.scope)?;
        let conversation = store(&self.conversations).current().map(str::to_owned);
        let cleared = conversation.is_some_and(|id| {
            self.leave_folder(&id, None);
            self.work_in(&id, None)
        });
        json(WorkClearResult { cleared })
    }

    /// Ask the person for `work`, for `why`, unless what they allowed covers it already. The answer
    /// says why not, in words for Eris.
    pub(super) fn ask_for_folder(&self, work: &Work, why: &str) -> Result<(), String> {
        let scope = work_scope(&work.folder, work.access);
        if self.lasting_grant(ERIS, &scope).is_some() {
            return Ok(());
        }
        // The person must read which folder it is.
        plain_scope(&scope).map_err(|why| why.message)?;
        let why = plain_reason(why);
        let asked = self.ask(ERIS, &scope, &why, GrantDuration::Session);
        match asked.map_err(|why| why.message)? {
            // Allowed once is for this work, which is more than one call.
            Decision::Granted(grant) if grant.duration == GrantDuration::Once => {
                self.permissions().revoke_any(&grant.grant_id);
                self.changed(ERIS, &grant.grant_id, GrantChange::Expired);
                self.grant_for(ERIS, scope, GrantDuration::Session);
                Ok(())
            }
            Decision::Granted(_) => Ok(()),
            Decision::Refused(why) => Err(format!(
                "{}; do not ask for this folder again unless the person brings it up",
                refusal(ERIS, why)
            )),
        }
    }

    /// Conversation `id` works in `work` from now on (none ends it); whether that is a change. The
    /// runtime and the conversation's going turns hear of it.
    pub(super) fn work_in(&self, id: &str, work: Option<Work>) -> bool {
        let changed = store(&self.conversations).set_work(id, work);
        if changed {
            self.work.folder_changed(id);
            self.tell_folder();
        }
        changed
    }

    /// What the person allowed for the session on the folder conversation `id` has goes, but for
    /// what covers `next`, which it works in from now on; its programs end with the folder.
    pub(crate) fn leave_folder(&self, id: &str, next: Option<&Work>) {
        let Some(had) = store(&self.conversations).work_of(id).cloned() else {
            return;
        };
        if next.is_none_or(|next| next.folder != had.folder) {
            self.leave_programs(id);
        }
        if next.is_none() {
            self.work.seen.forget(id);
        }
        let had = work_scope(&had.folder, WorkAccess::Read);
        let next = next.map(|next| work_scope(&next.folder, next.access));
        self.end_grants(|grant| {
            grant.duration != GrantDuration::Always
                && covers(&grant.permission, &had)
                && !(next.as_ref()).is_some_and(|next| covers(&grant.permission, next))
        });
    }

    /// Her permissions for folders that `these` names go.
    fn end_grants(&self, these: impl Fn(&Grant) -> bool) {
        let of_folders = |grant: &Grant| matches!(grant.permission, Permission::FsWork(_));
        let grants = self.permissions().grants(ERIS);
        for grant in grants.iter().filter(|one| of_folders(one) && these(one)) {
            self.permissions().revoke_any(&grant.grant_id);
            self.changed(ERIS, &grant.grant_id, GrantChange::Revoked);
        }
    }

    /// `work.changed` to the runtime, with the folder `brain.say`'s conversation works in now.
    pub(crate) fn tell_folder(&self) {
        let data = WorkChangedData {
            folder: self.folder_now(),
        };
        let event = WorkChangedEvent {
            event: Default::default(),
            data,
        };
        (self.events()).publish_to(vec![RUNTIME.to_owned()], BridgeEvent::WorkChanged(event));
    }

    /// The folder `brain.say`'s conversation works in.
    fn folder_now(&self) -> Option<WorkFolder> {
        let work = {
            let kept = store(&self.conversations);
            kept.current().and_then(|id| kept.work_of(id).cloned())
        };
        work.map(|work| self.described_folder(&work))
    }

    /// `work` as people are shown it.
    pub(super) fn described_folder(&self, work: &Work) -> WorkFolder {
        let at = self.resolve(&work.folder).ok().filter(|at| at.is_dir());
        let scope = work_scope(&work.folder, work.access);
        let kept = (self.permissions().grants(ERIS).iter()).any(|grant| {
            grant.duration == GrantDuration::Always && covers(&grant.permission, &scope)
        });
        let name = work.folder.trim_end_matches('/').rsplit('/').next();
        WorkFolder {
            path: work.folder.clone(),
            name: name.unwrap_or(&work.folder).chars().take(255).collect(),
            access: work.access,
            branch: at.as_deref().and_then(work_tree).and_then(|(_, b)| b),
            kept: kept.then_some(true),
            missing: at.is_none().then_some(true),
        }
    }

    /// `path` as a folder to work in: its name in grants and where it is, or why nobody works there.
    pub(crate) fn workable(&self, path: &str) -> Result<(String, Folder), BridgeError> {
        let name = self.tilde(&self.resolve(path.trim())?);
        let at = self.resolve(&name)?;
        let folder = Folder::open(&at, self.home())
            .ok_or_else(|| error(ErrorCode::NotFound, format!("there is no folder {name}")))?;
        match self.not_workable(folder.root()) {
            Some(why) => Err(error(ErrorCode::InvalidValue, format!("{name} is {why}"))),
            None => Ok((name, folder)),
        }
    }

    fn not_workable(&self, root: &Path) -> Option<&'static str> {
        let home = desk_work::real(self.home());
        if home.starts_with(root) || root.parent().is_none() {
            return Some("a whole disk, the home folder or one above it; name a folder in it");
        }
        if volume(root) {
            return Some("a whole disk; name a folder in it");
        }
        if SYSTEM.iter().any(|dir| root.starts_with(dir)) && !root.starts_with(&home) {
            return Some("the system's own");
        }
        if KEYS.iter().any(|dir| root.starts_with(home.join(dir))) || root == home.join(".config") {
            return Some("where keys, logins and other programs' data are kept");
        }
        let own = |dir: &std::path::PathBuf| dir.starts_with(root) || root.starts_with(dir);
        (self.private_dirs.iter().any(own)).then_some("the desk's own, or holds it")
    }
}

/// Whether `root` is `/Volumes` or a disk mounted there.
fn volume(root: &Path) -> bool {
    let disks = Path::new("/Volumes");
    root == disks || root.parent() == Some(disks)
}
