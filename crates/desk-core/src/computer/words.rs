//! The phrases of an act on the computer in the desk's six languages (ADR 0896): `words.txt`, one
//! phrase a line, so a card, the banner and a replay say one act in one way.

use crate::Language;

/// `key | en | ko | ja | zh | fr | de`, the order of `Language::ALL`.
const TABLE: &str = include_str!("words.txt");

/// The phrase named `key`, in English without a language; the key itself where the table has none,
/// which the tests refuse.
pub(super) fn phrase(language: Option<Language>, key: &'static str) -> &'static str {
    find(language, key).unwrap_or(key)
}

/// The phrase named `key`, which may be of no phrase at all: a verb of the person's own connector.
pub(super) fn find(language: Option<Language>, key: &str) -> Option<&'static str> {
    let language = language.unwrap_or_default();
    let column = 1 + Language::ALL
        .iter()
        .position(|one| *one == language)
        .unwrap_or_default();
    TABLE
        .lines()
        .filter(|line| !line.starts_with('#'))
        .map(|line| line.split('|').map(str::trim))
        .find_map(|mut line| (line.next() == Some(key)).then(|| line.nth(column - 1)))
        .flatten()
}

/// The phrase named `key` with each `{part}` its value.
pub(super) fn say(
    language: Option<Language>,
    key: &'static str,
    values: &[(&str, &str)],
) -> String {
    fill(phrase(language, key), values)
}

/// `template` with each `{part}` its value, in one pass: a value that holds a part stays as it is.
pub(super) fn fill(template: &str, values: &[(&str, &str)]) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        rest = &rest[open..];
        let found = values.iter().find(|(part, _)| {
            rest[1..]
                .strip_prefix(part)
                .is_some_and(|after| after.starts_with('}'))
        });
        match found {
            Some((part, value)) => {
                out.push_str(value);
                rest = &rest[part.len() + 2..];
            }
            None => {
                out.push('{');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// Whether the desk speaks English here.
pub(super) fn english(language: Option<Language>) -> bool {
    matches!(language, Some(Language::En) | None)
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;

    fn parts(text: &str) -> BTreeSet<&str> {
        text.split('{')
            .skip(1)
            .filter_map(|rest| rest.split_once('}').map(|(part, _)| part))
            .collect()
    }

    #[test]
    fn every_phrase_is_said_in_every_language_with_the_same_parts() {
        let mut keys = BTreeSet::new();
        for line in TABLE.lines().filter(|line| !line.starts_with('#')) {
            let cells: Vec<&str> = line.split('|').map(str::trim).collect();
            assert_eq!(cells.len(), 7, "{line}");
            assert!(keys.insert(cells[0]), "{} is there twice", cells[0]);
            for cell in &cells[1..] {
                assert!(!cell.is_empty(), "{line}");
                assert_eq!(parts(cell), parts(cells[1]), "{line}");
            }
        }
    }

    #[test]
    fn a_value_that_looks_like_a_part_is_left_as_it_is() {
        let said = fill("{a} and {b}", &[("a", "{b}"), ("b", "{x} {")]);
        assert_eq!(said, "{b} and {x} {");
        assert_eq!(fill("{c}", &[("a", "x")]), "{c}");
        assert_eq!(
            say(Some(Language::Ko), "press", &[("it", "“확인” 버튼")]),
            "“확인” 버튼 누르기"
        );
    }
}
