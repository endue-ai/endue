//! How an element is named again: its app's pid and its path from the application element. A path is
//! only as good as the interface it was read from, so a reference may carry what the element must
//! still be: its role, its name, where it was, and whether it was on or open (ADR 0897). One that
//! changed answers `not_found` instead of letting an action reach another, or undo what someone
//! switched meanwhile.

use super::{Checked, Element, normalize_role};
use crate::{Error, Rect, not_found};

/// How far an element may stand from where it was seen and still be there: a layout settling.
const SLACK: f64 = 4.0;

/// Roles whose place says nothing: a menu's items have none until it opens.
const PLACELESS: [&str; 3] = ["menuitem", "menubaritem", "menu"];

/// An element named by its app's pid and its path from the application element.
#[derive(Debug, Clone, PartialEq)]
pub struct ElementRef {
    pub pid: i32,
    pub path: Vec<u32>,
    /// The role the element must still have, if any.
    pub role: Option<String>,
    /// The name (`Element::name`) it must still have, if any.
    pub title: Option<String>,
    /// Where it must still be, if anywhere: for an element another one looks just like.
    pub frame: Option<Rect>,
    /// Whether it was on when it was seen, and whether it was open: a press would turn it back.
    pub checked: Option<Checked>,
    pub expanded: Option<bool>,
}

impl ElementRef {
    pub fn new(pid: i32, path: Vec<u32>) -> Self {
        Self {
            pid,
            path,
            role: None,
            title: None,
            frame: None,
            checked: None,
            expanded: None,
        }
    }

    /// The application element of `pid`.
    pub fn app(pid: i32) -> Self {
        Self::new(pid, Vec::new())
    }

    pub fn expecting(mut self, role: &str) -> Self {
        self.role = Some(role.to_owned());
        self
    }

    /// It must still carry this name.
    pub fn named(mut self, title: impl Into<String>) -> Self {
        self.title = Some(title.into());
        self
    }

    /// It must still be here.
    pub fn at(mut self, frame: Rect) -> Self {
        self.frame = Some(frame);
        self
    }

    /// It must still be on or off, and open or closed, as it was; `None` for what it did not say.
    pub fn in_state(mut self, checked: Option<Checked>, expanded: Option<bool>) -> Self {
        (self.checked, self.expanded) = (checked, expanded);
        self
    }

    /// Whether anything but its place in the tree is checked.
    pub fn expects(&self) -> bool {
        self.role.is_some()
            || self.title.is_some()
            || self.frame.is_some()
            || self.checked.is_some()
            || self.expanded.is_some()
    }

    /// `pid 412, path 0/3/1`.
    pub fn describe(&self) -> String {
        if self.path.is_empty() {
            return format!("the app of pid {}", self.pid);
        }
        let path: Vec<String> = self.path.iter().map(u32::to_string).collect();
        format!("element {} of pid {}", path.join("/"), self.pid)
    }

    /// `not_found` when `now`, the element at this path, is not the one this reference was made of:
    /// another role, another name, somewhere else, or switched since. What it does not say now is no
    /// difference.
    pub fn check(&self, now: &Element) -> Result<(), Error> {
        if let Some(role) = &self.role
            && normalize_role(role) != normalize_role(&now.role)
        {
            return Err(self.changed(&now.role, role));
        }
        if let Some(title) = &self.title
            && now.name() != Some(title.as_str())
        {
            let found = now
                .name()
                .map_or("unnamed".to_owned(), |n| format!("{n:?}"));
            return Err(self.changed(&found, &format!("{title:?}")));
        }
        let placeless = PLACELESS.contains(&normalize_role(&now.role).as_str());
        if let (Some(then), Some(at), false) = (&self.frame, &now.frame, placeless)
            && !near(then, at)
        {
            return Err(self.changed(&format!("at {at}"), &format!("at {then}")));
        }
        if let (Some(then), Some(on)) = (self.checked, now.checked())
            && then != on
        {
            return Err(self.changed(on.word(), then.word()));
        }
        if let (Some(then), Some(open)) = (self.expanded, now.expanded)
            && then != open
        {
            let word = |open| if open { "open" } else { "closed" };
            return Err(self.changed(word(open), word(then)));
        }
        Ok(())
    }

    fn changed(&self, now: &str, then: &str) -> Error {
        not_found(format!(
            "{} is now {now}, not {then}; read the tree again",
            self.describe()
        ))
    }
}

/// Whether two frames are the same place, a layout's settling aside.
fn near(a: &Rect, b: &Rect) -> bool {
    [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height]
        .into_iter()
        .all(|by| by.abs() <= SLACK)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ErrorCode;

    fn send() -> Element {
        Element::new("AXButton")
            .title("보내기")
            .frame(Rect::new(10.0, 10.0, 80.0, 24.0))
    }

    #[test]
    fn a_reference_holds_the_element_to_its_role_its_name_and_its_place() {
        let bare = ElementRef::new(412, vec![0, 3]);
        assert!(!bare.expects() && bare.check(&send()).is_ok());
        let full = bare
            .clone()
            .expecting("button")
            .named("보내기")
            .at(Rect::new(13.0, 7.0, 80.0, 24.0));
        assert!(full.expects());
        full.check(&send()).expect("a few points of settling");
        for other in [
            Element::new("AXLink").title("보내기"),
            send().title("삭제"),
            Element::new("AXButton"),
            send().frame(Rect::new(10.0, 40.0, 80.0, 24.0)),
        ] {
            let error = full.check(&other).unwrap_err();
            assert_eq!(error.code, ErrorCode::NotFound);
            let says = "element 0/3 of pid 412 is now";
            assert!(error.message.starts_with(says), "{}", error.message);
        }
    }

    #[test]
    fn a_switch_someone_turned_meanwhile_is_not_turned_back() {
        let wifi = |value: &str| Element::new("AXCheckBox").title("Wi-Fi").value(value);
        let seen = ElementRef::new(1, vec![2]).in_state(wifi("0").checked(), None);
        assert!(seen.expects() && seen.check(&wifi("0")).is_ok());
        let error = seen.check(&wifi("1")).unwrap_err();
        assert!(error.message.contains("is now on, not off"), "{error}");
        let mut row = Element::new("AXDisclosureTriangle");
        assert!(seen.check(&row).is_ok(), "it does not say");
        row.expanded = Some(true);
        let closed = ElementRef::new(1, vec![2]).in_state(None, Some(false));
        let error = closed.check(&row).unwrap_err();
        assert!(error.message.contains("is now open, not closed"), "{error}");
        row.expanded = Some(false);
        assert!(closed.check(&row).is_ok());
    }

    #[test]
    fn a_menus_items_and_an_element_with_no_frame_are_not_held_to_a_place() {
        let then = Rect::new(0.0, 0.0, 0.0, 0.0);
        let item = Element::new("AXMenuItem")
            .title("Export…")
            .frame(Rect::new(300.0, 90.0, 200.0, 22.0));
        let reference = ElementRef::new(1, vec![1]).at(then);
        assert!(reference.check(&item).is_ok());
        assert!(reference.check(&Element::new("AXButton")).is_ok());
    }
}
