//! What a line that asks for several things (ADR 0992) does with the desk's own windows (ADR 0999): "메모
//! 왼쪽에 놓고 브라우저 오른쪽에 놔 줘", "창 다 닫고 새 창 열어 줘". What there is on the desk is known for
//! the first of them alone, by the desk as the person saw it with the line; which window the next one is
//! about, by what was done before it.

use desk_intent::{OURS, Reason};

use crate::core_ours::{Asked, Comes, Here};
use crate::core_quick_agents::OPEN_AGENTS;
use crate::core_several_plan::{At, PLACE, Plan, Step, sure};

/// The acts after which nobody can tell which window is in use, those of them that show another desktop,
/// and those that open a window.
const LEAVES: &[&str] = &[
    "desk.window.close",
    "desk.window.put-away",
    "desk.tab.close",
    "desk.windows.close-all",
    "desk.windows.close-agents",
    DESKTOP,
];
const DESKTOP: &str = "desk.desktop.";
const OPENS: &[&str] = &["desk.windows.new", "desk.windows.reopen", OPEN_AGENTS];

impl Plan<'_> {
    /// An act on the desk's own windows, or why the line is her brain's.
    pub(crate) fn own(&mut self, asked: &Asked) -> Result<(), Reason> {
        let windows = self.apps.windows.as_ref();
        let windows = windows.ok_or(Reason::Missing("window"))?;
        let named = asked.window.as_deref();
        let at = match &self.at {
            At::Front => Here::InUse,
            At::Ours(Some(window)) => Here::In(window),
            At::Ours(None) => Here::Opened,
            At::Desk => Here::Nowhere,
            // One with a name is where it was, and what only the desk does is done there.
            _ if named.is_some() => Here::Nowhere,
            At::Nowhere if asked.act.starts_with(OURS) => Here::Nowhere,
            _ => return Err(Reason::Ambiguous),
        };
        let comes = self.core.own_pick(asked, windows, at)?;
        let Comes::To(pick, window) = comes else {
            return Err(Reason::Missing("window"));
        };
        match named {
            Some(named) => {
                self.may_name(named, asked.lang)?;
                // By then it may be another window that goes by the name.
                let stays = |step: &Step| !step.key().starts_with(DESKTOP);
                sure(self.steps.iter().all(stays))?;
            }
            None => {
                sure(self.goes_on(&asked.act) && !self.core.answers_her(self.line))?;
                if at == Here::InUse {
                    self.front = window.clone().or(self.front.take());
                }
            }
        }
        let own = self.core.quick.own(&pick.key);
        let places = own.is_some_and(|own| own.like.iter().any(|act| act.starts_with(PLACE)));
        sure(!places || self.is_new(&pick.key))?;
        let key = pick.key.as_str();
        if LEAVES.iter().any(|leaves| key.starts_with(leaves)) {
            self.at = At::Desk;
        } else if OPENS.contains(&key) {
            self.at = At::Ours(None);
        } else if window.is_some() {
            self.at = At::Ours(window);
        }
        let lang = asked.lang;
        self.steps.push(Step::Own { pick, lang });
        Ok(())
    }
}
