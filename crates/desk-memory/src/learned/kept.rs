//! Every lesson the person may see and erase (#1383, ADR 0667): what stands and is not forgotten,
//! believed or not, and forgetting for good, with this computer's file compacted after so no older
//! version still holds what was learned. Other computers' files are theirs; the tombstones that
//! stay make a merge forget the same lessons there.

use super::{Lessons, LocalLessons, MemoryLesson, MemoryLessonKind};
use crate::{MemoryError, ids};

impl LocalLessons {
    /// Every lesson that stands and is not forgotten, believed or not, of one kind or all, oldest
    /// first. [`Lessons::lessons`] leaves out the ones no longer believed; this is what is kept.
    pub fn kept(&self, what: Option<MemoryLessonKind>) -> Vec<MemoryLesson> {
        let state = self.fresh();
        let mut found: Vec<MemoryLesson> = state
            .standing
            .values()
            .filter(|lesson| lesson.gone != Some(true) && what.is_none_or(|w| lesson.what == w))
            .cloned()
            .collect();
        found.sort_by(|a, b| ids::order(&a.id).cmp(ids::order(&b.id)));
        found
    }

    /// Forget the lesson `id` and drop its older versions from this computer's file; `false`
    /// when there was none.
    pub fn forget_for_good(&self, id: &str) -> Result<bool, MemoryError> {
        let gone = self.forget_lesson(id)?;
        if gone {
            self.compact()?;
        }
        Ok(gone)
    }

    /// Forget every lesson, or every lesson of `what`, and compact this computer's file; answers
    /// how many went.
    pub fn forget_lessons(&self, what: Option<MemoryLessonKind>) -> Result<usize, MemoryError> {
        let mut gone = 0;
        for lesson in self.kept(what) {
            if self.forget_lesson(&lesson.id)? {
                gone += 1;
            }
        }
        if gone > 0 {
            self.compact()?;
        }
        Ok(gone)
    }
}
