//! The desk's own windows as a line may mean them (ADR 0999), by the desk that came with it
//! (`BrainDesk`): what each may be called, which one is in use, and what else there is to act on. A
//! window goes by the names of its app, and by its title where it has no other tab. While the person is
//! at the desk, a name that one of its windows goes by is that window's, and no running app's.

use std::sync::Arc;

use desk_bridge::{BrainDesk, BrainDeskWindow};
use desk_computer::Computer;
use desk_spoken::{App, Context, Lang, apps_named};

use crate::eris_front::{at_desk, in_front};
use crate::handler::Core;

/// The desk's own windows, as the person sees them with a line.
pub(crate) struct Windows<'a> {
    desk: &'a BrainDesk,
    /// Those on the desktop in front, as a line may call them: each by its id and its names.
    pub(crate) here: Context,
    /// Those on the other desktops.
    pub(crate) elsewhere: Context,
}

/// Whether `window` is on the desktop in front; none for one that is on no desktop, away in the drawer
/// or out in a window of the computer's.
fn is_here(desk: &BrainDesk, window: &BrainDeskWindow) -> Option<bool> {
    if window.hidden == Some(true) || window.out.is_some() {
        return None;
    }
    let mut desktops = desk.desktops.iter().flatten();
    let front = desktops.find(|desktop| desktop.current == Some(true));
    Some(front.is_none_or(|front| window.desktop.as_ref() == Some(&front.id)))
}

/// The app that `window` shows, by its id: its tabs are all of one.
pub(crate) fn app_in(window: &BrainDeskWindow) -> Option<&str> {
    window.panes.iter().find_map(|pane| pane.app.as_deref())
}

/// The tab that `window` shows, by its id: only of the one in use does the desk tell which it is.
pub(crate) fn tab_in(window: &BrainDeskWindow) -> Option<&str> {
    let mut panes = window.panes.iter();
    let shown = match window.panes.as_slice() {
        [only] => Some(only),
        _ => panes.find(|pane| pane.focused == Some(true)),
    };
    shown?.id.as_deref()
}

/// The title that `window` goes by, having no other tab.
fn title_of(window: &BrainDeskWindow) -> Option<&str> {
    match window.panes.as_slice() {
        [only] => only.title.as_deref(),
        _ => None,
    }
}

/// `window` as a line may call it, `ours` being the desk's apps by theirs. Its title comes last.
fn called(window: &BrainDeskWindow, ours: &[Vec<App>; 2]) -> App {
    let app = app_in(window);
    let its = (ours.iter().flatten()).filter(|its| Some(its.bundle.as_str()) == app);
    let names = its.flat_map(|its| its.names.iter().map(String::as_str));
    App {
        bundle: window.id.clone(),
        names: (names.chain(title_of(window)).map(str::to_owned)).collect(),
    }
}

impl<'a> Windows<'a> {
    fn of(desk: &'a BrainDesk, ours: &[Vec<App>; 2]) -> Self {
        let on = |here: bool| {
            let windows = desk.windows.iter();
            let there = windows.filter(|window| is_here(desk, window) == Some(here));
            Context {
                apps: there.map(|window| called(window, ours)).collect(),
                ..Context::default()
            }
        };
        Self {
            desk,
            here: on(true),
            elsewhere: on(false),
        }
    }

    /// The one of this id.
    pub(crate) fn get(&self, id: &str) -> Option<&'a BrainDeskWindow> {
        self.desk.windows.iter().find(|window| window.id == id)
    }

    /// Whether one of them, on any desktop, goes by a name of `app`.
    pub(crate) fn go_by_its(&self, app: &App) -> bool {
        let its = |window: &App| app.names.iter().any(|name| window.goes_by(name));
        let mut all = self.here.apps.iter().chain(&self.elsewhere.apps);
        all.any(its)
    }

    /// Whether `line`, in `lang`, calls `window` by its title, which is no name of its app's.
    pub(crate) fn by_title(&self, window: &BrainDeskWindow, line: &str, lang: Lang) -> bool {
        let Some(title) = title_of(window) else {
            return false;
        };
        let title = App {
            bundle: window.id.clone(),
            names: vec![title.to_owned()],
        };
        let mut all = self.here.apps.iter();
        let its = all.find(|app| app.bundle == window.id);
        let names = its.and_then(|app| app.names.split_last());
        let of_the_app = names.is_some_and(|(_, its)| its.iter().any(|name| title.goes_by(name)));
        !of_the_app && !apps_named(line, lang, &[title]).is_empty()
    }

    /// The one that a line means which names none: what the line is said to be about, or the one in use,
    /// or the only one there is. None where that is no window of the desktop in front, or not known.
    pub(crate) fn in_use(&self) -> Option<&'a BrainDeskWindow> {
        let about = self
            .desk
            .about
            .as_ref()
            .map(|about| about.windows.as_slice());
        let used = || self.desk.windows.iter().find(|w| w.focused == Some(true));
        let meant = match about.unwrap_or_default() {
            [] => used().or_else(|| match self.here.apps.as_slice() {
                [only] => self.get(&only.bundle),
                _ => None,
            }),
            [one] => self.get(one),
            _ => None,
        };
        meant.filter(|window| is_here(self.desk, window) == Some(true))
    }

    /// How many show the app `id`, wherever they are.
    pub(crate) fn showing(&self, id: &str) -> usize {
        let windows = self.desk.windows.iter();
        windows.filter(|window| app_in(window) == Some(id)).count()
    }

    /// Whether the line is said to be about some of them.
    pub(crate) fn about_some(&self) -> bool {
        let about = self.desk.about.as_ref();
        about.is_some_and(|about| !about.windows.is_empty())
    }

    /// Whether one is out in a window of the computer's.
    pub(crate) fn any_out(&self) -> bool {
        self.desk.windows.iter().any(|window| window.out.is_some())
    }

    /// How many desktops there are, where the desk tells of them.
    pub(crate) fn desktops(&self) -> Option<usize> {
        self.desk.desktops.as_ref().map(Vec::len)
    }

    /// Whether the desk keeps no window that was closed.
    pub(crate) fn none_closed(&self) -> bool {
        self.desk.closed.as_ref().is_some_and(Vec::is_empty)
    }
}

impl Core {
    /// The desk's own windows, where the person is at the `desk` that came with their line.
    pub(crate) fn windows_seen<'a>(&self, desk: Option<&'a BrainDesk>) -> Option<Windows<'a>> {
        let desk = desk.filter(|desk| desk.afar.is_none())?;
        let front = |computer: Arc<dyn Computer>| in_front(computer.as_ref());
        let front = self.computer.computer().ok().and_then(front);
        at_desk(front.as_ref()).then(|| Windows::of(desk, &self.apps_ours()))
    }
}
