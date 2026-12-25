//! A turn's candidates in its tools (ADR 0867): the runtime's `desk.market.install`, whose
//! description gains, after the runtime's words, one line per candidate that the desk writes from
//! the catalog the build carries: that it is an official endue app that is not installed, its name
//! in the desk's language, its id, the titles of up to three of its commands that bear most on the
//! person's words, and that she installs it now, in this turn, only if the request needs it. No
//! catalog description, and nothing a market or a publisher wrote, enters the turn. In a full turn
//! the install takes the place of the last tool `turn_order` named, never a pinned or hinted one.

use desk_brain::ToolDefinition;

use super::{App, Candidates, INSTALL};
use crate::core_tools::{AFTER, DESK_RUN, DESK_TOOLS, PINNED, TURN_TOOLS, tool_name};
use crate::eris_context::DESK_REMEMBER;
use crate::handler::Core;
use crate::tool_rank::direct;

/// How many of a candidate's command titles its line names.
const TITLES: usize = 3;
/// The most characters of a name or a title in a line.
const LONGEST: usize = 80;

impl Core {
    /// `tools`, as turn `turn` would offer them, with its candidates: unchanged when it has none.
    pub(crate) fn with_candidates(
        &self,
        turn: &str,
        mut tools: Vec<ToolDefinition>,
    ) -> Vec<ToolDefinition> {
        let Some(candidates) = self.official_candidates(turn) else {
            return tools;
        };
        if candidates.apps().next().is_none() {
            return tools;
        }
        let name = tool_name(INSTALL).unwrap_or_default();
        let at = match tools.iter().position(|t| t.name == name) {
            Some(at) => Some(at),
            None => self.make_room(turn, &mut tools, INSTALL),
        };
        let Some(tool) = at.and_then(|at| tools.get_mut(at)) else {
            // No room without a pinned or hinted tool: the turn has no candidate.
            self.official_tools.keep(turn, Vec::new());
            return tools;
        };
        let language = self.eris_language().unwrap_or_default();
        for app in candidates.apps() {
            tool.description.push('\n');
            tool.description
                .push_str(&line(app, &candidates, language.code()));
        }
        tools
    }

    /// Place the tool of `command` in `tools`: at the end while the turn has room, else in the
    /// place of the last tool `turn_order` named. Where it went, or none.
    pub(crate) fn make_room(
        &self,
        turn: &str,
        tools: &mut Vec<ToolDefinition>,
        command: &str,
    ) -> Option<usize> {
        let info = self.command(command)?;
        let words = self.registry().words();
        let install = direct(&info, words.name(&info.provider))?;
        if tools.len() < TURN_TOOLS {
            tools.push(install);
            return Some(tools.len() - 1);
        }
        let hint = self.quick.hint_of(turn).unwrap_or_default();
        let last = tools.last()?;
        let id = last.name.replace('_', ".");
        let own = [DESK_TOOLS, DESK_RUN, DESK_REMEMBER].contains(&last.name.as_str());
        let kept = PINNED.contains(&id.as_str()) || id == AFTER || hint.commands.contains(&id);
        if own || kept {
            return None;
        }
        let at = tools.len() - 1;
        tools[at] = install;
        Some(at)
    }
}

/// The desk's line for candidate `app` in `language`.
fn line(app: &App, candidates: &Candidates, language: &str) -> String {
    let titles: Vec<String> = app
        .titles(candidates.asked(), language, TITLES)
        .into_iter()
        .map(plain)
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{t}\""))
        .collect();
    let id = &app.id;
    let mut line = format!(
        "An official endue app that is not installed: {} ({id})",
        plain(app.name(language))
    );
    if !titles.is_empty() {
        line.push_str(&format!(", whose commands include {}", titles.join(", ")));
    }
    line.push_str(&format!(
        ". Only if the person's request needs it, install it now, in this turn, with kind \"app\" \
         and id \"{id}\"."
    ));
    line
}

/// `text` as one plain run of words: no line breaks, control or direction characters, quotes or
/// brackets, at most `LONGEST` characters.
pub(crate) fn plain(text: &str) -> String {
    let kept: String = text.chars().filter(|c| !QUOTES.contains(c)).collect();
    desk_text::line(&kept, LONGEST)
}

/// Characters that could end a quotation or a bracket around a name.
const QUOTES: &[char] = &[
    '"', '\'', '`', '(', ')', '[', ']', '{', '}', '<', '>', '«', '»', '“', '”', '„', '‟', '‘', '’',
];
