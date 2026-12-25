//! What a line asks of the desk's own windows is done with no model (ADR 0999): "화면 바둑판으로 만들어",
//! "메모 창 닫아 줘", "go to the next desktop". It is read in the words that ask for a small act (ADR 0985)
//! while the person is at the desk: an act in the window it names there, or in the one in use where it
//! names nothing. desk-intent's `Own` says which command of the desk's that is. What there is nothing to
//! act on for is told at once, by the desk as the person saw it (core_ours_seen.rs). Where it is not sure
//! which window is meant, and where an act came to nothing, the line is her brain's.

use desk_intent::{Meant, OPEN, Own, OwnNeed, Pick, Reason};
use desk_spoken::{Lang, apps_named, everyday};

use crate::core_doing::{Doing, Went};
use crate::core_everyday::CLOSE;
use crate::core_ours_seen::{Windows, app_in, tab_in};
use crate::core_press::language;
use crate::core_quick_open::{Openable, named_after_a_thing};
use crate::core_quick_run::{End, failure_line};
use crate::core_several_plan::IN_A_WINDOW;
use crate::core_wish::Wish;
use crate::core_words::words_in;
use crate::handler::Core;

/// The row that quits an app.
const QUIT: &str = "computer.quit";
/// The act that closes every window: one out in a window of the computer's it leaves open.
const CLOSE_ALL: &str = "desk.windows.close-all";

/// An act on the desk's own windows that a line asks for.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Asked {
    /// By its own key, or by that of the act in another app whose words asked for it.
    pub(crate) act: String,
    /// The window the line names, by its id.
    pub(crate) window: Option<String>,
    pub(crate) number: Option<u32>,
    pub(crate) lang: Lang,
}

/// Where an act is done that names no window.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Here<'a> {
    /// In the one in use as the line is said, with the desk as the person saw it.
    InUse,
    /// In this one, where the last thing was done.
    In(&'a str),
    /// In the one that the last thing opened: it is in use by then.
    Opened,
    /// Nobody can tell.
    Nowhere,
}

/// What an act comes to, by what there is.
#[derive(Debug, PartialEq)]
pub(crate) enum Comes {
    /// This does it, in the window of this id where it is in one.
    To(Pick, Option<String>),
    /// There is nothing to do it with, and she says so.
    Nothing(String),
}

impl Core {
    /// What `line` asks of the desk's own windows in everyday words, `desk` being the language the desk
    /// speaks: what no row of the catalogue does, or an act in a window that it names.
    pub(crate) fn own_wish(&self, line: &str, desk: Lang, apps: &Openable<'_>) -> Option<Wish> {
        let windows = apps.windows.as_ref()?;
        let here = everyday(line, desk, &windows.here);
        let rows = self.quick.catalogue();
        let here = here.filter(|said| said.app.is_some() || rows.row(said.act).is_none());
        let said = here.or_else(|| {
            // One on another desktop is only gone to.
            let there = everyday(line, desk, &windows.elsewhere);
            there.filter(|said| said.app.is_some() && said.act == OPEN)
        })?;
        if let Some(app) = said.app.as_ref().filter(|_| !said.plainly) {
            let window = windows.get(&app.bundle)?;
            let by_title = windows.by_title(window, line, said.lang);
            let thing = !by_title && app_in(window).is_some_and(named_after_a_thing);
            let sure = match said.act {
                // "타이머 꺼 줘" may be about the timer, and "네트워크 꺼 줘" about the network.
                QUIT => !by_title && !thing,
                // "메모 닫아 줘" may be about one tab of three.
                CLOSE if said.number.is_some() => !thing && window.panes.len() == 1,
                // "홈으로 가 줘" is said on a page called that.
                OPEN => !by_title || windows.in_use() != Some(window),
                _ => true,
            };
            if !sure {
                return None;
            }
        }
        Some(Wish::Own(Asked {
            act: said.act.to_owned(),
            window: said.app.map(|app| app.bundle),
            // How many windows an app may have for its name to mean them is no number of the act's.
            number: said.number.filter(|_| said.act != CLOSE),
            lang: said.lang,
        }))
    }

    /// What `pick`, said in `lang`, is while the person is at the desk: an act in its window in use,
    /// where it names no app.
    pub(crate) fn asked_here(&self, pick: &Pick, lang: Lang, apps: &Openable<'_>) -> Option<Asked> {
        let in_one = pick.key.starts_with(IN_A_WINDOW) && ![OPEN, QUIT].contains(&&*pick.key);
        let ours = in_one && !pick.args.contains_key("app") && apps.windows.is_some();
        ours.then(|| Asked {
            act: pick.key.clone(),
            window: None,
            number: None,
            lang,
        })
    }

    /// Do `pick`, which `line` asks for in `lang`: in the desk's window in use, or in the app it says.
    pub(crate) fn do_act(
        &self,
        doing: &mut Doing<'_>,
        (line, lang): (&str, &str),
        pick: &Pick,
        apps: &Openable<'_>,
    ) -> Result<Went, Reason> {
        let said = Lang::from_code(lang).unwrap_or(Lang::En);
        match self.asked_here(pick, said, apps) {
            Some(asked) => self.do_own(doing, line, &asked, apps),
            None => self.do_pick(doing, line, pick, lang),
        }
    }

    /// Whether the decision model's `pick` is done where `line`, in `lang`, says. It is told of no
    /// window of the desk's: one that the line names must be the one in use.
    pub(crate) fn told_where(
        &self,
        (line, lang): (&str, &str),
        pick: &Pick,
        apps: &Openable<'_>,
    ) -> Result<(), Reason> {
        let in_one = pick.key.starts_with(IN_A_WINDOW);
        let Some(windows) = apps.windows.as_ref().filter(|_| in_one) else {
            return Ok(());
        };
        let said = Lang::from_code(lang).unwrap_or(Lang::En);
        let used = windows.in_use().filter(|_| !pick.args.contains_key("app"));
        let mut named = apps_named(line, said, &windows.here.apps).into_iter();
        let sure = named.all(|window| used.is_some_and(|used| used.id == window.bundle));
        sure.then_some(()).ok_or(Reason::Ambiguous)
    }

    /// Do what is `asked`, all that `line` asks for: what came of it, or why the line is her brain's.
    pub(crate) fn do_own(
        &self,
        doing: &mut Doing<'_>,
        line: &str,
        asked: &Asked,
        apps: &Openable<'_>,
    ) -> Result<Went, Reason> {
        let windows = apps.windows.as_ref().ok_or(Reason::Missing("window"))?;
        if asked.window.is_none() && self.answers_her(line) {
            return Err(Reason::Ambiguous);
        }
        match self.own_pick(asked, windows, Here::InUse)? {
            Comes::To(pick, _) => self.run_own(doing, &pick, asked.lang),
            Comes::Nothing(said) => {
                doing.starts();
                Ok(Went::Short(said))
            }
        }
    }

    /// What does `asked` on `windows`, in the window `at` where it names none; or why the line is her
    /// brain's.
    pub(crate) fn own_pick(
        &self,
        asked: &Asked,
        windows: &Windows<'_>,
        at: Here<'_>,
    ) -> Result<Comes, Reason> {
        let own = self.quick.own(&asked.act);
        let own = own.ok_or(Reason::Missing("command"))?;
        self.command(&own.command)
            .ok_or(Reason::Missing("command"))?;
        // One of the computer's windows holds one of them too, and the line may be about some alone.
        let out = own.key == CLOSE_ALL && windows.any_out();
        if out || (own.needs == Some(OwnNeed::Windows) && windows.about_some()) {
            return Err(Reason::Ambiguous);
        }
        let seen = at == Here::InUse;
        if let Some(id) = seen.then(|| lacks(own, asked, windows)).flatten() {
            let count = windows.desktops().unwrap_or_default().to_string();
            let said = words_in(language(asked.lang), id, &[("count", &count)]);
            return Ok(Comes::Nothing(said));
        }
        let window = match (asked.window.as_deref(), at) {
            _ if !own.in_a_window() => None,
            (Some(id), _) | (None, Here::In(id)) => {
                Some(windows.get(id).ok_or(Reason::Missing("window"))?)
            }
            (None, Here::InUse) => Some(windows.in_use().ok_or(Reason::Ambiguous)?),
            (None, Here::Opened) => None,
            (None, Here::Nowhere) => return Err(Reason::Ambiguous),
        };
        let id = window.map(|window| window.id.as_str());
        let sure = match (own.needs, &own.app) {
            // Its command turns the tabs of the window in use.
            (Some(OwnNeed::Tabs), _) => seen && windows.in_use().map(|used| &*used.id) == id,
            // Its command finds the app itself, in whichever window it is.
            (_, Some(app)) => window.and_then(app_in) == Some(app) && windows.showing(app) == 1,
            _ => true,
        };
        sure.then_some(()).ok_or(Reason::Missing("window"))?;
        let args = own.fill(Meant {
            window: id,
            tab: window.and_then(tab_in),
            number: asked.number,
        });
        let lang = asked.lang.code();
        let like = own.like.first();
        let row = like.and_then(|act| self.quick.catalogue().row(act));
        let said = own.said(lang).or(row.map(|row| row.said(lang)));
        let pick = Pick {
            key: own.key.clone(),
            command: own.command.clone(),
            args: args.ok_or(Reason::Missing("window"))?,
            said: said.unwrap_or_default().to_owned(),
        };
        Ok(Comes::To(pick, id.map(str::to_owned)))
    }

    /// Run `pick`, an act of the desk's own that was asked for in `lang`: what came of it, or why the line
    /// is her brain's.
    pub(crate) fn run_own(
        &self,
        doing: &mut Doing<'_>,
        pick: &Pick,
        lang: Lang,
    ) -> Result<Went, Reason> {
        let own = self.quick.own(&pick.key);
        let own = own.ok_or(Reason::Missing("command"))?;
        let (ran, output, end) = self.run_shown(doing, pick);
        let say = |id| words_in(language(lang), id, &[]);
        let some = |of: &str| output[of].as_array().is_some_and(|all| !all.is_empty());
        let went = match end {
            // Why it did nothing is said in the language the desk speaks.
            End::Failed if own.tells && lang == self.spoken_language() => {
                failure_line(&output).map(Went::Short)
            }
            End::Failed | End::Cannot => None,
            End::Ran if own.answers && output.is_null() => None,
            End::Ran if some("kept") => Some(Went::Short(say("core.desk.kept"))),
            // One with a program running went into the drawer instead (ADR 1005).
            End::Ran if output["away"] == true || some("away") => {
                Some(Went::Noted(say("core.desk.away")))
            }
            End::Ran if output["closed"] == false => Some(Went::Short(say("core.small.stillOpen"))),
            End::Ran if output["moved"] == false => Some(Went::Noted(say("core.small.end"))),
            End::Ran if own.counts.is_some() => {
                let told = own.counted(lang.code(), &output);
                told.map(|told| match told.noted {
                    true => Went::Noted(told.said),
                    false => Went::Done(told.said),
                })
            }
            End::Ran => Some(Went::Done(pick.said.clone())),
        };
        let Some(went) = went else {
            doing.begun.tried = Some((ran, output));
            return Err(Reason::Tried);
        };
        doing.keeps(ran, &went);
        Ok(went)
    }
}

/// What she says where what `own` is done with is not there, by the id of the words.
fn lacks(own: &Own, asked: &Asked, windows: &Windows<'_>) -> Option<&'static str> {
    let here = windows.here.apps.len();
    let desktops = windows.desktops();
    let in_use = own.in_a_window() && asked.window.is_none();
    let on_windows = matches!(own.needs, Some(OwnNeed::Windows | OwnNeed::Others));
    let to_one = own.args.contains_key("desktop");
    let there = |number: u32| {
        let number = usize::try_from(number).ok();
        number.is_some_and(|number| desktops.is_none_or(|all| (1..=all).contains(&number)))
    };
    match own.needs {
        // One that is out in a window of the computer's may be meant.
        _ if here == 0 && (in_use || on_windows) && !windows.any_out() => {
            Some("core.desk.noWindow")
        }
        Some(OwnNeed::Others) if here == 1 => Some("core.desk.onlyWindow"),
        Some(OwnNeed::Tabs) if in_use => {
            let one = windows.in_use().is_some_and(|used| used.panes.len() == 1);
            one.then_some("core.desk.oneTab")
        }
        Some(OwnNeed::Desktops) if desktops == Some(1) => Some("core.desk.oneDesktop"),
        Some(OwnNeed::Closed) if windows.none_closed() => Some("core.desk.noneClosed"),
        _ if to_one && asked.number.is_some_and(|number| !there(number)) => {
            Some("core.desk.noDesktop")
        }
        _ => None,
    }
}
