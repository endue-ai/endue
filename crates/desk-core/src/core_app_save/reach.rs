//! What an app Eris makes may reach (#2016, ADR 0949), as app.save checks it: of permissions, only
//! the person's calendar (`data:read` of kind `event` from `desk.calendar`, and to change it
//! `cmd:invoke` of `desk.calendar.save`), files the person picks (`fs:read` of `/**`, and to change
//! them `fs:write` of `/**`) and up to eight named hosts (`net:fetch`), each shape once; no import.
//! Once it may reach hosts, change the calendar or change files, each of its commands is read-only
//! or cannot be taken back (irreversible, risk send); an app that keeps to its own data, reads the
//! calendar or reads picked files marks none (ADR 0947).

use std::net::Ipv4Addr;

use desk_bridge::{AppManifest, CommandRisk, ItemKind, Permission};

use crate::perm_log::permission_name;

/// The calendar connector a saved app may read, and the save that changes it.
const CALENDAR: &str = "desk.calendar";
const CALENDAR_SAVE: &str = "desk.calendar.save";
/// The one file scope a saved app declares: every file, each given only by the person's pick.
const PICKED: &str = "/**";
/// The most hosts a saved app names.
pub(crate) const HOSTS_MOST: usize = 8;

/// The shapes a saved app's permissions declare, each at most once.
#[derive(Default)]
struct Shapes {
    calendar_read: bool,
    calendar_change: bool,
    files_read: bool,
    files_change: bool,
    hosts: bool,
}

/// Refuse a saved app that reaches beyond its shapes, imports another app, or marks its commands
/// other than its reach asks.
pub(super) fn check(manifest: &AppManifest) -> Result<(), String> {
    let id = &manifest.id;
    if manifest.imports.as_ref().is_some_and(|i| !i.is_empty()) {
        return Err(format!("{id} imports other apps: a saved app imports none"));
    }
    let permissions = manifest.permissions.as_deref().unwrap_or_default();
    shapes(id, permissions)?;
    marks(id, manifest, reaches_out(permissions))
}

/// Whether `permissions` let an app reach outside what it keeps: hosts, a change of the calendar
/// or of picked files.
pub(crate) fn reaches_out(permissions: &[Permission]) -> bool {
    permissions.iter().any(|p| {
        matches!(
            p,
            Permission::NetFetch(_) | Permission::FsWrite(_) | Permission::CmdInvoke(_)
        )
    })
}

fn shapes(id: &str, permissions: &[Permission]) -> Result<(), String> {
    let mut seen = Shapes::default();
    for permission in permissions {
        let name = permission_name(permission);
        let slot = match permission {
            Permission::DataRead(read)
                if read.kinds.as_deref() == Some(&[ItemKind::Event][..])
                    && read.sources.as_deref() == Some(&[CALENDAR.to_owned()][..]) =>
            {
                &mut seen.calendar_read
            }
            Permission::CmdInvoke(invoke) if invoke.ids == [CALENDAR_SAVE] => {
                &mut seen.calendar_change
            }
            Permission::FsRead(read) if read.paths == [PICKED] => &mut seen.files_read,
            Permission::FsWrite(write) if write.paths == [PICKED] => &mut seen.files_change,
            Permission::NetFetch(fetch) => {
                hosts(id, &fetch.hosts)?;
                &mut seen.hosts
            }
            _ => {
                return Err(format!(
                    "{id} declares {name} as it does: a saved app may reach only the calendar \
                     (data:read of event from {CALENDAR}, cmd:invoke of {CALENDAR_SAVE}), files \
                     the person picks (fs:read and fs:write of {PICKED}) and named hosts (net:fetch)"
                ));
            }
        };
        if std::mem::replace(slot, true) {
            return Err(format!("{id} declares {name} twice"));
        }
    }
    if seen.calendar_change && !seen.calendar_read {
        return Err(format!(
            "{id} changes the calendar without reading it: declare both"
        ));
    }
    if seen.files_change && !seen.files_read {
        return Err(format!(
            "{id} changes picked files without reading them: declare both"
        ));
    }
    Ok(())
}

/// Up to eight host names, each with an optional port: no wildcard, no address, not `localhost`.
fn hosts(id: &str, hosts: &[String]) -> Result<(), String> {
    if hosts.len() > HOSTS_MOST {
        return Err(format!("{id} names more than {HOSTS_MOST} hosts"));
    }
    match hosts.iter().find(|host| !named(host)) {
        Some(host) => Err(format!(
            "{id} names {host}: a saved app names hosts by name, without *, an address or localhost"
        )),
        None => Ok(()),
    }
}

/// Whether `host` (a HostPattern) is a name a saved app may reach.
pub(crate) fn named(host: &str) -> bool {
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|b| b.is_ascii_digit()) => name,
        _ => host,
    };
    let last = name.rsplit('.').next().unwrap_or_default();
    !name.contains('*')
        && name.parse::<Ipv4Addr>().is_err()
        && !last.bytes().all(|b| b.is_ascii_digit())
        && name != "localhost"
        && !name.ends_with(".localhost")
}

/// Each command marked as its app's reach asks.
fn marks(id: &str, manifest: &AppManifest, outward: bool) -> Result<(), String> {
    let commands = manifest
        .contributes
        .as_ref()
        .and_then(|c| c.commands.as_ref());
    for command in commands.into_iter().flatten() {
        let name = &command.id;
        let read_only = command.read_only == Some(true);
        let irreversible = command.irreversible == Some(true);
        if outward {
            let marked = matches!(
                (read_only, irreversible, command.risk),
                (true, false, None) | (false, true, Some(CommandRisk::Send))
            );
            if !marked {
                return Err(format!(
                    "{name}: {id} may reach outside, so each of its commands is readOnly, or \
                     irreversible with risk send, as a saved app that reaches outside marks them"
                ));
            }
        } else if let Some((mark, _)) = [
            ("readOnly", read_only),
            ("irreversible", irreversible),
            ("risk", command.risk.is_some()),
        ]
        .into_iter()
        .find(|(_, marked)| *marked)
        {
            return Err(format!(
                "{name} is marked {mark}: a saved app that keeps to its own data marks none of \
                 its commands, which its page alone answers"
            ));
        }
    }
    Ok(())
}
