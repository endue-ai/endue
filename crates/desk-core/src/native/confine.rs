//! A native app's process runs confined (ADR 0590) to what its manifest declared and it was
//! granted: the folders of its `fs:read` and `fs:write` grants, the hosts of its `net:fetch` and
//! `net:connect` grants (asked at each connection), its own folder to read, the GPU to draw, and
//! the shell's service its frames go to. It runs unconfined only when its manifest declares
//! `proc:spawn` of its program with `unconfined` and it holds that grant. Where this system cannot
//! confine, it starts as before (ADR 0691): its process starts when the person opens one of its
//! windows and runs for the app, as an app's own spawn does, not for an agent, an MCP server or a
//! routine, whose programs wait for the person's "run it unconfined" there.

use desk_confine::{Availability, Confine, Decision, Policy, availability};
use desk_surface::env;

use super::{NativeLaunch, platform, program_for};
use crate::handler::Core;
use crate::work::repositories::keep_anywhere;

impl Core {
    /// How `launch` runs: confined to its app's grants unless the app may run its program
    /// unconfined.
    pub fn native_confined(&self, launch: &NativeLaunch) -> Decision {
        let program = self.registry().get(&launch.app).and_then(|info| {
            let native = info.manifest.as_ref()?.native.as_ref()?;
            program_for(&native.binaries, platform()).map(str::to_owned)
        });
        match program {
            Some(program) if self.runs_unconfined(&launch.app, &program) => {
                Decision::Unconfined(launch.app.clone())
            }
            _ => Decision::Confined(launch.app.clone()),
        }
    }

    /// What `launch`'s process reaches when confined.
    pub fn native_policy(&self, launch: &NativeLaunch) -> Policy {
        let core = self.me.get().cloned().unwrap_or_default();
        let mut policy = self.granted_policy(&launch.app, core, None);
        policy.own.push(launch.dir.clone());
        policy.graphics = true;
        keep_anywhere(&mut policy);
        policy
    }

    /// The confinement `launch` starts with, where this system confines and it is to be: with
    /// the shell's service named in `extra` to look up.
    #[cfg_attr(not(unix), allow(dead_code))]
    pub(crate) fn native_confinement(
        &self,
        launch: &NativeLaunch,
        extra: &[(String, String)],
    ) -> Option<Confine> {
        if availability() == Availability::None {
            return None;
        }
        if self.native_confined(launch) != Decision::Confined(launch.app.clone()) {
            return None;
        }
        let mut policy = self.native_policy(launch);
        let services = extra.iter().filter(|(key, _)| key == env::MACH_SERVICE);
        policy
            .services
            .extend(services.map(|(_, name)| name.clone()));
        Some(self.confine_heard(&launch.app, policy).0)
    }
}
