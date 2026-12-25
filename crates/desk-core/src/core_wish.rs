//! What a line asks for in its own words, with no model: an act of the desk's own (ADR 0999), a small
//! act (ADR 0985), one of the grammar's or an app to open (ADR 0984), the weather (ADR 1002), a web page
//! (ADR 0987), an agent's window (ADR 1001), or a press (ADR 0977). Each reader has a file of its own; here
//! is the order they are asked in, for a whole line and for each part of one that asks for several things
//! (core_several.rs).

use desk_intent::{Pick, Reason};
use desk_spoken::{Context, Lang, Press, Visit, Weather};

use crate::core_doing::{Doing, Went};
use crate::core_ours::Asked;
use crate::core_press::Wanted;
use crate::core_quick_open::Openable;
use crate::handler::Core;

/// One thing a line asks for.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Wish {
    /// What only the desk does with its windows, or an act in one of them that the line names.
    Own(Asked),
    /// What a row of the catalogue does, and the language it was asked for in. `windows` is how many the
    /// app may show that the line closes by its name alone.
    Act {
        pick: Pick,
        lang: Lang,
        windows: Option<u32>,
    },
    Page(Visit),
    /// To hear of the weather.
    Weather(Weather),
    /// A press, and plainly so.
    Press(Press),
}

impl Wish {
    /// Whether some of its words are the person's own, and may be any: what is pressed, or searched for.
    pub(crate) fn quotes(&self) -> bool {
        match self {
            Self::Own(_) | Self::Act { .. } | Self::Weather(_) => false,
            Self::Page(said) => said.words.is_some(),
            Self::Press(_) => true,
        }
    }
}

impl Core {
    /// What `line` asks for in its own words, if that is one thing; `desk` is the language the desk
    /// speaks.
    pub(crate) fn wish(
        &self,
        line: &str,
        desk: Lang,
        context: &Context,
        apps: &Openable<'_>,
    ) -> Option<Wish> {
        let press = || {
            let press = self.press_said(line, desk, context);
            press.filter(|press| press.plain).map(Wish::Press)
        };
        self.own_wish(line, desk, apps)
            .or_else(|| self.small_wish(line, desk, context))
            .or_else(|| self.grammar_wish(line, desk, context, apps))
            .or_else(|| self.weather_wish(line, desk))
            .or_else(|| self.page_wish(line, desk, apps).map(Wish::Page))
            .or_else(|| self.agent_wish(line, desk, apps))
            .or_else(press)
    }

    /// Do `wish`, which is all that `line` asks for: what came of it, or why the line is her brain's.
    pub(crate) fn do_wish(
        &self,
        doing: &mut Doing<'_>,
        line: &str,
        wish: &Wish,
        apps: &Openable<'_>,
    ) -> Result<Went, Reason> {
        match wish {
            Wish::Own(asked) => self.do_own(doing, line, asked, apps),
            Wish::Act {
                pick,
                lang,
                windows,
            } => {
                self.just_as_many(pick, *windows)?;
                self.do_act(doing, (line, lang.code()), pick, apps)
            }
            Wish::Page(said) => self.open_page(doing, said, apps),
            Wish::Weather(asked) => self.tell_weather(doing, asked),
            Wish::Press(press) => self.press_for(doing, &Wanted::read(press)),
        }
    }
}
