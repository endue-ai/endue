//! What a model says it learned rests on the line, or is dropped: the words it takes it from are in the
//! line and are not what it asks, the fact is in the line's script, it names no number and no name the
//! line does not, nor a day by what day it is today, and what they want not to be is not told as wanted.

use std::ops::Range;

use crate::numbers;
use crate::script::{Script, Tongue};
use crate::text::{has, letters, plain};
use crate::wants::turned_round;

/// The most letters of a fact.
const LONGEST: usize = 160;
/// The fewest letters of the words a fact is taken from, and how many in a hundred of those the model
/// copied stand in the line in one run: a small one ends a word otherwise than the person did.
const WORDS: usize = 3;
const COPIED: usize = 75;
/// The most letters of a last word between what a question asks and its mark: "again?", "였지?"
const LAST: usize = 5;

/// Words for a day that is told from the day of the line: read later, nobody can tell which it was. Those
/// in Latin letters stand between spaces, and the Japanese ones with what follows them where they begin a
/// name (今日子, 明日香).
const DAYS: [&str; 42] = [
    "오늘",
    "내일",
    "모레",
    "어제",
    "이번 주",
    "이번주",
    "다음 주",
    "다음주",
    "이번 달",
    "다음 달",
    "今日は",
    "今日の",
    "明日は",
    "明日の",
    "昨日",
    "今週",
    "来週",
    "来月",
    "今夜",
    "今晩",
    "今天",
    "明天",
    "昨天",
    "后天",
    "今晚",
    "这周",
    "本周",
    "下周",
    "下个月",
    " today ",
    " tomorrow ",
    " yesterday ",
    " tonight ",
    " this week ",
    " next week ",
    " aujourd hui ",
    " demain ",
    " cette semaine ",
    " semaine prochaine ",
    " heute ",
    " gestern ",
    " nächste woche ",
];

/// A fact about the person, and the words of theirs it rests on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Learned {
    pub fact: String,
    pub words: String,
}

/// The `fact` a model took from `words` of `line`, when it rests on them.
pub(crate) fn grounds(line: &str, words: &str, fact: &str) -> Option<Learned> {
    let fact = fact.split_whitespace().collect::<Vec<_>>().join(" ");
    let fact = fact.trim_end_matches(['.', '。', '!']).to_owned();
    let at = copied(line, words)?;
    let words = &line[at.clone()];
    let rests = !is_asked(line, &plain(words))
        && !fact.is_empty()
        && fact.chars().count() <= LONGEST
        && !has(&fact, &DAYS)
        && !turned_round(line, &at, &fact)
        && Script::of(line).takes(Script::of(&fact))
        && numbers::stand(line, &fact)
        && (Tongue::of(line) == Tongue::German
            || names(&fact).iter().all(|name| names_it(line, name)));
    rests.then(|| Learned {
        fact,
        words: words.to_owned(),
    })
}

/// Where in `line` a model copied its `words` from: the longest run of letters the two share, when it is
/// most of them. So it is the person's own words that are kept, to the letter.
fn copied(line: &str, words: &str) -> Option<Range<usize>> {
    let words: Vec<char> = letters(words).map(|(_, c)| c).collect();
    let line_letters: Vec<(usize, char)> = letters(line).collect();
    let (mut longest, mut last) = (0, 0);
    // How long a run ends with each letter of the words and the letter of the line at hand.
    let mut runs = vec![0; words.len() + 1];
    for (at, (_, letter)) in line_letters.iter().enumerate() {
        for i in (0..words.len()).rev() {
            runs[i + 1] = if words[i] == *letter { runs[i] + 1 } else { 0 };
            if runs[i + 1] > longest {
                (longest, last) = (runs[i + 1], at);
            }
        }
    }
    if longest < WORDS || longest * 100 < words.len() * COPIED {
        return None;
    }
    let from = line_letters.get(last + 1 - longest)?.0;
    let end = line_letters.get(last)?.0;
    let to = end + line[end..].chars().next().map_or(0, char::len_utf8);
    Some(from..to)
}

/// Whether the words `said` are what a question of `line` asks: they run to its mark, or to a last word
/// before it. What stands further ahead in the same sentence is told: "I can't eat shrimp, what do I
/// order?"
fn is_asked(line: &str, said: &str) -> bool {
    let asks = |sentence: &str| {
        let sentence = plain(sentence);
        let after = sentence.rsplit_once(said).map(|(_, after)| after);
        after.is_some_and(|after| after.chars().count() <= LAST)
    };
    let mut sentence = String::new();
    for c in line.chars() {
        match c {
            '?' | '？' if asks(&sentence) => return true,
            '?' | '？' | '.' | '。' | '!' | '！' => sentence.clear(),
            _ => sentence.push(c),
        }
    }
    false
}

/// The words that stand for a name or a thing by their letters: of a text in Latin letters those with a
/// capital that do not begin it, in any other script every Latin word. It says nothing of a German one,
/// where every noun has a capital.
fn names(text: &str) -> Vec<String> {
    let latin = Script::of(text) == Script::Latin;
    let words = text
        .split(|c: char| !(c.is_ascii_alphanumeric() || is_latin_letter(c)))
        .filter(|word| word.chars().any(char::is_alphabetic));
    words
        .enumerate()
        .filter(|(at, word)| !latin || (*at > 0 && word.starts_with(char::is_uppercase)))
        .map(|(_, word)| word.to_lowercase())
        .collect()
}

fn is_latin_letter(c: char) -> bool {
    matches!(c, '\u{c0}'..='\u{24f}')
}

/// Whether `line` has the word `name`, or one it is a form of: "Leo's", "Kölner".
fn names_it(line: &str, name: &str) -> bool {
    let stem: String = name
        .chars()
        .take(name.chars().count().clamp(3, 5))
        .collect();
    line.to_lowercase().contains(&stem)
}
