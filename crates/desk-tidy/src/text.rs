//! A text as it is compared with another: small, and by its letters or with spaces for its marks.

/// Whether one of `words` stands in `text`, whose marks are spaces for this.
pub(crate) fn has(text: &str, words: &[&str]) -> bool {
    let text = spaced(text);
    words.iter().any(|word| text.contains(word))
}

/// `text`, small, with a space for each of its marks and around it.
pub(crate) fn spaced(text: &str) -> String {
    let letter = |c: char| if c.is_alphanumeric() { c } else { ' ' };
    let text: String = text.to_lowercase().chars().map(letter).collect();
    format!(" {text} ")
}

/// A text by its letters and digits alone.
pub(crate) fn plain(text: &str) -> String {
    letters(text).map(|(_, c)| c).collect()
}

/// The letters and digits of a text, each small and with where it stands.
pub(crate) fn letters(text: &str) -> impl Iterator<Item = (usize, char)> {
    let of = text.char_indices().filter(|(_, c)| c.is_alphanumeric());
    of.flat_map(|(at, c)| c.to_lowercase().map(move |c| (at, c)))
}
