//! A calendar source in memory, for tests here and in the crates above. It follows the same rules as
//! the OS source: nothing is read before authorization allows it, ranges are half-open RFC 3339, and
//! results are ordered the same way. Writes (`fake/save.rs`) change its events and reminders, a
//! batch whole or not at all.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard};

use super::{
    Authorization, Calendar, CalendarSource, Change, Event, Range, Reminder, Saved, Status,
    Writable, denied, parse_time, sort_calendars, sort_events, sort_reminders,
};
use crate::{Error, ErrorCode};

#[path = "fake/save.rs"]
mod save;

/// A `CalendarSource` over the calendars, events and reminders it was given. Starts with
/// `FullAccess`; `request_access` turns `NotDetermined` into the answer set by `with_answer`
/// (`FullAccess` unless changed) and leaves every other authorization as it is, as the OS does.
#[derive(Debug)]
pub struct FakeCalendar {
    authorization: Mutex<Authorization>,
    answer: Authorization,
    calendars: Vec<Calendar>,
    /// The calendars that are reminder lists, when set; else the ones its reminders are in.
    lists: Option<BTreeSet<String>>,
    data: Mutex<Data>,
    accounts: BTreeMap<String, String>,
    read_only: BTreeSet<String>,
    attendees: BTreeMap<String, Vec<String>>,
    calls: AtomicUsize,
    saves: AtomicUsize,
}

/// The events (each occurrence of a repeating one, sharing its id) and reminders it holds.
#[derive(Debug, Clone, Default)]
pub(crate) struct Data {
    pub(crate) events: Vec<Event>,
    pub(crate) reminders: Vec<Reminder>,
    pub(crate) next: usize,
}

impl FakeCalendar {
    pub fn new() -> Self {
        Self {
            authorization: Mutex::new(Authorization::FullAccess),
            answer: Authorization::FullAccess,
            calendars: Vec::new(),
            lists: None,
            data: Mutex::default(),
            accounts: BTreeMap::new(),
            read_only: BTreeSet::new(),
            attendees: BTreeMap::new(),
            calls: AtomicUsize::new(0),
            saves: AtomicUsize::new(0),
        }
    }

    pub fn with_authorization(self, authorization: Authorization) -> Self {
        self.set_authorization(authorization);
        self
    }

    /// Change the authorization later, as the person does in System Settings.
    pub fn set_authorization(&self, authorization: Authorization) {
        *self.authorization.lock().unwrap_or_else(|e| e.into_inner()) = authorization;
    }

    /// What `request_access` answers when the person was never asked.
    pub fn with_answer(mut self, answer: Authorization) -> Self {
        self.answer = answer;
        self
    }

    pub fn with_calendars(mut self, calendars: Vec<Calendar>) -> Self {
        self.calendars = calendars;
        self
    }

    /// Mark `ids` among its calendars as the reminder lists, an empty list too, as EventKit tells
    /// them apart.
    pub fn with_lists(mut self, ids: &[&str]) -> Self {
        self.lists = Some(ids.iter().map(|id| (*id).to_owned()).collect());
        self
    }

    /// Events whose `start` or `end` does not parse are never in a range.
    pub fn with_events(self, events: Vec<Event>) -> Self {
        self.data().events = events;
        self
    }

    pub fn with_reminders(self, reminders: Vec<Reminder>) -> Self {
        self.data().reminders = reminders;
        self
    }

    /// The account each calendar (by id) belongs to.
    pub fn with_accounts(mut self, accounts: &[(&str, &str)]) -> Self {
        let pairs = accounts
            .iter()
            .map(|(c, a)| ((*c).to_owned(), (*a).to_owned()));
        self.accounts = pairs.collect();
        self
    }

    /// Calendars (by id) that take no changes, as a subscribed one.
    pub fn with_read_only(mut self, calendars: &[&str]) -> Self {
        self.read_only = calendars.iter().map(|c| (*c).to_owned()).collect();
        self
    }

    /// The people besides the person an event (by id) is with.
    pub fn with_attendees(mut self, event: &str, people: &[&str]) -> Self {
        let people = people.iter().map(|p| (*p).to_owned()).collect();
        self.attendees.insert(event.to_owned(), people);
        self
    }

    /// How many `save` calls changed something.
    pub fn saves(&self) -> usize {
        self.saves.load(Ordering::SeqCst)
    }

    fn data(&self) -> MutexGuard<'_, Data> {
        self.data.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// How many `calendars`, `events` and `reminders` calls reached the data.
    pub fn calls(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }

    fn reach(&self, what: &str) -> Result<(), Error> {
        let authorization = self.authorization();
        if !authorization.can_read() {
            return Err(denied(what, authorization));
        }
        self.calls.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
}

impl Default for FakeCalendar {
    fn default() -> Self {
        Self::new()
    }
}

impl CalendarSource for FakeCalendar {
    fn authorization(&self) -> Authorization {
        *self.authorization.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn request_access(&self) -> Result<Authorization, Error> {
        let mut authorization = self.authorization.lock().unwrap_or_else(|e| e.into_inner());
        if *authorization == Authorization::NotDetermined {
            *authorization = self.answer;
        }
        Ok(*authorization)
    }

    fn calendars(&self) -> Result<Vec<Calendar>, Error> {
        self.reach("calendars")?;
        let mut calendars = self.calendars.clone();
        sort_calendars(&mut calendars);
        Ok(calendars)
    }

    fn events(&self, from: &str, to: &str) -> Result<Vec<Event>, Error> {
        let range = Range::parse(from, to)?;
        self.reach("events")?;
        let mut events: Vec<Event> = self
            .data()
            .events
            .iter()
            .filter(
                |event| match (parse_time(&event.start), parse_time(&event.end)) {
                    (Some(start), Some(end)) => range.holds(start, end),
                    _ => false,
                },
            )
            .cloned()
            .collect();
        sort_events(&mut events);
        Ok(events)
    }

    fn reminders(&self, status: Status) -> Result<Vec<Reminder>, Error> {
        self.reach("reminders")?;
        let mut reminders: Vec<Reminder> = self
            .data()
            .reminders
            .iter()
            .filter(|reminder| status.admits(reminder.completed.is_some()))
            .cloned()
            .collect();
        sort_reminders(&mut reminders);
        Ok(reminders)
    }

    fn lists(&self) -> Result<Vec<Calendar>, Error> {
        self.reach("reminder lists")?;
        let held: BTreeSet<String> = match &self.lists {
            Some(lists) => lists.clone(),
            None => self
                .data()
                .reminders
                .iter()
                .map(|r| r.list.clone())
                .collect(),
        };
        let mut lists = self.calendars.clone();
        lists.retain(|list| held.contains(&list.id));
        sort_calendars(&mut lists);
        Ok(lists)
    }

    fn writable(&self, calendar: &str) -> Result<Writable, Error> {
        if !self.calendars.iter().any(|c| c.id == calendar) {
            let none = format!("no calendar {calendar}");
            return Err(Error::new(ErrorCode::NotFound, none));
        }
        Ok(Writable {
            account: self.accounts.get(calendar).cloned(),
            writable: !self.read_only.contains(calendar),
        })
    }

    fn attendees(&self, event: &str) -> Result<Vec<String>, Error> {
        Ok(self.attendees.get(event).cloned().unwrap_or_default())
    }

    fn save(&self, changes: &[Change]) -> Result<Vec<Saved>, Error> {
        let authorization = self.authorization();
        if !authorization.can_read() {
            return Err(super::write::write_denied(authorization));
        }
        let mut data = self.data();
        let mut draft = data.clone();
        let mut saved = Vec::new();
        for change in changes {
            saved.push(save::apply(&mut draft, change, &self.read_only)?);
        }
        *data = draft;
        self.saves.fetch_add(1, Ordering::SeqCst);
        Ok(saved)
    }
}
