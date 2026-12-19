//! The store: `seen.sqlite`, one row per moment (`moments`: when, the app, its window and page)
//! and its words in an FTS5 table of the `trigram` tokenizer (`seen_words`: the title and page,
//! and the text), which finds any three characters inside a word, Korean ones too; a word of one
//! or two characters is looked for with `LIKE` on the same table. Deleted rows are overwritten
//! (`secure_delete`, FTS5's `secure-delete`), and forgetting everything rebuilds the file, so
//! forgotten words do not stay on the disk.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};

use super::amount::Amount;
use super::{FILE, KEEP};
use crate::MemoryError;

/// What a read of the window in front found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Capture {
    /// The app's name, as the person reads it.
    pub app: String,
    pub bundle: Option<String>,
    pub pid: i32,
    /// The window's id on this computer, while it is open.
    pub window: Option<u32>,
    pub title: Option<String>,
    /// The page a browser window showed.
    pub url: Option<String>,
    /// Its text, one element a line.
    pub text: String,
}

/// What `keep` did: a new moment, or the one before seen again unchanged.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kept {
    New(u64),
    Same(u64),
}

/// One moment kept: a window's text as it was on screen from `at` until `until`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Moment {
    pub id: u64,
    pub at: SystemTime,
    pub until: SystemTime,
    pub app: String,
    pub bundle: Option<String>,
    pub pid: i32,
    pub window: Option<u32>,
    pub title: Option<String>,
    pub url: Option<String>,
}

/// What to look for: words, a time on screen, one app (by name or bundle id), how many.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SeenQuery {
    pub words: String,
    pub since: Option<SystemTime>,
    pub until: Option<SystemTime>,
    pub app: Option<String>,
    pub limit: usize,
}

/// One moment found: the words of the search in it, the words around the first, and the amount
/// of money nearest to them.
#[derive(Debug, Clone, PartialEq)]
pub struct Hit {
    pub moment: Moment,
    pub words: Vec<String>,
    pub snippet: String,
    pub amount: Option<Amount>,
}

/// How much is kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SeenStatus {
    pub kept: u64,
    pub oldest: Option<SystemTime>,
    pub newest: Option<SystemTime>,
    pub bytes: u64,
}

/// The moments in one folder; calls are serialised.
pub struct Seen {
    path: PathBuf,
    db: Mutex<Connection>,
}

pub(super) fn sql(error: rusqlite::Error) -> MemoryError {
    MemoryError::Io(format!("what was on screen: {error}"))
}

pub(super) fn ms(at: SystemTime) -> i64 {
    let ms = at.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
    i64::try_from(ms).unwrap_or(i64::MAX)
}

fn time(ms: i64) -> SystemTime {
    UNIX_EPOCH + Duration::from_millis(u64::try_from(ms).unwrap_or(0))
}

/// The first moment still kept at `now`, in milliseconds.
pub(super) fn cutoff(now: SystemTime) -> i64 {
    ms(now.checked_sub(KEEP).unwrap_or(UNIX_EPOCH))
}

const SCHEMA: &str = "
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS moments (
        id INTEGER PRIMARY KEY,
        seen_at INTEGER NOT NULL,
        seen_until INTEGER NOT NULL,
        app TEXT NOT NULL,
        bundle TEXT,
        pid INTEGER NOT NULL,
        window_id INTEGER,
        title TEXT,
        url TEXT
    );
    CREATE INDEX IF NOT EXISTS moments_until ON moments (seen_until);
    CREATE VIRTUAL TABLE IF NOT EXISTS seen_words USING fts5(
        head, body, tokenize = 'trigram case_sensitive 0');
    INSERT INTO seen_words (seen_words, rank) VALUES ('secure-delete', 1);
";

const MOMENT: &str = "SELECT id, seen_at, seen_until, app, bundle, pid, window_id, title, url
    FROM moments";

/// A moment with its words: its columns as `MOMENT` has them, then its head and its body.
pub(super) const HIT: &str = "SELECT moments.id, moments.seen_at, moments.seen_until, moments.app,
        moments.bundle, moments.pid, moments.window_id, moments.title, moments.url,
        seen_words.head, seen_words.body
    FROM moments JOIN seen_words ON seen_words.rowid = moments.id WHERE moments.id = ?1";

pub(super) fn moment(row: &rusqlite::Row<'_>) -> rusqlite::Result<Moment> {
    Ok(Moment {
        id: u64::try_from(row.get::<_, i64>(0)?).unwrap_or(0),
        at: time(row.get(1)?),
        until: time(row.get(2)?),
        app: row.get(3)?,
        bundle: row.get(4)?,
        pid: row.get(5)?,
        window: row
            .get::<_, Option<i64>>(6)?
            .and_then(|id| u32::try_from(id).ok()),
        title: row.get(7)?,
        url: row.get(8)?,
    })
}

/// The words a moment is found by beside its text: its title and its page.
fn head(capture: &Capture) -> String {
    [capture.title.as_deref(), capture.url.as_deref()]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join("\n")
}

impl Seen {
    /// The store in `dir`, made when missing. A file that is not one is replaced.
    pub fn open(dir: impl AsRef<Path>) -> Result<Self, MemoryError> {
        let dir = dir.as_ref();
        std::fs::create_dir_all(dir)
            .map_err(|e| MemoryError::Io(format!("{}: {e}", dir.display())))?;
        let path = dir.join(FILE);
        let db = match connect(&path) {
            Ok(db) => db,
            Err(_) => {
                let _ = std::fs::remove_file(&path);
                connect(&path)?
            }
        };
        Ok(Self {
            path,
            db: Mutex::new(db),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub(super) fn db(&self) -> MutexGuard<'_, Connection> {
        self.db
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Keep what a read found at `now`: the moment before of the same app, title and page is seen
    /// until now when its text is the same, else a new moment starts.
    pub fn keep(&self, capture: &Capture, now: SystemTime) -> Result<Kept, MemoryError> {
        let mut db = self.db();
        let tx = db.transaction().map_err(sql)?;
        let at = ms(now);
        let window = capture.window.map(i64::from);
        let before: Option<(i64, String)> = tx
            .query_row(
                "SELECT moments.id, seen_words.body FROM moments
                 JOIN seen_words ON seen_words.rowid = moments.id
                 WHERE moments.app = ?1 AND moments.title IS ?2 AND moments.url IS ?3
                   AND moments.seen_until >= ?4
                 ORDER BY moments.seen_until DESC LIMIT 1",
                params![capture.app, capture.title, capture.url, cutoff(now)],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(sql)?;
        let kept = match before {
            Some((id, body)) if body == capture.text => {
                tx.execute(
                    "UPDATE moments SET seen_until = ?1, pid = ?2, window_id = ?3 WHERE id = ?4",
                    params![at, capture.pid, window, id],
                )
                .map_err(sql)?;
                Kept::Same(u64::try_from(id).unwrap_or(0))
            }
            _ => {
                tx.execute(
                    "INSERT INTO moments (seen_at, seen_until, app, bundle, pid, window_id, title, url)
                     VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        at,
                        capture.app,
                        capture.bundle,
                        capture.pid,
                        window,
                        capture.title,
                        capture.url
                    ],
                )
                .map_err(sql)?;
                let id = tx.last_insert_rowid();
                tx.execute(
                    "INSERT INTO seen_words (rowid, head, body) VALUES (?1, ?2, ?3)",
                    params![id, head(capture), capture.text],
                )
                .map_err(sql)?;
                Kept::New(u64::try_from(id).unwrap_or(0))
            }
        };
        tx.commit().map_err(sql)?;
        Ok(kept)
    }

    /// One moment still kept at `now`.
    pub fn get(&self, id: u64, now: SystemTime) -> Result<Option<Moment>, MemoryError> {
        let id = i64::try_from(id).unwrap_or(i64::MAX);
        self.db()
            .query_row(
                &format!("{MOMENT} WHERE id = ?1 AND seen_until >= ?2"),
                params![id, cutoff(now)],
                moment,
            )
            .optional()
            .map_err(sql)
    }

    /// Forget every moment on screen at `since` or later; answers how many went.
    pub fn forget_since(&self, since: SystemTime) -> Result<usize, MemoryError> {
        self.delete("seen_until >= ?1", ms(since))
    }

    /// Forget every moment last on screen before `now` less the time kept.
    pub fn prune(&self, now: SystemTime) -> Result<usize, MemoryError> {
        self.delete("seen_until < ?1", cutoff(now))
    }

    /// Forget every moment, and rebuild the file so none of their words stays in it.
    pub fn forget_all(&self) -> Result<usize, MemoryError> {
        let gone = self.delete("?1 = ?1", 0)?;
        let db = self.db();
        db.execute("INSERT INTO seen_words (seen_words) VALUES ('rebuild')", [])
            .map_err(sql)?;
        db.execute_batch("VACUUM;").map_err(sql)?;
        Ok(gone)
    }

    fn delete(&self, which: &str, at: i64) -> Result<usize, MemoryError> {
        let mut db = self.db();
        let tx = db.transaction().map_err(sql)?;
        tx.execute(
            &format!(
                "DELETE FROM seen_words WHERE rowid IN (SELECT id FROM moments WHERE {which})"
            ),
            [at],
        )
        .map_err(sql)?;
        let gone = tx
            .execute(&format!("DELETE FROM moments WHERE {which}"), [at])
            .map_err(sql)?;
        tx.commit().map_err(sql)?;
        Ok(gone)
    }

    /// How much is kept at `now`.
    pub fn status(&self, now: SystemTime) -> Result<SeenStatus, MemoryError> {
        let db = self.db();
        let (kept, oldest, newest): (i64, Option<i64>, Option<i64>) = db
            .query_row(
                "SELECT count(*), min(seen_at), max(seen_until) FROM moments WHERE seen_until >= ?1",
                [cutoff(now)],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .map_err(sql)?;
        let pages: i64 = db
            .query_row("PRAGMA page_count", [], |row| row.get(0))
            .map_err(sql)?;
        let size: i64 = db
            .query_row("PRAGMA page_size", [], |row| row.get(0))
            .map_err(sql)?;
        Ok(SeenStatus {
            kept: u64::try_from(kept).unwrap_or(0),
            oldest: oldest.map(time),
            newest: newest.map(time),
            bytes: u64::try_from(pages.saturating_mul(size)).unwrap_or(0),
        })
    }
}

fn connect(path: &Path) -> Result<Connection, MemoryError> {
    let db = Connection::open(path).map_err(sql)?;
    db.execute_batch(SCHEMA).map_err(sql)?;
    Ok(db)
}
