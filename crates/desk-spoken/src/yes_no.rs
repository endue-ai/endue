//! The words a line is read by before the grammar: her name at its start, and the yes, no or
//! number that answers a question that waits.

use crate::text::{normalize, same};
use crate::{Answer, Lang, numbers};

/// What follows her name at the start of a line, as it was said; `None` when the line does not
/// begin with it. Every language hears the Latin "Eris" too, as a recogniser may write it.
pub(crate) fn after_name(text: &str, lang: Lang) -> Option<String> {
    let names: &[&str] = match lang {
        Lang::Ko => &["에리스야", "에리스"],
        Lang::En => &["hey eris"],
        Lang::Ja => &["エリス"],
        Lang::Zh => &["艾瑞斯", "厄里斯"],
        Lang::Fr => &["éris"],
        Lang::De => &["hey eris", "hallo eris"],
    };
    let text = text.trim_start();
    let lower = text.to_lowercase();
    let name = names
        .iter()
        .chain(&["eris"])
        .find(|name| lower.starts_with(**name))?;
    let rest = text.get(name.len()..)?;
    // Japanese and Chinese set no space after her name.
    let apart = lang.unspaced() && !name.is_ascii()
        || rest.chars().next().is_none_or(|c| !c.is_alphanumeric());
    apart.then(|| {
        rest.trim_start_matches(|c: char| !c.is_alphanumeric())
            .trim_end()
            .to_owned()
    })
}

pub(crate) fn answer(line: &str, lang: Lang) -> Option<Answer> {
    let (yes, no): (&[&str], &[&str]) = match lang {
        Lang::Ko => (
            &["응", "네", "어", "그래", "좋아", "해 줘"],
            &["아니", "아니야", "취소", "하지 마"],
        ),
        Lang::En => (
            &["yes", "yeah", "ok", "okay", "sure", "do it"],
            &["no", "nope", "cancel", "don't"],
        ),
        Lang::Ja => (
            &["はい", "うん", "いいよ", "お願い", "オッケー", "ok"],
            &["いいえ", "いや", "ううん", "キャンセル", "だめ"],
        ),
        Lang::Zh => (
            &["是", "是的", "好", "好的", "可以", "行", "确定"],
            &["不", "不要", "不用", "取消", "算了"],
        ),
        Lang::Fr => (
            &["oui", "ouais", "d'accord", "ok", "vas-y"],
            &["non", "annuler", "annule", "laisse tomber"],
        ),
        Lang::De => (
            &["ja", "jawohl", "okay", "ok", "klar", "mach das"],
            &["nein", "nö", "abbrechen", "lass das"],
        ),
    };
    if yes.iter().any(|word| same(&normalize(word), line)) {
        return Some(Answer::Yes);
    }
    if no.iter().any(|word| same(&normalize(word), line)) {
        return Some(Answer::No);
    }
    // "send forty seven": the number is the line's last words, as many as still say a number.
    // Japanese and Chinese run the words together ("送信四十七"): there, its last characters.
    let words: Vec<&str> = line.split(' ').collect();
    let code = (0..words.len()).find_map(|from| numbers::number(&words[from..].join(" "), lang));
    let unspaced = || {
        let ends = line.char_indices().map(|(at, _)| &line[at..]);
        ends.into_iter().find_map(|end| numbers::number(end, lang))
    };
    code.or_else(|| lang.unspaced().then(unspaced).flatten())
        .map(Answer::Code)
}
