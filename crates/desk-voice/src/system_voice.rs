//! macOS lists character and sound-effect voices alongside its conversational voices.
use std::{process::Command, sync::OnceLock};

/// The system's voice for `lang`: a woman's first where `woman`, the voice standing in for one of
/// hers that is (ADR 0773), else a man's first.
pub(super) fn for_language(lang: &str, woman: bool) -> Option<&'static str> {
    static CATALOG: OnceLock<String> = OnceLock::new();
    if CATALOG.get().is_none() {
        let out = Command::new("/usr/bin/say")
            .args(["-v", "?"])
            .output()
            .ok()?;
        if !out.status.success() || out.stdout.is_empty() {
            return None;
        }
        let _ = CATALOG.set(String::from_utf8(out.stdout).ok()?);
    }
    choose(CATALOG.get()?, lang, woman)
}

/// Whether `lang` has a list of preferred voices.
#[cfg(all(test, unix))]
pub(super) fn known(lang: &str) -> bool {
    !preferred(lang).is_empty()
}

/// A bright male voice first (ADR 0446), then the voices she used before, so a Mac without a male
/// voice in the language still speaks. Korean's natural male voices are downloads; macOS ships
/// Reed, Eddy and Rocko. In Japanese, Chinese, French and German the male voice comes first, then
/// the one macOS speaks the language in by default (ADR 0493).
fn preferred(lang: &str) -> &'static [&'static str] {
    match lang {
        "en" => &[
            "Evan", "Nathan", "Tom", "Aaron", "Alex", "Daniel", "Oliver", "Arthur", "Reed", "Eddy",
            "Rocko", "Samantha", "Ava", "Allison", "Joelle", "Susan", "Zoe", "Serena", "Karen",
            "Moira", "Tessa",
        ],
        "ko" => &["Minsu", "Jian", "Reed", "Eddy", "Rocko", "Yuna", "유나"],
        "ja" => &[
            "Otoya", "Hattori", "Reed", "Eddy", "Rocko", "Kyoko", "O-Ren",
        ],
        "zh" => &[
            "Li-mu", "Reed", "Eddy", "Rocko", "Tingting", "Yu-shu", "Lili",
        ],
        "fr" => &[
            "Thomas", "Jacques", "Reed", "Eddy", "Rocko", "Audrey", "Amélie", "Aurélie",
        ],
        "de" => &[
            "Markus", "Yannick", "Reed", "Eddy", "Rocko", "Anna", "Petra", "Helena",
        ],
        _ => &[],
    }
}

/// A woman's voices in each language, natural ones first, for a line in a woman's voice (ADR 0773):
/// macOS's default voice of the language, then its built-in Flo, Sandy and Shelley.
fn women(lang: &str) -> &'static [&'static str] {
    match lang {
        "ko" => &["Yuna", "유나", "Flo", "Sandy", "Shelley"],
        "en" => &[
            "Samantha", "Ava", "Allison", "Joelle", "Susan", "Zoe", "Serena", "Karen", "Moira",
            "Tessa", "Flo", "Sandy", "Shelley",
        ],
        "ja" => &["Kyoko", "O-Ren", "Flo", "Sandy", "Shelley"],
        "zh" => &["Tingting", "Yu-shu", "Lili", "Flo", "Sandy", "Shelley"],
        "fr" => &["Audrey", "Amélie", "Aurélie", "Flo", "Sandy", "Shelley"],
        "de" => &["Anna", "Petra", "Helena", "Flo", "Sandy", "Shelley"],
        _ => &[],
    }
}

fn choose<'a>(catalog: &'a str, lang: &str, woman: bool) -> Option<&'a str> {
    // A woman's voice comes first where asked for; a Mac without one still speaks.
    let first: &[&str] = if woman { women(lang) } else { &[] };
    let preferred = preferred(lang);
    if preferred.is_empty() {
        return None;
    }
    catalog
        .lines()
        .filter_map(|line| {
            let (name, locale) = line
                .split_once('#')?
                .0
                .trim()
                .rsplit_once(char::is_whitespace)?;
            if locale.split(['_', '-']).next()? != lang {
                return None;
            }
            let name = name.trim();
            let base = name.split_once(" (").map_or(name, |(base, _)| base);
            let rank = match first.iter().position(|&v| v == base) {
                Some(rank) => rank,
                None => first.len() + preferred.iter().position(|&v| v == base)?,
            };
            Some((rank, name))
        })
        .min_by_key(|(rank, _)| *rank)
        .map(|(_, name)| name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_reply_uses_a_male_voice_in_its_language() {
        let catalog = "Albert  en_US # Hello\nEddy (한국어(한국))  ko_KR # 안녕\nKaren en_AU # Hi\nSamantha en_US # Hello\nYuna ko_KR # 안녕\nDaniel en_GB # Hello";
        assert_eq!(choose(catalog, "en", false), Some("Daniel"));
        assert_eq!(choose(catalog, "ko", false), Some("Eddy (한국어(한국))"));
        let natural = "Minsu ko_KR # 안녕\nReed (한국어(대한민국)) ko_KR # 안녕";
        assert_eq!(choose(natural, "ko", false), Some("Minsu"));
        // Without a male voice in the language she still speaks.
        let female = "Samantha en_US # Hello\nYuna ko_KR # 안녕";
        assert_eq!(choose(female, "en", false), Some("Samantha"));
        assert_eq!(choose(female, "ko", false), Some("Yuna"));
        assert_eq!(
            choose("Boing en_US # Hello\nYuna ko_KR # 안녕", "en", false),
            None
        );
        assert_eq!(
            choose("Ava (Enhanced) en_US # Hi", "en", false),
            Some("Ava (Enhanced)")
        );
    }

    #[test]
    fn a_line_in_a_womans_voice_keeps_to_a_womans_system_voice() {
        let catalog = "Reed (한국어(대한민국)) ko_KR # 안녕\nYuna ko_KR # 안녕\nDaniel en_GB # Hello\n\
            Samantha en_US # Hello\nMinsu ko_KR # 안녕";
        assert_eq!(choose(catalog, "ko", true), Some("Yuna"));
        assert_eq!(choose(catalog, "en", true), Some("Samantha"));
        assert_eq!(choose(catalog, "ko", false), Some("Minsu"));
        let built_in = "Flo (한국어(대한민국)) ko_KR # 안녕\nReed (한국어(대한민국)) ko_KR # 안녕";
        assert_eq!(choose(built_in, "ko", true), Some("Flo (한국어(대한민국))"));
        // Without a woman's voice in the language she still speaks, in a man's.
        let men = "Reed (한국어(대한민국)) ko_KR # 안녕\nDaniel en_GB # Hello";
        assert_eq!(choose(men, "ko", true), Some("Reed (한국어(대한민국))"));
        assert_eq!(choose(men, "en", true), Some("Daniel"));
        assert_eq!(choose("Monica es_ES # Hola", "es", true), None);
    }

    #[test]
    fn japanese_chinese_french_and_german_have_their_own_voices() {
        let catalog = "Kyoko ja_JP # こんにちは\nOtoya ja_JP # こんにちは\nTingting zh_CN # 你好\n\
            Meijia zh_TW # 你好\nThomas fr_FR # Bonjour\nAmélie fr_CA # Bonjour\n\
            Anna de_DE # Hallo\nMarkus de_DE # Hallo\nEddy (Deutsch (Deutschland)) de_DE # Hallo";
        assert_eq!(choose(catalog, "ja", false), Some("Otoya"));
        assert_eq!(choose(catalog, "zh", false), Some("Tingting"));
        assert_eq!(choose(catalog, "fr", false), Some("Thomas"));
        assert_eq!(choose(catalog, "de", false), Some("Markus"));
        let female = "Kyoko ja_JP # こんにちは\nAnna de_DE # Hallo";
        assert_eq!(choose(female, "ja", false), Some("Kyoko"));
        assert_eq!(choose(female, "de", false), Some("Anna"));
        // macOS's own default for the language speaks a voice with no list.
        assert_eq!(choose("Monica es_ES # Hola", "es", false), None);
    }
}
