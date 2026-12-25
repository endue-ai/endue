//! The landing of a verified official bundle (ADR 0861): its bytes read as `OfficialBundle`, a
//! manifest that is the listed id, version and kind with exactly the listed permissions, of a kind
//! the official check takes (`official_kind`, ADR 0935); then the folder, the kept bundle and the
//! record that says the list of the running version installed it. app.install and the start's
//! carry-in (ADR 0864) land through these two functions alone. Neither grants anything: the
//! official check that follows does.

use std::collections::BTreeMap;
use std::path::Path;

use desk_bridge::{
    AppInstallWhy, AppKind, AppManifest, BridgeError, ConnectorBinding, ErrorCode, MarketEntry,
};
use desk_update::official::Official;
use serde_json::{Value, json};

use crate::apps::{Landing, land_folder};
use crate::core_market::folder_hash;
use crate::core_official::check_manifest;
use crate::handler::{Core, error};
use crate::marketplace::{Record, read_official_bundle};

/// A bundle's manifest and its files by path.
pub(crate) type Verified = (AppManifest, BTreeMap<String, Vec<u8>>);

/// Why a verified bundle did not land: the error app.install answers, and whether it is the
/// bundle's own (it lands at no attempt) rather than the disk's.
pub(crate) struct Unlanded {
    pub(crate) error: BridgeError,
    pub(crate) bundle: bool,
}

/// The manifest and files of `bytes`, the bundle `entry` lists, when the official check would take
/// it; else why not. The size and digest are the caller's to check first.
pub(crate) fn verified(entry: &MarketEntry, bytes: &[u8]) -> Result<Verified, String> {
    let id = &entry.id;
    let (bundle, files) = read_official_bundle(bytes)
        .map_err(|why| format!("the official bundle of {id} is {why}"))?;
    let manifest = bundle.manifest;
    let asked = entry.permissions.clone().unwrap_or_default();
    check_manifest(entry, &manifest, &asked)?;
    // A kind the start would leave out never lands.
    official_kind(&manifest, &files)?;
    Ok((manifest, files))
}

/// Whether the official check takes an app of `manifest` whose bundle holds `files` (ADR 0861, ADR
/// 0935): only a kind whose every reader takes verified bytes. The registry takes the manifest from
/// the bundle's own bytes, and every other file reaches a page only through `Core::app_file`, which
/// the served-file check holds to the bundle: a `ui` or `view` app's code, a theme's fonts and
/// images. So a design system is its manifest alone, a connector bound to `http` or `endue` is
/// driven by its manifest alone, and a pack without nested apps names apps already on the desk.
/// Left out until their readers take verified bytes too: a native program, a connector whose code
/// another host reads from the folder (`wasm`, `mcp`), a pack's nested apps (the registry reads
/// them from its folder), and a logic, tool, library or policy app.
pub(crate) fn official_kind(
    manifest: &AppManifest,
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<(), String> {
    let word = |value: Value| value.as_str().unwrap_or("?").to_owned();
    let why = match manifest.kind {
        _ if manifest.native.is_some() => "it brings a native program".to_owned(),
        AppKind::Ui | AppKind::View | AppKind::Theme | AppKind::DesignSystem => return Ok(()),
        AppKind::Connector => match manifest.connector.as_ref().map(|c| c.binding) {
            Some(ConnectorBinding::Http | ConnectorBinding::Endue) => return Ok(()),
            Some(binding) => format!(
                "its binding ({}) has code another host reads from its folder",
                word(json!(binding))
            ),
            None => "it names no binding".to_owned(),
        },
        AppKind::Pack if !files.keys().any(|path| path.starts_with("apps/")) => return Ok(()),
        AppKind::Pack => {
            "it holds nested apps, which the registry reads from its folder".to_owned()
        }
        _ => "no reader of that kind takes verified bytes yet".to_owned(),
    };
    Err(format!(
        "{} is of a kind ({}) the desk does not load as an official app yet: {why}",
        manifest.id,
        word(json!(manifest.kind))
    ))
}

impl Core {
    /// Land the verified bundle `bytes` of `entry`, of the list `list`, in `target`: the folder, the
    /// kept bundle and the record, which says when and `why` (ADR 0930).
    pub(crate) fn land_official(
        &self,
        list: &Official,
        entry: &MarketEntry,
        (manifest, files): &Verified,
        bytes: &[u8],
        target: &Path,
        why: AppInstallWhy,
    ) -> Result<(), Unlanded> {
        let id = &entry.id;
        let invalid = |why: String| Unlanded {
            error: error(ErrorCode::InvalidParams, why),
            bundle: true,
        };
        let disk = |error: BridgeError| Unlanded {
            error,
            bundle: false,
        };
        land_folder(target, manifest, files).map_err(|landing| match landing {
            Landing::Invalid(problems) => {
                invalid(format!("{id} does not land: {}", problems.join("; ")))
            }
            Landing::Io(why) if why.kind() == std::io::ErrorKind::InvalidInput => {
                invalid(format!("{id} does not land: {why}"))
            }
            Landing::Io(why) => disk(error(
                ErrorCode::IoError,
                format!("{id} could not land: {why}"),
            )),
        })?;
        let record = Record {
            market: list.url().to_owned(),
            url: entry.url.clone(),
            version: entry.version.clone(),
            sha256: entry.sha256.clone(),
            permissions: entry.permissions.clone().unwrap_or_default(),
            folder: Some(folder_hash(target, None)),
            withdrawn: None,
            official: Some(list.version().to_owned()),
            back_from: None,
            publisher: None,
            updates: None,
            at: Some(self.unix_now()),
            why: Some(why),
        };
        let kept = self.keep_bundle(id, &entry.sha256, bytes);
        let why = |why: std::io::Error| format!("{id} could not be kept: {why}");
        kept.map_err(|e| disk(error(ErrorCode::IoError, why(e))))?;
        self.keep_record(id, &record).map_err(disk)
    }
}
