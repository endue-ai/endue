//! What a decision that picked nothing still says about the turn (ADR 0730). The decision model
//! answered for a line that goes to the brain: below the threshold, or `chat`. Its likeliest
//! actions are the commands the brain's turn offers first, so the tools the line needs are in the
//! turn even where the desk has more commands than a turn offers. A line it took for talk with
//! high confidence needs no command up front: the turn offers the desk's own two tools, with which
//! the brain finds and runs any command, and the turn is that much smaller and quicker.
//!
//! The same answer says which way the line goes and how much work it is (ADR 0799): a line it is
//! sure needs words alone goes to a brain that answers in words only, with no tool offered.

use crate::catalogue::Catalogue;
use crate::questions::{ACTION, CHAT, DEPTH, DEPTHS, WAY, WORDS};
use crate::wire::{ChoiceAnswer, Decision};

/// The least a choice's probability for its command to come first.
pub const LIKELY: f64 = 0.15;
/// At most this many commands come first.
pub const MOST: usize = 4;
/// From this confidence on, a line taken for talk is offered no command up front.
pub const TALK: f64 = 0.9;
/// From this confidence on, a line the model takes for words alone needs none of the desk's
/// things; until the scoring run records `way`, a fixed figure (ADR 0799).
pub const WORDS_SURE: f64 = 0.85;
/// From this confidence on, the model's `depth` is kept.
pub const DEPTH_SURE: f64 = 0.6;

/// How much work a line asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Depth {
    Light,
    Normal,
    Deep,
}

impl Depth {
    pub fn key(self) -> &'static str {
        match self {
            Depth::Light => DEPTHS[0],
            Depth::Normal => DEPTHS[1],
            Depth::Deep => DEPTHS[2],
        }
    }

    fn of(key: &str) -> Option<Self> {
        [Depth::Light, Depth::Normal, Depth::Deep]
            .into_iter()
            .find(|depth| depth.key() == key)
    }
}

/// The commands a turn offers first, likeliest first, whether the line is plainly talk, whether
/// it needs words alone, and how much work it is.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Hint {
    pub commands: Vec<String>,
    pub talk: bool,
    pub words: bool,
    pub depth: Option<Depth>,
}

fn sure(answer: Option<&ChoiceAnswer>, key: &str, at: f64) -> bool {
    answer.is_some_and(|a| a.choice == key && a.confidence.is_some_and(|c| c >= at))
}

/// What `decision` says about the turn of a line no pick took; none when it decided nothing.
pub fn hint(decision: &Decision, catalogue: &Catalogue) -> Option<Hint> {
    let Decision::Decided(decided) = decision else {
        return None;
    };
    let action = decided.answers.get(ACTION)?;
    let talk = action.choice == CHAT && action.confidence.is_some_and(|c| c >= TALK);
    let mut likely: Vec<(&str, f64)> = action
        .probabilities
        .iter()
        .flatten()
        .map(|(key, p)| (key.as_str(), *p))
        .collect();
    if action.choice != CHAT && !likely.iter().any(|(key, _)| *key == action.choice) {
        likely.push((action.choice.as_str(), action.confidence.unwrap_or(1.0)));
    }
    likely.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut commands = Vec::new();
    for (key, p) in likely {
        if commands.len() == MOST || p < LIKELY {
            break;
        }
        let Some(row) = catalogue.row(key).filter(|_| key != CHAT) else {
            continue;
        };
        if !commands.contains(&row.command) {
            commands.push(row.command.clone());
        }
    }
    let words = action.choice == CHAT && sure(decided.answers.get(WAY), WORDS, WORDS_SURE);
    let depth = decided
        .answers
        .get(DEPTH)
        .filter(|a| a.confidence.is_some_and(|c| c >= DEPTH_SURE))
        .and_then(|a| Depth::of(&a.choice));
    Some(Hint {
        commands,
        talk,
        words,
        depth,
    })
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;
    use crate::wire::{ChoiceAnswer, Decided, Undecided};

    fn decided(choice: &str, confidence: f64, probabilities: &[(&str, f64)]) -> Decision {
        let mut answers = BTreeMap::new();
        answers.insert(
            ACTION.to_owned(),
            ChoiceAnswer {
                choice: choice.to_owned(),
                confidence: Some(confidence),
                probabilities: Some(
                    probabilities
                        .iter()
                        .map(|(k, p)| ((*k).to_owned(), *p))
                        .collect(),
                ),
            },
        );
        Decision::Decided(Decided {
            decided: true,
            answers,
            model: "m".to_owned(),
            ms: 0,
        })
    }

    #[test]
    fn an_unsure_pick_puts_its_likeliest_commands_first() {
        let catalogue = Catalogue::builtin();
        let keys: Vec<String> = catalogue
            .rows
            .iter()
            .take(3)
            .map(|r| r.key.clone())
            .collect();
        let decision = decided(
            &keys[0],
            0.4,
            &[
                (&keys[0], 0.4),
                (&keys[1], 0.3),
                (CHAT, 0.2),
                (&keys[2], 0.05),
            ],
        );
        let hint = hint(&decision, &catalogue).unwrap();
        let command = |key: &str| catalogue.row(key).unwrap().command.clone();
        let mut want = vec![command(&keys[0])];
        if command(&keys[1]) != want[0] {
            want.push(command(&keys[1]));
        }
        assert_eq!(hint.commands, want);
        assert!(!hint.talk);
    }

    #[test]
    fn a_line_plainly_talk_needs_no_command_up_front() {
        let catalogue = Catalogue::builtin();
        let hint = hint(&decided(CHAT, 0.95, &[(CHAT, 0.95)]), &catalogue).unwrap();
        assert!(hint.talk);
        assert!(hint.commands.is_empty());
        let unsure = super::hint(&decided(CHAT, 0.6, &[(CHAT, 0.6)]), &catalogue).unwrap();
        assert!(!unsure.talk);
        let none = Decision::Undecided(Undecided {
            decided: false,
            reason: "timeout".to_owned(),
            ms: 0,
        });
        assert_eq!(super::hint(&none, &catalogue), None);
    }

    fn with(decision: Decision, name: &str, choice: &str, confidence: f64) -> Decision {
        let Decision::Decided(mut decided) = decision else {
            return decision;
        };
        let answer = ChoiceAnswer {
            choice: choice.to_owned(),
            confidence: Some(confidence),
            probabilities: None,
        };
        decided.answers.insert(name.to_owned(), answer);
        Decision::Decided(decided)
    }

    #[test]
    fn a_line_sure_to_need_words_alone_says_so() {
        let catalogue = Catalogue::builtin();
        let talk = with(decided(CHAT, 0.7, &[]), WAY, WORDS, 0.9);
        assert!(hint(&talk, &catalogue).unwrap().words);
        // Not sure enough, or the desk's things, or a row picked: not words alone.
        let unsure = with(decided(CHAT, 0.7, &[]), WAY, WORDS, 0.6);
        assert!(!hint(&unsure, &catalogue).unwrap().words);
        let things = with(decided(CHAT, 0.95, &[]), WAY, crate::THINGS, 0.95);
        assert!(!hint(&things, &catalogue).unwrap().words);
        let row = catalogue.rows[0].key.clone();
        let picked = with(decided(&row, 0.5, &[]), WAY, WORDS, 0.95);
        assert!(!hint(&picked, &catalogue).unwrap().words);
    }

    #[test]
    fn a_sure_depth_is_kept() {
        let catalogue = Catalogue::builtin();
        let deep = with(decided(CHAT, 0.9, &[]), DEPTH, "deep", 0.8);
        assert_eq!(hint(&deep, &catalogue).unwrap().depth, Some(Depth::Deep));
        let light = with(decided(CHAT, 0.9, &[]), DEPTH, "light", 0.61);
        assert_eq!(hint(&light, &catalogue).unwrap().depth, Some(Depth::Light));
        let unsure = with(decided(CHAT, 0.9, &[]), DEPTH, "deep", 0.4);
        assert_eq!(hint(&unsure, &catalogue).unwrap().depth, None);
        assert_eq!(
            hint(&decided(CHAT, 0.9, &[]), &catalogue).unwrap().depth,
            None
        );
    }
}
