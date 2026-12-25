//! What a change of files came to (`change`): a line a file for her, a few characters for the turn's
//! card and `work.files` for the runtime.

use desk_bridge::{
    BridgeEvent, WorkFileChange, WorkFileChangeKind as Fate, WorkFilesData, WorkFilesEvent,
};
use desk_work::Text;

use super::change::Plan;
use super::folder::RUNTIME;
use crate::approval_preview::changed;
use crate::handler::Core;

/// The most files one `work.files` names, and a card.
const TOLD: usize = 200;
const NAMED: usize = 3;

/// What became of each file.
pub(super) struct Report {
    pub(super) files: Vec<WorkFileChange>,
    /// The lines of each that its changes reach now.
    lines: Vec<Option<(usize, usize)>>,
}

impl Report {
    pub(super) fn of(plan: &Plan) -> Self {
        let mut report = Self {
            files: Vec::new(),
            lines: Vec::new(),
        };
        let text = |bytes: &Option<Vec<u8>>| match bytes {
            Some(bytes) => Text::of(bytes).map(|text| text.text),
            None => Some(String::new()),
        };
        for (at, file) in plan.files.iter().enumerate() {
            let from = (plan.moved.iter()).find(|(_, to)| *to == at && file.was.is_none());
            let from = from.map(|(from, _)| &plan.files[*from]);
            let moved_away = plan.moved.iter().any(|(from, _)| *from == at) && file.will.is_none();
            if moved_away || (from.is_none() && file.was == file.will) {
                continue;
            }
            let was = from.map_or(&file.was, |from| &from.was);
            let change = match (from, &file.was, &file.will) {
                (Some(_), ..) => Fate::Moved,
                (None, None, _) => Fate::Added,
                (None, _, None) => Fate::Deleted,
                _ => Fate::Changed,
            };
            let count = text(was).zip(text(&file.will));
            let count = count.map(|(was, will)| changed(&was, &will));
            let shown = file.place.shown.clone();
            report.files.push(WorkFileChange {
                path: from.map_or(shown.clone(), |from| from.place.shown.clone()),
                change,
                to: from.map(|_| shown),
                added: count.map(|count| count.added),
                removed: count.map(|count| count.removed),
            });
            let lines = count.map(|count| (count.first, count.last));
            report.lines.push(lines.filter(|lines| lines.0 > 0));
        }
        report
    }

    /// The report for her: one line a file.
    pub(super) fn text(&self, listed: bool) -> String {
        let line = |file: &WorkFileChange, lines: &Option<(usize, usize)>| {
            let count = count(file, '-');
            let path = &file.path;
            match (file.change, &file.to) {
                (Fate::Moved, Some(to)) if listed => format!("R {path} -> {to}{count}"),
                (Fate::Added, _) if listed => format!("A {path}{count}"),
                (Fate::Deleted, _) if listed => format!("D {path}{count}"),
                _ if listed => format!("M {path}{count}"),
                (Fate::Added, _) => {
                    let long = file.added.unwrap_or_default();
                    format!("{path}: a new file, {long} lines.")
                }
                _ => {
                    let at = match lines {
                        Some((first, last)) if first < last => format!(", lines {first} to {last}"),
                        Some((first, _)) => format!(", line {first}"),
                        None => String::new(),
                    };
                    format!("{path}:{count}{at} now.")
                }
            }
        };
        let lines = self.files.iter().zip(&self.lines);
        let lines: Vec<String> = lines.map(|(file, lines)| line(file, lines)).collect();
        lines.join("\n")
    }

    /// The same for the turn's card.
    pub(super) fn gist(&self) -> String {
        let name = |file: &WorkFileChange| match &file.to {
            Some(to) => to.clone(),
            None => file.path.clone(),
        };
        if let [file] = &self.files[..] {
            return format!("{}{}", name(file), count(file, '−'));
        }
        let sum = |of: fn(&WorkFileChange) -> Option<u64>| self.files.iter().filter_map(of).sum();
        let all = WorkFileChange {
            path: String::new(),
            change: Fate::Changed,
            to: None,
            added: Some(sum(|file| file.added)),
            removed: Some(sum(|file| file.removed)),
        };
        let base = |file: &WorkFileChange| {
            let name = name(file);
            name.rsplit('/').next().unwrap_or_default().to_owned()
        };
        let named: Vec<String> = self.files.iter().take(NAMED).map(base).collect();
        let more = if self.files.len() > NAMED {
            ", …"
        } else {
            ""
        };
        format!("{}{more}{}", named.join(", "), count(&all, '−'))
    }
}

/// ` +3 -1`, without the half that is none.
fn count(file: &WorkFileChange, minus: char) -> String {
    let mut out = String::new();
    if let Some(added) = file.added.filter(|added| *added > 0) {
        out.push_str(&format!(" +{added}"));
    }
    if let Some(removed) = file.removed.filter(|removed| *removed > 0) {
        out.push_str(&format!(" {minus}{removed}"));
    }
    out
}

impl Core {
    /// `work.files` to the runtime: what turn `turn`, or its program `run`, changed.
    pub(super) fn tell_files(&self, turn: &str, run: Option<&str>, mut files: Vec<WorkFileChange>) {
        let more = u64::try_from(files.len().saturating_sub(TOLD)).unwrap_or(u64::MAX);
        files.truncate(TOLD);
        let data = WorkFilesData {
            turn_id: Some(turn.to_owned()),
            run_id: run.map(str::to_owned),
            files,
            more: (more > 0).then_some(more),
        };
        let event = WorkFilesEvent {
            event: Default::default(),
            data,
        };
        (self.events()).publish_to(vec![RUNTIME.to_owned()], BridgeEvent::WorkFiles(event));
    }
}
