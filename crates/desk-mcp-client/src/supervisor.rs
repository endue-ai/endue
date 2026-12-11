//! The local MCP servers, kept running as the core says (ADR 0560): one supervisor for the desk's
//! life reads [`Core::mcp_desired`] and, on each change it hears on [`Core::mcp_watch`], starts the
//! servers turned on, stops those turned off or removed, and starts again one whose command line
//! or address changed. Each server keeps its own thread (`host::run`), so one that fails or waits for the
//! person leaves the others alone. A removed server's approval is given back, so saving it again
//! asks the person again.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use desk_core::{Core, McpDesired, mcp_caller};
use serde_json::json;

use crate::calls::call;
use crate::grants::forget;
use crate::host::{self, ALLOWED, Heard};
use crate::process::ServerConfig;

/// A server running on its thread, and what it was started as.
struct Running {
    started: McpDesired,
    tell: Sender<Heard>,
    gone: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Running {
    /// Tell it to stop. Its thread unregisters its commands and stops the program on its own; one
    /// still waiting for the person's answer starts nothing once it comes.
    fn stop(mut self) -> Option<JoinHandle<()>> {
        self.gone.store(true, Ordering::SeqCst);
        let _ = self.tell.send(Heard::Stop);
        self.thread.take()
    }
}

type Servers = Arc<Mutex<BTreeMap<String, Running>>>;

/// The servers of one desk, reconciled with the core until dropped.
pub struct Supervisor {
    servers: Servers,
    stop: Arc<AtomicBool>,
    watcher: Option<JoinHandle<()>>,
}

impl Supervisor {
    /// Run what `core` says should run, started in `cwd`, and follow its changes.
    pub fn attach(core: &Arc<Core>, cwd: PathBuf) -> Self {
        let servers: Servers = Arc::default();
        let stop = Arc::new(AtomicBool::new(false));
        let watch = core.mcp_watch();
        reconcile(core, &servers, &cwd);
        let (core, own, flag) = (Arc::clone(core), Arc::clone(&servers), Arc::clone(&stop));
        let follow = move || follow(&core, &own, &cwd, &watch, &flag);
        let watcher = thread::Builder::new()
            .name("desk-mcp-supervisor".to_owned())
            .spawn(follow)
            .ok();
        Self {
            servers,
            stop,
            watcher,
        }
    }

    /// Stop following and stop every server.
    pub fn stop(mut self) {
        self.shut();
        if let Some(watcher) = self.watcher.take() {
            let _ = watcher.join();
        }
    }

    fn shut(&self) {
        self.stop.store(true, Ordering::SeqCst);
        let running = std::mem::take(&mut *lock(&self.servers));
        for server in running.into_values() {
            server.stop();
        }
    }
}

impl Drop for Supervisor {
    fn drop(&mut self) {
        self.shut();
    }
}

fn lock(servers: &Servers) -> std::sync::MutexGuard<'_, BTreeMap<String, Running>> {
    servers
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn follow(
    core: &Arc<Core>,
    servers: &Servers,
    cwd: &Path,
    watch: &Receiver<()>,
    stop: &AtomicBool,
) {
    while !stop.load(Ordering::SeqCst) {
        match watch.recv_timeout(Duration::from_millis(500)) {
            Ok(()) => {
                // Changes made together are taken together.
                while watch.try_recv().is_ok() {}
                if !stop.load(Ordering::SeqCst) {
                    reconcile(core, servers, cwd);
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
}

/// Bring the running servers in line with what the core wants now.
fn reconcile(core: &Arc<Core>, servers: &Servers, cwd: &Path) {
    let desired: BTreeMap<String, McpDesired> = core
        .mcp_desired()
        .into_iter()
        .map(|d| (d.id.clone(), d))
        .collect();
    let mut running = lock(servers);
    let mut ending = Vec::new();
    let stale: Vec<String> = running
        .iter()
        .filter(|(id, r)| {
            desired
                .get(*id)
                .is_none_or(|d| !d.enabled || !same(d, &r.started))
        })
        .map(|(id, _)| id.clone())
        .collect();
    let mut stopped = Vec::new();
    for id in stale {
        if let Some(was) = running.remove(&id) {
            let removed = !desired.contains_key(&id);
            let config = config_of(&was.started);
            ending.extend(was.stop());
            stopped.push(id.clone());
            if removed {
                forget_approval(core, &config);
            }
        }
    }
    for (id, wanted) in desired.iter().filter(|(_, d)| d.enabled) {
        if running.contains_key(id) || stopped.contains(id) {
            continue;
        }
        let config = config_of(wanted);
        let (tell, gone, thread) = host::spawn(core, config, cwd.to_path_buf());
        let started = wanted.clone();
        let entry = Running {
            started,
            tell,
            gone,
            thread,
        };
        running.insert(id.clone(), entry);
    }
    drop(running);
    // A server started again waits until its last run has withdrawn its commands, which have the
    // same ids as the new run's.
    if !stopped.is_empty() {
        let (core, servers, cwd) = (Arc::clone(core), Arc::clone(servers), cwd.to_path_buf());
        let again = move || {
            ending.into_iter().for_each(|thread| {
                let _ = thread.join();
            });
            reconcile(&core, &servers, &cwd);
        };
        let _ = thread::Builder::new()
            .name("desk-mcp-restart".to_owned())
            .spawn(again);
    }
}

fn same(a: &McpDesired, b: &McpDesired) -> bool {
    a.command == b.command
        && a.url == b.url
        && a.args == b.args
        && a.env == b.env
        && a.tools_off == b.tools_off
        && a.secrets == b.secrets
        && a.secret_stamp == b.secret_stamp
}

fn config_of(wanted: &McpDesired) -> ServerConfig {
    ServerConfig {
        name: wanted.id.clone(),
        command: wanted.command.clone(),
        args: wanted.args.clone(),
        env: wanted.env.clone(),
        url: wanted.url.clone(),
        tools_off: wanted.tools_off.clone(),
        secrets: wanted
            .secrets
            .iter()
            .map(|name| (name.clone(), None))
            .collect(),
    }
}

/// Give back a removed server's grant and the launch it was allowed.
fn forget_approval(core: &Core, config: &ServerConfig) {
    let Some(caller) = mcp_caller(&config.name) else {
        return;
    };
    forget(core, &caller, config);
    let _ = call(
        core,
        &caller,
        "store.set",
        json!({ "key": ALLOWED, "value": null }),
    );
}
