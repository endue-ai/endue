//! Read the desk's previous on-disk names at the upgrade and archive boundaries.
//! Only desk-owned records are translated. Caller IDs, user paths and app payloads are opaque.

mod files;
mod records;
pub use files::prepare;

use std::collections::BTreeMap;
use std::io;
use std::path::Path;
use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Earlier {
    one: String,
    many: String,
    manifest: String,
    registry: String,
    lock: String,
    scope: String,
    command_prefix: String,
    bundle_format: String,
    root: String,
    view_prefix: String,
    event_prefix: String,
    quarantine: String,
    failures: String,
}

#[expect(
    clippy::expect_used,
    reason = "the dictionary comes with the build, whatever the desk is given"
)]
static EARLIER: LazyLock<Earlier> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../specs/init/migrations/app-names-v0.json"
    ))
    .expect("the shipped app upgrade dictionary is valid")
});

/// Folder name in installations and development bundles made before the app cutover.
pub fn previous_app_directory() -> &'static str {
    &EARLIER.many
}

fn invalid(why: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why.into())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Document {
    Init,
    Keys,
    Profile,
    View,
    JsonView,
    Lock,
    Grants,
    Store,
    Settings,
    Manifest,
    MarketRecord,
    SyncCopy,
}

impl Document {
    fn yaml(self) -> bool {
        matches!(
            self,
            Self::Init | Self::Keys | Self::Profile | Self::View | Self::Lock
        )
    }

    fn from_archive(path: &str) -> Option<Self> {
        match path {
            "init.yaml" => Some(Self::Init),
            "keys.yaml" => Some(Self::Keys),
            "apps.lock" => Some(Self::Lock),
            "data/grants.json" => Some(Self::Grants),
            "data/store.json" => Some(Self::Store),
            "data/settings.json" => Some(Self::Settings),
            _ => {
                let (folder, file) = path.split_once('/')?;
                if file.contains('/') || file.contains('\\') || !file.ends_with(".yaml") {
                    return None;
                }
                match folder {
                    "profiles" => Some(Self::Profile),
                    "views" => Some(Self::View),
                    _ => None,
                }
            }
        }
    }

    /// Unchanged bytes, including comments and whitespace, stay exactly as the person wrote them.
    fn convert(self, input: &[u8]) -> io::Result<Option<Vec<u8>>> {
        let parsed = if self.yaml() {
            yaml_serde::from_slice::<Value>(input).map_err(io::Error::other)
        } else {
            serde_json::from_slice::<Value>(input).map_err(io::Error::other)
        };
        let mut value = match parsed {
            Ok(value) => value,
            // Unrelated broken files still go through the desk's usual recovery.
            Err(_)
                if !input
                    .windows(EARLIER.one.len())
                    .any(|s| s == EARLIER.one.as_bytes()) =>
            {
                return Ok(None);
            }
            Err(e) => return Err(e),
        };
        if !records::convert(self, &mut value)? {
            return Ok(None);
        }
        let output = if self.yaml() {
            yaml_serde::to_string(&value)
                .map_err(io::Error::other)?
                .into_bytes()
        } else {
            serde_json::to_vec_pretty(&value)?
        };
        Ok(Some(output))
    }
}

/// Normalize the previous market vocabulary before validating an index. Integrity checks still
/// use the downloaded bytes, and install permissions are checked on the resulting declaration.
pub(crate) fn market_index(value: &mut Value) -> io::Result<()> {
    if let Some(entries) = value.get_mut("entries").and_then(Value::as_array_mut) {
        for entry in entries {
            if entry.get("kind").and_then(Value::as_str) == Some(&EARLIER.one) {
                entry["kind"] = "app".into();
            }
            records::convert(Document::MarketRecord, entry)?;
        }
    }
    Ok(())
}

/// Earlier declarative views and policies can be read as data. Executable and nested packages
/// are republished by their author against the current SDK before installation.
pub(crate) fn market_bundle(value: &mut Value) -> io::Result<bool> {
    if value.get("format").and_then(Value::as_str) == Some(&EARLIER.bundle_format) {
        if !matches!(value["manifest"]["kind"].as_str(), Some("view" | "policy")) {
            return Err(invalid(
                "this bundle needs a new version from its author built with the current app SDK",
            ));
        }
        records::convert(Document::Manifest, &mut value["manifest"])?;
        value["format"] = "desk-app/1".into();
        return Ok(true);
    }
    Ok(false)
}

/// A manifest-declared view asset keeps its original serialization format.
pub(crate) fn view_file(path: &str, input: &[u8]) -> io::Result<Option<Vec<u8>>> {
    if path.ends_with(".json") {
        Document::JsonView.convert(input)
    } else {
        Document::View.convert(input)
    }
}

/// Upgrade the in-memory export before its allowlisted files are restored. Validate the entire
/// conversion before any destination is written. Data explicitly omitted from an import is opaque.
pub fn archive(files: &mut BTreeMap<String, Vec<u8>>, with_data: bool) -> io::Result<()> {
    let previous_registry = format!("data/{}", EARLIER.registry);
    let paths = [
        (EARLIER.lock.as_str(), "apps.lock"),
        (previous_registry.as_str(), "data/apps.json"),
    ];
    let includes = |path: &str| with_data || !path.starts_with("data/");
    for &(before, after) in &paths {
        if includes(before) && files.contains_key(before) && files.contains_key(after) {
            return Err(invalid(format!("two files map to {after}")));
        }
    }
    let mut changes = Vec::new();
    for (path, bytes) in files.iter().filter(|(path, _)| includes(path)) {
        let after = paths
            .iter()
            .find(|(before, _)| path == before)
            .map_or(path.as_str(), |(_, after)| *after);
        if let Some(doc) = Document::from_archive(after)
            && let Some(output) = doc
                .convert(bytes)
                .map_err(|e| invalid(format!("{path}: {e}")))?
        {
            changes.push((after.to_owned(), output));
        }
    }
    for (before, after) in paths {
        if includes(before)
            && let Some(bytes) = files.remove(before)
        {
            files.insert(after.to_owned(), bytes);
        }
    }
    files.extend(changes);
    Ok(())
}

/// Compare both names during an interrupted upgrade. The desktop may already have published
/// the converted copy; different contents need the person's attention before either is used.
fn previous_file(
    path: &Path,
    current: Option<&[u8]>,
    doc: Option<Document>,
) -> io::Result<Option<Vec<u8>>> {
    let original = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    let bytes = match doc {
        Some(doc) => doc.convert(&original)?.unwrap_or(original),
        None => original,
    };
    if let Some(current) = current {
        if current != bytes {
            return Err(invalid(format!(
                "the current file differs from {}",
                path.display()
            )));
        }
        return Ok(None);
    }
    Ok(Some(bytes))
}

/// Read the lock offline. After a successful upgrade the current folder is authoritative.
pub fn read_lock(path: &Path, data: Option<&Path>) -> io::Result<String> {
    let current = match std::fs::read(path) {
        Ok(bytes) => Some(Document::Lock.convert(&bytes)?.unwrap_or(bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    let finished = data.map(files::marked).transpose()?.unwrap_or(false);
    let previous = if finished {
        None
    } else {
        previous_file(
            &path.with_file_name(&EARLIER.lock),
            current.as_deref(),
            Some(Document::Lock),
        )?
    };
    let bytes = current
        .or(previous)
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, path.display().to_string()))?;
    String::from_utf8(bytes).map_err(|e| invalid(e.to_string()))
}

/// Build a current export even when the CLI runs before the first desktop start after updating.
pub fn complete_export(
    files: &mut BTreeMap<String, Vec<u8>>,
    desk: &Path,
    data: &Path,
    with_data: bool,
) -> io::Result<()> {
    let mut missing = Vec::new();
    if !files::marked(data)? {
        for (dir, old, path, doc) in [
            (
                desk,
                EARLIER.lock.as_str(),
                "apps.lock",
                Some(Document::Lock),
            ),
            (data, EARLIER.registry.as_str(), "data/apps.json", None),
        ] {
            if !with_data && path.starts_with("data/") {
                continue;
            }
            let current = files.get(path).map(Vec::as_slice);
            let converted = match (doc, current) {
                (Some(doc), Some(bytes)) => doc.convert(bytes)?,
                _ => None,
            };
            if let Some(bytes) =
                previous_file(&dir.join(old), converted.as_deref().or(current), doc)?
            {
                missing.push((path.to_owned(), bytes));
            }
        }
    }
    archive(files, with_data)?;
    for (path, bytes) in missing {
        files.entry(path).or_insert(bytes);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::marketplace::{read_bundle, read_index};
    use serde_json::json;

    #[test]
    fn a_previous_market_view_is_validated_with_its_original_asset_payloads() {
        let mut source: Value =
            serde_json::from_str(include_str!("../../../market/views/week-ahead.desk-app"))
                .unwrap();
        source["format"] = EARLIER.bundle_format.clone().into();
        source["manifest"]["contributes"] = json!({"commands":[{
            "id":"market.week-ahead.go", "title":"Open", "runs":{
                "command":format!("{}open", EARLIER.command_prefix), "args":{(EARLIER.one.as_str()):"third.notes"}
            }
        }]});
        let (bundle, _) = read_bundle(&serde_json::to_vec(&source).unwrap()).unwrap();
        let value = serde_json::to_value(bundle.manifest).unwrap();
        let run = &value["contributes"]["commands"][0]["runs"];
        assert_eq!(run["command"], "desk.apps.open");
        assert_eq!(run["args"]["app"], "third.notes");
        source["manifest"]["kind"] = "native".into();
        assert!(read_bundle(&serde_json::to_vec(&source).unwrap()).is_err());

        let mut index: Value =
            serde_json::from_str(include_str!("../../../market/views/index.json")).unwrap();
        index["entries"][0]["kind"] = EARLIER.one.clone().into();
        index["entries"][0]["permissions"] = json!([{"permission":EARLIER.scope}]);
        let parsed = read_index(&serde_json::to_vec(&index).unwrap()).unwrap();
        assert_eq!(
            serde_json::to_value(&parsed.entries[0]).unwrap()["kind"],
            "app"
        );
        assert_eq!(
            serde_json::to_value(&parsed.entries[0]).unwrap()["permissions"][0]["permission"],
            "app:manage"
        );
        assert!(read_index(b"[]").is_err());
    }

    #[test]
    fn converting_a_view_only_changes_recognized_command_arguments() {
        let item = json!({"id":"10","raw":{(EARLIER.one.as_str()):"unchanged"}});
        let view = json!({"sections":[{"type":"list","source":{"data":item},"actions":[{
            "command":format!("{}open",EARLIER.command_prefix),"args":{(EARLIER.one.as_str()):"third.notes"}
        }]}]});
        let bytes = view_file("view.json", &serde_json::to_vec(&view).unwrap())
            .unwrap()
            .unwrap();
        let changed: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(changed["sections"][0]["source"]["data"], item);
        assert_eq!(
            changed["sections"][0]["actions"][0]["args"]["app"],
            "third.notes"
        );
    }
}
