//! What a decision that picked nothing still says about the turn (ADR 0730). The decision model
//! answered for a line that goes to the brain: below the threshold, or `chat`. Its likeliest
//! actions are the commands the brain's turn offers first, so the tools the line needs are in the
//! turn even where the desk has more commands than a turn offers. A line it took for talk with
//! high confidence needs no command up front: the turn offers the desk's own two tools, with which
//! the brain finds and runs any command, and the turn is that much smaller and quicker.

use crate::catalogue::Catalogue;
use crate::questions::{ACTION, CHAT};
use crate::wire::Decision;

/// The least a choice's probability for its command to come first.
pub const LIKELY: f64 = 0.15;
/// At most this many commands come first.
pub const MOST: usize = 4;
/// From this confidence on, a line taken for talk is offered no command up front.
pub const TALK: f64 = 0.9;

/// The commands a turn offers first, likeliest first, and whether the line is plainly talk.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Hint {
    pub commands: Vec<String>,
    pub talk: bool,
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
    Some(Hint { commands, talk })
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
}
