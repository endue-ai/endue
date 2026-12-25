//! `web.read` and `web.act` (ADR 0272): what a view's page says and what is done in it, for the
//! view's caller under `web:control`. `web:browse` shows a page without letting its app see
//! it; a page may hold what the person is signed in to, so reading it and acting in it is a
//! grant of its own, whose hosts, when it has any, must cover the page the view shows now. The
//! shell does the work in the page (`WebViews::read`, `WebViews::act`) and is told the address
//! the core allowed the call at: a page that went to another origin meanwhile is left alone. A
//! press, a submitted text and a key that is not navigation of an agent wait for the person, who
//! reads what they reach by its name; for Eris, only where the page says it costs something, or says
//! nothing (`named`, ADR 0974).

use desk_bridge::{
    BridgeError, ErrorCode, Permission, RunState, WebActParams, WebActResult, WebAction,
    WebControlPermission, WebKeyName, WebReadParams, WebStep,
};

use crate::account_client::origin_of;
use crate::agent_runs::RUNS;
use crate::approvals::{Action, Asks, in_task};
use crate::computer::{PageSaid, page_act, page_resend};
use crate::core_cmd::AgentInvocation;
use crate::core_web::named::{Cost, reaches};
use crate::core_web::{WebError, WebNamed, WebViews, failed};
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;

/// How many characters `web.read` answers when the call names no `max`.
pub const WEB_READ_CHARS: u64 = 20_000;

/// The target of a call on a page at `at`: its address, or none before the view's first page.
fn target(at: &str) -> Target<'_> {
    if at.is_empty() {
        Target::None
    } else {
        Target::Url(at)
    }
}

pub(crate) fn navigation_key(key: WebKeyName) -> bool {
    use WebKeyName::*;
    matches!(
        key,
        Tab | Escape
            | ArrowUp
            | ArrowDown
            | ArrowLeft
            | ArrowRight
            | PageUp
            | PageDown
            | Home
            | End
    )
}

fn reviewed(action: &WebAction) -> bool {
    match action {
        WebAction::WebPress(_) => true,
        WebAction::WebType(typed) => typed.submit == Some(true),
        WebAction::WebKey(key) => !navigation_key(key.key),
        _ => false,
    }
}

/// What a card says of an act on a page, what the act costs, and for what a yes to it stands.
struct Asked {
    said: PageSaid,
    cost: Cost,
    asks: Asks,
}

/// What the page says of what `action` reaches; none when the shell or the page cannot tell. An
/// element that is not there is the act's own error, before anyone is asked.
fn named(
    views: &dyn WebViews,
    view: &str,
    at: &str,
    action: &WebAction,
) -> Result<Option<WebNamed>, BridgeError> {
    match views.named(view, at, reaches(action)) {
        Ok(named) => Ok(named),
        Err(gone @ (WebError::NotFound(_) | WebError::Invalid(_))) => Err(failed(gone)),
        Err(_) => Ok(None),
    }
}

impl Core {
    pub(crate) fn web_read(&self, caller: &str, params: WebReadParams) -> Answer {
        let (views, at) = self.web_page(caller, &params.view_id)?;
        let scope = Permission::WebControl(params.scope);
        self.check(caller, &scope, &target(&at))?;
        let (from, max) = (
            params.from.unwrap_or(0),
            params.max.unwrap_or(WEB_READ_CHARS),
        );
        let page = views.read(&params.view_id, &at, from, max);
        json(page.map_err(failed)?)
    }

    pub(crate) fn web_act(&self, caller: &str, params: WebActParams) -> Answer {
        let (views, at) = self.web_page(caller, &params.view_id)?;
        let scope = Permission::WebControl(params.scope);
        self.check(caller, &scope, &target(&at))?;
        let agent = params
            .invocation_id
            .as_deref()
            .map(|invocation| {
                self.claim_browser_act(caller, invocation, &params.action)
                    .map(|agent| (invocation, agent))
            })
            .transpose()?;
        if let WebAction::WebHistory(history) = &params.action {
            let step = history.to;
            if step == WebStep::Stop {
                views.go(&params.view_id, step).map_err(failed)?;
                return json(WebActResult { moved: None });
            }
            let Some(entry) = views
                .history_target(&params.view_id, &at, step)
                .map_err(failed)?
            else {
                return json(WebActResult { moved: None });
            };
            if !self.web_allows(&params.view_id, &entry.url) {
                return Err(error(
                    ErrorCode::InvalidValue,
                    "the Browser may not load that history entry".into(),
                ));
            }
            if entry.has_post_data {
                let Some(review) = agent.as_ref() else {
                    return Err(error(
                        ErrorCode::InvalidParams,
                        "this history step can resend a form and needs a reviewed Browser command"
                            .into(),
                    ));
                };
                let asked = Asked {
                    said: page_resend(self.eris_language(), step, &entry.url),
                    cost: Cost::Unread,
                    asks: Asks::Each,
                };
                self.approve_web_act(caller, review, &params.view_id, &entry.url, &asked)?;
                self.check(caller, &scope, &target(&at))?;
            }
            views
                .go_history(&params.view_id, &at, step, &entry)
                .map_err(failed)?;
            return json(WebActResult { moved: None });
        }
        if let Some(review) = agent.as_ref()
            && reviewed(&params.action)
        {
            let named = named(views.as_ref(), &params.view_id, &at, &params.action)?;
            let asked = self.asked(&review.1, &params.action, named.as_ref(), &at);
            self.approve_web_act(caller, review, &params.view_id, &at, &asked)?;
            let changed = |what: &str| {
                let why = format!("the {what} changed while awaiting approval");
                Err(error(ErrorCode::Cancelled, why))
            };
            if self.web_page(caller, &params.view_id)?.1 != at {
                return changed("page");
            }
            if asked.asks != Asks::Small && named.is_some() {
                let now = self::named(views.as_ref(), &params.view_id, &at, &params.action)?;
                let one = |named: Option<WebNamed>| named.map(|n| (n.kind, n.name, n.submit));
                if one(now) != one(named) {
                    return changed("element");
                }
            }
            self.check(caller, &scope, &target(&at))?;
        }
        let done = views.act(&params.view_id, &at, &params.action);
        json(done.map_err(failed)?)
    }

    /// How `agent`'s act on what the page at `at` `named` is asked for, if it is at all: in words that
    /// name it, by what it costs.
    fn asked(
        &self,
        agent: &AgentInvocation,
        action: &WebAction,
        named: Option<&WebNamed>,
        at: &str,
    ) -> Asked {
        let raw = || PageSaid {
            line: serde_json::to_string(action).unwrap_or_default(),
            below: None,
        };
        let cost = named.map_or(Cost::Unread, |named| named.cost(action));
        let small = cost == Cost::None && self.small_runs(&agent.caller, agent.turn.as_deref());
        Asked {
            said: page_act(self.eris_language(), action, named, at).unwrap_or_else(raw),
            cost,
            asks: match cost.every_time() {
                _ if small => Asks::Small,
                true => Asks::Each,
                false => Asks::App,
            },
        }
    }

    fn approve_web_act(
        &self,
        provider: &str,
        (invocation, agent): &(&str, AgentInvocation),
        view: &str,
        at: &str,
        asked: &Asked,
    ) -> Result<(), BridgeError> {
        let scope = Permission::WebControl(WebControlPermission {
            permission: Default::default(),
            hosts: desk_sys::net::exact_host(at).map(|host| vec![host]),
        });
        let site = origin_of(at).unwrap_or_default();
        let action = Action::Web {
            view,
            site: &site,
            summary: &asked.said.line,
            detail: asked.said.below.as_deref(),
            risk: asked.cost.risk(),
            asks: asked.asks,
        };
        let hold = || {
            self.check_approval_scope(&agent.caller, &scope, &target(at))?;
            self.held_as(Some(&agent.run), || {
                self.hold(&agent.caller, &scope, action)
            })
        };
        let result = match &agent.turn {
            Some(turn) => in_task(turn, hold).0,
            None => hold(),
        };
        self.cmd_agent(provider, invocation, None)?;
        self.change_run(RUNS, &agent.run, |item| {
            item.state = RunState::Running;
            item.approval = None;
        });
        result.map_err(|e| error(ErrorCode::Cancelled, e.message))
    }
}
