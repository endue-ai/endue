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

fn choose<'a>(catalog: &'a str, lang: &str) -> Option<&'a str> {
    // A bright male voice first (ADR 0446), then the voices she used before, so a Mac without a
    // male voice in the language still speaks. Korean's natural male voices are downloads; macOS
    // ships Reed, Eddy and Rocko.
    let preferred: &[&str] = match lang {
        "en" => &[
            "Evan", "Nathan", "Tom", "Aaron", "Alex", "Daniel", "Oliver", "Arthur", "Reed", "Eddy",
            "Rocko", "Samantha", "Ava", "Allison", "Joelle", "Susan", "Zoe", "Serena", "Karen",
            "Moira", "Tessa",
        ],
        "ko" => &["Minsu", "Jian", "Reed", "Eddy", "Rocko", "Yuna", "유나"],
        _ => return None,
    };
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
}
