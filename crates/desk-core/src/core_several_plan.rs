//! What is done where when a line asks for several things (ADR 0992). A part of it may leave out the app
//! it is done in: "크롬 열고 새 탭 열어 줘" opens the tab in Chrome, "wifi 끄고 새로고침해 줘" reloads
//! what is in front. All that can be told before anything is done is told here, so that a line that is
//! not sure from end to end is left to her brain whole. What is done with the desk's own windows
//! (ADR 0999) has a file of its own (core_several_ours.rs).

use desk_intent::{OPEN, Pick, Reason};
use desk_spoken::{App, AppRef, Lang, Press, Visit, Weather};
use serde_json::{Value, json};

use crate::core_everyday::CLOSE;
use crate::core_page::{GO, browsers};
use crate::core_press::Wanted;
use crate::core_quick_open::{OPEN_OURS, Openable};
use crate::core_wish::Wish;
use crate::handler::Core;

/// The rows of what is done in a window, and of those the ones that only move about in it, or move it.
pub(crate) const IN_A_WINDOW: &str = "computer.";
pub(crate) const PLACE: &str = "computer.place.";
const MOVES: &[&str] = &[
    PLACE,
    "computer.tab.",
    "computer.scroll.",
    "computer.back",
    "computer.forward",
    "computer.reload",
];
const COPY: &str = "computer.copy";
const CUT: &str = "computer.cut";
const PASTE: &str = "computer.paste";
const SCREENSHOT: &str = "system.screenshot";

/// Whether the row `key` only moves about in a window, or moves it: nothing the person has there changes.
pub(crate) fn moves(key: &str) -> bool {
    MOVES.iter().any(|moves| key.starts_with(moves))
}

/// One thing to do.
#[derive(Debug, PartialEq)]
pub(crate) enum Step {
    /// What a row of the catalogue does: once the app `opened`, by its name or its id, is up, and then in
    /// that one.
    Act {
        pick: Pick,
        lang: Lang,
        opened: Option<String>,
    },
    /// What the desk does with its own windows.
    Own {
        pick: Pick,
        lang: Lang,
    },
    Presses(Wanted),
    /// She tells the weather.
    Tells(Weather),
}

impl Step {
    pub(crate) fn lang(&self) -> Lang {
        match self {
            Self::Act { lang, .. } | Self::Own { lang, .. } => *lang,
            Self::Presses(wanted) => wanted.lang,
            Self::Tells(asked) => asked.lang,
        }
    }

    /// The row it is of, or the act of the desk's own, if it is of one.
    pub(crate) fn key(&self) -> &str {
        match self {
            Self::Act { pick, .. } | Self::Own { pick, .. } => &pick.key,
            Self::Presses(_) | Self::Tells(_) => "",
        }
    }
}

/// Where a thing is done that names no app.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum At {
    /// In the app in front as the line is said, or in the desk's window in use while the person is there.
    Front,
    /// In the desk's window of this id, where the last thing was done; none is the one it just opened.
    Ours(Option<String>),
    /// At the desk, in whichever window is in use by then.
    Desk,
    /// In the app of this name, where the last thing was done.
    In(String),
    /// In the one that was just opened, by its name or its id: it may still be on its way.
    Opened(String),
    /// On the page that was just opened.
    Page,
    /// Nobody can tell: what was there is closed, or more than one app was named.
    Nowhere,
}

/// The steps that do the `wishes` of `line`, or why the line is her brain's.
pub(crate) fn planned(
    core: &Core,
    line: &str,
    wishes: &[Wish],
    apps: &Openable<'_>,
) -> Result<Vec<Step>, Reason> {
    let pages = wishes.iter().filter(|wish| matches!(wish, Wish::Page(_)));
    let mut plan = Plan {
        core,
        line,
        apps,
        pages: pages.count(),
        at: At::Front,
        front: None,
        steps: Vec::new(),
    };
    for (place, wish) in wishes.iter().enumerate() {
        match wish {
            Wish::Own(asked) => plan.own(asked)?,
            Wish::Act {
                pick,
                lang,
                windows,
            } => plan.act(pick, *lang, *windows, place + 1 == wishes.len())?,
            Wish::Page(said) => plan.page(said)?,
            Wish::Weather(asked) => {
                // She says one thing at the end, and that is it.
                sure(place + 1 == wishes.len())?;
                plan.steps.push(Step::Tells(asked.clone()));
            }
            Wish::Press(press) => plan.press(press)?,
        }
    }
    Ok(plan.steps)
}

pub(crate) struct Plan<'a> {
    pub(crate) core: &'a Core,
    pub(crate) line: &'a str,
    pub(crate) apps: &'a Openable<'a>,
    /// How many pages the line opens.
    pages: usize,
    pub(crate) at: At,
    /// The app in front, or the desk's window in use, once something is done in it because its part names
    /// none.
    pub(crate) front: Option<String>,
    pub(crate) steps: Vec<Step>,
}

pub(crate) fn sure(is: bool) -> Result<(), Reason> {
    is.then_some(()).ok_or(Reason::Ambiguous)
}

/// The app `pick` names.
fn named(pick: &Pick) -> Option<&str> {
    pick.args.get("app").and_then(Value::as_str)
}

impl Plan<'_> {
    fn act(
        &mut self,
        pick: &Pick,
        lang: Lang,
        windows: Option<u32>,
        last: bool,
    ) -> Result<(), Reason> {
        if pick.key.starts_with(IN_A_WINDOW) && pick.key != OPEN {
            let ours = matches!(self.at, At::Front | At::Ours(_) | At::Desk);
            let asked = ours.then(|| self.core.asked_here(pick, lang, self.apps));
            return match asked.flatten() {
                Some(asked) => self.own(&asked),
                None => self.in_a_window(pick.clone(), lang, windows),
            };
        }
        let mut opened = None;
        match pick.key.as_str() {
            OPEN => {
                let theirs = named(pick).filter(|_| pick.command != OPEN_OURS);
                self.at = theirs.map_or(At::Ours(None), |app| At::Opened(app.to_owned()));
            }
            // It shows what was just opened, and a page may take any time to.
            SCREENSHOT => match &self.at {
                At::Opened(app) => opened = Some(app.clone()),
                at => sure(*at != At::Page)?,
            },
            // Nothing is done behind a locked screen.
            "system.lock" | "system.sleep-display" => sure(last)?,
            _ => {}
        }
        self.core.may_do(self.line, pick)?;
        let pick = pick.clone();
        self.steps.push(Step::Act { pick, lang, opened });
        Ok(())
    }

    fn in_a_window(
        &mut self,
        mut pick: Pick,
        lang: Lang,
        windows: Option<u32>,
    ) -> Result<(), Reason> {
        let of_its_own = named(&pick).map(str::to_owned);
        sure(of_its_own.is_some() || self.goes_on(&pick.key))?;
        sure(!pick.key.starts_with(PLACE) || self.is_new(&pick.key))?;

        let (app, opened) = match (of_its_own, &self.at) {
            (Some(app), _) => {
                self.may_name(&app, lang)?;
                (app, None)
            }
            (None, At::Front) => (self.in_front()?, None),
            (None, At::In(app)) => (app.clone(), None),
            (None, At::Opened(app)) if moves(&pick.key) => (app.clone(), Some(app.clone())),
            _ => return Err(Reason::Ambiguous),
        };
        if opened.is_none() {
            pick.args.insert("app".to_owned(), json!(app));
            self.core.just_as_many(&pick, windows)?;
            self.core.may_do(self.line, &pick)?;
        }
        if [CLOSE, "computer.window.minimize", "computer.quit"].contains(&pick.key.as_str()) {
            self.at = At::Nowhere;
        } else if opened.is_none() {
            self.goes_to(app);
        }
        self.steps.push(Step::Act { pick, lang, opened });
        Ok(())
    }

    fn page(&mut self, said: &Visit) -> Result<(), Reason> {
        let mut said = said.clone();
        // "크롬 열고 유튜브 들어가 줘".
        said.browser = said.browser.or_else(|| self.browser_here());
        // The desk's own browser shows one page, and not over the computer's apps.
        said.tab |= self.pages > 1 || matches!(self.at, At::In(_) | At::Opened(_));
        let pick = self.core.page_pick(&said, self.apps)?;
        if pick.key == OPEN {
            return self.act(&pick, said.lang, None, false);
        }
        sure(self.pages == 1 || pick.command != GO)?;
        self.core.may_do(self.line, &pick)?;
        self.at = At::Page;
        let (lang, opened) = (said.lang, None);
        self.steps.push(Step::Act { pick, lang, opened });
        Ok(())
    }

    fn press(&mut self, press: &Press) -> Result<(), Reason> {
        let mut wanted = Wanted::read(press);
        let own = wanted.app.clone();
        if let Some(app) = &own {
            self.may_name(app, press.lang)?;
        }
        if let Some(Step::Presses(before)) = self.steps.last_mut() {
            // They go on in one call, where the last one was.
            if own.is_none() || own == before.app {
                before.steps.append(&mut wanted.steps);
                return Ok(());
            }
        }
        match &self.at {
            // What was just opened is waited for as the first of the steps.
            At::Opened(app) if own.as_ref().is_none_or(|own| own == app) => {
                wanted = wanted.opening(app);
                wanted.app = None;
                self.steps.pop_if(|step| step.key() == OPEN);
            }
            At::Page => {
                let Some(Step::Act { pick, .. }) = self.steps.last() else {
                    return Err(Reason::Ambiguous);
                };
                // No act of hers reaches into the desk's own windows.
                sure(own.is_none() && pick.command != GO)?;
                let url = pick.args.get("url").and_then(Value::as_str);
                wanted = wanted.opening(url.ok_or(Reason::Ambiguous)?);
                wanted.app = named(pick).map(str::to_owned);
                self.steps.pop();
            }
            At::Front if own.is_none() => {
                self.in_front()?;
            }
            At::In(app) if own.is_none() => wanted.app = Some(app.clone()),
            _ => {
                let app = own.ok_or(Reason::Ambiguous)?;
                let reached = self.core.reached(Some(&app));
                reached.ok_or(Reason::Missing("app"))?;
                self.goes_to(app);
            }
        }
        self.steps.push(Step::Presses(wanted));
        Ok(())
    }

    /// Whether the act `key`, whose part names nothing, is about what is in front after what was done
    /// before it.
    pub(crate) fn goes_on(&self, key: &str) -> bool {
        let before = self.steps.last().map_or("", Step::key);
        match key {
            // What was just taken from there is for another place.
            PASTE => ![COPY, CUT].contains(&before),
            // "화면 캡처하고 저장해 줘" is about the picture.
            key => before != SCREENSHOT || moves(key) || !key.starts_with(IN_A_WINDOW),
        }
    }

    /// Whether nothing was put in the place `key` yet. Two windows in one hide one another: something else
    /// is meant.
    pub(crate) fn is_new(&self, key: &str) -> bool {
        self.steps.iter().all(|step| step.key() != key)
    }

    /// The app in front, for a part that names none.
    fn in_front(&mut self) -> Result<String, Reason> {
        // "저장하고 닫아 줘" to "변경한 내용을 저장할까요?" is an answer.
        sure(!self.core.answers_her(self.line))?;
        let front = self.core.reached(None).ok_or(Reason::Missing("app"))?;
        self.front = Some(front.name.clone());
        Ok(front.name)
    }

    /// Whether a part in `lang` that names `app`, or a window of the desk's, says it of itself alone. Where
    /// a request ends with it the ones before may mean it too: "go back and reload in Chrome".
    pub(crate) fn may_name(&self, app: &str, lang: Lang) -> Result<(), Reason> {
        let first = matches!(lang, Lang::Ko | Lang::Ja);
        sure(first || self.front.as_ref().is_none_or(|front| front == app))
    }

    /// Something is done in `app`.
    fn goes_to(&mut self, app: String) {
        self.at = match &self.at {
            At::In(before) | At::Opened(before) if *before != app => At::Nowhere,
            _ => At::In(app),
        };
    }

    /// The browser that was opened, or that the last thing was done in.
    fn browser_here(&self) -> Option<AppRef> {
        let (At::In(here) | At::Opened(here)) = &self.at else {
            return None;
        };
        let its = |app: &App| {
            app.bundle.eq_ignore_ascii_case(here) || app.names.first().is_some_and(|n| n == here)
        };
        let app = browsers(self.apps).into_iter().find(its)?;
        let name = app.names.first().unwrap_or(&app.bundle).clone();
        let bundle = app.bundle;
        Some(AppRef { bundle, name })
    }
}
