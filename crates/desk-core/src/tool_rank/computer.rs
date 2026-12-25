//! The computer a line names (ADR 0495): "Lock my computer", "이 컴퓨터에서 찾아 줘". All a person asks
//! the desk for happens on it, so the word mostly says where. It is also the name of the app that
//! looks at the screen and clicks, and so a word of every command that app has: more of them than a
//! turn has places. Counted as any other word, in Korean twice and in Japanese five times over, it
//! hid the command the rest of the line calls for. So it earns that app's commands a place's worth,
//! once, and the other words rank them; a command of another app that says it keeps what it earns.
//! In a query to `desk-tools` it is the app's name like any other.

use super::terms;

/// What the word earns each command of the app named Computer: less than a word that names one.
pub(super) const SAID: u32 = 4;
/// The word in Korean, Japanese and Chinese, the longer first: particles are joined to it.
const WIDE: &[&str] = &[
    "컴퓨터",
    "コンピューター",
    "コンピュータ",
    "パソコン",
    "电脑",
    "计算机",
];
/// The word in English and German, and in French: a word of its own.
const LATIN: &[&str] = &[
    "computer",
    "computers",
    "rechner",
    "ordinateur",
    "ordinateurs",
];

/// The terms of `line` without its word for the computer; none when it has no such word.
pub(super) fn apart(line: &str) -> Option<Vec<String>> {
    let cut = (WIDE.iter()).fold(line.to_owned(), |line, word| line.replace(word, " "));
    let mark = |c: char| !c.is_alphanumeric();
    let named = |word: &str| LATIN.iter().any(|l| l.eq_ignore_ascii_case(word));
    let rest: String = cut
        .split_inclusive(mark)
        .map(|piece| {
            let word = piece.trim_end_matches(mark);
            piece
                .strip_prefix(word)
                .filter(|_| named(word))
                .unwrap_or(piece)
        })
        .collect();
    (rest != line).then(|| terms(&rest))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_word_leaves_the_line_in_every_language_and_the_others_stay() {
        for (line, left) in [
            ("Lock my computer.", "Lock my"),
            ("COMPUTER, lock the screen", "lock the screen"),
            ("Turn the computer's volume down", "Turn the 's volume down"),
            ("컴퓨터 잠가 줘", "잠가 줘"),
            ("이 컴퓨터에서 찾아 줘", "이 에서 찾아 줘"),
            ("このコンピューターをロックして", "この をロックして"),
            ("コンピュータの音量", "の音量"),
            ("このパソコンで探して", "この で探して"),
            ("在这台电脑上找文件", "在这台 上找文件"),
            ("Verrouille l'ordinateur", "Verrouille l'"),
            ("Such auf meinem Rechner", "Such auf meinem"),
        ] {
            assert_eq!(apart(line), Some(terms(left)), "{line}");
        }
    }

    #[test]
    fn a_line_without_the_word_has_nothing_to_take_out() {
        for line in [
            "",
            "Lock the screen",
            "supercomputer news",
            "화면 잠가 줘",
            "컴퓨 터",
            "コンテナを見せて",
        ] {
            assert_eq!(apart(line), None, "{line}");
        }
    }

    #[test]
    fn a_line_that_is_only_the_word_leaves_no_terms() {
        for line in ["컴퓨터", "Computer?", "电脑", "my computer"] {
            assert_eq!(apart(line), Some(Vec::new()), "{line}");
        }
    }
}
