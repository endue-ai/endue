//! What changed in a version, in the market's words (ADR 0933): a market entry's `notes`, signed
//! with its index. A listing carries them only for a signed market (`MarketSigner::Market`): the
//! endue index and any other index are not signed, and the desk's release list has no notes. They
//! are plain text: control characters other than a line break and a tab go, and so do those nobody
//! sees (`desk_text::hidden`), which could make it read as something else. The ends are trimmed and
//! the text cut to `MOST` characters, as the schema allows; nothing left is none.

use desk_bridge::MarketSigner;

/// The most characters of notes kept (`MarketEntry.notes`' `maxLength`).
pub(crate) const MOST: usize = 1000;

/// The notes a listing carries of an entry whose index `signer` checked.
pub(crate) fn shown_notes(notes: Option<String>, signer: Option<MarketSigner>) -> Option<String> {
    if signer != Some(MarketSigner::Market) {
        return None;
    }
    let text: String = notes?.chars().filter(|c| kept(*c)).take(MOST).collect();
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

/// Whether `c` stays in notes: a line break, a tab, or what is neither a control character nor
/// hidden.
fn kept(c: char) -> bool {
    matches!(c, '\n' | '\t') || !(c.is_control() || desk_text::hidden(c))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MARKET: Option<MarketSigner> = Some(MarketSigner::Market);

    fn shown(text: &str) -> Option<String> {
        shown_notes(Some(text.to_owned()), MARKET)
    }

    #[test]
    fn only_a_signed_markets_notes_are_shown() {
        let notes = || Some("Faster.".to_owned());
        assert_eq!(shown_notes(notes(), MARKET).as_deref(), Some("Faster."));
        assert_eq!(shown_notes(notes(), Some(MarketSigner::Release)), None);
        assert_eq!(shown_notes(notes(), None), None);
        assert_eq!(shown_notes(None, MARKET), None);
    }

    #[test]
    fn control_and_direction_characters_go_and_line_breaks_stay() {
        assert_eq!(
            shown("a\u{0}b\u{7f}c\u{85}d\r\ne\tf\u{202e}g\u{2067}h\u{61c}i").as_deref(),
            Some("abcd\ne\tfghi")
        );
    }

    #[test]
    fn the_text_is_trimmed_and_cut_to_the_most_characters() {
        let long = "가".repeat(MOST + 5);
        assert_eq!(shown(&long).map(|t| t.chars().count()), Some(MOST));
        assert_eq!(shown("  Faster.\n\n").as_deref(), Some("Faster."));
        assert_eq!(shown(" \n\t\u{202e} "), None);
        assert_eq!(shown(""), None);
    }
}
