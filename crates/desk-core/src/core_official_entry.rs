//! An official app of the desk's own release list as a market entry (ADR 0861): verified,
//! published by endue under this repository's licence, asking the permissions the list names.

use desk_bridge::{MarketEntry, MarketKind};
use desk_update::generated::ReleaseAppKind;
use desk_update::official::{Official, OfficialApp};
use serde_json::Value;

/// The listed apps as market entries: verified, published by endue under this repository's licence.
pub(super) fn entries(list: &Official) -> Result<Vec<MarketEntry>, String> {
    let mut entries = Vec::new();
    for (id, app) in list.apps() {
        entries.push(entry(id, app, list.version())?);
    }
    Ok(entries)
}

pub(crate) fn entry(id: &str, app: &OfficialApp, version: &str) -> Result<MarketEntry, String> {
    let mut permissions = Vec::new();
    for asked in &app.permissions {
        let permission = serde_json::from_value(Value::Object(asked.clone())).map_err(|e| {
            format!("the official list of {version} lists for {id} a permission this desk cannot read ({e})")
        })?;
        permissions.push(permission);
    }
    let kind = match app.kind {
        ReleaseAppKind::App => MarketKind::App,
        ReleaseAppKind::View => MarketKind::View,
        ReleaseAppKind::Pack => MarketKind::Pack,
        ReleaseAppKind::Theme => MarketKind::Theme,
        ReleaseAppKind::DesignSystem => MarketKind::DesignSystem,
    };
    Ok(MarketEntry {
        id: id.to_owned(),
        kind,
        name: app.name.clone(),
        version: app.version.clone(),
        description: None,
        publisher: "endue".to_owned(),
        license: "Apache-2.0".to_owned(),
        tags: None,
        url: app.url.clone(),
        sha256: app.sha256.clone(),
        size: app.size,
        permissions: Some(permissions),
        notes: None,
        engines: None,
        needs: None,
    })
}
