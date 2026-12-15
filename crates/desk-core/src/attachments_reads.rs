//! The read a line's attached paths grant for their turn (ED-12, ADR 0485): the app that answers
//! Eris's file commands (`READER`) may read exactly those files while the turn runs, so she can
//! read past the excerpt she was sent, and the grant goes when the turn ends. A path the reader
//! could already read lastingly grants nothing new, and nothing of it is taken away.

use std::sync::Mutex;

use desk_bridge::{FsReadPermission, GrantDuration, Permission};

use crate::attachments::READER;
use crate::handler::Core;

/// A turn's read grant: the core that made it, the turn and the grant's id.
struct TurnRead {
    core: usize,
    turn: String,
    grant: String,
}

/// Every turn's read grant still in force, in every core of this process.
static READS: Mutex<Vec<TurnRead>> = Mutex::new(Vec::new());

fn reads() -> std::sync::MutexGuard<'static, Vec<TurnRead>> {
    READS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Core {
    fn me(&self) -> usize {
        std::ptr::from_ref(self).addr()
    }

    /// Grant the reader a read of exactly `paths` for a turn about to start: the grants' ids.
    pub(crate) fn grant_turn_reads(&self, paths: &[String]) -> Vec<String> {
        if paths.is_empty() || !self.registry().get(READER).is_some_and(|app| app.enabled) {
            return Vec::new();
        }
        let permission = Permission::FsRead(FsReadPermission {
            permission: Default::default(),
            paths: paths.to_vec(),
        });
        if self.lasting_grant(READER, &permission).is_some() {
            return Vec::new();
        }
        let grant = self.grant_for(READER, permission, GrantDuration::Session);
        vec![grant.grant_id]
    }

    /// Keep `grants` until turn `turn` ends.
    pub(crate) fn keep_turn_reads(&self, turn: &str, grants: Vec<String>) {
        let core = self.me();
        let kept = grants.into_iter().map(|grant| TurnRead {
            core,
            turn: turn.to_owned(),
            grant,
        });
        reads().extend(kept);
    }

    /// Turn `turn` ended: the reads its attachments granted go, and the refs its reads cited.
    pub(crate) fn end_turn_reads(&self, turn: &str) {
        self.cites.ended(turn);
        let core = self.me();
        let mut ending = Vec::new();
        reads().retain(|read| {
            let ends = read.core == core && read.turn == turn;
            if ends {
                ending.push(read.grant.clone());
            }
            !ends
        });
        let mut permissions = self.permissions();
        for grant in ending {
            permissions.revoke(READER, &grant);
        }
    }
}
