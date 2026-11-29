//! Commands as agents' tools (ADR 0088). A registration takes what it leaves out from the
//! provider's manifest (`described`): the description, the args and result schemas, `agent`,
//! `readOnly`, the undo and `irreversible`. Commands marked `agent` are the desk's tools: cmd.tools
//! lists them for a caller (an agent sees those its allowlist could let it run, an installed
//! app's as granted (ADR 0268), anyone else those its grants cover), and the desk's brain turns offer them (`offer`) with two tools of the desk's
//! own: desk-tools, which answers cmd.tools, and desk-run, which runs a command by id. A tool's
//! name is its command id with every dot an underscore; command ids hold no underscores, so the
//! name gives the id back, and the desk's two names, with no underscore, are never a command's.

use desk_brain::ToolDefinition;
use desk_bridge::{
    BrainDesk, BridgeError, CmdInvokePermission, CmdRegisterParams, CmdToolsParams, CmdToolsResult,
    CommandContribution, CommandInfo, CommandTool, ErrorCode, Permission,
};
use serde_json::{Map, Value, json};

use crate::agents::agent_of;
use crate::desk_context;
use crate::handler::{Answer, Core, error, json};
use crate::perm::{Target, covers};

/// The tool that lists the desk's tools (cmd.tools).
pub(crate) const DESK_TOOLS: &str = "desk-tools";
/// The tool that runs one of the desk's commands by id.
pub(crate) const DESK_RUN: &str = "desk-run";
/// The provider of the runtime's own commands.
const DESK: &str = "desk";
/// The most tools one brain turn offers (`specs/brain/v0`, `TurnRequest.tools`).
const TURN_TOOLS: usize = 32;
/// The longest tool name a brain turn takes.
const NAME_MAX: usize = 64;
/// How many tools cmd.tools answers when the call names no limit.
const LIMIT: u64 = 50;

impl Core {
    /// The command a cmd.register of `caller` makes: the call's fields, else what the caller's
    /// manifest declares for the id. The desk supplies its own `irreversible` marker.
    /// An agent command needs a description, and an irreversible one is never read-only.
    pub(crate) fn described(
        &self,
        caller: &str,
        params: CmdRegisterParams,
    ) -> Result<CommandInfo, BridgeError> {
        let (built_in, declared) = self.manifest_command(caller, &params.id);
        let declared = declared.as_ref();
        if built_in {
            check_agent_contract(&params, declared)?;
        }
        let field = |pick: fn(&CommandContribution) -> Option<bool>| declared.and_then(pick);
        let irreversible = match mcp_server_of(caller) {
            // An MCP server has no manifest: what it says changes nothing is read-only, and the
            // rest is irreversible (ADR 0098). It keeps to its own ids.
            Some(server) => {
                if !params.id.starts_with(&format!("mcp.{server}.")) {
                    let why = format!("{caller} registers only mcp.{server}.* commands");
                    return Err(error(ErrorCode::InvalidParams, why));
                }
                params.read_only != Some(true)
            }
            None if caller == DESK => params.irreversible == Some(true),
            None => field(|c| c.irreversible) == Some(true),
        };
        let info = CommandInfo {
            description: params
                .description
                .filter(|d| !d.is_empty())
                .or_else(|| declared.and_then(|c| c.description.clone())),
            args_schema: params
                .args_schema
                .or_else(|| declared.and_then(|c| c.args.clone())),
            result_schema: params
                .result_schema
                .or_else(|| declared.and_then(|c| c.result.clone())),
            undo: params
                .undo
                .or_else(|| declared.and_then(|c| c.undo.clone())),
            agent: params.agent.or(field(|c| c.agent)).filter(|on| *on),
            read_only: params.read_only.or(field(|c| c.read_only)).filter(|on| *on),
            irreversible: irreversible.then_some(true),
            id: params.id,
            title: params.title,
            keywords: params.keywords,
            when: params.when,
            provider: caller.to_owned(),
        };
        if info.agent.is_some() && info.description.is_none() {
            let why = format!(
                "{} is offered to agents, so it needs a description",
                info.id
            );
            return Err(error(ErrorCode::InvalidParams, why));
        }
        if info.read_only.is_some() && irreversible {
            let why = format!("{} is irreversible, so it cannot be read-only", info.id);
            return Err(error(ErrorCode::InvalidParams, why));
        }
        Ok(info)
    }

    pub(crate) fn cmd_tools(&self, caller: &str, params: CmdToolsParams) -> Answer {
        let limit = usize::try_from(params.limit.unwrap_or(LIMIT).min(200)).unwrap_or(200);
        let query = params.query.unwrap_or_default().to_lowercase();
        let words: Vec<&str> = query.split_whitespace().collect();
        let allow = agent_of(caller).map(|agent| self.allowlist(agent));
        let tools = self
            .agent_commands()
            .into_iter()
            .filter(|info| matches(info, &words))
            .filter_map(|info| self.tool_for(caller, allow.as_deref(), info))
            .take(limit)
            .collect();
        json(CmdToolsResult { tools })
    }

    /// The registered commands marked `agent`, in registration order.
    pub(crate) fn agent_commands(&self) -> Vec<CommandInfo> {
        let registered = self.registered().into_iter();
        let offered = registered.filter(|c| c.agent == Some(true));
        offered
            .filter(|c| !self.manages_permissions(&c.provider))
            .collect()
    }

    /// The registered command a tool call names: by its id, or by its tool name.
    pub(crate) fn command_named(&self, name: &str) -> Option<String> {
        [name.to_owned(), name.replace('_', ".")]
            .into_iter()
            .find(|id| self.command(id).is_some())
    }

    /// The tools the desk's brain turns offer: none without agent commands or memory; else
    /// desk-tools and desk-run, desk-remember on a desk with memory (ADR 0096), and every agent
    /// command by name when all of them fit in the turn. When they do not, the commands of the
    /// apps on `desk` (the focused one's first) and the desk's own come by name as far as they
    /// fit (ADR 0109), and desk-tools finds the rest.
    pub(crate) fn offer(&self, desk: Option<&BrainDesk>) -> Option<Vec<ToolDefinition>> {
        let commands = self.agent_commands();
        // Eris keeps facts on a desk with memory, whether or not apps offer commands (ADR 0096).
        let remember = self.memory().is_some();
        if commands.is_empty() && !remember {
            return None;
        }
        let mut tools = Vec::new();
        if !commands.is_empty() {
            tools.extend([desk_tools(), desk_run()]);
        }
        if remember {
            tools.push(crate::eris_context::desk_remember());
        }
        let room = TURN_TOOLS - tools.len();
        let named: Vec<ToolDefinition> = commands.iter().filter_map(direct).collect();
        if named.len() <= room {
            tools.extend(named);
            return Some(tools);
        }
        let mut first = desk.map(desk_context::apps).unwrap_or_default();
        first.push(DESK.to_owned());
        for provider in &first {
            let left = TURN_TOOLS - tools.len();
            let theirs = commands.iter().filter(|c| &c.provider == provider);
            tools.extend(theirs.filter_map(direct).take(left));
        }
        Some(tools)
    }

    /// The tool names of `provider`'s agent commands, as a turn names them.
    pub(crate) fn tool_names(&self, provider: &str) -> Vec<String> {
        let commands = self.agent_commands().into_iter();
        let theirs = commands.filter(|c| c.provider == provider);
        theirs.filter_map(|c| tool_name(&c.id)).collect()
    }

    /// `info` as `caller` sees it in cmd.tools, or nothing when it may not see it: an agent sees
    /// what its allowlist (`allow`) could let it run, anyone else what its grants cover.
    fn tool_for(
        &self,
        caller: &str,
        allow: Option<&[Permission]>,
        info: CommandInfo,
    ) -> Option<CommandTool> {
        let scope = invoke_scope(&info.id);
        let held = {
            let permissions = self.permissions();
            permissions
                .authorize(caller, &scope, &Target::CommandId(&info.id))
                .is_ok()
        };
        let inside = match allow {
            Some(allow) => allow.is_empty() || allow.iter().any(|a| covers(a, &scope)),
            None => held,
        };
        // Installed tools and Eris's unconditional desk commands need no scope prompt.
        let target = Target::CommandId(&info.id);
        let held = held
            || (allow.is_some()
                && (self.installed_command(&scope, &target)
                    || self.eris_desk_command(caller, &info, None)));
        inside.then(|| CommandTool {
            name: tool_name(&info.id),
            granted: held,
            description: info.description.unwrap_or_default(),
            args_schema: info.args_schema,
            result_schema: info.result_schema,
            read_only: info.read_only,
            irreversible: info.irreversible,
            title: info.title,
            provider: info.provider,
            command: info.id,
        })
    }

    /// The installed provider and what its manifest declares for `id`.
    fn manifest_command(&self, provider: &str, id: &str) -> (bool, Option<CommandContribution>) {
        let Some(app) = self.registry().get(provider) else {
            return (false, None);
        };
        let declared = app
            .manifest
            .and_then(|manifest| manifest.contributes)
            .and_then(|contributes| contributes.commands)
            .unwrap_or_default()
            .into_iter()
            .find(|c| c.id == id);
        (app.built_in, declared)
    }
}

/// A built-in's agent metadata is available before its page runs, so it must match its manifest.
fn check_agent_contract(
    params: &CmdRegisterParams,
    declared: Option<&CommandContribution>,
) -> Result<(), BridgeError> {
    let same = match declared.filter(|c| c.agent == Some(true)) {
        Some(command) => {
            params.agent != Some(false)
                && params
                    .read_only
                    .is_none_or(|read_only| read_only == (command.read_only == Some(true)))
                && params
                    .description
                    .as_ref()
                    .is_none_or(|text| command.description.as_ref() == Some(text))
                && params
                    .args_schema
                    .as_ref()
                    .is_none_or(|args| command.args.as_ref() == Some(args))
                && params
                    .result_schema
                    .as_ref()
                    .is_none_or(|result| command.result.as_ref() == Some(result))
        }
        None => params.agent != Some(true),
    };
    if same {
        return Ok(());
    }
    let why = format!("{} must use the agent metadata in its manifest", params.id);
    Err(error(ErrorCode::InvalidParams, why))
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
fn mcp_server_of(caller: &str) -> Option<&str> {
    caller.strip_prefix(MCP)
}

/// The `cmd:invoke` scope of one command.
pub(crate) fn invoke_scope(id: &str) -> Permission {
    Permission::CmdInvoke(CmdInvokePermission {
        permission: Default::default(),
        ids: vec![id.to_owned()],
    })
}

/// A command's tool name: its id with every dot an underscore, when that fits a brain turn.
pub(crate) fn tool_name(id: &str) -> Option<String> {
    (id.len() <= NAME_MAX).then(|| id.replace('.', "_"))
}

/// Whether every word appears in the command's id, title, description or keywords.
fn matches(info: &CommandInfo, words: &[&str]) -> bool {
    let mut text = format!("{} {}", info.id, info.title);
    for more in info
        .description
        .iter()
        .chain(info.keywords.iter().flatten())
    {
        text.push(' ');
        text.push_str(more);
    }
    let text = text.to_lowercase();
    words.iter().all(|word| text.contains(word))
}

/// An agent command as a tool of its own, when its name and its args schema fit a brain turn.
fn direct(info: &CommandInfo) -> Option<ToolDefinition> {
    let name = tool_name(&info.id)?;
    let mut schema = info.args_schema.clone().unwrap_or_else(|| {
        let none = json!({ "type": "object", "properties": {}, "additionalProperties": false });
        none.as_object().cloned().unwrap_or_default()
    });
    match schema.get("type") {
        None => {
            schema.insert("type".to_owned(), json!("object"));
        }
        Some(kind) if kind != "object" => return None,
        Some(_) => {}
    }
    let mut description = info
        .description
        .clone()
        .unwrap_or_else(|| info.title.clone());
    if info.read_only == Some(true) {
        description.push_str(" It only reads.");
    }
    if info.irreversible == Some(true) {
        description.push_str(" The person approves every call.");
    }
    Some(ToolDefinition {
        name,
        description,
        schema,
    })
}

fn desk_tools() -> ToolDefinition {
    ToolDefinition {
        name: DESK_TOOLS.to_owned(),
        description: "List the commands of the desk's apps you can run as tools: what each \
            does, its args (argsSchema), what it answers (resultSchema), whether it only reads, \
            whether the person approves every call (irreversible) and whether a grant of yours \
            covers it already (granted). Words in query narrow the list."
            .to_owned(),
        schema: object(json!({
            "type": "object",
            "properties": {
                "query": { "type": "string", "minLength": 1, "maxLength": 200 },
                "limit": { "type": "integer", "minimum": 1, "maximum": 200 }
            },
            "additionalProperties": false
        })),
    }
}

fn desk_run() -> ToolDefinition {
    ToolDefinition {
        name: DESK_RUN.to_owned(),
        description: "Run one of the desk's commands by its id (command, as desk-tools lists \
            it) with args that match its argsSchema, and get what it answers. An installed \
            app's command runs without a question; an irreversible command waits for the \
            person's approval."
            .to_owned(),
        schema: object(json!({
            "type": "object",
            "properties": {
                "command": { "type": "string", "pattern": "^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+$" },
                "args": { "type": "object" }
            },
            "required": ["command"],
            "additionalProperties": false
        })),
    }
}

fn object(value: Value) -> Map<String, Value> {
    value.as_object().cloned().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn info(id: &str, args: Option<Value>) -> CommandInfo {
        CommandInfo {
            id: id.to_owned(),
            title: "Title".to_owned(),
            description: Some("Does it.".to_owned()),
            keywords: Some(vec!["Branch".to_owned()]),
            args_schema: args.and_then(|a| a.as_object().cloned()),
            when: None,
            provider: "endue.git".to_owned(),
            undo: None,
            result_schema: None,
            agent: Some(true),
            read_only: Some(true),
            irreversible: None,
        }
    }

    #[test]
    fn a_tool_name_is_the_id_with_underscores_and_fits_a_turn() {
        assert_eq!(
            tool_name("endue.git.state").as_deref(),
            Some("endue_git_state")
        );
        assert_eq!(tool_name("a.b-c").as_deref(), Some("a_b-c"));
        let long = format!("example.{}", "x".repeat(60));
        assert_eq!(tool_name(&long), None);
    }

    #[test]
    fn every_word_of_a_query_must_appear() {
        let state = info("endue.git.state", None);
        assert!(matches(&state, &[]));
        assert!(matches(&state, &["git", "branch"]));
        assert!(matches(&state, &["does"]));
        assert!(!matches(&state, &["git", "push"]));
    }

    #[test]
    fn a_direct_tool_takes_an_object_schema_and_says_it_only_reads() {
        let tool = direct(&info("endue.git.state", None)).unwrap();
        assert_eq!(tool.name, "endue_git_state");
        assert_eq!(tool.schema["type"], "object");
        assert!(tool.description.ends_with("It only reads."));
        let typed = direct(&info("endue.git.diff", Some(json!({ "properties": {} })))).unwrap();
        assert_eq!(typed.schema["type"], "object");
        assert!(direct(&info("endue.git.log", Some(json!({ "type": "array" })))).is_none());
    }
}
