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
    /// or tool name, or through desk-run. desk-tools, desk-remember, bridge methods and opening a
    /// folder to work in do not.
    pub(crate) fn changes(&self, call: &ToolCall) -> bool {
        let named = if call.name == DESK_RUN {
            call.arguments.get("command").and_then(Value::as_str)
        } else {
            Some(call.name.as_str())
        };
        let info = named
            .and_then(|name| self.command_named(name))
            .and_then(|id| self.command(&id));
        info.is_some_and(|info| info.read_only != Some(true) && info.id != crate::work::OPEN)
    }

    /// Whether Eris checks a task before she says it is done: on unless the person turned it off.
    pub(crate) fn checks_on(&self) -> bool {
        self.setting_in_force("desk", CHECK_SETTING) != Some(Value::Bool(false))
    }

    /// The agent commands a turn may offer: all of them, without the check when it is off,
    /// without handing work to a local agent when none is here (`HAND_OVER`, ADR 0884), and
    /// without an app's command the desk's own does the same as (`COVERED`).
    pub(crate) fn turn_commands(&self, mut commands: Vec<CommandInfo>) -> Vec<CommandInfo> {
        if !self.checks_on() {
            commands.retain(|c| c.id != CHECK_COMMAND);
        }
        if commands.iter().any(|c| HAND_OVER.contains(&c.id.as_str())) && self.no_delegates() {
            commands.retain(|c| !HAND_OVER.contains(&c.id.as_str()));
        }
        uncovered(commands)
    }
}

/// The commands that hand work to a local agent (Codex, Claude Code): offered only while one is on
/// this computer, so Eris never reaches for a delegate the person does not have (ADR 0884).
const HAND_OVER: &[&str] = &[
    "desk.agents.ask",
    "desk.agents.work",
    "desk.agents.dispatch",
    "endue.local-agents.ask",
    "endue.local-agents.work",
];

/// An app's command and the desk's own that does the same, which a turn offers in its place: Eris
/// sends to a local agent one way, straight to the agent, not through the Local Agents app and
/// its window (ADR 0770).
const COVERED: &[(&str, &str)] = &[
    ("endue.local-agents.ask", "desk.agents.ask"),
    ("endue.local-agents.work", "desk.agents.work"),
];

/// `commands` without each app command whose desk command (`COVERED`) is among them.
pub(crate) fn uncovered(mut commands: Vec<CommandInfo>) -> Vec<CommandInfo> {
    let has = |id: &str| commands.iter().any(|c| c.id == id);
    let gone: Vec<&str> = COVERED
        .iter()
        .filter(|(_, desk)| has(desk))
        .map(|(app, _)| *app)
        .collect();
    commands.retain(|c| !gone.contains(&c.id.as_str()));
    commands
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn command(id: &str, provider: &str) -> CommandInfo {
        serde_json::from_value(json!({ "id": id, "title": id, "provider": provider })).unwrap()
    }

    fn ids(commands: &[CommandInfo]) -> Vec<&str> {
        commands.iter().map(|c| c.id.as_str()).collect()
    }

    #[test]
    fn the_apps_ask_and_work_give_way_to_the_desks_own() {
        let all = vec![
            command("endue.local-agents.ask", "endue.local-agents"),
            command("endue.local-agents.work", "endue.local-agents"),
            command("endue.local-agents.list", "endue.local-agents"),
            command("desk.agents.ask", "desk"),
            command("desk.agents.work", "desk"),
        ];
        assert_eq!(
            ids(&uncovered(all)),
            [
                "endue.local-agents.list",
                "desk.agents.ask",
                "desk.agents.work"
            ]
        );
    }

    #[test]
    fn without_the_desks_own_the_apps_stay() {
        let all = vec![
            command("endue.local-agents.ask", "endue.local-agents"),
            command("desk.agents.ask", "desk"),
        ];
        assert_eq!(
            ids(&uncovered(all.clone())),
            ["desk.agents.ask"],
            "ask has the desk's own"
        );
        let alone = vec![command("endue.local-agents.work", "endue.local-agents")];
        assert_eq!(ids(&uncovered(alone)), ["endue.local-agents.work"]);
    }
}
