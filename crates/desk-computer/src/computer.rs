//! The platform interface. Reads are open to whoever holds a `Computer`; acts take a `Permit`, which
//! only `Control` makes, after the guard, the stop flag and the rate limit let the act through.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use crate::apps::{App, AppOp, Installed, Launch};
use crate::ax::{AxAction, Budget, Element, ElementRef, Query, Setting, Tree};
use crate::front::Front;
use crate::input::Event;
use crate::inside::Inside;
use crate::open::{Open, Opener};
use crate::permissions::{Permission, Permissions};
use crate::screen::{Capture, Display, Screenshot, Window, WindowAct, WindowScope};
use crate::text::TextLine;
use crate::visit::Visit;
use crate::{Error, ErrorCode, Point, Rect};

/// How long an app is given to show what an act did.
const SETTLE: Duration = Duration::from_secs(1);

/// Proof that `Control` let an act through. It cannot be made outside this crate, so no caller
/// reaches a `Computer`'s acting methods around the guard; implementations only receive it.
#[derive(Debug)]
pub struct Permit {
    _private: (),
}

impl Permit {
    pub(crate) fn new() -> Self {
        Self { _private: () }
    }
}

/// Where keyboard input goes now.
#[derive(Debug, Clone, PartialEq)]
pub struct Focus {
    /// The app in front.
    pub app: App,
    /// Its focused window (`AXFocusedWindow`), when it has one.
    pub window: Option<Element>,
    /// The focused element (`AXFocusedUIElement`), with its path, when there is one.
    pub element: Option<Element>,
}

/// One computer's screens, interfaces, input and apps. Every call answers `unsupported` where the
/// platform has none, and `permission_denied` (naming the System Settings pane) when the OS has not
/// granted what it needs: Accessibility for the AX calls and input, Screen Recording for
/// screenshots. Calls block; none needs the main thread.
pub trait Computer: Send + Sync {
    /// What the OS allows now. Never prompts.
    fn permissions(&self) -> Result<Permissions, Error>;
    /// Ask the OS for `permission`, showing its prompt if the person was never asked. Answers at
    /// once with whether it is granted now; a grant the person gives later shows in `permissions`.
    fn request(&self, permission: Permission) -> Result<bool, Error>;
    /// Open the System Settings pane that grants `permission`.
    fn open_settings(&self, permission: Permission) -> Result<(), Error>;

    /// The active displays, the main one first.
    fn displays(&self) -> Result<Vec<Display>, Error>;
    /// The windows of every app, front to back. Titles need Screen Recording.
    fn windows(&self, scope: WindowScope) -> Result<Vec<Window>, Error>;
    /// The window a press at `point` would reach. One that lets presses through is not it, whatever
    /// it draws there: another app's overlay, the desk's own ring round what Eris presses. `None`
    /// where there is no window. The default takes the first one that can be seen there.
    fn window_at(&self, point: Point) -> Result<Option<Window>, Error> {
        let windows = self.windows(WindowScope::OnScreen)?;
        Ok(Window::first_at(windows, point))
    }
    /// A screenshot as PNG. `not_found` for a display or window that is gone.
    fn screenshot(&self, capture: &Capture) -> Result<Screenshot, Error>;

    /// The frontmost app, its focused window and focused element.
    fn focused(&self) -> Result<Focus, Error>;
    /// The elements below `root` within `budget`. `not_found` when the root is gone or its role
    /// is not the one `root` expects.
    fn tree(&self, root: &ElementRef, budget: Budget) -> Result<Tree, Error>;
    /// The elements below `root` (itself included) that `query` matches, nearest first.
    fn find(&self, root: &ElementRef, query: &Query, budget: Budget)
    -> Result<Vec<Element>, Error>;
    /// The running apps.
    fn apps(&self) -> Result<Vec<App>, Error>;
    /// The app in front (the active one), read alone: `apps` reads every running app, a hundred
    /// and more on a Mac, each a question to the system, and a look made every two seconds needs
    /// this one. The default finds it among `apps`.
    fn front_app(&self) -> Result<Option<App>, Error> {
        Ok(self.apps()?.into_iter().find(|app| app.active))
    }
    /// What the app `pid` shows in front (ADR 0615): its window's title, the selected text (never
    /// from a secure field), a browser's page and an editor's document. The default reads the
    /// window list, which gives the title only.
    fn front(&self, pid: i32) -> Result<Front, Error> {
        let windows = self.windows(WindowScope::OnScreen)?;
        Ok(Front::from_windows(&windows, pid))
    }
    /// The deepest element under `point` of the screen, in whatever app shows it (ADR 0617), for
    /// "this" said while pointing: its role, title and frame. `not_found` when nothing is there; the
    /// default answers `unsupported`, as a computer that cannot hit-test does.
    fn element_at(&self, _point: Point) -> Result<Element, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "the computer driver cannot hit-test the screen",
        ))
    }
    /// The path of the element `element_at` finds under `point`, for reading what stands round it
    /// (ADR 0896). Slower than `element_at`: each element it is inside of is asked for its children.
    fn path_at(&self, _point: Point) -> Result<Vec<u32>, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "the computer driver cannot hit-test the screen",
        ))
    }
    /// The button Return presses in the window or the sheet that has the keys of app `pid`, with its
    /// path (ADR 0896). `None` where the window has none ready, and where the system does not tell.
    fn default_button(&self, _pid: i32) -> Result<Option<Element>, Error> {
        Ok(None)
    }
    /// The current pointer location in screen points.
    fn pointer_position(&self) -> Result<Point, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "the computer driver cannot read the pointer",
        ))
    }

    /// Show the system's own pointer, or hide it over every app and display while something is drawn
    /// in its place (ADR 0925); it moves and clicks all the same. Asked for what it already is, it does
    /// nothing. `unsupported` where the system gives no way.
    fn show_pointer(&self, show: bool) -> Result<(), Error> {
        let _ = show;
        Err(Error::new(
            ErrorCode::Unsupported,
            "this computer cannot hide the pointer",
        ))
    }

    /// How long ago the last keyboard or pointer input reached the OS, the desk's own posted input
    /// included where the OS counts it (ADR 0784). `unsupported` where the OS cannot say.
    fn input_age(&self) -> Result<Duration, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "the computer driver cannot tell when input last came",
        ))
    }

    /// How long ago a key was last pressed, the desk's own posted keys included. `unsupported` where the
    /// OS cannot say (ADR 1015).
    fn typed_age(&self) -> Result<Duration, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "the computer driver cannot tell when a key was last pressed",
        ))
    }

    /// How many times the pointer's main button went down since the OS started, the desk's own
    /// posted presses included, for watching the person (ADR 0851). It says nothing of where or of
    /// any key, so it needs no permission. `unsupported` where the OS cannot say.
    fn presses(&self) -> Result<u64, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "the computer driver cannot count the pointer's presses",
        ))
    }

    /// Whether a button of the pointer is down now, whoever holds it (ADR 0899): in the middle of
    /// the person's own drag nothing of the desk's goes out. `unsupported` where the OS cannot say.
    fn pressing(&self) -> Result<bool, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "the computer driver cannot tell whether a button is down",
        ))
    }

    /// How long an app may take to show what an act did (ADR 0897): how long the desk looks for a
    /// change before it says that nothing changed.
    fn settle(&self) -> Duration {
        SETTLE
    }

    /// The apps installed here, running or not, each with every name it goes by (ADR 0899).
    /// `unsupported` where the driver cannot list them.
    fn installed(&self) -> Result<Vec<Installed>, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "this computer cannot list its installed apps",
        ))
    }

    /// The icon of the installed app `bundle_id`, `pixels` on a side, as PNG, for a page that shows
    /// apps; `None` when no app has that id. `unsupported` where the system has no icons to give.
    fn icon(&self, bundle_id: &str, pixels: u32) -> Result<Option<Vec<u8>>, Error> {
        let _ = (bundle_id, pixels);
        Err(Error::new(
            ErrorCode::Unsupported,
            "this computer cannot give apps' icons",
        ))
    }

    /// The words in a screenshot, read on this computer by the system's own text recognition, from
    /// the top down, each line where it is in screen points (ADR 0898). `unsupported` where the
    /// system has none.
    fn read_text(&self, shot: &Screenshot) -> Result<Vec<TextLine>, Error> {
        let _ = shot;
        Err(Error::new(
            ErrorCode::Unsupported,
            "this system has no text recognition of its own",
        ))
    }

    /// Post one input event.
    fn post(&self, event: &Event, permit: &Permit) -> Result<(), Error>;
    /// Whether a mouse event can go into one window, the system's pointer left where it is
    /// (`post_inside`, ADR 1015).
    fn posts_inside(&self) -> bool {
        false
    }
    /// Hand one mouse event to the app of a window, as if a hand had made it there. The system's pointer
    /// stays where it is, and the system does not count it as input.
    fn post_inside(&self, inside: &Inside, event: &Event, permit: &Permit) -> Result<(), Error> {
        let _ = (inside, event, permit);
        Err(Error::new(
            ErrorCode::Unsupported,
            "this computer sends input through its pointer alone",
        ))
    }
    /// Perform an AX action. Answers the element as it was before; `invalid_params` when it does
    /// not offer the action.
    fn perform(
        &self,
        element: &ElementRef,
        action: AxAction,
        permit: &Permit,
    ) -> Result<Element, Error>;
    /// Set an attribute. Answers the element afterwards; `invalid_params` when it is not settable.
    fn set(
        &self,
        element: &ElementRef,
        setting: &Setting,
        permit: &Permit,
    ) -> Result<Element, Error>;
    /// Launch an app, or bring it forward when it runs; answers it once it runs.
    fn launch(&self, launch: &Launch, permit: &Permit) -> Result<App, Error>;
    /// Activate, hide or quit a running app; answers it as it was asked, and an activated one once it
    /// is in front, where the system tells.
    fn app(&self, pid: i32, op: AppOp, permit: &Permit) -> Result<App, Error>;
    /// Act on the window `id` (ADR 0476); answers it as it is after, `None` once closed.
    /// `unsupported`, saying why, when the window refuses: a fixed size, its own full-screen
    /// space, no close button.
    fn window(&self, id: u32, act: &WindowAct, permit: &Permit) -> Result<Option<Window>, Error> {
        let _ = (id, act, permit);
        Err(Error::new(
            ErrorCode::Unsupported,
            "this computer cannot act on other apps' windows",
        ))
    }
    /// The button in the title bar of window `id` that does `act`: close it, minimise it or give it its
    /// own full-screen space (ADR 0970). `None` for any other act, for a window that shows no such
    /// button, and where the system does not tell.
    fn window_button(&self, id: u32, act: &WindowAct) -> Result<Option<Rect>, Error> {
        let _ = (id, act);
        Ok(None)
    }
    /// The app that would open `file`: the installed app with bundle id `app`, or the default app
    /// for the file's type (ADR 0477). `not_found` when there is no such app.
    fn opener(&self, file: &Path, app: Option<&str>) -> Result<Opener, Error> {
        let _ = (file, app);
        Err(Error::new(
            ErrorCode::Unsupported,
            "this computer cannot open documents in other apps",
        ))
    }
    /// Open a checked document in its app; answers the app once it runs.
    fn open(&self, open: &Open, permit: &Permit) -> Result<App, Error> {
        let _ = (open, permit);
        Err(Error::new(
            ErrorCode::Unsupported,
            "this computer cannot open documents in other apps",
        ))
    }
    /// The browser that would open a web page: the installed app with bundle id `app`, or the
    /// computer's default one (ADR 0986). `not_found` when it is not installed or opens no pages.
    fn browser(&self, app: Option<&str>) -> Result<Opener, Error> {
        let _ = app;
        Err(no_pages())
    }
    /// Open a checked page in its browser, in a tab of its own; answers the browser once it runs.
    fn visit(&self, visit: &Visit, permit: &Permit) -> Result<App, Error> {
        let _ = (visit, permit);
        Err(no_pages())
    }
}

fn no_pages() -> Error {
    Error::new(
        ErrorCode::Unsupported,
        "this computer cannot hand a web page to a browser; go to its address in the browser",
    )
}

/// This computer: macOS's Accessibility, CGEvent, ScreenCaptureKit and NSWorkspace.
#[cfg(target_os = "macos")]
pub fn os() -> Arc<dyn Computer> {
    Arc::new(crate::macos::MacOs::new())
}

/// This computer: AT-SPI, and the desktop portal on Wayland or XTest on X11 (ADR 0491).
#[cfg(target_os = "linux")]
pub fn os() -> Arc<dyn Computer> {
    Arc::new(crate::linux::Linux::new())
}

/// This computer: Windows's UI Automation, SendInput, GDI and the shell.
#[cfg(target_os = "windows")]
pub fn os() -> Arc<dyn Computer> {
    Arc::new(crate::windows::Windows::new())
}

/// This computer: every call answers `unsupported` where there is no driver yet.
#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
pub fn os() -> Arc<dyn Computer> {
    Arc::new(crate::unsupported::Unsupported)
}
