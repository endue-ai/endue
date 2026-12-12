//! The request words a command is wrapped in, taken off: "스크린샷 찍어 줘" says "스크린샷 찍어",
//! "please lock the screen" says "lock the screen". Only words come off, never on, and the grammar
//! reads what is left exactly as it reads any line, so a softened line can only mean a command its
//! bare phrase already means (#1259).

use crate::Lang;
use crate::text::{normalize, squeeze};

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
    tail: &["お願いします", "お願い", "ください", "下さい"],
};

const ZH: Wrap = Wrap {
    drop: &[],
    lead: &["请帮我", "麻烦你", "帮我", "请"],
    tail: &["好吗", "一下", "吧"],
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

/// `line` without the request words around its command, normalized; `None` when there were none,
/// or when nothing would be left.
pub(crate) fn soften(line: &str, lang: Lang) -> Option<String> {
    let wrap = wrap(lang);
    let line = normalize(line);
    let words: Vec<&str> = line
        .split(' ')
        .filter(|word| !word.is_empty() && !wrap.drop.contains(word))
        .collect();
    let mut rest = words.join(" ");
    if matches!(lang, Lang::Ko | Lang::Ja | Lang::Zh) {
        rest = squeeze(&rest);
        loop {
            let before = rest.len();
            for lead in wrap.lead {
                if let Some(cut) = rest.strip_prefix(lead) {
                    rest = cut.to_owned();
                }
            }
            for tail in wrap.tail {
                if let Some(cut) = rest.strip_suffix(tail) {
                    rest = cut.to_owned();
                }
            }
            if rest.len() == before {
                break;
            }
        }
    } else {
        loop {
            let before = rest.len();
            for lead in wrap.lead {
                if let Some(cut) = rest
                    .strip_prefix(lead)
                    .and_then(|cut| cut.strip_prefix(' '))
                {
                    rest = cut.to_owned();
                }
            }
            for tail in wrap.tail {
                if let Some(cut) = rest
                    .strip_suffix(tail)
                    .and_then(|cut| cut.strip_suffix(' '))
                {
                    rest = cut.to_owned();
                }
            }
            if rest.len() == before {
                break;
            }
        }
    }
    (!rest.is_empty() && squeeze(&rest) != squeeze(&line)).then_some(rest)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_come_off_and_none_go_on() {
        assert_eq!(
            soften("스크린샷 찍어 줘", Lang::Ko).as_deref(),
            Some("스크린샷찍어")
        );
        assert_eq!(
            soften("소리 좀 줄여 주세요", Lang::Ko).as_deref(),
            Some("소리줄여")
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
