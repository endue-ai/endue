//! What the scoring examples share: the platform asked as the person whose token is given, each
//! question waited for, one with no answer asked again, and how long the answers took.

use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_intent::{Decision, DecisionRequest};
use desk_platform::{DECISION_WAIT, Platform, Tokens};

/// How long each example is waited for.
const SCORING_WAIT: Duration = Duration::from_secs(5);
/// How often one is asked about before it stays without an answer: the scoring is of what the model
/// picks, not of the way to it.
const TRIES: usize = 3;

struct Token(String);

impl Tokens for Token {
    fn token(&self) -> Option<String> {
        Some(self.0.clone())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

/// The relay, and how its answers came so far.
pub struct Relay {
    platform: Platform,
    /// How often it was asked.
    asked: usize,
    /// How long each answer took, in milliseconds.
    took: Vec<u128>,
    /// How many examples stayed without one.
    without: usize,
}

impl Relay {
    /// The relay asked with `DESK_ENDUE_TOKEN`; ends the program without one.
    pub fn from_env() -> Self {
        let token = std::env::var("DESK_ENDUE_TOKEN").unwrap_or_default();
        if token.is_empty() {
            eprintln!("set DESK_ENDUE_TOKEN to an endue ID access token");
            std::process::exit(2);
        }
        match Platform::from_env(Arc::new(Token(token))) {
            Ok(platform) => Self {
                platform,
                asked: 0,
                took: Vec::new(),
                without: 0,
            },
            Err(error) => {
                eprintln!("{error}");
                std::process::exit(2);
            }
        }
    }

    /// The answer to `request`, printed beside `said` with how long it took. Ends the program where the
    /// first example gets none: the others would not either.
    pub fn ask(&mut self, said: &str, request: &DecisionRequest) -> Decision {
        let mut answer = self.once(said, request);
        for _ in 1..TRIES {
            if matches!(answer, Decision::Undecided(_)) {
                answer = self.once(said, request);
            }
        }
        if let Decision::Undecided(no) = &answer {
            self.without += 1;
            if self.took.is_empty() {
                eprintln!("no answer: {}", no.reason);
                std::process::exit(3);
            }
        }
        answer
    }

    fn once(&mut self, said: &str, request: &DecisionRequest) -> Decision {
        let start = Instant::now();
        let answer = self
            .platform
            .decide_within(request, SCORING_WAIT)
            .unwrap_or_else(|error| Decision::undecided(&format!("error: {error}")));
        let ms = start.elapsed().as_millis();
        self.asked += 1;
        if matches!(answer, Decision::Decided(_)) {
            self.took.push(ms);
        }
        eprintln!("{said} {ms} ms -> {}", serde_json::json!(answer));
        answer
    }

    /// Print how long the answers took, how many came within the desk's own wait and how many examples
    /// have none.
    pub fn sum_up(mut self) {
        self.took.sort_unstable();
        let at = |share: usize| {
            let place = self.took.len() * share / 100;
            self.took.get(place).copied().unwrap_or_default()
        };
        let (half, most) = (at(50), at(90));
        let wait = DECISION_WAIT.as_millis();
        let within = self.took.iter().filter(|ms| **ms <= wait).count();
        let (asked, without) = (self.asked, self.without);
        eprintln!("took: median {half} ms, 90% {most} ms");
        eprintln!("within the desk's {wait} ms: {within} of {asked}; no answer for {without}");
    }
}
