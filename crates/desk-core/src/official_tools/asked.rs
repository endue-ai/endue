//! An official app the person asked for installs at once (ADR 0901): Eris's `desk.market.install`
//! of kind `app` and an id the desk offered for the person's own words in this turn, exactly as it
//! wrote it (a candidate, ADR 0867), from the desk's runtime, while her approval level is not
//! `every`. Such a call waits for no card, and its `cmd.invoked` says `officialAsked`, so the
//! runtime installs the app with the permissions it declares, with no review, and offers Undo.
//! Anything else, a market app among them, waits for the card and the review as before.

use serde_json::{Map, Value};

use super::{DESK, INSTALL};
use crate::agent_tools::ERIS;
use crate::agents::agent_of;
use crate::approvals::{Action, Level};
use crate::handler::Core;

impl Core {
    /// Whether `action`, held for `caller` in turn `task`, installs an official app the person
    /// asked for in their own words in that turn, at a level that lets it run unasked.
    pub(crate) fn official_asked(
        &self,
        caller: &str,
        action: &Action<'_>,
        task: Option<&str>,
    ) -> bool {
        let Action::Invoke { id, args } = action else {
            return false;
        };
        self.asked_install(caller, id, *args, task)
    }

    /// `officialAsked` for the `cmd.invoked` of command `id` that `provider` runs, made for
    /// `caller` in turn `task`: true as `official_asked` says, else absent.
    pub(crate) fn official_asked_mark(
        &self,
        caller: &str,
        id: &str,
        provider: &str,
        args: Option<&Map<String, Value>>,
        task: Option<&str>,
    ) -> Option<bool> {
        (provider == DESK && self.asked_install(caller, id, args, task)).then_some(true)
    }

    fn asked_install(
        &self,
        caller: &str,
        id: &str,
        args: Option<&Map<String, Value>>,
        task: Option<&str>,
    ) -> bool {
        if id != INSTALL || agent_of(caller) != Some(ERIS) || !self.offers_install() {
            return false;
        }
        if self.approval_level(caller) == Level::Every {
            return false;
        }
        let field = |name: &str| args.and_then(|a| a.get(name)).and_then(Value::as_str);
        let (Some(turn), Some("app"), Some(app)) = (task, field("kind"), field("id")) else {
            return false;
        };
        self.official_tools.holds(turn, app)
    }
}
