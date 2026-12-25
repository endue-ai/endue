//! mcp.setSecret (ADR 0564): a local MCP server's secrets, kept in the OS keychain under
//! `mcp/<id>/<name>`. For a program a secret is a variable passed to it; for a local web service, a
//! header sent with each request. The device file keeps the names only, and a counter bumped with
//! each new value so the supervisor reconnects the server; no value is ever answered or written
//! there. A new or removed name changes what the person approved, so the server asks again; a new
//! value does not. The supervisor reads a value with [`Core::mcp_secret`] when it connects.

use std::sync::Arc;

use desk_bridge::{ErrorCode, McpSetSecretParams, McpSetSecretResult};
use desk_sys::keychain::Keychain;

use crate::handler::{Answer, Core, error, json};
use crate::sync::lock;

/// The rule McpSecretName follows.
fn secret_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && name.len() <= 128
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// The keychain account of server `id`'s secret `name`.
fn account(id: &str, name: &str) -> String {
    format!("mcp/{id}/{name}")
}

impl Core {
    /// Keep the local MCP servers' secrets in `keychain`. Without one, `mcp.setSecret` is
    /// `unsupported`.
    pub fn with_mcp_keychain(self, keychain: Option<Arc<dyn Keychain>>) -> Self {
        *lock(&self.mcp.keychain) = keychain;
        self
    }

    /// The value of server `id`'s secret `name`, for the supervisor; the reason, never a value,
    /// when it cannot be read.
    pub fn mcp_secret(&self, id: &str, name: &str) -> Result<String, String> {
        let keychain = lock(&self.mcp.keychain).clone();
        let keychain = keychain.ok_or_else(|| format!("no keychain holds the secret {name}"))?;
        match keychain.get(&account(id, name)) {
            Ok(Some(value)) => Ok(value),
            Ok(None) => Err(format!("the secret {name} is missing from the keychain")),
            Err(why) => Err(format!(
                "the keychain did not give the secret {name}: {why}"
            )),
        }
    }

    /// Forget the values of server `id`'s secrets `names`.
    pub(crate) fn mcp_forget_secrets(&self, id: &str, names: &std::collections::BTreeSet<String>) {
        if let Some(keychain) = lock(&self.mcp.keychain).clone() {
            for name in names {
                let _ = keychain.delete(&account(id, name));
            }
        }
    }

    pub(crate) fn mcp_set_secret(&self, caller: &str, params: McpSetSecretParams) -> Answer {
        self.mcp_check(caller, params.scope)?;
        let McpSetSecretParams {
            id, name, value, ..
        } = params;
        let web = match self.init().mcp.contains_key(&id) {
            true => false,
            false => match lock(&self.mcp.local).file.servers.get(&id) {
                Some(server) => server.url.is_some(),
                None => return Err(error(ErrorCode::NotFound, format!("no MCP server {id}"))),
            },
        };
        if !secret_name(&name) {
            let why = format!("{name:?} is no secret name: letters, digits, _ and -");
            return Err(error(ErrorCode::InvalidValue, why));
        }
        if !web && name.contains('-') {
            let why = format!("{name:?} is no variable name: a program's secret is a variable");
            return Err(error(ErrorCode::InvalidValue, why));
        }
        let keychain = lock(&self.mcp.keychain).clone();
        let keychain = keychain.ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "no OS keychain keeps secrets here".to_owned(),
            )
        })?;
        let kept = match &value {
            Some(value) => keychain.set(&account(&id, &name), value),
            None => keychain.delete(&account(&id, &name)),
        };
        kept.map_err(|why| error(ErrorCode::IoError, format!("the keychain refused: {why}")))?;
        let mut local = lock(&self.mcp.local);
        let names = local.file.secrets.entry(id.clone()).or_default();
        if value.is_some() {
            names.insert(name);
        } else {
            names.remove(&name);
        }
        if names.is_empty() {
            local.file.secrets.remove(&id);
        }
        *local.file.secret_stamps.entry(id.clone()).or_default() += 1;
        local.commit();
        let revision = local.file.revision;
        drop(local);
        self.mcp_changed(&id, true);
        json(McpSetSecretResult { revision })
    }
}
