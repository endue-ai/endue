//! What one line of a session file says of where its session stands (#869), in each program's own
//! records, as its fixtures show them:
//!
//! - Claude Code: a `user` line with what the person asked, or a tool's result; an `assistant` line
//!   with text and tool uses, `AskUserQuestion` being its question to the person and `ExitPlanMode`
//!   its request to go ahead, or `isApiErrorMessage` with its error (the limit message among them);
//!   `system` lines `turn_duration` and `stop_hook_summary`, and "[Request interrupted by user", end
//!   the turn; `ai-title`, `custom-title` and `summary` name the session. Sub-agents' lines
//!   (`isSidechain`) are their parent's activity only.
//! - Codex: `response_item` messages and tool calls, `request_user_input` being its question and a
//!   shell call that asks for `require_escalated` its request for permission, and their outputs;
//!   `event_msg` `task_complete` and `turn_aborted` end the turn, `error` is an error; `session_meta`
//!   and `turn_context` name the folder and branch, and a rollout Codex ran for itself (a spawned
//!   sub-agent's, an approval guardian's, a review's) is no run.
//!
//! A line that is not JSON is `Broken`, and its session goes on from the next.

use desk_bridge::LocalAgentId;
use serde_json::Value;

use crate::local_agents::asked::asked;
use crate::local_agents::claude::{describe, prompt};
use crate::local_agents::codex::{harness_run, said};
use crate::local_agents::lines::text;
use crate::local_agents::output::question;
use crate::local_agents::{clip, title_of};

/// How long a session is quiet after its turn ended before its run is done, in milliseconds.
pub(crate) const QUIET_MS: i64 = 60_000;
/// The longest question or error kept.
const SAID_MAX: usize = 500;

/// A step the program has not finished: a tool, its question to the person, or its request to go on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Open {
    Tool,
    Ask(String),
    Approval(String),
}

/// What the newest line that said where the session stands said.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) enum Last {
    #[default]
    Work,
    TurnEnd,
    Error(String),
    Limit(String),
    /// The watch stopped the run: its program went away, or it was silent too long, mid-work.
    Stopped,
}

/// What a session's lines said so far.
#[derive(Debug, Clone, Default)]
pub(crate) struct Heard {
    pub(crate) cwd: Option<String>,
    pub(crate) branch: Option<String>,
    pub(crate) title: Option<String>,
    /// What the person asked at the start of the work going on.
    pub(crate) asked: Option<String>,
    /// What the person asked in the line being read.
    prompt: Option<String>,
    /// The agent's last words.
    pub(crate) said: Option<String>,
    /// The newest line's time, in milliseconds since 1970.
    pub(crate) last_at: Option<i64>,
    /// When the work going on began.
    pub(crate) began_at: Option<i64>,
    pub(crate) open: Vec<(String, Open)>,
    pub(crate) last: Last,
    /// A rollout Codex ran for itself (a sub-agent, an approval guardian, a review): never a run.
    pub(crate) spawned: bool,
}

/// What one line was.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Line {
    /// Nothing about where the session stands.
    Quiet,
    /// A step of the work.
    Work,
    /// A step that began a new piece of work, at this time.
    Began(i64),
    /// Not a line the reader can read.
    Broken,
}

/// Whether a text is the program's limit message.
pub(crate) type IsLimit<'a> = &'a dyn Fn(&str) -> bool;

/// Take one line of `agent`'s session file into `heard`.
pub(crate) fn hear(agent: LocalAgentId, bytes: &[u8], heard: &mut Heard, limit: IsLimit) -> Line {
    let trimmed = bytes.trim_ascii();
    if trimmed.is_empty() {
        return Line::Quiet;
    }
    let Ok(line) = serde_json::from_slice::<Value>(trimmed) else {
        return Line::Broken;
    };
    if !line.is_object() {
        return Line::Broken;
    }
    let at = text(&line, &["timestamp"]).and_then(millis);
    let step = match agent {
        LocalAgentId::Claude => claude(&line, heard, limit),
        LocalAgentId::Codex => codex(&line, heard, limit),
    };
    match step {
        Step::Quiet => Line::Quiet,
        Step::Mark(last) => {
            let stopped = heard.last == Last::Stopped;
            let began = at.and_then(|at| begins(heard, at, &last));
            let prompt = heard.prompt.take();
            // Work heard again after the watch stopped its run goes on with what was asked.
            let kept = stopped && prompt.is_none();
            if (began.is_some() || heard.asked.is_none()) && !kept {
                heard.asked = prompt;
            }
            if let Some(at) = at {
                heard.last_at = Some(heard.last_at.map_or(at, |l| l.max(at)));
            }
            if last != Last::Work {
                heard.open.clear();
            }
            heard.last = last;
            began.map_or(Line::Work, Line::Began)
        }
    }
}

/// Whether a step at `at` that leaves the session at `now` begins new work: the first step, or a
/// step of work after the turn ended and the session was quiet for a minute, after an error, or
/// after the watch stopped its run.
fn begins(heard: &mut Heard, at: i64, now: &Last) -> Option<i64> {
    let after_end =
        heard.last == Last::TurnEnd && heard.last_at.is_some_and(|last| at - last >= QUIET_MS);
    let after_error = matches!(heard.last, Last::Error(_) | Last::Limit(_) | Last::Stopped);
    let again = *now == Last::Work && (after_end || after_error);
    if heard.began_at.is_none() || again {
        heard.began_at = Some(at);
        return Some(at);
    }
    None
}

/// What a line says: nothing, or a step and where it leaves the session.
enum Step {
    Quiet,
    Mark(Last),
}

fn latest(field: &mut Option<String>, value: Option<&str>) {
    if let Some(v) = value {
        *field = Some(v.to_owned());
    }
}

fn claude(line: &Value, heard: &mut Heard, limit: IsLimit) -> Step {
    let kind = text(line, &["type"]);
    if let Some(title) = match kind {
        Some("ai-title") => text(line, &["aiTitle"]),
        Some("custom-title") => text(line, &["customTitle"]),
        Some("summary") => text(line, &["summary"]),
        _ => None,
    } {
        heard.title = Some(title_of(title));
        return Step::Quiet;
    }
    if !matches!(kind, Some("user" | "assistant" | "system")) || line["isSidechain"] == true {
        return Step::Quiet;
    }
    latest(&mut heard.cwd, text(line, &["cwd"]));
    latest(
        &mut heard.branch,
        text(line, &["gitBranch"]).filter(|b| *b != "HEAD"),
    );
    match kind {
        Some("user") => claude_user(line, heard),
        Some("assistant") => claude_assistant(line, heard, limit),
        _ => match text(line, &["subtype"]) {
            Some("turn_duration" | "stop_hook_summary") => Step::Mark(Last::TurnEnd),
            Some("api_error") => Step::Mark(Last::Work),
            _ => Step::Quiet,
        },
    }
}

fn claude_user(line: &Value, heard: &mut Heard) -> Step {
    let content = &line["message"]["content"];
    for block in content.as_array().into_iter().flatten() {
        if block["type"] == "tool_result"
            && let Some(id) = text(block, &["tool_use_id"])
        {
            heard.open.retain(|(open, _)| open != id);
        }
    }
    let words = content.as_str().map(str::to_owned).or_else(|| {
        let first = content.as_array()?.iter().find(|b| b["type"] == "text")?;
        text(first, &["text"]).map(str::to_owned)
    });
    if words
        .as_deref()
        .is_some_and(|w| w.starts_with("[Request interrupted by user"))
    {
        return Step::Mark(Last::TurnEnd);
    }
    heard.prompt = prompt(line).map(|asked| title_of(&asked));
    Step::Mark(Last::Work)
}

fn claude_assistant(line: &Value, heard: &mut Heard, limit: IsLimit) -> Step {
    let blocks = line["message"]["content"].as_array();
    let words: Vec<&str> = blocks
        .into_iter()
        .flatten()
        .filter(|b| b["type"] == "text")
        .filter_map(|b| text(b, &["text"]))
        .collect();
    if line["isApiErrorMessage"] == true {
        let why = clip(words.join("\n").trim(), SAID_MAX).0;
        return Step::Mark(failure(why, limit));
    }
    if let Some(last) = words.last() {
        heard.said = Some(clip(last.trim(), SAID_MAX).0);
    }
    let mut tools = false;
    for block in blocks
        .into_iter()
        .flatten()
        .filter(|b| b["type"] == "tool_use")
    {
        tools = true;
        let Some(id) = text(block, &["id"]) else {
            continue;
        };
        let input = &block["input"];
        let open = match text(block, &["name"]) {
            Some("AskUserQuestion") => Open::Ask(question(input).unwrap_or_default()),
            Some("ExitPlanMode") => Open::Approval(said_of(input["plan"].as_str())),
            _ => Open::Tool,
        };
        heard.open.push((id.to_owned(), open));
    }
    let ended = !tools && text(line, &["message", "stop_reason"]) == Some("end_turn");
    Step::Mark(if ended { Last::TurnEnd } else { Last::Work })
}

fn codex(line: &Value, heard: &mut Heard, limit: IsLimit) -> Step {
    let payload = &line["payload"];
    match text(line, &["type"]) {
        Some("session_meta") => {
            heard.spawned |= harness_run(payload);
            latest(&mut heard.cwd, text(payload, &["cwd"]));
            latest(&mut heard.branch, text(payload, &["git", "branch"]));
            Step::Quiet
        }
        Some("turn_context") => {
            latest(&mut heard.cwd, text(payload, &["cwd"]));
            Step::Quiet
        }
        Some("response_item") => codex_item(payload, heard),
        Some("event_msg") => match text(payload, &["type"]) {
            Some("task_complete" | "turn_complete") => {
                if let Some(last) = text(payload, &["last_agent_message"]) {
                    heard.said = Some(clip(last.trim(), SAID_MAX).0);
                }
                Step::Mark(Last::TurnEnd)
            }
            Some("turn_aborted") => Step::Mark(Last::TurnEnd),
            Some("task_started" | "turn_started" | "agent_message" | "agent_reasoning") => {
                Step::Mark(Last::Work)
            }
            Some("user_message") => {
                heard.prompt = text(payload, &["message"])
                    .and_then(asked)
                    .map(|asked| title_of(&asked));
                Step::Mark(Last::Work)
            }
            Some("error") => {
                let why = clip(text(payload, &["message"]).unwrap_or("error"), SAID_MAX).0;
                Step::Mark(failure(why, limit))
            }
            _ => Step::Quiet,
        },
        _ => Step::Quiet,
    }
}

fn codex_item(payload: &Value, heard: &mut Heard) -> Step {
    match text(payload, &["type"]) {
        Some("message") => {
            if let Some(asked) = said(payload, "user") {
                heard.prompt = Some(title_of(&asked));
            } else if let Some(answer) = said(payload, "assistant") {
                heard.said = Some(clip(&answer, SAID_MAX).0);
            } else {
                return Step::Quiet;
            }
            Step::Mark(Last::Work)
        }
        Some("function_call" | "custom_tool_call" | "local_shell_call") => {
            let Some(id) = text(payload, &["call_id"]) else {
                return Step::Mark(Last::Work);
            };
            let input = payload.get("arguments").or_else(|| payload.get("input"));
            let args = input
                .and_then(Value::as_str)
                .and_then(|s| serde_json::from_str::<Value>(s).ok())
                .or_else(|| input.cloned())
                .unwrap_or(Value::Null);
            let open = if text(payload, &["name"]) == Some("request_user_input") {
                Open::Ask(question(&args).unwrap_or_default())
            } else if args["sandbox_permissions"] == "require_escalated" {
                let why = text(&args, &["justification"]).map(str::to_owned);
                Open::Approval(why.unwrap_or_else(|| describe(&args)))
            } else {
                Open::Tool
            };
            heard.open.push((id.to_owned(), open));
            Step::Mark(Last::Work)
        }
        Some("function_call_output" | "custom_tool_call_output") => {
            if let Some(id) = text(payload, &["call_id"]) {
                heard.open.retain(|(open, _)| open != id);
            }
            Step::Mark(Last::Work)
        }
        Some("reasoning") => Step::Mark(Last::Work),
        _ => Step::Quiet,
    }
}

fn failure(why: String, limit: IsLimit) -> Last {
    if limit(&why) {
        Last::Limit(why)
    } else {
        Last::Error(why)
    }
}

/// The first line of what a request says, for the question it asks.
fn said_of(words: Option<&str>) -> String {
    let first = words
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty());
    clip(first.unwrap_or_default(), SAID_MAX).0
}

/// Milliseconds since 1970 of an RFC 3339 time.
pub(crate) fn millis(text: &str) -> Option<i64> {
    let secs = crate::time::parse_rfc3339(text)?;
    let fraction = text
        .get(19..)
        .and_then(|rest| rest.strip_prefix('.'))
        .map_or(0, |digits| {
            let digits: String = digits
                .chars()
                .take_while(char::is_ascii_digit)
                .chain(std::iter::repeat('0'))
                .take(3)
                .collect();
            digits.parse::<i64>().unwrap_or(0)
        });
    Some(secs * 1000 + fraction)
}

#[cfg(test)]
mod tests;
