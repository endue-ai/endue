//! The person at the desk of these tests, who answers what they are asked as the test says.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use desk_bridge::Permission;
use desk_core::Prompter;
use serde_json::Value;

use super::ERIS;

/// The person: what they were asked, and what they say to each in order; yes past the end.
#[derive(Clone, Default)]
pub struct Person {
    asked: Arc<Mutex<Vec<(Permission, String)>>>,
    answers: Arc<Mutex<VecDeque<bool>>>,
}

impl Person {
    /// What they were asked so far, each scope with its reason; the next call starts anew.
    pub fn asked(&self) -> Vec<(Value, String)> {
        let asked = std::mem::take(&mut *self.asked.lock().unwrap());
        let scope = |scope| serde_json::to_value(scope).unwrap();
        asked.into_iter().map(|(p, why)| (scope(p), why)).collect()
    }

    pub fn will_say(&self, answers: &[bool]) {
        self.answers.lock().unwrap().extend(answers);
    }
}

impl Prompter for Person {
    fn ask(&self, caller: &str, permission: &Permission, reason: &str) -> bool {
        assert_eq!(caller, ERIS, "only Eris asks here");
        let asked = (permission.clone(), reason.to_owned());
        self.asked.lock().unwrap().push(asked);
        self.answers.lock().unwrap().pop_front().unwrap_or(true)
    }
}
