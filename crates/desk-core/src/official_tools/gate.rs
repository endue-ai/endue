//! The refusal before the review (ADR 0867): a tool call of a turn that asks `desk.market.install`
//! for an `endue.` or `desk.` id that is not a candidate of that turn is answered `permission_denied`
//! before it is invoked, so before any approval card, `cmd.invoked` and the runtime's review,
//! whether it came by the tool's name, through desk-run or as a `cmd.invoke` (each is a
//! `cmd.invoke` of the command by then). Ids are told apart lowercase, without spaces or unseen
//! characters, and a candidate passes only as the desk wrote it (kind `app`, its exact id); an
//! install whose id cannot be read is refused too. Other ids keep ADR 0839's rules. In a turn whose
//! person asked to look in the market (ADR 0907), an official id passes to the runtime's review.

use desk_bridge::{BridgeRequest, ErrorCode};
use serde_json::{Value, json};

use super::INSTALL;
use crate::handler::{Core, error};

/// The id segments of the desk's own and the official apps.
const OWN: [&str; 2] = ["endue.", "desk."];
/// The official apps' segment.
const OFFICIAL: &str = "endue.";

impl Core {
    /// The refusal of `request`, a call of turn `turn`, when it installs an official or desk id
    /// the person did not ask for in their own words in this turn; none for any other call.
    pub(crate) fn official_gate(
        &self,
        turn: &str,
        request: &BridgeRequest,
    ) -> Option<(Value, bool)> {
        let BridgeRequest::CmdInvoke(invoke) = request else {
            return None;
        };
        if bare(&invoke.params.id).replace('_', ".") != INSTALL || !self.offers_install() {
            return None;
        }
        let args = invoke.params.args.as_ref();
        let field = |name: &str| args.and_then(|a| a.get(name)).and_then(Value::as_str);
        let id = field("id");
        // Not the desk's own nor an official id: the runtime's rules alone (ADR 0839).
        if id
            .map(bare)
            .is_some_and(|id| !OWN.iter().any(|own| id.starts_with(own)))
        {
            return None;
        }
        // A candidate passes only as the desk wrote it: kind `app` and its exact id.
        let candidate = id.is_some_and(|id| self.official_tools.holds(turn, id));
        if candidate && field("kind") == Some("app") {
            return None;
        }
        // The person asked to look in the market (ADR 0907): an official app goes to their review,
        // as a market app does; the desk's own ids stay refused.
        let official = id.map(bare).is_some_and(|id| id.starts_with(OFFICIAL));
        if official && self.official_tools.asked_for_market(turn) {
            return None;
        }
        let what: String = id.map_or_else(
            || "this app".to_owned(),
            |id| bare(id).chars().take(80).collect(),
        );
        let why = format!(
            "{what} is not an app the person asked for in their own words in this turn, so it is \
             not offered: the person can ask for the app by name, or get it in Settings › Market"
        );
        let refused = error(ErrorCode::PermissionDenied, why);
        Some((json!({ "error": refused }), true))
    }
}

/// `text` lowercase, without spaces, control or unseen characters: how an id is compared.
pub(crate) fn bare(text: &str) -> String {
    let seen = |c: &char| !c.is_whitespace() && !c.is_control() && !desk_text::unseen(*c);
    text.chars()
        .filter(seen)
        .flat_map(char::to_lowercase)
        .collect()
}
