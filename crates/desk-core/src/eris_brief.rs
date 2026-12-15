//! Eris's brief (#1500): `desk.eris.brief` writes what she gathered (a title and lines) as a
//! Markdown file in the person's documents folder. Every line names at least one source by the
//! ref a read of the same task gave (`eris_sources.rs`); a line with none, or with a ref no read
//! gave, is refused with the reason and nothing is written, so she fixes it first. The sources are
//! listed at the end under the desk's own labels, each line points to its own, and a conflict
//! left in is marked as one. The answer gives her the lines and sources back for her check before
//! she says the task is done (ADR 0671). The core answers it and `desk.eris.reconcile`.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{
    CmdAnswerParams, CmdInvokedData, CommandFailure, CommandFailureCode, CommandInfo,
};
use serde_json::{Map, Value, json};

use crate::approvals::current_task;
use crate::eris_reconcile::{RECONCILE, reconcile};
use crate::handler::Core;
use crate::language::Language;

pub(crate) const BRIEF: &str = "desk.eris.brief";
pub(crate) const PROVIDER: &str = "desk.briefs";
/// The most lines and sources a line names.
const LINES: u64 = 80;
const SOURCES: u64 = 8;
/// The longest file name the title gives, in characters.
const NAME: usize = 80;
/// How she cites, said when a brief is refused.
const HOW: &str = "Give each line the cite.ref of an answer of this task, with #<place> for a \
    page, sheet cell or heading of a file (file:~/Documents/q4.xlsx#Sheet1!D4); read again what \
    you have no ref for.";

pub(crate) fn keywords(words: &[&str]) -> Vec<String> {
    words.iter().map(|w| (*w).to_owned()).collect()
}

fn info() -> CommandInfo {
    let line = json!({ "type": "object", "properties": {
            "text": { "type": "string", "minLength": 1, "maxLength": 1000 },
            "sources": { "type": "array", "maxItems": SOURCES,
                "items": { "type": "string", "minLength": 1, "maxLength": 500 } },
            "conflict": { "type": "boolean" } },
        "required": ["text", "sources"], "additionalProperties": false });
    let args = json!({ "type": "object", "properties": {
            "title": { "type": "string", "minLength": 1, "maxLength": 120 },
            "lines": { "type": "array", "minItems": 1, "maxItems": LINES, "items": line } },
        "required": ["title", "lines"], "additionalProperties": false });
    CommandInfo {
        id: BRIEF.to_owned(),
        title: "Eris: write a brief with its sources".to_owned(),
        description: Some(
            "Write a brief from what this task read as a Markdown file in the person's Documents \
             folder: a title and lines, each line naming its sources by the cite.ref of the \
             answers it came from (with #<place> for a page, sheet cell or heading of a file). A \
             line with no source, or with a ref no read of this task gave, is refused and nothing \
             is written. Mark a line whose sources disagree conflict: true, with each value and \
             its source; never pick one for the person. Answers the file's path, its lines and \
             sources; check the task against them before you say it is done."
                .to_owned(),
        ),
        keywords: Some(keywords(&[
            "brief",
            "briefing",
            "report",
            "prepare",
            "write up",
            "summary",
            "브리핑",
            "보고서",
            "정리",
            "준비",
            "자료",
            "요약",
            "ブリーフィング",
            "報告",
            "まとめ",
            "简报",
            "报告",
            "总结",
            "synthèse",
            "rapport",
            "Bericht",
            "Zusammenfassung",
        ])),
        args_schema: args.as_object().cloned(),
        when: None,
        provider: PROVIDER.to_owned(),
        undo: None,
        result_schema: None,
        agent: Some(true),
        read_only: None,
        irreversible: None,
        risk: None,
    }
}

/// Whether `info` is the core's brief or reconcile, which Eris runs without a scope prompt: one
/// only reads, the other writes a new file of her task's reads and never replaces one.
pub(crate) fn is_brief_command(info: &CommandInfo) -> bool {
    info.provider == PROVIDER && (info.id == BRIEF || info.id == RECONCILE)
}

impl Core {
    /// Register `desk.eris.brief` and `desk.eris.reconcile` (`start_connectors`).
    pub(crate) fn start_briefs(&self) {
        let _ = self.register_info(info());
        let _ = self.register_info(crate::eris_reconcile::info());
    }

    /// Answer the brief or reconcile on a thread of its own, for the desk's turn the call is
    /// part of. False for any other command.
    pub(crate) fn invoke_briefs(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if provider != PROVIDER || (data.id != BRIEF && data.id != RECONCILE) {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let (data, turn) = (data.clone(), current_task());
        std::thread::spawn(move || answer(&core, &data, turn.as_deref()));
        true
    }

    /// Write the brief `args` asks for, when every line's sources are refs turn `turn` read.
    fn write_brief(&self, turn: Option<&str>, args: &Map<String, Value>) -> Result<Value, String> {
        let title = one_line(
            args.get("title")
                .and_then(Value::as_str)
                .unwrap_or_default(),
        );
        let given = args
            .get("lines")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut problems = Vec::new();
        let mut sources: Vec<(String, String)> = Vec::new();
        let mut lines = Vec::new();
        for (at, line) in given.iter().enumerate() {
            let n = at + 1;
            let refs: Vec<&str> = line["sources"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|r| !r.is_empty())
                .collect();
            if refs.is_empty() {
                problems.push(format!("line {n} names no source"));
            }
            let mut numbers = Vec::new();
            for reference in refs {
                let Some(label) = turn.and_then(|turn| self.cited(turn, reference)) else {
                    problems.push(format!(
                        "line {n} names {reference}, which no read of this task gave"
                    ));
                    continue;
                };
                let number = match sources.iter().position(|(r, _)| r == reference) {
                    Some(at) => at + 1,
                    None => {
                        sources.push((reference.to_owned(), label));
                        sources.len()
                    }
                };
                if !numbers.contains(&number) {
                    numbers.push(number);
                }
            }
            let text = one_line(line["text"].as_str().unwrap_or_default());
            let conflict = line["conflict"].as_bool() == Some(true);
            lines.push(json!({ "n": n, "text": text, "sources": numbers, "conflict": conflict }));
        }
        if title.is_empty() || lines.iter().any(|l| l["text"] == "") {
            problems.insert(0, "the title and every line need words".to_owned());
        }
        if !problems.is_empty() {
            problems.truncate(10);
            return Err(format!(
                "Nothing was written: {}. {HOW}",
                problems.join("; ")
            ));
        }
        let words = Words::of(self.eris_language().unwrap_or_default());
        let markdown = render(&title, &lines, &sources, &words);
        let path = write_new(&self.home().join("Documents"), &title, &markdown)
            .map_err(|e| format!("the brief could not be written: {e}"))?;
        let path = crate::core_init::bridge_path(&path, self.home());
        let conflicts = lines.iter().filter(|l| l["conflict"] == true).count();
        let sources: Vec<Value> = (sources.iter().enumerate())
            .map(|(at, (r, label))| json!({ "n": at + 1, "label": label, "ref": r }))
            .collect();
        let say = "Written. Before you say the task is done, check each part of the request \
            against these lines, giving a line's number and sources as evidence; name each \
            conflict to the person as undecided.";
        Ok(
            json!({ "path": path, "title": title, "lines": lines, "sources": sources,
            "conflicts": conflicts, "say": say }),
        )
    }
}

/// Run one invocation and answer it, as its provider would.
fn answer(core: &Arc<Core>, data: &CmdInvokedData, turn: Option<&str>) {
    let args = data.args.clone().unwrap_or_default();
    let done = if data.id == RECONCILE {
        Ok(reconcile(&args, |r| {
            turn.and_then(|turn| core.cited(turn, r))
        }))
    } else {
        core.write_brief(turn, &args)
    };
    let (result, error) = match done {
        Ok(result) => (Some(result), None),
        Err(message) => (
            None,
            Some(CommandFailure {
                code: CommandFailureCode::Failed,
                message,
            }),
        ),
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

/// The two words the desk writes into a brief, in the person's language.
struct Words {
    sources: &'static str,
    conflict: &'static str,
}

impl Words {
    fn of(language: Language) -> Self {
        let (sources, conflict) = match language {
            Language::En => ("Sources", "Conflict"),
            Language::Ko => ("출처", "서로 다름"),
            Language::Ja => ("出典", "食い違い"),
            Language::Zh => ("来源", "不一致"),
            Language::Fr => ("Sources", "Divergence"),
            Language::De => ("Quellen", "Widerspruch"),
        };
        Self { sources, conflict }
    }
}

/// The brief in Markdown: the title, a list of lines each with its sources' numbers, the sources.
fn render(title: &str, lines: &[Value], sources: &[(String, String)], words: &Words) -> String {
    let mut out = format!("# {title}\n\n");
    for line in lines {
        let marks: String = (line["sources"].as_array().into_iter().flatten())
            .map(|n| format!("[{n}]"))
            .collect();
        let text = line["text"].as_str().unwrap_or_default();
        let flag = if line["conflict"] == true {
            format!("⚠ {}: ", words.conflict)
        } else {
            String::new()
        };
        out.push_str(&format!("- {flag}{text} {marks}\n"));
    }
    out.push_str(&format!("\n## {}\n\n", words.sources));
    for (at, (reference, label)) in sources.iter().enumerate() {
        out.push_str(&format!("{}. {label} (`{reference}`)\n", at + 1));
    }
    out
}

/// Words on one line: line breaks and runs of spaces as one space.
fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// A new file in `folder` named after `title`, never one that is there already: "<title>.md",
/// then "<title> 2.md" and on.
fn write_new(folder: &Path, title: &str, text: &str) -> std::io::Result<PathBuf> {
    std::fs::create_dir_all(folder)?;
    let bare: String = title
        .chars()
        .map(|c| {
            if c.is_control() || "/\\:*?\"<>|".contains(c) {
                ' '
            } else {
                c
            }
        })
        .take(NAME)
        .collect();
    let name = one_line(bare.trim_start_matches('.'));
    let name = if name.is_empty() {
        "Brief".to_owned()
    } else {
        name
    };
    for n in 1..=99 {
        let file = if n == 1 {
            format!("{name}.md")
        } else {
            format!("{name} {n}.md")
        };
        let path = folder.join(file);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut opened) => {
                opened.write_all(text.as_bytes())?;
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e),
        }
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        format!("{name}.md and 98 more"),
    ))
}
