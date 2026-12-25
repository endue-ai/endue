//! The model itself, when its file is here (`DESK_TURN_MODEL`): it loads through tract, hears a
//! made-up line, answers a likelihood, and takes well under the budget a line's end can spend.

use std::path::PathBuf;
use std::time::Instant;

use desk_turn::Turn;

fn model() -> Option<PathBuf> {
    std::env::var_os("DESK_TURN_MODEL").map(PathBuf::from)
}

#[test]
fn the_model_answers_a_likelihood_quickly() {
    let Some(path) = model() else {
        eprintln!("DESK_TURN_MODEL is not set: skipped");
        return;
    };
    let turn = Turn::open(&path).unwrap();
    let line: Vec<i16> = (0..32_000u16)
        .map(|i| i16::try_from(i % 2_000).unwrap() * 4 - 4_000)
        .collect();
    let mut took = Vec::new();
    for _ in 0..5 {
        let at = Instant::now();
        let ended = turn.ended(&line).unwrap();
        took.push(at.elapsed().as_millis());
        assert!((0.0..=1.0).contains(&ended), "{ended}");
    }
    took.sort_unstable();
    eprintln!("ms per line: {took:?}");
    assert!(took[2] < 300, "{took:?}");
}
