//! Changes of the folder's files, for the tests that make them: a desk that may, the calls, a file
//! as it is, the person's undo and what the core tells of the files.

use std::fs;
use std::sync::mpsc::Receiver;

use desk_core::Delivery;
use serde_json::{Value, json};

use super::super::support::*;
use super::{APP, Desk, desk};

pub const EDIT: &str = "desk_work_edit";
pub const WRITE: &str = "desk_work_write";
pub const PATCH: &str = "desk_work_patch";
pub const READ: &str = "desk_work_read";

/// A desk whose conversation may change `~/Project/app`.
pub fn editing(tag: &str) -> Desk {
    let desk = desk(tag);
    desk.give(APP, "edit");
    desk
}

pub fn edit(path: &str, old: &str, new: &str) -> Value {
    json!({ "path": path, "edits": [{ "old": old, "new": new }] })
}

impl Desk {
    pub fn file(&self, path: &str) -> Option<String> {
        fs::read_to_string(self.app().join(path)).ok()
    }

    /// `brain.undo`, as the person says "undo".
    pub fn undo(&self, redo: bool) -> Value {
        let params = if redo {
            json!({ "redo": true })
        } else {
            json!({})
        };
        call(&self.core, "desk", "brain.undo", params).unwrap()
    }
}

/// The files the next `work.files` names.
pub fn changed(events: &Receiver<Delivery>) -> Value {
    wait_for(events, "work.files").data()["files"].clone()
}
