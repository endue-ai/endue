//! Changing files of the folder: text replaced in one (`edit`), one written whole (`write`) and a
//! patch over several (`patch`). Each is planned first, on what the files hold now, and then made as
//! a whole or not at all (`files`). Nobody is asked: the person gave the folder to be changed, and
//! what a turn changed goes back with one undo. Only what the desk's history cannot keep waits for
//! them. Git's own files are git's to change.

use std::fs;

use desk_bridge::WorkAccess;
use desk_work::patch::{self, Change};
use desk_work::{Edit, MOST_EDITED, Place, Text};
use serde_json::Value;

use super::answer::{Args, Done};
use super::commands::{EDIT, PATCH, READ, WRITE, tool};
use super::files::{BACK, Back, CHANGED, Step, Was, held, mode_of};
use super::report::Report;
use super::seen::Knows;
use super::{Bench, ERIS, work_scope};
use crate::approval_action::Action;
use crate::core_acts::{Act, Kind};
use crate::handler::Core;

/// A file as the call found it and as it leaves it.
pub(super) struct Planned {
    pub(super) place: Place,
    pub(super) was: Option<Vec<u8>>,
    pub(super) will: Option<Vec<u8>>,
    mode: Option<u32>,
    /// Whether she knows all it holds from now on.
    known: bool,
}

/// The files of one call, each once.
#[derive(Default)]
pub(super) struct Plan {
    pub(super) files: Vec<Planned>,
    /// Those that moved, from one to the other.
    pub(super) moved: Vec<(usize, usize)>,
}

impl Plan {
    /// The file at `place`, as the call left it so far.
    fn at(&mut self, place: Place) -> Result<usize, String> {
        let known = |file: &Planned| file.place.path == place.path;
        if let Some(at) = self.files.iter().position(known) {
            return Ok(at);
        }
        let size = fs::metadata(&place.path).map_or(0, |file| file.len());
        if size > MOST_EDITED {
            let (is, most) = (size.div_ceil(1 << 20), MOST_EDITED >> 20);
            return Err(format!(
                "{} is {is} MiB, more than {most} MiB: change it with a program",
                place.shown
            ));
        }
        let was = held(&place.path).map_err(|why| format!("{}: {why}", place.shown))?;
        self.files.push(Planned {
            mode: mode_of(&place.path),
            will: was.clone(),
            was,
            place,
            known: false,
        });
        Ok(self.files.len() - 1)
    }

    /// The text of file `at` as the call left it so far.
    fn text(&self, at: usize) -> Result<Text, String> {
        let file = &self.files[at];
        let shown = &file.place.shown;
        let bytes = (file.will.as_deref())
            .ok_or_else(|| format!("there is no {shown}; {} makes a new file", tool(WRITE)))?;
        Text::of(bytes).ok_or_else(|| format!("{shown} is not text"))
    }
}

impl Core {
    pub(super) fn edit_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let place = self.changeable(bench, args.path())?;
        let edits: Vec<Edit<'_>> = (args.list("edits").iter())
            .map(|edit| {
                let text = |name: &str| edit.get(name).and_then(Value::as_str).unwrap_or_default();
                Edit {
                    old: text("old"),
                    new: text("new"),
                    all: edit.get("all") == Some(&Value::Bool(true)),
                }
            })
            .collect();
        let mut plan = Plan::default();
        let at = plan.at(place)?;
        let text = plan.text(at)?;
        let new = desk_work::edit(&text.text, &edits).map_err(|why| {
            format!(
                "{}: {why}. Nothing was changed.",
                plan.files[at].place.shown
            )
        })?;
        self.replace(bench, &mut plan.files[at], text.bytes_with(&new));
        self.change(bench, EDIT, plan)
    }

    pub(super) fn write_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let place = self.changeable(bench, args.path())?;
        let content = args.text("content").unwrap_or_default();
        let mut plan = Plan::default();
        let at = plan.at(place)?;
        let file = &mut plan.files[at];
        let shown = &file.place.shown;
        file.will = Some(match &file.was {
            None => content.as_bytes().to_vec(),
            Some(was) => {
                let sight = &self.work.seen;
                let part = |to: usize| match to {
                    0 => "you have not read all of it".to_owned(),
                    to => format!("you have read it only to line {to}"),
                };
                let why = match sight.knows(&bench.conversation, &file.place.path, was) {
                    Knows::Whole => None,
                    Knows::Part(to) => Some(part(to)),
                    Knows::Changed => Some("it was changed since you read it".to_owned()),
                    Knows::Never => Some("you have not read it".to_owned()),
                };
                if let Some(why) = why {
                    return Err(format!(
                        "{shown} is there already and {why}: read it with {} first, or change \
                         part of it with {}",
                        tool(READ),
                        tool(EDIT)
                    ));
                }
                let text = Text::of(was).ok_or_else(|| format!("{shown} is not text"))?;
                text.bytes_with(content)
            }
        });
        file.known = true;
        self.change(bench, WRITE, plan)
    }

    pub(super) fn patch_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let changes = patch::parse(args.text("patch").unwrap_or_default());
        let changes = changes.map_err(|why| format!("{why}. Nothing was changed."))?;
        let mut plan = Plan::default();
        for change in changes {
            self.plan(bench, &mut plan, change)
                .map_err(|why| format!("{why}. Nothing was changed."))?;
        }
        self.change(bench, PATCH, plan)
    }

    /// One change of a patch, onto what the ones before it leave.
    fn plan(&self, bench: &Bench, plan: &mut Plan, change: Change) -> Result<(), String> {
        let gone = |shown: &str| format!("there is no {shown}");
        let there = |shown: &str| format!("there is a {shown} already");
        match change {
            Change::Add { path, text } => {
                let at = plan.at(self.changeable(bench, &path)?)?;
                let file = &mut plan.files[at];
                if file.will.is_some() {
                    return Err(there(&file.place.shown));
                }
                file.will = Some(text.into_bytes());
                file.known = true;
            }
            Change::Delete { path } => {
                let at = plan.at(self.changeable(bench, &path)?)?;
                let file = &mut plan.files[at];
                if file.will.take().is_none() {
                    return Err(gone(&file.place.shown));
                }
            }
            Change::Update { path, to, hunks } => {
                let at = plan.at(self.changeable(bench, &path)?)?;
                let text = plan.text(at)?;
                let new = patch::apply(&text.text, &hunks)
                    .map_err(|why| format!("{}: {why}", plan.files[at].place.shown))?;
                self.replace(bench, &mut plan.files[at], text.bytes_with(&new));
                let Some(to) = to else {
                    return Ok(());
                };
                let to = plan.at(self.changeable(bench, &to)?)?;
                if to == at {
                    return Ok(());
                }
                if plan.files[to].will.is_some() {
                    return Err(there(&plan.files[to].place.shown));
                }
                let (will, mode) = (plan.files[at].will.take(), plan.files[at].mode);
                let known = plan.files[at].known;
                let new = &mut plan.files[to];
                (new.will, new.mode, new.known) = (will, mode, known);
                plan.moved.push((at, to));
            }
        }
        Ok(())
    }

    /// `file` holds `bytes` from now on: she knows all of it when she knew all it was made of.
    fn replace(&self, bench: &Bench, file: &mut Planned, bytes: Vec<u8>) {
        let was = file.will.as_deref().unwrap_or_default();
        file.known |= self
            .work
            .seen
            .knows(&bench.conversation, &file.place.path, was)
            == Knows::Whole;
        file.will = Some(bytes);
    }

    /// `path` as a file of the folder she may change.
    fn changeable(&self, bench: &Bench, path: &str) -> Result<Place, String> {
        let place = bench.place(path)?;
        let shown = &place.shown;
        if place.path.is_dir() {
            return Err(format!("{shown} is a folder"));
        }
        if (shown.split('/')).any(|part| part.eq_ignore_ascii_case(".git")) {
            return Err(format!("{shown} is git's own: change it with git"));
        }
        if place.path.exists() {
            self.may_see(&place)?;
        }
        Ok(place)
    }

    /// Make `plan`, keep it for one undo and say what became of each file.
    fn change(&self, bench: &Bench, command: &str, plan: Plan) -> Result<Done, String> {
        let report = Report::of(&plan);
        if report.files.is_empty() {
            let same = "Nothing changed: it says that already.".to_owned();
            return Ok(Done::said(same, "="));
        }
        let (mut steps, mut seen) = (Vec::new(), Vec::new());
        for file in plan.files.iter().filter(|file| file.was != file.will) {
            let hers = self.is_hers(bench, file);
            self.hold_unkept(bench, file, hers)?;
            steps.push(Step {
                path: file.place.path.clone(),
                was: file.was.clone(),
                will: file.will.clone(),
                mode: file.mode,
                hers,
            });
            seen.push(file);
        }
        if self.turn_stops.stopped(&bench.turn) {
            return Err("stopped before anything was changed".to_owned());
        }
        let was = self.change_files(ERIS, steps, &[]).map_err(|why| {
            let again = why.ends_with(CHANGED);
            if again {
                format!("{why}: read it again")
            } else {
                why
            }
        })?;
        for file in seen {
            let (path, will) = (&file.place.path, file.will.as_deref());
            self.work.left(&bench.turn, path, will);
            let seen = &self.work.seen;
            seen.wrote(
                &bench.conversation,
                path,
                will.unwrap_or_default(),
                file.known && will.is_some(),
            );
        }
        self.keep_change(bench, command, was);
        let mut text = report.text(command == PATCH);
        for file in &plan.files {
            for guide in self.unnamed_guides(bench, &file.place) {
                text.push_str(&format!("\n[{guide} says how to work there: read it.]"));
            }
        }
        let gist = report.gist();
        self.tell_files(&bench.turn, None, report.files);
        Ok(Done::said(text, gist))
    }

    /// Whether what `file` holds is what this turn left there and one undo takes that back too.
    fn is_hers(&self, bench: &Bench, file: &Planned) -> bool {
        let path = &file.place.path;
        let left = (self.work).is_left(&bench.turn, path, file.was.as_deref());
        let Some(group) = self.acts.open(&bench.turn).filter(|_| left) else {
            return false;
        };
        let path = self.tilde(path);
        let stacks = self.stacks();
        (stacks.undo.iter())
            .filter(|entry| entry.group.as_ref() == Some(&group))
            .any(|entry| super::files::work_paths(entry).contains(&path.as_str()))
    }

    /// Ask before a file is written over that the desk's history cannot keep. One that goes is put
    /// in the trash instead, where the person finds it.
    fn hold_unkept(&self, bench: &Bench, file: &Planned, hers: bool) -> Result<(), String> {
        let (Some(was), Some(will)) = (&file.was, &file.will) else {
            return Ok(());
        };
        if hers || self.keeps(was.len()) {
            return Ok(());
        }
        let path = self.tilde(&file.place.path);
        let write = Action::Write {
            path: &path,
            file: &file.place.path,
            bytes: will,
        };
        let scope = work_scope(&bench.work.folder, WorkAccess::Edit);
        self.hold_checked(ERIS, &scope, write, true)
            .map_err(|why| why.message)
    }

    /// One act of the turn's request, with what takes it back; a change of files this request
    /// already changed belongs to the act that did.
    fn keep_change(&self, bench: &Bench, command: &str, was: Vec<Was>) {
        let files: Vec<Was> = was.into_iter().filter(|was| !was.hers).collect();
        if files.is_empty() {
            return;
        }
        let shown = |was: &Was| {
            let place = self.place_of(&was.path);
            place.map_or(was.path.clone(), |path| bench.folder.shown(&path))
        };
        let title = files.iter().map(shown).collect::<Vec<_>>().join(", ");
        if files.iter().any(|was| was.lost) {
            self.her_work(&bench.turn, command, &title, Kind::Cannot);
            return;
        }
        let (group, request) = self.her_work(&bench.turn, command, &title, Kind::Can);
        let result = serde_json::to_value(Back { title, files }).ok();
        let mut entry = self.command_entry(command, None, result, ERIS, BACK);
        (entry.group, entry.request) = (Some(group), Some(request));
        self.push_undo(entry, true);
    }

    /// Record an act of her work in turn `turn`: the group and request its undo carries.
    pub(super) fn her_work(
        &self,
        turn: &str,
        command: &str,
        title: &str,
        kind: Kind,
    ) -> (String, String) {
        let act = Act {
            command: command.to_owned(),
            title: title.to_owned(),
            kind,
            undone: false,
        };
        let at = desk_app_host::rfc3339(self.clock.now());
        self.acts.record(turn, None, act, at)
    }
}
