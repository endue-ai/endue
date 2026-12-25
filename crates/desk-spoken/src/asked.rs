//! Whether a line may be the answer to what was just asked (ADR 0985): "저장해 줘" after "변경한 내용을
//! 저장할까요?" says what to save, and is no key to press in the app in front.

use crate::text::normalize;

/// The letters of a word that tell it whatever it ends in: "speichern", "speichere".
const STEM: usize = 4;

/// Whether `line` may answer `said`: that ends in a question, and shares a word with the line.
pub fn answers(line: &str, said: &str) -> bool {
    let mut lines = said.lines().rev();
    let last = lines.find(|line| line.chars().any(char::is_alphanumeric));
    let Some((asked, after)) = last.and_then(|last| {
        let mark = last.rfind(['?', '？'])?;
        Some(last.split_at(mark))
    }) else {
        return false;
    };
    let asked = normalize(asked);
    let said = |word: &str| shares(word, &asked);
    !after.chars().any(char::is_alphanumeric) && normalize(line).split(' ').any(said)
}

/// Whether `asked` has `word`: by how it begins where words are told apart by spaces and written in
/// letters, and else by any two characters that stand together in it.
fn shares(word: &str, asked: &str) -> bool {
    let letters: Vec<char> = word.chars().collect();
    let latin = letters.iter().all(|letter| *letter < '\u{250}');
    if !latin {
        return letters
            .windows(2)
            .any(|two| asked.contains(&two.iter().collect::<String>()));
    }
    let stem = letters
        .get(..STEM)
        .map(|stem| stem.iter().collect::<String>());
    stem.is_some_and(|stem| asked.split(' ').any(|word| word.starts_with(&stem)))
}

#[cfg(test)]
mod tests {
    use super::answers;

    #[test]
    fn a_line_answers_a_question_that_has_one_of_its_words() {
        for (line, said) in [
            ("저장해 줘", "변경한 내용을 저장할까요?"),
            ("저장해줘", "문서를 고쳤어요. 저장할까요, 그냥 닫을까요?"),
            ("복사해 줘", "고친 문장이에요.\n\n**복사해 드릴까요?**\n"),
            ("뒤로 가 줘", "뒤로 갈까요? 🙂"),
            ("save it", "I changed the title. Should I save the file?"),
            (
                "Save it.",
                "Saved as a draft, or do you want it saved for good?",
            ),
            ("speichere das", "Soll ich die Datei speichern?"),
            ("enregistre", "Voulez-vous enregistrer ?"),
            ("保存して", "変更を保存しますか？"),
            ("请保存", "要保存吗？"),
        ] {
            assert!(answers(line, said), "{line}: {said}");
        }
    }

    #[test]
    fn it_answers_nothing_where_nothing_like_it_was_asked() {
        for (line, said) in [
            // She asked nothing, or something else.
            ("저장해 줘", "저장했어요."),
            ("저장해 줘", "저장할까요? 네, 저장했어요."),
            ("저장해 줘", "저장할까요?\n저장했어요."),
            ("뒤로 가 줘", "더 필요한 게 있을까요?"),
            ("copy", "Should I cut it?"),
            // Short words are everywhere.
            ("do it", "Do you want it?"),
            ("저장해 줘", ""),
            ("저장해 줘", "?"),
            ("", "저장할까요?"),
            ("…", "저장할까요?"),
        ] {
            assert!(!answers(line, said), "{line}: {said}");
        }
    }
}
