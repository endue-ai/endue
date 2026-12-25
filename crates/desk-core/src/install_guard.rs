//! What an install may not take (ADR 0433): a market install, or an app its pack brings, never
//! takes an id the desk holds from elsewhere (a built-in's, or another app's), and no market, the
//! endue index included, names one of the desk's own (`desk.`, `endue.`, ADR 0843), at install or
//! at start; only the official list of the desk's own release does (ADR 0861). A theme bundle is
//! read as its schema says before anything of it lands.

use std::path::Path;
use std::sync::OnceLock;

use desk_bridge::{BridgeError, ErrorCode, ThemeBundle};

use crate::handler::{Core, error};
use crate::manifest::schema_validator;

/// The ids the desk's own apps carry.
const OWN: [&str; 2] = ["desk.", "endue."];

impl Core {
    /// Refuse a market install of `id` (the entry's, or an app its pack brings) that lands under
    /// `target`, when it is one of the desk's own names, whichever market lists it (ADR 0843), or
    /// the desk holds the id from elsewhere.
    pub(crate) fn id_free_for_market(&self, id: &str, target: &Path) -> Result<(), BridgeError> {
        if is_own(id) {
            return Err(error(ErrorCode::PermissionDenied, own_name(id)));
        }
        let Some(held) = self.app(id) else {
            return Ok(());
        };
        let here = held
            .folder
            .as_ref()
            .is_some_and(|folder| Path::new(folder).starts_with(target));
        let installer = self.registry().installer_holds(id);
        if installer || !here {
            let whose = if installer {
                "built in"
            } else {
                "installed from elsewhere"
            };
            let why = format!("{id} is {whose}: a market install never takes its place");
            return Err(error(ErrorCode::AlreadyExists, why));
        }
        Ok(())
    }

    /// Refuse an official install of `id` (the listed app, or an app its pack `listed` brings) that
    /// lands under `target`, when a built-in holds it (ADR 0435) or anything but an earlier official
    /// install of `listed` in that folder. The one way to one of the desk's own names (ADR 0861).
    pub(crate) fn id_free_for_official(
        &self,
        id: &str,
        listed: &str,
        target: &Path,
    ) -> Result<(), BridgeError> {
        let Some(held) = self.app(id) else {
            return Ok(());
        };
        // The installer's app, not `builtIn`, which an earlier official install also says.
        if self.registry().installer_holds(id) {
            let why = format!("{id} is built in: an official install never takes its place");
            return Err(error(ErrorCode::AlreadyExists, why));
        }
        let here = held
            .folder
            .as_ref()
            .is_some_and(|folder| Path::new(folder).starts_with(target));
        let official = self
            .market_record(listed)
            .is_some_and(|record| record.official.is_some());
        if here && official {
            return Ok(());
        }
        let why =
            format!("{id} is installed from elsewhere: an official install never takes its place");
        Err(error(ErrorCode::AlreadyExists, why))
    }

    /// Why the start leaves the market folder of `id` uninstalled, if it does: the installer's app
    /// holds the id, or it is one of the desk's own names (ADR 0843). The folder and its record
    /// stay on disk.
    pub(crate) fn kept_from_market_folder(&self, id: &str) -> Option<String> {
        if self.registry().installer_holds(id) {
            return Some(format!("{id} is built in; its market copy is not loaded"));
        }
        is_own(id).then(|| own_name(id))
    }
}

/// Whether `id` is under one of the desk's own names: only the installer's app or the official
/// app of the release the desk runs holds one (ADR 0843, ADR 0861).
pub(crate) fn is_own(id: &str) -> bool {
    OWN.iter().any(|own| id.starts_with(own))
}

fn own_name(id: &str) -> String {
    format!("{id} is a name the desk keeps for its own apps: no market installs it")
}

/// Refuse a theme bundle its schema does not allow (`specs/app/v0`, `ThemeBundle`): its manifest
/// and the names and kinds of the files it carries.
pub(crate) fn check_theme_bundle(bundle: &ThemeBundle) -> Result<(), BridgeError> {
    static SCHEMA: OnceLock<jsonschema::Validator> = OnceLock::new();
    let validator = SCHEMA.get_or_init(|| {
        schema_validator("https://endue.ai/specs/app/v0/theme.schema.json#/$defs/ThemeBundle")
    });
    let value = serde_json::to_value(bundle).unwrap_or_default();
    match validator.iter_errors(&value).next() {
        None => Ok(()),
        Some(problem) => Err(error(
            ErrorCode::InvalidParams,
            format!(
                "not a .desk-theme at {}: {problem}",
                problem.instance_path()
            ),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::is_own;

    #[test]
    fn the_desks_own_names_are_the_two_prefixes_with_their_dot() {
        for id in ["endue.database", "desk.board", "endue.docker.helper"] {
            assert!(is_own(id), "{id}");
        }
        for id in [
            "market.week",
            "enduex.app",
            "desk",
            "acme.endue.board",
            "local.endue",
        ] {
            assert!(!is_own(id), "{id}");
        }
    }
}
