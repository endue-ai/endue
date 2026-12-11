//! MCP servers attached to a desk (ADR 0098). Each server runs on a thread of its own as the caller
//! `mcp:<name>`, through the bridge like any provider: it asks the person for `proc:spawn` of its
//! command (`perm.request`, for always: answered at once when already held), starts the server,
//! registers each tool as a command, runs each `cmd.invoked` of its commands as a tool call and
//! answers with `cmd.answer`. A changed tool list is registered again. When the grant is revoked, the
//! server exits or the host stops, its commands are unregistered and the server is stopped; calls
//! still waiting fail. What happens goes to the server's own log channel.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use desk_bridge::{BridgeEvent, CmdInvokedData, McpState};
use desk_core::{Core, Init, mcp_caller};
use serde_json::json;

use crate::calls::{Logger, call};
use crate::confined::{self, Mode};
use crate::grants::{ask, forget, held};
use crate::process::{Server, ServerConfig};
use crate::rpc::{Connection, Notification};
use crate::session::Session;
use crate::tools;

/// How long a server may take to start and shake hands (`npx` may download it first).
const START_WAIT: Duration = Duration::from_secs(120);
/// How long listing its tools may take.
const LIST_WAIT: Duration = Duration::from_secs(30);
/// How long one tool call may take, as long as a command run from a brain's tool call waits.
const CALL_WAIT: Duration = Duration::from_secs(300);
/// How long a server has to exit after its input closes, before it is killed.
const GRACE: Duration = Duration::from_secs(2);

/// What a server's thread hears. A server's own messages carry the number of the start that ran it,
/// so a failed start's last words are not taken for the running server's.
pub(crate) enum Heard {
    Invoked(CmdInvokedData),
    GrantChanged,
    Mcp(u32, Notification),
    Closed(u32),
    Stop,
}

/// The servers of one desk. Dropping it tells them all to stop without waiting: a thread may be
/// waiting for the person to answer its grant prompt.
pub struct Host {
    servers: Vec<(Sender<Heard>, Option<JoinHandle<()>>)>,
}

impl Host {
    /// Attach every server in `servers` to `core`, each on its own thread, started in `cwd`.
    pub fn attach(core: &Arc<Core>, servers: Vec<ServerConfig>, cwd: PathBuf) -> Self {
        let servers = servers.into_iter().map(|config| {
            let (tell, _, thread) = spawn(core, config, cwd.clone());
            (tell, thread)
        });
        let servers = servers.collect();
        Self { servers }
    }

    /// Stop every server and wait for each to end.
    pub fn stop(mut self) {
        self.tell_stop();
        for (_, thread) in &mut self.servers {
            if let Some(thread) = thread.take() {
                let _ = thread.join();
            }
        }
    }

    fn tell_stop(&self) {
        for (tell, _) in &self.servers {
            let _ = tell.send(Heard::Stop);
        }
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        self.tell_stop();
    }
}

/// The servers init.yaml lists (`mcp.servers`), in name order.
pub fn configs(init: &Init) -> Vec<ServerConfig> {
    let servers = init.mcp.iter().map(|(name, server)| ServerConfig {
        name: name.clone(),
        command: server.command.clone(),
        args: server.args.clone().unwrap_or_default(),
        env: server.env.clone().unwrap_or_default(),
    });
    servers.collect()
}

/// A server's thread for the supervisor: it sends `Stop` on the sender, and sets the flag so a thread
/// still waiting for the person's answer starts nothing once it comes.
pub(crate) fn spawn(
    core: &Arc<Core>,
    config: ServerConfig,
    cwd: PathBuf,
) -> (Sender<Heard>, Arc<AtomicBool>, Option<JoinHandle<()>>) {
    let (tell, heard) = mpsc::channel();
    let gone = Arc::new(AtomicBool::new(false));
    let (core, own, flag) = (Arc::clone(core), tell.clone(), Arc::clone(&gone));
    let name = format!("desk-mcp-{}", config.name);
    let run = move || run(&core, &config, cwd, own, &heard, &flag);
    (
        tell,
        gone,
        thread::Builder::new().name(name).spawn(run).ok(),
    )
}

/// One server's life, as `mcp:<name>`. Each step is reported to the core for Settings (`mcp.list`).
fn run(
    core: &Arc<Core>,
    config: &ServerConfig,
    cwd: PathBuf,
    tell: Sender<Heard>,
    heard: &Receiver<Heard>,
    gone: &AtomicBool,
) {
    let Some(caller) = mcp_caller(&config.name) else {
        return;
    };
    let report = |state, tools, why: Option<&str>| {
        core.mcp_report(&config.name, state, tools, why.map(str::to_owned));
    };
    let log = Logger::new(core, &caller);
    // The person allowed one command line on this computer: another one (init.yaml edited, or
    // synced from elsewhere) is asked about again, whatever the grant says of the program.
    let setup = json!({ "command": config.command, "args": config.args, "env": config.env });
    let allowed = call(core, &caller, "store.get", json!({ "key": ALLOWED }))
        .is_ok_and(|answer| answer["value"] == setup);
    if !allowed {
        forget(core, &caller, &config.command);
    }
    report(McpState::Waiting, None, None);
    if !ask(core, &caller, config) {
        report(
            McpState::Off,
            None,
            Some("the person did not allow it to run"),
        );
        log.write(
            "warn",
            format!(
                "not started: the person did not allow it to run {}",
                config.command
            ),
        );
        return;
    }
    let _ = call(
        core,
        &caller,
        "store.set",
        json!({ "key": ALLOWED, "value": setup }),
    );
    if gone.load(Ordering::SeqCst) {
        return;
    }
    report(McpState::Connecting, None, None);
    let refusals = log.clone();
    let (mut mode, refused) = confined::mode(core, &caller, config, move |line| {
        refusals.write("warn", line);
    });
    let mut attempt = 0;
    let (server, connection, session) = loop {
        attempt += 1;
        log.write("info", format!("starting: {}", mode.describe()));
        let why = match start(config, &cwd, &mode, attempt, &tell, &log) {
            Ok(started) => break started,
            Err(why) => why,
        };
        log.write(
            "error",
            format!("{} did not start: {why}", config.describe()),
        );
        if !matches!(mode, Mode::Confined(_)) {
            return report(McpState::Failed, None, Some(&why));
        }
        let reason = confined::unconfined_reason(config, &why, &refused);
        let params = json!({ "permission": confined::unconfined_scope(&config.command),
            "reason": reason, "duration": "always" });
        let granted = call(core, &caller, "perm.request", params)
            .is_ok_and(|answer| answer["granted"] == true);
        if !granted {
            report(McpState::Off, None, Some("it cannot work confined"));
            return log.write(
                "warn",
                "not started: it cannot work confined and the person did not let it run unconfined"
                    .to_owned(),
            );
        }
        mode = Mode::Unconfined;
    };
    if gone.load(Ordering::SeqCst) {
        connection.close();
        return server.stop(GRACE);
    }
    let listening = Arc::new(AtomicBool::new(true));
    forward(core, &caller, Arc::clone(&listening), tell);
    let mut routes = refresh(core, &caller, config, &session, &BTreeMap::new(), &log);
    report(McpState::Ready, u64::try_from(routes.len()).ok(), None);
    let why = loop {
        match heard.recv_timeout(Duration::from_secs(60)) {
            Ok(Heard::Invoked(data)) => invoke(core, &caller, &session, &routes, data),
            Ok(Heard::GrantChanged) if !held(core, &caller, &config.command) => {
                break "its grant was revoked";
            }
            Ok(Heard::Mcp(n, note))
                if n == attempt && note.method == "notifications/tools/list_changed" =>
            {
                routes = refresh(core, &caller, config, &session, &routes, &log);
                report(McpState::Ready, u64::try_from(routes.len()).ok(), None);
            }
            Ok(Heard::Closed(n)) if n == attempt => break "the server exited",
            Ok(Heard::Stop) | Err(RecvTimeoutError::Disconnected) => break "endue stopped it",
            Ok(_) | Err(RecvTimeoutError::Timeout) => {}
        }
    };
    listening.store(false, Ordering::SeqCst);
    for id in routes.keys() {
        let _ = call(core, &caller, "cmd.unregister", json!({ "id": id }));
    }
    connection.close();
    server.stop(GRACE);
    log.write("info", format!("stopped: {why}"));
    match why {
        "the server exited" => report(McpState::Failed, None, Some(why)),
        _ => report(McpState::Off, None, Some(why)),
    }
}

/// Start the server as `mode` says and shake hands with it.
fn start(
    config: &ServerConfig,
    cwd: &Path,
    mode: &Mode,
    attempt: u32,
    tell: &Sender<Heard>,
    log: &Logger,
) -> Result<(Server, Arc<Connection>, Arc<Session>), String> {
    let stderr = log.clone();
    let spawned = Server::spawn(config, cwd, mode.confine(), move |line| {
        stderr.write("info", line);
    });
    let (server, stdout, stdin) = spawned.map_err(|why| why.to_string())?;
    let closed = tell.clone();
    let sink = Box::new(move |note: Option<Notification>| {
        let _ = closed.send(note.map_or(Heard::Closed(attempt), |n| Heard::Mcp(attempt, n)));
    });
    let connection = Connection::start(stdout, stdin, sink).map_err(|why| why.to_string())?;
    match Session::open(Arc::clone(&connection), START_WAIT) {
        Ok(session) => Ok((server, connection, Arc::new(session))),
        Err(why) => {
            connection.close();
            server.stop(GRACE);
            Err(why.to_string())
        }
    }
}

/// Where the command line the person allowed is kept, in the server's own store.
pub(crate) const ALLOWED: &str = "allowed-setup";

/// Register the server's tools as they are now and unregister the commands of tools it dropped.
/// Answers the tool each command id runs.
fn refresh(
    core: &Core,
    caller: &str,
    config: &ServerConfig,
    session: &Session,
    before: &BTreeMap<String, String>,
    log: &Logger,
) -> BTreeMap<String, String> {
    let listed = match session.tools(LIST_WAIT) {
        Ok(tools) => tools::commands(&config.name, &tools),
        Err(why) => {
            log.write("error", format!("cannot list its tools: {why}"));
            return before.clone();
        }
    };
    let registered: Vec<_> = listed
        .into_iter()
        .filter(
            |command| match call(core, caller, "cmd.register", command.register.clone()) {
                Ok(_) => true,
                Err(why) => {
                    log.write(
                        "warn",
                        format!("{} is left out: {}", command.tool, why.message),
                    );
                    false
                }
            },
        )
        .collect();
    let routes = tools::by_id(&registered);
    for id in before.keys().filter(|id| !routes.contains_key(*id)) {
        let _ = call(core, caller, "cmd.unregister", json!({ "id": id }));
    }
    log.write("info", format!("{} tools registered", routes.len()));
    routes
}

/// Run one invocation as a tool call on a thread of its own, then answer it.
fn invoke(
    core: &Arc<Core>,
    caller: &str,
    session: &Arc<Session>,
    routes: &BTreeMap<String, String>,
    data: CmdInvokedData,
) {
    let Some(tool) = routes.get(&data.id).cloned() else {
        let gone = Err(format!("the server no longer has {}", data.id));
        let _ = call(
            core,
            caller,
            "cmd.answer",
            tools::answer(&data.invocation_id, gone),
        );
        return;
    };
    let (core, caller, session) = (Arc::clone(core), caller.to_owned(), Arc::clone(session));
    let _ = thread::Builder::new()
        .name("desk-mcp-call".to_owned())
        .spawn(move || {
            let args = data.args.unwrap_or_default();
            let result = session
                .call(&tool, args, CALL_WAIT)
                .map_err(|f| f.to_string());
            let answer = tools::answer(&data.invocation_id, result);
            let _ = call(&core, &caller, "cmd.answer", answer);
        });
}

/// Hand the core events for `caller` to its thread while `listening`: invocations of its commands
/// and changes to grants (which may be its own).
fn forward(core: &Core, caller: &str, listening: Arc<AtomicBool>, tell: Sender<Heard>) {
    let events = core.events().subscribe_to(|event| {
        matches!(
            event,
            BridgeEvent::CmdInvoked(_) | BridgeEvent::PermChanged(_)
        )
    });
    let prefix = format!("mcp.{}.", caller.trim_start_matches("mcp:"));
    let _ = thread::Builder::new()
        .name("desk-mcp-events".to_owned())
        .spawn(move || {
            while listening.load(Ordering::SeqCst) {
                let heard = match events.recv_timeout(Duration::from_secs(1)) {
                    Ok(BridgeEvent::CmdInvoked(event)) if event.data.id.starts_with(&prefix) => {
                        Heard::Invoked(event.data)
                    }
                    Ok(BridgeEvent::PermChanged(_)) => Heard::GrantChanged,
                    Ok(_) | Err(RecvTimeoutError::Timeout) => continue,
                    Err(RecvTimeoutError::Disconnected) => break,
                };
                if tell.send(heard).is_err() {
                    break;
                }
            }
        });
}
