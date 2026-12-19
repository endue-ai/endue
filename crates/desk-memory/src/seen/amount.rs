//! Amounts of money as a screen shows them, so a search can say what differs between two places:
//! a currency sign or code before a number (`₩1,290,000`, `$1,299.00`, `EUR 12`), or a number and
//! the word or sign after it (`1,290,000원`, `129만원`, `1.299,00 €`). A number alone is no amount.
//! The decimal mark is the last `.` or `,` when one or two digits follow it and it is the only one
//! of its kind; every other mark groups thousands.

/// An amount of money as a screen showed it.
#[derive(Debug, Clone, PartialEq)]
pub struct Amount {
    /// As it was written: `₩1,290,000`, `129만원`.
    pub text: String,
    /// ISO 4217: `KRW`, `USD`, `EUR`, `GBP`, `JPY`, `CNY`.
    pub currency: &'static str,
    /// Its value in that currency.
    pub value: f64,
}

/// Signs written before a number.
const SIGNS: &[(&str, &str)] = &[
    ("US$", "USD"),
    ("₩", "KRW"),
    ("￦", "KRW"),
    ("$", "USD"),
    ("€", "EUR"),
    ("£", "GBP"),
    ("¥", "JPY"),
    ("￥", "JPY"),
    ("USD", "USD"),
    ("KRW", "KRW"),
    ("EUR", "EUR"),
    ("GBP", "GBP"),
    ("JPY", "JPY"),
    ("CNY", "CNY"),
];

/// Words and signs written after a number, and what they multiply it by; longer ones first.
const UNITS: &[(&str, &str, f64)] = &[
    ("억원", "KRW", 1e8),
    ("만원", "KRW", 1e4),
    ("천원", "KRW", 1e3),
    ("원", "KRW", 1.0),
    ("달러", "USD", 1.0),
    ("위안", "CNY", 1.0),
    ("엔", "JPY", 1.0),
    ("円", "JPY", 1.0),
    ("元", "CNY", 1.0),
    ("euros", "EUR", 1.0),
    ("euro", "EUR", 1.0),
    ("Euro", "EUR", 1.0),
    ("€", "EUR", 1.0),
    ("₩", "KRW", 1.0),
    ("$", "USD", 1.0),
    ("£", "GBP", 1.0),
    ("¥", "JPY", 1.0),
    ("USD", "USD", 1.0),
    ("KRW", "KRW", 1.0),
    ("EUR", "EUR", 1.0),
    ("GBP", "GBP", 1.0),
    ("JPY", "JPY", 1.0),
    ("CNY", "CNY", 1.0),
];

/// How far from the words an amount is looked for, in characters, before them and after them.
const BEFORE: usize = 40;
const AFTER: usize = 120;

fn space(c: char) -> bool {
    matches!(c, ' ' | '\u{a0}' | '\u{202f}')
}

/// The bytes of `rest` that are spaces between a number and its sign.
fn spaces(rest: &str) -> usize {
    rest.char_indices()
        .find(|(_, c)| !space(*c))
        .map_or(rest.len(), |(at, _)| at)
}

/// How many bytes of `rest` the number it starts with takes: digits, and marks between them. A
/// space or `'` groups only three digits that end there, so `13 1,290,000` stays two numbers.
fn number(rest: &str) -> usize {
    let bytes = rest.as_bytes();
    let digits = |from: usize| {
        bytes[from..]
            .iter()
            .take_while(|b| b.is_ascii_digit())
            .count()
    };
    let mut end = digits(0);
    if end == 0 {
        return 0;
    }
    while end < rest.len() {
        let Some(mark) = rest[end..].chars().next() else {
            break;
        };
        let after = end + mark.len_utf8();
        let run = digits(after);
        let joins = match mark {
            ',' | '.' => run > 0,
            c if c == '\'' || space(c) => run == 3,
            _ => false,
        };
        if !joins {
            break;
        }
        end = after + run;
    }
    end
}

/// The value of a number as `number` read it.
fn value(raw: &str) -> Option<f64> {
    let marks: Vec<(usize, char)> = raw
        .char_indices()
        .filter(|(_, c)| !c.is_ascii_digit())
        .collect();
    let decimal = marks.last().and_then(|&(at, mark)| {
        let after = raw[at + mark.len_utf8()..].len();
        let once = marks.iter().filter(|(_, m)| *m == mark).count() == 1;
        (matches!(mark, '.' | ',') && (1..=2).contains(&after) && once).then_some(at)
    });
    let mut plain = String::new();
    for (at, c) in raw.char_indices() {
        if c.is_ascii_digit() {
            plain.push(c);
        } else if Some(at) == decimal {
            plain.push('.');
        }
    }
    plain.parse().ok()
}

/// A Latin sign or word ends where a letter does not follow it.
fn ends(sign: &str, rest: &str) -> bool {
    !sign.starts_with(|c: char| c.is_ascii_alphabetic())
        || !rest.starts_with(|c: char| c.is_ascii_alphabetic())
}

/// The amount a sign before a number starts at `at`, and how many bytes it takes.
fn signed(text: &str, at: usize) -> Option<(usize, Amount)> {
    let rest = &text[at..];
    let before = text[..at].chars().next_back();
    let &(sign, currency) = SIGNS.iter().find(|(sign, _)| {
        rest.starts_with(sign)
            && (!sign.starts_with(|c: char| c.is_ascii_alphabetic())
                || !before.is_some_and(|c| c.is_ascii_alphabetic()))
    })?;
    let gap = sign.len() + spaces(&rest[sign.len()..]);
    let len = number(&rest[gap..]);
    if len == 0 {
        return None;
    }
    let value = value(&rest[gap..gap + len])?;
    let end = gap + len;
    let amount = Amount {
        text: rest[..end].to_owned(),
        currency,
        value,
    };
    Some((end, amount))
}

/// The amount a number followed by its sign or word starts at `at`, and how many bytes it takes.
fn unit(rest: &str) -> Option<(usize, Amount)> {
    let len = number(rest);
    let gap = len + spaces(&rest[len..]);
    let after = &rest[gap..];
    let &(word, currency, times) = UNITS
        .iter()
        .find(|(word, _, _)| after.starts_with(word) && ends(word, &after[word.len()..]))?;
    let value = value(&rest[..len])? * times;
    let end = gap + word.len();
    let amount = Amount {
        text: rest[..end].to_owned(),
        currency,
        value,
    };
    Some((end, amount))
}

/// Every amount in `text`, with the byte where it starts, in order.
pub fn amounts(text: &str) -> Vec<(usize, Amount)> {
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(c) = text[at..].chars().next() {
        if let Some((len, amount)) = signed(text, at) {
            found.push((at, amount));
            at += len;
            continue;
        }
        // A number starts a word, or follows Korean, Japanese or Chinese: 판매가1,290,000원.
        let after_word = text[..at]
            .chars()
            .next_back()
            .is_some_and(|b| b.is_ascii_alphanumeric() || matches!(b, '.' | ','));
        if c.is_ascii_digit() && !after_word {
            if let Some((len, amount)) = unit(&text[at..]) {
                found.push((at, amount));
                at += len;
                continue;
            }
            at += number(&text[at..]).max(1);
            continue;
        }
        at += c.len_utf8();
    }
    found
}

/// The amount in `text` nearest to the words at `start..end`, after them before before them.
pub fn near(text: &str, (start, end): (usize, usize)) -> Option<Amount> {
    let mut from = (text[..start].char_indices().rev())
        .nth(BEFORE - 1)
        .map_or(0, |(at, _)| at);
    // Never from the middle of a number.
    while let Some(c) = text[..from].chars().next_back() {
        if !(c.is_ascii_digit() || matches!(c, ',' | '.')) {
            break;
        }
        from -= c.len_utf8();
    }
    let to = (text[end..].char_indices())
        .nth(AFTER)
        .map_or(text.len(), |(at, _)| end + at);
    amounts(&text[from..to])
        .into_iter()
        .map(|(at, amount)| {
            let at = from + at;
            let distance = if at >= end {
                at - end
            } else {
                2 * start.saturating_sub(at)
            };
            (distance, amount)
        })
        .min_by_key(|(distance, _)| *distance)
        .map(|(_, amount)| amount)
}

/// The key of the lowest amount, when two or more places show different amounts of the currency
/// most of them show; none when they agree or name no amount.
pub fn cheapest<K: Copy>(found: &[(K, &Amount)]) -> Option<K> {
    let mut counts: Vec<(&str, usize)> = Vec::new();
    for (_, amount) in found {
        match counts.iter_mut().find(|(c, _)| *c == amount.currency) {
            Some((_, n)) => *n += 1,
            None => counts.push((amount.currency, 1)),
        }
    }
    let currency = counts
        .into_iter()
        .reduce(|a, b| if b.1 > a.1 { b } else { a })?
        .0;
    let same: Vec<(K, f64)> = (found.iter())
        .filter(|(_, amount)| amount.currency == currency)
        .map(|(key, amount)| (*key, amount.value))
        .collect();
    let low = same
        .iter()
        .copied()
        .reduce(|a, b| if b.1 < a.1 { b } else { a })?;
    let differ = same.iter().any(|(_, value)| *value > low.1);
    differ.then_some(low.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> Vec<(String, &'static str, f64)> {
        amounts(text)
            .into_iter()
            .map(|(_, a)| (a.text, a.currency, a.value))
            .collect()
    }

    #[test]
    fn a_number_is_an_amount_only_with_its_currency() {
        assert!(read("MacBook Air 13 M4 2026").is_empty());
        assert_eq!(
            read("13형 1,290,000원"),
            [("1,290,000원".to_owned(), "KRW", 1_290_000.0)]
        );
        assert_eq!(read("Total: USD 12"), [("USD 12".to_owned(), "USD", 12.0)]);
        assert_eq!(
            read("판매가1,290,000원"),
            [("1,290,000원".to_owned(), "KRW", 1_290_000.0)]
        );
        assert_eq!(
            read("1 299,00 €"),
            [("1 299,00 €".to_owned(), "EUR", 1299.0)]
        );
    }
}
