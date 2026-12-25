//! What a caller's confined processes may reach (ADR 0505): the folders of its `fs:read` and
//! `fs:write` grants, with `~` written out, and the hosts of its `net:fetch` and `net:connect`
//! grants, asked at each connection so a revoke counts at once. What the sandbox or the proxy
//! refused goes to the `perm` log as `denied`, with its path or host. Who a program the core starts
//! is confined for, and what it then gets, is in `holder` and `spawn` (ADR 0590); a local agent's
//! run in `local`.

mod holder;
mod local;
mod spawn;

use std::sync::{Arc, Weak};

use desk_bridge::{
    FsReadPermission, FsWritePermission, NetConnectPermission, NetFetchPermission, Permission,
};
use desk_confine::{HostCheck, Policy, Refusal};

use crate::handler::Core;
use crate::paths::{host_match, reaches};
use crate::work::repositories::keep_anywhere;

pub(crate) use holder::{Heard, WorkConfine};

/// The ports `net:fetch` reaches on its hosts: HTTP and HTTPS. Any other takes `net:connect`.
const WEB_PORTS: [u16; 2] = [80, 443];

impl Core {
    /// The policy for a process `caller` starts confined: its folder grants as they are now, and a
    /// live check of its host grants. Always a host check, refusing every host when it holds none,
    /// so a refused host is heard and can be allowed. What git runs later stays as it is.
    pub fn confinement(self: &Arc<Self>, caller: &str) -> Policy {
        let mut policy = self.granted_policy(caller, Arc::downgrade(self), None);
        keep_anywhere(&mut policy);
        policy
    }

    /// `caller`'s folder grants as they are now, and a check of its host grants through `core`
    /// (none once it is gone), which lets `own` hosts through too.
    pub(crate) fn granted_policy(
        &self,
        caller: &str,
        core: Weak<Self>,
        own: Option<HostCheck>,
    ) -> Policy {
        let (mut read, mut write) = (Vec::new(), Vec::new());
        for grant in self.permissions().grants(caller) {
            match &grant.permission {
                Permission::FsRead(scope) => read.extend(self.absolute(&scope.paths)),
                Permission::FsWrite(scope) => write.extend(self.absolute(&scope.paths)),
                _ => {}
            }
        }
        let owner = caller.to_owned();
        let check: HostCheck = Arc::new(move |host, port| {
            own.as_ref().is_some_and(|own| own(host, port))
                || core
                    .upgrade()
                    .is_some_and(|core| core.reaches_host(&owner, host, port))
        });
        Policy {
            read,
            write,
            hosts: Some(check),
            ..Policy::default()
        }
    }

    /// Whether a grant of `caller` lets it reach `host` on `port`: `net:fetch` of the host on the
    /// web's ports (80 and 443; HTTP and HTTPS go through the proxy by name), or `net:connect` of
    /// the host and port for any other (ADR 0690).
    pub fn reaches_host(&self, caller: &str, host: &str, port: u16) -> bool {
        self.permissions()
            .grants(caller)
            .iter()
            .any(|grant| match &grant.permission {
                Permission::NetFetch(scope) => {
                    WEB_PORTS.contains(&port) && scope.hosts.iter().any(|h| host_match(h, host))
                }
                Permission::NetConnect(scope) => reaches(&scope.hosts, host, port),
                _ => false,
            })
    }

    /// A refusal of a confined process of `caller`, on the `perm` log: a read as `fs:read` of the
    /// path, a write as `fs:write`, a web port as `net:fetch` of the host and any other port as
    /// `net:connect` of host and port. Anything else the sandbox refused names no grant and is
    /// left to the caller's own log.
    pub fn log_confined_refusal(&self, caller: &str, refusal: &Refusal) {
        let (scope, target) = match refusal {
            Refusal::Read(path) => {
                let path = self.tilde(path);
                let scope = Permission::FsRead(FsReadPermission {
                    permission: Default::default(),
                    paths: vec![path.clone()],
                });
                (scope, path)
            }
            Refusal::Write(path) => {
                let path = self.tilde(path);
                let scope = Permission::FsWrite(FsWritePermission {
                    permission: Default::default(),
                    paths: vec![path.clone()],
                });
                (scope, path)
            }
            Refusal::Connect { host, port } if WEB_PORTS.contains(port) => {
                let scope = Permission::NetFetch(NetFetchPermission {
                    permission: Default::default(),
                    hosts: vec![host.clone()],
                });
                (scope, host.clone())
            }
            Refusal::Connect { host, port } => {
                let endpoint = format!("{host}:{port}");
                let scope = Permission::NetConnect(NetConnectPermission {
                    permission: Default::default(),
                    hosts: vec![endpoint.clone()],
                });
                (scope, endpoint)
            }
            Refusal::Other(_) => return,
        };
        self.log_confined(caller, &scope, &target);
    }

    /// Path patterns as the system names them: `~` and `${home}` become the home folder; patterns
    /// rooted elsewhere (`${app}`, `${workspace}`) are not a confined process's and are left out.
    pub(crate) fn absolute(&self, patterns: &[String]) -> Vec<String> {
        let home = self
            .home()
            .to_string_lossy()
            .trim_end_matches('/')
            .to_owned();
        patterns
            .iter()
            .filter_map(|pattern| {
                let rest = pattern
                    .strip_prefix("${home}")
                    .or_else(|| pattern.strip_prefix('~'));
                match rest {
                    Some(rest) if rest.is_empty() || rest.starts_with('/') => {
                        Some(format!("{home}{rest}"))
                    }
                    Some(_) => None,
                    None if pattern.starts_with('/') => Some(pattern.clone()),
                    None => None,
                }
            })
            .collect()
    }

    /// A path under the home folder written from `~`, as grants name it; others as they are.
    pub(crate) fn tilde(&self, path: &std::path::Path) -> String {
        let home = self.home();
        let real = home.canonicalize().unwrap_or_else(|_| home.to_path_buf());
        for base in [home, real.as_path()] {
            if let Ok(rest) = path.strip_prefix(base) {
                let rest = rest.to_string_lossy();
                return if rest.is_empty() {
                    "~".to_owned()
                } else {
                    format!("~/{rest}")
                };
            }
        }
        path.to_string_lossy().into_owned()
    }
}
