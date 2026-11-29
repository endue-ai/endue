//! Resources: `desk://apps`, every app with the commands it provides now, and
//! `desk://apps/<id>`, one app with its whole manifest. Both are JSON, read as `cli`.

use serde_json::{Value, json};

use crate::call::RpcError;
use crate::catalog::Catalog;
use crate::desk::Desk;
use crate::rpc::{INTERNAL_ERROR, RESOURCE_NOT_FOUND};
use crate::tools::Selection;

pub(crate) const INDEX: &str = "desk://apps";
const ONE: &str = "desk://apps/";
const JSON: &str = "application/json";

/// `resources/list`: the index, and one resource per installed app while the desk runs.
pub(crate) fn list(desk: &Desk) -> Value {
    let mut resources = vec![json!({
        "uri": INDEX,
        "name": "apps",
        "title": "endue apps",
        "description": "The apps installed in the running endue app with the commands each provides now",
        "mimeType": JSON
    })];
    if let Ok(catalog) = Catalog::read(desk) {
        for app in catalog.apps() {
            let id = app["id"].as_str().unwrap_or_default();
            let manifest = &app["manifest"];
            let mut resource = json!({
                "uri": format!("{ONE}{id}"),
                "name": id,
                "title": manifest.get("name").unwrap_or(&app["id"]),
                "mimeType": JSON
            });
            if let Some(description) = manifest.get("description") {
                resource["description"] = description.clone();
            }
            resources.push(resource);
        }
    }
    json!({ "resources": resources })
}

/// `resources/read`.
pub(crate) fn read(desk: &Desk, selection: &Selection, uri: &str) -> Result<Value, RpcError> {
    let not_found = || (RESOURCE_NOT_FOUND, format!("no resource {uri}"));
    let one = uri.strip_prefix(ONE);
    if uri != INDEX && one.is_none_or(str::is_empty) {
        return Err(not_found());
    }
    let catalog = Catalog::read(desk).map_err(|failure| (INTERNAL_ERROR, failure.message))?;
    let content = match one {
        None => catalog.apps_json(None, selection),
        Some(id) => catalog.app_json(id, selection),
    };
    let content = content.ok_or_else(not_found)?;
    Ok(json!({
        "contents": [{ "uri": uri, "mimeType": JSON, "text": content.to_string() }]
    }))
}
