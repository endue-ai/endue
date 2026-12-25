//! AT-SPI's words in the crate's: role names read as the AX roles the finder, the numbers and
//! `menu_item` already know, action names as `AxAction`s, and the state bit set. Pure.

use crate::ax::AxAction;

/// The AX role of an AT-SPI role name (`GetRoleName`, which is not translated). A `menu` is an
/// item that opens a submenu, as an `AXMenuItem` with an `AXMenu` below it is on macOS. An
/// unknown role is `AX` and its words in camel case: `status bar` is `AXStatusBar`.
pub(crate) fn ax_role(atspi: &str, multi_line: bool) -> String {
    let known = match atspi.trim().to_lowercase().as_str() {
        "application" => "AXApplication",
        "frame" | "window" | "dialog" | "alert" | "file chooser" | "color chooser"
        | "font chooser" => "AXWindow",
        "push button" | "button" | "toggle button" => "AXButton",
        "push button menu" => "AXMenuButton",
        "check box" | "switch" => "AXCheckBox",
        "radio button" => "AXRadioButton",
        "menu bar" => "AXMenuBar",
        "menu" | "menu item" | "check menu item" | "radio menu item" | "tearoff menu item" => {
            "AXMenuItem"
        }
        "popup menu" => "AXMenu",
        "entry" | "password text" | "editbar" | "search box" => "AXTextField",
        "text" | "text box" | "terminal" if multi_line => "AXTextArea",
        "text" | "text box" => "AXTextField",
        "terminal" => "AXTextArea",
        "label" | "static" | "caption" | "paragraph" => "AXStaticText",
        "heading" => "AXHeading",
        "combo box" => "AXComboBox",
        "spin button" => "AXIncrementor",
        "list" | "list box" => "AXList",
        "table" => "AXTable",
        "table cell" => "AXCell",
        "table row" | "list item" | "tree item" => "AXRow",
        "tree" | "tree table" => "AXOutline",
        "page tab list" => "AXTabGroup",
        "page tab" => "AXRadioButton",
        "scroll bar" => "AXScrollBar",
        "scroll pane" | "viewport" => "AXScrollArea",
        "slider" => "AXSlider",
        "progress bar" | "level bar" => "AXProgressIndicator",
        "image" | "icon" => "AXImage",
        "link" => "AXLink",
        "tool bar" => "AXToolbar",
        "split pane" => "AXSplitGroup",
        "document web" | "document frame" => "AXWebArea",
        "panel" | "filler" | "section" | "grouping" | "generic" | "form" | "layered pane"
        | "root pane" | "internal frame" => "AXGroup",
        _ => return camel(atspi),
    };
    known.to_owned()
}

fn camel(atspi: &str) -> String {
    let mut role = String::from("AX");
    for word in atspi.split(|c: char| !c.is_alphanumeric()) {
        let mut chars = word.chars();
        if let Some(first) = chars.next() {
            role.extend(first.to_uppercase());
            role.push_str(&chars.as_str().to_lowercase());
        }
    }
    if role == "AX" {
        role.push_str("Unknown");
    }
    role
}

/// The `AxAction` an AT-SPI action name (`GetActions`) does, if any; in a text `field` to activate
/// is Return, which sends what is written there.
pub(crate) fn ax_action(atspi: &str, field: bool) -> Option<AxAction> {
    let name = atspi.trim().to_lowercase().replace(['_', '-'], " ");
    Some(match name.as_str() {
        "activate" if field => AxAction::Confirm,
        "click" | "press" | "activate" | "toggle" | "jump" | "open" => AxAction::Press,
        "showmenu" | "show menu" | "menu" | "popup" | "expand or contract" | "expand"
        | "contract" => AxAction::ShowMenu,
        "select" | "pick" => AxAction::Pick,
        "confirm" | "accept" => AxAction::Confirm,
        "cancel" | "dismiss" => AxAction::Cancel,
        "increment" => AxAction::Increment,
        "decrement" => AxAction::Decrement,
        _ => return None,
    })
}

/// The index of the AT-SPI action among `names` that does `action`, preferring the first.
pub(crate) fn action_index(names: &[String], action: AxAction, field: bool) -> Option<usize> {
    names
        .iter()
        .position(|name| ax_action(name, field) == Some(action))
}

/// The AX names of an element's AT-SPI actions, each once, in their order.
pub(crate) fn ax_actions(names: &[String], field: bool) -> Vec<String> {
    let mut actions: Vec<String> = Vec::new();
    for action in names.iter().filter_map(|name| ax_action(name, field)) {
        let name = action.name().to_owned();
        if !actions.contains(&name) {
            actions.push(name);
        }
    }
    actions
}

/// AT-SPI states (`AtspiStateType`) the driver reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum State {
    Active,
    Checked,
    Enabled,
    Expandable,
    Expanded,
    Focused,
    MultiLine,
    Selectable,
    Selected,
    Sensitive,
    Showing,
}

impl State {
    /// Its bit in a state set: its `AtspiStateType` number.
    fn bit(self) -> usize {
        match self {
            Self::Active => 1,
            Self::Checked => 4,
            Self::Enabled => 8,
            Self::Expandable => 9,
            Self::Expanded => 10,
            Self::Focused => 12,
            Self::MultiLine => 17,
            Self::Selectable => 22,
            Self::Selected => 23,
            Self::Sensitive => 24,
            Self::Showing => 25,
        }
    }
}

/// `GetState`'s answer: the state set as 32-bit words, lowest bits first.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct States(pub Vec<u32>);

impl States {
    pub(crate) fn has(&self, state: State) -> bool {
        let bit = state.bit();
        self.0
            .get(bit / 32)
            .is_some_and(|word| word & (1 << (bit % 32)) != 0)
    }

    /// Enabled, or at least sensitive, as GTK marks a control a person can use.
    pub(crate) fn enabled(&self) -> bool {
        self.has(State::Enabled) || self.has(State::Sensitive)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atspi_roles_read_as_ax_roles() {
        let cases = [
            ("push button", "AXButton"),
            ("entry", "AXTextField"),
            ("text", "AXTextField"),
            ("text box", "AXTextField"),
            ("generic", "AXGroup"),
            ("menu item", "AXMenuItem"),
            ("menu", "AXMenuItem"),
            ("menu bar", "AXMenuBar"),
            ("popup menu", "AXMenu"),
            ("frame", "AXWindow"),
            ("application", "AXApplication"),
            ("check box", "AXCheckBox"),
            ("label", "AXStaticText"),
            ("status bar", "AXStatusBar"),
            ("", "AXUnknown"),
        ];
        for (atspi, ax) in cases {
            assert_eq!(ax_role(atspi, false), ax, "{atspi}");
        }
        assert_eq!(ax_role("text", true), "AXTextArea");
        assert_eq!(ax_role("Push Button", false), "AXButton");
    }

    #[test]
    fn atspi_actions_read_as_ax_actions() {
        for name in ["click", "press", "activate", "toggle", "jump"] {
            assert_eq!(ax_action(name, false), Some(AxAction::Press), "{name}");
        }
        assert_eq!(ax_action("showmenu", false), Some(AxAction::ShowMenu));
        assert_eq!(
            ax_action("expand or contract", false),
            Some(AxAction::ShowMenu)
        );
        assert_eq!(ax_action("wiggle", false), None);
        let names: Vec<String> = ["showmenu", "click", "press"].map(str::to_owned).to_vec();
        assert_eq!(action_index(&names, AxAction::Press, false), Some(1));
        assert_eq!(action_index(&names, AxAction::Raise, false), None);
        assert_eq!(ax_actions(&names, false), ["AXShowMenu", "AXPress"]);
        // In a field to activate is Return: a press on it must not send what is written there.
        let entry = ["activate".to_owned()];
        assert_eq!(ax_actions(&entry, true), ["AXConfirm"]);
        assert_eq!(action_index(&entry, AxAction::Press, true), None);
        assert_eq!(ax_action("click", true), Some(AxAction::Press));
    }

    #[test]
    fn states_read_from_the_bit_set() {
        let states = States(vec![
            (1 << 8) | (1 << 12) | (1 << 1) | (1 << 4) | (1 << 7),
            0,
        ]);
        for state in [
            State::Enabled,
            State::Focused,
            State::Active,
            State::Checked,
        ] {
            assert!(states.has(state), "{state:?}");
        }
        assert!(!states.has(State::Showing));
        assert!(states.enabled());
        assert!(States(vec![1 << 24]).enabled(), "sensitive counts");
        assert!(!States(vec![]).enabled());
        assert!(!States(vec![]).has(State::Focused));
    }
}
