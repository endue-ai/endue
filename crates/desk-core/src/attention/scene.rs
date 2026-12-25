//! What the screen tells of the person (ADR 0630): the app in front, the windows on screen and the
//! displays, read through desk-computer. From them: a meeting (its window's title, or a meeting app
//! in front when nothing else can tell), a sharing bar (the small window a call shows while the
//! screen is shared) and a full-screen window of the app in front. Titles need the Screen Recording
//! grant; without it only the app in front and the windows' bounds are read.

use desk_computer::apps::App;
use desk_computer::screen::{Display, Window, WindowScope};
use desk_computer::{Computer, Rect};

/// The apps and windows on screen, read at once.
#[derive(Debug, Clone, Default)]
pub(crate) struct Scene {
    pub(crate) front: Option<App>,
    pub(crate) windows: Vec<Window>,
    pub(crate) displays: Vec<Display>,
}

impl Scene {
    /// Read `computer`; what fails to read stays empty.
    pub(crate) fn read(computer: &dyn Computer) -> Self {
        let front = computer.front_app().ok().flatten();
        Self {
            front,
            windows: computer.windows(WindowScope::OnScreen).unwrap_or_default(),
            displays: computer.displays().unwrap_or_default(),
        }
    }

    /// Whether any window's title could be read.
    pub(crate) fn titles(&self) -> bool {
        self.windows.iter().any(|w| w.title.is_some())
    }

    /// The app of a meeting shown on screen, by its window's title.
    pub(crate) fn meeting_window(&self) -> Option<String> {
        self.meeting().map(meeting_name)
    }

    /// The window of a meeting shown on screen, by its title.
    pub(crate) fn meeting(&self) -> Option<&Window> {
        self.windows
            .iter()
            .filter(|w| w.on_screen && w.layer == 0)
            .find(|w| {
                w.title
                    .as_deref()
                    .is_some_and(|t| meeting_title(t) || huddle(w, t))
            })
    }

    /// The app in front when it is one people meet in, whatever its windows say.
    pub(crate) fn meeting_app(&self) -> Option<String> {
        let front = self.front.as_ref()?;
        meeting_app(front).then(|| front.name.clone())
    }

    /// Whether a call's sharing bar is on screen.
    pub(crate) fn sharing_bar(&self) -> bool {
        self.windows
            .iter()
            .filter(|w| w.on_screen)
            .any(|w| w.title.as_deref().is_some_and(sharing_title))
    }

    /// Whether a window of the app in front, not the desk's (`me`), covers a whole display.
    pub(crate) fn full_screen(&self, me: i32) -> bool {
        let Some(front) = self.front.as_ref().filter(|front| front.pid != me) else {
            return false;
        };
        self.windows
            .iter()
            .filter(|w| w.pid == front.pid && w.on_screen && w.layer == 0 && w.alpha > 0.0)
            .any(|w| self.displays.iter().any(|d| covers(&w.bounds, &d.bounds)))
    }
}

/// Whether `window` covers `display` to the point.
fn covers(window: &Rect, display: &Rect) -> bool {
    let near = |a: f64, b: f64| (a - b).abs() <= 1.0;
    near(window.x, display.x)
        && near(window.y, display.y)
        && near(window.width, display.width)
        && near(window.height, display.height)
}

/// Apps people meet in, by bundle id (macOS) or program name (Windows, Linux).
const MEETING_APPS: [&str; 12] = [
    "us.zoom.xos",
    "com.microsoft.teams",
    "com.microsoft.teams2",
    "com.cisco.webexmeetingsapp",
    "cisco-systems.spark",
    "com.apple.facetime",
    "com.hnc.discord",
    "zoom",
    "ms-teams",
    "teams",
    "webex",
    "discord",
];

fn meeting_app(app: &App) -> bool {
    let bundle = app.bundle_id.as_deref().unwrap_or_default().to_lowercase();
    let name = app.name.to_lowercase();
    let name = name.trim_end_matches(".exe");
    MEETING_APPS.contains(&bundle.as_str()) || MEETING_APPS.contains(&name)
}

/// A window title that says a meeting or a call is on.
pub(crate) fn meeting_title(title: &str) -> bool {
    let title = title.to_lowercase();
    const SAYS: [&str; 8] = [
        "zoom meeting",
        "zoom webinar",
        "meet - ",
        "meet – ",
        "meet.google.com",
        "webex meeting",
        "whereby",
        "facetime call",
    ];
    SAYS.iter().any(|says| title.contains(says))
        || (title.contains("microsoft teams")
            && (title.contains("meeting") || title.contains("call")))
}

/// Slack's huddle window.
fn huddle(window: &Window, title: &str) -> bool {
    window.app.to_lowercase().contains("slack") && title.to_lowercase().contains("huddle")
}

/// The name of a meeting a window shows: the service when the title names it, else its app.
fn meeting_name(window: &Window) -> String {
    let title = window.title.as_deref().unwrap_or_default().to_lowercase();
    let named = [
        ("meet", "Google Meet"),
        ("zoom", "Zoom"),
        ("teams", "Microsoft Teams"),
        ("webex", "Webex"),
        ("huddle", "Slack"),
        ("whereby", "Whereby"),
        ("facetime", "FaceTime"),
    ];
    named
        .iter()
        .find(|(word, _)| title.contains(word))
        .map_or_else(|| window.app.clone(), |(_, name)| (*name).to_owned())
}

/// A window title a call shows while the screen is shared.
pub(crate) fn sharing_title(title: &str) -> bool {
    let title = title.to_lowercase();
    const SAYS: [&str; 8] = [
        "is sharing your screen",
        "is sharing a window",
        "share toolbar window",
        "share statusbar window",
        "sharing control bar",
        "sharing toolbar",
        "you are screen sharing",
        "you're sharing your screen",
    ];
    SAYS.iter().any(|says| title.contains(says))
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_computer::fake::{Call, FakeComputer};

    #[test]
    fn a_look_reads_the_app_in_front_and_no_other() {
        // Every running app read every 1.9 s cost a desk with no window 2.2 % of a core (#1583):
        // 137 apps, each a question to LaunchServices.
        let front = App {
            pid: 7,
            name: "Notes".into(),
            bundle_id: None,
            path: None,
            active: true,
            hidden: false,
            regular: true,
        };
        let other = App {
            pid: 8,
            name: "Safari".into(),
            active: false,
            ..front.clone()
        };
        let fake = FakeComputer::new().with_apps(vec![other, front]);
        let scene = Scene::read(&fake);
        assert_eq!(scene.front.map(|app| app.pid), Some(7));
        assert!(fake.calls().contains(&Call::FrontApp));
        assert!(!fake.calls().contains(&Call::Apps));
    }

    #[test]
    fn titles_say_meetings_and_sharing() {
        assert!(meeting_title("Meet - abc-defg-hij"));
        assert!(meeting_title("Zoom Meeting"));
        assert!(meeting_title("Weekly sync | Microsoft Teams meeting"));
        assert!(!meeting_title("Microsoft Teams"));
        assert!(!meeting_title("Meeting notes.md"));
        assert!(sharing_title("meet.google.com is sharing your screen."));
        assert!(sharing_title("zoom share toolbar window"));
        assert!(!sharing_title("Screen Sharing"));
    }
}
