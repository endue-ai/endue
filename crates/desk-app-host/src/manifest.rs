//! Reading a Wasm app folder (a logic app, or a connector with `binding: wasm`): app.json
//! and the component its `entry` names.

use std::fs;
use std::path::{Component, Path, PathBuf};

use desk_bridge::{AppKind, AppManifest, ConnectorBinding};

use crate::logic::AppError;

/// The manifest of the app of `kind` in `dir` and the bytes of its entry.
pub(crate) fn read(dir: &Path, kind: AppKind) -> Result<(AppManifest, Vec<u8>), AppError> {
    let text = fs::read_to_string(dir.join("app.json"))
        .map_err(|e| AppError::Manifest(format!("app.json cannot be read: {e}")))?;
    let manifest = parse(&text, kind)?;
    let bytes = fs::read(entry(dir, &manifest)?).map_err(|e| {
        let name = manifest.entry.as_deref().unwrap_or_default();
        AppError::Manifest(format!("entry {name} cannot be read: {e}"))
    })?;
    Ok((manifest, bytes))
}

/// The manifest in an app.json's text, of an app of `kind`. `desk app validate` checks the full
/// schema; this checks what running the app depends on. A connector must declare its `connector`
/// block with `binding: wasm`: an MCP connector runs in the VM, not here.
pub(crate) fn parse(text: &str, kind: AppKind) -> Result<AppManifest, AppError> {
    let manifest: AppManifest =
        serde_json::from_str(text).map_err(|e| AppError::Manifest(format!("app.json: {e}")))?;
    let id = &manifest.id;
    match kind {
        _ if manifest.kind != kind => {
            let kind = if kind == AppKind::Logic {
                "logic app"
            } else {
                "connector"
            };
            return Err(AppError::Manifest(format!("{id} is not a {kind}")));
        }
        AppKind::Connector => match &manifest.connector {
            None => {
                let why = format!("{id} declares no connector block");
                return Err(AppError::Manifest(why));
            }
            Some(connector) if connector.binding != ConnectorBinding::Wasm => {
                let why = format!("{id} is not a Wasm connector (binding: wasm)");
                return Err(AppError::Manifest(why));
            }
            Some(_) => {}
        },
        _ => {}
    }
    Ok(manifest)
}

/// The file of the manifest's entry, in the app folder `dir`.
pub(crate) fn entry(dir: &Path, manifest: &AppManifest) -> Result<PathBuf, AppError> {
    // The schema requires `entry` for every kind but policy and view, so one without it is broken.
    let name = manifest
        .entry
        .as_deref()
        .ok_or_else(|| AppError::Manifest(format!("{} names no entry", manifest.id)))?;
    inside(dir, name)
        .ok_or_else(|| AppError::Manifest(format!("entry {name} leaves the app folder")))
}

/// `entry` joined to `dir`, or `None` when it is absolute or climbs out with `..`.
fn inside(dir: &Path, entry: &str) -> Option<PathBuf> {
    let relative = Path::new(entry);
    let plain = relative
        .components()
        .all(|part| matches!(part, Component::Normal(_) | Component::CurDir));
    plain.then(|| dir.join(relative))
}
