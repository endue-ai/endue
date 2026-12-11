//! macOS lists character and sound-effect voices alongside its conversational voices.
use std::{process::Command, sync::OnceLock};

pub(super) fn for_language(lang: &str) -> Option<&'static str> {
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
    choose(CATALOG.get()?, lang)
}

/// Whether `lang` has a list of preferred voices.
#[cfg(test)]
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

fn choose<'a>(catalog: &'a str, lang: &str) -> Option<&'a str> {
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
            let rank = preferred.iter().position(|&v| v == base)?;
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
        assert_eq!(choose(catalog, "en"), Some("Daniel"));
        assert_eq!(choose(catalog, "ko"), Some("Eddy (한국어(한국))"));
        let natural = "Minsu ko_KR # 안녕\nReed (한국어(대한민국)) ko_KR # 안녕";
        assert_eq!(choose(natural, "ko"), Some("Minsu"));
        // Without a male voice in the language she still speaks.
        let female = "Samantha en_US # Hello\nYuna ko_KR # 안녕";
        assert_eq!(choose(female, "en"), Some("Samantha"));
        assert_eq!(choose(female, "ko"), Some("Yuna"));
        assert_eq!(choose("Boing en_US # Hello\nYuna ko_KR # 안녕", "en"), None);
        assert_eq!(
            choose("Ava (Enhanced) en_US # Hi", "en"),
            Some("Ava (Enhanced)")
        );
    }

    #[test]
    fn japanese_chinese_french_and_german_have_their_own_voices() {
        let catalog = "Kyoko ja_JP # こんにちは\nOtoya ja_JP # こんにちは\nTingting zh_CN # 你好\n\
            Meijia zh_TW # 你好\nThomas fr_FR # Bonjour\nAmélie fr_CA # Bonjour\n\
            Anna de_DE # Hallo\nMarkus de_DE # Hallo\nEddy (Deutsch (Deutschland)) de_DE # Hallo";
        assert_eq!(choose(catalog, "ja"), Some("Otoya"));
        assert_eq!(choose(catalog, "zh"), Some("Tingting"));
        assert_eq!(choose(catalog, "fr"), Some("Thomas"));
        assert_eq!(choose(catalog, "de"), Some("Markus"));
        let female = "Kyoko ja_JP # こんにちは\nAnna de_DE # Hallo";
        assert_eq!(choose(female, "ja"), Some("Kyoko"));
        assert_eq!(choose(female, "de"), Some("Anna"));
        // macOS's own default for the language speaks a voice with no list.
        assert_eq!(choose("Monica es_ES # Hola", "es"), None);
    }
}
