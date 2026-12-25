//! A line typed to her on the island: what of it reaches the desk.

/// The most characters of a line typed on it.
const LINE: usize = 4000;

/// The line the person typed, without the space around it and no longer than [`LINE`]; nothing for
/// one that says nothing.
pub(super) fn line(typed: &str) -> Option<String> {
    let line: String = typed.trim().chars().take(LINE).collect();
    (!line.is_empty()).then_some(line)
}

#[cfg(test)]
mod tests {
    use super::{LINE, line};

    #[test]
    fn a_typed_line_goes_without_the_space_around_it_and_one_that_says_nothing_does_not() {
        assert_eq!(line("  안녕? \n").as_deref(), Some("안녕?"));
        assert_eq!(
            line("first\nsecond").as_deref(),
            Some("first\nsecond"),
            "a pasted line keeps its own breaks"
        );
        for nothing in ["", "   ", "\n\t"] {
            assert_eq!(line(nothing), None, "{nothing:?}");
        }
    }

    #[test]
    fn a_typed_line_is_cut_between_letters_never_in_one() {
        let long = "가".repeat(LINE + 1);
        assert_eq!(line(&long).map(|l| l.chars().count()), Some(LINE));
        let exactly = "a".repeat(LINE);
        assert_eq!(line(&exactly).as_deref(), Some(exactly.as_str()));
    }
}
