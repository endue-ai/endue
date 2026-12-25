//! That the person is not at the computer, for the brain (ADR 0960): the runtime says that the line
//! was written in their messenger (`BrainDesk.afar`) and whether the screen is locked. The core
//! words it last, right before the line, so her answer is one that can be read there.

use desk_bridge::BrainDesk;

/// Its share of the budget (desk_context.rs adds it to BUDGET).
pub(crate) const AFAR: usize = 640;

/// How the line came from afar; nothing for one typed or said here.
pub(in crate::desk_context) fn afar(desk: &BrainDesk) -> String {
    let Some(afar) = &desk.afar else {
        return String::new();
    };
    let locked = if afar.locked == Some(true) {
        " The screen is locked: what needs the pointer or the keyboard in an app cannot be done \
         until they are back, so say that at once and offer what can be done without them."
    } else {
        ""
    };
    format!(
        "[The person is away from this computer and wrote the line in their messenger. They see \
         your words there and nothing of the desk: do the work here, never point them to a window \
         or a card, and end with what came of it in one to three plain sentences. Before anything \
         is sent, the desk itself shows them the draft and asks.{locked}]\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_bridge::{BrainDeskAfar, BrainDeskAfarVia, BrainDeskSize};

    fn desk(afar: Option<BrainDeskAfar>) -> BrainDesk {
        BrainDesk {
            screen: BrainDeskSize { w: 1440, h: 900 },
            windows: Vec::new(),
            desktops: None,
            closed: None,
            capabilities: None,
            about: None,
            afar,
            answers: None,
        }
    }

    fn from(locked: Option<bool>) -> Option<BrainDeskAfar> {
        Some(BrainDeskAfar {
            via: BrainDeskAfarVia::Messenger,
            locked,
        })
    }

    #[test]
    fn a_line_from_afar_says_so_right_before_it() {
        let words = crate::desk_context::render(&desk(from(None)), &|_| Vec::new());
        let at = words.find("away from this computer").unwrap();
        assert!(at < words.find("[The person says:]").unwrap());
        assert!(!words.contains("locked"), "{words}");
        let here = crate::desk_context::render(&desk(None), &|_| Vec::new());
        assert!(!here.contains("away from this computer"), "{here}");
    }

    #[test]
    fn a_locked_screen_is_told_and_all_of_it_fits_its_share() {
        let words = afar(&desk(from(Some(true))));
        assert!(words.contains("The screen is locked"), "{words}");
        assert!(words.chars().count() <= AFAR, "{}", words.chars().count());
        assert_eq!(afar(&desk(from(Some(false)))), afar(&desk(from(None))));
    }
}
