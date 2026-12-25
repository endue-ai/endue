//! What a person would read on an element, and the state it shows: its name, whether it takes text,
//! whether it is on.

use super::{Element, normalize_role};

/// Whether a checkbox, a radio button or a switch is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Checked {
    On,
    Off,
    /// Some of what it stands for is.
    Mixed,
}

impl Checked {
    /// How it is written in a text: `[x]`, `[ ]` or `[-]`.
    pub fn mark(self) -> &'static str {
        match self {
            Self::On => "[x]",
            Self::Off => "[ ]",
            Self::Mixed => "[-]",
        }
    }

    /// How it is said: `on`, `off` or `partly on`.
    pub fn word(self) -> &'static str {
        match self {
            Self::On => "on",
            Self::Off => "off",
            Self::Mixed => "partly on",
        }
    }
}

/// The roles whose value is what the person types: content, never a name.
const FIELDS: [&str; 5] = [
    "textfield",
    "textarea",
    "combobox",
    "searchfield",
    "securetextfield",
];

/// Roles whose value is what they say, whatever it is.
const TEXTS: [&str; 4] = ["statictext", "text", "heading", "link"];

/// Roles that are on or off.
const SWITCHES: [&str; 6] = [
    "checkbox",
    "radiobutton",
    "switch",
    "togglebutton",
    "toggle",
    "menuitemcheckbox",
];

impl Element {
    /// Its name: its title, else its description, else what an empty field says, else its value
    /// where that is what a person reads (a text, a menu's choice; not a switch's 1 or a slider's
    /// number). What was typed into a field never names it.
    pub fn name(&self) -> Option<&str> {
        let says = |value: &&String| {
            self.is_any(&TEXTS) || (!self.takes_text() && value.chars().any(char::is_alphabetic))
        };
        [&self.title, &self.description, &self.placeholder]
            .into_iter()
            .flatten()
            .chain(self.value.as_ref().filter(says))
            .map(String::as_str)
            .find(|text| !text.trim().is_empty())
    }

    /// Its title, else its description, else its value: what a person would read on it.
    pub fn label(&self) -> Option<&str> {
        [&self.title, &self.description, &self.value]
            .into_iter()
            .flatten()
            .map(String::as_str)
            .find(|text| !text.trim().is_empty())
    }

    /// Whether `role` or the subrole is one of `roles`, all normalized.
    fn is_any(&self, roles: &[&str]) -> bool {
        [Some(&self.role), self.subrole.as_ref()]
            .into_iter()
            .flatten()
            .any(|role| roles.contains(&normalize_role(role).as_str()))
    }

    /// Whether it takes typing: a field by its role or subrole.
    pub fn takes_text(&self) -> bool {
        self.is_any(&FIELDS)
    }

    /// Whether it is a password field or other secure input, by its role or subrole.
    pub fn is_secure(&self) -> bool {
        self.is_any(&["securetextfield"])
    }

    /// Whether it is on, for what can be: `None` for anything else, or when it does not say.
    pub fn checked(&self) -> Option<Checked> {
        if !self.is_any(&SWITCHES) {
            return None;
        }
        match self.value.as_deref()?.trim() {
            "1" | "true" => Some(Checked::On),
            "0" | "false" => Some(Checked::Off),
            "2" | "mixed" => Some(Checked::Mixed),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_field_is_named_by_its_labels_never_by_what_was_typed() {
        let field = Element::new("AXTextField").value("hunter2");
        assert_eq!((field.name(), field.label()), (None, Some("hunter2")));
        let mut hinted = field.clone();
        hinted.placeholder = Some("검색".to_owned());
        assert_eq!(hinted.name(), Some("검색"));
        assert_eq!(hinted.title("받는 사람").name(), Some("받는 사람"));
        let said = Element::new("AXStaticText").title("  ").value("Unread");
        assert_eq!(said.name(), Some("Unread"));
        assert!(field.takes_text() && !said.takes_text());
        let search = Element::new("AXTextField").subrole("AXSearchField");
        assert!(search.takes_text() && !search.is_secure());
        let secret = Element::new("AXTextField").subrole("AXSecureTextField");
        assert!(secret.is_secure() && secret.value("x").name().is_none());
    }

    #[test]
    fn a_value_names_what_a_person_reads_and_not_a_switch_or_a_number() {
        let choice = Element::new("AXPopUpButton").value("Medium");
        assert_eq!(choice.name(), Some("Medium"));
        assert_eq!(Element::new("AXCheckBox").value("1").name(), None);
        assert_eq!(Element::new("AXSlider").value("0.5").name(), None);
        assert_eq!(
            Element::new("AXStaticText").value("10:42").name(),
            Some("10:42")
        );
    }

    #[test]
    fn only_what_can_be_on_says_whether_it_is() {
        let on = |role: &str, value: &str| Element::new(role).value(value).checked();
        assert_eq!(on("AXCheckBox", "1"), Some(Checked::On));
        assert_eq!(on("AXRadioButton", "0"), Some(Checked::Off));
        assert_eq!(on("checkbox", "2"), Some(Checked::Mixed));
        assert_eq!(on("AXCheckBox", "maybe"), None);
        assert_eq!(on("AXSlider", "1"), None);
        assert_eq!(Element::new("AXCheckBox").checked(), None);
        let switch = Element::new("AXCheckBox").subrole("AXSwitch").value("1");
        assert_eq!(switch.checked(), Some(Checked::On));
    }
}
