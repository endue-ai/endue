//! How long one turn may go on before it ends in what she has so far. Every turn has so many calls
//! (ADR 0459). One that works in a folder has more, for reading, changing and trying take many, and
//! has minutes and tokens beside them, all as the person set them (ADR 0893); the time she waits for
//! the person does not count. Shortly before one of them is reached she reads so with a result, once,
//! and leaves the work in a state that holds. Once it is, her last words say how far she got, and the
//! person has her go on from there or not.

use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::conversation_tools::Tools;
use crate::eris_lines::{LAST_ANSWER, MAX_STEPS};

/// What a turn may take, as it is now: a turn may be given a folder while it runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Limits {
    pub(crate) steps: usize,
    pub(crate) time: Option<Duration>,
    pub(crate) tokens: Option<u64>,
    /// The turn works in a folder, and the limits are the person's: she is told of them.
    pub(crate) work: bool,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            steps: MAX_STEPS,
            time: None,
            tokens: None,
            work: false,
        }
    }
}

/// What a turn has taken so far.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct Spent {
    pub(super) steps: usize,
    pub(super) time: Duration,
    pub(super) tokens: u64,
}

/// Why a turn makes no further call.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum End {
    /// The same call failed again and again.
    Failing,
    Steps(usize),
    Minutes(u64),
    Tokens(u64),
}

impl Limits {
    /// The limits a turn goes by once they are `now`: one that worked in a folder keeps them when
    /// the folder is gone, so what it did there does not end it at once.
    pub(super) fn then(self, now: Self) -> Self {
        if self.work && !now.work { self } else { now }
    }

    /// The limit `spent` has reached.
    pub(super) fn reached(&self, spent: &Spent) -> Option<End> {
        if spent.steps >= self.steps {
            return Some(End::Steps(self.steps));
        }
        if let Some(time) = self.time.filter(|time| spent.time >= *time) {
            return Some(End::Minutes(time.as_secs() / 60));
        }
        let tokens = self.tokens.filter(|tokens| spent.tokens >= *tokens)?;
        Some(End::Tokens(tokens))
    }

    /// What she reads once nine tenths of a limit of her work are gone.
    pub(super) fn near(&self, spent: &Spent) -> Option<String> {
        if !self.work {
            return None;
        }
        let mut left = Vec::new();
        if spent.steps >= self.steps - self.steps / 10 {
            let more = self.steps.saturating_sub(spent.steps);
            left.push(format!("{more} more calls"));
        }
        if let Some(time) = self.time
            && spent.time >= time - time / 10
        {
            let more = time.saturating_sub(spent.time).as_secs().div_ceil(60);
            left.push(format!("about {more} more minutes"));
        }
        if let Some(tokens) = self.tokens
            && spent.tokens >= tokens - tokens / 10
        {
            let more = tokens.saturating_sub(spent.tokens);
            left.push(format!("about {more} more tokens"));
        }
        (!left.is_empty()).then(|| {
            format!(
                "[This request has {} left. Bring what you are at to a state that holds and check \
                 it, start nothing new, then say what is done and what is left.]",
                left.join(" and ")
            )
        })
    }
}

impl End {
    /// What the brain reads before the person's line when it is asked for its last words.
    pub(super) fn last_words(self, limits: &Limits) -> String {
        let limit = match self {
            End::Steps(steps) => format!("{steps} calls"),
            End::Minutes(minutes) => format!("{minutes} minutes"),
            End::Tokens(tokens) => format!("{tokens} tokens"),
            End::Failing => return LAST_ANSWER.to_owned(),
        };
        if !limits.work {
            return LAST_ANSWER.to_owned();
        }
        format!(
            "[You may call no more tools for the line below: the work on it reached the {limit} the \
             person allows one request. Say briefly what you have done for it and in which files, \
             what you checked, the state you leave it in, and what is left to do. Never say that \
             something is done when it is not. End by saying that you stopped at that limit and go \
             on when they tell you to.]\n[The person says:]\n"
        )
    }
}

/// A turn on its way to its limits: how many calls it made, and how long it works.
pub(super) struct Pace<'a> {
    tools: Option<&'a Arc<dyn Tools>>,
    turn: &'a str,
    limits: Limits,
    since: Instant,
    /// How long it had waited for the person by then.
    waited: Duration,
    calls: usize,
    told: bool,
}

impl<'a> Pace<'a> {
    pub(super) fn new(tools: Option<&'a Arc<dyn Tools>>, turn: &'a str) -> Self {
        Self {
            tools,
            turn,
            limits: Limits::default(),
            since: Instant::now(),
            waited: tools.map_or(Duration::ZERO, |tools| tools.waited(turn)),
            calls: 0,
            told: false,
        }
    }

    fn spent(&self, tokens: u64) -> Spent {
        let waited = (self.tools).map_or(Duration::ZERO, |tools| tools.waited(self.turn));
        let waited = waited.saturating_sub(self.waited);
        Spent {
            steps: self.calls,
            time: self.since.elapsed().saturating_sub(waited),
            tokens,
        }
    }

    /// The limit the turn has reached, once it took `tokens`.
    pub(super) fn end(&mut self, tokens: u64) -> Option<End> {
        if let Some(tools) = self.tools {
            self.limits = self.limits.then(tools.limits(self.turn));
        }
        self.limits.reached(&self.spent(tokens))
    }

    /// How many more calls it may make.
    pub(super) fn room(&self) -> usize {
        self.limits.steps.saturating_sub(self.calls)
    }

    pub(super) fn made(&mut self, calls: usize) {
        self.calls += calls;
    }

    /// What she reads when little is left, once.
    pub(super) fn warning(&mut self, tokens: u64) -> Option<String> {
        let said = self.limits.near(&self.spent(tokens));
        let said = said.filter(|_| !self.told);
        self.told |= said.is_some();
        said
    }

    pub(super) fn last_words(&self, end: End) -> String {
        end.last_words(&self.limits)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use desk_brain::ToolCall;
    use serde_json::Value;

    use super::*;

    const MINUTE: Duration = Duration::from_secs(60);

    fn work() -> Limits {
        Limits {
            steps: 200,
            time: Some(60 * MINUTE),
            tokens: Some(1_000_000),
            work: true,
        }
    }

    fn spent(steps: usize, minutes: u32, tokens: u64) -> Spent {
        Spent {
            steps,
            time: minutes * MINUTE,
            tokens,
        }
    }

    #[test]
    fn a_turn_ends_at_the_first_limit_it_reaches() {
        let limits = work();
        assert_eq!(limits.reached(&spent(199, 59, 999_999)), None);
        assert_eq!(limits.reached(&spent(200, 0, 0)), Some(End::Steps(200)));
        assert_eq!(limits.reached(&spent(3, 60, 0)), Some(End::Minutes(60)));
        let end = limits.reached(&spent(3, 1, 1_000_000));
        assert_eq!(end, Some(End::Tokens(1_000_000)));
        // An ordinary turn has its calls alone.
        let usual = Limits::default();
        assert_eq!(usual.reached(&spent(MAX_STEPS - 1, 900, u64::MAX)), None);
        let end = usual.reached(&spent(MAX_STEPS, 0, 0));
        assert_eq!(end, Some(End::Steps(MAX_STEPS)));
    }

    #[test]
    fn what_is_left_is_said_from_nine_tenths_on() {
        let limits = work();
        assert_eq!(limits.near(&spent(179, 53, 899_999)), None);
        let said = limits.near(&spent(180, 0, 0)).unwrap();
        assert!(said.contains("has 20 more calls left"), "{said}");
        let said = limits.near(&spent(199, 54, 900_000)).unwrap();
        assert!(
            said.contains("1 more calls and about 6 more minutes and about 100000 more tokens"),
            "{said}"
        );
        // Nobody set the limit of an ordinary turn, and it is told of none.
        assert_eq!(Limits::default().near(&spent(49, 900, 0)), None);
        let least = Limits {
            steps: 10,
            ..work()
        };
        assert_eq!(least.near(&spent(8, 0, 0)), None);
        assert!(least.near(&spent(9, 0, 0)).is_some());
    }

    #[test]
    fn her_last_words_name_the_limit_of_the_work_alone() {
        let words = End::Minutes(60).last_words(&work());
        assert!(
            words.contains("no more tools") && words.contains("the 60 minutes"),
            "{words}"
        );
        assert!(words.ends_with("[The person says:]\n"));
        assert_eq!(End::Failing.last_words(&work()), LAST_ANSWER);
        let usual = Limits::default();
        assert_eq!(End::Steps(MAX_STEPS).last_words(&usual), LAST_ANSWER);
    }

    /// A desk whose person has kept the turn waiting so long so far, and gives its work an instant.
    struct Waiting(Mutex<Duration>);

    impl Tools for Waiting {
        fn run(&self, _: &str, _: &ToolCall) -> (Value, bool) {
            unreachable!("no call is made")
        }

        fn limits(&self, _: &str) -> Limits {
            Limits {
                time: Some(Duration::from_millis(1)),
                ..work()
            }
        }

        fn waited(&self, _: &str) -> Duration {
            *self.0.lock().unwrap()
        }
    }

    #[test]
    fn the_time_she_waits_for_the_person_is_no_time_of_her_work() {
        let person = Arc::new(Waiting(Mutex::new(MINUTE)));
        let tools: Arc<dyn Tools> = person.clone();
        let mut pace = Pace::new(Some(&tools), "t-1");
        std::thread::sleep(Duration::from_millis(5));
        *person.0.lock().unwrap() = 2 * MINUTE;
        assert_eq!(pace.end(0), None);
        assert_eq!(pace.warning(0), None);
        // The minute it had waited before it began takes nothing off.
        *person.0.lock().unwrap() = MINUTE;
        assert!(pace.warning(0).is_some());
        assert_eq!(pace.warning(0), None, "told once");
        assert_eq!(pace.end(0), Some(End::Minutes(0)));
    }

    #[test]
    fn a_folder_taken_back_leaves_the_turn_the_limits_it_had() {
        let usual = Limits::default();
        assert_eq!(usual.then(work()), work());
        assert_eq!(work().then(usual), work());
        let fewer = Limits {
            steps: 50,
            ..work()
        };
        assert_eq!(work().then(fewer), fewer);
    }
}
