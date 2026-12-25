//! The shell's words (ADR 0250, ADR 0276): the menu bar, the tray, the dialogs' titles and the
//! notices the shell sends read them from its catalogs, `desktop/desk/shell/messages/<language>.json`,
//! as `desk_core::messages` reads any part's.

use std::sync::LazyLock;

use desk_boot::report::Channel;
use desk_bridge::MessageCatalog;
use desk_core::messages::Catalogs;

pub use desk_core::Language;

static CATALOGS: LazyLock<Catalogs> = LazyLock::new(|| {
    Catalogs::read(source, |why| {
        Channel::Shell
            .error(format!(
                "a catalog of the shell's words does not read ({why})"
            ))
            .say();
    })
});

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

/// The catalog of `language`.
pub fn catalog(language: Language) -> &'static MessageCatalog {
    CATALOGS.of(language)
}

/// Message `id` in `language`, as written: `{name}` and all, for a caller that fills it later.
pub fn text(language: Language, id: &str) -> String {
    CATALOGS.text(language, id)
}

/// Message `id` in `language`, each `{name}` replaced by its parameter; one not given reads as
/// nothing. A plural message takes its form from the `count` parameter.
pub fn filled(language: Language, id: &str, params: &[(&str, &str)]) -> String {
    CATALOGS.filled(language, id, params)
}

#[cfg(test)]
mod tests {
    use super::{Language, catalog, filled};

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
        assert_eq!(
            filled(Language::Ko, "desk.no.such", &[("count", "1")]),
            "desk.no.such"
        );
    }
}
