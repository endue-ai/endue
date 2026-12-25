//! Packs on the core's side (ADR 0108): a pack's nested apps (`apps/<folder>/` in its folder)
//! install with it, built in when it is, and go when it is removed; an app it names that is neither
//! nested nor on the desk fails it. From a market, a pack's nested code is held to the endue index and
//! its nested apps get the permissions the person accepted that each asks.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use desk_bridge::{
    AppInfo, AppKind, AppManifest, AppStatus, BridgeError, ConnectorBinding, ErrorCode, Permission,
};

use crate::handler::{Core, error};
use crate::marketplace::missing;

impl Core {
    /// After `info` installed: when it is a ready pack, install what it brings and check what it
    /// names. Returns the pack as it stands then (failed when it names an app nobody has).
    pub(crate) fn install_pack(&self, info: AppInfo, dir: &Path, built_in: bool) -> AppInfo {
        let pack = info.manifest.as_ref().filter(|m| m.kind == AppKind::Pack);
        let Some(block) = pack.and_then(|m| m.pack.clone()) else {
            return info;
        };
        if info.status != AppStatus::Ready {
            return info;
        }
        for nested in nested_dirs(dir) {
            self.install_app(&nested, built_in);
        }
        let installed = self.apps();
        let absent: Vec<&String> = block
            .apps
            .iter()
            .filter(|id| {
                !installed
                    .iter()
                    .any(|p| &&p.id == id && p.status == AppStatus::Ready)
            })
            .collect();
        if absent.is_empty() {
            return info;
        }
        let names: Vec<&str> = absent.iter().map(|id| id.as_str()).collect();
        let why = format!(
            "{} brings {}, which is neither in its folder nor on this desk",
            info.id,
            names.join(", ")
        );
        self.registry().fail(&info.id, why).unwrap_or(info)
    }

    /// Before a pack goes: the apps nested in its folder go first.
    pub(crate) fn remove_pack_apps(&self, info: &AppInfo) {
        if info
            .manifest
            .as_ref()
            .is_none_or(|m| m.kind != AppKind::Pack)
        {
            return;
        }
        let Some(folder) = &info.folder else {
            return;
        };
        let nested = PathBuf::from(folder).join("apps");
        let inside: Vec<String> = self
            .apps()
            .into_iter()
            .filter(|p| {
                p.folder
                    .as_ref()
                    .is_some_and(|f| Path::new(f).starts_with(&nested))
            })
            .map(|p| p.id)
            .collect();
        for id in inside {
            self.remove_app(&id);
        }
    }

    /// Grant each app a market pack brought the permissions it declares that the person accepted.
    pub(crate) fn grant_pack(&self, pack: &str, accepted: &[Permission]) {
        let Some(folder) = self
            .apps()
            .into_iter()
            .find(|p| p.id == pack)
            .and_then(|p| p.folder)
        else {
            return;
        };
        let nested = PathBuf::from(folder).join("apps");
        for app in self.apps() {
            let inside = app
                .folder
                .as_ref()
                .is_some_and(|f| Path::new(f).starts_with(&nested));
            let asked = app.manifest.and_then(|m| m.permissions).unwrap_or_default();
            if !inside {
                continue;
            }
            let given = asked.into_iter().filter(|permission| {
                missing(std::slice::from_ref(permission), accepted).is_empty()
            });
            self.grant_installed(&app.id, given.collect());
        }
    }
}

/// A market pack's nested app manifests, by the files of its bundle: every `app.json` under
/// `apps/`, at any depth and in any spelling a case-insensitive disk reads as that name, read as
/// the installer reads one. One that does not read, or a pack nested in the pack, refuses it.
pub(crate) fn nested_manifests(
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<Vec<AppManifest>, BridgeError> {
    let invalid = |why: String| Err(error(ErrorCode::InvalidParams, why));
    let mut found = Vec::new();
    for (path, bytes) in files {
        let parts: Vec<&str> = path.split('/').collect();
        let manifest = parts.len() >= 3
            && parts[0].eq_ignore_ascii_case("apps")
            && parts
                .last()
                .is_some_and(|p| p.eq_ignore_ascii_case("app.json"));
        if !manifest {
            continue;
        }
        if parts.len() != 3 || parts[0] != "apps" || parts[2] != "app.json" {
            return invalid(format!("{path}: a pack's app is apps/<folder>/app.json"));
        }
        let read = serde_json::from_slice::<serde_json::Value>(bytes)
            .ok()
            .and_then(|value| serde_json::from_value::<AppManifest>(value).ok());
        let Some(read) = read else {
            return invalid(format!("{path}: not an app manifest"));
        };
        if read.kind == AppKind::Pack {
            return invalid(format!("{path}: a pack brings apps, not packs"));
        }
        found.push(read);
    }
    Ok(found)
}

/// Refused unless every nested app runs no code, when the pack is not from the endue index.
pub(crate) fn check_nested_code(
    pack: &str,
    market: &str,
    verified: bool,
    nested: &[AppManifest],
) -> Result<(), BridgeError> {
    if verified {
        return Ok(());
    }
    let code = nested.iter().find(|m| runs_code(m));
    match code {
        None => Ok(()),
        Some(m) => Err(error(
            ErrorCode::PermissionDenied,
            format!(
                "{pack} brings {}, which runs code, from {market}, which is not verified: code installs only from the endue index",
                m.id
            ),
        )),
    }
}

/// Whether an app runs code of its own: ui, logic, tool and native apps, a library (whose
/// scripts other apps run), and connectors that are not http blocks.
fn runs_code(manifest: &AppManifest) -> bool {
    match manifest.kind {
        AppKind::Ui | AppKind::Logic | AppKind::Tool | AppKind::Native | AppKind::Library => true,
        AppKind::Connector => manifest
            .connector
            .as_ref()
            .is_none_or(|c| c.binding != ConnectorBinding::Http),
        _ => false,
    }
}

/// The app folders nested in a pack folder: `apps/<folder>/app.json`.
fn nested_dirs(dir: &Path) -> Vec<PathBuf> {
    crate::apps::app_dirs(&dir.join("apps"))
}
