//! The person's own words about Eris's memory (ADR 0619), answered before anything else on the
//! quick path: "기억해: …" / "remember: …" keeps the rest as the person's fact at any approval level,
//! since the line is their own act, and "그거 잊어" / "forget that" forgets the fact kept or edited
//! last, when that was in the last 15 minutes. Neither reaches the brain; any other line goes on.

use std::cmp::Reverse;

use desk_bridge::{BrainTurnKind, MemoryEntry, MemoryFact, MemoryKind};

use crate::conversation_sink::Sink;
use crate::handler::Core;
use crate::time::parse_rfc3339;

/// How long "그거" still names the fact kept last, in seconds.
const RECENT: i64 = 15 * 60;
/// The facts looked at for the one kept or edited last.
const LOOKED_AT: usize = 50;
/// The longest part of a forgotten fact she repeats.
const SHOWN: usize = 60;

/// The openings that keep the rest, longest first, each before a mark (`MARKS`).
const KEEP: &[&str] = &[
    "기억해 두세요",
    "기억해 주세요",
    "기억해 둬",
    "기억해 줘",
    "기억해 놔",
    "기억해둬",
    "기억해줘",
    "기억해놔",
    "기억해",
    "please remember",
    "remember this",
    "remember that",
    "remember",
];
const MARKS: &[char] = &[':', '：', ',', '，', '.', '。'];
/// "그거 잊어": what may come before the verb, and the verb's forms, without spaces.
const THAT: &[&str] = &[
    "방금기억한거",
    "방금말한거",
    "방금그거",
    "방금거",
    "그거",
    "그건",
    "그것",
    "",
];
const FORGET: &[&str] = &[
    "잊어",
    "잊어줘",
    "잊어버려",
    "잊어버려줘",
    "잊어주세요",
    "잊으세요",
];
const FORGET_EN: &[&str] = &[
    "forget that",
    "forget it",
    "please forget that",
    "please forget it",
    "forget that please",
    "forget it please",
];

/// What a line asks of memory.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Ask {
    Keep(String),
    ForgetThat,
}

/// The ask of `line`, if it is one: an opening and a mark before the fact, or a forget line.
pub(crate) fn ask(line: &str) -> Option<Ask> {
    let line = line.trim();
    for opening in KEEP {
        let Some(head) = line.get(..opening.len()) else {
            continue;
        };
        if !head.eq_ignore_ascii_case(opening) {
            continue;
        }
        let rest = line[opening.len()..].trim_start();
        let Some(text) = rest.strip_prefix(MARKS) else {
            continue;
        };
        let text = text.trim();
        return (!text.is_empty()).then(|| Ask::Keep(text.to_owned()));
    }
    let plain: String = line
        .trim_end_matches(['.', '!', '?', '~', '。', '！', '？'])
        .to_lowercase();
    let bare: String = plain.chars().filter(|c| !c.is_whitespace()).collect();
    let korean = THAT.iter().any(|that| {
        bare.strip_prefix(that)
            .is_some_and(|verb| FORGET.contains(&verb))
    });
    let spaced = plain.replace(',', " ");
    let english = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    (korean || FORGET_EN.contains(&english.as_str())).then_some(Ask::ForgetThat)
}

impl Core {
    /// Answer the person's line of turn `turn` when it is about her memory: `true` when it was.
    pub(crate) fn memory_line(&self, turn: &str, line: &str) -> bool {
        let Some(ask) = ask(line) else {
            return false;
        };
        let korean = desk_intent::language_of(line) == "ko";
        let said = match ask {
            Ask::Keep(text) => match self.keep_for_person(&text) {
                Ok(_) if korean => "기억해 둘게요.".to_owned(),
                Ok(_) => "I'll remember that.".to_owned(),
                Err(_) => return false,
            },
            Ask::ForgetThat => {
                let Some(fact) = self.kept_lately() else {
                    return false;
                };
                if !self.forget_for_person(&fact.id).unwrap_or(false) {
                    return false;
                }
                let shown = clipped(&fact.text);
                if korean {
                    format!("잊었어요: “{shown}”")
                } else {
                    format!("Forgot “{shown}”.")
                }
            }
        };
        let sink = Sink::new(self.events(), turn);
        sink.publish(BrainTurnKind::Started, None);
        sink.publish(BrainTurnKind::Delta, Some(&said));
        sink.publish(BrainTurnKind::Completed, None);
        true
    }

    /// The fact kept or edited last (the newer of two in one second), when that was in the last 15
    /// minutes.
    fn kept_lately(&self) -> Option<MemoryFact> {
        let page = self
            .memory()?
            .list(Some(MemoryKind::Fact), LOOKED_AT, None)
            .ok()?;
        let when = |fact: &MemoryFact| parse_rfc3339(fact.updated.as_deref().unwrap_or(&fact.at));
        let last = page
            .entries
            .into_iter()
            .filter_map(|entry| match entry {
                MemoryEntry::MemoryFact(fact) => when(&fact).map(|at| (at, fact)),
                MemoryEntry::MemoryEpisode(_) => None,
            })
            .min_by_key(|(at, _)| Reverse(*at))?;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?;
        let now = i64::try_from(now.as_secs()).ok()?;
        (now - last.0 <= RECENT).then_some(last.1)
    }
}

/// A fact as she repeats it: at most `SHOWN` characters.
fn clipped(text: &str) -> String {
    if text.chars().count() <= SHOWN {
        return text.to_owned();
    }
    text.chars().take(SHOWN - 1).collect::<String>() + "…"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_opening_and_a_mark_keep_the_rest() {
        let keep = |text: &str| Some(Ask::Keep(text.to_owned()));
        assert_eq!(ask("기억해: 회의록은 Notion에"), keep("회의록은 Notion에"));
        assert_eq!(ask("기억해 둬, 커피는 디카페인"), keep("커피는 디카페인"));
        assert_eq!(
            ask("Remember: I take my coffee black."),
            keep("I take my coffee black.")
        );
        assert_eq!(
            ask("remember this, standups are at 10"),
            keep("standups are at 10")
        );
        assert_eq!(ask("기억해?"), None, "a question is not a fact");
        assert_eq!(ask("기억해:   "), None);
        assert_eq!(
            ask("Remember that I prefer pnpm"),
            None,
            "no mark: the brain's"
        );
        assert_eq!(ask("내 사무실이 3층이라는 거 기억해 둬"), None);
        assert_eq!(ask("Remembering: no"), None);
    }

    #[test]
    fn forget_lines_name_the_fact_just_kept() {
        for line in [
            "그거 잊어",
            "그거 잊어 줘.",
            "방금 거 잊어버려",
            "잊어버려",
            "Forget that.",
            "forget it, please",
        ] {
            assert_eq!(ask(line), Some(Ask::ForgetThat), "{line}");
        }
        for line in [
            "그거 잊어도 돼?",
            "잊어버린 거 찾아 줘",
            "forget about the meeting",
        ] {
            assert_eq!(ask(line), None, "{line}");
        }
    }
}
