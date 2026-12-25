//! The index's table of what entries mean (ADR 0994): for each entry the vector a model made of its
//! text. Derived like the words beside it, and dearer to make again, so it stays when those are built
//! anew from the files; a vector goes when its entry does.

use std::collections::HashMap;

use rusqlite::params;

use crate::MemoryError;
use crate::index::{Index, sql};

pub const TABLE: &str = "CREATE TABLE IF NOT EXISTS meanings (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, model TEXT NOT NULL, mark INTEGER NOT NULL,
    vector BLOB NOT NULL);";
/// The newest entries of a kind that are read, and compared with a line: thirty turns a day for a
/// year, and a few milliseconds.
pub const NEWEST: usize = 10_000;

/// What `model` made of the text of the entry `id`.
pub struct Vector<'a> {
    pub id: &'a str,
    pub kind: &'a str,
    pub model: &'a str,
    /// The text's mark, which another text under the same id does not have.
    pub mark: i64,
    pub numbers: &'a [f32],
}

/// How close an entry is to a line, from -1 to 1.
pub struct Near {
    pub id: String,
    pub mark: i64,
    pub closeness: f32,
}

impl Index {
    /// Keep `vector` in place of the one its entry has, if any.
    pub fn keep(&self, vector: &Vector<'_>) -> Result<(), MemoryError> {
        let numbers = packed(vector.numbers);
        self.db
            .execute(
                "INSERT OR REPLACE INTO meanings (id, kind, model, mark, vector)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![vector.id, vector.kind, vector.model, vector.mark, numbers],
            )
            .map(|_| ())
            .map_err(sql)
    }

    /// The mark of the text each entry's vector is of, for the vectors of `model`.
    pub fn marks(&self, model: &str) -> Result<HashMap<String, i64>, MemoryError> {
        let mut statement = self
            .db
            .prepare("SELECT id, mark FROM meanings WHERE model = ?1")
            .map_err(sql)?;
        let rows = statement
            .query_map([model], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(sql)?;
        rows.collect::<Result<_, _>>().map_err(sql)
    }

    /// How close the newest entries are to `line`, a vector of `model`.
    pub fn near(
        &self,
        line: &[f32],
        model: &str,
        kind: Option<&str>,
    ) -> Result<Vec<Near>, MemoryError> {
        let mut statement = self
            .db
            .prepare(
                "SELECT id, mark, vector FROM meanings WHERE model = ?1 AND (?2 IS NULL OR kind = ?2)
                 ORDER BY id DESC LIMIT ?3",
            )
            .map_err(sql)?;
        let newest = i64::try_from(NEWEST).unwrap_or(i64::MAX);
        let rows = statement
            .query_map(params![model, kind, newest], |row| {
                Ok(Near {
                    id: row.get(0)?,
                    mark: row.get(1)?,
                    closeness: closeness(line, row.get_ref(2)?.as_blob()?),
                })
            })
            .map_err(sql)?;
        rows.collect::<Result<_, _>>().map_err(sql)
    }
}

/// The mark of `text` (FNV-1a), the same on every run.
pub fn mark(text: &str) -> i64 {
    let mark = text.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |mark, byte| {
        (mark ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    });
    mark.cast_signed()
}

/// Each number by its upper two bytes: half the room, and closeness to the fourth place.
fn packed(numbers: &[f32]) -> Vec<u8> {
    let upper = |n: &f32| {
        let [_, _, low, high] = n.to_le_bytes();
        [low, high]
    };
    numbers.iter().flat_map(upper).collect()
}

/// How close `line` is to a packed vector; not at all to one of another length.
fn closeness(line: &[f32], packed: &[u8]) -> f32 {
    let numbers = packed.as_chunks::<2>().0;
    if numbers.len() != line.len() {
        return 0.0;
    }
    let pairs = line.iter().zip(numbers);
    pairs
        .map(|(n, [low, high])| n * f32::from_le_bytes([0, 0, *low, *high]))
        .sum()
}
