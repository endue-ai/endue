//! Which words cut her (ADR 0757, ADR 0853): a cut-in of the desk's language among the first words
//! since her line began, or two words of the person's own past the words that only say they listen
//! and past her own words, however the recogniser spaced them. `cut_in.rs` applies them over her
//! voice.

/// The cut-ins of each desk language. Korean, Japanese and Chinese match at the start of a word (or
/// of the words, which Japanese and Chinese do not space); the others match whole words.
const CUT_INS: &[(&str, &[&str])] = &[
    (
        "ko",
        &["잠깐", "잠시만", "아니", "멈춰", "그만", "스톱", "됐어"],
    ),
    (
        "en",
        &[
            "wait",
            "hold on",
            "hang on",
            "no",
            "stop",
            "enough",
            "never mind",
            "cancel",
        ],
    ),
    (
        "ja",
        &[
            "待って",
            "まって",
            "ちょっと待って",
            "ストップ",
            "いや",
            "やめて",
            "止めて",
        ],
    ),
    ("zh", &["等等", "等一下", "停", "不对", "不是", "别说了"]),
    (
        "fr",
        &["attends", "attendez", "non", "stop", "arrête", "arrêtez"],
    ),
    ("de", &["warte", "warten", "nein", "stopp", "stop", "halt"]),
];
/// Words that only say the person is listening: they never cut her by themselves. Matched whole.
const FILLERS: &[(&str, &[&str])] = &[
    (
        "ko",
        &[
            "응",
            "어",
            "음",
            "네",
            "예",
            "아",
            "오",
            "와",
            "흠",
            "그래",
            "맞아",
            "그렇지",
        ],
    ),
    (
        "en",
        &[
            "yeah", "yes", "yep", "uh", "um", "hmm", "mhm", "ok", "okay", "right", "oh", "ah",
            "wow", "huh", "sure",
        ],
    ),
    (
        "ja",
        &[
            "うん",
            "はい",
            "ええ",
            "そう",
            "へえ",
            "あ",
            "えっと",
            "なるほど",
        ],
    ),
    ("zh", &["嗯", "嗯嗯", "对", "是", "好", "哦", "啊"]),
    (
        "fr",
        &["oui", "ouais", "euh", "hum", "ah", "oh", "daccord", "ok"],
    ),
    (
        "de",
        &["ja", "äh", "ähm", "hm", "ach", "oh", "genau", "okay", "ok"],
    ),
];
/// A cut-in counts among this many first words heard since her line began.
const FIRST_WORDS: usize = 3;
/// The person's own words that cut her without a cut-in.
const OWN_WORDS: usize = 2;
/// The same in Japanese and Chinese, which do not space their words: characters.
const OWN_CHARS: usize = 4;
/// Lower case without the punctuation around words.
pub(super) fn normal(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .trim()
        .to_owned()
}

/// Where a cut-in of `lang` among the first words ends (how many words it takes up to and with
/// it); none when there is none, or her own line `says` it.
pub(crate) fn cut_in(lang: &str, words: &[String], says: &str) -> Option<usize> {
    let phrases = CUT_INS.iter().find(|(l, _)| *l == lang)?.1;
    let prefix = matches!(lang, "ko" | "ja" | "zh");
    let her: Vec<&str> = says.split_whitespace().collect();
    let first = &words[..words.len().min(FIRST_WORDS)];
    for (at, word) in first.iter().enumerate() {
        for phrase in phrases {
            let parts: Vec<&str> = phrase.split(' ').collect();
            let taken = &words[at..words.len().min(at + parts.len())];
            let found = if prefix {
                word.starts_with(phrase) || (at == 0 && words.concat().starts_with(phrase))
            } else {
                taken.len() == parts.len() && taken.iter().zip(&parts).all(|(w, p)| w == p)
            };
            let hers = if prefix {
                her.iter().any(|w| w.starts_with(phrase)) || says.contains(phrase)
            } else {
                her.windows(parts.len())
                    .any(|window| window == parts.as_slice())
            };
            if found && !hers {
                return Some(at + if prefix { 1 } else { parts.len() });
            }
        }
    }
    None
}

/// Whether `words`, the person's since the near voice began, cut her by themselves: two of them
/// (four characters in Japanese and Chinese) past the words that only say they listen, and not
/// words her latest lines `says` (what is left of her voice in the microphone), with no more of
/// hers among them than of the person's own.
pub(crate) fn own_words(lang: &str, words: &[String], says: &str) -> bool {
    let fillers = FILLERS
        .iter()
        .find(|(l, _)| *l == lang)
        .map_or(&[][..], |f| f.1);
    let unspaced = matches!(lang, "ja" | "zh");
    let prefix = unspaced || lang == "ko";
    let her: Vec<&str> = says.split_whitespace().collect();
    // Her words as one run: the recogniser spaces Korean, Japanese and Chinese its own way.
    let run: String = her.concat();
    let size = |word: &str| if unspaced { word.chars().count() } else { 1 };
    let (mut own, mut hers) = (0, 0);
    for word in words.iter().filter(|w| !fillers.contains(&w.as_str())) {
        let said = if prefix {
            in_her_run(lang, word, &run)
        } else {
            her.contains(&word.as_str())
        };
        if said {
            hers += size(word);
        } else {
            own += size(word);
        }
    }
    let enough = if unspaced { OWN_CHARS } else { OWN_WORDS };
    own >= enough && own >= hers
}

/// Whether `word` is one of hers in `run`, her words without their spaces: found there whole; in
/// Korean also when a run of its syllables, two at least and half the word, is found there, so an
/// ending heard otherwise ("있어요" over her "않았어요") is still hers.
fn in_her_run(lang: &str, word: &str, run: &str) -> bool {
    if run.contains(word) {
        return true;
    }
    let syllables: Vec<char> = word.chars().collect();
    let part = syllables.len().div_ceil(2).max(2);
    lang == "ko"
        && syllables.len() >= part
        && syllables
            .windows(part)
            .any(|piece| run.contains(&piece.iter().collect::<String>()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(text: &str) -> Vec<String> {
        text.split_whitespace().map(normal).collect()
    }

    #[test]
    fn a_cut_in_counts_among_the_first_words_unless_she_says_it() {
        assert_eq!(cut_in("ko", &words("잠깐만요"), ""), Some(1));
        assert_eq!(cut_in("ko", &words("어 아니 그거 말고"), ""), Some(2));
        assert_eq!(
            cut_in("ko", &words("아니"), "아니요, 그건 아직이에요."),
            None
        );
        assert_eq!(cut_in("en", &words("Hold on, open mail"), ""), Some(2));
        assert_eq!(
            cut_in("en", &words("now open mail"), ""),
            None,
            "no is a whole word"
        );
        assert_eq!(
            cut_in("en", &words("open the mail and stop"), ""),
            None,
            "too late in the line"
        );
        assert_eq!(cut_in("zh", &words("等一下我想问"), ""), Some(1));
        assert_eq!(cut_in("de", &words("Nein, morgen"), ""), Some(1));
    }

    #[test]
    fn two_words_of_the_persons_own_cut_her_past_fillers_and_her_words() {
        assert!(own_words("ko", &words("오늘 날씨 알려줘"), ""));
        assert!(own_words("ko", &words("응 내일 일정"), ""));
        assert!(!own_words("ko", &words("응 그래"), ""), "only listening");
        assert!(!own_words("ko", &words("고마워"), ""), "one word");
        assert!(
            !own_words("ko", &words("오늘 날씨는"), "오늘 날씨는 맑아요."),
            "her own line"
        );
        assert!(
            own_words("ko", &words("내일 날씨 알려줘"), "날씨 이야기를 해 볼게요."),
            "one word of hers among the person's"
        );
        assert!(
            !own_words("ko", &words("날씨 알려줘"), "날씨 이야기를 해 볼게요."),
            "one word of the person's own"
        );
        assert!(own_words("en", &words("What time is it"), ""));
        assert!(!own_words("en", &words("yeah okay"), ""));
        assert!(!own_words(
            "en",
            &words("the meeting"),
            "the meeting is at noon"
        ));
        assert!(own_words("ja", &words("今日の天気"), ""), "characters");
        assert!(!own_words("ja", &words("うん 天気"), ""), "two characters");
        assert!(own_words("zh", &words("明天的天气"), ""));
        assert!(own_words("de", &words("Wie spät ist es"), ""));
        assert!(!own_words("fr", &words("oui daccord"), ""));
    }

    #[test]
    fn what_is_left_of_her_voice_does_not_cut_her_however_it_was_heard() {
        let her = normal(
            "로컬 Codex 작업은 이미 실행 중이에요. CPU 사용량을 실시간 그래프로 보여주는 \
             작업을 진행하고 있고, 아직 완료 결과는 나오지 않았어요.",
        );
        // Her line, heard over itself, with its ending heard otherwise or spaced otherwise.
        for heard in [
            "하고 있어요",
            "진행 하고 있고",
            "진행하고있고 아직",
            "하구 있어요",
            "그래프로 보여 주는",
            "완료 결과는 나오지 않았어요",
        ] {
            assert!(!own_words("ko", &words(heard), &her), "{heard:?} cut her");
        }
        // The person still cuts her with words of their own, about her line or not.
        for heard in [
            "내일 일정 알려줘",
            "그거 말고 메일",
            "그래프 멈추고 메일 열어줘",
        ] {
            assert!(
                own_words("ko", &words(heard), &her),
                "{heard:?} did not cut her"
            );
        }
        // Japanese and Chinese are matched without the spaces the recogniser put in.
        assert!(!own_words(
            "ja",
            &words("今日の天気は"),
            "今日の 天気は 晴れです"
        ));
        assert!(!own_words("zh", &words("明天天气"), "明天 天气 很好"));
    }
}
