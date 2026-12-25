//! The words by which the person asks Eris to update or remove apps (ADR 0929), in the desk's six
//! languages. English, German and French words are matched whole; Korean, Japanese and Chinese
//! stems inside a word, since those languages join words and endings. A command's id or a tool's
//! name inside the line (`desk.apps.remove`, `desk_apps_remove`) names nothing, so an agent cannot
//! ask for itself; a negation anywhere in the line asks nothing; a line that asks both acts asks
//! neither. One word too few only leaves the act to the person, in Settings.

/// What the person asked of their apps.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Act {
    Update,
    Remove,
}

/// Whole words.
const UPDATE_WORDS: &[&str] = &[
    "update",
    "upgrade",
    "aktualisiere",
    "aktualisieren",
    "updaten",
    "actualise",
    "actualiser",
];
const REMOVE_WORDS: &[&str] = &[
    "remove",
    "uninstall",
    "delete",
    "entferne",
    "entfernen",
    "lösche",
    "löschen",
    "deinstalliere",
    "deinstallieren",
    "supprime",
    "supprimer",
    "désinstalle",
    "désinstaller",
    "enlève",
    "enlever",
];
const ALL_WORDS: &[&str] = &[
    "all",
    "every",
    "everything",
    "alle",
    "allen",
    "alles",
    "sämtliche",
    "tous",
    "toutes",
    "tout",
    "다",
];
const APP_WORDS: &[&str] = &[
    "app",
    "apps",
    "application",
    "applications",
    "appli",
    "applis",
    "anwendung",
    "anwendungen",
];

/// Stems, matched inside a word.
const UPDATE_STEMS: &[&str] = &["업데이트", "업뎃", "갱신", "更新", "アップデート", "升级"];
const REMOVE_STEMS: &[&str] = &[
    "지워",
    "지우",
    "삭제",
    "제거",
    "없애",
    "削除",
    "アンインストール",
    "删除",
    "卸载",
    "移除",
];
const ALL_STEMS: &[&str] = &[
    "전부",
    "모두",
    "모든",
    "전체",
    "全部",
    "すべて",
    "全て",
    "所有",
];
const APP_STEMS: &[&str] = &["앱", "어플", "アプリ", "应用"];

/// Phrases, looked for in the plain line: French says "update" in three words.
const UPDATE_PHRASES: &[&str] = &["à jour", "a jour"];

/// What turns an ask into its opposite, looked for in the line as it is written, lower-cased and
/// padded with a space at each end: an apostrophe makes "don't" no word.
const NOT: &[&str] = &[
    "n't",
    "n’t",
    " not ",
    "never",
    "without",
    " nicht ",
    " kein",
    " ne ",
    " n'",
    " pas ",
    "지 마",
    "지마",
    "지 말",
    "지말",
    "말고",
    "없이",
    "금지",
    "안 ",
    "しないで",
    "ないで",
    "不要",
    "别",
    "不用",
];

/// The line's words, lower-cased, without the punctuation around them, joined by single spaces;
/// a word that still holds `.`, `_`, `:`, `/`, a quote, a brace or `=` is an identifier and left
/// out.
pub(crate) fn plain(line: &str) -> String {
    let words: Vec<String> = line
        .split_whitespace()
        .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()))
        .filter(|w| !w.is_empty())
        .filter(|w| !w.contains(['.', '_', ':', '/', '"', '\'', '{', '}', '=']))
        .map(str::to_lowercase)
        .collect();
    words.join(" ")
}

fn has(plain: &str, whole: &[&str], stems: &[&str]) -> bool {
    plain
        .split(' ')
        .any(|w| whole.contains(&w) || stems.iter().any(|stem| w.contains(stem)))
}

/// The one act `line` asks of the apps, or none: none when it holds a negation or both acts.
pub(crate) fn act(line: &str) -> Option<Act> {
    let padded = format!(" {} ", line.to_lowercase());
    if NOT.iter().any(|not| padded.contains(not)) {
        return None;
    }
    let plain = plain(line);
    let update =
        has(&plain, UPDATE_WORDS, UPDATE_STEMS) || UPDATE_PHRASES.iter().any(|p| plain.contains(p));
    let remove = has(&plain, REMOVE_WORDS, REMOVE_STEMS);
    match (update, remove) {
        (true, false) => Some(Act::Update),
        (false, true) => Some(Act::Remove),
        _ => None,
    }
}

/// Whether `line` says all, or speaks of apps without naming one (`named`).
pub(crate) fn all(line: &str, named: bool) -> bool {
    let plain = plain(line);
    has(&plain, ALL_WORDS, ALL_STEMS) || (!named && has(&plain, APP_WORDS, APP_STEMS))
}

/// Whether `line` names `name` (lower-cased): found in its plain words, with no Latin letter or
/// digit right before or after it, so "notes" is not in "footnotes" but is in "notes를".
pub(crate) fn names(line: &str, name: &str) -> bool {
    let plain = plain(line);
    let name = name.trim().to_lowercase();
    if name.chars().count() < 2 {
        return false;
    }
    let latin = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric());
    plain.match_indices(&name).any(|(at, _)| {
        let before = plain[..at].chars().next_back();
        let after = plain[at + name.len()..].chars().next();
        !latin(before) && !latin(after)
    })
}

#[cfg(test)]
#[path = "apps_asked_words/tests.rs"]
mod tests;
