//! The person's answer to a question back (ADR 0696): a choice by its name, its place or its
//! number, yes for a single choice, or no: what was heard was meant.

use crate::route::{Answer, answer};
use crate::text::{normalize, same};
use crate::unsure::{Question, how_near};
use crate::{Lang, numbers};

/// What the person's answer picked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Pick {
    /// This choice.
    Choice(usize),
    /// None: what was heard was meant.
    AsSaid,
}

/// What the person's answer to `question` picked; `None` for a line that is no answer to it.
pub(crate) fn pick(line: &str, question: &Question, lang: Lang) -> Option<Pick> {
    let line = normalize(line);
    let count = question.choices.len();
    let bare = trim_ending(&line, lang);
    if let Some(at) = ordinal(bare, lang).or_else(|| numbers::number(bare, lang))
        && let Ok(at) = usize::try_from(at)
        && (1..=count).contains(&at)
    {
        return Some(Pick::Choice(at - 1));
    }
    let labels: Vec<String> = question.choices.iter().map(|c| c.label.clone()).collect();
    if let Some(at) = labels
        .iter()
        .position(|label| same(&normalize(label), bare))
    {
        return Some(Pick::Choice(at));
    }
    let near: Vec<usize> = (0..count)
        .filter(|at| how_near(bare, &labels[*at]).is_some())
        .collect();
    if let [at] = near[..] {
        return Some(Pick::Choice(at));
    }
    if neither(&line, lang) {
        return Some(Pick::AsSaid);
    }
    match answer(&line, lang) {
        Some(Answer::Yes) if count == 1 => Some(Pick::Choice(0)),
        Some(Answer::No) => Some(Pick::AsSaid),
        _ => None,
    }
}

/// The line without the ending a Korean answer takes ("Seed요", "첫 번째 거").
fn trim_ending(line: &str, lang: Lang) -> &str {
    if lang != Lang::Ko {
        return line.trim_start_matches("the ").trim_end_matches(" one");
    }
    let endings = [
        "이요",
        "요",
        "이야",
        "야",
        "입니다",
        "이에요",
        "예요",
        " 거",
        "거",
        "걸로",
        "으로",
        "로",
        "번",
    ];
    // "2번이요": two endings at most.
    (0..2).fold(line, |line, _| {
        endings
            .iter()
            .find_map(|ending| line.strip_suffix(ending))
            .map_or(line, str::trim_end)
    })
}

/// "첫 번째", "앞에 거", "second": the place of a choice, from 1.
fn ordinal(line: &str, lang: Lang) -> Option<u32> {
    let words: (&[&str], &[&str]) = match lang {
        Lang::Ko => (
            &["첫 번째", "첫번째", "처음", "앞에", "앞", "첫째"],
            &["두 번째", "두번째", "뒤에", "뒤", "둘째", "나중"],
        ),
        Lang::En => (&["first", "former"], &["second", "latter", "other"]),
        Lang::Ja => (&["最初", "一番目", "前"], &["二番目", "後", "後ろ"]),
        Lang::Zh => (&["第一个", "第一", "前面"], &["第二个", "第二", "后面"]),
        Lang::Fr => (&["premier", "première"], &["deuxième", "second", "seconde"]),
        Lang::De => (
            &["erste", "ersten", "erster"],
            &["zweite", "zweiten", "zweiter"],
        ),
    };
    let is = |list: &[&str]| list.iter().any(|w| same(&normalize(w), line));
    if is(words.0) {
        Some(1)
    } else if is(words.1) {
        Some(2)
    } else {
        None
    }
}

/// "둘 다 아니야", "neither": what was heard was meant.
fn neither(line: &str, lang: Lang) -> bool {
    let words: &[&str] = match lang {
        Lang::Ko => &[
            "둘 다 아니야",
            "둘 다 아니",
            "둘다 아니야",
            "그대로",
            "그게 맞아",
        ],
        Lang::En => &["neither", "none", "neither of them", "as i said"],
        Lang::Ja => &["どちらでもない", "そのまま"],
        Lang::Zh => &["都不是", "都不对"],
        Lang::Fr => &["aucun", "ni l'un ni l'autre"],
        Lang::De => &["keins", "keiner", "weder noch"],
    };
    words.iter().any(|w| same(&normalize(w), line))
}
