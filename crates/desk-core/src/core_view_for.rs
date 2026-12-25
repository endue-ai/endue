//! What a view engine's call is made for (ADR 0948). `desk.views` and `desk.universal` draw views
//! with grants of their own; every call they make for a view names it (`view`), and the core looks
//! up who supplies it at the time of the call, as view.get answers: a view an app supplies is checked
//! against that app's grants, then the engine's, so it reads and runs at most what its app may. A
//! view in the person's folder runs as the engine. A view handed inline is checked against the app
//! that handed it; the person's surfaces, an agent and the engine itself hand views as today. An
//! engine's call of these methods without `view` is refused, so a call that leaves it out fails at
//! once. The first time an app's view is refused, the person hears it once, with the way to fix it.

use desk_bridge::{
    BridgeError, BridgeEvent, ErrorCode, NotifyAction, NotifyLevel, Permission, UiNotifiedData,
    UiNotifiedEvent, ViewFor, ViewForHanded, ViewForSaved,
};
use serde_json::Value;

use crate::agents::agent_of;
use crate::handler::{Core, error};
use crate::perm::Target;

/// The apps that draw views for others.
pub(crate) const VIEW_ENGINES: [&str; 2] = ["desk.views", "desk.universal"];

/// The callers that hand a view as the person.
const PERSON: [&str; 3] = ["desk", "desk.palette", "cli"];

/// The core's record, in a view app's store, that the person heard its views were refused.
const TOLD: &str = "desk.views/refused-told";

impl Core {
    /// Check a call for `view` against the app it runs as besides `caller`, if any: the supplier
    /// of a view opened by id, or the app that handed one inline. Answers that app. The caller's own
    /// check follows in the method, so a supplied view never asks the person to allow the engine
    /// what its app may not have.
    pub(crate) fn check_view(
        &self,
        caller: &str,
        view: Option<&ViewFor>,
        scope: &Permission,
        target: &Target<'_>,
    ) -> Result<Option<String>, BridgeError> {
        let Some(view) = view else {
            if VIEW_ENGINES.contains(&caller) {
                let message = format!(
                    "{caller} draws views for others: name the view this call is made for (view)"
                );
                return Err(error(ErrorCode::InvalidParams, message));
            }
            return Ok(None);
        };
        match view {
            ViewFor::ViewForSaved(ViewForSaved { id, app }) => {
                let supplier = self.supplier_now(id)?;
                if supplier != *app {
                    let message = format!("view {id} changed since it was opened: open it again");
                    return Err(error(ErrorCode::Cancelled, message));
                }
                let Some(app) = supplier else {
                    return Ok(None);
                };
                self.check(&app, scope, target).map_err(|refused| {
                    self.tell_refused(&app, &refused);
                    supplied(&app, id, refused)
                })?;
                Ok(Some(app))
            }
            ViewFor::ViewForHanded(ViewForHanded { by }) => {
                let person = PERSON.contains(&by.as_str()) || by == caller;
                if person || agent_of(by).is_some() || self.registry().get(by).is_none() {
                    return Ok(None);
                }
                self.check(by, scope, target)?;
                Ok(Some(by.clone()))
            }
        }
    }

    /// Who answers view.get for `id` now: `Some(app)` for an app's view, `None` for the
    /// person's file; a view that is gone is refused.
    fn supplier_now(&self, id: &str) -> Result<Option<String>, BridgeError> {
        match self.view_source(id) {
            Some(source) => Ok(source),
            None => Err(error(
                ErrorCode::Cancelled,
                format!("view {id} is gone: open it again"),
            )),
        }
    }

    /// Once per app: tell the person its views were refused what `refused` names, and how to
    /// fix it. The record lives in the app's store, so it goes with the app.
    fn tell_refused(&self, app: &str, refused: &BridgeError) {
        if refused.code != ErrorCode::PermissionDenied
            || self.stored(app, TOLD) == Some(Value::Bool(true))
        {
            return;
        }
        let _ = self.store_put(app, TOLD, Value::Bool(true));
        let name = self
            .registry()
            .get(app)
            .and_then(|info| info.manifest.and_then(|m| m.name))
            .unwrap_or_else(|| app.to_owned());
        let what = refused
            .permission
            .as_ref()
            .map(|p| self.what_views_may_not(p))
            .unwrap_or_default();
        let undeclared = self.undeclared_scope(app, refused.permission.as_ref());
        let body = if undeclared {
            "core.notices.viewUndeclared"
        } else {
            "core.notices.viewNotGranted"
        };
        let params = [("app", name.as_str()), ("what", what.as_str())];
        let n = self.next_notification();
        let data = UiNotifiedData {
            action: Some(NotifyAction {
                label: self.said("core.notices.viewOpenApps", &[]),
                command: "desk.settings.apps".to_owned(),
                args: None,
            }),
            notification_id: format!("n-{n}"),
            caller: "core".to_owned(),
            title: self.said("core.notices.viewRefusedTitle", &params),
            body: Some(self.said(body, &params)),
            level: NotifyLevel::Warning,
        };
        self.events()
            .publish(BridgeEvent::UiNotified(UiNotifiedEvent {
                event: Default::default(),
                data,
            }));
    }

    fn undeclared_scope(&self, app: &str, scope: Option<&Permission>) -> bool {
        scope.is_some_and(|scope| self.undeclared(app, scope))
    }

    /// What a view may not do without `scope`, in the person's words.
    fn what_views_may_not(&self, scope: &Permission) -> String {
        match scope {
            Permission::DataRead(read) => match read.kinds.as_deref() {
                Some(kinds) if !kinds.is_empty() => {
                    let kinds: Vec<String> = kinds.iter().map(named).collect();
                    let kinds = kinds.join(", ");
                    self.said("core.views.what.items", &[("kinds", kinds.as_str())])
                }
                _ => self.said("core.views.what.anyItems", &[]),
            },
            Permission::CmdInvoke(invoke) => {
                let ids = invoke.ids.join(", ");
                self.said("core.views.what.command", &[("command", ids.as_str())])
            }
            Permission::FsRead(read) => {
                let paths = read.paths.join(", ");
                self.said("core.views.what.file", &[("path", paths.as_str())])
            }
            Permission::NetFetch(fetch) => {
                let hosts = fetch.hosts.join(", ");
                self.said("core.views.what.host", &[("host", hosts.as_str())])
            }
            Permission::ShellOpen(_) => self.said("core.views.what.link", &[]),
            _ => self.said("core.views.what.other", &[]),
        }
    }
}

/// A refusal of `app`'s grants for its view `id`, said so: the engine tells it from its own.
fn supplied(app: &str, id: &str, refused: BridgeError) -> BridgeError {
    BridgeError {
        message: format!("{app} supplies view {id}: {}", refused.message),
        ..refused
    }
}

/// A value's name as the bridge writes it, such as an item kind's `event`.
fn named(value: &impl serde::Serialize) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default()
}
