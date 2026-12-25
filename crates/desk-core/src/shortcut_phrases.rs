//! The person's own words for a shortcut (ADR 0640): a phrase they gave it ("영화 모드"), or its
//! name with a word that runs it ("Morning 실행해", "run morning"). A line is compared as the person
//! may say it: lowercase, without punctuation or spaces (a recogniser puts spaces anywhere), and
//! without the request words Korean and English wrap it in ("해 줘", "please"). Only words come
//! off, never on. A phrase wins over a name; a line two shortcuts claim names none, so it goes on
//! to the grammar and the brain.

use crate::shortcut_chosen::Chosen;

/// English request words: dropped wherever they stand, before the line, after it.
const EN_DROP: &[&str] = &["please"];
const EN_LEAD: &[&str] = &[
    "can you",
    "could you",
    "would you",
    "will you",
    "i want you to",
    "hey eris",
];
const EN_TAIL: &[&str] = &["for me", "now"];
/// Korean request words, compared without spaces: dropped anywhere, after the line.
const KO_DROP: &[&str] = &["좀", "제발"];
const KO_TAIL: &[&str] = &[
    "해주실래요",
    "해줄래요",
    "해주세요",
    "부탁해요",
    "부탁해",
    "주실래요",
    "줄래요",
    "주세요",
    "줄래",
    "줘요",
    "줘",
];
/// Words that run a shortcut named in the line: English before the name, Korean after it.
const EN_RUN: &[&str] = &[
    "run the shortcut",
    "start the shortcut",
    "run shortcut",
    "start shortcut",
    "run",
    "start",
];
const EN_RUN_TAIL: &[&str] = &["shortcut"];
const KO_RUN: &[&str] = &[
    "단축어를실행해",
    "단축어를실행",
    "단축어실행해",
    "단축어실행",
    "을실행해",
    "를실행해",
    "을실행",
    "를실행",
    "실행해",
    "실행",
    "단축어",
];

/// The chosen shortcut the person's `line` names, if exactly one does.
pub(crate) fn named<'a>(line: &str, chosen: &'a [Chosen]) -> Option<&'a Chosen> {
    let said = softened(line);
    if said.is_empty() {
        return None;
    }
    let by_phrase = |c: &&Chosen| c.phrases.iter().any(|p| softened(p) == said);
    if let Some(found) = only(chosen.iter().filter(by_phrase)) {
        return found;
    }
    let bare = bare(line);
    let by_name = |c: &&Chosen| {
        let name = softened(&c.name);
        !name.is_empty() && (name == said || name == bare)
    };
    only(chosen.iter().filter(by_name)).flatten()
}

/// `None` when nothing matched, `Some(None)` when more than one did, `Some(Some(c))` for one.
fn only<'a>(mut found: impl Iterator<Item = &'a Chosen>) -> Option<Option<&'a Chosen>> {
    let first = found.next()?;
    let more = found.any(|c| c.id != first.id);
    Some((!more).then_some(first))
}

/// Lowercase words, punctuation as spaces, one space between.
fn words(text: &str) -> String {
    let text = text.to_lowercase();
    let spaced: String = text
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    spaced.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `text` without the English words in `lead` before it and `tail` after it, as whole words.
fn trim_words(mut text: String, lead: &[&str], tail: &[&str]) -> String {
    loop {
        let before = text.clone();
        for word in lead {
            if let Some(rest) = text.strip_prefix(&format!("{word} ")) {
                text = rest.to_owned();
            }
        }
        for word in tail {
            if let Some(rest) = text.strip_suffix(&format!(" {word}")) {
                text = rest.to_owned();
            }
        }
        if text == before {
            return text;
        }
    }
}

/// `text` without the Korean words in `tail` after it, compared without spaces.
fn trim_tail(mut text: String, tail: &[&str]) -> String {
    loop {
        let found = tail
            .iter()
            .find(|word| text.len() > word.len() && text.ends_with(*word));
        match found {
            Some(word) => text.truncate(text.len() - word.len()),
            None => return text,
        }
    }
}

/// The line without its request words, and without spaces.
pub(crate) fn softened(text: &str) -> String {
    let words = words(text);
    let kept: Vec<&str> = words.split(' ').filter(|w| !EN_DROP.contains(w)).collect();
    let english = trim_words(kept.join(" "), EN_LEAD, EN_TAIL);
    let mut squeezed: String = english.split(' ').collect();
    for word in KO_DROP {
        squeezed = squeezed.replace(word, "");
    }
    trim_tail(squeezed, KO_TAIL)
}

/// The softened line without the words that run a shortcut named in it.
fn bare(text: &str) -> String {
    let words = words(text);
    let kept: Vec<&str> = words.split(' ').filter(|w| !EN_DROP.contains(w)).collect();
    let english = trim_words(kept.join(" "), EN_LEAD, EN_TAIL);
    let english = trim_words(english, EN_RUN, EN_RUN_TAIL);
    let squeezed: String = english.split(' ').collect();
    trim_tail(softened(&squeezed), KO_RUN)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shortcut_chosen::Tier;

    fn chosen(id: &str, name: &str, phrases: &[&str]) -> Chosen {
        Chosen {
            id: id.to_owned(),
            name: name.to_owned(),
            tier: Tier::Ask,
            phrases: phrases.iter().map(|p| (*p).to_owned()).collect(),
            stands_in: None,
        }
    }

    #[test]
    fn request_words_come_off_and_spaces_do_not_count() {
        assert_eq!(softened("영화 모드 틀어 줘!"), "영화모드틀어");
        assert_eq!(softened("불 좀 꺼 주세요"), "불꺼");
        assert_eq!(
            softened("Could you start movie mode, please?"),
            "startmoviemode"
        );
        assert_eq!(bare("Morning 실행해 줘"), "morning");
        assert_eq!(bare("run the shortcut Morning"), "morning");
        assert_eq!(bare("영화 모드 단축어 실행"), "영화모드");
    }

    #[test]
    fn a_phrase_wins_over_a_name_and_two_claims_name_none() {
        let list = [
            chosen(
                "11111111-0000-0000-0000-000000000000",
                "Lights off",
                &["불 꺼"],
            ),
            chosen("22222222-0000-0000-0000-000000000000", "불 꺼", &[]),
        ];
        assert_eq!(
            named("불 꺼 줘", &list).map(|c| c.name.as_str()),
            Some("Lights off")
        );
        let twice = [
            chosen("11111111-0000-0000-0000-000000000000", "A", &["영화"]),
            chosen("22222222-0000-0000-0000-000000000000", "B", &["영화"]),
        ];
        assert_eq!(named("영화", &twice), None);
        assert_eq!(named("줘", &twice), None);
    }
}
