//! The person's protocols meet the spoken commands (ADR 0622). The runtime keeps the phrases the
//! person taught Eris for runs of steps in the desk setting `desk.eris.protocols`. Before it keeps
//! one it asks the core, through `desk.voice.knows`, whether the phrase is a built-in spoken
//! command or a chosen shortcut's phrase; the core registers that command under the provider
//! `desk.voice` and answers it itself, for the desk alone. A phrase the person let win (`wins`)
//! goes to Eris before the grammar, as a shortcut's phrase does (ADR 0640), so her protocol runs
//! instead of the command it says; a phrase kept without winning never clashed when it was kept.

use std::sync::Arc;

use desk_bridge::{
    CmdAnswerParams, CmdInvokedData, CommandFailure, CommandFailureCode, CommandInfo,
};
use desk_spoken::{Context, Lang, Parsed, parse};
use serde_json::{Map, Value, json};

use crate::handler::Core;
use crate::shortcut_phrases::named;

/// The provider of the command, answered by the core.
pub(crate) const PROVIDER: &str = "desk.voice";
const KNOWS: &str = "desk.voice.knows";
/// The desk setting that holds the protocols (`desk.eris.protocols` in the runtime).
const PROTOCOLS: &str = "eris.protocols";
/// The one caller the answer is for.
const DESK: &str = "desk";
/// The longest phrase asked about, in characters.
const TEXT_MAX: usize = 200;
/// Words a request may end with, which do not change the phrase (as `phraseKey` in protocols.ts).
const ENDINGS: [&str; 13] = [
    "시작해줘",
    "시작해",
    "시작",
    "실행해줘",
    "실행해",
    "해줘",
    "해",
    "please",
    "now",
    "お願い",
    "开始",
    "s'il te plaît",
    "bitte",
];

impl Core {
    /// Register `desk.voice.knows` (`start_connectors`).
    pub(crate) fn start_protocol_lines(&self) {
        let _ = self.register_info(knows_info());
    }

    /// Answer `desk.voice.knows` on a thread of its own, as the core's other commands are. False
    /// for any other provider.
    pub(crate) fn invoke_protocol_lines(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if provider != PROVIDER {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let data = data.clone();
        std::thread::spawn(move || answer(&core, &data));
        true
    }

    /// Whether `text` said in `lang` is a built-in spoken command, and the chosen shortcut it names.
    fn knows(&self, args: &Map<String, Value>) -> Result<Value, String> {
        let text = args.get("text").and_then(Value::as_str).unwrap_or_default();
        if text.trim().is_empty() || text.chars().count() > TEXT_MAX {
            return Err(format!("give a phrase of 1 to {TEXT_MAX} characters"));
        }
        let lang = spoken_lang(args.get("lang").and_then(Value::as_str).unwrap_or("en"));
        let command = matches!(
            parse(text, lang, &Context::default()),
            Parsed::Command(_) | Parsed::Choose(..)
        );
        let mut out = json!({ "command": command });
        if let Some(shortcut) = named(text, &self.chosen_shortcuts()) {
            out["shortcut"] = json!(shortcut.name);
        }
        Ok(out)
    }

    /// Whether the person's `line` is a protocol's phrase they let win over the grammar.
    pub(crate) fn names_protocol(&self, line: &str) -> bool {
        let key = phrase_key(line);
        let Some(Value::Array(protocols)) = self.setting_in_force(DESK, PROTOCOLS) else {
            return false;
        };
        !key.is_empty()
            && protocols.iter().any(|p| {
                p.get("wins") == Some(&Value::Bool(true))
                    && p.get("phrase").and_then(Value::as_str).map(phrase_key) == Some(key.clone())
            })
    }
}

/// Run and answer one invocation, as its provider would.
fn answer(core: &Arc<Core>, data: &CmdInvokedData) {
    let by_desk = data.caller == DESK && data.on_behalf_of.as_deref().is_none_or(|c| c == DESK);
    let done = if data.id != KNOWS {
        Err(format!("{PROVIDER} has no command {}", data.id))
    } else if !by_desk {
        Err("only the desk asks what a phrase means".to_owned())
    } else {
        core.knows(&data.args.clone().unwrap_or_default())
    };
    let (result, error) = match done {
        Ok(result) => (Some(result), None),
        Err(message) => {
            let code = CommandFailureCode::Failed;
            (None, Some(CommandFailure { code, message }))
        }
    };
    let params = CmdAnswerParams {
        invocation_id: data.invocation_id.clone(),
        result,
        error,
        focus: None,
        gist: None,
    };
    // Cancelled meanwhile: nobody waits for the answer.
    let _ = core.cmd_answer(PROVIDER, params);
}

fn spoken_lang(lang: &str) -> Lang {
    match lang {
        "ko" => Lang::Ko,
        "ja" => Lang::Ja,
        "zh" => Lang::Zh,
        "fr" => Lang::Fr,
        "de" => Lang::De,
        _ => Lang::En,
    }
}

/// A word of a wide script, which may end a line with or without a space.
fn wide(word: &str) -> bool {
    word.chars().any(|c| !(' '..='~').contains(&c))
}

/// A line as a phrase compares: lower case, no spaces, no closing punctuation, no request ending.
pub(crate) fn phrase_key(line: &str) -> String {
    let spaced: String = line
        .to_lowercase()
        .chars()
        .map(|c| {
            if ".,!?~…。！？、，".contains(c) {
                ' '
            } else {
                c
            }
        })
        .collect();
    let mut key = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    for end in ENDINGS.iter().filter(|end| !wide(end)) {
        if key.ends_with(&format!(" {end}")) {
            key.truncate(key.len() - end.len());
        }
    }
    let mut flat: String = key.chars().filter(|c| !c.is_whitespace()).collect();
    for end in ENDINGS.iter().filter(|end| wide(end)) {
        let end: String = end.chars().filter(|c| !c.is_whitespace()).collect();
        if flat.len() > end.len() && flat.ends_with(&end) {
            flat.truncate(flat.len() - end.len());
        }
    }
    flat
}

fn knows_info() -> CommandInfo {
    let text = "Whether a phrase is a built-in spoken command or the phrase of a shortcut the \
        person chose, before the desk keeps it as one of the person's own phrases. The desk's \
        alone; reads only.";
    CommandInfo {
        id: KNOWS.to_owned(),
        title: "Voice: What a phrase already means".to_owned(),
        description: Some(text.to_owned()),
        keywords: None,
        args_schema: json!({
            "type": "object",
            "properties": {
                "text": { "type": "string", "minLength": 1, "maxLength": TEXT_MAX },
                "lang": { "type": "string", "enum": ["ko", "en", "ja", "zh", "fr", "de"] }
            },
            "required": ["text"],
            "additionalProperties": false
        })
        .as_object()
        .cloned(),
        when: None,
        provider: PROVIDER.to_owned(),
        undo: None,
        result_schema: None,
        agent: Some(false),
        read_only: Some(true),
        irreversible: None,
        risk: None,
    }
}

#[cfg(test)]
mod tests {
    use super::phrase_key;

    #[test]
    fn a_phrase_compares_as_protocols_ts_does() {
        assert_eq!(phrase_key("작업모드 시작해 줘."), phrase_key("작업 모드"));
        assert_eq!(phrase_key("Work  Mode, please!"), "workmode");
        assert_eq!(phrase_key("集中モードお願い"), "集中モード");
        assert_eq!(phrase_key("시작"), "시작");
    }
}
