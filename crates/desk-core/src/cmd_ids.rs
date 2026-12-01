//! Whose command ids a caller may register (`specs/app/v0`, `contributes.commands`): an app
//! its own, an MCP server `mcp.<name>.*` (ADR 0098), an agent none; the desk and the CLI register the
//! desk's own and the aliases it answers.

use desk_bridge::{BridgeError, ErrorCode};

use crate::agents::agent_of;
use crate::handler::error;

/// The provider of the runtime's own commands.
const DESK: &str = "desk";

/// Refuse a registration outside the caller's own ids: an app registers only `<its id>.*`
/// (`specs/app/v0`, `contributes.commands`), so no app takes the id of a command another
/// app or the desk provides while that one is away; an agent registers none, since its words are
/// no app's. The desk (`desk`) and the CLI register the desk's own and the aliases it answers;
/// an MCP server's rule is its own (`described`).
pub(crate) fn own_ids(caller: &str, id: &str) -> Result<(), BridgeError> {
    if agent_of(caller).is_some() {
        let why = format!("{caller} is an agent: it registers no commands");
        return Err(error(ErrorCode::PermissionDenied, why));
    }
    let app = !matches!(caller, DESK | "cli") && !caller.contains(':');
    if app && !id.starts_with(&format!("{caller}.")) {
        let why = format!("{caller} registers only {caller}.* commands, not {id}");
        return Err(error(ErrorCode::InvalidParams, why));
    }
    Ok(())
}

/// What an MCP server's caller id starts with (ADR 0098).
const MCP: &str = "mcp:";

/// The caller an MCP server named in init.yaml (`mcp.servers.<name>`) runs as, when the name is
/// one Desk can use: a letter, then lowercase letters, digits or dashes, 32 characters at most.
pub fn mcp_caller(server: &str) -> Option<String> {
    let mut chars = server.chars();
    let first = chars.next().is_some_and(|c| c.is_ascii_lowercase());
    let rest = chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    (first && rest && server.len() <= 32).then(|| format!("{MCP}{server}"))
}

/// The server name of an `mcp:<name>` caller.
pub(crate) fn mcp_server_of(caller: &str) -> Option<&str> {
    caller.strip_prefix(MCP)
}
