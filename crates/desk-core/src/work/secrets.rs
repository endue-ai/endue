//! Files of the folder that hold secrets by their name (`.env`, keys, tokens; ADR 0892). The folder's
//! permission does not reach them: Eris sees such a file only when the person lets her see that very
//! one, and so does a program she runs. A wider grant to read, made for something else, is no yes.

use desk_bridge::{FsReadPermission, GrantChange, GrantDuration, Permission};
use desk_work::{Place, holds_secrets};

use super::ERIS;
use crate::core_perm::{Decision, refusal};
use crate::handler::Core;
use crate::prompt_text::plain_scope;

impl Core {
    /// Ask the person before Eris sees the file at `place`, when it holds secrets; the answer says why
    /// not, in words for her.
    pub(super) fn may_see(&self, place: &Place) -> Result<(), String> {
        let path = self.tilde(&place.path);
        if !holds_secrets(&place.path) || self.seen_secrets().contains(&path) {
            return Ok(());
        }
        let shown = &place.shown;
        let refused = |why: &str| {
            format!(
                "{shown} holds secrets by its name and {why}. Go on without what is in it, and do \
                 not look for it another way"
            )
        };
        let scope = Permission::FsRead(FsReadPermission {
            permission: Default::default(),
            paths: vec![path.clone()],
        });
        // The person must read which file it is, and it must be the only one.
        if path.contains(['*', '?']) || plain_scope(&scope).is_err() {
            return Err(refused("a name like that cannot be asked for"));
        }
        let asked = self.ask(ERIS, &scope, "", GrantDuration::Session);
        match asked.map_err(|why| why.message)? {
            Decision::Granted(grant) => {
                if grant.duration == GrantDuration::Once {
                    self.permissions().revoke_any(&grant.grant_id);
                    self.changed(ERIS, &grant.grant_id, GrantChange::Expired);
                }
                Ok(())
            }
            Decision::Refused(why) => Err(refused(&refusal(ERIS, why))),
        }
    }

    /// The files with secrets the person let Eris see until they take it back, each by its own name.
    pub(super) fn seen_secrets(&self) -> Vec<String> {
        let grants = self.permissions().grants(ERIS);
        let paths = grants.into_iter().filter_map(|grant| {
            let Permission::FsRead(read) = grant.permission else {
                return None;
            };
            (grant.duration != GrantDuration::Once).then_some(read.paths)
        });
        (paths.flatten())
            .filter(|path| !path.contains(['*', '?']))
            .collect()
    }
}
