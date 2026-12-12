//! computer.volumes.* and computer.trash.empty (ADR 0662): the disks the person can eject and the
//! Trash, through the desk-sys `Volumes` the app gives (`Core::with_volumes`; `FakeVolumes` in
//! tests, `unsupported` until one is given). Listing reads under computer:see. Ejecting acts under
//! computer:control for the Finder and asks for no card: the disk comes back when it is connected
//! again, and the system refuses for a disk in use, in its own words. Emptying the Trash cannot be
//! taken back, so an agent never calls it itself: the computer app's `endue.computer.empty-trash`
//! is an irreversible command that waited for the person at cmd.invoke (held while they are away,
//! ADR 0500), and the app names that invocation here, good for one emptying.

use std::collections::HashSet;
use std::path::Path;
use std::sync::{Arc, Mutex, RwLock};

use desk_bridge::{
    BridgeError, ComputerControlPermission, ComputerSeeParams, ComputerTrashEmptyParams,
    ComputerTrashEmptyResult, ComputerVolume, ComputerVolumesEjectParams,
    ComputerVolumesEjectResult, ComputerVolumesListResult, ErrorCode, Permission,
};
use desk_sys::volumes::{self, Unsupported, Volume, Volumes};

use crate::agents::agent_of;
use crate::handler::{Answer, Core, denied, error, json, sys_error};
use crate::perm::{Denied, Target};

/// The built-in app whose calls may name an agent's invocation of its commands.
const COMPUTER_APP: &str = "endue.computer";
/// Ejecting and emptying are the Finder's acts: a scope's apps must name it.
const FINDER: &str = "com.apple.finder";

/// The volumes the core acts on, and the empty-trash invocations already spent.
pub(crate) struct Disks {
    volumes: RwLock<Arc<dyn Volumes>>,
    spent: Mutex<HashSet<String>>,
}

impl Default for Disks {
    fn default() -> Self {
        Self {
            volumes: RwLock::new(Arc::new(Unsupported)),
            spent: Mutex::default(),
        }
    }
}

fn volume_out(volume: Volume) -> ComputerVolume {
    ComputerVolume {
        name: volume.name,
        path: volume.path.display().to_string(),
    }
}

impl Core {
    /// Serve computer.volumes.* and computer.trash.empty through `volumes`: macOS's tools in the
    /// app, a fake in tests.
    pub fn with_volumes(self, volumes: Arc<dyn Volumes>) -> Self {
        *self
            .computer
            .disks
            .volumes
            .write()
            .unwrap_or_else(|e| e.into_inner()) = volumes;
        self
    }

    fn volumes(&self) -> Arc<dyn Volumes> {
        Arc::clone(
            &self
                .computer
                .disks
                .volumes
                .read()
                .unwrap_or_else(|e| e.into_inner()),
        )
    }

    pub(crate) fn computer_volumes(&self, caller: &str, params: ComputerSeeParams) -> Answer {
        let scope = Permission::ComputerSee(params.scope);
        self.check(caller, &scope, &Target::None)?;
        let found = self.volumes().ejectable().map_err(sys_error)?;
        json(ComputerVolumesListResult {
            volumes: found.into_iter().map(volume_out).collect(),
        })
    }

    pub(crate) fn computer_eject(
        &self,
        caller: &str,
        params: ComputerVolumesEjectParams,
    ) -> Answer {
        self.disk_act(
            caller,
            params.scope,
            params.invocation_id.as_deref(),
            "eject",
        )?;
        let volumes = self.volumes();
        let volume = volumes::find(volumes.as_ref(), Path::new(&params.path)).map_err(sys_error)?;
        volumes.eject(&volume.path).map_err(sys_error)?;
        json(ComputerVolumesEjectResult {
            ejected: volume_out(volume),
        })
    }

    pub(crate) fn computer_trash(&self, caller: &str, params: ComputerTrashEmptyParams) -> Answer {
        let scope = params.scope.clone();
        if agent_of(caller).is_some() {
            let only = "an agent empties the Trash only through endue.computer.empty-trash, which \
                waits for the person";
            return Err(denied(Denied {
                permission: Permission::ComputerControl(scope),
                reason: only.to_owned(),
            }));
        }
        let invocation = params.invocation_id.as_deref();
        self.disk_act(caller, params.scope, invocation, "empty-trash")?;
        if let Some(id) = invocation {
            let fresh = self
                .computer
                .disks
                .spent
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(id.to_owned());
            if !fresh {
                return Err(invalid_invocation());
            }
        }
        let items = self.volumes().empty_trash().map_err(sys_error)?;
        json(ComputerTrashEmptyResult { items })
    }

    /// The checks of an eject or an emptying: the caller's computer:control for the Finder; an
    /// invocation only from the computer app, of its own pending command `endue.computer.<name>`;
    /// nothing while the person has stopped computer use.
    fn disk_act(
        &self,
        caller: &str,
        scope: ComputerControlPermission,
        invocation: Option<&str>,
        name: &str,
    ) -> Result<(), BridgeError> {
        let scope = Permission::ComputerControl(scope);
        self.check(caller, &scope, &Target::App(Some(FINDER)))?;
        let agent = match invocation {
            Some(id) => {
                if !self.trusted_builtin(caller, COMPUTER_APP) {
                    return Err(invalid_invocation());
                }
                let command = format!("{COMPUTER_APP}.{name}");
                self.cmd_agent(caller, id, Some(&command))
                    .map_err(|_| invalid_invocation())?
            }
            None => None,
        };
        let an_agents = agent.is_some() || agent_of(caller).is_some();
        if an_agents && self.computer_stopped() {
            return Err(error(
                ErrorCode::Cancelled,
                "computer use is stopped".to_owned(),
            ));
        }
        Ok(())
    }
}

fn invalid_invocation() -> BridgeError {
    let why = "only endue.computer names the invocation of its own pending command, once";
    error(ErrorCode::InvalidParams, why.to_owned())
}
