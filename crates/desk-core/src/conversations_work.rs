//! The folder a conversation works in, kept with it (ADR 0892): going on in the conversation goes on
//! in the folder, and the folders of the others are the ones worked in before.

use desk_bridge::WorkAccess;
use serde::{Deserialize, Serialize};

use crate::conversations::{Conversations, Entry};

/// A folder and what Eris may do there, as the conversation has it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Work {
    /// As grants name it: from `~` when it is in the home folder.
    pub folder: String,
    pub access: WorkAccess,
}

impl Conversations {
    /// The folder conversation `id` works in.
    pub(crate) fn work_of(&self, id: &str) -> Option<&Work> {
        self.entry(id)?.work.as_ref()
    }

    /// Conversation `id` works in `work` from now on, or in no folder; false when it was so already
    /// or there is no such conversation.
    pub(crate) fn set_work(&mut self, id: &str, work: Option<Work>) -> bool {
        self.change(id, |entry| {
            let changed = entry.work != work;
            entry.work = work;
            changed
        })
    }

    /// The conversations that work in a folder.
    pub(crate) fn working(&self) -> Vec<String> {
        let all = self.list(None).into_iter();
        all.filter(|(entry, _)| entry.work.is_some())
            .map(|(entry, _)| entry.id)
            .collect()
    }

    /// The folders conversations worked in, those of the latest first, each once.
    pub(crate) fn worked_in(&self) -> Vec<Work> {
        let mut seen: Vec<Work> = Vec::new();
        for (Entry { work, .. }, _) in self.list(None) {
            if let Some(work) = work
                && !seen.iter().any(|had| had.folder == work.folder)
            {
                seen.push(work);
            }
        }
        seen
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn work(folder: &str, access: WorkAccess) -> Option<Work> {
        Some(Work {
            folder: folder.to_owned(),
            access,
        })
    }

    #[test]
    fn a_folder_stays_with_its_conversation_over_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let mut kept = Conversations::open(dir.path().to_owned());
        let one = kept.start(1).id;
        assert!(kept.set_work(&one, work("~/Project/desk", WorkAccess::Edit)));
        assert!(!kept.set_work(&one, work("~/Project/desk", WorkAccess::Edit)));
        assert!(!kept.set_work("none", work("~/x", WorkAccess::Read)));
        let two = kept.start(2).id;

        let mut again = Conversations::open(dir.path().to_owned());
        assert_eq!(again.work_of(&one).unwrap().access, WorkAccess::Edit);
        assert_eq!(again.work_of(&two), None);
        assert!(again.set_work(&one, None));
        assert_eq!(again.work_of(&one), None);
    }

    #[test]
    fn folders_worked_in_come_once_the_latest_first() {
        let mut kept = Conversations::default();
        for (at, folder) in [(1, "~/a"), (2, "~/b"), (3, "~/a")] {
            let id = kept.start(at).id;
            let access = if at == 3 {
                WorkAccess::Edit
            } else {
                WorkAccess::Read
            };
            kept.set_work(&id, work(folder, access));
        }
        kept.start(4);
        let folders: Vec<_> = kept.worked_in();
        assert_eq!(
            folders,
            [
                work("~/a", WorkAccess::Edit).unwrap(),
                work("~/b", WorkAccess::Read).unwrap()
            ]
        );
    }

    #[test]
    fn an_index_written_before_folders_still_reads() {
        let old = r#"{ "id": "c-1", "title": "t", "startedAt": "a", "updatedAt": "b",
            "updatedSecs": 1, "lines": 0, "turns": 0, "steps": 0 }"#;
        let entry: Entry = serde_json::from_str(old).unwrap();
        assert_eq!(entry.work, None);
    }
}
