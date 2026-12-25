//! How long something takes, done several times over, as a row of a table: the middle one and the
//! slowest (`docs/qa/computer-latency.md`).

use std::time::{Duration, Instant};

const TIMES: usize = 7;

pub fn head(of: &str) {
    println!("| {of} | middle | slowest |\n| --- | --- | --- |");
}

/// Time `act`, with `before` out of the time in front of each; both are told which one it is.
pub fn row(name: &str, before: impl Fn(usize), act: impl Fn(usize)) {
    let mut took: Vec<Duration> = (0..TIMES)
        .map(|n| {
            before(n);
            let start = Instant::now();
            act(n);
            start.elapsed()
        })
        .collect();
    took.sort_unstable();
    let ms = |time: Duration| format!("{:.1} ms", time.as_secs_f64() * 1000.0);
    println!(
        "| {name} | {} | {} |",
        ms(took[TIMES / 2]),
        ms(took[TIMES - 1])
    );
    assert!(took[TIMES / 2] < Duration::from_secs(5), "{name}: {took:?}");
}
