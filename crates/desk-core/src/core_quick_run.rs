//! Running a pick (ADR 0472): the command goes as the person's own `cmd.invoke` from the desk, so
//! what it waits for is its own tier, and the turn shows it as a brain turn would: started, the
//! command's step and result, what Eris says, completed. The decision model decides no approval.
//! What the desk has no way to do (`unsupported`: Bluetooth on a Mac) is her brain's, told so, for she
//! has others to offer (ADR 0985).

use desk_bridge::BrainTurnKind;
use desk_intent::{Pick, Reason};
use serde_json::{Value, json};

use crate::agent_tools::invoke;
use crate::conversation_tools::{call_step, result_step};
use crate::core_doing::{Doing, Ran, Went};
use crate::core_page::GO;
use crate::core_shortcut_lines::said_after;
use crate::eris_lines::{FAILED_LINE, localized};
use crate::handler::Core;
use crate::language::Language;

/// The person's own caller.
pub(crate) const PERSON: &str = "desk";

/// How the command of a pick ended.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum End {
    Ran,
    Failed,
    /// The desk has no way to do it.
    Cannot,
}

/// The first line of a failed command's error, for people (FT-06).
pub(crate) fn failure_line(output: &Value) -> Option<String> {
    let error = output.get("error")?;
    let text = error
        .get("message")
        .and_then(Value::as_str)
        .or(error.as_str())?;
    let line = text.lines().map(str::trim).find(|l| !l.is_empty())?;
    Some(line.chars().take(200).collect())
}

impl Core {
    /// Run the command of `pick`, which the turn of `doing` shows as a step: what ran, what it answered
    /// and how it ended.
    pub(crate) fn run_shown(&self, doing: &mut Doing<'_>, pick: &Pick) -> (Ran, Value, End) {
        doing.starts();
        if pick.command == GO {
            self.show_browser(doing.turn);
        }
        let info = self.command(&pick.command);
        let provider = info
            .as_ref()
            .map_or_else(String::new, |i| i.provider.clone());
        let tool = call_step(
            doing.step_id(&pick.key),
            pick.command.clone(),
            provider,
            info.map(|i| i.title),
        );
        doing.sink.step(BrainTurnKind::Tool, tool.clone());
        let (output, failed) = match invoke(&pick.command, pick.args.clone()) {
            Ok(request) => self.invoke_for(doing.turn, PERSON, request),
            Err(why) => (json!({ "error": why }), true),
        };
        let end = match output["unsupported"] == true {
            _ if failed => End::Failed,
            true => End::Cannot,
            false => End::Ran,
        };
        let message = failed.then(|| failure_line(&output)).flatten();
        let shown = self.answers_shown.take(doing.turn);
        doing.sink.step(
            BrainTurnKind::ToolResult,
            result_step(tool, end != End::Ran, message, shown),
        );
        let ran = Ran {
            command: pick.command.clone(),
            args: pick.args.clone(),
        };
        (ran, output, end)
    }

    /// Run `pick`, which was said in `lang`, for the line of `doing`: what came of it, or why the line is
    /// her brain's.
    pub(crate) fn run_pick(
        &self,
        doing: &mut Doing<'_>,
        pick: &Pick,
        lang: &str,
    ) -> Result<Went, Reason> {
        let (ran, output, end) = self.run_shown(doing, pick);
        if end == End::Failed {
            doing.begun.tried = Some((ran, output));
            let line = localized(FAILED_LINE, Language::of(lang));
            return Ok(Went::Failed(line.to_owned()));
        }
        if end == End::Cannot && !self.turn_stops.stopped(doing.turn) {
            doing.begun.tried = Some((ran, output));
            return Err(Reason::Tried);
        }
        // A shortcut's short output is what she says (ADR 0640).
        let said = said_after(pick, &output).unwrap_or_else(|| pick.said.clone());
        let went = Went::Done(said);
        doing.keeps(ran, &went);
        Ok(went)
    }
}
