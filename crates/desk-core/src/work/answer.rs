//! Running a command on a conversation's folder and answering it, on a thread of its own: words for
//! Eris, a picture, or why not, and a few characters that say what came of it on the turn's card.

use std::sync::Arc;

use desk_bridge::{CmdAnswerParams, CmdInvokedData, CommandFailure, CommandFailureCode, ErrorCode};
use serde_json::{Map, Value};

use super::ERIS;
use super::commands::{
    EDIT, FIND, OPEN, OUTPUT, PATCH, PROVIDER, READ, RUN, SEARCH, SEND, STOP, WRITE,
};
use super::kept::is_answer;
use super::turn::needs;
use crate::approvals::{current_task, in_task};
use crate::handler::{Core, error};

/// The most characters a card shows of what came of a call.
const GIST: usize = 40;

/// What a call answers.
pub(super) struct Done {
    pub(super) result: Value,
    pub(super) gist: Option<String>,
}

impl Done {
    pub(super) fn said(text: String, gist: impl Into<String>) -> Self {
        Self {
            result: Value::String(text),
            gist: Some(gist.into()),
        }
    }
}

/// The arguments of a call, already checked against its schema.
pub(super) struct Args<'a>(&'a Map<String, Value>);

impl<'a> Args<'a> {
    pub(super) fn text(&self, name: &str) -> Option<&'a str> {
        self.0.get(name).and_then(Value::as_str)
    }

    /// A path, or the folder itself when none was given.
    pub(super) fn path(&self) -> &'a str {
        self.text("path").unwrap_or(".")
    }

    pub(super) fn number(&self, name: &str) -> Option<usize> {
        let number = self.0.get(name).and_then(Value::as_u64)?;
        Some(usize::try_from(number).unwrap_or(usize::MAX))
    }

    pub(super) fn list(&self, name: &str) -> &'a [Value] {
        let list = self.0.get(name).and_then(Value::as_array);
        list.map(Vec::as_slice).unwrap_or_default()
    }

    pub(super) fn object(&self, name: &str) -> Option<&'a Map<String, Value>> {
        self.0.get(name).and_then(Value::as_object)
    }

    pub(super) fn is(&self, name: &str) -> bool {
        self.0.get(name) == Some(&Value::Bool(true))
    }
}

impl Core {
    /// Answer a command on a folder. False for any other command.
    pub(crate) fn invoke_work(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if provider != PROVIDER {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let (data, turn) = (data.clone(), current_task());
        std::thread::spawn(move || match &turn {
            // What it asks the person belongs to the turn that asks.
            Some(turn) => in_task(turn, || reply(&core, &data, Some(turn))).0,
            None => reply(&core, &data, None),
        });
        true
    }

    fn work_done(&self, data: &CmdInvokedData, turn: Option<&str>) -> Result<Done, String> {
        if data.caller != ERIS {
            return Err("only Eris works in a conversation's folder".to_owned());
        }
        let none = Map::new();
        let args = Args(data.args.as_ref().unwrap_or(&none));
        let id = data.id.as_str();
        if id == OPEN {
            return self.open_folder(turn, &args);
        }
        if id == OUTPUT && args.text("id").is_some_and(is_answer) {
            return self.read_on(turn, &args);
        }
        let bench = &self.bench(turn, needs(id))?;
        match id {
            READ => self.read_in(bench, &args),
            SEARCH => self.search_in(bench, &args),
            FIND => self.find_in(bench, &args),
            EDIT => self.edit_in(bench, &args),
            WRITE => self.write_in(bench, &args),
            PATCH => self.patch_in(bench, &args),
            RUN => self.run_in(bench, &args),
            OUTPUT => self.output_in(bench, &args),
            SEND => self.send_in(bench, &args),
            STOP => self.stop_in(bench, &args),
            _ => Err(format!("endue has no command {id}")),
        }
    }
}

fn reply(core: &Arc<Core>, data: &CmdInvokedData, turn: Option<&str>) {
    let done = core.work_done(data, turn);
    // The card of an approval it ran under hears that it is over.
    core.report_approved(&match &done {
        Ok(_) => Ok(Value::Null),
        Err(why) => Err(error(ErrorCode::Internal, why.clone())),
    });
    let (result, error, gist) = match done {
        Ok(Done { result, gist }) => (Some(result), None, gist),
        Err(message) => {
            let code = CommandFailureCode::Failed;
            (None, Some(CommandFailure { code, message }), None)
        }
    };
    let params = CmdAnswerParams {
        invocation_id: data.invocation_id.clone(),
        result,
        error,
        focus: None,
        gist: gist.map(|gist| short(&gist)),
    };
    // Cancelled meanwhile: nobody waits for the answer.
    let _ = core.cmd_answer(PROVIDER, params);
}

/// `text` on one line within a card's few characters: of a long path its end.
fn short(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let long = line.chars().count();
    if long <= GIST {
        return line;
    }
    let end: String = line.chars().skip(long - (GIST - 1)).collect();
    format!("…{end}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_gist_is_one_short_line_and_keeps_a_paths_end() {
        assert_eq!(short("src/lib.rs"), "src/lib.rs");
        assert_eq!(short(" a\n b "), "a b");
        let long = short("crates/desk-core/src/conversation/한글 이름의 파일.rs");
        assert_eq!(long.chars().count(), GIST);
        assert!(long.starts_with('…') && long.ends_with("파일.rs"), "{long}");
    }
}
