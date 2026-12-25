//! Eris's brains as the person sets them (ADR 0712), read from the runtime's own settings on every
//! turn: the talk brain (`brain.use`), the work brain (`brain.work`), the order to try when a brain
//! cannot answer (`brain.fallback`), only on this computer (`brain.local-only`) and the connections
//! the person added (`brain.connections`). A role names one of the desk's brains or
//! `connection:<id>`. A value that names nothing is skipped and kept in `wrong`, so the desk can
//! say so once; the desk's own order always follows the person's, so a turn has a next brain.

use std::collections::BTreeMap;
use std::fmt;

use desk_bridge::{BrainConnection, BrainName};
use serde_json::{Map, Value};

use crate::brain_choice::FALLBACK_ORDER;

/// A role's value that names a connection: `connection:<id>`.
pub(crate) const CONNECTION: &str = "connection:";
/// The runtime's settings of Eris's brains, without their `brain.` prefix where brain.revert names
/// them.
pub(crate) const KEYS: [&str; 8] = [
    "use",
    "work",
    "fallback",
    "local-only",
    "model",
    "claude-model",
    "endue-model",
    "connections",
];

/// A brain a role names: one of the desk's own, or a connection by id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BrainRef {
    Named(BrainName),
    Connection(String),
}

impl BrainRef {
    /// `endue`, `local`, … or `connection:<id>`; `custom` alone names no connection.
    pub(crate) fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        if let Some(id) = text.strip_prefix(CONNECTION) {
            return is_id(id).then(|| Self::Connection(id.to_owned()));
        }
        let name: BrainName = serde_json::from_value(Value::String(text.to_owned())).ok()?;
        (name != BrainName::Custom).then_some(Self::Named(name))
    }

    pub(crate) fn name(&self) -> BrainName {
        match self {
            Self::Named(name) => *name,
            Self::Connection(_) => BrainName::Custom,
        }
    }

    pub(crate) fn connection(&self) -> Option<&str> {
        match self {
            Self::Named(_) => None,
            Self::Connection(id) => Some(id),
        }
    }
}

impl fmt::Display for BrainRef {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Named(name) => match serde_json::to_value(name) {
                Ok(Value::String(name)) => f.write_str(&name),
                _ => f.write_str("?"),
            },
            Self::Connection(id) => write!(f, "{CONNECTION}{id}"),
        }
    }
}

/// A connection's id: lowercase letters, digits and `-`, 40 at most, not starting with `-`.
pub(crate) fn is_id(id: &str) -> bool {
    let mut chars = id.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && id.len() <= 40
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// A connection as the settings hold it: what the bridge's `BrainConnection` says, and the name of
/// its key's entry in the keychain (`brain/<key>`), never the key.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Connection {
    pub info: BrainConnection,
    pub key: Option<String>,
}

impl Connection {
    /// Whether the server is this computer: `localhost` or a loopback address.
    pub(crate) fn on_this_computer(&self) -> bool {
        on_this_computer(&self.info.url)
    }

    /// The settings' form: the connection without its id, which is its key in the map.
    pub(crate) fn to_value(&self) -> Value {
        let mut value = serde_json::to_value(&self.info).unwrap_or(Value::Null);
        if let Some(map) = value.as_object_mut() {
            map.remove("id");
            if let Some(key) = &self.key {
                map.insert("key".to_owned(), Value::String(key.clone()));
            }
        }
        value
    }
}

/// Whether `url`'s host is `localhost` or a loopback address.
pub(crate) fn on_this_computer(url: &str) -> bool {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host = authority
        .rsplit_once('@')
        .map_or(authority, |(_, host)| host);
    let host = match host.strip_prefix('[') {
        Some(v6) => v6.split(']').next().unwrap_or_default(),
        None => host.split(':').next().unwrap_or_default(),
    };
    host.eq_ignore_ascii_case("localhost")
        || host
            .parse::<std::net::IpAddr>()
            .is_ok_and(|ip| ip.is_loopback())
}

/// The connections of the setting `brain.connections` (`{ id: { kind, name, url, model, … } }`);
/// one that does not read as a connection is left out and named in `wrong`.
pub(crate) fn connections(value: Option<&Value>, wrong: &mut Vec<String>) -> Connections {
    let mut all = BTreeMap::new();
    let Some(value) = value else {
        return all;
    };
    let Some(map) = value.as_object() else {
        wrong.push(format!(
            "brain.connections is {value}, not a map of connections"
        ));
        return all;
    };
    for (id, entry) in map {
        match connection(id, entry) {
            Some(connection) => {
                all.insert(id.clone(), connection);
            }
            None => wrong.push(format!("brain.connections.{id} is not a connection")),
        }
    }
    all
}

/// The connections by id.
pub(crate) type Connections = BTreeMap<String, Connection>;

fn connection(id: &str, entry: &Value) -> Option<Connection> {
    let mut fields: Map<String, Value> = entry.as_object()?.clone();
    let key = match fields.remove("key") {
        Some(Value::String(key)) if is_id(&key) => Some(key),
        Some(_) => return None,
        None => None,
    };
    fields.insert("id".to_owned(), Value::String(id.to_owned()));
    let info: BrainConnection = serde_json::from_value(Value::Object(fields)).ok()?;
    let fits = is_id(id)
        && (info.url.starts_with("http://") || info.url.starts_with("https://"))
        && !info.name.trim().is_empty()
        && !info.model.trim().is_empty();
    fits.then_some(Connection { info, key })
}

/// Eris's brains as set now.
#[derive(Debug, Default)]
pub(crate) struct Roles {
    /// `brain.use`, when it names a brain there is; `None` takes the default.
    pub talk: Option<BrainRef>,
    pub work: Option<BrainRef>,
    pub fallback: Vec<BrainRef>,
    pub local_only: bool,
    pub connections: Connections,
    /// What named nothing, said once (`brain.connections.x is not a connection`, …).
    pub wrong: Vec<String>,
}

impl Roles {
    /// Read the roles from `setting` (the value in force of `brain.<key>`).
    pub(crate) fn read(setting: impl Fn(&str) -> Option<Value>) -> Self {
        let mut wrong = Vec::new();
        let connections = connections(setting("connections").as_ref(), &mut wrong);
        let local_only = setting("local-only").and_then(|v| v.as_bool()) == Some(true);
        let mut roles = Self {
            local_only,
            connections,
            ..Self::default()
        };
        roles.talk = setting("use").and_then(|v| roles.named("use", &v, &mut wrong));
        roles.work = setting("work").and_then(|v| roles.named("work", &v, &mut wrong));
        if let Some(listed) = setting("fallback") {
            match listed.as_array() {
                Some(items) => {
                    let named = items
                        .iter()
                        .filter_map(|v| roles.named("fallback", v, &mut wrong));
                    roles.fallback = named.collect();
                }
                None => wrong.push(format!("brain.fallback is {listed}, not a list")),
            }
        }
        roles.wrong = wrong;
        roles
    }

    /// The brain `value` of `brain.<key>` names, when it is one Eris can use; an empty value is no
    /// choice, anything else that names nothing is put in `wrong`.
    fn named(&self, key: &str, value: &Value, wrong: &mut Vec<String>) -> Option<BrainRef> {
        if value.as_str().is_some_and(|text| text.trim().is_empty()) {
            return None;
        }
        let found = value.as_str().and_then(BrainRef::parse);
        let allowed = found.filter(|r| self.exists(r) && (!self.local_only || self.local(r)));
        if allowed.is_none() {
            wrong.push(format!("brain.{key} names {value}, which Eris cannot use"));
        }
        allowed
    }

    /// Whether `brain` is one this desk can name: a brain of its own, or a connection there is.
    fn exists(&self, brain: &BrainRef) -> bool {
        brain
            .connection()
            .is_none_or(|id| self.connections.contains_key(id))
    }

    /// Whether `brain` is on this computer: the local brain (Ollama), or a connection on a
    /// loopback address.
    pub(crate) fn local(&self, brain: &BrainRef) -> bool {
        match brain {
            BrainRef::Named(name) => *name == BrainName::Local,
            BrainRef::Connection(id) => self
                .connections
                .get(id)
                .is_some_and(Connection::on_this_computer),
        }
    }

    /// The brains to try for a turn, in order: the talk brain, then endue and echo, then the desk's
    /// order; with local-only, those on this computer.
    pub(crate) fn first(&self) -> Vec<BrainRef> {
        let mut order = Vec::new();
        order.extend(self.talk.clone());
        order.extend([BrainName::Endue, BrainName::Echo].map(BrainRef::Named));
        order.extend(FALLBACK_ORDER.map(BrainRef::Named));
        order.retain(|brain| !self.local_only || self.local(brain));
        order
    }

    /// Where a turn on `first` goes when it cannot answer: the work brain, the person's order, then
    /// the desk's (FALLBACK_ORDER), each once and never `first`. A brain on this computer falls
    /// only to brains on this computer, and so does every brain under local-only.
    pub(crate) fn chain(&self, first: &BrainRef) -> Vec<BrainRef> {
        let here = self.local_only || self.local(first);
        let mut order: Vec<BrainRef> = Vec::new();
        let candidates = (self.work.iter().cloned())
            .chain(self.fallback.iter().cloned())
            .chain(FALLBACK_ORDER.map(BrainRef::Named));
        for brain in candidates {
            if brain != *first && !order.contains(&brain) && (!here || self.local(&brain)) {
                order.push(brain);
            }
        }
        order
    }
}

#[cfg(test)]
#[path = "brain_roles_tests.rs"]
mod tests;
