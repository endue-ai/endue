//! A room in memory, for tests here and in the crates above: what a microphone hears of a loudspeaker.
//! Every sample sums each of its echoes, 1,600 in the echo tests. So the sum is here, where tests are
//! optimized, and not among the tests of `desk-core`, where they are not (`Cargo.toml`, ADR 0927).

/// A room, by its echoes.
pub struct Room {
    /// (samples ago, gain) of every echo, the direct sound among them.
    echoes: Vec<(usize, f32)>,
    history: Vec<f32>,
    at: usize,
}

impl Room {
    pub fn new(echoes: Vec<(usize, f32)>) -> Self {
        let longest = echoes.iter().map(|&(ago, _)| ago).max().unwrap_or(0);
        Self {
            echoes,
            history: vec![0.0; longest + 1],
            at: 0,
        }
    }

    /// What the microphone hears of `played`, one sample at a time.
    pub fn hear(&mut self, played: &[f32]) -> Vec<f32> {
        let len = self.history.len();
        played
            .iter()
            .map(|&x| {
                self.at = (self.at + 1) % len;
                self.history[self.at] = x;
                let at = self.at + len;
                self.echoes
                    .iter()
                    .map(|&(ago, gain)| gain * self.history[(at - ago) % len])
                    .sum()
            })
            .collect()
    }
}
