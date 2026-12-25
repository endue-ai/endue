//! Numbers in the scripts that write them together with what they count: Korean, Japanese and Chinese.

use super::{Digits, Number};
use crate::script::Tongue;

/// The numerals from nought to nine, those that are said another way, and the units between them.
const SINO: &str = "영일이삼사오육칠팔구";
const HAN: &str = "〇一二三四五六七八九";
const OTHERS: [(char, u64); 3] = [('공', 0), ('零', 0), ('两', 2)];
const UNITS: [(char, u64); 11] = [
    ('십', 10),
    ('백', 100),
    ('천', 1000),
    ('만', MYRIAD),
    ('억', MYRIAD * MYRIAD),
    ('十', 10),
    ('百', 100),
    ('千', 1000),
    ('万', MYRIAD),
    ('億', MYRIAD * MYRIAD),
    ('亿', MYRIAD * MYRIAD),
];
const MYRIAD: u64 = 10_000;
/// What an hour ends with, how it is told from so many hours, and what ends the minutes and says half.
const HOURS: [char; 3] = ['시', '時', '点'];
const LONG: [char; 3] = ['간', '間', '间'];
const MINUTES: [char; 2] = ['분', '分'];
/// The letters "반" goes on with where it is half an hour: "시 반에" and not "시 반복".
const HALF: &str = "에부까쯤경이인마정은엔";

/// Korean's own numbers: before what they count, and by themselves.
const TENS: [(&str, u64); 10] = [
    ("열", 10),
    ("스물", 20),
    ("스무", 20),
    ("서른", 30),
    ("마흔", 40),
    ("쉰", 50),
    ("예순", 60),
    ("일흔", 70),
    ("여든", 80),
    ("아흔", 90),
];
const COUNTING: [(&str, u64); 11] = [
    ("한", 1),
    ("두", 2),
    ("세", 3),
    ("석", 3),
    ("네", 4),
    ("넉", 4),
    ("다섯", 5),
    ("여섯", 6),
    ("일곱", 7),
    ("여덟", 8),
    ("아홉", 9),
];
const ALONE: [(&str, u64); 4] = [("하나", 1), ("둘", 2), ("셋", 3), ("넷", 4)];
/// What a number by itself goes on with to the end of its word. "넷플릭스" and "하나은행" are none.
const ENDS: [&str; 41] = [
    "",
    "가",
    "는",
    "를",
    "은",
    "을",
    "이",
    "과",
    "와",
    "랑",
    "이랑",
    "야",
    "이야",
    "고",
    "이고",
    "만",
    "뿐",
    "이서",
    "나",
    "이나",
    "의",
    "에",
    "로",
    "으로",
    "인",
    "인데",
    "예요",
    "이예요",
    "이에요",
    "입니다",
    "라",
    "이라",
    "라서",
    "이라서",
    "이니까",
    "면",
    "이면",
    "이거든",
    "이지",
    "이었어",
    "다",
];
/// Words right before a small number, which may be written as one with it.
const BEFORE: [&str; 8] = ["오전", "오후", "아침", "저녁", "새벽", "밤", "매일", "약"];
/// "Two or three": neither of them.
const ABOUT: [&str; 11] = [
    "한두",
    "두세",
    "서너",
    "너댓",
    "네댓",
    "네다섯",
    "너덧",
    "대여섯",
    "예닐곱",
    "일고여덟",
    "여덟아홉",
];
/// The two months that are said another way than their number.
const MONTHS: [(&str, u64); 2] = [("유월", 6), ("시월", 10)];
const MONTH: char = '월';
/// A day of the month, and the numeral one.
const DAY: char = '일';

pub(super) fn read(text: &str, tongue: Tongue, said: bool) -> Vec<Number> {
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(c) = text[at..].chars().next() {
        let number = in_digits(&text[at..], said).or_else(|| {
            let korean = said && tongue == Tongue::Korean;
            let own = korean.then(|| in_korean(text, at)).flatten();
            own.or_else(|| said.then(|| in_numerals(&text[at..])).flatten())
        });
        let (numbers, length) = number.unwrap_or_else(|| (Vec::new(), c.len_utf8()));
        found.extend(numbers);
        at += length;
    }
    found
}

/// The numbers a text may begin with, and how long it is one.
type Read = (Vec<Number>, usize);

/// "50", "50만" and "6시 30분".
fn in_digits(text: &str, said: bool) -> Option<Read> {
    let digits = Digits::of(text)?;
    let Some((all, length)) = digits.whole().and_then(|_| sum(text)) else {
        return Some((digits.numbers(said), digits.length));
    };
    let (number, more) = counted(all, true, &text[length..]);
    Some((vec![number], length + more))
}

/// "이십오", "十二万" and "一九九五".
fn in_numerals(text: &str) -> Option<Read> {
    let run: Vec<u64> = text.chars().map_while(numeral).collect();
    let all: usize = text.chars().take(run.len()).map(char::len_utf8).sum();
    if run.len() > 1 && text[all..].starts_with(|c| unit(c).is_some()) {
        // "이삼십", "二三十": some.
        let last = text[..all].chars().next_back().map_or(0, char::len_utf8);
        let (_, length) = sum(&text[all - last..])?;
        return Some((Vec::new(), all - last + length));
    }
    let (value, length) = match run.len() {
        0 | 1 => sum(text).map(|(value, length)| (Some(value), length))?,
        _ => (in_a_row(&run), all),
    };
    let after = &text[length..];
    let mut found = Vec::new();
    let mut end = length;
    if let Some(value) = value {
        let own = (value % 100 == 0).then(|| own(after, true)).flatten();
        if let Some(own) = own {
            // "백두 살".
            let after = &after[own.length..];
            let (number, more) = counted(value + own.of, own.sure, after);
            return Some((vec![number], length + own.length + more));
        }
        let (number, more) = counted(value, false, after);
        found.push(number);
        end += more;
    }
    // "이십일" is twenty-one, or the twentieth of a month, and "삼일이야" no more than the third.
    let day = match run.len() {
        0 | 1 => text[..length].strip_suffix(DAY),
        _ => text[..length].find(DAY).map(|at| &text[..at]),
    };
    let day = day.filter(|day| !day.is_empty() && !after.starts_with(DAY));
    let day = day.and_then(|day| match run.len() {
        0 | 1 => sum(day).map(|(value, _)| value),
        _ => in_a_row(&run[..day.chars().count()]),
    });
    found.extend(day.map(|value| Number::counting(value, DAY, false)));
    Some((found, end))
}

/// Numerals one after another, as a year is said. "이삼" and "二三" are two or three.
fn in_a_row(run: &[u64]) -> Option<u64> {
    match run {
        [one, other] if one + 1 == *other => None,
        _ => run
            .iter()
            .try_fold(0_u64, |all, n| all.checked_mul(10)?.checked_add(*n)),
    }
}

/// "아홉", "스물두" and "둘".
fn in_korean(text: &str, at: usize) -> Option<Read> {
    let rest = &text[at..];
    if let Some(about) = ABOUT.iter().find(|about| rest.starts_with(*about)) {
        return Some((Vec::new(), about.len()));
    }
    if let Some((month, of)) = MONTHS.iter().find(|(month, _)| rest.starts_with(month)) {
        return Some((vec![Number::counting(*of, MONTH, false)], month.len()));
    }
    let before = &text[..at];
    let begins = !before.ends_with(char::is_alphanumeric)
        || BEFORE.iter().any(|word| before.ends_with(word));
    let own = own(rest, begins)?;
    let (number, more) = counted(own.of, own.sure, &rest[own.length..]);
    Some((vec![number], own.length + more))
}

/// One of Korean's own numbers.
struct Own {
    of: u64,
    length: usize,
    sure: bool,
}

/// The number of Korean's own that `text` begins with, where it `begins` a word or not.
fn own(text: &str, begins: bool) -> Option<Own> {
    let found = |list: &[(&str, u64)], text: &str| {
        let one = list.iter().find(|(word, _)| text.starts_with(word));
        one.map(|(word, of)| (*of, word.len()))
    };
    let (ten, tens) = found(&TENS, text).unwrap_or_default();
    let rest = &text[tens..];
    if let Some((one, length)) = found(&ALONE, rest) {
        let alone = ten > 0 || (begins && ENDS.contains(&end_of_word(&rest[length..])));
        return alone.then_some(Own {
            of: ten + one,
            length: tens + length,
            sure: true,
        });
    }
    let (one, length) = found(&COUNTING, rest).unwrap_or_default();
    // "한" ends many a word: "공부한 시간".
    if (ten == 0 && one == 0) || (ten == 0 && one < 5 && !begins) {
        return None;
    }
    let sure = match (ten, one) {
        (0 | 10, _) => false,
        // "쉰다" is no fifty.
        (50, 0) => end_of_word(rest) != "다" && ENDS.contains(&end_of_word(rest)),
        _ => true,
    };
    Some(Own {
        of: ten + one,
        length: tens + length,
        sure,
    })
}

/// What `rest` begins with up to where its first word ends.
fn end_of_word(rest: &str) -> &str {
    let end = rest.find(|c: char| !c.is_alphabetic());
    &rest[..end.unwrap_or(rest.len())]
}

/// `value` by what comes `after` it: a time where that is an hour, and how long the time goes on.
fn counted(value: u64, sure: bool, after: &str) -> (Number, usize) {
    if let Some((minutes, length)) = hour(after) {
        return (Number::time(value, minutes, sure), length);
    }
    let counts = after.trim_start().chars().next().unwrap_or(' ');
    (Number::counting(value, counts, sure), 0)
}

/// The minutes after an hour, none where there are none, when what comes `after` a number says that it is
/// one; and how long that is.
fn hour(after: &str) -> Option<(u64, usize)> {
    let after_space = after.trim_start();
    let rest = after_space.strip_prefix(HOURS)?;
    if rest.starts_with(LONG) {
        return None;
    }
    let length = |left: &str| after.len() - left.len();
    let then = rest.trim_start();
    if let Some(left) = then.strip_prefix(['반', '半']) {
        let on = left.chars().next().filter(|c| c.is_alphabetic());
        if then.starts_with('半') || on.is_none_or(|c| HALF.contains(c)) {
            return Some((30, length(left)));
        }
    }
    let minutes = sum(then).filter(|(minutes, _)| *minutes < 60);
    let minutes = minutes.and_then(|(minutes, end)| {
        let left = &then[end..];
        let counted = left.trim_start().strip_prefix(MINUTES);
        // "5点30起床", and not "6시 10명".
        let bare = after_space.starts_with('点') && then.len() == rest.len();
        let two = bare && end == 2 && then.starts_with(|c: char| c.is_ascii_digit());
        let left = counted.or_else(|| two.then_some(left))?;
        Some((minutes, length(left)))
    });
    Some(minutes.unwrap_or((0, length(rest))))
}

/// The number that `text` begins with in digits, numerals and the units between them, "8천2백만" and
/// "오십만", and how long it is.
fn sum(text: &str) -> Option<(u64, usize)> {
    let (mut all, mut part, mut one) = (0_u64, 0_u64, None);
    let mut length = 0;
    while let Some(c) = text[length..].chars().next() {
        let digits = Digits::of(&text[length..]).filter(|_| one.is_none());
        if let Some(digits) = digits {
            one = Some(digits.whole()?);
            length += digits.length;
            continue;
        }
        if let Some(n) = numeral(c).filter(|_| one.is_none()) {
            one = Some(n);
        } else if let Some(unit) = unit(c) {
            let times = one.take();
            if unit < MYRIAD {
                part = part.saturating_add(times.unwrap_or(1).saturating_mul(unit));
            } else {
                let times = part.saturating_add(times.unwrap_or(0)).max(1);
                all = all.saturating_add(times.saturating_mul(unit));
                part = 0;
            }
            // "8천 2백만".
            length += usize::from(goes_on(&text[length + c.len_utf8()..]));
        } else {
            break;
        }
        length += c.len_utf8();
    }
    let all = all.saturating_add(part).saturating_add(one.unwrap_or(0));
    (length > 0).then_some((all, length))
}

/// Whether the same number goes on after a space: with so many of another unit.
fn goes_on(text: &str) -> bool {
    let Some(rest) = text.strip_prefix(' ') else {
        return false;
    };
    let one = match Digits::of(rest) {
        Some(digits) => Some(digits.length),
        None => {
            let first = rest.chars().next();
            first.filter(|c| numeral(*c).is_some()).map(char::len_utf8)
        }
    };
    one.is_some_and(|one| rest[one..].starts_with(|c| unit(c).is_some()))
}

fn numeral(c: char) -> Option<u64> {
    let of = |list: &str| list.chars().position(|one| one == c);
    let other = || OTHERS.iter().find(|(one, _)| *one == c).map(|(_, n)| *n);
    let at = of(SINO).or_else(|| of(HAN));
    at.and_then(|at| u64::try_from(at).ok()).or_else(other)
}

fn unit(c: char) -> Option<u64> {
    let unit = UNITS.iter().find(|(unit, _)| *unit == c);
    unit.map(|(_, of)| *of)
}
