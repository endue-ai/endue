//! `Computer::front` (ADR 0615): the fake answers what a test scripts, and a computer that reads
//! no more than the window list answers the title of the app's frontmost window, or `unsupported`.

use desk_computer::apps::{App, AppOp, Launch};
use desk_computer::ax::{AxAction, Budget, Element, ElementRef, Query, Setting, Tree};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::front::Front;
use desk_computer::input::Event;
use desk_computer::permissions::{Permission, Permissions};
use desk_computer::screen::{Capture, Display, Screenshot, Window, WindowScope};
use desk_computer::{Computer, Error, ErrorCode, Focus, Permit, Rect};

const SAFARI: i32 = 501;

fn window(id: u32, pid: i32, title: &str, layer: i32) -> Window {
    Window {
        id,
        pid,
        app: "Safari".into(),
        bundle_id: Some("com.apple.Safari".into()),
        title: Some(title.into()),
        bounds: Rect::new(0.0, 25.0, 800.0, 600.0),
        layer,
        on_screen: true,
        alpha: 1.0,
    }
}

fn notes_page() -> Front {
    Front {
        title: Some("Release notes".into()),
        selection: Some("hello world".into()),
        url: Some("https://example.com/notes".into()),
        document: None,
        secure: false,
    }
}

#[test]
fn the_fake_answers_the_scripted_front() {
    let fake = FakeComputer::new()
        .with_windows(vec![
            window(9, SAFARI, "Menu", 25),
            window(7, SAFARI, "Release notes", 0),
        ])
        .with_front(SAFARI, Ok(notes_page()));
    assert_eq!(fake.front(SAFARI).unwrap(), notes_page());
    assert_eq!(fake.calls(), vec![Call::Front(SAFARI)]);

    // A slow app's answer comes back as it was scripted.
    let slow = Error::new(ErrorCode::Timeout, "the app did not answer");
    let fake = FakeComputer::new().with_front(SAFARI, Err(slow.clone()));
    assert_eq!(fake.front(SAFARI).unwrap_err(), slow);

    // Unscripted, or without Accessibility, only the window list speaks: the frontmost normal
    // window's title, and no title without Screen Recording.
    let listed = || {
        FakeComputer::new()
            .with_windows(vec![
                window(9, SAFARI, "Menu", 25),
                window(7, SAFARI, "Release notes", 0),
            ])
            .with_front(SAFARI, Ok(notes_page()))
    };
    let front = listed()
        .with_permissions(false, true)
        .front(SAFARI)
        .unwrap();
    assert_eq!(front.title.as_deref(), Some("Release notes"));
    assert_eq!((front.selection, front.url), (None, None));
    let hidden = listed()
        .with_permissions(false, false)
        .front(SAFARI)
        .unwrap();
    assert!(hidden.is_empty());
    assert!(FakeComputer::new().front(SAFARI).unwrap().is_empty());
}

/// A computer that lists windows and nothing else, as a driver without deeper reading.
struct Listing(Result<Vec<Window>, Error>);

fn no() -> Error {
    Error::new(ErrorCode::Unsupported, "not on this computer")
}

impl Computer for Listing {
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
        self.0.clone()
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
fn unsupported_platforms_answer_unsupported() {
    let none = Listing(Err(no()));
    assert_eq!(none.front(SAFARI).unwrap_err().code, ErrorCode::Unsupported);

    let listed = Listing(Ok(vec![
        window(3, 77, "Other app", 0),
        window(9, SAFARI, "Menu", 25),
        window(7, SAFARI, "Release notes", 0),
    ]));
    let front = listed.front(SAFARI).unwrap();
    assert_eq!(
        front,
        Front {
            title: Some("Release notes".into()),
            ..Front::default()
        }
    );
}

fn app(pid: i32, name: &str) -> App {
    App {
        pid,
        name: name.into(),
        bundle_id: None,
        path: None,
        active: false,
        hidden: false,
        regular: true,
    }
}

#[test]
fn the_front_app_is_the_active_one_read_alone() {
    let fake = FakeComputer::new().with_apps(vec![app(SAFARI, "Safari"), app(502, "Notes")]);
    assert_eq!(fake.front_app().unwrap(), None);
    fake.bring_to_front(502);
    assert_eq!(
        fake.front_app().unwrap().map(|a| a.name),
        Some("Notes".into())
    );
    // A look at the app in front never lists every running app (a hundred and more on a Mac).
    assert!(!fake.calls().contains(&Call::Apps));
}
