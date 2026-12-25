//! A control in words, in the desk's language: its name as the screen shows it and its kind,
//! `"Send" (button)`, `“보내기” 버튼`; one with no name by its tooltip, or by its kind alone.

use desk_computer::ax::{Element, normalize_role};

use super::words::{english, phrase, say};
use crate::Language;

/// The longest name or text a line quotes.
pub(super) const LINE: usize = 60;

/// The roles each kind covers, and the phrase that names it.
const KINDS: [(&[&str], &str); 14] = [
    (&["tabbutton", "tab"], "kind.tab"),
    (&["button", "togglebutton"], "kind.button"),
    (&["link"], "kind.link"),
    (&["checkbox", "switch", "toggle"], "kind.checkbox"),
    (&["radiobutton"], "kind.option"),
    (&["menuitem", "menubaritem"], "kind.menuitem"),
    (&["popupbutton", "menubutton"], "kind.menu"),
    (&["securetextfield"], "kind.password"),
    (
        &["textfield", "textarea", "searchfield", "combobox"],
        "kind.field",
    ),
    (&["row", "cell", "listitem", "dockitem"], "kind.item"),
    (&["image"], "kind.image"),
    (&["slider", "incrementor"], "kind.slider"),
    (&["statictext", "text", "heading"], "kind.text"),
    (&["window", "sheet", "dialog"], "kind.window"),
];

/// Text as a line quotes it: its first line, cut, in the language's marks.
pub(super) fn quote(language: Option<Language>, text: &str) -> String {
    let line = text.lines().map(str::trim).find(|line| !line.is_empty());
    let line = line.unwrap_or_default();
    let mut cut: String = line.chars().take(LINE).collect();
    if cut.chars().count() < line.chars().count() || text.trim().lines().count() > 1 {
        cut.push('…');
    }
    marked(language, &cut)
}

/// The whole of `text`, a line of the screen, in the language's marks.
pub(super) fn marked(language: Option<Language>, text: &str) -> String {
    if english(language) {
        format!("\"{}\"", text.replace('"', "'"))
    } else {
        format!("“{text}”")
    }
}

/// The word for `element`'s kind: its subrole's first, then its role's.
fn kind(language: Option<Language>, element: &Element) -> &'static str {
    let role = Some(normalize_role(&element.role));
    let subrole = element.subrole.as_deref().map(normalize_role);
    let found = [subrole, role].into_iter().flatten().find_map(|role| {
        let covers = |(roles, _): &&(&[&str], &'static str)| roles.contains(&role.as_str());
        KINDS.iter().find(covers).map(|(_, key)| *key)
    });
    phrase(language, found.unwrap_or("kind.other"))
}

/// `element` in words.
pub(super) fn control(language: Option<Language>, element: &Element) -> String {
    let kind = kind(language, element);
    match element.name().or(element.help.as_deref()) {
        Some(name) => {
            let name = quote(language, name);
            say(language, "named", &[("name", &name), ("kind", kind)])
        }
        None => say(language, "nameless", &[("kind", kind)]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_control_is_its_name_and_its_kind_in_every_language() {
        let send = Element::new("AXButton").title("보내기");
        assert_eq!(control(None, &send), "\"보내기\" (button)");
        assert_eq!(control(Some(Language::Ko), &send), "“보내기” 버튼");
        assert_eq!(control(Some(Language::Zh), &send), "“보내기”按钮");
        let mut icon = Element::new("AXButton");
        icon.help = Some("보내기".to_owned());
        assert_eq!(control(Some(Language::Ko), &icon), "“보내기” 버튼");
        let bare = Element::new("AXButton");
        assert_eq!(control(None, &bare), "a button with no name");
        assert_eq!(control(Some(Language::Ko), &bare), "이름 없는 버튼");
        let secret = Element::new("AXTextField")
            .subrole("AXSecureTextField")
            .value("hunter2");
        for language in Language::ALL {
            let said = control(Some(language), &secret);
            assert!(!said.contains("hunter2") && !said.is_empty(), "{said}");
        }
        let odd = Element::new("AXUnknownThing").title("X");
        assert_eq!(control(None, &odd), "\"X\" (control)");
        for (_, key) in KINDS {
            assert_ne!(phrase(None, key), key, "the table has no {key}");
        }
    }

    #[test]
    fn a_long_name_or_one_of_several_lines_is_cut_to_one() {
        let long = "가".repeat(80);
        assert_eq!(
            quote(None, &long).chars().filter(|c| *c == '가').count(),
            LINE
        );
        assert_eq!(quote(None, "\n  one \ntwo"), "\"one…\"");
        assert_eq!(quote(None, "a \"b\""), "\"a 'b'\"");
        assert_eq!(quote(Some(Language::De), ""), "“”");
    }
}
