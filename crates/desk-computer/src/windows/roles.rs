//! UI Automation read as the crate's accessibility model: control types as AX roles (so the
//! finder, the numbers and `menu_item` work unchanged), the patterns an element supports as the AX
//! actions it offers, and UIA's failures as the bridge's codes.

use crate::ErrorCode;
use crate::ax::AxAction;

/// `UIA_ButtonControlTypeId`; the others follow in the order of this table.
const FIRST_CONTROL_TYPE: i32 = 50_000;

/// UIA control types from 50000 up: their UIA name and the AX role they read as. Where AX has no
/// such role, the role is `AX` and the UIA name, so `find` by `listitem` still works.
const CONTROL_TYPES: [(&str, &str); 41] = [
    ("Button", "AXButton"),
    ("Calendar", "AXGroup"),
    ("CheckBox", "AXCheckBox"),
    ("ComboBox", "AXComboBox"),
    ("Edit", "AXTextField"),
    ("Hyperlink", "AXLink"),
    ("Image", "AXImage"),
    ("ListItem", "AXListItem"),
    ("List", "AXList"),
    ("Menu", "AXMenu"),
    ("MenuBar", "AXMenuBar"),
    ("MenuItem", "AXMenuItem"),
    ("ProgressBar", "AXProgressIndicator"),
    ("RadioButton", "AXRadioButton"),
    ("ScrollBar", "AXScrollBar"),
    ("Slider", "AXSlider"),
    ("Spinner", "AXIncrementor"),
    ("StatusBar", "AXGroup"),
    ("Tab", "AXTabGroup"),
    ("TabItem", "AXTab"),
    ("Text", "AXStaticText"),
    ("ToolBar", "AXToolbar"),
    ("ToolTip", "AXHelpTag"),
    ("Tree", "AXOutline"),
    ("TreeItem", "AXRow"),
    ("Custom", "AXGroup"),
    ("Group", "AXGroup"),
    ("Thumb", "AXValueIndicator"),
    ("DataGrid", "AXTable"),
    ("DataItem", "AXRow"),
    ("Document", "AXTextArea"),
    ("SplitButton", "AXMenuButton"),
    ("Window", "AXWindow"),
    ("Pane", "AXGroup"),
    ("Header", "AXGroup"),
    ("HeaderItem", "AXButton"),
    ("Table", "AXTable"),
    ("TitleBar", "AXGroup"),
    ("Separator", "AXSplitter"),
    ("SemanticZoom", "AXGroup"),
    ("AppBar", "AXToolbar"),
];

/// The AX role a UIA control type reads as, and the UIA name, which becomes the subrole. An
/// unknown type is `AXUnknown` without a subrole.
pub(crate) fn role(control_type: i32) -> (&'static str, Option<&'static str>) {
    usize::try_from(control_type - FIRST_CONTROL_TYPE)
        .ok()
        .and_then(|index| CONTROL_TYPES.get(index))
        .map_or(("AXUnknown", None), |(uia, ax)| (*ax, Some(*uia)))
}

/// The control patterns an element supports, as far as actions go.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Patterns {
    pub invoke: bool,
    pub toggle: bool,
    pub selection_item: bool,
    pub expand_collapse: bool,
    pub range_value: bool,
    /// The element is a window (`WindowPattern`).
    pub window: bool,
    /// `LegacyIAccessible` with a default action, the last way to press an old control.
    pub default_action: bool,
}

impl Patterns {
    /// The AX actions these patterns perform: Invoke, Toggle or a default action press; a
    /// selection item is picked; ExpandCollapse shows its menu; RangeValue steps; a window raises.
    pub(crate) fn actions(self) -> Vec<String> {
        [
            (
                self.invoke || self.toggle || self.default_action,
                AxAction::Press,
            ),
            (self.selection_item, AxAction::Pick),
            (self.expand_collapse, AxAction::ShowMenu),
            (self.range_value, AxAction::Increment),
            (self.range_value, AxAction::Decrement),
            (self.window, AxAction::Raise),
        ]
        .into_iter()
        .filter(|(offered, _)| *offered)
        .map(|(_, action)| action.name().to_owned())
        .collect()
    }
}

/// `E_ACCESSDENIED`: the provider runs at a higher integrity level, or refused.
const E_ACCESSDENIED: u32 = 0x8007_0005;
const UIA_E_ELEMENTNOTENABLED: u32 = 0x8004_0200;
const UIA_E_ELEMENTNOTAVAILABLE: u32 = 0x8004_0201;
const UIA_E_NOCLICKABLEPOINT: u32 = 0x8004_0202;
const UIA_E_PROXYASSEMBLYNOTLOADED: u32 = 0x8004_0203;
const UIA_E_NOTSUPPORTED: u32 = 0x8004_0204;
const UIA_E_INVALIDOPERATION: u32 = 0x8013_1509;
const UIA_E_TIMEOUT: u32 = 0x8013_1505;
const E_NOINTERFACE: u32 = 0x8000_4002;
const E_INVALIDARG: u32 = 0x8007_0057;
/// `RPC_E_DISCONNECTED` and `RPC_S_SERVER_UNAVAILABLE`: the app went away mid-call.
const RPC_E_DISCONNECTED: u32 = 0x8001_0108;
const RPC_S_SERVER_UNAVAILABLE: u32 = 0x8007_06BA;

/// The bridge's code for a failed UIA call's HRESULT.
pub(crate) fn code(hresult: i32) -> ErrorCode {
    match hresult.cast_unsigned() {
        E_ACCESSDENIED => ErrorCode::PermissionDenied,
        UIA_E_ELEMENTNOTAVAILABLE | RPC_E_DISCONNECTED | RPC_S_SERVER_UNAVAILABLE => {
            ErrorCode::NotFound
        }
        UIA_E_ELEMENTNOTENABLED
        | UIA_E_NOCLICKABLEPOINT
        | UIA_E_NOTSUPPORTED
        | UIA_E_INVALIDOPERATION
        | E_NOINTERFACE
        | E_INVALIDARG => ErrorCode::InvalidParams,
        UIA_E_TIMEOUT => ErrorCode::Timeout,
        UIA_E_PROXYASSEMBLYNOTLOADED => ErrorCode::Unsupported,
        _ => ErrorCode::IoError,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ax::{Element, Query, normalize_role};

    #[test]
    fn control_types_read_as_ax_roles() {
        assert_eq!(role(50_000), ("AXButton", Some("Button")));
        assert_eq!(role(50_002), ("AXCheckBox", Some("CheckBox")));
        assert_eq!(role(50_004), ("AXTextField", Some("Edit")));
        assert_eq!(role(50_005), ("AXLink", Some("Hyperlink")));
        assert_eq!(role(50_007), ("AXListItem", Some("ListItem")));
        assert_eq!(role(50_009), ("AXMenu", Some("Menu")));
        assert_eq!(role(50_010), ("AXMenuBar", Some("MenuBar")));
        assert_eq!(role(50_011), ("AXMenuItem", Some("MenuItem")));
        assert_eq!(role(50_013), ("AXRadioButton", Some("RadioButton")));
        assert_eq!(role(50_019), ("AXTab", Some("TabItem")));
        assert_eq!(role(50_020), ("AXStaticText", Some("Text")));
        assert_eq!(role(50_030), ("AXTextArea", Some("Document")));
        assert_eq!(role(50_032), ("AXWindow", Some("Window")));
        assert_eq!(role(50_033), ("AXGroup", Some("Pane")));
        assert_eq!(role(50_040), ("AXToolbar", Some("AppBar")));
        assert_eq!(role(49_999), ("AXUnknown", None));
        assert_eq!(role(50_041), ("AXUnknown", None));
        // The finder takes the AX role or the UIA name.
        let (ax, uia) = role(50_004);
        let mut edit = Element::new(ax);
        edit.subrole = uia.map(str::to_owned);
        assert!(Query::any().role("textfield").matches(&edit));
        assert!(Query::any().role("Edit").matches(&edit));
        assert_eq!(normalize_role(role(50_007).0), "listitem");
    }

    #[test]
    fn patterns_read_as_ax_actions() {
        let none = Patterns::default();
        assert!(none.actions().is_empty());
        let invoke = Patterns {
            invoke: true,
            ..none
        };
        assert_eq!(invoke.actions(), ["AXPress"]);
        let toggle = Patterns {
            toggle: true,
            default_action: true,
            ..none
        };
        assert_eq!(
            toggle.actions(),
            ["AXPress"],
            "one press, however many ways"
        );
        let item = Patterns {
            selection_item: true,
            ..none
        };
        assert_eq!(item.actions(), ["AXPick"]);
        let combo = Patterns {
            expand_collapse: true,
            ..none
        };
        assert_eq!(combo.actions(), ["AXShowMenu"]);
        let slider = Patterns {
            range_value: true,
            ..none
        };
        assert_eq!(slider.actions(), ["AXIncrement", "AXDecrement"]);
        let window = Patterns {
            window: true,
            ..none
        };
        assert_eq!(window.actions(), ["AXRaise"]);
        let menu_item = Patterns {
            invoke: true,
            expand_collapse: true,
            ..none
        };
        assert_eq!(menu_item.actions(), ["AXPress", "AXShowMenu"]);
    }

    #[test]
    fn failures_read_as_bridge_codes() {
        let code_of = |hr: u32| code(hr as i32);
        assert_eq!(code_of(0x8007_0005), ErrorCode::PermissionDenied);
        assert_eq!(code_of(0x8004_0201), ErrorCode::NotFound);
        assert_eq!(code_of(0x8001_0108), ErrorCode::NotFound);
        assert_eq!(code_of(0x8004_0200), ErrorCode::InvalidParams);
        assert_eq!(code_of(0x8004_0204), ErrorCode::InvalidParams);
        assert_eq!(code_of(0x8013_1505), ErrorCode::Timeout);
        assert_eq!(code_of(0x8000_4005), ErrorCode::IoError);
    }
}
