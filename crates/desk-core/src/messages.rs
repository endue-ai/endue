//! Message catalogs a Rust part of the desk reads (ADR 0250, ADR 0276): its words are in
//! `messages/<language>.json`, in the format of `specs/app/v0/messages.schema.json`, embedded at
//! build time. The lookup is `messageText`'s (`@endue-ai/bridge`): a language that lacks an id
//! reads it in English, an id English lacks too reads as the id itself, and `{name}` is filled from
//! the parameters, a missing one reading as nothing.

use desk_bridge::{Message, MessageCatalog};

use crate::language::Language;

/// One part's catalogs, in `Language::ALL`'s order.
pub struct Catalogs([MessageCatalog; Language::ALL.len()]);

impl Catalogs {
    /// The catalogs `source` gives as text. One that does not read (a test catches it) is empty,
    /// and `failed` hears why.
    pub fn read(source: fn(Language) -> &'static str, failed: impl Fn(&str)) -> Self {
        Self(Language::ALL.map(|language| {
            serde_json::from_str(source(language)).unwrap_or_else(|why| {
                failed(&why.to_string());
                MessageCatalog::new()
            })
        }))
    }

    /// The catalog of `language`.
    pub fn of(&self, language: Language) -> &MessageCatalog {
        let [en, ko, ja, zh, fr, de] = &self.0;
        match language {
            Language::En => en,
            Language::Ko => ko,
            Language::Ja => ja,
            Language::Zh => zh,
            Language::Fr => fr,
            Language::De => de,
        }
    }

    /// Message `id` in `language`, as written: `{name}` and all, for a caller that fills it later.
    pub fn text(&self, language: Language, id: &str) -> String {
        self.lookup(language, id, None)
    }

    /// Message `id` in `language`, each `{name}` replaced by its parameter; one not given reads as
    /// nothing. A plural message takes its form from the `count` parameter.
    pub fn filled(&self, language: Language, id: &str, params: &[(&str, &str)]) -> String {
        self.lookup(language, id, Some(params))
    }

    fn lookup(&self, language: Language, id: &str, params: Option<&[(&str, &str)]>) -> String {
        let (message, rules) = match self.of(language).get(id) {
            Some(own) => (own, language),
            None => match self.of(Language::En).get(id) {
                Some(english) => (english, Language::En),
                None => return id.to_owned(),
            },
        };
        let count = params.and_then(|params| param(params, "count"));
        let chosen = match message {
            Message::MessageText(text) => text,
            Message::Plural(plural) => match count.map(|count| category(rules, count)) {
                Some(Category::One) => plural.one.as_ref().unwrap_or(&plural.other),
                Some(Category::Many) => plural.many.as_ref().unwrap_or(&plural.other),
                _ => &plural.other,
            },
        };
        match params {
            Some(params) => fill(chosen, params),
            None => chosen.clone(),
        }
    }
}

fn param<'a>(params: &[(&str, &'a str)], name: &str) -> Option<&'a str> {
    params.iter().find(|(key, _)| *key == name).map(|(_, v)| *v)
}

/// The plural categories of the desk's languages (`Intl.PluralRules`): English's and German's
/// `one` is the count 1 written without a fraction, French's anything under 2, and French has
/// `many` for whole millions; Korean, Japanese and Chinese have only `other`.
#[derive(Debug, PartialEq, Eq)]
enum Category {
    One,
    Many,
    Other,
}

fn category(language: Language, count: &str) -> Category {
    let count = count.trim();
    match language {
        Language::En | Language::De if count == "1" => Category::One,
        Language::Fr => match count.parse::<f64>() {
            Ok(n) if n.abs() < 2.0 => Category::One,
            Ok(n) if n % 1e6 == 0.0 && !count.contains('.') => Category::Many,
            _ => Category::Other,
        },
        _ => Category::Other,
    }
}

/// Each `{name}` (word characters) replaced by its parameter; one not given reads as nothing.
fn fill(template: &str, params: &[(&str, &str)]) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let name_len = after
            .find(|c: char| !(c.is_alphanumeric() || c == '_'))
            .unwrap_or(after.len());
        if name_len > 0 && after[name_len..].starts_with('}') {
            out.push_str(param(params, &after[..name_len]).unwrap_or(""));
            rest = &after[name_len + 1..];
        } else {
            out.push('{');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A part whose Japanese lacks a word and whose German does not read.
    fn part(language: Language) -> &'static str {
        match language {
            Language::En => {
                r#"{ "a.hello": "Hello, {name}", "a.n": { "one": "{count} file", "other": "{count} files" } }"#
            }
            Language::Ko => {
                r#"{ "a.hello": "{name} 님, 안녕하세요", "a.n": { "other": "파일 {count}개" } }"#
            }
            Language::Ja => r#"{ "a.hello": "こんにちは、{name}" }"#,
            Language::De => "{ not json",
            _ => "{}",
        }
    }

    #[test]
    fn a_word_a_language_lacks_reads_in_english_and_one_nobody_has_as_its_id() {
        let failed = std::cell::Cell::new(0);
        let words = Catalogs::read(part, |why| {
            assert!(!why.is_empty());
            failed.set(failed.get() + 1);
        });
        assert_eq!(failed.get(), 1, "German alone does not read");
        let hello = |language| words.filled(language, "a.hello", &[("name", "Ada")]);
        assert_eq!(hello(Language::Ko), "Ada 님, 안녕하세요");
        assert_eq!(hello(Language::Ja), "こんにちは、Ada");
        for language in [Language::En, Language::Zh, Language::Fr, Language::De] {
            assert_eq!(hello(language), "Hello, Ada", "{language:?}");
        }
        assert_eq!(words.text(Language::Ko, "a.hello"), "{name} 님, 안녕하세요");
        assert_eq!(words.text(Language::Ko, "a.none"), "a.none");
        // A plural read in English counts as English does.
        for (language, one, two) in [
            (Language::En, "1 file", "2 files"),
            (Language::Ja, "1 file", "2 files"),
            (Language::Ko, "파일 1개", "파일 2개"),
        ] {
            let files = |n| words.filled(language, "a.n", &[("count", n)]);
            assert_eq!((files("1"), files("2")), (one.to_owned(), two.to_owned()));
        }
    }

    #[test]
    fn parameters_fill_by_name_and_braces_without_one_stay() {
        assert_eq!(fill("{a} and {b}", &[("a", "1"), ("b", "2")]), "1 and 2");
        assert_eq!(fill("{missing}!", &[]), "!");
        assert_eq!(fill("{ not one } {", &[]), "{ not one } {");
        assert_eq!(fill("키 {key} 는", &[("key", "⌥↩")]), "키 ⌥↩ 는");
    }

    #[test]
    fn each_language_takes_its_own_plural_form() {
        for (language, count, form) in [
            (Language::En, "1", Category::One),
            (Language::En, "1.0", Category::Other),
            (Language::En, "2", Category::Other),
            (Language::De, "1", Category::One),
            (Language::De, "0", Category::Other),
            (Language::Fr, "0", Category::One),
            (Language::Fr, "1.5", Category::One),
            (Language::Fr, "2", Category::Other),
            (Language::Fr, "1000000", Category::Many),
            (Language::Ko, "1", Category::Other),
            (Language::Ja, "1", Category::Other),
            (Language::Zh, "1", Category::Other),
        ] {
            assert_eq!(category(language, count), form, "{language:?} {count}");
        }
    }
}
