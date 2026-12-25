//! What is not to be is not told as wanted: the worst a model can make of "don't" is that they want it.
//! Where a reason stands beside what is not to be, the reason itself may be told. `wants/words.rs` has the
//! words that say so.

mod words;

use std::ops::Range;

use crate::script::{Script, Tongue};
use crate::text::{has, plain, spaced};
use words::{DENIES, FORBIDS, OPENS, PLEASE, STOPS, TASTES, WISHES, WITHOUT, joins};

/// How many words beside those a fact is taken from may still say "don't" of them.
const BESIDE: usize = 2;
/// The marks one thing that is said ends with.
const MARKS: [char; 16] = [
    ',', '.', ';', ':', '!', '?', '(', ')', '…', '、', '。', '，', '；', '：', '！', '？',
];

/// Whether `fact`, taken from the words at `at` in `line`, tells as wanted or as so what they say is not
/// to be.
pub(crate) fn turned_round(line: &str, at: &Range<usize>, fact: &str) -> bool {
    if has(fact, &DENIES) {
        return false;
    }
    let said = &line[at.clone()];
    let wish = has(fact, &WISHES) || (has(fact, &TASTES) && !has(line, &TASTES));
    let words = begun(fact);
    let about = |part: &&str| words.iter().any(|word| begins(part, word));
    if wish && parts(line, at).filter(about).any(stops) {
        return true;
    }
    if !has(said, &FORBIDS) {
        return wish && has(&beside(line, at), &FORBIDS);
    }
    let Some((reason, rest)) = reason(Tongue::of(line), said) else {
        return true;
    };
    // A fact of the reason alone is no wish and has nothing that only the rest has: "I work nights, so
    // don't call me at night" does not forbid the nights.
    let more = |word: &String| begins(&rest, word) && !begins(&reason, word);
    wish || has(&reason, &DENIES) || words.iter().any(more)
}

/// Whether a `part` of what the person says wants something not to be, as "no calls before nine" does.
fn stops(part: &str) -> bool {
    let part = spaced(part);
    let first = part.split_whitespace().find(|word| !PLEASE.contains(word));
    let opens = first.is_some_and(|word| OPENS.contains(&word));
    (opens || has(&part, &STOPS)) && !has(&part, &WITHOUT)
}

/// The parts of `line` between its marks that the words at `at` are of.
fn parts<'l>(line: &'l str, at: &Range<usize>) -> impl Iterator<Item = &'l str> {
    let before = line[..at.start].rsplit(MARKS).next().map_or(0, str::len);
    let after = line[at.end..].split(MARKS).next().map_or(0, str::len);
    line[at.start - before..at.end + after].split(MARKS)
}

/// The reason in `said`, and what is not to be because of it, where a word joins the two.
fn reason(tongue: Tongue, said: &str) -> Option<(String, String)> {
    let said = spaced(said);
    let found = joins(tongue)
        .iter()
        .filter_map(|join| Some((said.find(join)?, join.len())));
    let (at, length) = found.min()?;
    let one = format!("{} ", &said[..at]);
    let other = format!(" {}", &said[at + length..]);
    match (has(&one, &FORBIDS), has(&other, &FORBIDS)) {
        (false, true) => Some((one, other)),
        (true, false) => Some((other, one)),
        _ => None,
    }
}

/// The words of `line` right before and after those at `at`, up to a mark, or the rest of a word that was
/// cut: "Don't" of "call me", "지 마" of "보여 주".
fn beside(line: &str, at: &Range<usize>) -> String {
    let before = line[..at.start].rsplit(MARKS).next().unwrap_or_default();
    let after = line[at.end..].split(MARKS).next().unwrap_or_default();
    let before: Vec<&str> = before.split_whitespace().collect();
    let last = before.len().saturating_sub(BESIDE);
    let after: Vec<&str> = after.split_whitespace().take(BESIDE).collect();
    format!("{} … {}", before[last..].join(" "), after.join(" "))
}

/// How the words of `fact` begin; two letters side by side where a script sets no words apart.
fn begun(fact: &str) -> Vec<String> {
    let begins = match Script::of(fact) {
        Script::Latin => 4,
        Script::Hangul => 2,
        _ => {
            let fact: Vec<char> = plain(fact).chars().collect();
            return fact.windows(2).map(|pair| pair.iter().collect()).collect();
        }
    };
    let fact = spaced(fact);
    let words = fact
        .split_whitespace()
        .filter(|word| word.chars().count() >= begins);
    words
        .map(|word| word.chars().take(begins).collect())
        .collect()
}

/// Whether a word of `text` begins with `start`, or where a script sets no words apart, it stands in it.
fn begins(text: &str, start: &str) -> bool {
    match Script::of(start) {
        Script::Latin | Script::Hangul => spaced(text).contains(&format!(" {start}")),
        _ => plain(text).contains(start),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn whole(line: &str, fact: &str) -> bool {
        turned_round(line, &(0..line.len()), fact)
    }

    #[test]
    fn a_reason_beside_what_is_not_to_be_may_be_told() {
        for (line, fact) in [
            ("I work nights, so don't ring before noon", "Works nights"),
            (
                "Don't ring before noon because I work nights",
                "Works nights",
            ),
            ("나 밤에 일하니까 아침에는 울리지 마", "밤에 일함"),
            ("夜勤だから、朝は鳴らさないで", "夜勤である"),
            (
                "Klingel nicht vor zwölf, weil ich nachts arbeite",
                "Arbeitet nachts",
            ),
            ("나는 간호사라서 낮에는 전화하지 마", "간호사임"),
            ("애 때문에 시끄러운 데는 추천하지 마", "아이가 있음"),
            (
                "仕事が夜勤だから、昼間は通知を鳴らさないで",
                "仕事が夜勤である",
            ),
            ("别在早上打电话，因为我上夜班", "上夜班"),
            (
                "Je travaille de nuit, donc pas de notification le matin",
                "Travaille de nuit",
            ),
            (
                "Ich arbeite nachts, also bitte vor zwölf keine Meldungen",
                "Arbeitet nachts",
            ),
            // The reason has a word of what is not to be as well.
            ("I work nights, so don't call me at night", "Works nights"),
            ("나 아침에 일하니까 아침에는 울리지 마", "아침에 일함"),
            (
                "I like my coffee black, so don't add sugar",
                "Likes coffee black",
            ),
        ] {
            assert!(!whole(line, fact), "{line} / {fact}");
        }
    }

    #[test]
    fn a_wish_or_a_taste_for_what_is_not_to_be_is_turned_round() {
        for (line, fact) in [
            ("Never wake me before nine", "Wants to be woken before nine"),
            ("No calls before nine, please", "Wants calls before nine"),
            (
                "Stop reading me the news in the morning",
                "Wants the news read in the morning",
            ),
            (
                "Bitte nie vor neun anrufen",
                "Will vor neun angerufen werden",
            ),
            ("以后不用念标题", "想听标题"),
            ("음식에 고수는 빼 줘 늘", "음식에 고수를 원함"),
            (
                "Don't play jazz in the morning",
                "Likes jazz in the morning",
            ),
            ("밤에는 조명 밝게 하지 마", "밤에 밝은 조명을 좋아함"),
            ("夜は音楽をかけないで", "夜に音楽を好む"),
        ] {
            assert!(whole(line, fact), "{line} / {fact}");
        }
        for (line, fact) in [
            // Of something else, of what is so, and twice "no".
            (
                "I never eat meat, I want vegetarian places",
                "Wants vegetarian places",
            ),
            (
                "Never wake me before nine, and I want metric units",
                "Wants metric units",
            ),
            (
                "Never book a hotel without breakfast",
                "Wants hotels with breakfast",
            ),
            ("No, I want calls before nine", "Wants calls before nine"),
            ("고수는 빼 줘, 난 매운 걸 원해", "매운 음식을 원함"),
            ("나는 재즈 좋아해", "재즈를 좋아함"),
        ] {
            assert!(!whole(line, fact), "{line} / {fact}");
        }
    }

    #[test]
    fn a_wish_is_never_the_reason() {
        for (line, fact) in [
            (
                "I work nights, so don't ring before noon",
                "Wants to be rung at night",
            ),
            (
                "I work nights, so don't ring before noon",
                "Rings before noon",
            ),
            // Two steps of one thing, and the last word goes for both.
            (
                "앞으로 메일은 요약해서 보여 주지 마",
                "메일은 요약해서 보여 주기를 원함",
            ),
            (
                "파일은 압축해서 저장하지 마 늘",
                "파일은 압축해서 저장하기를 원함",
            ),
            (
                "뉴스는 영어로 해서 읽어 주지 마",
                "뉴스는 영어로 읽어 주기를 원함",
            ),
            (
                "회의록은 표로 만들어서 주지 마 앞으로",
                "회의록은 표로 만들어 주기를 원함",
            ),
            ("파일은 압축해서 저장하지 마 늘", "파일을 압축함"),
            // "Don't call me teacher" says nothing of a reason.
            ("나를 선생님이라 부르지 마", "선생님임"),
            ("夜勤だから、朝は鳴らさないで", "朝に鳴らしてほしい"),
            (
                "Klingel nicht vor zwölf, weil ich nachts arbeite",
                "Will vor zwölf eine Klingel",
            ),
            (
                "Je travaille de nuit, donc pas de notification le matin",
                "Veut une notification le matin",
            ),
            // Of a list all of it is meant.
            ("えび、かにを入れないで", "えびが好き"),
            // A word of one language is another word in the next.
            (
                "Don't put my car in underground garages",
                "Parks in underground garages",
            ),
            ("Don't make it so spicy", "Likes spicy food"),
            (
                "I'm not a morning person, so don't ring early",
                "Is a morning person",
            ),
        ] {
            assert!(whole(line, fact), "{line} / {fact}");
        }
    }

    #[test]
    fn a_model_that_leaves_the_dont_out_is_found_out() {
        for (line, words, fact, turned) in [
            (
                "Don't call me before nine",
                "call me before nine",
                "Wants calls before nine",
                true,
            ),
            (
                "메일은 요약해서 보여 주지 마",
                "메일은 요약해서 보여 주",
                "메일 요약을 원함",
                true,
            ),
            ("夜は電話しないで", "夜は電話し", "夜の電話を望む", true),
            (
                "Don't play jazz in the morning",
                "play jazz in the morning",
                "Prefers jazz in the morning",
                true,
            ),
            ("晚上别放音乐", "放音乐", "喜欢放音乐", true),
            (
                "일정은 묶어서 알려 주지 마",
                "일정은 묶어서 알려 주",
                "일정을 묶어서 알려 주는 것을 선호함",
                true,
            ),
            // What is said of something else forbids nothing here.
            (
                "Always use metric, don't call me",
                "Always use metric",
                "Wants metric units",
                false,
            ),
            (
                "이메일은 짧게 써 줘 그리고 아침에는 울리지 마",
                "이메일은 짧게 써 줘",
                "짧은 이메일을 원함",
                false,
            ),
            (
                "I'm a nurse don't call me before nine",
                "I'm a nurse",
                "Is a nurse",
                false,
            ),
        ] {
            let at = line.find(words).expect(words);
            assert_eq!(
                turned_round(line, &(at..at + words.len()), fact),
                turned,
                "{line}"
            );
        }
    }
}
