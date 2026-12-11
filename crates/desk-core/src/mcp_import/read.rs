//! What another tool's configuration lists, as found: each server's name, launch and variables, or
//! why it cannot run here. Values written for variables are kept only as "has a value".

use std::collections::BTreeMap;

use serde_json::Value;

/// One server as the file describes it.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Found {
    pub(crate) name: String,
    pub(crate) command: Option<String>,
    /// A local web service's address, in place of a command.
    pub(crate) url: Option<String>,
    pub(crate) args: Vec<String>,
    /// Each variable it passes, and whether the file writes a value for it.
    pub(crate) env: BTreeMap<String, bool>,
    /// Why it cannot be imported, when it cannot.
    pub(crate) reason: Option<String>,
}

/// The servers of a JSON file's `key` object (`mcpServers`, or `servers` for VS Code).
pub(crate) fn json_servers(root: &Value, key: &str) -> Vec<Found> {
    let Some(servers) = root.get(key).and_then(Value::as_object) else {
        return Vec::new();
    };
    servers
        .iter()
        .map(|(name, entry)| {
            let mut found = Found {
                name: name.clone(),
                ..Found::default()
            };
            let url = entry.get("url").and_then(Value::as_str);
            let kind = entry.get("type").and_then(Value::as_str);
            let kind = kind.unwrap_or(if url.is_some() { "http" } else { "stdio" });
            if kind != "stdio" {
                let headers = entry.get("headers").is_some_and(|h| h != &Value::Null);
                return web(found, kind, url, headers);
            }
            found.command = entry
                .get("command")
                .and_then(Value::as_str)
                .map(str::to_owned);
            found.args = strings(entry.get("args"));
            if let Some(env) = entry.get("env").and_then(Value::as_object) {
                for (name, value) in env {
                    let written = value.as_str().is_none_or(|v| !forwards(v, name));
                    found.env.insert(name.clone(), written);
                }
            }
            judge(found)
        })
        .collect()
}

/// Codex's `[mcp_servers.<name>]` tables.
pub(crate) fn codex_servers(root: &toml::Table) -> Vec<Found> {
    let Some(servers) = root.get("mcp_servers").and_then(toml::Value::as_table) else {
        return Vec::new();
    };
    servers
        .iter()
        .map(|(name, entry)| {
            let mut found = Found {
                name: name.clone(),
                ..Found::default()
            };
            if let Some(url) = entry.get("url") {
                let headers = ["http_headers", "env_http_headers", "bearer_token_env_var"]
                    .iter()
                    .any(|key| entry.get(key).is_some());
                return web(found, "http", url.as_str(), headers);
            }
            found.command = entry
                .get("command")
                .and_then(|c| c.as_str())
                .map(str::to_owned);
            found.args = entry
                .get("args")
                .and_then(toml::Value::as_array)
                .map(|args| args.iter().map(toml_text).collect())
                .unwrap_or_default();
            if let Some(env) = entry.get("env").and_then(toml::Value::as_table) {
                for (name, value) in env {
                    let written = value.as_str().is_none_or(|v| !forwards(v, name));
                    found.env.insert(name.clone(), written);
                }
            }
            if let Some(names) = entry.get("env_vars").and_then(toml::Value::as_array) {
                for name in names.iter().filter_map(toml::Value::as_str) {
                    found.env.entry(name.to_owned()).or_insert(false);
                }
            }
            judge(found)
        })
        .collect()
}

/// A web server: a loopback Streamable HTTP one is imported by its url; any other is not.
fn web(mut found: Found, kind: &str, url: Option<&str>, headers: bool) -> Found {
    let local = url.filter(|url| crate::mcp_local::mcp_loopback(url).is_some());
    found.reason = Some(match (kind, local) {
        ("http" | "streamable-http" | "streamableHttp", Some(_)) if headers => {
            "it sends headers, which the desk does not keep yet".to_owned()
        }
        ("http" | "streamable-http" | "streamableHttp", Some(url)) => {
            found.url = Some(url.to_owned());
            return found;
        }
        ("sse", _) => "an older HTTP+SSE server, which the desk does not speak".to_owned(),
        _ => format!("a remote server ({kind}), not one on this computer"),
    });
    found
}

/// Whether a written value only hands on the variable of the same name (`${NAME}`, `${env:NAME}`).
fn forwards(value: &str, name: &str) -> bool {
    value.is_empty()
        || value == format!("${{{name}}}")
        || value == format!("${{env:{name}}}")
        || value == format!("${name}")
}

/// Mark what cannot be imported: no command, too many arguments, a variable name the desk refuses.
fn judge(mut found: Found) -> Found {
    if found.command.as_deref().is_none_or(|c| c.trim().is_empty()) {
        found.reason = Some("it has no command".to_owned());
    } else if found.args.len() > 128 || found.env.len() > 64 {
        found.reason = Some("it has more arguments or variables than the desk keeps".to_owned());
    } else if let Some(bad) = found.env.keys().find(|name| !env_name(name)) {
        found.reason = Some(format!("{bad:?} is not a variable name the desk passes"));
    }
    found
}

/// The rule McpEnvName follows.
fn env_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && name.len() <= 128
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn strings(value: Option<&Value>) -> Vec<String> {
    let Some(items) = value.and_then(Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .map(|item| match item {
            Value::String(text) => text.clone(),
            other => other.to_string(),
        })
        .collect()
}

fn toml_text(value: &toml::Value) -> String {
    match value {
        toml::Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}
