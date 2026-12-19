//! A search of the moments kept: each word of the query looked for on its own (FTS5's trigram
//! index for three characters and more, `LIKE` on the same table below that), the moments holding
//! the most of the words first, then the latest, each answered with the words found in it, the
//! words around the first of them and the amount of money nearest to them.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::time::SystemTime;

use rusqlite::{OptionalExtension, params};

use super::amount::near;
use super::store::{HIT, cutoff, moment, ms, sql};
use super::words::{find, snippet, terms};
use super::{Hit, Moment, Seen, SeenQuery};
use crate::MemoryError;

/// The most moments a search looks at for one word.
const CANDIDATES: i64 = 300;
/// The words around a hit: characters before it and after it.
const BEFORE: usize = 30;
const AFTER: usize = 70;

impl Seen {
    /// The moments `query` asks for, kept at `now`: those holding the most of its words first,
    /// then the latest; without words, the latest.
    pub fn search(&self, query: &SeenQuery, now: SystemTime) -> Result<Vec<Hit>, MemoryError> {
        let db = self.db();
        let since = query.since.map_or(i64::MIN, ms).max(cutoff(now));
        let until = query.until.map_or(i64::MAX, ms);
        let app = query.app.as_deref().map(str::to_lowercase);
        let bounds = "moments.seen_until >= ?2 AND moments.seen_at <= ?3
            AND (?4 IS NULL OR lower(moments.app) = ?4 OR lower(moments.bundle) = ?4)";
        let words = terms(&query.words);
        let limit = query.limit.max(1);
        let mut found: HashMap<i64, (usize, i64)> = HashMap::new();
        if words.is_empty() {
            let mut statement = db
                .prepare(&format!(
                    "SELECT moments.id, moments.seen_until FROM moments
                     WHERE ?1 IS NULL AND {bounds} ORDER BY moments.seen_until DESC LIMIT ?5"
                ))
                .map_err(sql)?;
            let none: Option<String> = None;
            let rows = statement
                .query_map(
                    params![
                        none,
                        since,
                        until,
                        app,
                        i64::try_from(limit).unwrap_or(i64::MAX)
                    ],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
                )
                .map_err(sql)?;
            for row in rows {
                let (id, last) = row.map_err(sql)?;
                found.insert(id, (0, last));
            }
        }
        for word in &words {
            let (matching, pattern) = if word.chars().count() >= 3 {
                (
                    "seen_words MATCH ?1",
                    format!("\"{}\"", word.replace('"', "\"\"")),
                )
            } else {
                (
                    "(seen_words.head LIKE ?1 OR seen_words.body LIKE ?1)",
                    format!("%{word}%"),
                )
            };
            let mut statement = db
                .prepare(&format!(
                    "SELECT moments.id, moments.seen_until FROM seen_words
                     JOIN moments ON moments.id = seen_words.rowid
                     WHERE {matching} AND {bounds}
                     ORDER BY moments.seen_until DESC LIMIT ?5"
                ))
                .map_err(sql)?;
            let rows = statement
                .query_map(params![pattern, since, until, app, CANDIDATES], |row| {
                    Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
                })
                .map_err(sql)?;
            for row in rows {
                let (id, last) = row.map_err(sql)?;
                found.entry(id).or_insert((0, last)).0 += 1;
            }
        }
        let mut order: Vec<(i64, (usize, i64))> = found.into_iter().collect();
        order.sort_by_key(|&(id, (count, last))| Reverse((count, last, id)));
        let mut hits = Vec::new();
        for (id, _) in order.into_iter().take(limit) {
            let row = db
                .query_row(HIT, [id], |row| {
                    Ok((
                        moment(row)?,
                        row.get::<_, String>(9)?,
                        row.get::<_, String>(10)?,
                    ))
                })
                .optional()
                .map_err(sql)?;
            if let Some((moment, head, body)) = row {
                hits.push(hit(moment, &head, &body, &words));
            }
        }
        Ok(hits)
    }
}

/// A moment as a search answers it: the words found in its title, page or text, and the words
/// around the first (the longest) with the amount nearest to them.
fn hit(moment: Moment, head: &str, body: &str, words: &[String]) -> Hit {
    let mut found = Vec::new();
    let mut first: Option<(&str, (usize, usize))> = None;
    for word in words {
        let at = find(body, word)
            .map(|at| (body, at))
            .or_else(|| find(head, word).map(|at| (head, at)));
        if let Some(at) = at {
            found.push(word.clone());
            first = first.or(Some(at));
        }
    }
    let (snippet, amount) = match first {
        Some((text, at)) => (snippet(text, at, BEFORE, AFTER), near(text, at)),
        None => {
            let start: String = body.chars().take(BEFORE + AFTER).collect();
            (start.split_whitespace().collect::<Vec<_>>().join(" "), None)
        }
    };
    Hit {
        moment,
        words: found,
        snippet,
        amount,
    }
}
