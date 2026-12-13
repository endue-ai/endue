//! What a line is about beyond its words (ADR 0619): groups of words that name one thing, in Korean
//! and English. A line that names a word of a group also looks for the others, so "의존성" finds
//! "Prefers pnpm over npm" and "a call" finds "회의 중에는 알림을 꺼 줘". A word with a Latin letter
//! is matched whole (plurals are written out); a Korean word anywhere in the line and at the start
//! of a word in memory, since particles and endings join it ("폴더를", "회의는"), with or without
//! its spaces ("할 일", "할일").

/// The groups. Each holds one meaning: a word in two groups would pull both. No one-syllable Korean
/// word, which hides inside others ("집" in "편집기"), and no word as common as "work" or "long".
const CONCEPTS: &[&[&str]] = &[
    // Code packages and the tools that install them.
    &[
        "npm",
        "pnpm",
        "yarn",
        "bun",
        "package",
        "packages",
        "dependency",
        "dependencies",
        "node_modules",
        "lockfile",
        "패키지",
        "의존성",
        "디펜던시",
    ],
    &[
        "folder",
        "folders",
        "directory",
        "directories",
        "dir",
        "path",
        "폴더",
        "디렉터리",
        "디렉토리",
        "경로",
    ],
    &[
        "download",
        "downloads",
        "downloaded",
        "다운로드",
        "내려받",
        "받은 파일",
    ],
    &[
        "meeting",
        "meetings",
        "call",
        "calls",
        "zoom",
        "standup",
        "standups",
        "회의",
        "미팅",
        "통화",
        "스탠드업",
    ],
    &[
        "mail",
        "email",
        "emails",
        "e-mail",
        "inbox",
        "gmail",
        "메일",
        "편지함",
    ],
    &[
        "message",
        "messages",
        "chat",
        "slack",
        "kakaotalk",
        "메시지",
        "채팅",
        "슬랙",
        "카톡",
        "카카오톡",
    ],
    &[
        "calendar",
        "schedule",
        "appointment",
        "appointments",
        "agenda",
        "일정",
        "캘린더",
        "달력",
        "약속",
        "스케줄",
    ],
    &[
        "notification",
        "notifications",
        "alert",
        "alerts",
        "do not disturb",
        "알림",
        "방해 금지",
    ],
    &[
        "browser",
        "safari",
        "chrome",
        "firefox",
        "arc",
        "브라우저",
        "사파리",
        "크롬",
        "파이어폭스",
    ],
    &[
        "editor",
        "vscode",
        "vs code",
        "vim",
        "neovim",
        "zed",
        "xcode",
        "에디터",
        "편집기",
    ],
    &[
        "terminal",
        "shell",
        "iterm",
        "zsh",
        "bash",
        "터미널",
        "명령줄",
    ],
    &[
        "music",
        "song",
        "songs",
        "playlist",
        "spotify",
        "음악",
        "노래",
        "플레이리스트",
        "멜론",
    ],
    &[
        "dark mode",
        "light mode",
        "theme",
        "appearance",
        "다크 모드",
        "라이트 모드",
        "테마",
    ],
    &[
        "language",
        "korean",
        "english",
        "japanese",
        "언어",
        "한국어",
        "영어",
        "일본어",
        "한글",
    ],
    &["volume", "mute", "loud", "볼륨", "음량", "음소거"],
    // How long her answers are.
    &[
        "brief",
        "concise",
        "detailed",
        "verbose",
        "짧게",
        "간단히",
        "간결",
        "길게",
        "자세히",
    ],
    &[
        "coffee",
        "latte",
        "lattes",
        "espresso",
        "americano",
        "decaf",
        "커피",
        "라떼",
        "에스프레소",
        "아메리카노",
        "디카페인",
    ],
    &[
        "photo",
        "photos",
        "picture",
        "pictures",
        "image",
        "images",
        "사진",
        "이미지",
        "그림",
    ],
    &[
        "screenshot",
        "screenshots",
        "screen capture",
        "스크린샷",
        "캡처",
        "캡쳐",
        "화면 찍",
    ],
    &[
        "git",
        "github",
        "commit",
        "commits",
        "branch",
        "branches",
        "깃허브",
        "커밋",
        "브랜치",
    ],
    &[
        "todo",
        "todos",
        "to-do",
        "reminder",
        "reminders",
        "할 일",
        "리마인더",
        "미리 알림",
    ],
    &[
        "note",
        "notes",
        "memo",
        "memos",
        "notion",
        "obsidian",
        "메모",
        "노션",
        "옵시디언",
    ],
    &["document", "documents", "doc", "docs", "문서"],
    &[
        "weather",
        "forecast",
        "temperature",
        "rain",
        "umbrella",
        "날씨",
        "기온",
        "일기예보",
        "우산",
    ],
    &[
        "office",
        "workplace",
        "company",
        "사무실",
        "회사",
        "직장",
        "출근",
    ],
    &["morning", "mornings", "아침", "오전"],
    &["evening", "evenings", "tonight", "저녁", "야간"],
    &["translate", "translation", "translations", "번역"],
    &[
        "dropbox",
        "icloud",
        "google drive",
        "onedrive",
        "드롭박스",
        "아이클라우드",
        "드라이브",
    ],
    &["font", "fonts", "text size", "글꼴", "폰트", "글자 크기"],
];

/// The search expression for the other words of every group the line names, or none.
pub(crate) fn expression(line: &str) -> Option<String> {
    let folded = line.to_lowercase();
    let words = latin_words(&folded);
    let joined: String = folded.split_whitespace().collect();
    let mut terms: Vec<String> = CONCEPTS
        .iter()
        .filter(|group| group.iter().any(|w| named(w, &words, &folded, &joined)))
        .flat_map(|group| group.iter().flat_map(|w| matching(w)))
        .collect();
    terms.sort();
    terms.dedup();
    (!terms.is_empty()).then(|| terms.join(" OR "))
}

/// Whether the line names `word`: whole words for a Latin one, anywhere for a Korean one.
fn named(word: &str, words: &[&str], folded: &str, joined: &str) -> bool {
    if is_latin(word) {
        let wanted = latin_words(word);
        return words.windows(wanted.len()).any(|seen| seen == wanted);
    }
    let bare: String = word.split_whitespace().collect();
    folded.contains(word) || joined.contains(&bare)
}

/// How memory's index finds `word`: a Latin word as itself, a Korean one as the start of a word,
/// spaced and unspaced.
fn matching(word: &str) -> Vec<String> {
    if is_latin(word) {
        return vec![format!("\"{}\"", latin_words(word).join(" "))];
    }
    let spaced: Vec<&str> = word.split_whitespace().collect();
    let mut found = vec![format!("\"{}\"*", spaced.join(" "))];
    if spaced.len() > 1 {
        found.push(format!("\"{}\"*", spaced.concat()));
    }
    found
}

fn is_latin(word: &str) -> bool {
    word.chars().any(|c| c.is_ascii_alphabetic())
}

/// The words of a folded text as the index splits them: letters and digits.
fn latin_words(text: &str) -> Vec<&str> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_word_belongs_to_one_group() {
        let mut seen = std::collections::BTreeSet::new();
        for word in CONCEPTS.iter().flat_map(|group| group.iter()) {
            assert!(seen.insert(*word), "{word} is in two groups");
            assert!(!word.contains('"'), "{word}");
            let syllables = word.chars().filter(|c| ('가'..='힣').contains(c)).count();
            assert!(is_latin(word) || syllables > 1, "{word} is one syllable");
        }
    }

    #[test]
    fn a_line_names_a_group_by_whole_latin_words_and_korean_stems() {
        assert!(expression("I'm joining a call now").is_some());
        assert!(expression("she called me").is_none(), "called is not call");
        assert!(expression("새 폴더를 어디에 만들까?").is_some());
        assert!(
            expression("할일 목록 보여 줘").is_some(),
            "할 일 without its space"
        );
        assert!(expression("what a lovely afternoon").is_none());
        let found = expression("의존성 추가").unwrap_or_default();
        assert!(
            found.contains("\"pnpm\"") && found.contains("\"의존성\"*"),
            "{found}"
        );
    }
}
