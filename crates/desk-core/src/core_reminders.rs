//! Eris reads the person's reminders (#1496): while the built-in connector `desk.reminders` is
//! connected, the core registers `desk.reminders.find` beside its save (ADR 0481). It reads the OS
//! reminders at the call, not the last sync, so one added on the phone a minute ago is there; it
//! answers the few that match, ordered by due date, and every reminder list with its id so that a
//! save can name one. Agents may run it, read only, and Eris runs it without a scope prompt, as she
//! runs `desk.contacts.find`: the person connected Reminders. Its answer says `from: "reminders"`
//! so that a brain takes it as data (ADR 0440).

use std::collections::BTreeMap;
use std::sync::Arc;

use desk_bridge::{
    BridgeError, CmdAnswerParams, CmdInvokedData, CmdUnregisterParams, CommandFailure,
    CommandFailureCode, CommandInfo, ErrorCode,
};
use desk_sys::calendar::{Authorization, Calendar, Reminder, Status};
use serde_json::{Map, Value, json};

use crate::calendar_items::REMINDERS;
use crate::core_builtins::refused;
use crate::handler::{Core, error};
use crate::time::parse_rfc3339;

pub(crate) const FIND: &str = "desk.reminders.find";
const LIMIT: u64 = 20;
const LIMIT_MAX: u64 = 50;

/// Whether Eris may run `info` without a scope prompt: the find only reads, from a connector the
/// person connected.
pub(crate) fn is_find(info: &CommandInfo) -> bool {
    info.id == FIND && info.provider == REMINDERS
}

/// What a find asks for, checked.
struct Wanted {
    text: Option<String>,
    list: Option<String>,
    status: Status,
    due_before: Option<i64>,
    due_after: Option<i64>,
    limit: usize,
}

impl Core {
    /// Register the find while `desk.reminders` has an instance.
    pub(crate) fn register_reminder_commands(&self, id: &str) {
        if id != REMINDERS || self.calendar.is_none() {
            return;
        }
        let text = "Find the person's reminders in the system's Reminders app: the open ones \
            unless status says otherwise, by words in the title or the list's title, by list, \
            and by when they are due; ordered by due date, undated last. Also answers every \
            reminder list with its id, for desk.reminders.save. Reads only.";
        let time = json!({ "type": "string", "format": "date-time" });
        let args = json!({
            "type": "object",
            "properties": {
                "text": { "type": "string", "minLength": 1, "maxLength": 200 },
                "list": { "type": "string", "minLength": 1, "maxLength": 200 },
                "status": { "enum": ["open", "completed", "all"] },
                "dueBefore": time,
                "dueAfter": time,
                "limit": { "type": "integer", "minimum": 1, "maximum": LIMIT_MAX }
            },
            "additionalProperties": false
        });
        let keywords = ["reminder", "reminders", "todo", "task", "due"];
        let _ = self.register_info(CommandInfo {
            id: FIND.to_owned(),
            title: "Find reminders".to_owned(),
            description: Some(text.to_owned()),
            keywords: Some(keywords.map(str::to_owned).to_vec()),
            args_schema: args.as_object().cloned(),
            when: None,
            provider: REMINDERS.to_owned(),
            undo: None,
            result_schema: None,
            agent: Some(true),
            read_only: Some(true),
            irreversible: None,
            risk: None,
        });
    }

    /// The find goes with the instance.
    pub(crate) fn unregister_reminder_commands(&self, id: &str) {
        if id == REMINDERS {
            let unregister = CmdUnregisterParams {
                id: FIND.to_owned(),
            };
            let _ = self.cmd_unregister(REMINDERS, unregister);
        }
    }

    /// Answer `desk.reminders.find` on a thread of its own. False for any other invocation, which
    /// the save answers.
    pub(crate) fn invoke_reminders(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if provider != REMINDERS || data.id != FIND {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let data = data.clone();
        std::thread::spawn(move || answer(&core, &data));
        true
    }

    /// The reminders that match, at most the limit, every list, and how many more matched.
    fn find_reminders(&self, args: &Map<String, Value>) -> Result<Value, BridgeError> {
        let wanted = wanted(args)?;
        let source = self
            .calendar
            .clone()
            .ok_or_else(|| error(ErrorCode::NotFound, format!("no connector {REMINDERS}")))?;
        if source.authorization() != Authorization::FullAccess {
            return Err(error(ErrorCode::PermissionDenied, refused(REMINDERS)));
        }
        let failed = |e: desk_sys::Error| error(e.code, e.message);
        let lists = source.lists().map_err(failed)?;
        let titles: BTreeMap<&str, &str> = lists
            .iter()
            .map(|l| (l.id.as_str(), l.title.as_str()))
            .collect();
        let list = match &wanted.list {
            Some(named) => Some(list_named(&lists, named)?),
            None => None,
        };
        let reminders = source.reminders(wanted.status).map_err(failed)?;
        let matched: Vec<&Reminder> = reminders
            .iter()
            .filter(|r| list.is_none_or(|id| r.list == id))
            .filter(|r| wanted.holds(r, titles.get(r.list.as_str()).copied()))
            .collect();
        let more = matched.len().saturating_sub(wanted.limit);
        let shown: Vec<Value> = matched
            .into_iter()
            .take(wanted.limit)
            .map(|r| shown(r, titles.get(r.list.as_str()).copied()))
            .collect();
        let lists: Vec<Value> = lists
            .iter()
            .map(|l| json!({ "id": l.id, "title": l.title }))
            .collect();
        Ok(json!({ "reminders": shown, "lists": lists, "more": more, "from": "reminders" }))
    }
}

impl Wanted {
    /// Whether `reminder` in the list titled `list` is one the find asks for; its status the
    /// source already chose.
    fn holds(&self, reminder: &Reminder, list: Option<&str>) -> bool {
        if let Some(text) = &self.text {
            let found = |s: &str| s.to_lowercase().contains(text.as_str());
            if !found(&reminder.title) && !list.is_some_and(found) {
                return false;
            }
        }
        if self.due_before.is_none() && self.due_after.is_none() {
            return true;
        }
        // A due range leaves out the undated.
        let Some(due) = reminder.due.as_deref().and_then(parse_rfc3339) else {
            return false;
        };
        self.due_before.is_none_or(|before| due < before)
            && self.due_after.is_none_or(|after| due >= after)
    }
}

/// The args, checked: `invalid_params` with the reason otherwise.
fn wanted(args: &Map<String, Value>) -> Result<Wanted, BridgeError> {
    let words = |key: &str| {
        let text = args.get(key).and_then(Value::as_str).map(str::trim);
        text.filter(|t| !t.is_empty()).map(str::to_owned)
    };
    let status = match args.get("status").and_then(Value::as_str) {
        None | Some("open") => Status::Open,
        Some("completed") => Status::Completed,
        Some("all") => Status::All,
        Some(other) => {
            let why = format!("{FIND} takes status open, completed or all, not {other}");
            return Err(error(ErrorCode::InvalidParams, why));
        }
    };
    let time = |key: &str| match args.get(key).and_then(Value::as_str) {
        None => Ok(None),
        Some(text) => parse_rfc3339(text).map(Some).ok_or_else(|| {
            let why = format!("{key} {text:?} is not an RFC 3339 time with an offset");
            error(ErrorCode::InvalidParams, why)
        }),
    };
    let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(LIMIT);
    Ok(Wanted {
        text: words("text").map(|t| t.to_lowercase()),
        list: words("list"),
        status,
        due_before: time("dueBefore")?,
        due_after: time("dueAfter")?,
        limit: usize::try_from(limit.clamp(1, LIMIT_MAX)).unwrap_or(1),
    })
}

/// The id of the list `named` by id or by title, any case.
fn list_named<'a>(lists: &'a [Calendar], named: &str) -> Result<&'a str, BridgeError> {
    if let Some(list) = lists.iter().find(|l| l.id == named) {
        return Ok(&list.id);
    }
    let titled: Vec<&Calendar> = lists
        .iter()
        .filter(|l| l.title.to_lowercase() == named.to_lowercase())
        .collect();
    match titled.as_slice() {
        [one] => Ok(&one.id),
        [] => {
            let names: Vec<&str> = lists.iter().map(|l| l.title.as_str()).collect();
            let why = format!(
                "no reminder list {named}; the lists are {}",
                names.join(", ")
            );
            Err(error(ErrorCode::NotFound, why))
        }
        _ => {
            let why = format!("more than one list is called {named}: name it by id");
            Err(error(ErrorCode::InvalidParams, why))
        }
    }
}

/// A reminder as the find answers it: what is not set is left out.
fn shown(reminder: &Reminder, list: Option<&str>) -> Value {
    let mut shown = json!({ "id": reminder.id, "list": reminder.list, "title": reminder.title });
    if let Some(title) = list {
        shown["listTitle"] = json!(title);
    }
    for (key, value) in [("due", &reminder.due), ("completed", &reminder.completed)] {
        if let Some(value) = value {
            shown[key] = json!(value);
        }
    }
    if let Some(priority) = reminder.priority {
        shown["priority"] = json!(priority);
    }
    shown
}

/// Run and answer one find, as its provider would.
fn answer(core: &Arc<Core>, data: &CmdInvokedData) {
    let args = data.args.clone().unwrap_or_default();
    let (result, error) = match core.find_reminders(&args) {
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
    let _ = core.cmd_answer(REMINDERS, params);
}
