//! What an act is aimed at, as the screen shows it now (ADR 0896, ADR 0897): the control under its
//! point or at its reference, the field the keys go to, where a drag ends, and the window round it.
//! The card names it, the risk table reads it, and it is looked at again once the person answered:
//! an act whose window, control or field is another one by then is not sent.

use desk_bridge::{BridgeError, ComputerSeen, ErrorCode};
use desk_computer::ax::{Budget, Element, normalize_role};
use desk_computer::input::Mouse;
use desk_computer::screen::{Window, WindowScope};
use desk_computer::{Action, Computer, Point, Rect};

use super::act::Reach;
use super::around::{self, Asked};
use super::phone;
use super::scene::{self, front_of, on_screen};
use crate::handler::{error, sys_error};

/// How far a control may have settled and still be where it was.
const SLACK: f64 = 6.0;

/// The control, the drag's end and the window an act goes to, and what stands round a control that
/// does not say itself what pressing it costs; each `None` where nothing says.
#[derive(Debug, Clone, Default)]
pub(super) struct Aim {
    pub(super) element: Option<Element>,
    pub(super) end: Option<Element>,
    pub(super) window: Option<Window>,
    pub(super) asked: Option<Asked>,
}

impl Aim {
    /// Read what `actions` go to by `reach`, in the app `pid`. A reference to an element that
    /// changed or is gone is its error, before anyone is asked; what cannot be read is left out.
    pub(super) fn of(
        computer: &dyn Computer,
        reach: &Reach,
        actions: &[Action],
        pid: Option<i32>,
    ) -> Result<Self, BridgeError> {
        let Some(first) = actions.first() else {
            return Ok(Self::default());
        };
        let under = |at: Point| scene::reached(computer, at);
        // The phone tells no control of its own: its words name it (ADR 0954).
        let there = |window: Option<&Window>, at: Point| {
            phone::control(computer, window, at).or_else(|| computer.element_at(at).ok())
        };
        let front = || front_of(&on_screen(computer), pid?).cloned();
        match first.mouse() {
            Some(Mouse::Click { at, .. }) => {
                let window = under(*at);
                return Ok(Self {
                    element: there(window.as_ref(), *at),
                    window,
                    ..Self::default()
                });
            }
            Some(Mouse::Drag { from, to }) => {
                let window = under(*from);
                return Ok(Self {
                    element: there(window.as_ref(), *from),
                    end: there(window.as_ref(), *to),
                    window,
                    asked: None,
                });
            }
            Some(Mouse::Move { .. } | Mouse::Scroll { .. }) => return Ok(Self::default()),
            None => {}
        }
        Ok(match first {
            Action::Perform { element, .. } | Action::Set { element, .. } => {
                let read = computer.tree(element, Budget::new(0, 1).bare());
                let element = match read {
                    Ok(tree) => Some(tree.root.element),
                    Err(e) if e.code == ErrorCode::NotFound => return Err(sys_error(e)),
                    Err(_) => None,
                };
                Self {
                    element,
                    ..Self::default()
                }
            }
            Action::Key(_) | Action::Text(_) if matches!(reach, Reach::Frontmost) => Self {
                element: computer.focused().ok().and_then(|focus| focus.element),
                window: front(),
                ..Self::default()
            },
            Action::Window { id, .. } => {
                let all = computer.windows(WindowScope::All).unwrap_or_default();
                Self {
                    window: all.into_iter().find(|w| w.id == *id),
                    ..Self::default()
                }
            }
            _ => Self::default(),
        })
    }

    /// The same, with what stands round the control `action` presses in the app `pid`.
    pub(super) fn asking(
        self,
        computer: &dyn Computer,
        action: Option<&Action>,
        pid: Option<i32>,
    ) -> Self {
        let round = |(action, pid)| around::of(computer, pid, action, self.element.as_ref());
        let asked = action.zip(pid).and_then(round);
        Self { asked, ..self }
    }

    /// Whether the act's text goes into a password field, which nothing shows.
    pub(super) fn secure(&self) -> bool {
        self.element.as_ref().is_some_and(Element::is_secure)
    }

    /// The window alone: what an act half way through can still be held to.
    pub(super) fn window_only(&self) -> Self {
        Self {
            window: self.window.clone(),
            ..Self::default()
        }
    }

    /// `not_found` when `now` is another window, control or field than this, or one that was
    /// switched meanwhile: the person was shown this one. What either read could not tell is no
    /// difference.
    pub(super) fn still(&self, now: &Self) -> Result<(), BridgeError> {
        if let (Some(then), Some(now)) = (&self.window, &now.window)
            && then.id != now.id
        {
            // Its title may be the person's: the app says enough.
            return Err(changed(&format!("another window of {}", now.app)));
        }
        for (then, now) in [(&self.element, &now.element), (&self.end, &now.end)] {
            let (Some(then), Some(now)) = (then, now) else {
                continue;
            };
            if !same(then, now) {
                return Err(changed(&said(now)));
            }
            if let (Some(was), Some(on)) = (then.checked(), now.checked())
                && was != on
            {
                return Err(changed(&format!("{}, {}", said(now), on.word())));
            }
            if then.expanded.is_some() && now.expanded.is_some() && then.expanded != now.expanded {
                return Err(changed(&format!("{}, opened or closed", said(now))));
            }
        }
        Ok(())
    }

    /// `not_found` when `now` the words round the control ask for what costs more than those the
    /// person answered: the same button may stand in another question by then.
    pub(super) fn asks_still(&self, now: &Self) -> Result<(), BridgeError> {
        let dear = |aim: &Self| aim.asked.as_ref().map(|asked| asked.risk);
        match (dear(self), dear(now)) {
            (then, Some(risk)) if then.is_none_or(|then| risk < then) => {
                let name = now.element.as_ref().map_or_else(|| "it".to_owned(), said);
                Err(changed(&format!("another question over {name}")))
            }
            _ => Ok(()),
        }
    }

    /// `not_found` when what is here now is not what the caller says it `saw` here.
    pub(super) fn seen(&self, saw: &ComputerSeen) -> Result<(), BridgeError> {
        let Some(now) = &self.element else {
            return Ok(());
        };
        let same_role = |role: &str| normalize_role(role) == normalize_role(&now.role);
        let role = saw.role.as_deref().is_none_or(same_role);
        let title = saw.title.as_deref().is_none_or(|t| now.name() == Some(t));
        if role && title {
            return Ok(());
        }
        Err(changed(&said(now)))
    }
}

/// Why an act is not sent: `now` is where it was to go.
pub(super) fn changed(now: &str) -> BridgeError {
    error(
        ErrorCode::NotFound,
        format!("{now} is there now, not what the act was meant for: nothing was sent; look again"),
    )
}

fn said(element: &Element) -> String {
    super::control_words::control(None, element)
}

/// Whether two reads are the same control: its role, the labels it carries (never a value, which
/// a clock or a counter changes) and, for one with no label, its place.
pub(super) fn same(a: &Element, b: &Element) -> bool {
    let labels = |e: &Element| (e.title.clone(), e.description.clone());
    if normalize_role(&a.role) != normalize_role(&b.role) || labels(a) != labels(b) {
        return false;
    }
    let named = a.title.is_some() || a.description.is_some();
    // One with no label is the same at the same place in its app, or on the screen.
    let placed = !a.path.is_empty() && a.path == b.path;
    match (a.frame, b.frame) {
        (Some(a), Some(b)) if !named && !placed => near(a, b),
        _ => true,
    }
}

fn near(a: Rect, b: Rect) -> bool {
    (a.x - b.x).abs() <= SLACK && (a.y - b.y).abs() <= SLACK
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aim(element: Element) -> Aim {
        Aim {
            element: Some(element),
            ..Aim::default()
        }
    }

    #[test]
    fn another_control_field_or_window_is_not_the_one_the_person_was_shown() {
        let send = Element::new("AXButton").title("보내기");
        let then = aim(send.clone());
        assert!(then.still(&aim(send.clone())).is_ok());
        assert!(then.still(&Aim::default()).is_ok(), "nothing tells");
        let error = then
            .still(&aim(Element::new("AXButton").title("삭제")))
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);
        assert!(error.message.contains("삭제"), "{}", error.message);
        // A clock's text changes, and it is the same clock.
        let clock = |text: &str| aim(Element::new("AXStaticText").value(text));
        assert!(clock("10:01").still(&clock("10:02")).is_ok());
        // A checkbox the person turned while the card waited would be turned back.
        let wifi = |on: &str| aim(Element::new("AXCheckBox").title("Wi-Fi").value(on));
        assert!(wifi("0").still(&wifi("0")).is_ok());
        let error = wifi("0").still(&wifi("1")).unwrap_err();
        assert!(error.message.contains("Wi-Fi"), "{}", error.message);
        let group = |open: bool| {
            let mut group = Element::new("AXDisclosureTriangle").title("더 보기");
            group.expanded = Some(open);
            aim(group)
        };
        assert!(group(true).still(&group(true)).is_ok());
        assert!(group(true).still(&group(false)).is_err());
        // Two fields with no name are told apart by where they are.
        let field =
            |y: f64| aim(Element::new("AXTextField").frame(Rect::new(10.0, y, 200.0, 22.0)));
        assert!(field(10.0).still(&field(13.0)).is_ok());
        assert!(field(10.0).still(&field(60.0)).is_err());
    }

    #[test]
    fn what_the_caller_saw_there_is_held_to() {
        let now = aim(Element::new("AXButton").title("Delete"));
        let saw = |role: &str, title: Option<&str>| ComputerSeen {
            role: Some(role.to_owned()),
            title: title.map(str::to_owned),
            window: None,
        };
        assert!(now.seen(&saw("AXButton", Some("Delete"))).is_ok());
        assert!(now.seen(&saw("button", None)).is_ok());
        assert!(now.seen(&saw("AXButton", Some("Save"))).is_err());
        assert!(now.seen(&saw("AXLink", Some("Delete"))).is_err());
        assert!(Aim::default().seen(&saw("AXLink", None)).is_ok());
        let window = ComputerSeen {
            role: None,
            title: None,
            window: Some(21),
        };
        assert!(now.seen(&window).is_ok(), "a place, not a control");
    }
}
