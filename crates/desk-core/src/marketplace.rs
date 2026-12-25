//! The market for every kind without the core (specs/market/v0, ADR 0107): reading an index and a
//! bundle, which kind a manifest is, a theme market's entry as a market entry, which permissions an
//! entry adds and which an install leaves unaccepted, and the record kept beside a market install.

use std::borrow::Cow;
use std::collections::BTreeMap;
use std::sync::OnceLock;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use desk_bridge::{
    AppBundle, AppInstallWhy, AppKind, MarketEntry, MarketIndex, MarketKind, MarketUpdates,
    Permission, ThemeIndexEntry, ThemeIndexKind,
};
use jsonschema::error::ValidationErrorKind;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::app_upgrade::market_entry;
use crate::manifest::schema_validator;
use crate::market_read::{self, Shape};

/// The endue index: what this repository's market folder serves. Code installs only from it.
pub const ENDUE_MARKET: &str = "https://raw.githubusercontent.com/endue-ai/endue/main/market/";
const DESK_MARKET: &str = "https://raw.githubusercontent.com/endue-ai/Desk/main/market/";
/// Where a market install's record lives in the market folder: hidden, so never an app.
pub(crate) const RECORDS: &str = ".market";

/// Beside a market install, `.market/<id>.json`: where it came from and what it was granted.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Record {
    pub(crate) market: String,
    pub(crate) url: String,
    pub(crate) version: String,
    pub(crate) sha256: String,
    #[serde(default)]
    pub(crate) permissions: Vec<Permission>,
    /// A hash of the app's folder as it landed (ADR 0836): at start a folder that no longer matches
    /// is not installed. None for an install from before the desk kept it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) folder: Option<String>,
    /// Why its market withdrew this version: the app stays off until another version installs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) withdrawn: Option<String>,
    /// The desk version whose official list installed it (ADR 0861); none for a market install.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) official: Option<String>,
    /// The version app.go_back went back from (ADR 0912): not offered again until its market lists
    /// another.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) back_from: Option<String>,
    /// The publisher its market entry named (ADR 0914): an update naming another one asks. None
    /// for an install from before the desk kept it, whose next update asks once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) publisher: Option<String>,
    /// How it is updated (app.set_updates, ADR 0914); none is automatic.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) updates: Option<MarketUpdates>,
    /// When this version landed, in seconds since 1970, and why (ADR 0930): none for an install from
    /// before the desk kept them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) why: Option<AppInstallWhy>,
}

/// A market index's bytes as a `MarketIndex`, read entry by entry (ADR 0934): what the desk does
/// not know ignored, each entry it cannot read left out with why. Or why the whole index is not one.
pub(crate) fn read_index(bytes: &[u8]) -> Result<(MarketIndex, Vec<String>), String> {
    static SHAPE: OnceLock<Shape> = OnceLock::new();
    const WHAT: &str = "not a market index";
    let value: Value = serde_json::from_slice(bytes).map_err(|e| format!("{WHAT}: {e}"))?;
    let schema = "https://endue.ai/specs/market/v0/market.schema.json";
    let shape = SHAPE.get_or_init(|| Shape::of(schema, "MarketIndex", "MarketEntry", "entries"));
    let upgrade = |entry: &mut Value| market_entry(entry).map_err(|e| e.to_string());
    market_read::read(value, shape, validator("MarketIndex"), WHAT, upgrade)
}

type Bundle = (AppBundle, BTreeMap<String, Vec<u8>>);

/// A market's bundle as an `AppBundle`, checked against its schema, and its files decoded.
pub(crate) fn read_bundle(bytes: &[u8]) -> Result<Bundle, String> {
    read_bundle_as(bytes, "AppBundle")
}

/// An official app's bundle, checked against `OfficialBundle` (up to 2,000 files, ADR 0861), and its
/// files decoded. It has `AppBundle`'s shape, so it reads as one once its schema passed.
pub(crate) fn read_official_bundle(bytes: &[u8]) -> Result<Bundle, String> {
    read_bundle_as(bytes, "OfficialBundle")
}

fn read_bundle_as(bytes: &[u8], schema: &str) -> Result<Bundle, String> {
    let mut value: Value =
        serde_json::from_slice(bytes).map_err(|e| format!("not a .desk-app: {e}"))?;
    let earlier = crate::app_upgrade::market_bundle(&mut value).map_err(|e| e.to_string())?;
    if let Some(problem) = validator(schema).iter_errors(&value).next() {
        let at = problem.instance_path().to_string();
        // Said without the files themselves, which the schema's sentence would repeat whole.
        if let ValidationErrorKind::MaxProperties { limit } = problem.kind() {
            let n = problem
                .instance()
                .as_object()
                .map_or(0, serde_json::Map::len);
            return Err(format!(
                "not a .desk-app: {at} holds {n} files, more than the {limit} it may hold"
            ));
        }
        return Err(format!("not a .desk-app: {at}: {problem}"));
    }
    let bundle: AppBundle =
        serde_json::from_value(value).map_err(|e| format!("not a .desk-app: {e}"))?;
    let mut files = BTreeMap::new();
    for (path, data) in &bundle.files {
        let mut bytes = STANDARD
            .decode(data)
            .map_err(|e| format!("{path} is not base64: {e}"))?;
        if earlier
            && bundle
                .manifest
                .views
                .iter()
                .flatten()
                .any(|name| name == path)
            && let Some(output) =
                crate::app_upgrade::view_file(path, &bytes).map_err(|e| format!("{path}: {e}"))?
        {
            bytes = output;
        }
        files.insert(path.clone(), bytes);
    }
    Ok((bundle, files))
}

fn validator(name: &str) -> &'static jsonschema::Validator {
    static INDEX: OnceLock<jsonschema::Validator> = OnceLock::new();
    static BUNDLE: OnceLock<jsonschema::Validator> = OnceLock::new();
    static OFFICIAL: OnceLock<jsonschema::Validator> = OnceLock::new();
    let cell = match name {
        "MarketIndex" => &INDEX,
        "OfficialBundle" => &OFFICIAL,
        _ => &BUNDLE,
    };
    cell.get_or_init(|| {
        let uri = format!("https://endue.ai/specs/market/v0/market.schema.json#/$defs/{name}");
        schema_validator(&uri)
    })
}

/// The market kind an app of `kind` installs as.
pub(crate) fn kind_of(kind: AppKind) -> MarketKind {
    match kind {
        AppKind::Theme => MarketKind::Theme,
        AppKind::DesignSystem => MarketKind::DesignSystem,
        AppKind::View => MarketKind::View,
        AppKind::Pack => MarketKind::Pack,
        _ => MarketKind::App,
    }
}

/// A theme market's entry, its url already absolute, as a market entry.
pub(crate) fn theme_entry(theme: ThemeIndexEntry) -> MarketEntry {
    let kind = match theme.kind {
        Some(ThemeIndexKind::DesignSystem) => MarketKind::DesignSystem,
        _ => MarketKind::Theme,
    };
    MarketEntry {
        id: theme.id,
        kind,
        name: theme.name,
        version: theme.version,
        description: theme.description,
        publisher: theme.author,
        license: theme.license,
        tags: theme.tags,
        url: theme.url,
        sha256: theme.sha256,
        size: theme.size,
        permissions: None,
        notes: None,
        engines: None,
        needs: None,
    }
}

/// Whether an index is the endue market's (`endue` is its URL prefix): under the prefix, with no
/// step that leaves it (`..`, an encoded dot or slash, a backslash, an empty segment) and no query.
pub(crate) fn verified(market: &str, endue: &str) -> bool {
    under(market, endue)
        || (endue == ENDUE_MARKET
            && matches!(
                market.strip_prefix(DESK_MARKET),
                Some("views/index.json" | "themes/index.json" | "design-systems/index.json")
            ))
}

/// Whether `market` sits under `prefix` with no step that leaves it.
pub(crate) fn under(market: &str, prefix: &str) -> bool {
    let Some(rest) = market.strip_prefix(prefix) else {
        return false;
    };
    let lower = rest.to_ascii_lowercase();
    let leaves = ["%2e", "%2f", "%5c", "\\", "//", "?", "#", "@"]
        .iter()
        .any(|bad| lower.contains(bad));
    !leaves
        && !rest
            .split('/')
            .any(|segment| segment == ".." || segment == ".")
}

/// Read historical first-party indexes and bundles from the canonical source while retaining
/// their original URLs in the user's settings, installation records and permission grants.
pub(crate) fn fetch_url<'a>(url: &'a str, endue: &str) -> Cow<'a, str> {
    if endue == ENDUE_MARKET
        && let Some(path) = url.strip_prefix(DESK_MARKET)
    {
        return Cow::Owned(format!("{ENDUE_MARKET}{path}"));
    }
    Cow::Borrowed(url)
}

/// The permissions in `asked` that `given` does not hold, in `asked`'s order.
pub(crate) fn missing(asked: &[Permission], given: &[Permission]) -> Vec<Permission> {
    let given: Vec<Value> = given.iter().map(|p| json!(p)).collect();
    asked
        .iter()
        .filter(|p| !given.contains(&json!(p)))
        .cloned()
        .collect()
}

/// One permission as a short line for a message: its name and what it names.
pub(crate) fn describe(permission: &Permission) -> String {
    let value = json!(permission);
    let name = value["permission"].as_str().unwrap_or("?").to_owned();
    let mut rest: Vec<String> = Vec::new();
    if let Some(fields) = value.as_object() {
        for (key, field) in fields.iter().filter(|(key, _)| *key != "permission") {
            rest.push(format!("{key} {field}"));
        }
    }
    if rest.is_empty() {
        name
    } else {
        format!("{name} ({})", rest.join(", "))
    }
}

#[cfg(test)]
mod tests {
    use super::{ENDUE_MARKET, verified};

    const ENDUE: &str = ENDUE_MARKET;

    #[test]
    fn an_index_is_endues_only_under_its_prefix_with_no_way_out() {
        assert!(verified(&format!("{ENDUE}index.json"), ENDUE));
        assert!(verified(&format!("{ENDUE}views/index.json"), ENDUE));
        for out in [
            "https://raw.githubusercontent.com/someone/else/main/market/index.json".to_owned(),
            format!("{ENDUE}../../../../someone/else/main/index.json"),
            format!("{ENDUE}%2e%2e/%2E%2E/index.json"),
            format!("{ENDUE}a/..%2Findex.json"),
            format!("{ENDUE}a\\..\\index.json"),
            format!("{ENDUE}./index.json"),
            format!("{ENDUE}a//index.json"),
            format!("{ENDUE}index.json?x=../.."),
        ] {
            assert!(!verified(&out, ENDUE), "{out}");
        }
    }

    #[test]
    fn stored_official_indexes_keep_their_trust_only_in_the_official_market() {
        let old = "https://raw.githubusercontent.com/endue-ai/Desk/main/market/";
        let custom = "https://market.example.test/";
        for path in [
            "views/index.json",
            "themes/index.json",
            "design-systems/index.json",
        ] {
            let index = format!("{old}{path}");
            assert!(verified(&index, ENDUE_MARKET));
            assert!(!verified(&index, custom));
        }
        assert!(!verified(&format!("{old}other/index.json"), ENDUE_MARKET));
        assert!(!verified(custom, ENDUE_MARKET));
        assert!(verified(custom, custom));
    }
}
