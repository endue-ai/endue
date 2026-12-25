//! The person's own words that override the order (ADR 0907). Eris reaches for an installed app's
//! command first, then an official app the desk offers, then the market, then making an app; the
//! runtime says so in the descriptions of the three tools it concerns
//! (`packages/runtime/src/policies/app-order.ts`). Two kinds of words in the person's own line skip
//! the official offer, deterministically, in the six languages the desk speaks:
//!
//! * asking her to make an app ("앱 만들어 줘", "make me an app that…"): the turn offers no
//!   official app, so nothing installs at once against what they said;
//! * asking her to look in the market ("마켓에서 찾아 줘", "find it in the market"): the turn
//!   offers none either, and an official app installed from her search waits for the person's one
//!   review, as a market app does.
//!
//! "Make" counts only with an app word next to it, so "사진을 흑백으로 만들어 줘" or "make a
//! collection of requests" changes nothing.

/// What the person's own words asked for in place of the order.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Asked {
    /// That she make an app.
    Make,
    /// That she look in the market.
    Market,
}

/// The verbs that make something, in English, French and German.
const MAKE_VERBS: [&str; 18] = [
    "make",
    "build",
    "create",
    "write",
    "code",
    "fais",
    "faire",
    "crée",
    "créer",
    "construis",
    "bau",
    "baue",
    "bauen",
    "erstelle",
    "erstellen",
    "mach",
    "mache",
    "schreib",
];
/// What may stand between such a verb and its article.
const TO_WHOM: [&str; 5] = ["me", "us", "moi", "mir", "uns"];
/// The articles that make the thing a new one.
const ARTICLES: [&str; 7] = ["a", "an", "some", "une", "un", "eine", "ein"];
/// The words for an app, in English, French and German.
const APP_WORDS: [&str; 12] = [
    "app",
    "apps",
    "application",
    "tool",
    "tracker",
    "widget",
    "program",
    "appli",
    "outil",
    "anwendung",
    "werkzeug",
    "programm",
];
/// The Korean words for an app, and the endings that may follow one before the verb.
const APP_WORDS_KO: [&str; 8] = [
    "앱",
    "어플",
    "애플리케이션",
    "프로그램",
    "도구",
    "툴",
    "트래커",
    "위젯",
];
const ENDINGS_KO: [&str; 5] = ["을", "를", "으로", "로", "도"];
/// What may stand between a Korean app word and the verb, and the verb's stems.
const BETWEEN_KO: [&str; 4] = ["하나", "한", "개", "좀"];
const MAKE_KO: [&str; 2] = ["만들", "짜"];
/// Japanese: an app word, an optional を, then the verb.
const APP_WORDS_JA: [&str; 2] = ["アプリ", "ツール"];
const MAKE_JA: [&str; 3] = ["作", "つく", "開発"];
/// Chinese: the verb, then an app word within a few characters.
const MAKE_ZH: [&str; 5] = ["做", "写", "开发", "创建", "搭"];
const APP_WORDS_ZH: [&str; 3] = ["应用", "工具", "小程序"];
const ZH_GAP: usize = 8;
/// The market, as words in a row (Latin) or as text (the others).
const MARKET_WORDS: [&[&str]; 12] = [
    &["the", "market"],
    &["marketplace"],
    &["app", "store"],
    &["le", "marché"],
    &["du", "marché"],
    &["au", "marché"],
    &["la", "boutique"],
    &["im", "markt"],
    &["dem", "markt"],
    &["marktplatz"],
    &["den", "markt"],
    &["im", "store"],
];
const MARKET_TEXT: [&str; 9] = [
    "마켓",
    "앱스토어",
    "앱 스토어",
    "스토어에서",
    "マーケット",
    "ストアで",
    "应用市场",
    "应用商店",
    "市场里",
];

/// What the person's own words `own` asked for in place of the order, if anything.
pub(crate) fn asked(own: &str) -> Option<Asked> {
    let lower = own.to_lowercase();
    let words = words(&lower);
    if asks_to_make(&lower, &words) {
        return Some(Asked::Make);
    }
    let market = MARKET_WORDS.iter().any(|phrase| in_a_row(&words, phrase))
        || MARKET_TEXT.iter().any(|text| lower.contains(text));
    market.then_some(Asked::Market)
}

/// `text`'s words: runs of letters and digits, an apostrophe or hyphen inside one kept apart.
fn words(text: &str) -> Vec<&str> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect()
}

/// Whether `phrase` stands in `words` in a row.
fn in_a_row(words: &[&str], phrase: &[&str]) -> bool {
    words.windows(phrase.len()).any(|w| w == phrase)
}

fn asks_to_make(lower: &str, words: &[&str]) -> bool {
    latin(words) || korean(words) || japanese(lower) || chinese(lower)
}

/// A verb, maybe "me", an article, at most two words, an app word: "make me an app", "build a
/// small tool", "crée une appli", "bau mir eine App".
fn latin(words: &[&str]) -> bool {
    words.iter().enumerate().any(|(at, word)| {
        if !MAKE_VERBS.contains(word) {
            return false;
        }
        let mut next = at + 1;
        if words.get(next).is_some_and(|w| TO_WHOM.contains(w)) {
            next += 1;
        }
        if words.get(next) == Some(&"my") && words.get(next + 1) == Some(&"own") {
            next += 1;
        } else if !words.get(next).is_some_and(|w| ARTICLES.contains(w)) {
            return false;
        }
        (next + 1..=next + 3).any(|n| words.get(n).is_some_and(|w| APP_WORDS.contains(w)))
    })
}

/// An app word with an object ending, maybe "하나", then the verb: "앱 만들어 줘", "앱을 하나
/// 만들어", "툴 하나 짜 줘", "앱만들어줘".
fn korean(words: &[&str]) -> bool {
    words.iter().enumerate().any(|(at, word)| {
        let Some(rest) = APP_WORDS_KO.iter().find_map(|w| word.strip_prefix(w)) else {
            return false;
        };
        let rest = ENDINGS_KO
            .iter()
            .find_map(|e| rest.strip_prefix(e))
            .unwrap_or(rest);
        if !rest.is_empty() {
            return MAKE_KO.iter().any(|m| rest.starts_with(m));
        }
        let after = words[at + 1..]
            .iter()
            .skip_while(|w| BETWEEN_KO.contains(w));
        after
            .take(1)
            .any(|w| MAKE_KO.iter().any(|m| w.starts_with(m)))
    })
}

/// "アプリを作って", "ツール作成".
fn japanese(lower: &str) -> bool {
    APP_WORDS_JA.iter().any(|app| {
        lower.match_indices(app).any(|(at, _)| {
            let rest = &lower[at + app.len()..];
            let rest = rest.strip_prefix('を').unwrap_or(rest);
            MAKE_JA.iter().any(|m| rest.starts_with(m))
        })
    })
}

/// "帮我做一个记账的应用": the verb, then an app word within `ZH_GAP` characters.
fn chinese(lower: &str) -> bool {
    MAKE_ZH.iter().any(|verb| {
        lower.match_indices(verb).any(|(at, _)| {
            let near: String = lower[at + verb.len()..].chars().take(ZH_GAP).collect();
            APP_WORDS_ZH.iter().any(|app| near.contains(app))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::{Asked, asked};

    #[test]
    fn words_that_ask_to_make_an_app() {
        for line in [
            "Make me an app that lists my docker containers",
            "build a small tool that converts units",
            "Can you create an app for my reading list?",
            "make my own tracker for water",
            "write me a little widget",
            "도커 컨테이너 보는 앱 만들어 줘",
            "물 마신 거 기록하는 앱 하나 만들어",
            "앱을 만들어 줘",
            "앱만들어줘",
            "환율 계산하는 툴 하나 짜 줘",
            "습관 트래커 만들어 줘",
            "家計簿のアプリを作って",
            "帮我做一个记账的应用",
            "Fais-moi une appli pour mes courses",
            "Bau mir eine kleine App für Notizen",
        ] {
            assert_eq!(asked(line), Some(Asked::Make), "{line}");
        }
    }

    #[test]
    fn make_for_something_else_is_not_an_app() {
        for line in [
            "Make this picture black and white",
            "Crop this photo and make it brighter",
            "Import my OpenAPI spec and make a collection of requests from it",
            "Build a Docker image of this app",
            "make the app window bigger",
            "사진을 흑백으로 만들어 줘",
            "curl 명령을 요청으로 가져와서 테스트 만들어 줘",
            "이 앱을 컨테이너로 만들 Dockerfile 하나 만들어 줘",
            "도커 앱이 만들어 둔 볼륨 정리해 줘",
            "list my docker containers",
            "",
        ] {
            assert_eq!(asked(line), None, "{line}");
        }
    }

    #[test]
    fn words_that_ask_for_the_market() {
        for line in [
            "Find a docker app in the market",
            "search the marketplace for a timer",
            "is there something in the app store for this?",
            "마켓에서 도커 찾아 줘",
            "앱스토어에 일정 앱 있어?",
            "マーケットでアプリを探して",
            "去应用市场找一个",
            "Cherche une appli dans la boutique",
            "Such im Markt nach einer App",
        ] {
            assert_eq!(asked(line), Some(Asked::Market), "{line}");
        }
    }

    #[test]
    fn a_store_or_a_market_of_another_kind_is_not_the_market() {
        for line in [
            "store this note in my documents",
            "how did the stock markets do today",
            "Where do I store my docker volumes?",
            "list the stores near me",
        ] {
            assert_eq!(asked(line), None, "{line}");
        }
    }

    #[test]
    fn making_wins_over_the_market() {
        let line = "마켓에 없으면 앱 하나 만들어 줘";
        assert_eq!(asked(line), Some(Asked::Make));
    }
}
