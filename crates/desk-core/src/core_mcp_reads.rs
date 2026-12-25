//! mcp.resources, mcp.readResource, mcp.prompts and mcp.getPrompt (ADR 0566): what a ready local MCP
//! server offers besides tools, read for the person. The supervisor attaches a reader for each server
//! while it is ready ([`Core::mcp_attach_reader`]) and takes it away when it stops; with none, the
//! methods are `unsupported`. Text is cut at 256 KB and binary parts are answered by size. Agents do
//! not reach these: the methods are the person's own, like the rest of `mcp.*`.

use std::collections::BTreeMap;
use std::sync::Arc;

use desk_bridge::{
    BridgeError, ErrorCode, McpGetPromptParams, McpGetPromptResult, McpPrompt, McpPromptsParams,
    McpPromptsResult, McpReadResourceParams, McpReadResourceResult, McpResource,
    McpResourceContent, McpResourcesParams, McpResourcesResult,
};

use crate::handler::{Answer, Core, error, json};
use crate::sync::lock;

/// The most text of one resource part answered.
const TEXT_MAX: usize = 256 * 1024;

/// A ready server's resources and prompts, as the supervisor reaches them. An error is answered as
/// it is given.
pub trait McpReader: Send + Sync {
    fn resources(&self) -> Result<Vec<McpResource>, BridgeError>;
    fn read(&self, uri: &str) -> Result<Vec<McpResourceContent>, BridgeError>;
    fn prompts(&self) -> Result<Vec<McpPrompt>, BridgeError>;
    fn prompt(
        &self,
        name: &str,
        arguments: BTreeMap<String, String>,
    ) -> Result<McpGetPromptResult, BridgeError>;
}

impl Core {
    /// Reach server `id`'s resources and prompts through `reader` while it is ready.
    pub fn mcp_attach_reader(&self, id: &str, reader: Arc<dyn McpReader>) {
        lock(&self.mcp.readers).insert(id.to_owned(), reader);
    }

    /// Server `id` is no longer ready.
    pub fn mcp_detach_reader(&self, id: &str) {
        lock(&self.mcp.readers).remove(id);
    }

    /// The reader of server `id`, for the person only.
    fn mcp_reader(
        &self,
        caller: &str,
        scope: desk_bridge::ConnectorManagePermission,
        id: &str,
    ) -> Result<Arc<dyn McpReader>, BridgeError> {
        self.mcp_check(caller, scope)?;
        let known =
            self.init().mcp.contains_key(id) || lock(&self.mcp.local).file.servers.contains_key(id);
        if !known {
            return Err(error(ErrorCode::NotFound, format!("no MCP server {id}")));
        }
        let reader = lock(&self.mcp.readers).get(id).cloned();
        reader.ok_or_else(|| error(ErrorCode::Unsupported, format!("{id} is not connected")))
    }

    pub(crate) fn mcp_resources(&self, caller: &str, params: McpResourcesParams) -> Answer {
        let reader = self.mcp_reader(caller, params.scope, &params.id)?;
        json(McpResourcesResult {
            resources: reader.resources()?,
        })
    }

    pub(crate) fn mcp_read_resource(&self, caller: &str, params: McpReadResourceParams) -> Answer {
        let reader = self.mcp_reader(caller, params.scope, &params.id)?;
        let contents = reader.read(&params.uri)?.into_iter().map(cut).collect();
        json(McpReadResourceResult { contents })
    }

    pub(crate) fn mcp_prompts(&self, caller: &str, params: McpPromptsParams) -> Answer {
        let reader = self.mcp_reader(caller, params.scope, &params.id)?;
        json(McpPromptsResult {
            prompts: reader.prompts()?,
        })
    }

    pub(crate) fn mcp_get_prompt(&self, caller: &str, params: McpGetPromptParams) -> Answer {
        let reader = self.mcp_reader(caller, params.scope, &params.id)?;
        json(reader.prompt(&params.name, params.arguments.unwrap_or_default())?)
    }
}

/// A part with its text cut at `TEXT_MAX`, on a character boundary.
fn cut(mut part: McpResourceContent) -> McpResourceContent {
    if let Some(text) = part.text.as_mut()
        && text.len() > TEXT_MAX
    {
        let mut end = TEXT_MAX;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
        part.cut = Some(true);
    }
    part
}
