//! The person's own rules for command lines: `allow npm test`, `ask docker`, `deny git push`, one a
//! line or between semicolons. A rule names the first words of a command. One that denies or asks
//! holds when any command of a line meets it; one that allows only when every command does, and the
//! line writes nothing by redirection and hides nothing.

use super::danger::Args;
use super::words::{OWN, base};
use super::{Line, Simple, Word, git};

/// What a rule says of a command.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Say {
    Allow,
    Ask,
    Deny,
}

/// The first words of a command and what is said of it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rule {
    pub say: Say,
    pub words: Vec<String>,
}

/// The rules `text` holds; a line that is none is left out.
pub fn rules(text: &str) -> Vec<Rule> {
    text.split(['\n', ';']).filter_map(rule).collect()
}

fn rule(line: &str) -> Option<Rule> {
    let mut words = line.split_whitespace();
    let say = match words
        .next()?
        .trim_end_matches(':')
        .to_ascii_lowercase()
        .as_str()
    {
        "allow" => Say::Allow,
        "ask" => Say::Ask,
        "deny" => Say::Deny,
        _ => return None,
    };
    let words: Vec<String> = words.map(str::to_owned).collect();
    (!words.is_empty()).then_some(Rule { say, words })
}

/// What `rules` say of `line`: the strictest that holds, or nothing.
pub fn ruled(line: &Line, rules: &[Rule]) -> Option<Say> {
    let strict = |say: Say| {
        let mut held = rules.iter().filter(|rule| rule.say == say);
        held.any(|rule| line.commands.iter().any(|command| any_way(rule, command)))
    };
    if strict(Say::Deny) {
        return Some(Say::Deny);
    }
    if strict(Say::Ask) {
        return Some(Say::Ask);
    }
    let allowed = |command: &Simple| {
        let own = |word: &Word| OWN.contains(&base(&word.text));
        command.words.first().is_none_or(own)
            || (rules.iter()).any(|rule| {
                rule.say == Say::Allow && command.sets.is_empty() && meets(rule, &command.words)
            })
    };
    let plain = !line.unclear && line.writes().next().is_none();
    let known = line
        .commands
        .iter()
        .any(|command| !command.words.is_empty());
    let every = line.commands.iter().all(|command| {
        let hides = command
            .words
            .iter()
            .any(|word| word.text.contains(['`']) || word.text.contains("$("));
        !hides && allowed(command)
    });
    (plain && known && every).then_some(Say::Allow)
}

/// Whether `rule` names `command`, also with git's own options between its words.
fn any_way(rule: &Rule, command: &Simple) -> bool {
    if meets(rule, &command.words) {
        return true;
    }
    let Some((first, rest)) = command.words.split_first() else {
        return false;
    };
    if base(&first.text) != "git" {
        return false;
    }
    let mut words = vec![first.clone()];
    words.extend(git::own(&Args(rest)).0.iter().cloned());
    meets(rule, &words)
}

/// Whether `words` begin with the rule's.
fn meets(rule: &Rule, words: &[Word]) -> bool {
    let mut wanted = rule.words.iter();
    let program = wanted.next().zip(words.first());
    program.is_some_and(|(wanted, word)| *wanted == word.text || wanted == base(&word.text))
        && words.len() >= rule.words.len()
        && wanted
            .zip(&words[1..])
            .all(|(wanted, word)| *wanted == word.text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn says(rules_text: &str, line: &str) -> Option<Say> {
        ruled(&Line::read(line), &rules(rules_text))
    }

    #[test]
    fn rules_are_read_from_lines_and_semicolons() {
        let read = rules("allow npm test; ask docker\nDENY: git push\n\nmaybe x\nallow\n");
        assert_eq!(read.len(), 3);
        assert_eq!(read[0].words, ["npm", "test"]);
        assert_eq!((read[1].say, read[2].say), (Say::Ask, Say::Deny));
        assert!(rules("").is_empty());
    }

    /// The settings page tells the person which of their lines are none, by the same lines.
    #[test]
    fn a_line_is_a_rule_here_as_on_the_settings_page() {
        let mut read = 0;
        for case in include_str!("rules_lines.txt").lines() {
            let (right, line) = match case.split_at_checked(1) {
                Some(("+", line)) => (true, line),
                Some(("-", line)) => (false, line),
                _ => continue,
            };
            let said = line.split(';').filter(|one| !one.trim().is_empty());
            assert_eq!(rules(line).len() == said.count(), right, "{line:?}");
            read += 1;
        }
        assert_eq!(read, 18);
    }

    #[test]
    fn a_rule_names_a_commands_first_words() {
        let all = "allow npm test; allow ls; deny git push; ask docker";
        assert_eq!(says(all, "npm test -- --watch=false"), Some(Say::Allow));
        assert_eq!(says(all, "npm testing"), None);
        assert_eq!(says(all, "npm"), None);
        assert_eq!(says(all, "/usr/local/bin/npm test"), Some(Say::Allow));
        assert_eq!(says(all, "git -C app push origin"), Some(Say::Deny));
        assert_eq!(says(all, "npm test && git push"), Some(Say::Deny));
        assert_eq!(says(all, "sh -c 'docker ps'"), Some(Say::Ask));
        assert_eq!(says(all, "ls && docker ps && git push"), Some(Say::Deny));
    }

    #[test]
    fn an_allowed_line_hides_nothing_and_writes_nothing() {
        let all = "allow npm test; allow cat";
        assert_eq!(says(all, "cd app && npm test | cat"), Some(Say::Allow));
        for line in [
            "npm test && rm -rf src",
            "npm test > out.txt",
            "npm test $(rm -rf src)",
            "cat `rm -rf src`",
            "PATH=/tmp npm test",
            "npm test 'open",
            "",
        ] {
            assert_eq!(says(all, line), None, "{line}");
        }
    }
}
