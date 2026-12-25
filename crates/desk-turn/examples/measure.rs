//! How the model hears a set of lines, and how long each takes, as ADR 0880 measured it:
//! `cargo run -p desk-turn --release --example measure -- model.onnx lines.tsv`. Each line of the
//! list is `lang<TAB>ended<TAB>file.wav` (`ended` is `true` or `false`; the file mono LINEAR16 at
//! 16 kHz); it prints each line's likelihood, then per language how many it heard right at 0.5.

use std::collections::BTreeMap;
use std::time::Instant;

use desk_turn::Turn;

fn wav(path: &str) -> Result<Vec<i16>, String> {
    let b = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    let word = |at: usize| -> Option<u32> {
        Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?))
    };
    let mut at = 12;
    while let (Some(id), Some(len)) = (b.get(at..at + 4), word(at + 4)) {
        let len = usize::try_from(len).map_err(|e| e.to_string())?;
        if id == b"fmt " {
            let mono16k = b.get(at + 10..at + 16) == Some(&[1, 0, 0x80, 0x3e, 0, 0][..]);
            if !mono16k || b.get(at + 22..at + 24) != Some(&[16, 0][..]) {
                return Err(format!("{path}: not mono LINEAR16 at 16 kHz"));
            }
        }
        if id == b"data" {
            let data = b
                .get(at + 8..(at + 8 + len).min(b.len()))
                .unwrap_or_default();
            return Ok(data
                .as_chunks::<2>()
                .0
                .iter()
                .map(|c| i16::from_le_bytes(*c))
                .collect());
        }
        at += 8 + len + (len & 1);
    }
    Err(format!("{path}: no data"))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let [_, model, list] = args.as_slice() else {
        return Err("usage: measure model.onnx lines.tsv".into());
    };
    let turn = Turn::open(model.as_ref())?;
    let mut right: BTreeMap<String, (u32, u32)> = BTreeMap::new();
    let mut took = Vec::new();
    for row in std::fs::read_to_string(list)?.lines() {
        let [lang, ended, file] = row.split('\t').collect::<Vec<_>>()[..] else {
            continue;
        };
        let samples = wav(file)?;
        let at = Instant::now();
        let p = turn.ended(&samples)?;
        took.push(at.elapsed().as_secs_f64() * 1_000.0);
        println!("{lang}\t{ended}\t{p:.6}\t{file}");
        let entry = right.entry(lang.to_owned()).or_default();
        entry.0 += u32::from((p >= 0.5) == (ended == "true"));
        entry.1 += 1;
    }
    took.sort_by(f64::total_cmp);
    let at = |q: usize| took.get(took.len() * q / 100).copied().unwrap_or_default();
    eprintln!("ms per line: median {:.1}, p95 {:.1}", at(50), at(95));
    for (lang, (good, all)) in right {
        eprintln!(
            "{lang}\t{all}\t{:.2}%",
            f64::from(good) * 100.0 / f64::from(all)
        );
    }
    Ok(())
}
