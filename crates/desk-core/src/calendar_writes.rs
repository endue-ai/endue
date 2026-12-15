//! Writes to the OS calendar (ED-10, ADR 0481): the built-in connectors `desk.calendar` and
//! `desk.reminders` declare one action each, `<connector>.save`, which saves a batch of changes to
//! one calendar or list whole or not at all. The core registers the commands while the instance is
//! connected and answers them itself, on a thread, as it answers an endue app's actions.
//!
//! Before a save waits for its card, the core fills in what the card must name: the calendar's
//! title, its account and the other people the changed events are with (`tells`). A batch that
//! deletes, or that tells someone, waits every time (`every_time`). An agent's save leaves a receipt
//! (`calendar-saved`, `reminders-saved`) that Undo takes back with the inverse batch; the person's
//! own save goes on the desk's undo stack through `<connector>.undo`. A change that reaches a series
//! or deletes an occurrence of one has no inverse, and so no Undo.

#[path = "calendar_writes/batch.rs"]
mod batch;
#[path = "calendar_writes/schema.rs"]
mod schema;

use std::collections::BTreeSet;
use std::sync::Arc;

use desk_bridge::{
    BridgeError, CmdAnswerParams, CmdInvokedData, CmdUnregisterParams, CommandFailure,
    CommandFailureCode, CommandInfo, ErrorCode,
};
use desk_index::DataReadScope;
use desk_sys::calendar::{Authorization, Calendar, CalendarSource, Change, Saved};
use serde_json::{Map, Value, json};

use crate::agents::agent_of;
use crate::approval_versions::AgentChange;
use crate::calendar_items::{self, CALENDAR, REMINDERS};
use crate::handler::{Core, error};

const CALENDAR_SAVE: &str = "desk.calendar.save";
const CALENDAR_UNDO: &str = "desk.calendar.undo";
const REMINDERS_SAVE: &str = "desk.reminders.save";
const REMINDERS_UNDO: &str = "desk.reminders.undo";

/// A saved batch: the calendar or list's id, what each change did, and the batch that takes it back.
struct Done {
    target: String,
    saved: Vec<Saved>,
    inverse: Option<Vec<Value>>,
}

/// The save and the undo command of a built-in connector that writes.
fn commands(connector: &str) -> Option<(&'static str, &'static str)> {
    match connector {
        CALENDAR => Some((CALENDAR_SAVE, CALENDAR_UNDO)),
        REMINDERS => Some((REMINDERS_SAVE, REMINDERS_UNDO)),
        _ => None,
    }
}

/// The connector a save command belongs to.
fn connector_of(id: &str) -> Option<&'static str> {
    match id {
        CALENDAR_SAVE => Some(CALENDAR),
        REMINDERS_SAVE => Some(REMINDERS),
        _ => None,
    }
}

/// The arg that names a save's calendar or list.
fn target_key(connector: &str) -> &'static str {
    if connector == CALENDAR {
        "calendar"
    } else {
        "list"
    }
}

/// The actions `connector.list` declares for a connected built-in.
pub(crate) fn actions(connector: &str) -> Option<Vec<String>> {
    commands(connector).map(|(save, _)| vec![save.to_owned()])
}

/// Whether a save, with the args the desk filled in, waits for the person every time: it deletes,
/// or it changes an event someone else is invited to. No level, always grant or conversation
/// answer lets it through.
pub(crate) fn every_time(id: &str, args: Option<&Map<String, Value>>) -> bool {
    let Some(args) = args.filter(|_| connector_of(id).is_some()) else {
        return false;
    };
    let tells = args.get("tells").and_then(Value::as_array);
    let changes = args.get("changes").and_then(Value::as_array);
    tells.is_some_and(|t| !t.is_empty())
        || changes.is_some_and(|c| c.iter().any(|change| change["do"] == "delete"))
}

/// The id that lets Eris run a save without a scope prompt: it waits for its card anyway.
pub(crate) fn is_save(info: &CommandInfo) -> bool {
    connector_of(&info.id) == Some(info.provider.as_str())
}

impl Core {
    /// Register `connector`'s save and undo, once it has an instance.
    pub(crate) fn register_calendar_commands(&self, connector: &str) {
        let Some((save, undo)) = commands(connector).filter(|_| self.calendar.is_some()) else {
            return;
        };
        let what = if connector == CALENDAR {
            "events"
        } else {
            "reminders"
        };
        let described = |id: &str, agent: bool, text: String, args| CommandInfo {
            id: id.to_owned(),
            title: text.clone(),
            description: Some(text),
            keywords: None,
            args_schema: Some(args),
            when: None,
            provider: connector.to_owned(),
            undo: None,
            result_schema: None,
            agent: agent.then_some(true),
            read_only: None,
            irreversible: Some(true),
            risk: None,
        };
        let saving = format!(
            "Add, change or delete {what} of one {} in the system app, as one batch the person \
             approves; the person's other devices follow",
            target_key(connector)
        );
        let _ = self.register_info(described(save, true, saving, schema::save(connector)));
        let undoing = format!("Take back a batch of {what} saved from the desk");
        let _ = self.register_info(described(undo, false, undoing, schema::undo()));
    }

    /// `connector`'s commands go with its instance.
    pub(crate) fn unregister_calendar_commands(&self, connector: &str) {
        for id in commands(connector)
            .into_iter()
            .flat_map(|(save, undo)| [save, undo])
        {
            let _ = self.cmd_unregister(connector, CmdUnregisterParams { id: id.to_owned() });
        }
    }

    /// A save's args as its card shows them: the calendar's title, its account and who is told,
    /// filled in by the desk over what the caller sent. Asks the OS at the first write.
    pub(crate) fn calendar_card_args(
        &self,
        id: &str,
        args: Option<Map<String, Value>>,
    ) -> Result<Option<Map<String, Value>>, BridgeError> {
        let (Some(connector), Some(source)) = (connector_of(id), self.calendar.clone()) else {
            return Ok(args);
        };
        let mut args = args.unwrap_or_default();
        let target = self.writable_target(source.as_ref(), connector, &args)?;
        let account = source.writable(&target.id).map_err(sys)?.account;
        args.insert("calendarTitle".to_owned(), json!(target.title));
        match account {
            Some(account) => args.insert("account".to_owned(), json!(account)),
            None => args.remove("account"),
        };
        let tells = self.tells(source.as_ref(), connector, &target.id, &args)?;
        match tells.is_empty() {
            true => args.remove("tells"),
            false => args.insert("tells".to_owned(), json!(tells)),
        };
        Ok(Some(args))
    }

    /// The other people the changed events are with; an event on another calendar is refused.
    fn tells(
        &self,
        source: &dyn CalendarSource,
        connector: &str,
        calendar: &str,
        args: &Map<String, Value>,
    ) -> Result<BTreeSet<String>, BridgeError> {
        let mut people = BTreeSet::new();
        let changes = args.get("changes").and_then(Value::as_array);
        let named = changes
            .into_iter()
            .flatten()
            .filter_map(|c| c["id"].as_str());
        for item in named.map(batch::item_id_of) {
            if self
                .item_target(connector, item)
                .is_some_and(|on| on != calendar)
            {
                let why = format!(
                    "{item} is not in the {} the batch saves to",
                    target_key(connector)
                );
                return Err(error(ErrorCode::InvalidParams, why));
            }
            if connector == CALENDAR {
                let (event, _) = batch::occurrence(item);
                people.extend(source.attendees(&event).map_err(sys)?);
            }
        }
        Ok(people)
    }

    /// The calendar or list the index says an item is in.
    fn item_target(&self, connector: &str, item: &str) -> Option<String> {
        let source = calendar_items::source(connector);
        let found = self
            .index()
            .ok()?
            .get(&source, item, &DataReadScope::all())
            .ok()??;
        let raw = serde_json::to_value(found).ok()?;
        let key = if connector == CALENDAR {
            "calendarId"
        } else {
            "listId"
        };
        raw["raw"][key].as_str().map(str::to_owned)
    }

    /// The calendar or list `args` names, once the OS lets Desk write and it takes changes.
    fn writable_target(
        &self,
        source: &dyn CalendarSource,
        connector: &str,
        args: &Map<String, Value>,
    ) -> Result<Calendar, BridgeError> {
        let mut access = source.authorization();
        if access == Authorization::NotDetermined {
            access = source.request_access().map_err(sys)?;
        }
        if !access.can_read() {
            let why = crate::core_builtins::refused(connector);
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        let key = target_key(connector);
        let named = args.get(key).and_then(Value::as_str).unwrap_or_default();
        let calendars = source.calendars().map_err(sys)?;
        let found = match calendars.iter().find(|c| c.id == named) {
            Some(by_id) => by_id.clone(),
            None => {
                let titled: Vec<&Calendar> =
                    calendars.iter().filter(|c| c.title == named).collect();
                match titled.as_slice() {
                    [one] => (*one).clone(),
                    [] => return Err(error(ErrorCode::NotFound, format!("no {key} {named}"))),
                    _ => {
                        let why = format!("more than one {key} is called {named}: name it by id");
                        return Err(error(ErrorCode::InvalidParams, why));
                    }
                }
            }
        };
        if !source.writable(&found.id).map_err(sys)?.writable {
            let why = format!("the {key} {} does not take changes", found.title);
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        Ok(found)
    }

    /// Save `args`' batch whole or not at all, and bring what changed in.
    fn save_batch(&self, connector: &str, args: &Map<String, Value>) -> Result<Done, BridgeError> {
        let source = self
            .calendar
            .clone()
            .ok_or_else(|| error(ErrorCode::NotFound, format!("no connector {connector}")))?;
        let target = self.writable_target(source.as_ref(), connector, args)?;
        let changes: Vec<Change> = batch::changes(connector, &target.id, args)
            .map_err(|why| error(ErrorCode::InvalidParams, why))?;
        let saved = source.save(&changes).map_err(sys)?;
        let inverse = batch::inverse(&changes, &saved);
        // What changed comes in at once; a failed sync leaves the next tick to try.
        self.sync_builtin(connector);
        Ok(Done {
            target: target.id,
            saved,
            inverse,
        })
    }

    /// Take a saved batch back: the receipt's Undo and the undo stack's inverse.
    pub(crate) fn undo_calendar(
        &self,
        connector: &str,
        target: &str,
        changes: &[Value],
    ) -> Result<(), BridgeError> {
        let mut args = Map::new();
        args.insert(target_key(connector).to_owned(), json!(target));
        args.insert("changes".to_owned(), json!(changes));
        self.save_batch(connector, &args).map(|_| ())
    }

    /// Run a built-in connector's command on a thread of its own and answer it from there. False
    /// when `provider` is not a built-in that writes.
    pub(crate) fn invoke_calendar(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if commands(provider).is_none() {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let (provider, data) = (provider.to_owned(), data.clone());
        std::thread::spawn(move || answer(&core, &provider, &data));
        true
    }

    fn run_calendar(&self, connector: &str, data: &CmdInvokedData) -> Result<Value, BridgeError> {
        let (save, undo) = commands(connector).unwrap_or_default();
        let args = data.args.clone().unwrap_or_default();
        let agent = data.on_behalf_of.as_deref().unwrap_or(&data.caller);
        let key = target_key(connector);
        if data.id == undo {
            if agent_of(agent).is_some() {
                let why = format!("{undo} is the person's Undo");
                return Err(error(ErrorCode::PermissionDenied, why));
            }
            let result = &args["result"];
            let target = result[key].as_str().unwrap_or_default();
            let changes = result["undo"].as_array().cloned();
            let changes = changes
                .ok_or_else(|| error(ErrorCode::InvalidParams, "this save has no Undo".into()))?;
            self.undo_calendar(connector, target, &changes)?;
            return Ok(json!({}));
        }
        let Done {
            target,
            saved,
            inverse,
        } = self.save_batch(connector, &args)?;
        let ids: Vec<Value> = saved
            .iter()
            .filter_map(|s| s.after.as_ref())
            .map(entry_id)
            .collect();
        let mut result = json!({ "saved": saved.len(), key: target, "ids": ids });
        let Some(inverse) = inverse else {
            return Ok(result);
        };
        if agent_of(agent).is_some() {
            let (connector, changes) = (connector.to_owned(), inverse);
            self.reversible_change(agent, || AgentChange::Calendar {
                connector,
                target,
                changes,
            });
            self.report_approved(&Ok(result.clone()));
        } else {
            result["undo"] = Value::Array(inverse);
            let entry = self.command_entry(
                save,
                data.args.clone(),
                Some(result.clone()),
                &data.caller,
                undo,
            );
            self.push_undo(entry, true);
        }
        Ok(result)
    }
}

fn entry_id(entry: &desk_sys::calendar::Entry) -> Value {
    match entry {
        desk_sys::calendar::Entry::Event(event) => json!(event.id),
        desk_sys::calendar::Entry::Reminder(reminder) => json!(reminder.id),
    }
}

fn sys(e: desk_sys::Error) -> BridgeError {
    error(e.code, e.message)
}

/// Run and answer one invocation, as its provider would.
fn answer(core: &Arc<Core>, provider: &str, data: &CmdInvokedData) {
    let (result, error) = match core.run_calendar(provider, data) {
        Ok(result) => (Some(result), None),
        Err(failed) => {
            let code = CommandFailureCode::Failed;
            (
                None,
                Some(CommandFailure {
                    code,
                    message: failed.message,
                }),
            )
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
    let _ = core.cmd_answer(provider, params);
}
