//! The local MCP servers (ADR 0098, ADR 0560), attached once the runtime first reports ready, so the
//! permissions view is there to ask the person for each server's first grant. Each server runs as
//! `mcp:<name>`. From then on a supervisor follows the core: servers turned on, off, changed or
//! removed in Settings take effect at once, without a restart.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use desk_core::Core;
use desk_mcp_client::Supervisor;

pub struct McpServers {
    core: Arc<Core>,
    home: PathBuf,
    supervisor: Mutex<Option<Supervisor>>,
}

impl McpServers {
    pub fn new(core: &Arc<Core>, home: PathBuf) -> Self {
        Self {
            core: Arc::clone(core),
            home,
            supervisor: Mutex::new(None),
        }
    }

    /// Start the supervisor, the first time only.
    pub fn attach_once(&self) {
        let mut supervisor = self
            .supervisor
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if supervisor.is_none() {
            *supervisor = Some(Supervisor::attach(&self.core, self.home.clone()));
        }
    }
}
