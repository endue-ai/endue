//! Running a pick (ADR 0472): the command goes as the person's own `cmd.invoke` from the desk, so
//! what it waits for is its own tier, and the turn shows it as a brain turn would: started, the
//! command's step and result, what Eris says, completed. The decision model decides no approval.

use desk_bridge::{BrainTurnKind, BrainTurnReason, BrainTurnTool};
use desk_intent::Pick;
use serde_json::{Value, json};

use crate::agent_tools::invoke;
use crate::conversation_sink::Sink;
use crate::conversation_tools::call_step;
use crate::core_shortcut_lines::said_after;
use crate::eris_lines::{FAILED_LINE, localized};
use crate::handler::Core;
use crate::language::Language;

/// The person's own caller.
const PERSON: &str = "desk";

/// The first line of a failed command's error, for people (FT-06).
fn failure_line(output: &Value) -> Option<String> {
    let error = output.get("error")?;
    let text = error
        .get("message")
        .and_then(Value::as_str)
        .or(error.as_str())?;
    let line = text.lines().map(str::trim).find(|l| !l.is_empty())?;
    Some(line.chars().take(200).collect())
}

impl Core {
    /// Run `pick` as turn `turn`, said in `lang`.
    pub(crate) fn run_pick(&self, turn: &str, pick: &Pick, lang: &str) {
        let mut sink = Sink::new(self.events(), turn);
        sink.stop = Some(self.turn_stops.flag(turn));
        sink.publish(BrainTurnKind::Started, None);
        let info = self.command(&pick.command);
        let provider = info
            .as_ref()
            .map_or_else(String::new, |i| i.provider.clone());
        let call_id = format!("{turn}-{}", pick.key);
        let tool = call_step(
            call_id,
            pick.command.clone(),
            provider,
            info.map(|i| i.title),
        );
        sink.step(BrainTurnKind::Tool, tool.clone());
        let (output, failed) = match invoke(&pick.command, pick.args.clone()) {
            Ok(request) => self.invoke_for(turn, PERSON, request),
            Err(why) => (json!({ "error": why }), true),
        };
        let message = failed.then(|| failure_line(&output)).flatten();
        let ok = Some(!failed);
        sink.step(
            BrainTurnKind::ToolResult,
            BrainTurnTool {
                ok,
                message,
                ..tool
            },
        );
        if failed {
            let line = localized(FAILED_LINE, Language::of(lang));
            sink.publish_why(
                BrainTurnKind::Error,
                Some(line),
                Some(BrainTurnReason::Failed),
            );
            return;
        }
        // A shortcut's short output is what she says (ADR 0640).
        let said = said_after(pick, &output).unwrap_or_else(|| pick.said.clone());
        sink.publish(BrainTurnKind::Delta, Some(&said));
        sink.publish(BrainTurnKind::Completed, None);
    }
}
