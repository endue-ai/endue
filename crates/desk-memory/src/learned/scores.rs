//! How the ladder's paths did, on this computer only: `local/scores.jsonl`, one try per line. The
//! ranking reads the last tries of a verb in an app and puts first the kind of path that works
//! most often, then the faster one.

use std::collections::HashMap;
use std::path::Path;

use desk_bridge::{MemoryPathKind, MemoryScore};

use super::files;
use crate::MemoryError;

/// A ranking looks at this many of the newest tries of a verb in an app.
pub const WINDOW: usize = 50;
/// The file is cut back to its newest half once it holds this many tries.
const MAX_LINES: usize = 20_000;

pub fn record(dir: &Path, score: &MemoryScore) -> Result<(), MemoryError> {
    let local = dir.join(files::LOCAL);
    files::append(&local, files::SCORES, score)?;
    let all = read(dir);
    if all.len() > MAX_LINES {
        files::rewrite(&local, files::SCORES, &all[all.len() - MAX_LINES / 2..])?;
    }
    Ok(())
}

pub fn read(dir: &Path) -> Vec<MemoryScore> {
    files::read(&dir.join(files::LOCAL).join(files::SCORES))
}

/// The kinds of path tried for `verb` in `app`, best first: by how often each worked among the
/// newest `WINDOW` tries, then by its median time when it worked. A kind that never worked is last.
pub fn ranking(scores: &[MemoryScore], app: &str, verb: &str) -> Vec<MemoryPathKind> {
    struct Tally {
        tries: u32,
        worked: Vec<u64>,
        first: usize,
    }
    let mut tallies: HashMap<MemoryPathKind, Tally> = HashMap::new();
    let recent = scores
        .iter()
        .rev()
        .filter(|s| s.app == app && s.verb == verb)
        .take(WINDOW);
    for (order, score) in recent.enumerate() {
        let tally = tallies.entry(score.path).or_insert(Tally {
            tries: 0,
            worked: Vec::new(),
            first: order,
        });
        tally.tries += 1;
        if score.ok {
            tally.worked.push(score.ms);
        }
    }
    let mut ranked: Vec<(MemoryPathKind, u64, u64, usize)> = tallies
        .into_iter()
        .map(|(kind, mut tally)| {
            tally.worked.sort_unstable();
            let rate = tally.worked.len() as u64 * 1000 / u64::from(tally.tries.max(1));
            let median = tally
                .worked
                .get(tally.worked.len() / 2)
                .copied()
                .unwrap_or(u64::MAX);
            (kind, rate, median, tally.first)
        })
        .collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1).then(a.2.cmp(&b.2)).then(a.3.cmp(&b.3)));
    ranked.into_iter().map(|(kind, ..)| kind).collect()
}
