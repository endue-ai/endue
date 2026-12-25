//! The accounts of the agent programs on this computer (#863): one per program and home folder.
//! Claude Code records who it is signed in as in its settings file (`.claude.json`, beside its
//! data folder or inside it when `CLAUDE_CONFIG_DIR` moves it), apart from its credentials, which
//! live in the keychain or `.credentials.json`; only `oauthAccount` is kept from it. Codex records
//! who it is only beside its tokens (`auth.json`), which is never opened, so a Codex home is one
//! account labelled by its folder. The person's own labels are kept in `<data>/accounts.json`.

use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use desk_bridge::{LocalAgentAccount, LocalAgentCapability, LocalAgentId};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::usage::UsageProbe;
use super::{LocalAgents, agent_name, seconds};

/// The largest settings file read for its account: past it the account is the folder's.
const SETTINGS_MAX: u64 = 64 * 1024 * 1024;

/// Who a program records it is signed in as.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Identity {
    pub(crate) uuid: String,
    pub(crate) label: Option<String>,
    pub(crate) organisation: Option<String>,
}

#[derive(Deserialize)]
struct Settings {
    #[serde(rename = "oauthAccount", default)]
    account: Option<OAuthAccount>,
}

#[derive(Deserialize)]
struct OAuthAccount {
    #[serde(rename = "accountUuid", default)]
    uuid: Option<String>,
    #[serde(rename = "emailAddress", default)]
    email: Option<String>,
    #[serde(rename = "displayName", default)]
    name: Option<String>,
    #[serde(rename = "organizationName", default)]
    organisation: Option<String>,
}

type Stamp = (u64, u64);

/// The identities read so far, by settings file and stamp, and the person's labels.
#[derive(Default)]
pub(crate) struct Accounts {
    identities: Mutex<HashMap<PathBuf, (Stamp, Option<Identity>)>>,
    labels: Mutex<Option<Labels>>,
}

#[derive(Default, Clone, Serialize, Deserialize)]
struct Labels {
    labels: HashMap<String, String>,
}

/// Whether `bytes` are the person's labels: a file that is not is kept as `accounts.json.broken`
/// when the core takes the agents (ADR 0061), so the next label does not replace it.
pub(crate) fn readable(bytes: &[u8]) -> bool {
    crate::state_file::json_as::<Labels>(bytes)
}

impl LocalAgents {
    /// Every program's account whose home folder is here, Claude Code's first.
    pub(crate) fn accounts(&self) -> Vec<LocalAgentAccount> {
        [LocalAgentId::Claude, LocalAgentId::Codex]
            .into_iter()
            .filter(|agent| self.home_of(*agent).is_dir())
            .map(|agent| self.account(agent))
            .collect()
    }

    /// The account of `agent`'s home folder.
    pub(crate) fn account(&self, agent: LocalAgentId) -> LocalAgentAccount {
        let home = self.home_of(agent);
        let identity = match agent {
            LocalAgentId::Claude => self.claude_identity(),
            LocalAgentId::Codex => None,
        };
        let id = account_id(agent, home, identity.as_ref());
        let own = identity
            .as_ref()
            .and_then(|i| i.label.clone())
            .unwrap_or_else(|| self.folder_label(home));
        let label = self.label_of(agent, &id).unwrap_or(own);
        LocalAgentAccount {
            agent,
            capability: LocalAgentCapability {
                tokens: true,
                limits: agent == LocalAgentId::Codex || self.reporter_supported(agent),
                account: identity.is_some(),
            },
            organisation: identity.and_then(|i| i.organisation),
            plan: self.usage.plan(agent),
            home: home.to_string_lossy().into_owned(),
            id,
            label,
        }
    }

    /// The id of `agent`'s account, as sessions and usage rows name it.
    pub(crate) fn account_id(&self, agent: LocalAgentId) -> String {
        let identity = match agent {
            LocalAgentId::Claude => self.claude_identity(),
            LocalAgentId::Codex => None,
        };
        account_id(agent, self.home_of(agent), identity.as_ref())
    }

    /// Keep the person's `label` for an account, or give the program's own back without one.
    pub(crate) fn set_label(
        &self,
        agent: LocalAgentId,
        id: &str,
        label: Option<String>,
    ) -> std::io::Result<()> {
        let key = format!("{}:{id}", agent_name(agent));
        let mut guard = crate::sync::lock(&self.accounts.labels);
        let labels = guard.get_or_insert_with(|| self.read_labels());
        match label {
            Some(label) => labels.labels.insert(key, label),
            None => labels.labels.remove(&key),
        };
        let Some(path) = self.labels_path() else {
            return Ok(());
        };
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_vec_pretty(&*labels).map_err(std::io::Error::other)?;
        let spare = path.with_extension("json.tmp");
        fs::write(&spare, text)?;
        fs::rename(spare, path)
    }

    fn label_of(&self, agent: LocalAgentId, id: &str) -> Option<String> {
        let mut guard = crate::sync::lock(&self.accounts.labels);
        let labels = guard.get_or_insert_with(|| self.read_labels());
        labels
            .labels
            .get(&format!("{}:{id}", agent_name(agent)))
            .cloned()
    }

    pub(crate) fn labels_path(&self) -> Option<PathBuf> {
        self.options.data.as_ref().map(|d| d.join("accounts.json"))
    }

    fn read_labels(&self) -> Labels {
        let Some(path) = self.labels_path() else {
            return Labels::default();
        };
        if !path.is_file() {
            return Labels::default();
        }
        self.usage.probe().opened(&path);
        fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// The home folder as a person reads it: `~/.codex` under the home folder.
    fn folder_label(&self, home: &Path) -> String {
        match home.strip_prefix(&self.options.home) {
            Ok(rest) => format!("~/{}", rest.to_string_lossy()),
            Err(_) => home.to_string_lossy().into_owned(),
        }
    }

    /// Claude Code's settings file: inside its folder when that holds one (`CLAUDE_CONFIG_DIR`),
    /// else beside the default `~/.claude`.
    fn claude_settings(&self) -> Option<PathBuf> {
        let inside = self.options.claude_home.join(".claude.json");
        if inside.is_file() {
            return Some(inside);
        }
        let beside = self.options.home.join(".claude.json");
        (self.options.claude_home == self.options.home.join(".claude") && beside.is_file())
            .then_some(beside)
    }

    fn claude_identity(&self) -> Option<Identity> {
        let path = self.claude_settings()?;
        let meta = fs::metadata(&path).ok()?;
        let stamp = (meta.len(), meta.modified().map(seconds).unwrap_or(0));
        let mut cache = crate::sync::lock(&self.accounts.identities);
        if let Some((seen, identity)) = cache.get(&path)
            && *seen == stamp
        {
            return identity.clone();
        }
        let identity = read_identity(&path, self.usage.probe());
        cache.insert(path, (stamp, identity.clone()));
        identity
    }
}

/// The account in a settings file: its `oauthAccount`, the rest skipped as it is read.
fn read_identity(path: &Path, probe: &UsageProbe) -> Option<Identity> {
    probe.opened(path);
    let mut bytes = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(SETTINGS_MAX)
        .read_to_end(&mut bytes)
        .ok()?;
    let settings: Settings = serde_json::from_slice(&bytes).ok()?;
    let account = settings.account?;
    let uuid = account.uuid.filter(|u| !u.is_empty())?;
    let clean = |s: Option<String>| {
        s.map(|s| super::clip(s.trim(), 200).0)
            .filter(|s| !s.is_empty())
    };
    Some(Identity {
        uuid,
        label: clean(account.email).or_else(|| clean(account.name)),
        organisation: clean(account.organisation),
    })
}

/// The first 16 hex digits of SHA-256 over the program, the home's real path and the identity.
pub(crate) fn account_id(agent: LocalAgentId, home: &Path, identity: Option<&Identity>) -> String {
    let real = fs::canonicalize(home).unwrap_or_else(|_| home.to_path_buf());
    let mut hash = Sha256::new();
    hash.update(agent_name(agent).as_bytes());
    hash.update([0]);
    hash.update(real.to_string_lossy().as_bytes());
    hash.update([0]);
    hash.update(identity.map_or("", |i| i.uuid.as_str()).as_bytes());
    hash.finalize()[..8]
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_is_sixteen_hex_digits_of_the_program_home_and_identity() {
        let dir = std::env::temp_dir();
        let who = Identity {
            uuid: "u-1".into(),
            ..Identity::default()
        };
        let a = account_id(LocalAgentId::Claude, &dir, Some(&who));
        assert_eq!(a.len(), 16);
        assert!(a.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_eq!(a, account_id(LocalAgentId::Claude, &dir, Some(&who)));
        assert_ne!(a, account_id(LocalAgentId::Codex, &dir, Some(&who)));
        assert_ne!(a, account_id(LocalAgentId::Claude, &dir, None));
    }
}
