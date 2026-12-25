//! What Eris knows when she thinks, and what she keeps after (ADR 0096). Before a brain.say turn
//! the core gathers its context, the same shape for every brain (`specs/brain/v0` `TurnContext`):
//! the facts memory recalls for the line, her newest episodes and older ones that bear on it (ADR
//! 0994), the time where the computer is and the apps that are on. After a turn that ended in words
//! it keeps the turn as an episode, and what the desk did for a line with no model as the desk's (ADR
//! 0995). Her `desk-remember` tool keeps a fact through memory.remember,
//! which ADR 0078's approval holds for the person when her approval level is `every` (ADR 0464,
//! core_memory.rs).

use desk_brain::{ContextEpisode, ContextFact, ToolDefinition, TurnContext, WorkingContext};
use desk_bridge::{AppStatus, BridgeRequest, MemoryEntry, MemoryEpisode, MemoryKind, MemoryStep};
use desk_memory::Memory;
use serde_json::{Value, json};

use crate::agent_tools::ERIS;
use crate::agents::agent_caller;
use crate::conversations::clip;
use crate::handler::Core;
use crate::language::Language;
use crate::local_time;

/// The tool Eris keeps a fact with.
pub(crate) const DESK_REMEMBER: &str = "desk-remember";
/// The most facts a turn carries, and how many episodes and commands.
pub(crate) const FACTS: usize = 8;
pub(crate) const EPISODES: usize = 3;
const COMMANDS: usize = 5;
/// The older episodes a turn carries besides, those that bear on its line, and the letters of what
/// was asked and answered in each: enough to know which one is meant and what came of it.
const EARLIER: usize = 2;
const EARLIER_ASKED: usize = 200;
const EARLIER_ANSWERED: usize = 400;
const SURFACES: usize = 32;

/// A device preference belongs to this request's context, alongside memory and outside its transcript.
pub(crate) fn reply_language(
    mut context: Option<TurnContext>,
    language: Option<Language>,
) -> Option<TurnContext> {
    let Some(language) = language else {
        return context;
    };
    let turn = context.get_or_insert(TurnContext {
        facts: None,
        episodes: None,
        working: None,
        work: None,
    });
    turn.facts.get_or_insert_with(Vec::new).push(ContextFact {
        id: "desk.language".into(),
        text: format!(
            "The person's default reply language is {}.",
            language.name()
        ),
    });
    context
}

/// The fact a spoken turn carries (ADR 0881): its answer is heard, so every brain answers as speech.
pub(crate) const SPOKEN: &str = "desk.eris.spoken";
const SPOKEN_TEXT: &str = "The person said this line aloud and will hear your answer spoken. \
    Answer as speech: short, in plain sentences, with no Markdown, lists, tables or code; say a \
    link, a path or a number in words, as a person reads it aloud.";

/// The context of a request on `line`: `context` with the person's reply language, and for a line
/// said aloud the fact that its answer is heard (ADR 0881).
pub(crate) fn for_line(
    context: Option<TurnContext>,
    line: &crate::desk_context::Line<'_>,
) -> Option<TurnContext> {
    let mut context = reply_language(context, line.language);
    if line.spoken {
        let turn = context.get_or_insert(TurnContext {
            facts: None,
            episodes: None,
            working: None,
            work: None,
        });
        let facts = turn.facts.get_or_insert_with(Vec::new);
        facts.retain(|fact| fact.id != SPOKEN);
        facts.push(ContextFact {
            id: SPOKEN.into(),
            text: SPOKEN_TEXT.into(),
        });
    }
    context
}

impl Core {
    /// The context of a turn on `line`; none on a desk that keeps no memory and has nothing open.
    pub(crate) fn turn_context(&self, line: &str) -> Option<TurnContext> {
        let (facts, episodes) = self.memory().map_or((None, None), |memory| {
            // Every fact while there are few; past that, those that bear on the line, by its
            // words and by what it names in other words (ADR 0619).
            let all = memory.list(Some(MemoryKind::Fact), FACTS + 1, None).ok();
            let facts = match all {
                Some(page) if page.entries.len() <= FACTS => page.entries,
                _ => memory
                    .recall(line, Some(MemoryKind::Fact), FACTS)
                    .map(|hits| hits.into_iter().map(|hit| hit.entry).collect())
                    .unwrap_or_default(),
            };
            let newest = memory.turns(EPISODES).unwrap_or_default();
            (Some(facts), Some(episodes(memory, line, newest)))
        });
        let facts: Vec<ContextFact> = facts
            .unwrap_or_default()
            .into_iter()
            .filter_map(|entry| match entry {
                MemoryEntry::MemoryFact(fact) => Some(ContextFact {
                    id: fact.id,
                    text: fact.text,
                }),
                MemoryEntry::MemoryEpisode(_) => None,
            })
            .collect();
        let episodes = episodes.unwrap_or_default();
        let surfaces: Vec<String> = self
            .apps()
            .into_iter()
            .filter(|p| p.enabled && p.status == AppStatus::Ready)
            .filter_map(|p| {
                p.manifest
                    .filter(|m| m.surfaces.is_some())
                    .and_then(|m| m.name)
            })
            .take(SURFACES)
            .collect();
        let commands = self.recent_commands(COMMANDS);
        Some(TurnContext {
            facts: (!facts.is_empty()).then_some(facts),
            episodes: (!episodes.is_empty()).then_some(episodes),
            working: Some(WorkingContext {
                now: local_time::here(std::time::SystemTime::now()),
                surfaces: (!surfaces.is_empty()).then_some(surfaces),
                commands: (!commands.is_empty()).then_some(commands),
            }),
            work: None,
        })
    }

    /// Keep the turn Eris answered in words as an episode, with the commands her errands ran.
    pub(crate) fn keep_turn(&self, asked: &str, answered: &str, steps: Vec<MemoryStep>) {
        let caller = agent_caller(ERIS).unwrap_or_default();
        let answered = kept_answer(answered, &steps).to_owned();
        self.record_episode(asked, &answered, steps, &caller);
    }

    /// Keep what the desk did for `asked` with no model as an episode too (ADR 0995), by the desk: what
    /// the person asks for every day is then in her record, and in none of the turns a brain is told of.
    pub(crate) fn keep_act(&self, asked: &str, said: &str, steps: Vec<MemoryStep>) {
        let asked = desk_sessions::redact(asked);
        let said = desk_sessions::redact(kept_answer(said, &steps));
        self.episode_by(desk_memory::DESK, &asked, &said, steps);
    }
}

/// What the contacts, Mail, Notes or a page answered stays out of memory (ADR 0482, 0765).
fn kept_answer<'a>(answered: &'a str, steps: &[MemoryStep]) -> &'a str {
    let answered = crate::core_contacts::kept_answer(answered, steps);
    let answered = crate::core_scripting::kept_answer(answered, steps);
    crate::computer::kept_answer(answered, steps)
}

/// The episodes a turn on `line` carries: the `newest` whole, then up to `EARLIER` older ones that
/// bear on the line, in brief. The newest first throughout.
fn episodes(memory: &Memory, line: &str, newest: Vec<MemoryEpisode>) -> Vec<ContextEpisode> {
    let besides: Vec<&str> = newest.iter().map(|episode| episode.id.as_str()).collect();
    let older = memory.earlier(line, &besides, EARLIER).unwrap_or_default();
    let brief = |older: MemoryEpisode| MemoryEpisode {
        asked: clip(&older.asked, EARLIER_ASKED),
        answered: clip(&older.answered, EARLIER_ANSWERED),
        ..older
    };
    let carried = newest.into_iter().chain(older.into_iter().map(brief));
    carried
        .map(|episode| ContextEpisode {
            at: local_time::kept_here(&episode.at),
            asked: episode.asked,
            answered: episode.answered,
        })
        .collect()
}

/// The remember tool, offered on every turn of a desk that keeps memory.
pub(crate) fn desk_remember() -> ToolDefinition {
    let schema = json!({
        "type": "object",
        "properties": {
            "text": { "type": "string", "minLength": 1, "maxLength": 2000,
                "description": "The fact, in the person's words: \"Prefers pnpm over npm\"." },
            "tags": { "type": "array", "items": { "type": "string" }, "maxItems": 16 }
        },
        "required": ["text"],
        "additionalProperties": false
    });
    ToolDefinition {
        name: DESK_REMEMBER.to_owned(),
        description: "Keep a fact or preference about the person in your memory on this desk, for \
            later turns. The person is asked first unless they let you remember freely."
            .to_owned(),
        schema: schema.as_object().cloned().unwrap_or_default(),
    }
}

/// The memory.remember request a desk-remember call makes, under memory:write.
pub(crate) fn remember_request(
    arguments: &serde_json::Map<String, Value>,
) -> Result<BridgeRequest, String> {
    let mut params = arguments.clone();
    params.insert("scope".to_owned(), json!({ "permission": "memory:write" }));
    let request = json!({ "id": 0, "method": "memory.remember", "params": params });
    serde_json::from_value(request).map_err(|_| "desk-remember takes { text, tags? }".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Roots;

    #[test]
    fn a_secret_in_what_the_desk_was_asked_is_masked_in_the_record() {
        let home = std::env::temp_dir().join(format!("endue-act-secret-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let core = Core::new(Roots { home: home.clone() }).with_memory_dir(home.join("memory"));
        core.keep_act("open https://ann:hunter2@example.com", "Opened it.", vec![]);
        let kept = core.memory().unwrap().turns(2).unwrap();
        assert!(kept.is_empty(), "no model answered it: {kept:?}");
        let files = std::fs::read_dir(home.join("memory/episodes")).unwrap();
        let record: String = files
            .map(|file| std::fs::read_to_string(file.unwrap().path()).unwrap())
            .collect();
        assert!(record.contains("@example.com") && record.contains("Opened it."));
        assert!(!record.contains("hunter2"), "{record}");
        let _ = std::fs::remove_dir_all(&home);
    }
}
