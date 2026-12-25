//! The text of a PDF, Word or Excel file as a command (#1499): `desk.documents.text` answers a
//! part of it (`from`, `chars`, counted in characters) with the pages, sheets and rows a reader
//! cites, through desk-sys `documents`. The core answers it on a thread of its own. It reads only
//! what its caller could read already: a grant of `fs:read` that covers the path, for the caller
//! and for whoever it calls for, asked of nobody, so it gives no app or agent a file it could not
//! open. The explorer answers Eris's file reads through it (`endue.explorer.read`).

use std::sync::Arc;

use desk_bridge::{
    CmdAnswerParams, CmdInvokedData, CommandFailure, CommandFailureCode, CommandInfo,
};
use desk_sys::documents::{self, MOST_CHARS};
use serde_json::{Map, Value, json};

use crate::handler::Core;
use crate::paths::normalize;

pub(crate) const TEXT: &str = "desk.documents.text";
const PROVIDER: &str = "desk.documents";

fn info() -> CommandInfo {
    let args = json!({ "type": "object", "properties": {
        "path": { "type": "string", "minLength": 1, "maxLength": 4096,
            "description": "The file: an absolute path or one under ~." },
        "from": { "type": "integer", "minimum": 0,
            "description": "The character the part starts at; 0 when absent." },
        "chars": { "type": "integer", "minimum": 1, "maximum": MOST_CHARS,
            "description": "How many characters the part holds; 20000 when absent." } },
        "required": ["path"], "additionalProperties": false });
    CommandInfo {
        id: TEXT.to_owned(),
        title: "Documents: a PDF, Word or Excel file's text".to_owned(),
        description: Some(
            "The text of a pdf, docx or xlsx file, a part at a time: a PDF's pages under \
             \"--- page N ---\", each sheet under \"# <name> (<range>)\" with its rows by number \
             under the column letters, a Word document's headings, lists and tables. Answers the \
             part, where it starts, the whole length and whether more follows. Reads only what \
             the caller may already read."
                .to_owned(),
        ),
        keywords: Some(
            ["pdf", "docx", "xlsx", "word", "excel", "document", "text"]
                .map(str::to_owned)
                .to_vec(),
        ),
        args_schema: args.as_object().cloned(),
        when: None,
        provider: PROVIDER.to_owned(),
        undo: None,
        result_schema: None,
        agent: None,
        read_only: Some(true),
        irreversible: None,
        risk: None,
    }
}

impl Core {
    /// Register `desk.documents.text` (`start_connectors`).
    pub(crate) fn start_documents(&self) {
        let _ = self.register_info(info());
    }

    /// Answer `desk.documents.text` on a thread of its own. False for any other command.
    pub(crate) fn invoke_documents(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if provider != PROVIDER || data.id != TEXT {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let data = data.clone();
        std::thread::spawn(move || answer(&core, &data));
        true
    }

    /// The part `args` asks for, when `readers` may all read its path.
    fn document_text(&self, readers: &[&str], args: &Map<String, Value>) -> Result<Value, String> {
        let asked = args.get("path").and_then(Value::as_str).unwrap_or_default();
        let path = normalize(asked).ok_or_else(|| format!("not a rooted path: {asked}"))?;
        if let Some(reader) = readers.iter().find(|reader| !self.may_read(reader, &path)) {
            return Err(format!("{reader} may not read {path}"));
        }
        let real = self.resolve(&path).map_err(|e| e.message)?;
        let count = |key: &str| {
            let n = args.get(key).and_then(Value::as_u64).unwrap_or(0);
            usize::try_from(n).unwrap_or(usize::MAX)
        };
        let part = documents::text(&real, count("from"), count("chars")).map_err(|e| e.message)?;
        Ok(
            json!({ "path": path, "kind": part.kind.name(), "text": part.text, "from": part.from,
            "total": part.total, "more": part.more }),
        )
    }
}

/// Read and answer one invocation, as its provider would.
fn answer(core: &Arc<Core>, data: &CmdInvokedData) {
    let args = data.args.clone().unwrap_or_default();
    let mut readers = vec![data.caller.as_str()];
    if let Some(other) = data.on_behalf_of.as_deref().filter(|o| *o != data.caller) {
        readers.push(other);
    }
    let (result, error) = match core.document_text(&readers, &args) {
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
