//! The apps installed here, found by what the person calls them (ADR 0899): the name the system
//! shows in their language, and the file's own, so `메모` and `Notes` are one app.

use unicode_normalization::UnicodeNormalization;

use crate::apps::App;

/// The fewest letters of a name that are looked for with others between them (`카톡` in `카카오톡`).
const LOOSE: usize = 2;

/// An installed app: the id `Launch::BundleId` takes, and its names, the one shown first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Installed {
    pub bundle_id: String,
    pub names: Vec<String>,
    /// It shows nothing of its own when it opens: a helper of the system's, a background program.
    pub helper: bool,
}

impl Installed {
    pub fn new(bundle_id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            bundle_id: bundle_id.into(),
            names: vec![name.into()],
            helper: false,
        }
    }

    /// Marked as one that shows nothing of its own, or not.
    pub fn helper(mut self, helper: bool) -> Self {
        self.helper = helper;
        self
    }

    /// With another name it goes by; one it has already, or an empty one, adds nothing.
    pub fn also(mut self, name: impl Into<String>) -> Self {
        let name = name.into();
        if !name.trim().is_empty() && !self.names.contains(&name) {
            self.names.push(name);
        }
        self
    }

    /// The name the person sees.
    pub fn name(&self) -> &str {
        self.names.first().map_or(&self.bundle_id, |name| name)
    }

    /// Whether `app` is this app, running.
    pub fn is(&self, app: &App) -> bool {
        (app.bundle_id.as_deref()).is_some_and(|id| id.eq_ignore_ascii_case(&self.bundle_id))
    }

    /// How close `words` (as `plain` makes them) are to one of its names, or its id's last part:
    /// 0 the same, then a name that starts with them, a word of one that does, one that holds
    /// them, and one that holds their letters in order. `None` when none does.
    fn distance(&self, words: &str) -> Option<u8> {
        let last = self.bundle_id.rsplit('.').next().unwrap_or_default();
        let last = last.to_owned();
        self.names
            .iter()
            .chain([&last])
            .filter_map(|name| near(name, words))
            .min()
    }
}

/// `text` in lower case with only its letters, each whole, and digits.
fn plain(text: &str) -> String {
    let letters = text.nfc().filter(|c| c.is_alphanumeric());
    letters.flat_map(char::to_lowercase).collect()
}

fn near(name: &str, words: &str) -> Option<u8> {
    let whole = plain(name);
    if whole == words {
        return Some(0);
    }
    if whole.starts_with(words) {
        return Some(1);
    }
    let starts = |(at, _): (usize, char)| plain(&name[at..]).starts_with(words);
    let parts = name.char_indices().filter(|(at, c)| {
        c.is_alphanumeric() && !(name[..*at].chars().next_back()).is_some_and(char::is_alphanumeric)
    });
    if parts.into_iter().any(starts) {
        return Some(2);
    }
    if whole.contains(words) {
        return Some(3);
    }
    let mut letters = whole.chars();
    let first = letters.next();
    let mut wanted = words.chars();
    let loose = words.chars().count() >= LOOSE
        && first.is_some()
        && first == wanted.next()
        && wanted.all(|w| letters.any(|letter| letter == w));
    loose.then_some(4)
}

/// The apps `words` name, the closest first and then the shorter name; all of them by name when
/// `words` is `None`. Each id once.
pub fn named(mut apps: Vec<Installed>, words: Option<&str>) -> Vec<Installed> {
    apps.sort_by_key(|app| app.name().to_lowercase());
    let mut seen = std::collections::HashSet::new();
    apps.retain(|app| seen.insert(app.bundle_id.to_lowercase()));
    let Some(words) = words.map(plain) else {
        return apps;
    };
    if words.is_empty() {
        return Vec::new();
    }
    let mut found: Vec<(u8, usize, Installed)> = apps
        .into_iter()
        .filter_map(|app| {
            let distance = app.distance(&words)?;
            Some((distance, app.name().chars().count(), app))
        })
        .collect();
    // Letters in order are a guess: only when nothing better is there.
    if found.iter().any(|(distance, ..)| *distance < 4) {
        found.retain(|(distance, ..)| *distance < 4);
    }
    found.sort_by_key(|(distance, length, _)| (*distance, *length));
    found.into_iter().map(|(_, _, app)| app).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn apps() -> Vec<Installed> {
        vec![
            Installed::new("com.apple.Notes", "메모").also("Notes"),
            Installed::new("com.kakao.KakaoTalkMac", "카카오톡").also("KakaoTalk"),
            Installed::new("com.microsoft.VSCode", "Visual Studio Code"),
            Installed::new("com.apple.dt.Xcode", "Xcode"),
            Installed::new("com.apple.TextEdit", "텍스트 편집기").also("TextEdit"),
            Installed::new("com.apple.Notes", "메모"),
        ]
    }

    fn first(words: &str) -> Option<String> {
        let found = named(apps(), Some(words)).into_iter().next()?;
        Some(found.bundle_id)
    }

    #[test]
    fn an_app_is_found_by_any_name_it_goes_by_the_closest_first() {
        assert_eq!(first("메모").as_deref(), Some("com.apple.Notes"));
        assert_eq!(first("notes").as_deref(), Some("com.apple.Notes"));
        assert_eq!(first(" Note ").as_deref(), Some("com.apple.Notes"));
        assert_eq!(first("카톡").as_deref(), Some("com.kakao.KakaoTalkMac"));
        assert_eq!(first("kakao").as_deref(), Some("com.kakao.KakaoTalkMac"));
        assert_eq!(first("code").as_deref(), Some("com.microsoft.VSCode"));
        assert_eq!(first("vscode").as_deref(), Some("com.microsoft.VSCode"));
        assert_eq!(first("텍스트편집기").as_deref(), Some("com.apple.TextEdit"));
        assert_eq!(first("편집기").as_deref(), Some("com.apple.TextEdit"));
        assert_eq!(first("photoshop"), None);
        assert_eq!(first("  ·"), None, "no letters name nothing");
    }

    #[test]
    fn a_name_with_its_letters_in_parts_is_the_same_name() {
        let parts: String = "한컴오피스 한글".nfd().collect();
        assert_ne!(parts, "한컴오피스 한글");
        let app = || vec![Installed::new("com.hancom.hwp", parts.clone())];
        for words in ["한컴오피스 한글", "한글", &parts] {
            assert_eq!(named(app(), Some(words)).len(), 1, "{words}");
        }
        assert!(named(app(), Some("한셀")).is_empty());
    }

    #[test]
    fn every_app_once_and_by_name_without_words() {
        let all = named(apps(), None);
        assert_eq!(all.len(), 5);
        assert_eq!(all[0].name(), "Visual Studio Code");
        let app = Installed::new("a.b", "B").also("B").also(" ");
        assert_eq!(app.names, ["B"]);
    }

    #[test]
    fn a_guess_shows_only_when_nothing_better_does() {
        let found = named(
            vec![
                Installed::new("a", "Mail"),
                Installed::new("b", "Mission Control Ail"),
            ],
            Some("mail"),
        );
        assert_eq!(found.len(), 1);
    }
}
