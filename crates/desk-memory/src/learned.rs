//! What Eris learns while she works, on this computer and ready to merge with another's (ADR 0443):
//! heard words, phrases, recipes and preferences as [`MemoryLesson`] versions, how each path of the
//! ladder did as [`MemoryScore`]s, and tombstones for what was forgotten.
//!
//! A lesson is never edited in place. Each change appends a version to this device's own file; the
//! version that stands for an id has the highest clock, then the latest `updated`, then the greater
//! device id. Merging two computers is taking both their files, and both then read the same state.

mod files;
mod kept;
mod scores;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::SystemTime;

pub use desk_bridge::{
    MemoryLesson, MemoryLessonKind, MemoryPathKind, MemoryScope, MemoryScore, MemoryTombstone,
};

use crate::{MemoryError, ids, time, words};

/// Trust a new lesson starts with, what a success adds and what a failure takes.
pub const TRUST_NEW: u64 = 50;
pub const TRUST_UP: u64 = 10;
pub const TRUST_DOWN: u64 = 25;

/// What to learn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lesson {
    pub what: MemoryLessonKind,
    /// What brings it up; matched without case and surrounding space.
    pub key: String,
    pub value: String,
    pub steps: Vec<String>,
    pub app: Option<String>,
    pub lang: Option<String>,
    pub scope: MemoryScope,
}

impl Lesson {
    /// A portable lesson that holds everywhere.
    pub fn new(what: MemoryLessonKind, key: impl Into<String>, value: impl Into<String>) -> Self {
        Self {
            what,
            key: key.into(),
            value: value.into(),
            steps: Vec::new(),
            app: None,
            lang: None,
            scope: MemoryScope::Portable,
        }
    }

    pub fn steps(mut self, steps: Vec<String>) -> Self {
        self.steps = steps;
        self
    }

    pub fn app(mut self, app: impl Into<String>) -> Self {
        self.app = Some(app.into());
        self
    }

    pub fn lang(mut self, lang: impl Into<String>) -> Self {
        self.lang = Some(lang.into());
        self
    }

    /// Keep it on this computer only.
    pub fn on_this_device(mut self) -> Self {
        self.scope = MemoryScope::Device;
        self
    }
}

/// The store of what Eris learned. The desk reaches it only through this trait, so a store that
/// syncs can stand in for the local one later.
pub trait Lessons: Send + Sync {
    /// Learn something, or learn it again: the same kind, key and app is one lesson, whose value
    /// is replaced and whose trust rises.
    fn learn(&self, lesson: Lesson, by: &str) -> Result<MemoryLesson, MemoryError>;
    /// The lessons that stand and are believed, of one kind or all, oldest first.
    fn lessons(&self, what: Option<MemoryLessonKind>) -> Result<Vec<MemoryLesson>, MemoryError>;
    /// Say that a lesson worked or failed; at no trust it is no longer used.
    fn judge(&self, id: &str, worked: bool) -> Result<MemoryLesson, MemoryError>;
    /// Forget a lesson; `false` when there was none. A tombstone stays.
    fn forget_lesson(&self, id: &str) -> Result<bool, MemoryError>;
    /// Record how one try of a path went.
    fn score(
        &self,
        app: &str,
        verb: &str,
        path: MemoryPathKind,
        ok: bool,
        ms: u64,
    ) -> Result<(), MemoryError>;
    /// The kinds of path tried for a verb in an app, the one to try first first.
    fn ranking(&self, app: &str, verb: &str) -> Result<Vec<MemoryPathKind>, MemoryError>;
}

type Clock = Arc<dyn Fn() -> SystemTime + Send + Sync>;

struct State {
    /// The standing version of every lesson id, tombstones included.
    standing: HashMap<String, MemoryLesson>,
    /// The highest clock seen in any device's file.
    clock: u64,
    seen: String,
}

/// The lessons in one memory folder's files.
pub struct LocalLessons {
    dir: PathBuf,
    device: String,
    clock: Clock,
    state: Mutex<State>,
}

impl LocalLessons {
    /// The lessons in `dir`, the folder [`crate::Memory`] is in; made when missing.
    pub fn open(dir: impl AsRef<Path>) -> Result<Self, MemoryError> {
        let dir = dir.as_ref().to_path_buf();
        std::fs::create_dir_all(&dir).map_err(|e| crate::files::io(&dir, e))?;
        let device = files::device(&dir)?;
        Ok(Self {
            dir,
            device,
            clock: Arc::new(SystemTime::now),
            state: Mutex::new(State {
                standing: HashMap::new(),
                clock: 0,
                seen: "\0".to_owned(),
            }),
        })
    }

    /// Read the time from `clock` instead of the system clock, for tests.
    pub fn with_clock(mut self, clock: impl Fn() -> SystemTime + Send + Sync + 'static) -> Self {
        self.clock = Arc::new(clock);
        self
    }

    /// This folder's device id.
    pub fn device(&self) -> &str {
        &self.device
    }

    /// Rewrite this device's file with only the versions that still stand, dropping the history.
    /// Other devices' files are theirs.
    pub fn compact(&self) -> Result<usize, MemoryError> {
        let state = self.fresh();
        let mut own: Vec<&MemoryLesson> = state
            .standing
            .values()
            .filter(|lesson| lesson.device == self.device)
            .collect();
        own.sort_by(|a, b| a.id.cmp(&b.id));
        files::rewrite(&self.dir.join(files::LESSONS), &self.own_file(), &own)?;
        Ok(own.len())
    }

    fn own_file(&self) -> String {
        format!("{}.jsonl", self.device)
    }

    /// The state, read again from every device's file when any changed.
    fn fresh(&self) -> MutexGuard<'_, State> {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let folder = self.dir.join(files::LESSONS);
        let now = files::fingerprint(&folder);
        if now == state.seen {
            return state;
        }
        state.standing.clear();
        state.clock = 0;
        for path in files::logs(&folder) {
            for version in files::read::<MemoryLesson>(&path) {
                state.clock = state.clock.max(version.clock);
                let stands = state
                    .standing
                    .get(&version.id)
                    .is_none_or(|old| newer(&version, old));
                if stands {
                    state.standing.insert(version.id.clone(), version);
                }
            }
        }
        state.seen = now;
        state
    }

    /// Append a version as this device, one tick after everything seen.
    fn write(
        &self,
        state: &mut State,
        mut version: MemoryLesson,
    ) -> Result<MemoryLesson, MemoryError> {
        version.device = self.device.clone();
        version.clock = state.clock + 1;
        version.updated = time::rfc3339((self.clock)());
        let folder = self.dir.join(files::LESSONS);
        files::append(&folder, &self.own_file(), &version)?;
        state.clock = version.clock;
        state.standing.insert(version.id.clone(), version.clone());
        state.seen = files::fingerprint(&folder);
        Ok(version)
    }
}

/// Whether version `a` stands over `b`: the higher clock, then the later time, then the greater
/// device id, so every reader picks the same one.
fn newer(a: &MemoryLesson, b: &MemoryLesson) -> bool {
    (a.clock, a.updated.as_str(), a.device.as_str())
        > (b.clock, b.updated.as_str(), b.device.as_str())
}

fn key_of(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn believed(lesson: &MemoryLesson) -> bool {
    lesson.gone != Some(true) && lesson.trust > 0
}

impl Lessons for LocalLessons {
    fn learn(&self, lesson: Lesson, by: &str) -> Result<MemoryLesson, MemoryError> {
        let key = words(&lesson.key, 200)?;
        if lesson.value.chars().count() > 8000 {
            return Err(MemoryError::Invalid("at most 8000 characters".to_owned()));
        }
        if lesson.steps.len() > 16
            || lesson
                .steps
                .iter()
                .any(|s| s.trim().is_empty() || s.chars().count() > 400)
        {
            return Err(MemoryError::Invalid(
                "at most 16 steps of 1 to 400 characters".to_owned(),
            ));
        }
        let mut state = self.fresh();
        let known = state
            .standing
            .values()
            .find(|old| {
                old.gone != Some(true)
                    && old.what == lesson.what
                    && old.app == lesson.app
                    && key_of(&old.key) == key_of(&key)
            })
            .cloned();
        let at = (self.clock)();
        let version = match known {
            Some(old) => MemoryLesson {
                value: lesson.value,
                steps: (!lesson.steps.is_empty()).then_some(lesson.steps),
                lang: lesson.lang.or(old.lang.clone()),
                scope: lesson.scope,
                trust: (old.trust + TRUST_UP).min(100),
                by: by.to_owned(),
                ..old
            },
            None => MemoryLesson {
                id: ids::new_id("les", time::millis(at)),
                what: lesson.what,
                key,
                value: lesson.value,
                steps: (!lesson.steps.is_empty()).then_some(lesson.steps),
                app: lesson.app,
                lang: lesson.lang,
                by: by.to_owned(),
                device: self.device.clone(),
                at: time::rfc3339(at),
                updated: String::new(),
                clock: 0,
                scope: lesson.scope,
                trust: TRUST_NEW,
                gone: None,
            },
        };
        self.write(&mut state, version)
    }

    fn lessons(&self, what: Option<MemoryLessonKind>) -> Result<Vec<MemoryLesson>, MemoryError> {
        let state = self.fresh();
        let mut found: Vec<MemoryLesson> = state
            .standing
            .values()
            .filter(|lesson| believed(lesson) && what.is_none_or(|what| lesson.what == what))
            .cloned()
            .collect();
        found.sort_by(|a, b| ids::order(&a.id).cmp(ids::order(&b.id)));
        Ok(found)
    }

    fn judge(&self, id: &str, worked: bool) -> Result<MemoryLesson, MemoryError> {
        let mut state = self.fresh();
        let old = state
            .standing
            .get(id)
            .filter(|lesson| lesson.gone != Some(true))
            .cloned()
            .ok_or_else(|| MemoryError::NotFound(format!("no lesson {id}")))?;
        let trust = if worked {
            (old.trust + TRUST_UP).min(100)
        } else {
            old.trust.saturating_sub(TRUST_DOWN)
        };
        self.write(&mut state, MemoryLesson { trust, ..old })
    }

    fn forget_lesson(&self, id: &str) -> Result<bool, MemoryError> {
        let mut state = self.fresh();
        let Some(old) = state
            .standing
            .get(id)
            .filter(|lesson| lesson.gone != Some(true))
            .cloned()
        else {
            return Ok(false);
        };
        // The tombstone keeps who and when, not what was learned.
        let gone = MemoryLesson {
            value: String::new(),
            steps: None,
            trust: 0,
            gone: Some(true),
            ..old
        };
        self.write(&mut state, gone)?;
        Ok(true)
    }

    fn score(
        &self,
        app: &str,
        verb: &str,
        path: MemoryPathKind,
        ok: bool,
        ms: u64,
    ) -> Result<(), MemoryError> {
        let score = MemoryScore {
            app: words(app, 200)?,
            verb: words(verb, 100)?,
            path,
            ok,
            ms,
            at: time::rfc3339((self.clock)()),
        };
        scores::record(&self.dir, &score)
    }

    fn ranking(&self, app: &str, verb: &str) -> Result<Vec<MemoryPathKind>, MemoryError> {
        Ok(scores::ranking(&scores::read(&self.dir), app, verb))
    }
}

/// Record that the fact or episode `id` was forgotten here, for a later sync to honour.
pub(crate) fn tombstone(dir: &Path, ids: &[String], at: SystemTime) -> Result<(), MemoryError> {
    if ids.is_empty() {
        return Ok(());
    }
    let device = files::device(dir)?;
    let at = time::rfc3339(at);
    for id in ids {
        let gone = MemoryTombstone {
            id: id.clone(),
            device: device.clone(),
            at: at.clone(),
        };
        files::append(&dir.join(files::GONE), &format!("{device}.jsonl"), &gone)?;
    }
    Ok(())
}

/// Every fact and episode forgotten on any device whose file is in the folder.
pub fn forgotten(dir: impl AsRef<Path>) -> Vec<MemoryTombstone> {
    files::logs(&dir.as_ref().join(files::GONE))
        .iter()
        .flat_map(|path| files::read(path))
        .collect()
}
