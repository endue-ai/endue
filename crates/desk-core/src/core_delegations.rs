//! The delegations side of `Core` (ADR 0507): `brain.delegations.save`, `list` and `clear` under
//! `brain:converse`, over the batches the runtime's scheduler reports (`delegations.rs`).

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use desk_bridge::{
    BrainConversePermission, BrainDelegationsClearParams, BrainDelegationsClearResult,
    BrainDelegationsListParams, BrainDelegationsListResult, BrainDelegationsSaveParams,
    BrainDelegationsSaveResult, Permission,
};

use crate::delegations::Delegations;
use crate::handler::{Answer, Core, json};
use crate::perm::Target;

/// A list's page when none is asked for: the rows the work list shows at once.
const PAGE: u64 = 40;

fn lock(store: &Mutex<Delegations>) -> MutexGuard<'_, Delegations> {
    store
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Core {
    /// Keep delegated tasks in `dir` (`delegations/` in the data folder); the ones a stopped desk
    /// left queued or running are `interrupted` from now. Without it they last as long as the core.
    pub fn with_delegations_dir(self, dir: PathBuf) -> Self {
        *lock(&self.delegations) = Delegations::open(dir);
        self
    }

    fn delegating(
        &self,
        caller: &str,
        scope: BrainConversePermission,
    ) -> Result<(), desk_bridge::BridgeError> {
        self.check(caller, &Permission::BrainConverse(scope), &Target::None)
    }

    pub(crate) fn delegations_save(&self, caller: &str, p: BrainDelegationsSaveParams) -> Answer {
        self.delegating(caller, p.scope)?;
        lock(&self.delegations).save(p.tasks, crate::conversations_turn::now());
        json(BrainDelegationsSaveResult {})
    }

    pub(crate) fn delegations_list(&self, caller: &str, p: BrainDelegationsListParams) -> Answer {
        self.delegating(caller, p.scope)?;
        let fit = |n: u64| usize::try_from(n).unwrap_or(usize::MAX);
        let (offset, limit) = (p.offset.unwrap_or(0), p.limit.unwrap_or(PAGE));
        let store = lock(&self.delegations);
        let tasks = store
            .tasks()
            .skip(fit(offset))
            .take(fit(limit))
            .cloned()
            .collect();
        let end = offset.saturating_add(limit);
        let next = (fit(end) < store.tasks().count()).then_some(end);
        json(BrainDelegationsListResult { tasks, next })
    }

    pub(crate) fn delegations_clear(&self, caller: &str, p: BrainDelegationsClearParams) -> Answer {
        self.delegating(caller, p.scope)?;
        let cleared = lock(&self.delegations).clear();
        json(BrainDelegationsClearResult { cleared })
    }
}
