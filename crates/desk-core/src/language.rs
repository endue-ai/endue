//! The languages the desk speaks (ADR 0250, ADR 0458), as `desk.language` and the catalogs' file names
//! write them. `LANGUAGES` in `@endue-ai/bridge` is the same list.

/// A language of the desk. English comes first: it is the fallback.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Language {
    #[default]
    En,
    Ko,
    Ja,
    Zh,
    Fr,
    De,
}

impl Language {
    pub const ALL: [Language; 6] = [
        Language::En,
        Language::Ko,
        Language::Ja,
        Language::Zh,
        Language::Fr,
        Language::De,
    ];

    /// Its code, as `desk.language` and the catalogs' file names write it.
    pub fn code(self) -> &'static str {
        match self {
            Language::En => "en",
            Language::Ko => "ko",
            Language::Ja => "ja",
            Language::Zh => "zh",
            Language::Fr => "fr",
            Language::De => "de",
        }
    }

    /// The language a code names, if the desk speaks it.
    pub fn of(code: &str) -> Option<Self> {
        (Self::ALL.into_iter()).find(|language| language.code() == code)
    }

    /// Its name in English, as a brain is told it.
    pub(crate) fn name(self) -> &'static str {
        match self {
            Language::En => "English",
            Language::Ko => "Korean",
            Language::Ja => "Japanese",
            Language::Zh => "Simplified Chinese",
            Language::Fr => "French",
            Language::De => "German",
        }
    }
}
