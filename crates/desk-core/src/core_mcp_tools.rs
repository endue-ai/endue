//! mcp.tools and mcp.setTool (ADR 0563): the tools a local MCP server listed at its latest
//! connection, and the person's choice of which are commands. Choices are kept on this device as the
//! tools turned off, per server, for init.yaml servers too; a tool the server adds later starts on.
//! The supervisor hears a change as any other (`mcp_watch`) and reconnects the server, which does not
//! ask the person again, registering only the tools left on.

use desk_bridge::{
    ErrorCode, McpSetToolParams, McpSetToolResult, McpTool, McpToolsParams, McpToolsResult,
};

use crate::handler::{Answer, Core, error, json};
use crate::sync::lock;

impl Core {
    /// The supervisor's word on what server `id` lists now; `enabled` is ignored.
    pub fn mcp_inventory(&self, id: &str, tools: Vec<McpTool>) {
        lock(&self.mcp.inventory).insert(id.to_owned(), tools);
    }

    /// Whether init.yaml or this device defines server `id`.
    fn mcp_known(&self, id: &str) -> bool {
        self.init().mcp.contains_key(id) || lock(&self.mcp.local).file.servers.contains_key(id)
    }

    pub(crate) fn mcp_tools(&self, caller: &str, params: McpToolsParams) -> Answer {
        self.mcp_check(caller, params.scope)?;
        let id = params.id;
        if !self.mcp_known(&id) {
            return Err(error(ErrorCode::NotFound, format!("no MCP server {id}")));
        }
        let off = lock(&self.mcp.local)
            .file
            .tools_off
            .get(&id)
            .cloned()
            .unwrap_or_default();
        let listed = lock(&self.mcp.inventory)
            .get(&id)
            .cloned()
            .unwrap_or_default();
        let tools = listed
            .into_iter()
            .map(|tool| McpTool {
                enabled: !off.contains(&tool.name),
                ..tool
            })
            .collect();
        json(McpToolsResult { tools })
    }

    pub(crate) fn mcp_set_tool(&self, caller: &str, params: McpSetToolParams) -> Answer {
        self.mcp_check(caller, params.scope)?;
        let McpSetToolParams {
            id, tool, enabled, ..
        } = params;
        if !self.mcp_known(&id) {
            return Err(error(ErrorCode::NotFound, format!("no MCP server {id}")));
        }
        let mut local = lock(&self.mcp.local);
        let off = local.file.tools_off.entry(id.clone()).or_default();
        let changed = if enabled {
            off.remove(&tool)
        } else {
            off.insert(tool)
        };
        if off.is_empty() {
            local.file.tools_off.remove(&id);
        }
        if changed {
            local.commit();
        }
        let revision = local.file.revision;
        drop(local);
        if changed {
            self.mcp_changed(&id, true);
        }
        json(McpSetToolResult { revision })
    }
}
