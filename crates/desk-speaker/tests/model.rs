//! The model on recorded voices. It needs the model file (`DESK_SPEAKER_MODEL`) and a set of
//! recordings laid out as the measurement's (`DESK_SPEAKER_SET`, see `examples/measure`); where
//! either is missing it says so and passes, as CI has neither. The measurement runs it.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;
use std::path::{Path, PathBuf};

use desk_speaker::{CHECK_MS, Error, LEARN_MS, Speaker, THRESHOLD, score, voice};

#[path = "../examples/measure/wav.rs"]
mod wav;

fn given(var: &str) -> Option<PathBuf> {
    let path = PathBuf::from(std::env::var_os(var)?);
    path.exists().then_some(path)
}

fn wavs(dir: &Path) -> Vec<Vec<i16>> {
    let mut paths: Vec<PathBuf> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .collect();
    paths.sort();
    paths
        .iter()
        .filter(|p| p.extension().is_some_and(|e| e == "wav"))
        .map(|p| wav::read(p))
        .collect()
}

#[test]
fn lines_of_a_learned_voice_pass_and_other_voices_do_not() {
    let (Some(model), Some(set)) = (given("DESK_SPEAKER_MODEL"), given("DESK_SPEAKER_SET")) else {
        eprintln!("DESK_SPEAKER_MODEL and DESK_SPEAKER_SET are not set: skipped");
        return;
    };
    let speaker = Speaker::open(&model).unwrap();
    let mut targets: Vec<PathBuf> = fs::read_dir(set.join("targets"))
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .collect();
    targets.sort();
    for target in &targets {
        let sayings: Vec<Vec<f32>> = wavs(&target.join("enroll"))
            .iter()
            .map(|s| speaker.print(s, LEARN_MS).unwrap())
            .collect();
        let learned = voice(&sayings).unwrap();
        for line in wavs(&target.join("test")) {
            let s = score(&learned, &speaker.print(&line, CHECK_MS).unwrap());
            assert!(
                s >= THRESHOLD,
                "{}: its own line scored {s}",
                target.display()
            );
        }
        for other in targets.iter().filter(|o| *o != target) {
            for line in wavs(&other.join("test")) {
                let s = score(&learned, &speaker.print(&line, CHECK_MS).unwrap());
                assert!(
                    s < THRESHOLD,
                    "{}: {} scored {s}",
                    target.display(),
                    other.display()
                );
            }
        }
    }
    assert_eq!(
        speaker.print(&[0; 16_000], CHECK_MS),
        Err(Error::Short),
        "silence is no voice"
    );
}
