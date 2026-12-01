//! What an install may not take (ADR 0433): a market install, or an app its pack brings, never
//! takes an id the desk holds from elsewhere (a built-in's, or another app's), and a market that
//! is not endue's never names one of the desk's own (`desk.`, `endue.`). A theme bundle is read as its
//! schema says before anything of it lands.

use std::path::Path;
use std::sync::OnceLock;

use desk_bridge::{BridgeError, ErrorCode, ThemeBundle};

use crate::handler::{Core, error};
use crate::manifest::schema_validator;

/// The ids the desk's own apps carry.
const OWN: [&str; 2] = ["desk.", "endue."];

impl Core {
    /// Refuse a market install of `id` (the entry's, or an app its pack brings) that lands under
    /// `target`, when the desk holds the id from elsewhere or an unverified market names one of the
    /// desk's own.
    pub(crate) fn id_free_for_market(
        &self,
        id: &str,
        target: &Path,
        verified: bool,
    ) -> Result<(), BridgeError> {
        if !verified && OWN.iter().any(|own| id.starts_with(own)) {
            let why = format!("{id} is a name the desk keeps for its own apps");
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        let Some(held) = self.apps().into_iter().find(|p| p.id == id) else {
            return Ok(());
        };
        let here = held
            .folder
            .as_ref()
            .is_some_and(|folder| Path::new(folder).starts_with(target));
        if held.built_in || !here {
            let whose = if held.built_in {
                "built in"
            } else {
                "installed from elsewhere"
            };
            let why = format!("{id} is {whose}: a market install never takes its place");
            return Err(error(ErrorCode::AlreadyExists, why));
        }
        Ok(())
    }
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
