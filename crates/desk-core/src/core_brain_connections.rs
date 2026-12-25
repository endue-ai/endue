//! Eris's connections (ADR 0712): brain.connections.list, .set, .delete and .check, and the notice
//! when a brain setting names something Eris cannot use. The connections live in the runtime's
//! setting `brain.connections` (so init.yaml can hold them and brain.revert can put them back); a
//! key lives in the OS keychain as `brain/<id>` and nowhere else: not in settings, answers, notices
//! or the log. Only the runtime ("desk") may call these.

use std::sync::Arc;
use std::sync::atomic::Ordering;

use desk_bridge::{
    BrainConnectionInfo, BrainConnectionsCheckParams, BrainConnectionsDeleteParams,
    BrainConnectionsDeleteResult, BrainConnectionsListParams, BrainConnectionsListResult,
    BrainConnectionsSetParams, BrainConnectionsSetResult, BrainConversePermission, BridgeError,
    BridgeEvent, ErrorCode, NotifyLevel, Permission, SettingsSetParams, UiNotifiedData,
    UiNotifiedEvent,
};
use desk_sys::keychain::Keychain;
use serde_json::{Map, Value};

use crate::brain_roles::{BrainRef, Connection, is_id};
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;
use crate::sync::lock;

/// The runtime, the one caller that changes Eris's brains.
const OWNER: &str = "desk";
/// The runtime's setting that holds the connections.
const SETTING: &str = "brain.connections";

/// The keychain entry of key `name`.
fn account(name: &str) -> String {
    format!("brain/{name}")
}

impl Core {
    pub(crate) fn brain_connections_list(
        &self,
        caller: &str,
        p: BrainConnectionsListParams,
    ) -> Answer {
        self.changes_brains(caller, p.scope)?;
        let roles = self.brain_roles();
        let keychain = self.brain_keychain();
        let connections: Vec<BrainConnectionInfo> = roles
            .connections
            .values()
            .map(|c| info(c, keychain.as_deref()))
            .collect();
        let maker = self
            .choice
            .as_ref()
            .and_then(|c| c.brains().connections.clone());
        let found = maker.map(|m| m.found()).unwrap_or_default();
        let found = found
            .into_iter()
            .filter(|f| !connections.iter().any(|c| same_server(&c.url, &f.url)))
            .collect();
        json(BrainConnectionsListResult { connections, found })
    }

    pub(crate) fn brain_connections_set(
        &self,
        caller: &str,
        p: BrainConnectionsSetParams,
    ) -> Answer {
        self.changes_brains(caller, p.scope.clone())?;
        let BrainConnectionsSetParams {
            mut connection,
            key,
            forget_key,
            ..
        } = p;
        connection.name = connection.name.trim().to_owned();
        connection.model = connection.model.trim().to_owned();
        connection.url = connection.url.trim().trim_end_matches('/').to_owned();
        let http = connection.url.starts_with("http://") || connection.url.starts_with("https://");
        if !is_id(&connection.id)
            || !http
            || connection.name.is_empty()
            || connection.model.is_empty()
        {
            let why = "a connection needs an id (a-z, 0-9, -), a name, an http or https address and a model";
            return Err(error(ErrorCode::InvalidParams, why.to_owned()));
        }
        let id = connection.id.clone();
        let mut all = self.connections_value();
        let before = self.brain_roles().connections.remove(&id);
        let mut key_name = before.and_then(|c| c.key);
        if let Some(value) = key.filter(|k| !k.trim().is_empty()) {
            let keychain = self.keychain_or_refuse()?;
            keychain.set(&account(&id), value.trim()).map_err(|e| {
                error(
                    ErrorCode::IoError,
                    format!("the keychain did not keep the key: {e}"),
                )
            })?;
            key_name = Some(id.clone());
        }
        if forget_key.is_some()
            && let Some(name) = key_name.take()
            && let Some(keychain) = self.brain_keychain()
        {
            let _ = keychain.delete(&account(&name));
        }
        let kept = Connection {
            info: connection,
            key: key_name,
        };
        all.insert(id, kept.to_value());
        self.set_brain_setting(SETTING, Value::Object(all))?;
        let keychain = self.brain_keychain();
        json(BrainConnectionsSetResult {
            connection: info(&kept, keychain.as_deref()),
        })
    }

    pub(crate) fn brain_connections_delete(
        &self,
        caller: &str,
        p: BrainConnectionsDeleteParams,
    ) -> Answer {
        self.changes_brains(caller, p.scope)?;
        let roles = self.brain_roles();
        let named = BrainRef::Connection(p.id.clone());
        for (role, brain) in [("brain.use", &roles.talk), ("brain.work", &roles.work)] {
            if brain.as_ref() == Some(&named) {
                let why = format!("{role} names {named}: choose another brain for it first");
                return Err(error(ErrorCode::InvalidParams, why));
            }
        }
        let mut all = self.connections_value();
        if all.remove(&p.id).is_none() {
            return Err(error(
                ErrorCode::NotFound,
                format!("no connection {}", p.id),
            ));
        }
        if let Some(name) = roles.connections.get(&p.id).and_then(|c| c.key.clone())
            && let Some(keychain) = self.brain_keychain()
        {
            let _ = keychain.delete(&account(&name));
        }
        if roles.fallback.contains(&named) {
            let rest: Vec<Value> = (roles.fallback.iter())
                .filter(|brain| **brain != named)
                .map(|brain| Value::String(brain.to_string()))
                .collect();
            self.set_brain_setting("brain.fallback", Value::Array(rest))?;
        }
        self.set_brain_setting(SETTING, Value::Object(all))?;
        json(BrainConnectionsDeleteResult {})
    }

    pub(crate) fn brain_connections_check(
        &self,
        caller: &str,
        p: BrainConnectionsCheckParams,
    ) -> Answer {
        self.changes_brains(caller, p.scope)?;
        let roles = self.brain_roles();
        let connection = (roles.connections.get(&p.id))
            .ok_or_else(|| error(ErrorCode::NotFound, format!("no connection {}", p.id)))?;
        let maker = self
            .choice
            .as_ref()
            .and_then(|c| c.brains().connections.clone());
        let maker = maker.ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "this desk makes no brains of connections".to_owned(),
            )
        })?;
        json(maker.check(&connection.info, connection.key.as_deref()))
    }

    /// Say once each thing the brain settings name that Eris cannot use; the next brain answers.
    pub(crate) fn tell_wrong_brains(&self, wrong: &[String]) {
        let Some(choice) = &self.choice else {
            return;
        };
        let lines: Vec<String> = {
            let mut told = lock(&choice.told);
            (wrong.iter())
                .filter(|line| told.insert((*line).clone()))
                .cloned()
                .collect()
        };
        if lines.is_empty() {
            return;
        }
        let n = self.notifications.fetch_add(1, Ordering::Relaxed) + 1;
        let next = self.said("core.notices.nextBrain", &[]);
        let body = format!("{}\n{next}", lines.join("\n"));
        self.events()
            .publish(BridgeEvent::UiNotified(UiNotifiedEvent {
                event: Default::default(),
                data: UiNotifiedData {
                    action: None,
                    notification_id: format!("n-{n}"),
                    caller: "core".to_owned(),
                    title: self.said("core.notices.brainUnused", &[]),
                    body: Some(body),
                    level: NotifyLevel::Warning,
                },
            }));
    }

    /// The caller may change Eris's brains: the runtime, with brain:converse.
    pub(crate) fn changes_brains(
        &self,
        caller: &str,
        scope: BrainConversePermission,
    ) -> Result<(), BridgeError> {
        self.check(caller, &Permission::BrainConverse(scope), &Target::None)?;
        if caller != OWNER {
            let why = "only the desk's runtime changes Eris's brains".to_owned();
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        Ok(())
    }

    /// Set the runtime's `key` as settings.set does, so it is kept in the history and told.
    pub(crate) fn set_brain_setting(&self, key: &str, value: Value) -> Result<(), BridgeError> {
        let params = SettingsSetParams {
            key: key.to_owned(),
            value,
        };
        self.settings_set(OWNER, params).map(drop)
    }

    fn connections_value(&self) -> Map<String, Value> {
        self.setting_in_force(OWNER, SETTING)
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_default()
    }

    fn brain_keychain(&self) -> Option<Arc<dyn Keychain>> {
        self.choice
            .as_ref()
            .and_then(|c| c.brains().keychain.clone())
    }

    fn keychain_or_refuse(&self) -> Result<Arc<dyn Keychain>, BridgeError> {
        self.brain_keychain().ok_or_else(|| {
            let why = "no keychain keeps keys on this desk".to_owned();
            error(ErrorCode::Unsupported, why)
        })
    }
}

/// A connection as the list shows it: whether its key is in the keychain, never the key.
fn info(connection: &Connection, keychain: Option<&dyn Keychain>) -> BrainConnectionInfo {
    let has_key = (connection.key.as_deref())
        .zip(keychain)
        .is_some_and(|(name, k)| matches!(k.get(&account(name)), Ok(Some(_))));
    let c = &connection.info;
    BrainConnectionInfo {
        id: c.id.clone(),
        kind: c.kind,
        name: c.name.clone(),
        url: c.url.clone(),
        model: c.model.clone(),
        window: c.window,
        images: c.images,
        has_key,
        on_this_computer: connection.on_this_computer(),
    }
}

fn same_server(one: &str, other: &str) -> bool {
    one.trim_end_matches('/') == other.trim_end_matches('/')
}
