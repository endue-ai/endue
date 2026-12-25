//! app.export (ADR 0961): an app app.save wrote, packed into a `.desk-app` (specs/market/v0
//! AppBundle) under a publishing id of the person's, so that a market can review it. Only the app's
//! own files go in: its app.json, with the publishing id and its commands renamed to match, and the
//! files of its current version; never what made it, its kept versions or its stored data. What is
//! exported is what was tried: the digest app.source gave goes into app.trial as its source and into
//! app.export as `tried`, and the export refuses files whose digest is no longer that one, or that
//! the core ran no trial of. Anything shaped like a key stops it, said without the key; what else
//! looks private is listed (`private`). It writes nothing: the caller writes the bundle after the
//! person looked at the list. No desk installs the file itself: another desk gets the app only
//! through a market, after the market's checks and its signature.

mod private;

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use desk_bridge::{
    AppExportParams, AppExportResult, AppPrivateFinding, BridgeError, ErrorCode, Permission,
};
use desk_update::verify::sha256_hex;
use serde_json::{Map, Value, json};

use crate::core_app_trial::Tried;
use crate::handler::{Answer, Core, error, io_error, json};
use crate::perm::Target;

/// The most bytes a bundle holds (specs/market/v0 AppBundle).
const BUNDLE_MAX: usize = 16 << 20;
/// Ids no bundle of a person's carries: the desk's own, and the ones the desk gives (ADR 0843).
const KEPT: [&str; 4] = ["local.", "market.", "desk.", "endue."];

/// The digest of an app's files in the order of their paths, its app.json among them: for each, its
/// path, a line feed, its length in bytes in decimal, a line feed and its bytes (AppDigest).
pub(crate) fn digest(manifest: &[u8], files: &BTreeMap<String, Vec<u8>>) -> String {
    let mut all: BTreeMap<&str, &[u8]> = files
        .iter()
        .map(|(path, bytes)| (path.as_str(), bytes.as_slice()))
        .collect();
    all.insert("app.json", manifest);
    let mut text = Vec::new();
    for (path, bytes) in all {
        text.extend_from_slice(format!("{path}\n{}\n", bytes.len()).as_bytes());
        text.extend_from_slice(bytes);
    }
    sha256_hex(&text)
}

fn invalid(why: String) -> BridgeError {
    error(ErrorCode::InvalidParams, why)
}

/// A bundle as app.export packs it, with the trial its files had (app.submit sends both).
pub(crate) struct Packed {
    pub(crate) bundle: String,
    pub(crate) sha256: String,
    pub(crate) files: usize,
    pub(crate) private: Vec<AppPrivateFinding>,
    pub(crate) trial: Tried,
    /// Where the desk keeps the trial's picture, while it is this trial's.
    pub(crate) picture: Option<PathBuf>,
}

impl Core {
    pub(crate) fn app_export(&self, caller: &str, params: AppExportParams) -> Answer {
        self.check(caller, &Permission::AppManage(params.scope), &Target::None)?;
        let packed = self.packed(&params.app, &params.id, &params.tried)?;
        json(AppExportResult {
            id: params.id,
            sha256: packed.sha256,
            size: u64::try_from(packed.bundle.len()).unwrap_or(u64::MAX),
            files: u64::try_from(packed.files).unwrap_or(u64::MAX),
            private: packed.private,
            picture: packed.picture.map(|path| path.display().to_string()),
            bundle: packed.bundle,
        })
    }

    /// Pack `app` as `id` when its files are still the ones `tried` names and the desk ran a trial
    /// of them, or say why not: the checks of app.export, which app.submit runs as well.
    pub(crate) fn packed(&self, app: &str, id: &str, tried: &str) -> Result<Packed, BridgeError> {
        let Some(info) = self.app(app) else {
            return Err(error(ErrorCode::NotFound, format!("no app {app}")));
        };
        let saved = self.local_folder_of(app);
        let Some(dir) = saved.filter(|_| !info.built_in && self.market_record(app).is_none())
        else {
            return Err(invalid(format!(
                "app.export packs an app app.save wrote; {app} is not one"
            )));
        };
        publishing_id(id)?;
        let manifest = fs::read(dir.join("app.json")).map_err(io_error)?;
        let files = crate::core_app_save::files_of(&dir).map_err(io_error)?;
        if digest(&manifest, &files) != tried {
            return Err(invalid(format!(
                "{app}'s files changed since they were tried: try its page again, then export"
            )));
        }
        let trial = self.trials.of(app).filter(|kept| kept.source == tried);
        let Some(trial) = trial else {
            return Err(invalid(format!(
                "the desk ran no trial of {app}'s files as they are: try its page first (app.trial with their digest as its source)"
            )));
        };
        let texts = texts(&manifest, &files)?;
        let bundle = bundle(&manifest, &files, app, id)?;
        // app.json names it where the bundle renames it; any other place in it, or in a file, stays.
        let manifest_named = names(&bundle_manifest(&bundle), app);
        for (path, text) in &texts {
            let named = if *path == "app.json" {
                manifest_named
            } else {
                names(text, app)
            };
            if named {
                return Err(invalid(format!(
                    "{path} names the app's own id {app}, which the bundle replaces with {id}: name its commands by their name alone, as desk.on(\"add\") does"
                )));
            }
        }
        let keys: Vec<String> = texts
            .iter()
            .flat_map(|(path, text)| private::keys(path, text))
            .collect();
        if !keys.is_empty() {
            return Err(invalid(format!(
                "{app} holds what looks like a key, which no bundle carries: {}. Take it out of the app's files (a key belongs in the person's own settings, never in an app), then try and export it again",
                keys.join("; ")
            )));
        }
        if bundle.len() > BUNDLE_MAX {
            return Err(invalid(format!(
                "{app} makes a bundle of {} bytes, more than the {BUNDLE_MAX} a .desk-app holds",
                bundle.len()
            )));
        }
        // What another desk's install reads first: a bundle the market's reader refuses is no bundle.
        crate::marketplace::read_bundle(bundle.as_bytes()).map_err(invalid)?;
        let private = texts
            .iter()
            .flat_map(|(path, text)| private::looks(path, text))
            .collect();
        // The kept picture, while it is this trial's: a later trial of other files replaces it.
        let picture = self.trial_picture(app).filter(|path| {
            trial
                .png
                .as_ref()
                .is_some_and(|png| fs::read(path).is_ok_and(|kept| kept == *png))
        });
        Ok(Packed {
            sha256: sha256_hex(bundle.as_bytes()),
            files: files.len(),
            private,
            trial,
            picture,
            bundle,
        })
    }
}

/// Refuse an id that is no app id, or one inside the names the desk keeps.
fn publishing_id(id: &str) -> Result<(), BridgeError> {
    if !crate::core_app_build::is_app_id(id) {
        return Err(invalid(format!(
            "{id} is not an app id: lowercase words joined by dots, such as acme.todo"
        )));
    }
    if let Some(kept) = KEPT.iter().find(|kept| id.starts_with(*kept)) {
        return Err(invalid(format!(
            "{id} is inside {kept}, which no bundle of a person's carries: choose <publisher>.<name>, such as acme.todo"
        )));
    }
    Ok(())
}

/// The app's files as text, app.json first: a bundle carries the text files app.save writes.
fn texts<'a>(
    manifest: &'a [u8],
    files: &'a BTreeMap<String, Vec<u8>>,
) -> Result<Vec<(&'a str, &'a str)>, BridgeError> {
    let mut out = Vec::with_capacity(files.len() + 1);
    let all = std::iter::once(("app.json", manifest)).chain(
        files
            .iter()
            .map(|(path, bytes)| (path.as_str(), bytes.as_slice())),
    );
    for (path, bytes) in all {
        let text = std::str::from_utf8(bytes).map_err(|_| {
            invalid(format!(
                "{path} is not UTF-8 text: an export carries the text files app.save writes"
            ))
        })?;
        out.push((path, text));
    }
    Ok(out)
}

/// Whether `text` names `app` itself or one of its commands, not an id that only begins the same.
fn names(text: &str, app: &str) -> bool {
    text.match_indices(app).any(|(at, _)| {
        let next = text[at + app.len()..].chars().next();
        !next.is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    })
}

/// The manifest a bundle's text carries, as text.
fn bundle_manifest(bundle: &str) -> String {
    let value: Value = serde_json::from_str(bundle).unwrap_or_default();
    value["manifest"].to_string()
}

/// The bundle's text: app.json with `id` for `app`, in its commands too, and every file in base64.
fn bundle(
    manifest: &[u8],
    files: &BTreeMap<String, Vec<u8>>,
    app: &str,
    id: &str,
) -> Result<String, BridgeError> {
    let mut manifest: Value = serde_json::from_slice(manifest)
        .map_err(|e| error(ErrorCode::Internal, format!("{app}'s app.json: {e}")))?;
    manifest["id"] = json!(id);
    let own = format!("{app}.");
    let commands = manifest
        .pointer_mut("/contributes/commands")
        .and_then(Value::as_array_mut);
    for command in commands.into_iter().flatten() {
        if let Some(name) = command["id"].as_str().and_then(|c| c.strip_prefix(&own)) {
            command["id"] = json!(format!("{id}.{name}"));
        }
    }
    let files: Map<String, Value> = files
        .iter()
        .map(|(path, bytes)| (path.clone(), json!(STANDARD.encode(bytes))))
        .collect();
    let bundle = json!({ "format": "desk-app/1", "manifest": manifest, "files": files });
    serde_json::to_string(&bundle).map_err(|e| error(ErrorCode::Internal, e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::{digest, names, publishing_id};
    use std::collections::BTreeMap;

    #[test]
    fn the_digest_is_of_every_file_by_its_path_and_length() {
        let files = BTreeMap::from([("a.js".to_owned(), b"1".to_vec())]);
        let one = digest(b"{}", &files);
        assert_eq!(one.len(), 64);
        // The same bytes split another way are other files.
        let moved = BTreeMap::from([("a.js".to_owned(), b"".to_vec())]);
        assert_ne!(digest(b"{}1", &moved), one);
        assert_eq!(digest(b"{}", &files), one);
    }

    #[test]
    fn an_id_is_named_only_whole() {
        assert!(names("desk.on(\"local.todo.add\")", "local.todo"));
        assert!(names("local.todo", "local.todo"));
        assert!(!names("local.todolist", "local.todo"));
        assert!(!names("local.todo-two", "local.todo"));
    }

    #[test]
    fn a_publishing_id_is_an_app_id_outside_the_kept_names() {
        assert!(publishing_id("acme.todo").is_ok());
        for id in [
            "local.a", "market.a", "desk.a", "endue.a", "Acme.a", "acme", "acme..a",
        ] {
            assert!(publishing_id(id).is_err(), "{id}");
        }
    }
}
