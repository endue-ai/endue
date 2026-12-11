//! A confined run's confinement (ADR 0590), held as long as its program runs: the proxy its
//! connections go through, the monitor of its refusals and its temporary folder. It outlives the
//! desk as the run does (ADR 0580): a desk that ends leaves the temporary folder, the run's record
//! names it and the proxy's port, and the desk that joins the run again starts a proxy on that
//! port for the program's own hosts, so the program keeps its connections. Its refusals after that
//! go unheard. The temporary folder goes once the run ends.

use std::path::PathBuf;
use std::sync::Arc;

use desk_bridge::LocalAgentId;
use desk_confine::{Confinement, HostCheck, OnRefusal, Proxy};
use serde::{Deserialize, Serialize};

use super::needs;
use crate::paths::host_match;

/// What a run's record keeps of its confinement.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Kept {
    pub(crate) temp: PathBuf,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) port: Option<u16>,
}

impl Kept {
    /// The run ended: its temporary folder goes, when it is one a confinement made (a record
    /// naming any other folder removes nothing).
    pub(crate) fn remove(&self) {
        let temp = std::env::temp_dir();
        let real = temp.canonicalize().unwrap_or_else(|_| temp.clone());
        let parent = self.temp.parent();
        let ours = parent.is_some_and(|p| p == temp || p == real)
            && self
                .temp
                .file_name()
                .is_some_and(|name| name.to_string_lossy().starts_with("desk-confine-"));
        if ours {
            let _ = std::fs::remove_dir_all(&self.temp);
        }
    }
}

/// A run's confinement, as the desk that started it or joined it holds it.
pub(crate) enum Held {
    Started(Confinement),
    Joined(Joined),
}

/// A joined run's: the proxy started again, and the folder to remove once it ends.
pub(crate) struct Joined {
    kept: Kept,
    _proxy: Option<Proxy>,
    persist: bool,
}

impl Drop for Joined {
    fn drop(&mut self) {
        if !self.persist {
            self.kept.remove();
        }
    }
}

impl Held {
    /// What the run's record keeps.
    pub(crate) fn kept(&self) -> Kept {
        match self {
            Self::Started(confinement) => Kept {
                temp: confinement.temp_dir().to_path_buf(),
                port: confinement.proxy_port(),
            },
            Self::Joined(joined) => joined.kept.clone(),
        }
    }

    /// Join `agent`'s run again: a proxy on its port that lets the program's own hosts through.
    pub(crate) fn join(kept: Kept, agent: LocalAgentId) -> Self {
        let hosts = needs::hosts(agent);
        let check: HostCheck = Arc::new(move |host, port| {
            port == 443 && hosts.iter().any(|pattern| host_match(pattern, host))
        });
        let quiet: OnRefusal = Arc::new(|_| {});
        let proxy = kept
            .port
            .and_then(|port| Proxy::start_on(port, check, quiet).ok());
        Self::Joined(Joined {
            kept,
            _proxy: proxy,
            persist: false,
        })
    }

    /// The desk ends and the run goes on: its temporary folder stays.
    pub(crate) fn persist(&mut self) {
        match self {
            Self::Started(confinement) => confinement.persist(),
            Self::Joined(joined) => joined.persist = true,
        }
    }

    /// The run ended: what the system says as its program ends is still heard a moment.
    pub(crate) fn end(self) {
        match self {
            Self::Started(confinement) => confinement.linger(),
            Self::Joined(joined) => drop(joined),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_runs_temporary_folder_goes_only_when_a_confinement_made_it() {
        let made = std::env::temp_dir().join(format!("desk-confine-test-{}", std::process::id()));
        std::fs::create_dir_all(made.join("cache")).unwrap();
        let other = tempfile::tempdir().unwrap();
        let theirs = Kept {
            temp: other.path().to_path_buf(),
            port: None,
        };
        theirs.remove();
        assert!(other.path().is_dir(), "a folder no confinement made stays");
        let kept = Kept {
            temp: made.clone(),
            port: Some(4321),
        };
        let text = serde_json::to_string(&kept).unwrap();
        assert_eq!(serde_json::from_str::<Kept>(&text).unwrap(), kept);
        Held::join(kept, LocalAgentId::Codex).end();
        assert!(!made.exists(), "a joined run's folder goes once it ended");
    }
}
