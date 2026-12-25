//! The request words a command is wrapped in, taken off: "스크린샷 찍어 줘" says "스크린샷 찍어",
//! "please lock the screen" says "lock the screen". Only words come off, never on, and the grammar
//! reads what is left exactly as it reads any line, so a softened line can only mean a command its
//! bare phrase already means (#1259).

use crate::Lang;
use crate::text::{glued, normalize, squeeze, without_end, without_start};

/// What one language wraps a command in. Korean, Japanese and Chinese are compared without spaces,
/// since a recogniser puts them anywhere ("찍어줘", "찍어 줘"); the others word by word.
struct Wrap {
    /// Words dropped wherever they stand, as whole words.
    drop: &'static [&'static str],
    /// What may come before the command.
    lead: &'static [&'static str],
    /// What may come after it.
    tail: &'static [&'static str],
}

const KO: Wrap = Wrap {
    drop: &["좀", "제발"],
    lead: &[],
    tail: &[
        "해주실래요",
        "해줄래요",
        "해주세요",
        "주실수있나요",
        "주실수있어요",
        "주시겠어요",
        "주십시오",
        "줄수있나요",
        "줄수있니",
        "부탁해요",
        "부탁해",
        "주실래요",
        "줄수있어",
        "줄래요",
        "주세요",
        "줄래",
        "줘요",
        "주라",
        "줘",
    ],
};

const EN: Wrap = Wrap {
    drop: &["please"],
    lead: &[
        "can you",
        "could you",
        "would you",
        "will you",
        "would you mind",
        "i want you to",
    ],
    tail: &["for me", "now please"],
};

const JA: Wrap = Wrap {
    drop: &[],
    lead: &["ちょっと"],
    tail: &[
        "お願いします",
        "お願い",
        "ください",
        "下さい",
        "もらえますか",
        "もらえる",
        "くれますか",
        "くれない",
        "くれる",
    ],
};

const ZH: Wrap = Wrap {
    drop: &[],
    lead: &["能不能", "可以", "你能", "请帮我", "麻烦你", "帮我", "请"],
    tail: &["好吗", "一下", "吧", "吗"],
};

const FR: Wrap = Wrap {
    drop: &["stp", "svp"],
    lead: &[
        "s il te plaît",
        "s il vous plaît",
        "peux tu",
        "tu peux",
        "pouvez vous",
        "vous pouvez",
        "est ce que tu peux",
    ],
    tail: &["s il te plaît", "s il vous plaît"],
};

const DE: Wrap = Wrap {
    drop: &["bitte", "mal"],
    lead: &["kannst du", "könntest du", "würdest du"],
    tail: &["für mich"],
};

fn wrap(lang: Lang) -> &'static Wrap {
    match lang {
        Lang::Ko => &KO,
        Lang::En => &EN,
        Lang::Ja => &JA,
        Lang::Zh => &ZH,
        Lang::Fr => &FR,
        Lang::De => &DE,
    }
}

/// `line` without the request words around its command, the rest as it was said (a name in it keeps
/// its case and its spaces); `None` when there were none, or when nothing would be left.
pub(crate) fn soften(line: &str, lang: Lang) -> Option<String> {
    let wrap = wrap(lang);
    let glued = glued(lang);
    let words: Vec<&str> = line
        .split_whitespace()
        .filter(|word| !wrap.drop.contains(&normalize(word).as_str()))
        .collect();
    let all = words.join(" ");
    let mut rest = all.as_str();
    loop {
        let was = rest.len();
        for lead in wrap.lead {
            rest = without_start(rest, lead, glued).unwrap_or(rest);
        }
        for tail in wrap.tail {
            rest = without_end(rest, tail, glued).unwrap_or(rest);
        }
        if rest.len() == was {
            break;
        }
    }
    let left = squeeze(&normalize(rest));
    (!left.is_empty() && left != squeeze(&normalize(line))).then(|| rest.to_owned())
}

/// `line` with one more of the words around its request gone from one of its two ends, `before` being
/// more of those it may begin with; `None` when it has none there. Words inside it stay: they may be
/// what it asks for, as "제발" is a song's name.
pub(crate) fn outer<'a>(line: &'a str, lang: Lang, before: &[&str]) -> Option<&'a str> {
    let wrap = wrap(lang);
    // No request in Chinese begins with a name, so its first words come off wherever they end. Its
    // last may end a name: 网吧 is a place.
    let chinese = lang == Lang::Zh;
    let ends = |word: &&&str| !chinese || word.chars().count() > 1;
    let mut starts = wrap.lead.iter().chain(wrap.drop).chain(before);
    let mut tails = wrap.tail.iter().chain(wrap.drop).filter(ends);
    starts
        .find_map(|word| without_start(line, word, chinese))
        .or_else(|| tails.find_map(|word| without_end(line, word, glued(lang))))
        .filter(|rest| !normalize(rest).is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_come_off_and_none_go_on() {
        assert_eq!(
            soften("스크린샷 찍어 줘", Lang::Ko).as_deref(),
            Some("스크린샷 찍어")
        );
        assert_eq!(
            soften("소리 좀 줄여 주세요", Lang::Ko).as_deref(),
            Some("소리 줄여")
        );
        assert_eq!(
            soften("Could you lock the screen for me, please?", Lang::En).as_deref(),
            Some("lock the screen")
        );
        assert_eq!(soften("请帮我截屏吧", Lang::Zh).as_deref(), Some("截屏"));
        assert_eq!(soften("lock the screen", Lang::En), None);
        assert_eq!(soften("bitte", Lang::De), None);
        assert_eq!(soften("주세요", Lang::Ko), None);
    }

    #[test]
    fn a_word_that_only_starts_like_a_request_word_stays() {
        // "willow" is not "will you", "pleased" is not "please".
        assert_eq!(soften("willow tree", Lang::En), None);
        assert_eq!(soften("pleased", Lang::En), None);
    }
}
