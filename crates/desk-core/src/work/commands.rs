//! The commands on a conversation's folder (ADR 0892), as the core registers and Eris reads them.
//! The core provides them as `desk.work`; nobody but Eris runs one.

mod programs;

use std::borrow::Cow;

use desk_bridge::CommandInfo;
use serde_json::{Value, json};

use crate::core_tools::tool_name;
use crate::handler::Core;

/// The core as their provider.
pub(crate) const PROVIDER: &str = "desk.work";
pub(crate) const OPEN: &str = "desk.work.open";
pub(crate) const READ: &str = "desk.work.read";
pub(crate) const SEARCH: &str = "desk.work.search";
pub(crate) const FIND: &str = "desk.work.find";
pub(crate) const EDIT: &str = "desk.work.edit";
pub(crate) const WRITE: &str = "desk.work.write";
pub(crate) const PATCH: &str = "desk.work.patch";
pub(crate) const RUN: &str = "desk.work.run";
pub(crate) const OUTPUT: &str = "desk.work.output";
pub(crate) const SEND: &str = "desk.work.send";
pub(crate) const STOP: &str = "desk.work.stop";
/// The most seconds a call waits for a program: a command's answer is waited for five minutes.
pub(super) const WAITS: usize = 280;
/// Those that change the folder: not offered while the person lets her only read.
pub(super) const NEEDS_EDIT: [&str; 3] = [EDIT, WRITE, PATCH];
/// Those on programs, which run all the same where they are confined, and change nothing in it.
pub(super) const PROGRAMS: [&str; 4] = [RUN, OUTPUT, SEND, STOP];

/// The words, in the desk's languages, by which a line about files or code finds `OPEN`.
const WORDS: [&str; 40] = [
    "folder",
    "project",
    "repository",
    "repo",
    "code",
    "source",
    "file",
    "bug",
    "build",
    "test",
    "refactor",
    "implement",
    "폴더",
    "프로젝트",
    "저장소",
    "레포",
    "코드",
    "소스",
    "파일",
    "버그",
    "빌드",
    "테스트",
    "고쳐",
    "구현",
    "フォルダー",
    "プロジェクト",
    "リポジトリ",
    "コード",
    "ファイル",
    "文件夹",
    "项目",
    "仓库",
    "代码",
    "dossier",
    "projet",
    "dépôt",
    "Ordner",
    "Projekt",
    "Repository",
    "Quellcode",
];

/// The command `id` by the name a brain has for it, for what she is told of it.
pub(super) fn tool(id: &str) -> String {
    tool_name(id).unwrap_or_else(|| id.to_owned())
}

/// Whether `info` is a command on a folder, which Eris runs without a scope prompt: the folder's own
/// permission is what is asked for.
pub(crate) fn is_work_command(info: &CommandInfo) -> bool {
    info.provider == PROVIDER
}

/// Whether a call of `name` runs a command on a folder.
pub(crate) fn is_work_tool(name: &str) -> bool {
    name.starts_with("desk_work_") || name.starts_with("desk.work.")
}

/// What the commands' infos differ in.
struct Command {
    id: &'static str,
    title: &'static str,
    description: Cow<'static, str>,
    properties: Value,
    required: &'static [&'static str],
    read_only: bool,
}

impl Command {
    fn info(self) -> CommandInfo {
        let args = json!({
            "type": "object",
            "properties": self.properties,
            "required": self.required,
            "additionalProperties": false
        });
        let open = self.id == OPEN;
        CommandInfo {
            id: self.id.to_owned(),
            title: self.title.to_owned(),
            description: Some(self.description.into_owned()),
            keywords: open.then(|| WORDS.map(str::to_owned).to_vec()),
            args_schema: args.as_object().cloned(),
            when: None,
            provider: PROVIDER.to_owned(),
            undo: None,
            result_schema: None,
            agent: Some(true),
            read_only: self.read_only.then_some(true),
            irreversible: None,
            risk: None,
        }
    }
}

/// A path in the folder.
fn path(what: &str) -> Value {
    json!({ "type": "string", "maxLength": 4096, "description": what })
}

fn from(what: &str) -> Value {
    json!({ "type": "integer", "minimum": 1, "description": what })
}

fn looking() -> [Command; 4] {
    [
        Command {
            id: OPEN,
            title: "Work folder: open a folder",
            description: "Ask the person for the one folder this conversation works in: a \
                project, a repository, any folder of files. With access read you read and search \
                it; with edit you also change its files and run programs in it. The person \
                answers once, then the other desk_work tools work there without a question per \
                file. Call it when a request is about files or code in a folder you do not have \
                yet, or needs edit where you have read."
                .into(),
            properties: json!({
                "folder": path("Absolute, or from ~: ~/Project/desk."),
                "access": { "type": "string", "enum": ["read", "edit"],
                    "description": "read (the default) to look, edit to change files or run programs." },
                "why": { "type": "string", "maxLength": 280,
                    "description": "One line for the person: what you will do there, in their language." }
            }),
            required: &["folder"],
            read_only: false,
        },
        Command {
            id: READ,
            title: "Work folder: read a file",
            description: "Read a file of the folder with its line numbers, or list a folder's \
                names. One answer holds at most 2,000 lines or about 40 KB: read on with from. A \
                PNG, JPEG or WebP file is shown as a picture. Read what you need side by side, \
                in one answer."
                .into(),
            properties: json!({
                "path": path("From the folder, absolute or from ~; . is the folder itself."),
                "from": from("The first line, or the first name of a list, counted from 1."),
                "lines": { "type": "integer", "minimum": 1, "maximum": 2000,
                    "description": "How many at most." }
            }),
            required: &["path"],
            read_only: true,
        },
        Command {
            id: SEARCH,
            title: "Work folder: search in files",
            description: "Search inside the folder's files by a regular expression: each file's \
                matching lines with their numbers. What .gitignore leaves out is left out, and \
                files that hold secrets are. Faster and surer than running grep."
                .into(),
            properties: json!({
                "pattern": { "type": "string", "minLength": 1, "maxLength": 2000,
                    "description": "A regular expression, matched line by line, case-sensitive." },
                "path": path("Search only in this folder or file."),
                "glob": { "type": "string", "maxLength": 500,
                    "description": "Only files by this name pattern: *.ts, src/**/*.rs." },
                "ignoreCase": { "type": "boolean" },
                "around": { "type": "integer", "minimum": 0, "maximum": 10,
                    "description": "Lines shown before and after each match." },
                "filesOnly": { "type": "boolean",
                    "description": "Only the files' names and how many lines match in each." },
                "limit": { "type": "integer", "minimum": 1, "maximum": 1000,
                    "description": "The most matches; 100 without it." },
                "from": from("The first match to show, to go on after an earlier search.")
            }),
            required: &["pattern"],
            read_only: true,
        },
        Command {
            id: FIND,
            title: "Work folder: find files",
            description: "Find files and folders of the folder by a name pattern: *.rs at any \
                depth, src/**/mod.rs as a path. What .gitignore leaves out is left out."
                .into(),
            properties: json!({
                "glob": { "type": "string", "minLength": 1, "maxLength": 500 },
                "path": path("Look only in this folder."),
                "limit": { "type": "integer", "minimum": 1, "maximum": 1000,
                    "description": "The most names; 200 without it." }
            }),
            required: &["glob"],
            read_only: true,
        },
    ]
}

fn changing() -> [Command; 3] {
    [
        Command {
            id: EDIT,
            title: "Work folder: change a file",
            description: "Change text in one file of the folder. Each edit puts new in the place \
                of old: a piece of the file copied exactly, without the line numbers a read shows \
                and long enough to be there once. All edits of a call are made, or none. Read the \
                place first. The person can undo it, so do not ask before. Several files at once: \
                patch. A new file: write."
                .into(),
            properties: json!({
                "path": path("The file, from the folder."),
                "edits": {
                    "type": "array", "minItems": 1, "maxItems": 100,
                    "description": "Made in order, each on what the ones before it leave.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "old": { "type": "string", "minLength": 1 },
                            "new": { "type": "string", "description": "Empty to take old out." },
                            "all": { "type": "boolean",
                                "description": "Every place old is in, not the only one." }
                        },
                        "required": ["old", "new"],
                        "additionalProperties": false
                    }
                }
            }),
            required: &["path", "edits"],
            read_only: false,
        },
        Command {
            id: WRITE,
            title: "Work folder: write a file",
            description: "Write a whole file of the folder: a new one, with the folders to it, or \
                one you have read to its end since it last changed. To change part of a file, edit \
                it."
            .into(),
            properties: json!({
                "path": path("The file, from the folder."),
                "content": { "type": "string", "description": "All of it." }
            }),
            required: &["path", "content"],
            read_only: false,
        },
        Command {
            id: PATCH,
            title: "Work folder: change files",
            description:
                "Change, add, move and delete files of the folder in one go, all or none. \
                The patch:\n*** Begin Patch\n*** Update File: src/a.rs\n@@ fn main() {\n line \
                that stays\n-line that goes\n+line that comes\n*** Add File: docs/b.md\n+its \
                first line\n*** Delete File: c.txt\n*** End Patch\nKeep about three lines around \
                each change, with a space before them. @@ names the function or heading above when \
                those lines are not enough to find the place; there are no line numbers. *** Move \
                to: new/path under an Update File line moves it."
                    .into(),
            properties: json!({
                "patch": { "type": "string", "minLength": 1 }
            }),
            required: &["patch"],
            read_only: false,
        },
    ]
}

/// Every command on a folder, on a computer that keeps programs to it (`confined`) or not.
pub(super) fn every(confined: bool) -> Vec<CommandInfo> {
    let commands = looking().into_iter().chain(changing());
    commands
        .chain(programs::running(confined))
        .map(Command::info)
        .collect()
}

impl Core {
    /// Register the commands on a folder (`start_connectors`).
    pub(crate) fn start_work(&self) {
        for info in every(self.confines_work()) {
            let _ = self.register_info(info);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Some servers refuse a whole request when one tool of it says more than 1,024 characters.
    #[test]
    fn what_a_command_says_of_itself_fits_every_server() {
        for info in [true, false].into_iter().flat_map(every) {
            let long = info.description.map_or(0, |text| text.chars().count());
            assert!((1..=1_000).contains(&long), "{}: {long}", info.id);
        }
    }
}
