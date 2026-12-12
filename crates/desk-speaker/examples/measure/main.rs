//! False accepts and false rejects of the voice check on recorded voices (ADR 0613).
//!
//! `cargo run -p desk-speaker --release --example measure -- <model.onnx> <set>`
//!
//! `<set>/targets/<voice>/enroll/*.wav` are the sayings a voice is learned from and
//! `<set>/targets/<voice>/test/*.wav` its own lines; `<set>/others/<voice>/*.wav` are voices that
//! are never learned. 16-bit WAV, any rate (taken to 16 kHz). Every target's lines are checked
//! against its voice (genuine), and every other voice's lines against it (impostor), whole and cut
//! into the speech lengths of short answers.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::print_stdout)]

use std::fs;
use std::path::{Path, PathBuf};

use desk_speaker::{RATE, Speaker, THRESHOLD, score, trimmed, voice};
use wav::read;

mod wav;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (model, set) = (Path::new(&args[1]), Path::new(&args[2]));
    let speaker = Speaker::open(model).expect("the model loads");
    let targets = voices(&set.join("targets"));
    let others = voices(&set.join("others"));
    let mut prints = Vec::new();
    for (name, dir) in &targets {
        let sayings: Vec<Vec<f32>> = wavs(&dir.join("enroll"))
            .iter()
            .map(|path| speaker.print(&read(path), 1).expect("an enrolment saying"))
            .collect();
        prints.push((name.clone(), voice(&sayings).unwrap()));
    }
    println!("model {}", model.file_name().unwrap().to_string_lossy());
    println!(
        "{} learned voices, {} other voices, threshold {THRESHOLD}",
        targets.len(),
        others.len()
    );
    for length in [None, Some(2.0), Some(1.5), Some(1.0)] {
        let heard = |dir: &Path| -> Vec<Vec<f32>> {
            let pieces = wavs(dir)
                .iter()
                .flat_map(|path| cut(&read(path), length))
                .collect::<Vec<_>>();
            pieces
                .iter()
                .filter_map(|line| speaker.embed(line).ok())
                .collect()
        };
        let own: Vec<(String, Vec<Vec<f32>>)> = targets
            .iter()
            .map(|(name, dir)| (name.clone(), heard(&dir.join("test"))))
            .collect();
        let strangers: Vec<Vec<f32>> = others.iter().flat_map(|(_, dir)| heard(dir)).collect();
        let mut genuine = Vec::new();
        let mut impostor = Vec::new();
        for (name, print) in &prints {
            for (other, lines) in &own {
                for line in lines {
                    let s = score(print, line);
                    if other == name {
                        genuine.push(s)
                    } else {
                        impostor.push(s)
                    }
                }
            }
            impostor.extend(strangers.iter().map(|line| score(print, line)));
        }
        report(length, &genuine, &impostor);
    }
}

fn report(length: Option<f32>, genuine: &[f32], impostor: &[f32]) {
    let share = |n: usize, of: usize| 100.0 * n as f32 / of.max(1) as f32;
    let far = |t: f32| share(impostor.iter().filter(|&&s| s >= t).count(), impostor.len());
    let frr = |t: f32| share(genuine.iter().filter(|&&s| s < t).count(), genuine.len());
    let (mut eer, mut at) = (f32::MAX, 0.0);
    for i in 0..=1_000 {
        let t = -0.2 + 1.2 * i as f32 / 1_000.0;
        let gap = (far(t) - frr(t)).abs();
        if gap < eer {
            eer = gap;
            at = t;
        }
    }
    let max = |v: &[f32]| v.iter().copied().fold(f32::MIN, f32::max);
    let min = |v: &[f32]| v.iter().copied().fold(f32::MAX, f32::min);
    let what = length.map_or("whole lines".to_owned(), |s| format!("{s} s of speech"));
    println!(
        "{what}: {} genuine, {} impostor | at {THRESHOLD}: false accept {:.2}%, false reject {:.1}% | equal error {:.1}% at {at:.2} | genuine lowest {:.2}, impostor highest {:.2}",
        genuine.len(),
        impostor.len(),
        far(THRESHOLD),
        frr(THRESHOLD),
        (far(at) + frr(at)) / 2.0,
        min(genuine),
        max(impostor),
    );
}

/// The speech of `line` whole, or cut into pieces `seconds` long.
fn cut(line: &[i16], seconds: Option<f32>) -> Vec<Vec<f32>> {
    let floats: Vec<f32> = line.iter().map(|&s| f32::from(s) / 32_768.0).collect();
    let speech = trimmed(&floats);
    match seconds {
        None => vec![speech.to_vec()],
        Some(s) => speech
            .chunks_exact((s * RATE as f32) as usize)
            .map(<[f32]>::to_vec)
            .collect(),
    }
}

fn voices(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut found: Vec<(String, PathBuf)> = fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.path().is_dir())
                .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
                .collect()
        })
        .unwrap_or_default();
    found.sort();
    found
}

fn wavs(dir: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(dir)
        .map(|entries| entries.flatten().map(|e| e.path()).collect())
        .unwrap_or_default();
    found.retain(|p| p.extension().is_some_and(|e| e == "wav"));
    found.sort();
    found
}
