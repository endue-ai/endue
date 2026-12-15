//! The built-in connector `desk.contacts` (ED-11, ADR 0482) over the OS contacts (desk-sys
//! `ContactsSource`): read only, the OS asked only on connect, its extra fields (notes, birthdays,
//! photos) each the person's choice in the instance's settings. While connected it registers
//! `desk.contacts.find`, which agents may run: it reads only the synced items and answers the few
//! best matches, never the whole book, marked `from: "contacts"` so that a brain takes it as data
//! (ADR 0440). A turn that looked people up keeps no answer in its episode.

use std::collections::BTreeMap;
use std::sync::Arc;

use desk_bridge::{
    BridgeError, CmdAnswerParams, CmdInvokedData, CmdUnregisterParams, CommandFailure,
    CommandFailureCode, CommandInfo, ConnectorSetting, ConnectorSettingKind, ErrorCode, ItemQuery,
    MemoryStep,
};
use desk_index::DataReadScope;
use desk_sys::contacts::{Authorization, ContactsSource};
use serde_json::{Map, Value, json};

use crate::calendar_items::INSTANCE;
pub(crate) use crate::contacts_items::CONTACTS;
use crate::contacts_items::{self, SETTINGS};
use crate::core_builtins::refused;
use crate::handler::{Core, error};

pub(crate) const FIND: &str = "desk.contacts.find";
const LIMIT: u64 = 5;
const LIMIT_MAX: u64 = 10;
/// What an episode keeps in place of an answer drawn from the contacts.
pub(crate) const UNKEPT: &str = "(answered from the contacts)";

/// The instance settings a built-in declares: the three extra fields of `desk.contacts`.
pub(crate) fn instance_settings(id: &str) -> Option<BTreeMap<String, ConnectorSetting>> {
    (id == CONTACTS).then(|| {
        let setting = |(key, title, description): (&str, &str, &str)| {
            let setting = ConnectorSetting {
                kind: ConnectorSettingKind::Boolean,
                title: title.to_owned(),
                description: Some(description.to_owned()),
                default: Some(json!(false)),
                secret: None,
                required: None,
            };
            (key.to_owned(), setting)
        };
        SETTINGS.into_iter().map(setting).collect()
    })
}

/// The settings a connect may pass: none for the others, the three booleans for `desk.contacts`.
pub(crate) fn checked_settings(
    id: &str,
    settings: Option<&Map<String, Value>>,
) -> Result<Map<String, Value>, BridgeError> {
    let settings = settings.cloned().unwrap_or_default();
    if id != CONTACTS {
        if !settings.is_empty() {
            return Err(error(
                ErrorCode::InvalidParams,
                format!("{id} takes no settings"),
            ));
        }
        return Ok(settings);
    }
    for (key, value) in &settings {
        if !SETTINGS.iter().any(|(k, _, _)| k == key) || !value.is_boolean() {
            let why = format!("{CONTACTS} takes notes, birthdays and photos, each true or false");
            return Err(error(ErrorCode::InvalidParams, why));
        }
    }
    Ok(settings)
}

/// Whether Eris may run `info` without a scope prompt: the find reads only what was synced.
pub(crate) fn is_find(info: &CommandInfo) -> bool {
    info.id == FIND && info.provider == CONTACTS
}

/// What an episode keeps as the answer: nothing of it once the turn looked people up.
pub(crate) fn kept_answer<'a>(answered: &'a str, steps: &[MemoryStep]) -> &'a str {
    if steps.iter().any(|s| s.command == FIND) {
        UNKEPT
    } else {
        answered
    }
}

impl Core {
    /// Read the OS contacts through `source` (desk-sys `contacts::os()` on macOS), which makes the
    /// built-in connector `desk.contacts`.
    pub fn with_contacts(mut self, source: Arc<dyn ContactsSource>) -> Self {
        self.contacts = Some(source);
        self
    }

    /// Ask the OS once, if it never was: the refusal to report, if any.
    pub(crate) fn contacts_access(&self) -> Result<Option<String>, BridgeError> {
        let source = self.contacts.clone().ok_or_else(|| missing(CONTACTS))?;
        let mut access = source.authorization();
        if access == Authorization::NotDetermined {
            access = source
                .request_access()
                .map_err(|e| error(e.code, e.message))?;
        }
        Ok((!access.can_read()).then(|| refused(CONTACTS)))
    }

    /// The items the OS contacts make now, with the fields the person turned on.
    pub(crate) fn contacts_fresh(&self) -> Result<BTreeMap<String, Value>, String> {
        let source = self
            .contacts
            .clone()
            .ok_or_else(|| missing(CONTACTS).message)?;
        if !source.authorization().can_read() {
            return Err(refused(CONTACTS));
        }
        let settings = self.builtins().0.get(CONTACTS).map(|b| b.settings.clone());
        let fields = contacts_items::fields(&settings.unwrap_or_default());
        let contacts = source.contacts(fields).map_err(|e| e.message)?;
        Ok(contacts_items::items(&contacts))
    }

    /// Register a built-in's commands once it has an instance.
    pub(crate) fn register_builtin_commands(&self, id: &str) {
        self.register_calendar_commands(id);
        self.register_reminder_commands(id);
        if id != CONTACTS || self.contacts.is_none() {
            return;
        }
        let text = "Find people in the person's contacts by name, organisation, email address or \
            phone number (any format): the few best matches, best first, with their addresses \
            and numbers. Reads only.";
        let args = json!({
            "type": "object",
            "properties": {
                "text": { "type": "string", "minLength": 1, "maxLength": 200 },
                "limit": { "type": "integer", "minimum": 1, "maximum": LIMIT_MAX }
            },
            "required": ["text"],
            "additionalProperties": false
        });
        let _ = self.register_info(CommandInfo {
            id: FIND.to_owned(),
            title: "Find a contact".to_owned(),
            description: Some(text.to_owned()),
            keywords: Some(
                ["contact", "person", "address", "email", "phone", "number"]
                    .map(str::to_owned)
                    .to_vec(),
            ),
            args_schema: args.as_object().cloned(),
            when: None,
            provider: CONTACTS.to_owned(),
            undo: None,
            result_schema: None,
            agent: Some(true),
            read_only: Some(true),
            irreversible: None,
            risk: None,
        });
    }

    /// A built-in's commands go with its instance.
    pub(crate) fn unregister_builtin_commands(&self, id: &str) {
        self.unregister_calendar_commands(id);
        self.unregister_reminder_commands(id);
        if id == CONTACTS {
            let _ = self.cmd_unregister(
                CONTACTS,
                CmdUnregisterParams {
                    id: FIND.to_owned(),
                },
            );
        }
    }

    /// Answer `desk.contacts.find` on a thread of its own. False for any other provider.
    pub(crate) fn invoke_contacts(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if provider != CONTACTS {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let data = data.clone();
        std::thread::spawn(move || answer(&core, &data));
        true
    }

    /// The best matches among the synced person items, at most `limit`, and how many more matched.
    fn find_contacts(&self, args: &Map<String, Value>) -> Result<Value, BridgeError> {
        let text = args.get("text").and_then(Value::as_str).unwrap_or_default();
        if text.trim().is_empty() {
            let why = format!("{FIND} needs words to look for");
            return Err(error(ErrorCode::InvalidParams, why));
        }
        let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(LIMIT);
        let limit = usize::try_from(limit.clamp(1, LIMIT_MAX)).unwrap_or(1);
        let index = self.index()?.clone();
        let mut found = Vec::new();
        let mut cursor: Option<String> = None;
        loop {
            let query = json!({ "sources": [format!("{CONTACTS}/{INSTANCE}")],
                "kinds": ["person"], "limit": 500, "cursor": cursor });
            let query: ItemQuery = serde_json::from_value(query)
                .map_err(|e| error(ErrorCode::Internal, e.to_string()))?;
            let page = index.query(&query, &DataReadScope::all());
            let page = page.map_err(crate::core_data::index_error)?;
            for item in page.items {
                let item = serde_json::to_value(item).unwrap_or_default();
                if let Some(rank) = contacts_items::rank(&item, text) {
                    found.push((rank, item));
                }
            }
            cursor = page.cursor;
            if cursor.is_none() {
                break;
            }
        }
        found.sort_by(|(a, x), (b, y)| {
            let title = |v: &Value| v["title"].as_str().unwrap_or_default().to_lowercase();
            a.cmp(b).then_with(|| title(x).cmp(&title(y)))
        });
        let more = found.len().saturating_sub(limit);
        let people: Vec<Value> = found
            .into_iter()
            .take(limit)
            .map(|(_, i)| shown(&i))
            .collect();
        Ok(json!({ "people": people, "more": more, "from": "contacts" }))
    }
}

/// A match as the find answers it: no photo, ever.
fn shown(item: &Value) -> Value {
    let mut person = json!({ "id": item["id"], "name": item["title"] });
    for (from, to) in [
        ("emails", "emails"),
        ("phones", "phones"),
        ("org", "org"),
        ("body", "note"),
    ] {
        if !item[from].is_null() {
            person[to] = item[from].clone();
        }
    }
    if let Some(birthday) = item["raw"]["birthday"].as_str() {
        person["birthday"] = json!(birthday);
    }
    person
}

/// The answer about a built-in this desk has no source for.
pub(crate) fn missing(id: &str) -> BridgeError {
    error(ErrorCode::NotFound, format!("no connector {id}"))
}

/// Run and answer one find, as its provider would.
fn answer(core: &Arc<Core>, data: &CmdInvokedData) {
    let args = data.args.clone().unwrap_or_default();
    let found = if data.id == FIND {
        core.find_contacts(&args)
    } else {
        Err(error(
            ErrorCode::NotFound,
            format!("{CONTACTS} has no command {}", data.id),
        ))
    };
    let (result, error) = match found {
        Ok(result) => (Some(result), None),
        Err(failed) => {
            let code = CommandFailureCode::Failed;
            let message = failed.message;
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
    let _ = core.cmd_answer(CONTACTS, params);
}
