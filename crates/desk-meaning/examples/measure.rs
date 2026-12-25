//! How well the model finds a made-up person's memory from lines that say it in other words, and how
//! long it takes, as ADR 0994 measured it, through desk-memory as a turn uses it:
//! `cargo run -p desk-meaning --release --example measure -- model.gguf`. The sets are
//! `tests/recall/*.tsv` (`compare.py` beside them says how they are written and compares models).
//! Printed for each language: in how many lines one of the facts that bear on them is among the
//! eight a turn carries, by words alone and with the model, also for lines of another language; the
//! same for earlier turns; then what other least scores would give.

use std::collections::BTreeMap;
use std::error::Error;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use desk_meaning::{Reader, closeness};
use desk_memory::{Meaning, Memory, MemoryEntry, MemoryError, MemoryKind};

type Outcome<T> = Result<T, Box<dyn Error>>;

/// Why memory failed, as an error.
fn failed(why: MemoryError) -> String {
    why.to_string()
}

/// The facts and the earlier turns a turn carries.
const FACTS: usize = 8;
const TURNS: usize = 2;

/// The model, always in memory.
struct Loaded(Reader);

impl Meaning for Loaded {
    fn load(&self) -> bool {
        true
    }
    fn version(&self) -> Option<String> {
        Some("measured".to_owned())
    }
    fn vector(&self, text: &str) -> Result<Vec<f32>, String> {
        self.0.vector(text)
    }
}

/// A set: texts by key, and lines with the keys of what bears on them.
#[derive(Default)]
struct Set {
    facts: BTreeMap<String, String>,
    turns: BTreeMap<String, (String, String)>,
    lines: Vec<(String, Vec<String>)>,
    asks: Vec<(String, Vec<String>)>,
    none: Vec<String>,
}

fn read(path: &Path) -> Outcome<Set> {
    let mut set = Set::default();
    for row in std::fs::read_to_string(path)?.lines() {
        let keys = |of: &str| of.split(' ').map(str::to_owned).collect();
        match row.split('\t').collect::<Vec<_>>()[..] {
            ["fact", key, text] => drop(set.facts.insert(key.into(), text.into())),
            ["turn", key, asked, answered] => {
                let turn = (asked.into(), answered.into());
                set.turns.insert(key.into(), turn);
            }
            ["line", line, of] => set.lines.push((line.into(), keys(of))),
            ["ask", line, of] => set.asks.push((line.into(), keys(of))),
            ["none", line] => set.none.push(line.into()),
            _ => {}
        }
    }
    Ok(set)
}

fn percent(of: usize, all: usize) -> f64 {
    let whole = |n: usize| f64::from(u32::try_from(n).unwrap_or(u32::MAX));
    100.0 * whole(of) / whole(all.max(1))
}

/// The memory of `set` in a folder of its own.
fn memory(set: &Set, dir: &Path) -> Outcome<Memory> {
    let _ = std::fs::remove_dir_all(dir);
    let memory = Memory::open(dir).map_err(failed)?;
    for text in set.facts.values() {
        memory.remember(text, None, "eris").map_err(failed)?;
    }
    for (asked, answered) in set.turns.values() {
        let kept = memory.record(asked, answered, vec![], "eris");
        kept.map_err(failed)?;
    }
    Ok(memory)
}

/// How many of `lines` find one of their facts, and those that do not.
fn found(memory: &Memory, set: &Set, lines: &[(String, Vec<String>)]) -> Outcome<(usize, String)> {
    let (mut found, mut missed) = (0, Vec::new());
    for (line, wanted) in lines {
        let hits = memory.recall(line, Some(MemoryKind::Fact), FACTS);
        let one = hits.map_err(failed)?.iter().any(|hit| match &hit.entry {
            MemoryEntry::MemoryFact(fact) => wanted
                .iter()
                .any(|key| set.facts.get(key) == Some(&fact.text)),
            MemoryEntry::MemoryEpisode(_) => false,
        });
        found += usize::from(one);
        if !one {
            missed.push(format!("{line} [{}]", wanted.join(" ")));
        }
    }
    Ok((found, missed.join(" | ")))
}

fn quarter(took: &mut [f64], of: usize) -> f64 {
    took.sort_by(f64::total_cmp);
    took.get(took.len() * of / 100).copied().unwrap_or_default()
}

fn main() -> Outcome<()> {
    let model = std::env::args().nth(1).ok_or("usage: measure model.gguf")?;
    let at = Instant::now();
    let reader = Arc::new(Loaded(Reader::open(model.as_ref())?));
    println!("loaded in {:.0} ms", at.elapsed().as_secs_f64() * 1e3);
    let sets = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/recall");
    let mut languages = BTreeMap::new();
    for entry in std::fs::read_dir(sets)? {
        let path = entry?.path();
        if let (Some("tsv"), Some(name)) = (
            path.extension().and_then(|e| e.to_str()),
            path.file_stem().and_then(|n| n.to_str()),
        ) {
            languages.insert(name.to_owned(), read(&path)?);
        }
    }
    let here = |tag: &str| -> PathBuf {
        let name = format!("desk-meaning-measure-{tag}-{}", std::process::id());
        std::env::temp_dir().join(name)
    };
    let mut took = Vec::new();
    for (language, set) in &languages {
        let dir = here(language);
        let memory = memory(set, &dir)?;
        let words = found(&memory, set, &set.lines)?.0;
        memory.understand(reader.clone());
        let at = Instant::now();
        let mut texts = 0;
        while let read @ 1.. = memory.read_meanings(16).map_err(failed)? {
            texts += read;
        }
        let read = at.elapsed().as_secs_f64() * 1e3;
        for (line, _) in &set.lines {
            let at = Instant::now();
            let hits = memory.recall(line, Some(MemoryKind::Fact), FACTS);
            drop(hits.map_err(failed)?);
            took.push(at.elapsed().as_secs_f64() * 1e3);
        }
        let all = set.lines.len();
        let (meant, missed) = found(&memory, set, &set.lines)?;
        println!(
            "{language}: {} facts, {all} lines: by words {words} ({:.1} %), with the model {meant} ({:.1} %); {texts} texts read in {read:.0} ms",
            set.facts.len(),
            percent(words, all),
            percent(meant, all),
        );
        println!("  missed: {missed}");
        for (other, of) in &languages {
            let shared = |(line, keys): &(String, Vec<String>)| {
                let kept = keys.iter().filter(|key| set.facts.contains_key(*key));
                let kept: Vec<String> = kept.cloned().collect();
                (!kept.is_empty()).then(|| (line.clone(), kept))
            };
            let lines: Vec<_> = of.lines.iter().filter_map(shared).collect();
            if other != language && (language == "en" || (language == "ko" && other == "en")) {
                let (meant, _) = found(&memory, set, &lines)?;
                let share = percent(meant, lines.len());
                println!(
                    "  lines in {other}: {meant} of {} ({share:.1} %)",
                    lines.len()
                );
            }
        }
        if !set.asks.is_empty() {
            let turn = |key: &String| set.turns.get(key).map(|(asked, _)| asked.clone());
            let mut right = 0;
            for (line, wanted) in &set.asks {
                let turns = memory.earlier(line, &[], TURNS).map_err(failed)?;
                let wanted: Vec<_> = wanted.iter().filter_map(turn).collect();
                right += usize::from(turns.iter().any(|turn| wanted.contains(&turn.asked)));
            }
            println!(
                "  earlier turns: {right} of {} ({:.1} %) among {TURNS}",
                set.asks.len(),
                percent(right, set.asks.len())
            );
        }
        drop(memory);
        std::fs::remove_dir_all(dir)?;
    }
    println!(
        "ms per line, its model and its search: median {:.1}, p95 {:.1}",
        quarter(&mut took, 50),
        quarter(&mut took, 95)
    );
    sweep(&reader.0, &languages)
}

/// What each least score would give: how often the right one is told, and how many come with a line
/// that none bears on. Facts among eight, turns among one, two and three.
fn sweep(reader: &Reader, languages: &BTreeMap<String, Set>) -> Outcome<()> {
    let vectors = |texts: Vec<String>| -> Outcome<Vec<Vec<f32>>> {
        let all = texts.iter().map(|text| reader.vector(text));
        Ok(all.collect::<Result<_, _>>()?)
    };
    // For each line: how close each entry is, the closest first, and whether it is a right one.
    let mut ranked: [Vec<Vec<(f32, bool)>>; 4] = Default::default();
    for set in languages.values() {
        let facts: Vec<&String> = set.facts.keys().collect();
        let turns: Vec<&String> = set.turns.keys().collect();
        let of_facts = vectors(set.facts.values().cloned().collect())?;
        let of_turns = set.turns.values().map(|(a, b)| format!("{a}\n{b}"));
        let of_turns = vectors(of_turns.collect())?;
        let none: Vec<_> = set.none.iter().map(|line| (line.clone(), vec![])).collect();
        // A line that asks for a fact asks for no earlier turn.
        let idle = none.iter().chain(&set.lines);
        let idle: Vec<_> = idle.map(|(line, _)| (line.clone(), vec![])).collect();
        for (into, lines, keys, held) in [
            (0, &set.lines, &facts, &of_facts),
            (1, &none, &facts, &of_facts),
            (2, &set.asks, &turns, &of_turns),
            (3, &idle, &turns, &of_turns),
        ] {
            for (line, wanted) in lines.iter().filter(|_| !held.is_empty()) {
                let line = reader.vector(line)?;
                let mut row: Vec<_> = held
                    .iter()
                    .zip(keys)
                    .map(|(held, key)| (closeness(&line, held), wanted.contains(key)))
                    .collect();
                row.sort_by(|a, b| b.0.total_cmp(&a.0));
                ranked[into].push(row);
            }
        }
    }
    let told = |rows: &[Vec<(f32, bool)>], least: f32, most: usize| {
        let (mut right, mut all) = (0, 0);
        for row in rows {
            let told: Vec<_> = row.iter().take(most).filter(|(n, _)| *n >= least).collect();
            right += usize::from(told.iter().any(|(_, right)| *right));
            all += told.len();
        }
        (percent(right, rows.len()), percent(all, rows.len()) / 100.0)
    };
    for step in 1..=14u8 {
        let least = f32::from(step) * 0.05;
        let mut said = format!("least {least:.2}: facts");
        let (right, _) = told(&ranked[0], least, FACTS);
        let (_, idle) = told(&ranked[1], least, FACTS);
        said += &format!(" {right:.1} %, {idle:.1} on a line with none; turns");
        for most in 1..=3 {
            let (right, _) = told(&ranked[2], least, most);
            let (_, idle) = told(&ranked[3], least, most);
            said += &format!(" {most}: {right:.1} %, {idle:.2};");
        }
        println!("{said}");
    }
    Ok(())
}
