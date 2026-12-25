//! computer.replays.* (ADR 0831): the replays kept, one replay's steps and frames, one frame's PNG,
//! saving one as a video and forgetting them. Each needs computer:see without apps, as a replay
//! pictures any app; saving and forgetting are the person's, never an agent's.

use std::fs;
use std::path::Path;

use base64::Engine as _;
use desk_bridge::{
    BridgeError, ComputerReplayParams, ComputerReplaysExportParams, ComputerReplaysForgetParams,
    ComputerReplaysForgetResult, ComputerReplaysFrameParams, ComputerReplaysFrameResult,
    ComputerReplaysListResult, ComputerSeeParams, ComputerSeePermission, ErrorCode, Permission,
};

use crate::agents::agent_of;
use crate::handler::{Answer, Core, denied, error, json};
use crate::perm::{Denied, Target};

impl Core {
    /// The scope must be computer:see over every app, and the caller hold it. What is still written of
    /// the acts so far is in them then (ADR 0979).
    fn see_replays(&self, caller: &str, scope: ComputerSeePermission) -> Result<(), BridgeError> {
        if scope.apps.is_some() {
            let only = "replays picture any app: ask with computer:see without apps";
            return Err(error(ErrorCode::InvalidParams, only.to_owned()));
        }
        self.check(caller, &Permission::ComputerSee(scope), &Target::None)?;
        self.computer.after.kept();
        Ok(())
    }

    /// An agent may read replays, never save or forget them: they are the person's record.
    fn persons_own(&self, caller: &str, scope: &ComputerSeePermission) -> Result<(), BridgeError> {
        if agent_of(caller).is_none() {
            return Ok(());
        }
        Err(denied(Denied {
            permission: Permission::ComputerSee(scope.clone()),
            reason: "only the person saves or forgets a replay".to_owned(),
        }))
    }

    pub(crate) fn replays_list(&self, caller: &str, params: ComputerSeeParams) -> Answer {
        self.see_replays(caller, params.scope)?;
        let replays = self.kept_replays().into_iter().map(|k| k.replay.replay);
        json(ComputerReplaysListResult {
            replays: replays.collect(),
        })
    }

    pub(crate) fn replays_get(&self, caller: &str, params: ComputerReplayParams) -> Answer {
        self.see_replays(caller, params.scope)?;
        json(self.kept_replay(&params.id)?.1.replay)
    }

    pub(crate) fn replays_frame(&self, caller: &str, params: ComputerReplaysFrameParams) -> Answer {
        self.see_replays(caller, params.scope)?;
        let (dir, kept) = self.kept_replay(&params.id)?;
        let gone = || error(ErrorCode::NotFound, format!("no frame {}", params.frame));
        let frame = (kept.replay.frames.iter())
            .find(|f| f.n == params.frame)
            .ok_or_else(gone)?;
        let png = fs::read(dir.join(format!("{:04}.png", frame.n))).map_err(|_| gone())?;
        json(ComputerReplaysFrameResult {
            image: base64::engine::general_purpose::STANDARD.encode(png),
            media_type: Default::default(),
            width: frame.width,
            height: frame.height,
        })
    }

    pub(crate) fn replays_forget(
        &self,
        caller: &str,
        params: ComputerReplaysForgetParams,
    ) -> Answer {
        self.persons_own(caller, &params.scope)?;
        self.see_replays(caller, params.scope)?;
        let _held = self.computer.replay_lock.hold();
        let ids: Vec<String> = match params.id {
            Some(id) => vec![self.kept_replay(&id)?.1.replay.replay.id],
            None => (self.kept_replays().into_iter())
                .map(|k| k.replay.replay.id)
                .collect(),
        };
        let Some(dir) = self.replays_dir() else {
            return json(ComputerReplaysForgetResult { forgot: 0 });
        };
        let forgot = ids
            .iter()
            .filter(|id| fs::remove_dir_all(dir.join(id)).is_ok())
            .count();
        json(ComputerReplaysForgetResult {
            forgot: u64::try_from(forgot).unwrap_or(u64::MAX),
        })
    }

    pub(crate) fn replays_export(
        &self,
        caller: &str,
        params: ComputerReplaysExportParams,
    ) -> Answer {
        self.persons_own(caller, &params.scope)?;
        self.see_replays(caller, params.scope)?;
        let (dir, kept) = self.kept_replay(&params.id)?;
        let mask = params.mask != Some(false);
        json(super::export::export(
            &dir,
            &kept,
            mask,
            self.home(),
            self.clock.now(),
        )?)
    }

    /// The replay `id` as a video at `path`, addresses and amounts hidden, for the person's own
    /// messenger chat (ADR 0960); how many seconds it lasts.
    pub(crate) fn film_replay(&self, id: &str, path: &Path) -> Result<f64, BridgeError> {
        self.computer.after.kept();
        let (dir, kept) = self.kept_replay(id)?;
        super::export::film(&dir, &kept, true, path)
    }
}
