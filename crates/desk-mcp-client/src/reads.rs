//! A ready server's resources and prompts for the core (ADR 0566): the [`McpReader`] the server's
//! thread attaches while it is ready. Lists follow `nextCursor` for at most 50 pages; a prompt's
//! messages keep their text parts only. A server that does not offer resources or prompts answers
//! `unsupported`; an error it answers is `invalid_value`, a lost connection `io_error`.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{
    BridgeError, ErrorCode, McpGetPromptResult, McpPrompt, McpPromptArgument, McpPromptMessage,
    McpPromptRole, McpResource, McpResourceContent,
};
use desk_core::McpReader;
use serde_json::{Value, json};

use crate::rpc::Failure;
use crate::session::Session;

/// How long one read may take.
const WAIT: Duration = Duration::from_secs(30);
/// The most pages of a list followed.
const PAGES: usize = 50;

pub(crate) struct Reader {
    pub(crate) server: String,
    pub(crate) session: Arc<Session>,
}

impl Reader {
    fn offered(&self, capability: &str) -> Result<(), BridgeError> {
        if self.session.offers(capability) {
            return Ok(());
        }
        let why = format!("{} offers no {capability}", self.server);
        Err(failure(ErrorCode::Unsupported, why))
    }

    /// Every item under `key` of `method`'s pages.
    fn list(&self, method: &str, key: &str) -> Result<Vec<Value>, BridgeError> {
        let mut items = Vec::new();
        let mut cursor: Option<String> = None;
        for _ in 0..PAGES {
            let params = cursor
                .as_ref()
                .map_or(json!({}), |c| json!({ "cursor": c }));
            let page = self.session.request(method, params, WAIT).map_err(failed)?;
            items.extend(
                page.get(key)
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default(),
            );
            cursor = page
                .get("nextCursor")
                .and_then(Value::as_str)
                .map(str::to_owned);
            if cursor.is_none() {
                break;
            }
        }
        Ok(items)
    }
}

impl McpReader for Reader {
    fn resources(&self) -> Result<Vec<McpResource>, BridgeError> {
        self.offered("resources")?;
        let items = self.list("resources/list", "resources")?;
        Ok(items
            .iter()
            .filter_map(|item| {
                Some(McpResource {
                    uri: text(item, "uri")?,
                    name: text(item, "name")?,
                    title: text(item, "title"),
                    description: text(item, "description"),
                    mime_type: text(item, "mimeType"),
                })
            })
            .collect())
    }

    fn read(&self, uri: &str) -> Result<Vec<McpResourceContent>, BridgeError> {
        self.offered("resources")?;
        let params = json!({ "uri": uri });
        let answer = self
            .session
            .request("resources/read", params, WAIT)
            .map_err(failed)?;
        let parts = answer.get("contents").and_then(Value::as_array).cloned();
        Ok(parts
            .unwrap_or_default()
            .iter()
            .map(|part| McpResourceContent {
                uri: text(part, "uri").unwrap_or_else(|| uri.to_owned()),
                mime_type: text(part, "mimeType"),
                text: text(part, "text"),
                cut: None,
                // Base64 holds three bytes in four characters.
                bytes: part
                    .get("blob")
                    .and_then(Value::as_str)
                    .and_then(|b| u64::try_from(b.len() / 4 * 3).ok()),
            })
            .collect())
    }

    fn prompts(&self) -> Result<Vec<McpPrompt>, BridgeError> {
        self.offered("prompts")?;
        let items = self.list("prompts/list", "prompts")?;
        Ok(items
            .iter()
            .filter_map(|item| {
                let arguments = item.get("arguments").and_then(Value::as_array);
                let arguments = arguments.into_iter().flatten().filter_map(|arg| {
                    Some(McpPromptArgument {
                        name: text(arg, "name")?,
                        description: text(arg, "description"),
                        required: arg.get("required") == Some(&json!(true)),
                    })
                });
                Some(McpPrompt {
                    name: text(item, "name")?,
                    title: text(item, "title"),
                    description: text(item, "description"),
                    arguments: arguments.collect(),
                })
            })
            .collect())
    }

    fn prompt(
        &self,
        name: &str,
        arguments: BTreeMap<String, String>,
    ) -> Result<McpGetPromptResult, BridgeError> {
        self.offered("prompts")?;
        let params = json!({ "name": name, "arguments": arguments });
        let answer = self
            .session
            .request("prompts/get", params, WAIT)
            .map_err(failed)?;
        let listed = answer.get("messages").and_then(Value::as_array).cloned();
        let listed = listed.unwrap_or_default();
        let messages = listed.iter().filter_map(|message| {
            let role = match message.get("role").and_then(Value::as_str) {
                Some("assistant") => McpPromptRole::Assistant,
                _ => McpPromptRole::User,
            };
            let content = message.get("content")?;
            let parts = match content {
                Value::Array(parts) => parts.clone(),
                one => vec![one.clone()],
            };
            let texts: Vec<String> = parts.iter().filter_map(|p| text(p, "text")).collect();
            Some(McpPromptMessage {
                role,
                text: texts.join("\n"),
            })
        });
        Ok(McpGetPromptResult {
            description: text(&answer, "description"),
            messages: messages.collect(),
        })
    }
}

fn text(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn failure(code: ErrorCode, message: String) -> BridgeError {
    BridgeError {
        code,
        message,
        permission: None,
    }
}

fn failed(why: Failure) -> BridgeError {
    let code = match why {
        Failure::Rpc { .. } => ErrorCode::InvalidValue,
        _ => ErrorCode::IoError,
    };
    failure(code, why.to_string())
}
