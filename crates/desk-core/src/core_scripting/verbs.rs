//! The commands the desk's app scripts answer (ADR 0765): each one's id, words for a brain, args
//! and script. A verb's provider is its id up to the last dot. A read is read only; a write is
//! irreversible, so an agent's call waits for the person's approval.

use desk_bridge::{CommandInfo, CommandRisk};
use desk_sys::scripting::{SAFARI_TABS, Script};
use serde_json::{Map, Value, json};

/// One command and the script that answers it.
pub(crate) struct Verb {
    pub(crate) id: &'static str,
    title: &'static str,
    text: &'static str,
    keywords: &'static [&'static str],
    /// The args' properties besides `allow`.
    args: fn() -> Value,
    pub(crate) script: Script,
    /// Where its answer comes from, as the answer says.
    pub(crate) from: &'static str,
}

pub(crate) const VERBS: &[Verb] = &[Verb {
    id: "desk.safari.tabs",
    title: "Safari: List the open tabs",
    text: "List the tabs open in Safari, the front window first: each one's window and tab \
        number, title and URL, and which tab is in front. Reads only; Safari is not opened when \
        it is closed.",
    keywords: &[
        "safari",
        "tabs",
        "browser",
        "open pages",
        "web page",
        "탭",
        "사파리",
    ],
    args: || json!({ "limit": { "type": "integer", "minimum": 1, "maximum": 200 } }),
    script: SAFARI_TABS,
    from: "safari",
}];

impl Verb {
    /// Its provider: its id up to the last dot.
    pub(crate) fn provider(&self) -> String {
        let (provider, _) = self.id.rsplit_once('.').unwrap_or((self.id, ""));
        provider.to_owned()
    }

    /// The command it registers.
    pub(crate) fn info(&self) -> CommandInfo {
        let mut properties = (self.args)().as_object().cloned().unwrap_or_default();
        let allow = "true once you have told the person why this needs the app: macOS then asks \
            them whether endue may use it, and the call waits for their answer.";
        properties.insert(
            "allow".to_owned(),
            json!({ "type": "boolean", "description": allow }),
        );
        let args = json!({ "type": "object", "properties": properties,
            "additionalProperties": false });
        let writes = self.script.writes;
        CommandInfo {
            id: self.id.to_owned(),
            title: self.title.to_owned(),
            description: Some(self.text.to_owned()),
            keywords: Some(self.keywords.iter().map(|k| (*k).to_owned()).collect()),
            args_schema: object(args),
            when: None,
            provider: self.provider(),
            undo: None,
            result_schema: None,
            agent: Some(true),
            read_only: (!writes).then_some(true),
            irreversible: writes.then_some(true),
            risk: writes.then_some(CommandRisk::Local),
        }
    }
}

fn object(value: Value) -> Option<Map<String, Value>> {
    value.as_object().cloned()
}
