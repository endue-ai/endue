//! What of a line may be read to learn about the person who said it: their own words. What they pasted
//! or quote is somebody's, what they dictate for somebody else is said to that one, a line that names a
//! password is nobody's to keep, and a line of a page is no line. `said/words.rs` has the words that tell.

mod words;

use words::{GERMAN_SENDS, MAILS, SECRETS, SENDS, TELLS_HER, TO_HER};

/// The fewest and the most letters of a line that is read.
const FEWEST: usize = 4;
const MOST: usize = 400;
/// The most lines of what one person says at once.
const LINES: usize = 4;
/// A quoted part of so many letters or more is somebody's words, not a name.
const QUOTED: usize = 6;

/// The marks a quotation begins and ends with.
const QUOTES: [(char, char); 9] = [
    ('"', '"'),
    ('“', '”'),
    ('„', '“'),
    ('«', '»'),
    ('「', '」'),
    ('『', '』'),
    ('‘', '’'),
    ('《', '》'),
    ('`', '`'),
];

/// The person's own words in `line`, or nothing where none of them may be read.
pub fn readable(line: &str) -> Option<String> {
    let lower = line.to_lowercase();
    if SECRETS.iter().any(|word| lower.contains(word)) {
        return None;
    }
    let own: Vec<&str> = line
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('>'))
        .collect();
    if own.len() > LINES || own.iter().any(|line| line.starts_with("```")) {
        return None;
    }
    let own = without_quotes(&own.join(" "))?;
    let own = without_dictated(&own);
    let words: Vec<&str> = own.split_whitespace().filter(|w| !is_address(w)).collect();
    let own = words.join(" ");
    let letters = own.chars().filter(|c| c.is_alphanumeric()).count();
    (letters >= FEWEST && own.chars().count() <= MOST).then_some(own)
}

/// `text` without what it quotes; nothing when a quotation in it does not end.
fn without_quotes(text: &str) -> Option<String> {
    let mut own = String::new();
    let mut rest = text;
    while let Some((at, end)) = rest.char_indices().find_map(|(at, c)| {
        // An apostrophe opens nothing.
        let opens = QUOTES.iter().find(|(open, _)| *open == c)?;
        Some((at, opens.1))
    }) {
        let opened = &rest[at..];
        let inside = opened.chars().next().map_or(0, char::len_utf8);
        let length = opened[inside..].find(end)?;
        let quoted = &opened[inside..inside + length];
        own.push_str(&rest[..at]);
        if quoted.chars().count() < QUOTED {
            own.push_str(quoted);
        }
        rest = &opened[inside + length + end.len_utf8()..];
    }
    own.push_str(rest);
    Some(own)
}

/// `text` up to the colon that something for somebody else comes after, or that a text to work on does.
fn without_dictated(text: &str) -> &str {
    let mut marks = text.char_indices().filter(|(_, c)| matches!(c, ':' | '：'));
    let dictates = |(at, mark): &(usize, char)| {
        let after = text[at + mark.len_utf8()..].chars().next();
        // The colon of an hour or of an address.
        let inside = after.is_some_and(|c| c.is_ascii_digit() || c == '/');
        !inside && is_for_another(&format!(" {} ", text[..*at].to_lowercase()))
    };
    marks.find(dictates).map_or(text, |(at, _)| &text[..at])
}

/// Whether what comes after the words `before` is told to somebody else than her.
fn is_for_another(before: &str) -> bool {
    let has = |text: &str, words: &[&str]| words.iter().any(|word| text.contains(word));
    let mut others = before.to_owned();
    for to_her in TO_HER {
        others = others.replace(to_her, " ");
    }
    let ends = others.trim_end();
    // "Let Dana know", "跟 Dana 说".
    let lets_know =
        others.contains(" let ") && ends.ends_with(" know") && !ends.ends_with("you know");
    let says_to = others.contains('跟') && ends.ends_with('说') && !ends.ends_with("你说");
    let sends = has(&others, &SENDS) || has(&others, &GERMAN_SENDS) || lets_know || says_to;
    sends || (has(before, &MAILS) && !has(before, &TELLS_HER))
}

fn is_address(word: &str) -> bool {
    word.contains("://") || word.starts_with("www.") || word.starts_with('/')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(line: &str) -> Option<String> {
        readable(line)
    }

    #[test]
    fn a_line_is_read_as_it_was_said() {
        for line in [
            "나 땅콩 알레르기 있으니까 식당 고를 때 빼 줘",
            "I'm allergic to cats, it's why I can't visit",
            "えびアレルギーだから外して",
        ] {
            assert_eq!(read(line).as_deref(), Some(line));
        }
        assert_eq!(
            read("  나는\n 부산 살아 ").as_deref(),
            Some("나는 부산 살아")
        );
    }

    #[test]
    fn what_is_quoted_is_not_the_persons() {
        assert_eq!(
            read("\"저는 부산에 삽니다\" 이거 번역해 줘").as_deref(),
            Some("이거 번역해 줘")
        );
        assert_eq!(
            read("Traduis « j'habite à Nantes » en anglais").as_deref(),
            Some("Traduis en anglais")
        );
        assert_eq!(
            read("Übersetze „Ich wohne in Köln“ ins Englische").as_deref(),
            Some("Übersetze ins Englische")
        );
        // A name in marks is the person's word for something.
        assert_eq!(
            read("우리 고양이는 \"보리\"야").as_deref(),
            Some("우리 고양이는 보리야")
        );
        assert_eq!(
            read("번역해 줘 \"저는 부산에 삽니다"),
            None,
            "it never ends"
        );
    }

    #[test]
    fn what_is_dictated_for_somebody_else_is_not_read() {
        for (line, own) in [
            (
                "Email Dana: I've worked here for ten years and I love it",
                "Email Dana",
            ),
            (
                "Dana에게 메일 보내 줘: 여기서 10년 일했고 정말 좋아요",
                "Dana에게 메일 보내 줘",
            ),
            (
                "Danaにメールして：ここで十年働いています",
                "Danaにメールして",
            ),
            ("给 Dana 发邮件：我在这里工作十年了", "给 Dana 发邮件"),
            (
                "Écris à Dana : je travaille ici depuis dix ans",
                "Écris à Dana",
            ),
            (
                "Schreib Dana: Ich arbeite seit zehn Jahren hier",
                "Schreib Dana",
            ),
            ("At 9:30 text Leo: I'm at home", "At 9:30 text Leo"),
            (
                "Say this to Dana: I've worked here for years",
                "Say this to Dana",
            ),
            ("Fix this sentence: I works at a bank", "Fix this sentence"),
            (
                "이 문장 다듬어 줘: 저는 은행에서 일합니다",
                "이 문장 다듬어 줘",
            ),
            ("Danaに言って：私は銀行で働いています", "Danaに言って"),
            // She is asked to remember the errand, and not what the message says.
            (
                "Remember to email Dana: I live in Oslo now",
                "Remember to email Dana",
            ),
            (
                "Tell Sam the rule: I never work on Fridays",
                "Tell Sam the rule",
            ),
            (
                "다나한테 메일 보내는 거 기억해: 저는 베를린에 살아요",
                "다나한테 메일 보내는 거 기억해",
            ),
            ("팀장님께 전달해 줘: 저는 내일 쉽니다", "팀장님께 전달해 줘"),
            (
                "지현이한테 이렇게 말해 줘: 나 부산 살아",
                "지현이한테 이렇게 말해 줘",
            ),
            ("Let Dana know: I live in Oslo now", "Let Dana know"),
            ("Préviens Dana : je vis à Oslo", "Préviens Dana"),
            ("Dis-lui : je vis à Oslo", "Dis-lui"),
            ("Richte Dana aus: Ich wohne in Oslo", "Richte Dana aus"),
            ("跟 Dana 说：我住在奥斯陆", "跟 Dana 说"),
            ("帮我写给 Dana：我住在奥斯陆", "帮我写给 Dana"),
            ("Danaに知らせて：オスロに住んでいます", "Danaに知らせて"),
        ] {
            assert_eq!(read(line).as_deref(), Some(own), "{line}");
        }
        // What they tell her after a colon is their own.
        for line in [
            "One more thing: I'm allergic to nuts",
            "참고로 말해 두면: 나 땅콩 알레르기 있어",
            "Pour info : je suis végétarien",
            "Write this down: I'm allergic to nuts",
            "Tell you what: I hate coriander",
            "One rule for emails: always keep them short",
            "내 메일 규칙: 항상 존댓말로 짧게 써",
            "메일 쓸 때 기억해 줘: 나는 존댓말만 써",
            "メールのルール：いつも短く書いて",
            "写邮件的规则：一律用中文",
            "Retiens ça pour mes mails : je signe toujours Léa",
            "Merk dir für E-Mails: ich duze alle Kollegen",
            "I'll let you know: I work from home",
            "我跟你说：我对花生过敏",
            "Ich sag dir was: Ich hasse Koriander",
            "메일 보낼 때 참고해: 나는 존댓말만 써",
            "When you write to clients: we never use first names",
            "Wake me at 6:30 and send no mail before 9:00",
            "메일은 9:00 전에 알리지 마",
        ] {
            assert_eq!(read(line).as_deref(), Some(line));
        }
    }

    #[test]
    fn a_pasted_text_is_not_read() {
        let mail = "이거 요약해 줘\n안녕하세요\n저는 김민수입니다\n서울에 삽니다\n감사합니다";
        assert_eq!(read(mail), None);
        assert_eq!(read(&"나는 서울에 살아 ".repeat(60)), None);
        assert_eq!(read("```\nlet me = 1;\n```"), None);
        assert_eq!(
            read("> 저는 서울에 삽니다\n이 사람한테 답장 써 줘").as_deref(),
            Some("이 사람한테 답장 써 줘")
        );
    }

    #[test]
    fn a_line_with_a_secret_is_nobodys_to_keep() {
        for line in [
            "와이파이 비밀번호는 hanok2026이야",
            "My Password is hunter2",
            "Mein Passwort ist geheim",
            "私のパスワードはneko",
            "我的密码是一二三",
            "Mon mot de passe est chaton",
        ] {
            assert_eq!(read(line), None, "{line}");
        }
    }

    #[test]
    fn a_word_or_an_address_is_no_line() {
        for line in ["", " ", "응", "ok", "https://example.com/a", "👍👍👍👍"] {
            assert_eq!(read(line), None, "{line}");
        }
        assert_eq!(
            read("https://example.com/a 이거 요약해 줘").as_deref(),
            Some("이거 요약해 줘")
        );
    }
}
