//! Whether a command line runs at once or waits for the person (ADR 0892). In the folder, confined,
//! it runs. What cannot be taken back waits every time, at every approval level: deleting, throwing
//! work away, sending, the administrator's rights, a change of the computer, and running with no
//! confinement. What it reaches beyond the folder is asked for once, or once for the conversation,
//! and so is each program where this computer confines nothing. The person's own rules come first: a
//! line all of whose commands they allow is not asked for, and one they deny does not run.

use std::collections::BTreeSet;

use desk_bridge::{ApprovalPreview, ApprovalPreviewKind, ApprovalWait, ApprovalWork};
use desk_work::command::{Danger, Line, Rule, Say, ruled, rules};

use super::reach::Reach;
use super::{Bench, ERIS, Seat, work_scope};
use crate::approvals::{Action, Level};
use crate::handler::Core;
use crate::prompt_text::is_plain_text;
use crate::sync::lock;

/// The person's rules for command lines, as the desk's setting keeps them.
const RULES: &str = "eris.work-rules";
/// The longest line, in bytes, the person is asked about: they read all of it.
const READ_WHOLE: usize = 4 << 10;

/// A line that waits for the person.
#[derive(Debug, Clone)]
pub(crate) struct Asked {
    pub(super) line: String,
    /// The folder it starts in, as people read it.
    pub(super) folder: String,
    pub(super) turn: String,
    pub(super) why: Option<String>,
    pub(super) waits: Vec<ApprovalWait>,
    /// None when some are known only as it runs.
    pub(super) programs: Option<Vec<String>>,
    pub(super) reach: Reach,
    /// What it runs, for the log: never the line itself, which may hold anything.
    pub(super) runs: String,
}

/// What the person let a conversation's lines do from then on.
#[derive(Debug, Clone, Default)]
pub(super) struct Passes {
    pub(super) programs: BTreeSet<String>,
    pub(super) reach: Reach,
}

impl Passes {
    fn runs(&self, programs: Option<&[String]>) -> bool {
        programs.is_some_and(|all| all.iter().all(|one| self.programs.contains(one)))
    }
}

impl Asked {
    /// Whether a yes is for this one time only, and is asked for whatever the approval level.
    pub(crate) fn once(&self) -> bool {
        use ApprovalWait::{Level, Outside, Unconfined};
        let kept = |wait: &ApprovalWait| match wait {
            Outside => true,
            Unconfined => !self.reach.all && self.programs.is_some(),
            Level => self.programs.is_some(),
            _ => false,
        };
        !self.waits.iter().all(kept)
    }

    /// What a yes for the conversation holds to.
    pub(crate) fn context(&self) -> String {
        let programs = self.programs.as_deref().unwrap_or_default().join("\u{1f}");
        format!("{programs}\0{}", self.reach.text())
    }

    /// The folder it runs in, which its permission is for.
    pub(crate) fn folder(&self) -> &str {
        &self.folder
    }

    pub(crate) fn preview(&self) -> ApprovalPreview {
        ApprovalPreview {
            kind: ApprovalPreviewKind::Command,
            text: self.line.clone(),
            truncated: None,
        }
    }

    pub(crate) fn runs(&self) -> &str {
        &self.runs
    }

    pub(crate) fn data(&self) -> ApprovalWork {
        let list = |set: &BTreeSet<String>| {
            (!set.is_empty()).then(|| set.iter().cloned().collect::<Vec<_>>())
        };
        ApprovalWork {
            turn_id: Some(self.turn.clone()),
            folder: self.folder.clone(),
            why: self.why.clone(),
            waits: self.waits.clone(),
            hosts: list(&self.reach.hosts),
            read: list(&self.reach.read),
            write: list(&self.reach.write),
        }
    }
}

impl Seat {
    /// What the person let the lines of conversation `id` do from then on.
    fn passes_of(&self, id: &str) -> Passes {
        lock(&self.passes).get(id).cloned().unwrap_or_default()
    }

    /// The person let the lines of conversation `id` do what `asked` does.
    fn pass(&self, id: &str, asked: &Asked) {
        let mut all = lock(&self.passes);
        let passes = all.entry(id.to_owned()).or_default();
        passes
            .programs
            .extend(asked.programs.iter().flatten().cloned());
        passes.reach.add(&asked.reach);
    }

    pub(super) fn forget_passes(&self, id: &str) {
        lock(&self.passes).remove(id);
    }
}

/// What about a line decides whether it waits.
struct Judged<'a> {
    line: &'a Line,
    programs: Option<&'a [String]>,
    reach: &'a Reach,
    rule: Option<Say>,
    level: Level,
    /// Whether this computer keeps programs to the folder.
    confined: bool,
}

/// Why it waits, the gravest first; nothing when it runs at once.
fn waits(judged: &Judged<'_>, passes: &Passes) -> Vec<ApprovalWait> {
    let Judged { line, reach, .. } = judged;
    if judged.rule == Some(Say::Allow) {
        return Vec::new();
    }
    let dangers = line.dangers();
    let danger = |danger, wait| dangers.contains(&danger).then_some(wait);
    let known = passes.runs(judged.programs);
    let free = !judged.confined && !(known && line.writes().next().is_none());
    let outside = judged.confined && !reach.all && !passes.reach.covers(reach);
    [
        danger(Danger::Elevates, ApprovalWait::Elevates),
        danger(Danger::System, ApprovalWait::System),
        danger(Danger::Deletes, ApprovalWait::Deletes),
        danger(Danger::Discards, ApprovalWait::Discards),
        danger(Danger::Sends, ApprovalWait::Sends),
        (reach.all || free).then_some(ApprovalWait::Unconfined),
        outside.then_some(ApprovalWait::Outside),
        (judged.rule == Some(Say::Ask)).then_some(ApprovalWait::Rule),
        (judged.level == Level::Every && !known).then_some(ApprovalWait::Level),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// Why a line that `waits` would fail with what it reaches, once the person said yes, and be asked
/// for again: in words for her.
fn falls_short(waits: &[ApprovalWait], reach: &Reach) -> Option<&'static str> {
    use ApprovalWait::{Elevates, Sends, System};
    if reach.all {
        return None;
    }
    if waits.contains(&Elevates) || waits.contains(&System) {
        return Some(
            "this takes other rights or changes the computer itself, which the confinement lets \
             nothing do: run it again with outside {\"all\":true} and a why. The person is then \
             asked once",
        );
    }
    (waits.contains(&Sends) && reach.hosts.is_empty()).then_some(
        "this sends something to others, and the confinement keeps the network shut: run it again \
         with outside, naming its hosts, or all where it needs the person's own sign-in (git push, \
         ssh, gh). They are then asked once for both",
    )
}

impl Core {
    fn work_rules(&self) -> Vec<Rule> {
        let said = self.setting_in_force("desk", RULES);
        rules(
            said.as_ref()
                .and_then(|said| said.as_str())
                .unwrap_or_default(),
        )
    }

    /// Let `text` run in `folder` with `reach`, or say why not in words for her. The person is asked
    /// when it waits for them; what they let the conversation do is added to `reach`.
    pub(super) fn may_run(
        &self,
        bench: &Bench,
        text: &str,
        folder: &str,
        reach: &mut Reach,
        why: Option<String>,
    ) -> Result<Line, String> {
        if !is_plain_text(text) {
            return Err(
                "the line holds characters a person cannot see: write it plainly".to_owned(),
            );
        }
        let line = Line::read(text);
        let programs = line.programs();
        let rule = ruled(&line, &self.work_rules());
        if rule == Some(Say::Deny) {
            return Err(
                "the person's own rules do not let this run. Go on without it, or tell them what \
                 you would have run"
                    .to_owned(),
            );
        }
        let confined = self.confines_work();
        let passes = self.work.passes_of(&bench.conversation);
        let judged = Judged {
            line: &line,
            programs: programs.as_deref(),
            reach,
            rule,
            level: self.approval_level(ERIS),
            confined,
        };
        let waits = waits(&judged, &passes);
        let mut whole = reach.clone();
        whole.add(&passes.reach);
        if let Some(short) = falls_short(&waits, &whole).filter(|_| confined) {
            return Err(short.to_owned());
        }
        if !waits.is_empty() {
            if text.len() > READ_WHOLE {
                return Err(format!(
                    "the person is asked for this and reads all of it: keep it under {} KB, with \
                     what is long in a file",
                    READ_WHOLE >> 10
                ));
            }
            let runs = match &programs {
                Some(programs) => programs.join(", "),
                None => "a command line".to_owned(),
            };
            let asked = Asked {
                line: text.to_owned(),
                folder: folder.to_owned(),
                turn: bench.turn.clone(),
                why,
                waits,
                programs,
                reach: reach.clone(),
                runs,
            };
            let scope = work_scope(&bench.work.folder, bench.work.access);
            let held = self.hold_checked(ERIS, &scope, Action::Line(&asked), true);
            if self.turn_stops.stopped(&bench.turn) {
                return Err("stopped: it did not run".to_owned());
            }
            held.map_err(|_| {
                "the person did not let this run. Do not try it another way: go on without it, or \
                 ask them how they want it"
                    .to_owned()
            })?;
            if self.approved_for_task() {
                self.work.pass(&bench.conversation, &asked);
            }
        }
        *reach = whole;
        Ok(line)
    }
}

#[cfg(test)]
#[path = "asked_tests.rs"]
mod tests;
