//! Her question answered with a press on the island (ADR 0920): the page names the question it
//! answers, and the runtime answers it only while that question is still in front.

/// The longest question id a press may name.
const ASK_ID: usize = 200;

/// A question's id as the runtime named it (`approval:<id>`, `held:<id>`): no longer than
/// [`ASK_ID`], with no space or control character in it.
pub(super) fn ask_id(id: &str) -> Option<String> {
    let fits = !id.is_empty() && id.len() <= ASK_ID;
    (fits && !id.chars().any(|c| c.is_whitespace() || c.is_control())).then(|| id.to_owned())
}

#[cfg(test)]
mod tests {
    use super::{ASK_ID, ask_id};

    #[test]
    fn a_press_names_a_question_by_its_id_alone() {
        assert_eq!(ask_id("approval:c-12").as_deref(), Some("approval:c-12"));
        assert_eq!(ask_id(&"a".repeat(ASK_ID)).map(|id| id.len()), Some(ASK_ID));
        for bad in ["", "approval: 1", "held:1\n", "input:\u{0}"] {
            assert_eq!(ask_id(bad), None, "{bad:?}");
        }
        assert_eq!(ask_id(&"a".repeat(ASK_ID + 1)), None);
    }
}
