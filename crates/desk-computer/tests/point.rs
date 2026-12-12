//! `Computer::element_at` (ADR 0617): what control is under a point of the screen, for "this"
//! said while pointing. The fake answers what a test scripts; a computer that cannot hit-test
//! answers `unsupported`.

use desk_computer::apps::{App, AppOp, Launch};
use desk_computer::ax::{AxAction, Budget, Element, ElementRef, Query, Setting, Tree};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::input::Event;
use desk_computer::permissions::{Permission, Permissions};
use desk_computer::screen::{Capture, Display, Screenshot, Window, WindowScope};
use desk_computer::{Computer, Error, ErrorCode, Focus, Permit, Point, Rect};

#[test]
fn the_fake_answers_the_element_at_a_point() {
    let close = Element::new("AXButton").title("Close");
    let fake = FakeComputer::new()
        .with_hit(Rect::new(100.0, 100.0, 20.0, 20.0), close.clone())
        .with_hit(
            Rect::new(0.0, 0.0, 800.0, 600.0),
            Element::new("AXWindow").title("Downloads"),
        );
    assert_eq!(fake.element_at(Point::new(110.0, 110.0)).unwrap(), close);
    let window = fake.element_at(Point::new(400.0, 300.0)).unwrap();
    assert_eq!(window.title.as_deref(), Some("Downloads"));
    let nothing = fake.element_at(Point::new(1000.0, 800.0)).unwrap_err();
    assert_eq!(nothing.code, ErrorCode::NotFound);
    assert_eq!(fake.calls()[0], Call::ElementAt(Point::new(110.0, 110.0)));

    // Hit-testing is an accessibility read: without Accessibility it is refused.
    let refused = FakeComputer::new()
        .with_permissions(false, true)
        .with_hit(Rect::new(0.0, 0.0, 10.0, 10.0), Element::new("AXButton"))
        .element_at(Point::new(5.0, 5.0))
        .unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
}

/// A computer with no hit test, as a driver without one: only the required calls, all refused.
struct Bare;

fn no() -> Error {
    Error::new(ErrorCode::Unsupported, "not on this computer")
}

impl Computer for Bare {
    fn permissions(&self) -> Result<Permissions, Error> {
        Err(no())
    }
    fn request(&self, _: Permission) -> Result<bool, Error> {
        Err(no())
    }
    fn open_settings(&self, _: Permission) -> Result<(), Error> {
        Err(no())
    }
    fn displays(&self) -> Result<Vec<Display>, Error> {
        Err(no())
    }
    fn windows(&self, _: WindowScope) -> Result<Vec<Window>, Error> {
        Err(no())
    }
    fn screenshot(&self, _: &Capture) -> Result<Screenshot, Error> {
        Err(no())
    }
    fn focused(&self) -> Result<Focus, Error> {
        Err(no())
    }
    fn tree(&self, _: &ElementRef, _: Budget) -> Result<Tree, Error> {
        Err(no())
    }
    fn find(&self, _: &ElementRef, _: &Query, _: Budget) -> Result<Vec<Element>, Error> {
        Err(no())
    }
    fn apps(&self) -> Result<Vec<App>, Error> {
        Err(no())
    }
    fn post(&self, _: &Event, _: &Permit) -> Result<(), Error> {
        Err(no())
    }
    fn perform(&self, _: &ElementRef, _: AxAction, _: &Permit) -> Result<Element, Error> {
        Err(no())
    }
    fn set(&self, _: &ElementRef, _: &Setting, _: &Permit) -> Result<Element, Error> {
        Err(no())
    }
    fn launch(&self, _: &Launch, _: &Permit) -> Result<App, Error> {
        Err(no())
    }
    fn app(&self, _: i32, _: AppOp, _: &Permit) -> Result<App, Error> {
        Err(no())
    }
}

#[test]
fn without_a_hit_test_the_answer_is_unsupported() {
    let answer = Bare.element_at(Point::new(1.0, 1.0));
    assert_eq!(answer.unwrap_err().code, ErrorCode::Unsupported);
}
