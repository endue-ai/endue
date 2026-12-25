//! What starts a routine an event starts, on the core's side (ADR 0501). Setting one grants its
//! caller, `routine:<id>`, a read of exactly what it watches (`routines::reads`) and watches it
//! under that grant: matching items and a run's end through data.subscribe, a folder through
//! fs.watch; a calendar event a set time away is looked for in the index, a program's end is
//! proc.exit. The tick hands what happened to the book (`routines::events`), which joins a burst
//! into one run; removing or pausing the routine ends the watch and revokes the grant.

use std::collections::BTreeMap;
use std::sync::mpsc::Receiver;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use desk_bridge::{
    BridgeEvent, DataQueryParams, DataSubscribeParams, FsWatchParams, GrantChange, ItemChange,
    Permission, RoutineOn,
};
use serde_json::{Value, json};

use crate::core_routines_marks::{about_item, run_ended, same_program};
use crate::handler::Core;
use crate::routines::Happening;
use crate::routines::reads::{caller, reads};
use crate::time::rfc3339;

/// How often a routine looks for calendar events coming up.
const LOOK_EVERY: Duration = Duration::from_secs(30);
/// The events one tick takes from its inbox at most.
const DRAIN_MAX: usize = 1_000;

/// A routine's watch: what it watches, the grants it holds and its subscriptions.
struct Armed {
    on: RoutineOn,
    grants: Vec<String>,
    data: Option<String>,
    watch: Option<String>,
}

#[derive(Default)]
struct Inner {
    armed: BTreeMap<String, Armed>,
    inbox: Option<Receiver<BridgeEvent>>,
    /// The programs the desk runs, by process id: their names, until they end.
    procs: BTreeMap<String, String>,
    /// When each calendar routine last looked.
    looked: BTreeMap<String, SystemTime>,
}

/// The watches of the routines events start.
#[derive(Default)]
pub(crate) struct Watches(Mutex<Inner>);

impl Watches {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// The desk started program `command` as `proc_id`.
    pub(crate) fn spawned(&self, proc_id: &str, command: &str) {
        let mut inner = self.lock();
        if inner.armed.values().any(|a| a.on.ended.is_some()) {
            inner.procs.insert(proc_id.to_owned(), command.to_owned());
        }
    }
}

impl Core {
    /// Watch what routine `id` reads as it is now: after a set, and at the desk's start.
    pub(crate) fn arm_routine(&self, id: &str) {
        self.disarm_routine(id);
        let routine = self.routines.book().routine(id).cloned();
        let Some(on) = routine.filter(|r| r.enabled).and_then(|r| r.when.on) else {
            return;
        };
        let who = caller(id);
        let grants = reads(&on)
            .into_iter()
            .map(|p| self.grant(&who, p).grant_id)
            .collect();
        let data = self.subscribe_for(&who, &on);
        let watch = on.path.as_ref().and_then(|path| {
            let scope = match reads(&on).pop() {
                Some(Permission::FsRead(scope)) => scope,
                _ => return None,
            };
            let params = FsWatchParams {
                path: path.path.clone(),
                recursive: path.recursive,
                scope,
            };
            let watched = self.fs_watch(&who, params).ok()?;
            watched["watchId"].as_str().map(str::to_owned)
        });
        let mut inner = self.routines.watches.lock();
        if inner.inbox.is_none() {
            let wants = |e: &BridgeEvent| {
                matches!(
                    e,
                    BridgeEvent::DataChanged(_)
                        | BridgeEvent::FsChanged(_)
                        | BridgeEvent::ProcExit(_)
                )
            };
            inner.inbox = Some(self.events().subscribe_to(wants));
        }
        let armed = Armed {
            on,
            grants,
            data,
            watch,
        };
        inner.armed.insert(id.to_owned(), armed);
    }

    /// Stop watching for routine `id`, and take back its grant.
    pub(crate) fn disarm_routine(&self, id: &str) {
        let Some(armed) = self.routines.watches.lock().armed.remove(id) else {
            return;
        };
        let who = caller(id);
        for grant in &armed.grants {
            if self.permissions().revoke(&who, grant) {
                self.changed(&who, grant, GrantChange::Revoked);
            }
        }
        self.drop_data(&who);
        self.drop_watches(&who);
        self.lost_grant(&who);
    }

    /// Match the watches to the routines (one set elsewhere, the desk just started), then hand the
    /// book what happened by `now`.
    pub(crate) fn routine_events_at(&self, now: SystemTime) {
        let wanted: BTreeMap<String, RoutineOn> = {
            let book = self.routines.book();
            let routines = book.list(now).into_iter().map(|l| l.routine);
            let on = routines.filter(|r| r.enabled);
            on.filter_map(|r| r.when.on.map(|on| (r.id, on))).collect()
        };
        let stale: Vec<String> = {
            let inner = self.routines.watches.lock();
            let armed = inner.armed.iter();
            let changed = armed.filter(|(id, a)| wanted.get(*id) != Some(&a.on));
            let gone = changed.map(|(id, _)| id.clone()).collect::<Vec<_>>();
            let new = wanted.keys().filter(|id| !inner.armed.contains_key(*id));
            gone.into_iter().chain(new.cloned()).collect()
        };
        for id in stale {
            self.arm_routine(&id);
        }
        let mut happened = self.drained();
        happened.extend(self.calendar_near(now));
        let mut book = self.routines.book();
        for (id, happening) in happened {
            book.happen(&id, happening, now);
        }
    }

    /// Subscribe `who` to the items `on` watches: matching ones, or runs.
    fn subscribe_for(&self, who: &str, on: &RoutineOn) -> Option<String> {
        let (query, scope) = match (&on.items, &on.ended) {
            (Some(items), _) => (
                json!({ "kinds": items.kinds, "sources": items.sources,
                    "text": items.text, "where": items.r#where }),
                reads(on).pop()?,
            ),
            (None, Some(ended)) if ended.run.is_some() => {
                (json!({ "kinds": ["run"] }), reads(on).pop()?)
            }
            _ => return None,
        };
        let Permission::DataRead(scope) = scope else {
            return None;
        };
        let query = serde_json::from_value(strip_nulls(query)).ok()?;
        let params = DataSubscribeParams {
            query,
            scope,
            view: None,
        };
        let subscribed = self.data_subscribe(who, params).ok()?;
        subscribed["subscriptionId"].as_str().map(str::to_owned)
    }

    /// The events in the inbox, as what happened to which routine.
    fn drained(&self) -> Vec<(String, Happening)> {
        let mut inner = self.routines.watches.lock();
        let events: Vec<BridgeEvent> = match &inner.inbox {
            Some(inbox) => inbox.try_iter().take(DRAIN_MAX).collect(),
            None => return Vec::new(),
        };
        let mut happened = Vec::new();
        for event in events {
            match event {
                BridgeEvent::DataChanged(e) => {
                    let id = &e.data.subscription_id;
                    let Some((routine, armed)) = inner
                        .armed
                        .iter()
                        .find(|(_, a)| a.data.as_ref() == Some(id))
                    else {
                        continue;
                    };
                    for change in e.data.changes {
                        let ItemChange::ItemUpserted(upserted) = change else {
                            continue;
                        };
                        let item = serde_json::to_value(&upserted.item).unwrap_or_default();
                        let ended = armed.on.ended.as_ref().and_then(|e| e.run.as_deref());
                        if ended.is_some_and(|name| !run_ended(&item, name)) {
                            continue;
                        }
                        let subject = item["id"].as_str().unwrap_or_default().to_owned();
                        let about = about_item(&item, "new or changed");
                        let happening = Happening {
                            subjects: vec![subject],
                            about,
                        };
                        happened.push((routine.clone(), happening));
                    }
                }
                BridgeEvent::FsChanged(e) => {
                    let id = &e.data.watch_id;
                    let found = inner
                        .armed
                        .iter()
                        .find(|(_, a)| a.watch.as_ref() == Some(id));
                    if let Some((routine, _)) = found {
                        let change = serde_json::to_value(e.data.change).unwrap_or_default();
                        let change = change.as_str().unwrap_or("changed").to_owned();
                        let happening = Happening {
                            subjects: self.path_forms(&e.data.path),
                            about: format!("A path was {change}: {}", e.data.path),
                        };
                        happened.push((routine.clone(), happening));
                    }
                }
                BridgeEvent::ProcExit(e) => {
                    let Some(command) = inner.procs.remove(&e.data.proc_id) else {
                        continue;
                    };
                    let how = match (e.data.code, e.data.signal) {
                        (Some(code), _) => format!("with exit code {code}"),
                        (None, Some(signal)) => format!("by signal {signal:?}"),
                        (None, None) => "with no exit code".to_owned(),
                    };
                    for (routine, armed) in &inner.armed {
                        let wanted = armed.on.ended.as_ref().and_then(|e| e.command.as_deref());
                        if wanted.is_some_and(|w| same_program(w, &command)) {
                            let happening = Happening {
                                subjects: vec![e.data.proc_id.clone()],
                                about: format!("The program {command} ended {how}."),
                            };
                            happened.push((routine.clone(), happening));
                        }
                    }
                }
                _ => {}
            }
        }
        happened
    }

    /// Calendar events a routine's `before` away by `now`, each once.
    fn calendar_near(&self, now: SystemTime) -> Vec<(String, Happening)> {
        let looking: Vec<(String, RoutineOn)> = {
            let mut inner = self.routines.watches.lock();
            let due = |id: &String, looked: &BTreeMap<String, SystemTime>| {
                looked
                    .get(id)
                    .is_none_or(|at| now < *at || now >= *at + LOOK_EVERY)
            };
            let calendars: Vec<(String, RoutineOn)> = inner
                .armed
                .iter()
                .filter(|(id, a)| a.on.calendar.is_some() && due(id, &inner.looked))
                .map(|(id, a)| (id.clone(), a.on.clone()))
                .collect();
            for (id, _) in &calendars {
                inner.looked.insert(id.clone(), now);
            }
            calendars
        };
        let mut happened = Vec::new();
        for (id, on) in looking {
            let Some(calendar) = on.calendar.as_ref() else {
                continue;
            };
            let Some(Permission::DataRead(scope)) = reads(&on).pop() else {
                continue;
            };
            let until = now + Duration::from_secs(calendar.before * 60);
            let (from, to) = (rfc3339(secs(now)), rfc3339(secs(until)));
            let query = json!({ "kinds": ["event"], "sources": calendar.sources,
                "text": calendar.text, "limit": 100,
                "where": [{ "field": "start", "op": "gt", "value": from },
                          { "field": "start", "op": "lte", "value": to }],
                "sort": [{ "field": "start", "dir": "asc" }] });
            let Ok(query) = serde_json::from_value(strip_nulls(query)) else {
                continue;
            };
            let page = self.data_query(
                &caller(&id),
                DataQueryParams {
                    query,
                    scope,
                    view: None,
                },
            );
            let items = page.ok().and_then(|p| p["items"].as_array().cloned());
            for item in items.unwrap_or_default() {
                let start = item["start"].as_str().unwrap_or_default();
                let at = crate::time::parse_rfc3339(start).and_then(|s| u64::try_from(s).ok());
                if at.is_none_or(|at| at <= secs(now) || at > secs(until)) {
                    continue;
                }
                let source = item["source"]["connector"].as_str().unwrap_or_default();
                let key = format!(
                    "{source}/{} {start}",
                    item["id"].as_str().unwrap_or_default()
                );
                if !self.routines.book().first_time(&id, &key) {
                    continue;
                }
                let subject = item["id"].as_str().unwrap_or_default().to_owned();
                let about = about_item(&item, "coming up");
                happened.push((
                    id.clone(),
                    Happening {
                        subjects: vec![subject],
                        about,
                    },
                ));
            }
        }
        happened
    }

    /// `path` as a watch reports it and as a run may name it: with `~` and with the home spelled.
    pub(crate) fn path_forms(&self, path: &str) -> Vec<String> {
        let home = self.home().to_string_lossy().replace('\\', "/");
        let mut forms = vec![path.to_owned()];
        if let Some(rest) = path.strip_prefix("~/") {
            forms.push(format!("{}/{rest}", home.trim_end_matches('/')));
        } else if let Some(rest) = path.strip_prefix(&format!("{}/", home.trim_end_matches('/'))) {
            forms.push(format!("~/{rest}"));
        }
        forms
    }
}

fn secs(time: SystemTime) -> u64 {
    time.duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// `value` without its null fields: an absent selector, not a null one.
fn strip_nulls(mut value: Value) -> Value {
    if let Some(object) = value.as_object_mut() {
        object.retain(|_, v| !v.is_null());
    }
    value
}
