//! Eris on a computer with Chrome in front and Slack behind it, for the tests of where her acts led: the
//! test answers the computer app's commands and says what the apps show from then on.

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use desk_computer::fake::{Call, FakeComputer};
use desk_computer::front::Front;
use desk_computer::{Error, ErrorCode};
use desk_core::{CHECK_COMMAND, Core, Delivery};
use serde_json::{Value, json};

use super::closing_desk::{Turn, core_with, play};
use super::common::Echo;
use super::fan_brain::{Calls, Fan, fan_out};
use super::page_desk::{CHROMES, SLACKS, computer};
use super::support::*;

pub const NEWS: &str = "https://news.example/today?from=mail";
pub const KORAIL: &str = "https://www.korail.com/";
/// The commands of the computer app that lead somewhere, and one that does not.
pub const COMMANDS: [&str; 4] = ["open", "switch", "do", "look"];
/// What the tools that lead somewhere say of it.
pub const SAYS_SO: &str = "there is no need to read them back";
/// The longest that a page is waited for.
pub const MOST: Duration = Duration::from_millis(2500);

pub type Shown = Result<Front, Error>;

/// A window with `title` and, in a browser that tells it, the `address` of its page.
pub fn shows(title: &str, address: &str) -> Shown {
    let told = |text: &str| (!text.is_empty()).then(|| text.to_owned());
    Ok(Front {
        title: told(title),
        url: told(address),
        ..Front::default()
    })
}

pub fn news() -> Shown {
    shows("뉴스", NEWS)
}

pub fn korail() -> Shown {
    shows("레츠코레일", KORAIL)
}

pub fn new_tab() -> Shown {
    shows("새 탭", "chrome://newtab/")
}

pub fn no_answer() -> Shown {
    Err(Error::new(ErrorCode::Timeout, "it did not answer"))
}

pub fn open(what: &str, name: &str) -> (&'static str, Value) {
    ("endue_computer_open", json!({ what: name }))
}

pub fn does(verb: &str, about: &str) -> (&'static str, Value) {
    let mut args = json!({ "verb": verb });
    if !about.is_empty() {
        args["about"] = json!(about);
    }
    ("endue_computer_do", args)
}

pub fn switch() -> (&'static str, Value) {
    ("endue_computer_switch", json!({ "app": "Slack" }))
}

pub fn look() -> (&'static str, Value) {
    ("endue_computer_look", json!({}))
}

/// What a command of the computer app answers once it reached the app `pid`.
pub fn reached(pid: i32) -> Value {
    json!({ "summary": "done", "outcome": "changed", "app": { "name": "App", "pid": pid } })
}

/// Eris on a computer with Chrome in front, on the news, and Slack behind it.
pub struct Eris {
    pub desk: (Arc<Core>, Receiver<Delivery>),
    pub brain: Arc<Fan>,
    pub fake: Arc<FakeComputer>,
    _echo: Echo,
}

impl Eris {
    pub fn on(tag: &str, script: Vec<Calls>) -> Self {
        let fake = computer(CHROMES, SLACKS)
            .with_front(CHROMES, news())
            .with_front(SLACKS, shows("general", ""));
        Self::with(tag, script, fake)
    }

    pub fn with(tag: &str, script: Vec<Calls>, fake: FakeComputer) -> Self {
        let echo = Echo::start();
        let (brain, fake) = (fan_out(&echo, script), Arc::new(fake));
        let given = Arc::clone(&fake);
        let tune = |core: Core| core.with_computer(given);
        let desk = core_with(brain.clone(), &home(tag), &COMMANDS, tune);
        Self {
            desk,
            brain,
            fake,
            _echo: echo,
        }
    }

    /// Say the line; each command of the computer app is answered by `act`.
    pub fn plays(&self, act: &dyn Fn(&str) -> Result<Value, &'static str>) -> Turn {
        play(&self.desk, &|id, args| match id {
            CHECK_COMMAND => Ok(checked(args)),
            _ => act(id),
        })
    }

    /// What she read once her act reached the app `pid`, which shows `fronts` from then on.
    pub fn led(&self, pid: i32, fronts: Vec<Shown>) -> Value {
        self.plays(&|_| {
            self.fake.comes_to(pid, fronts.clone());
            Ok(reached(pid))
        });
        self.read(0)
    }

    /// What she read with the result of call `at`, the first being 0.
    pub fn read(&self, at: usize) -> Value {
        self.brain.results.lock().unwrap()[at].1.clone()
    }

    /// The apps whose windows were read since the first `calls` calls of the computer.
    pub fn read_since(&self, calls: usize) -> Vec<i32> {
        let since = self.fake.calls().into_iter().skip(calls);
        let read = since.filter_map(|call| match call {
            Call::Front(pid) => Some(pid),
            _ => None,
        });
        read.collect()
    }

    pub fn set(&self, key: &str, value: Value) {
        let params = json!({ "key": key, "value": value });
        call(&self.desk.0, "desk", "settings.set", params).unwrap();
    }
}
