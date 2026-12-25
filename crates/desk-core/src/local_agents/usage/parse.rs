//! The usage records in each program's session lines (shapes recorded in the ADR).
//!
//! Claude Code writes an `assistant` line per content block of a model answer, each with the
//! answer's `message.usage` (`input_tokens`, `output_tokens`, `cache_read_input_tokens`,
//! `cache_creation_input_tokens`); the answer's `message.id` with the line's `requestId` names it,
//! so the blocks after the first, and the lines a resumed session writes again, add nothing.
//! Sub-agents' lines say `isSidechain` (in their own `subagents/` file in newer versions).
//! A `<synthetic>` model is the program's own note, not a model call.
//!
//! Codex writes an `event_msg` of type `token_count` after each model call: `info.last_token_usage`
//! is that call's (`input_tokens`, of which `cached_input_tokens` came from the cache,
//! `output_tokens`, of which `reasoning_output_tokens` were reasoning) and `info.total_token_usage`
//! the session's running total; `rate_limits.plan_type` names the plan, and its windows are limit
//! readings (`limits::read`). A count with an unchanged total (a limits update) or no `info` adds
//! no turn. A sub-agent's rollout names its
//! parent in `session_meta.source.subagent.thread_spawn.parent_thread_id`.

use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::records::{Parser, Record, Stated};

#[derive(Deserialize)]
struct ClaudeLine {
    #[serde(rename = "type", default)]
    kind: Option<String>,
    #[serde(rename = "isSidechain", default)]
    sidechain: Option<bool>,
    #[serde(default)]
    timestamp: Option<String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(rename = "requestId", default)]
    request: Option<String>,
    #[serde(default)]
    uuid: Option<String>,
    #[serde(default)]
    message: Option<ClaudeMessage>,
}

#[derive(Deserialize)]
struct ClaudeMessage {
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    usage: Option<ClaudeUsage>,
}

#[derive(Deserialize)]
struct ClaudeUsage {
    #[serde(default)]
    input_tokens: u64,
    #[serde(default)]
    output_tokens: u64,
    #[serde(default)]
    cache_read_input_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: u64,
}

fn has(line: &[u8], needle: &[u8]) -> bool {
    line.windows(needle.len()).any(|w| w == needle)
}

/// A stable id: the first 8 bytes of SHA-256 over `parts`.
fn id(parts: &[&str]) -> u64 {
    let mut hash = Sha256::new();
    for part in parts {
        hash.update(part.as_bytes());
        hash.update([0]);
    }
    let digest = hash.finalize();
    let mut bytes = [0; 8];
    bytes.copy_from_slice(&digest[..8]);
    u64::from_be_bytes(bytes)
}

fn at(text: Option<&str>) -> Option<i64> {
    crate::time::parse_rfc3339(text?)
}

fn unknown(value: Option<&String>) -> String {
    value
        .filter(|v| !v.is_empty())
        .map_or_else(|| "unknown".to_owned(), |v| super::super::clip(v, 128).0)
}

/// A Claude Code line's turn, when it is a model answer with usage.
pub(super) fn claude(line: &[u8], parser: &mut Parser, side_file: bool) -> Option<Record> {
    if !has(line, b"\"usage\"") {
        if has(line, b"\"cwd\"")
            && let Ok(line) = serde_json::from_slice::<ClaudeLine>(line)
            && let Some(cwd) = line.cwd.filter(|c| !c.is_empty())
        {
            parser.cwd = Some(cwd);
        }
        return None;
    }
    let line: ClaudeLine = serde_json::from_slice(line).ok()?;
    if let Some(cwd) = line.cwd.clone().filter(|c| !c.is_empty()) {
        parser.cwd = Some(cwd);
    }
    if line.kind.as_deref() != Some("assistant") {
        return None;
    }
    let message = line.message?;
    let usage = message.usage?;
    let model = message.model.filter(|m| !m.starts_with('<'))?;
    let id = match (&message.id, &line.request, &line.uuid) {
        (Some(m), Some(r), _) => id(&["claude", m, r]),
        (Some(m), None, _) => id(&["claude", m]),
        (None, _, Some(u)) => id(&["claude", "uuid", u]),
        (None, _, None) => return None,
    };
    Some(Record {
        id,
        at: at(line.timestamp.as_deref())?,
        model: unknown(Some(&model)),
        project: unknown(parser.cwd.as_ref()),
        input: usage.input_tokens,
        output: usage.output_tokens,
        cache_read: usage.cache_read_input_tokens,
        cache_write: usage.cache_creation_input_tokens,
        reasoning: None,
        side: side_file || line.sidechain == Some(true),
    })
}

fn text<'a>(value: &'a Value, path: &[&str]) -> Option<&'a str> {
    path.iter()
        .try_fold(value, |v, key| v.get(key))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

fn count(value: &Value, key: &str) -> u64 {
    value.get(key).and_then(Value::as_u64).unwrap_or(0)
}

/// A Codex line's turn, when it is a token count of a model call; what the line says of the
/// session, its model and folder goes to `parser`, the limits it states to `stated`.
pub(super) fn codex(line: &[u8], parser: &mut Parser, stated: &mut Stated) -> Option<Record> {
    let wanted = [
        b"\"token_count\"".as_slice(),
        b"\"session_meta\"",
        b"\"turn_context\"",
    ];
    if !wanted.iter().any(|w| has(line, w)) {
        return None;
    }
    let line: Value = serde_json::from_slice(line).ok()?;
    let payload = &line["payload"];
    let set = |field: &mut Option<String>, value: Option<&str>| {
        if let Some(v) = value {
            *field = Some(v.to_owned());
        }
    };
    match text(&line, &["type"]) {
        Some("session_meta") => {
            set(&mut parser.session, text(payload, &["id"]));
            set(&mut parser.cwd, text(payload, &["cwd"]));
            let spawn = &payload["source"]["subagent"]["thread_spawn"];
            set(&mut parser.parent, text(spawn, &["parent_thread_id"]));
            None
        }
        Some("turn_context") => {
            set(&mut parser.model, text(payload, &["model"]));
            set(&mut parser.cwd, text(payload, &["cwd"]));
            None
        }
        Some("event_msg") if text(payload, &["type"]) == Some("token_count") => {
            let stamp = text(&line, &["timestamp"])?;
            let when = at(Some(stamp))?;
            if let Some(plan) = text(payload, &["rate_limits", "plan_type"])
                && parser.plan.as_ref().is_none_or(|(t, _)| *t <= when)
            {
                parser.plan = Some((when, super::super::clip(plan, 80).0));
            }
            if let Some(limits) = payload.get("rate_limits").filter(|l| l.is_object()) {
                let (readings, credits) = crate::local_agents::limits::read::codex(limits, when);
                stated.readings.extend(readings);
                stated.credits.extend(credits);
            }
            let info = payload.get("info").filter(|i| i.is_object())?;
            let total = info["total_token_usage"]["total_tokens"].as_u64()?;
            if parser.total == Some(total) {
                return None;
            }
            parser.total = Some(total);
            let last = info.get("last_token_usage").filter(|l| l.is_object())?;
            let cached = count(last, "cached_input_tokens");
            Some(Record {
                id: id(&["codex", stamp, &total.to_string()]),
                at: when,
                model: unknown(parser.model.as_ref()),
                project: unknown(parser.cwd.as_ref()),
                input: count(last, "input_tokens").saturating_sub(cached),
                output: count(last, "output_tokens"),
                cache_read: cached,
                cache_write: 0,
                reasoning: Some(count(last, "reasoning_output_tokens")),
                side: parser.parent.is_some(),
            })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn bytes(value: &Value) -> Vec<u8> {
        serde_json::to_vec(value).unwrap()
    }

    #[test]
    fn a_claude_answer_is_named_by_its_message_and_request() {
        let mut parser = Parser::default();
        let line = json!({ "type": "assistant", "timestamp": "2026-11-03T09:00:10.5Z",
            "cwd": "/work/app", "requestId": "req_1",
            "message": { "id": "msg_1", "model": "claude-opus-5-5",
                "usage": { "input_tokens": 3, "output_tokens": 4,
                    "cache_read_input_tokens": 5, "cache_creation_input_tokens": 6 } } });
        let record = claude(&bytes(&line), &mut parser, false).unwrap();
        assert_eq!(
            (
                record.input,
                record.output,
                record.cache_read,
                record.cache_write
            ),
            (3, 4, 5, 6)
        );
        assert_eq!(record.project, "/work/app");
        let again = claude(&bytes(&line), &mut parser, false).unwrap();
        assert_eq!(record.id, again.id);
        let mut synthetic = line.clone();
        synthetic["message"]["model"] = json!("<synthetic>");
        assert!(claude(&bytes(&synthetic), &mut parser, false).is_none());
    }

    #[test]
    fn a_codex_count_with_an_unchanged_total_adds_nothing() {
        let mut parser = Parser::default();
        let meta = json!({ "type": "session_meta", "timestamp": "2026-11-04T13:02:00Z",
            "payload": { "id": "s2", "cwd": "/work/api",
                "source": { "subagent": { "thread_spawn": { "parent_thread_id": "s1" } } } } });
        assert!(codex(&bytes(&meta), &mut parser, &mut Stated::default()).is_none());
        assert_eq!(parser.parent.as_deref(), Some("s1"));
        let tc = |t: &str, total: u64| {
            json!({ "type": "event_msg", "timestamp": t,
            "payload": { "type": "token_count", "rate_limits": { "plan_type": "pro" },
                "info": { "total_token_usage": { "total_tokens": total },
                    "last_token_usage": { "input_tokens": 10, "cached_input_tokens": 4,
                        "output_tokens": 2, "reasoning_output_tokens": 1 } } } })
        };
        let first = codex(
            &bytes(&tc("2026-11-04T13:03:00Z", 12)),
            &mut parser,
            &mut Stated::default(),
        )
        .unwrap();
        assert_eq!(
            (first.input, first.cache_read, first.reasoning),
            (6, 4, Some(1))
        );
        assert!(first.side);
        assert!(
            codex(
                &bytes(&tc("2026-11-04T13:03:01Z", 12)),
                &mut parser,
                &mut Stated::default()
            )
            .is_none()
        );
        assert_eq!(parser.plan.as_ref().map(|p| p.1.as_str()), Some("pro"));
    }
}
