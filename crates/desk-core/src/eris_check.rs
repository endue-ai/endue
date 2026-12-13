//! What the core knows of Eris's check before she says a task is done (ADR 0671): whether a call
//! of her turn changes something (it runs a command not marked read-only), and whether the person
//! left the check on (`desk.eris.check`). The conversation holds her words after a change until she
//! checks, and asks her to once when she does not (`conversation/check.rs`).

use desk_brain::ToolCall;
use desk_bridge::CommandInfo;
use serde_json::Value;

use crate::core_tools::DESK_RUN;
use crate::eris_lines::CHECK_COMMAND;
use crate::handler::Core;

/// The desk's setting that turns the check off, as the core names it.
const CHECK_SETTING: &str = "eris.check";

impl Core {
    /// Whether `call` runs a command that changes something: one not marked read-only, by its id
    /// or tool name, or through desk-run. desk-tools, desk-remember and bridge methods do not.
    pub(crate) fn changes(&self, call: &ToolCall) -> bool {
        let named = if call.name == DESK_RUN {
            call.arguments.get("command").and_then(Value::as_str)
        } else {
            Some(call.name.as_str())
        };
        let info = named
            .and_then(|name| self.command_named(name))
            .and_then(|id| self.command(&id));
        info.is_some_and(|info| info.read_only != Some(true))
    }

    /// Whether Eris checks a task before she says it is done: on unless the person turned it off.
    pub(crate) fn checks_on(&self) -> bool {
        self.setting_in_force("desk", CHECK_SETTING) != Some(Value::Bool(false))
    }

    /// The agent commands a turn may offer: all of them, without the check when it is off.
    pub(crate) fn turn_commands(&self, mut commands: Vec<CommandInfo>) -> Vec<CommandInfo> {
        if !self.checks_on() {
            commands.retain(|c| c.id != CHECK_COMMAND);
        }
        commands
    }
}
