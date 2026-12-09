//! The shell's words (ADR 0250, ADR 0276): the menu bar, the tray, the dialogs' titles and the
//! notices the shell sends read them from its catalogs, `desktop/desk/shell/messages/<language>.json` in
//! the format of `specs/app/v0/messages.schema.json`, embedded at build time. The lookup is
//! `messageText`'s (`@endue-ai/bridge`): a language that lacks an id reads it in English, an id
//! English lacks too reads as the id itself, and `{name}` is filled from the parameters, a missing
//! one reading as nothing.

use std::sync::LazyLock;

use desk_boot::report::Channel;
use desk_bridge::{Message, MessageCatalog};

pub use desk_core::Language;

/// The catalogs, English's first. One that does not read (a test catches it) is empty here.
static CATALOGS: LazyLock<[MessageCatalog; Language::ALL.len()]> =
    LazyLock::new(|| Language::ALL.map(|language| parse(source(language))));

fn source(language: Language) -> &'static str {
    match language {
        Language::En => include_str!("../messages/en.json"),
        Language::Ko => include_str!("../messages/ko.json"),
        Language::Ja => include_str!("../messages/ja.json"),
        Language::Zh => include_str!("../messages/zh.json"),
        Language::Fr => include_str!("../messages/fr.json"),
        Language::De => include_str!("../messages/de.json"),
    }
}

fn parse(text: &str) -> MessageCatalog {
    serde_json::from_str(text).unwrap_or_else(|why| {
        Channel::Shell
            .error(format!(
                "a catalog of the shell's words does not read ({why})"
            ))
            .say();
        MessageCatalog::new()
    })
}

/// The catalog of `language`.
pub fn catalog(language: Language) -> &'static MessageCatalog {
    &CATALOGS[language as usize]
}

/// Message `id` in `language`, as written: `{name}` and all, for a caller that fills it later.
pub fn text(language: Language, id: &str) -> String {
    lookup(language, id, None)
}

/// Message `id` in `language`, each `{name}` replaced by its parameter; one not given reads as
/// nothing. A plural message takes its form from the `count` parameter.
pub fn filled(language: Language, id: &str, params: &[(&str, &str)]) -> String {
    lookup(language, id, Some(params))
}

fn lookup(language: Language, id: &str, params: Option<&[(&str, &str)]>) -> String {
    let (message, rules) = match catalog(language).get(id) {
        Some(own) => (own, language),
        None => match catalog(Language::En).get(id) {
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
    use super::{Category, Language, catalog, category, fill, filled};

    #[test]
    fn every_catalog_reads_and_says_every_word() {
        let english = catalog(Language::En);
        assert!(!english.is_empty());
        for language in Language::ALL {
            assert_eq!(Language::of(language.code()), Some(language));
            assert!(
                catalog(language).keys().eq(english.keys()),
                "{language:?} says other words than English"
            );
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
        assert_eq!(
            filled(Language::Ko, "desk.no.such", &[("count", "1")]),
            "desk.no.such"
        );
    }
}
