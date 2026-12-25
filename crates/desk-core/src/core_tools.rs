//! Commands as agents' tools (ADR 0088). A registration takes what it leaves out from the
//! provider's manifest (`described`): the description, the args and result schemas, `agent`,
//! `readOnly`, the undo (one of the provider's own commands, ADR 0936) and `irreversible`. Commands
//! marked `agent` are the desk's tools: cmd.tools lists them for a caller (an agent sees those its
//! allowlist could let it run, an installed app's as granted (ADR 0268), anyone else those its
//! grants cover), and the desk's brain turns offer them (`offer`) with two tools of the desk's own:
//! desk-tools, which answers cmd.tools, and desk-run, which runs a command by id. A tool's name is
//! its command id with every dot an underscore; command ids hold no underscores, so the name gives
//! the id back, and the desk's two names, with no underscore, are never a command's.

use desk_brain::ToolDefinition;
use desk_bridge::{
    BrainDesk, BridgeError, CmdInvokePermission, CmdRegisterParams, CmdToolsParams, CmdToolsResult,
    CommandContribution, CommandInfo, CommandTool, ErrorCode, Permission,
};
use serde_json::{Map, Value, json};

use crate::agents::agent_of;
use crate::cmd_ids::{mcp_server_of, own_ids, own_undo};
use crate::handler::{Answer, Core, error, json};
use crate::perm::{Target, covers};
use crate::tool_rank::{direct, naming};

/// The tool that lists the desk's tools (cmd.tools).
pub(crate) const DESK_TOOLS: &str = "desk-tools";
/// The tool that runs one of the desk's commands by id.
pub(crate) const DESK_RUN: &str = "desk-run";
/// The provider of the runtime's own commands.
const DESK: &str = "desk";
/// The most tools one brain turn offers (`specs/brain/v0`, `TurnRequest.tools`).
pub(crate) const TURN_TOOLS: usize = 32;
/// The commands every turn names when not all fit, which no line's words call for: her word on how
/// far along she is (ADR 0670), her check before she says a task is done (ADR 0671), her split of a
/// request into parts that run at once (ADR 0781) and her hands in the person's apps (ADR 0976).
pub(crate) const PINNED: &[&str] = &[
    "desk.eris.progress",
    crate::eris_lines::CHECK_COMMAND,
    "desk.eris.split",
    "endue.computer.steps",
];
/// The desk's command a line follows a running request with (ADR 0779): pinned too while another
/// of the person's requests goes on.
pub(crate) const AFTER: &str = "desk.eris.after";
/// The longest tool name a brain turn takes.
const NAME_MAX: usize = 64;
/// How many tools cmd.tools answers when the call names no limit.
const LIMIT: u64 = 50;

impl Core {
    /// The command a cmd.register of `caller` makes: the call's fields, else what the caller's
    /// manifest declares for the id. The desk supplies its own `irreversible` marker and `risk`.
    /// An agent command needs a description, and an irreversible one is never read-only.
    pub(crate) fn described(
        &self,
        caller: &str,
        params: CmdRegisterParams,
    ) -> Result<CommandInfo, BridgeError> {
        own_ids(caller, &params.id)?;
        let (built_in, declared) = self.manifest_command(caller, &params.id);
        let declared = declared.as_ref();
        if built_in {
            check_agent_contract(&params, declared)?;
        }
        let field = |pick: fn(&CommandContribution) -> Option<bool>| declared.and_then(pick);
        let made = self.made_reach(caller);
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
            // An app Eris made that reaches outside: what its manifest does not mark read-only.
            None if made == Some(true) => field(|c| c.read_only) != Some(true),
            None => field(|c| c.irreversible) == Some(true),
        };
        // An app Eris made has its marks from the manifest app.save checked (ADR 0949).
        let read_only = params.read_only.filter(|_| made.is_none());
        // Why it waits (ADR 0464): an MCP server says nothing of it, so its commands always wait.
        let risk = match mcp_server_of(caller) {
            Some(_) => None,
            None if caller == DESK => params.risk,
            None => declared.and_then(|c| c.risk),
        }
        .filter(|_| irreversible);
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
            read_only: read_only.or(field(|c| c.read_only)).filter(|on| *on),
            irreversible: irreversible.then_some(true),
            risk,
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
        own_undo(caller, &info.id, info.undo.as_deref())?;
        if info.read_only.is_some() && irreversible {
            let why = format!("{} is irreversible, so it cannot be read-only", info.id);
            return Err(error(ErrorCode::InvalidParams, why));
        }
        Ok(info)
    }

    /// The agent commands `caller` may see; with a query, those it bears on, the best first
    /// (ADR 0495), and how many matched past the limit.
    pub(crate) fn cmd_tools(&self, caller: &str, params: CmdToolsParams) -> Answer {
        let limit = usize::try_from(params.limit.unwrap_or(LIMIT).min(200)).unwrap_or(200);
        let allow = agent_of(caller).map(|agent| self.allowlist(agent));
        let commands = self.work_listed(caller, self.agent_commands());
        let order: Vec<usize> = match params.query.as_deref() {
            Some(query) => self
                .ranked(&commands, query, None)
                .into_iter()
                .map(|(n, _)| n)
                .collect(),
            None => (0..commands.len()).collect(),
        };
        let words = self.registry().words();
        let mut commands: Vec<Option<CommandInfo>> = commands.into_iter().map(Some).collect();
        let mut tools: Vec<CommandTool> = order
            .into_iter()
            .filter_map(|n| commands.get_mut(n).and_then(Option::take))
            .filter_map(|info| {
                let name = words.name(&info.provider);
                self.tool_for(caller, allow.as_deref(), info, name)
            })
            .collect();
        let more = u64::try_from(tools.len().saturating_sub(limit)).unwrap_or(u64::MAX);
        tools.truncate(limit);
        json(CmdToolsResult {
            tools,
            more: (more > 0).then_some(more),
        })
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
    /// command by name when all of them fit in the turn. When they do not, the `PINNED` ones
    /// and those `turn_order` gives (ADR 0495, ADR 0975): what `line` bears on and the commands of the
    /// app in front on `desk` (ADR 0109), as many as fit; desk-tools finds the others.
    pub(crate) fn offer(
        &self,
        turn: &str,
        desk: Option<&BrainDesk>,
        line: &str,
    ) -> Option<Vec<ToolDefinition>> {
        let commands = self.turn_commands(self.agent_commands());
        // In a folder its commands come whatever the line says (ADR 0892).
        let (commands, work) = self.work_offered(turn, commands);
        // What the decision model said of the line, when it picked nothing (ADR 0730).
        let hint = self.quick.hint_of(turn).filter(|_| !self.works(turn));
        let hint = hint.unwrap_or_default();
        // A line the decision model is sure needs words alone offers no tool (ADR 0799).
        if hint.words {
            return None;
        }
        // Eris keeps facts on a desk with memory, whether or not apps offer commands (ADR 0096).
        let remember = self.memory().is_some();
        let none = commands.is_empty() && work.is_empty();
        if none && !remember {
            return None;
        }
        let mut tools = Vec::new();
        if !none {
            tools.extend([desk_tools(), desk_run()]);
        }
        if remember {
            tools.push(crate::eris_context::desk_remember());
        }
        tools.extend(work);
        // A line plainly talk: the desk's own two tools find and run any command it turns out to
        // need, and the turn is the smaller for it (ADR 0730).
        if hint.talk && !none {
            return Some(tools);
        }
        let room = TURN_TOOLS - tools.len();
        let words = self.registry().words();
        let tool = |info: &CommandInfo| direct(info, words.name(&info.provider));
        let named: Vec<ToolDefinition> = commands.iter().filter_map(tool).collect();
        if named.len() <= room {
            tools.extend(named);
            return Some(tools);
        }
        let others = self.turn_stops.going().iter().any(|(id, _)| id != turn);
        let pinned = |info: &CommandInfo| {
            info.id.starts_with(&info.provider)
                && (PINNED.contains(&info.id.as_str()) || (others && info.id == AFTER))
        };
        tools.extend(commands.iter().filter(|c| pinned(c)).filter_map(tool));
        // The decision model's likeliest commands come next, so they are in the turn (ADR 0730).
        let hinted = |info: &CommandInfo| hint.commands.contains(&info.id) && !pinned(info);
        for id in &hint.commands {
            if tools.len() == TURN_TOOLS {
                break;
            }
            let info = commands.iter().find(|c| &c.id == id && !pinned(c));
            tools.extend(info.and_then(tool));
        }
        for n in self.turn_order(&commands, desk, line) {
            if tools.len() == TURN_TOOLS {
                break;
            }
            let info = commands.get(n).filter(|c| !pinned(c) && !hinted(c));
            tools.extend(info.and_then(tool));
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
        app: Option<&str>,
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
            description: naming(info.description.unwrap_or_default(), app),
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
        let registry = self.registry();
        let (built_in, declared) = registry.command(provider, id).unwrap_or_default();
        (built_in, declared.cloned())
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

fn desk_tools() -> ToolDefinition {
    ToolDefinition {
        name: DESK_TOOLS.to_owned(),
        description: "List the commands of the desk's apps you can run as tools: what each \
            does, its args (argsSchema), what it answers (resultSchema), whether it only reads, \
            whether a call may wait for the person's approval (irreversible) and whether a grant \
            of yours covers it already (granted). Words in query, in any language, find the \
            commands they bear on, the best first; more says how many matched past limit."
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
#[path = "core_tools_tests.rs"]
mod tests;
