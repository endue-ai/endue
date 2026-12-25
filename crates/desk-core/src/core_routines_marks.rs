//! A run's own change (ADR 0501): everything a routine's run sends and gets back (the args of its
//! calls, their answers, the runs and programs they start) is marked in the book, so an event
//! about it never starts the routine again. And what an item brings, in words for the brain:
//! others' words, which `routines::brought` marks as data.

use serde_json::Value;

use crate::approvals::current_task;
use crate::handler::Core;
use crate::prompt_text::quoted;

/// The strings a call's args or answer may hold that are marked, at most.
const MARK_MAX: usize = 64;
/// The longest string that is marked: an id or a path, not a document.
const MARK_LEN: usize = 1_024;
/// How much of an item's text an event brings.
const TEXT_MAX: usize = 400;

impl Core {
    /// What the call on this thread sent or got back, when a routine's run makes it.
    pub(crate) fn mark_current(&self, subjects: &[String]) {
        if let Some(turn) = current_task() {
            self.mark_subjects(&turn, subjects);
        }
    }

    /// The desk started program `command` as `proc_id`: a routine may wait for its end, and one
    /// a routine's own run started is that run's own.
    pub(crate) fn routine_spawned(&self, proc_id: &str, command: &str) {
        self.routines.watches.spawned(proc_id, command);
        self.mark_current(&[proc_id.to_owned()]);
    }

    /// What turn `turn` sent or got back in `value`, when it is a routine's run.
    pub(crate) fn mark_turn(&self, turn: &str, value: &Value) {
        let mut found = Vec::new();
        strings(value, &mut found);
        self.mark_subjects(turn, &found);
    }

    fn mark_subjects(&self, turn: &str, subjects: &[String]) {
        let Some(run) = self.routines.turns().get(turn).map(|a| a.run.clone()) else {
            return;
        };
        let forms: Vec<String> = subjects.iter().flat_map(|s| self.path_forms(s)).collect();
        self.routines.book().mark(&run, &forms);
    }
}

/// Every string in `value`, up to `MARK_MAX`, each at most `MARK_LEN` long.
fn strings(value: &Value, found: &mut Vec<String>) {
    if found.len() >= MARK_MAX {
        return;
    }
    match value {
        Value::String(s) if s.len() <= MARK_LEN => found.push(s.clone()),
        Value::Array(values) => values.iter().for_each(|v| strings(v, found)),
        Value::Object(map) => map.values().for_each(|v| strings(v, found)),
        _ => {}
    }
}

/// Whether run item `item` has ended, and `name` names it: its agent, or words of its title.
pub(crate) fn run_ended(item: &Value, name: &str) -> bool {
    let ended = matches!(
        item["state"].as_str(),
        Some("done" | "failed" | "cancelled")
    );
    let name = name.to_lowercase();
    let title = item["title"].as_str().unwrap_or_default().to_lowercase();
    let agent = item["agent"].as_str().unwrap_or_default().to_lowercase();
    item["kind"] == "run" && ended && (title.contains(&name) || agent == name)
}

/// Whether program `command` is the one `wanted` names: by its name or its whole path.
pub(crate) fn same_program(wanted: &str, command: &str) -> bool {
    let name = command.rsplit(['/', '\\']).next().unwrap_or(command);
    wanted == command || wanted == name
}

/// What item `item` brings, in a few lines: what it is, where from, and its words.
pub(crate) fn about_item(item: &Value, change: &str) -> String {
    let text = |key: &str| item[key].as_str().filter(|s| !s.trim().is_empty());
    let kind = text("kind").unwrap_or("item");
    let source = item["source"]["connector"].as_str().unwrap_or_default();
    let mut about = format!(
        "A {kind} from {source}, {change}: {}",
        quoted(text("title").unwrap_or_default())
    );
    let from = item["from"]["name"]
        .as_str()
        .or(item["from"]["email"].as_str());
    if let Some(from) = from {
        about.push_str(&format!(", from {}", quoted(from)));
    }
    if let Some(start) = text("start") {
        about.push_str(&format!(", starts {start}"));
    }
    if kind == "run"
        && let Some(state) = text("state")
    {
        about.push_str(&format!(", ended {state}"));
    }
    let words = text("body").or(text("snippet")).or(text("result"));
    if let Some(words) = words {
        about.push('\n');
        about.extend(words.chars().take(TEXT_MAX));
    }
    about
}
