//! A line that asks for several plain things is done with no model, one after the other (ADR 0992): "크롬
//! 닫고 슬랙 열어 줘", "turn off wifi and bluetooth", "네이버 열고 로그인 눌러". desk-spoken cuts it into
//! its parts, and each is read as a line of its own (core_wish.rs). What is done where, and whether one
//! thing may follow the other, is told before anything is done (core_several_plan.rs). Where that is not
//! sure the line is her brain's, and so is the rest of a line once an act of it comes to nothing.

use std::time::Duration;

use desk_computer::apps::App;
use desk_intent::Reason;
use desk_spoken::{Context, Lang, Part, several};
use serde_json::json;

use crate::core_doing::{Doing, Went};
use crate::core_everyday::soon;
use crate::core_press::language;
use crate::core_quick_open::Openable;
use crate::core_several_plan::{IN_A_WINDOW, Step, moves, planned};
use crate::core_wish::Wish;
use crate::core_words::words_in;
use crate::handler::Core;

/// How long an app that was opened may take to come up.
const UP: Duration = Duration::from_secs(10);

/// Whether `part` says enough to ask for something where any words may stand, as a word to search for
/// may be "paste".
fn says_enough(part: &Part<'_>) -> bool {
    match part.lang {
        Lang::Ja | Lang::Zh => part.text.chars().count() > 2,
        _ => part.text.split_whitespace().count() > 1,
    }
}

/// Whether a button may be named after `wish` and what follows it: "저장하고 닫기", "복사하고 계속".
fn names_a_button(wish: &Wish) -> bool {
    let may = |act: &str| act.starts_with(IN_A_WINDOW) && !moves(act);
    match wish {
        Wish::Own(asked) => asked.window.is_none() && may(&asked.act),
        Wish::Act { pick, .. } => !pick.args.contains_key("app") && may(&pick.key),
        Wish::Page(_) | Wish::Weather(_) | Wish::Press(_) => false,
    }
}

impl Core {
    /// What `line` asks for, where that is several things and each is plain.
    pub(crate) fn wishes(
        &self,
        line: &str,
        context: &Context,
        apps: &Openable<'_>,
    ) -> Option<Vec<Wish>> {
        let wishes = several(line, self.spoken_language(), &|part| {
            let wish = self.wish(part.text, part.lang, context, apps)?;
            // "이름이랑 주소 눌러" says no two buttons, and "소금이랑 후추 검색해" no two searches.
            (part.whole || !wish.quotes()).then_some(wish)
        })?;
        // One button may be called that.
        let (last, before) = wishes.split_last()?;
        let named = matches!(last, Wish::Press(_)) && before.iter().any(names_a_button);
        (!named).then_some(wishes)
    }

    /// Whether the words `line` searches for ask for something themselves: "search YouTube for cats and
    /// open Slack".
    pub(crate) fn searches_a_wish(
        &self,
        line: &str,
        context: &Context,
        apps: &Openable<'_>,
    ) -> bool {
        let read = several(line, self.spoken_language(), &|part| {
            let own = part.whole && says_enough(&part);
            own.then(|| self.wish(part.text, part.lang, context, apps))?
        });
        read.is_some()
    }

    /// Do the `wishes` of `line` in their order: what came of them, or why the line is her brain's.
    pub(crate) fn do_all(
        &self,
        doing: &mut Doing<'_>,
        line: &str,
        wishes: &[Wish],
        apps: &Openable<'_>,
    ) -> Result<Went, Reason> {
        let steps = planned(self, line, wishes, apps)?;
        let says = steps.last().map_or(Lang::En, Step::lang);
        let say = |id| words_in(language(says), id, &[]);
        let many = steps.len();
        let mut sure = true;
        for (place, step) in steps.into_iter().enumerate() {
            let last = place + 1 == many;
            let tells = matches!(step, Step::Tells(_));
            let went = self.do_step(doing, line, step);
            if self.turn_stops.stopped(doing.turn) {
                return Ok(Went::Stopped);
            }
            let went = went?;
            match went {
                Went::Failed(_) => return Err(Reason::Tried),
                // What follows may need what it was for.
                Went::Short(_) if !last => return Err(Reason::Tried),
                Went::Refused(_) if !doing.begun.done.is_empty() => {
                    return Ok(Went::Refused(say("core.several.refused")));
                }
                Went::Refused(_) | Went::Stopped | Went::Short(_) => return Ok(went),
                Went::Done(_) if last && sure => return Ok(Went::Done(say("core.several.done"))),
                _ if last && sure => return Ok(went),
                // What she was asked to tell is told whatever came of the rest.
                Went::Noted(told) if tells => {
                    let unsure = say("core.several.unsure");
                    return Ok(Went::Noted(format!("{unsure} {told}")));
                }
                Went::Unsure(_) => sure = false,
                Went::Done(_) | Went::Noted(_) => {}
            }
        }
        Ok(Went::Unsure(say("core.several.unsure")))
    }

    fn do_step(&self, doing: &mut Doing<'_>, line: &str, step: Step) -> Result<Went, Reason> {
        if self.turn_stops.stopped(doing.turn) {
            return Ok(Went::Stopped);
        }
        match step {
            Step::Presses(wanted) => self.press_for(doing, &wanted),
            Step::Own { pick, lang } => self.run_own(doing, &pick, lang),
            Step::Tells(asked) => self.tell_weather(doing, &asked),
            Step::Act {
                mut pick,
                lang,
                opened,
            } => {
                if let Some(opened) = opened {
                    let app = self.comes_up(doing.turn, &opened);
                    if self.turn_stops.stopped(doing.turn) {
                        return Ok(Went::Stopped);
                    }
                    let app = app.ok_or(Reason::Missing("app"))?;
                    if pick.key.starts_with("computer.") {
                        pick.args.insert("app".to_owned(), json!(app.name));
                    }
                }
                self.do_pick(doing, line, &pick, lang.code())
            }
        }
    }

    /// The app that was opened for turn `turn` as `opened`, its name or its id, once it is in front and
    /// shows a window; None where that takes too long, or the turn was stopped.
    fn comes_up(&self, turn: &str, opened: &str) -> Option<App> {
        let computer = self.computer.computer().ok()?;
        let its = |app: &App| {
            let id = app.bundle_id.as_deref().unwrap_or_default();
            app.active && (app.name == opened || id.eq_ignore_ascii_case(opened))
        };
        let mut up = None;
        soon(UP, || {
            let front = computer.apps().unwrap_or_default().into_iter().find(its);
            up = front.filter(|app| !self.windows_shown(app.pid).is_empty());
            up.is_some() || self.turn_stops.stopped(turn)
        });
        up
    }
}
