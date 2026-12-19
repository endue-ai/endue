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

use desk_bridge::{CmdInvokedData, McpState};
use desk_core::{Core, Init, mcp_caller, mcp_loopback};
use serde_json::json;

use crate::calls::{Logger, call};
use crate::confined::{self, Mode};
use crate::grants::{ask, forget, held};
use crate::http::Link;
use crate::process::{Secret, Server, ServerConfig};
use crate::rpc::{Connection, Notification};
use crate::serve::{forward, invoke, refresh};
use crate::session::Session;

/// How long a server may take to start and shake hands (`npx` may download it first).
const START_WAIT: Duration = Duration::from_secs(120);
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
        url: None,
        tools_off: Vec::new(),
        secrets: Vec::new(),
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
        // The supervisor retires the old thread before joining it. Its final
        // Off would otherwise look like a decision on the replacement command.
        if !gone.load(Ordering::SeqCst) {
            core.mcp_report(&config.name, state, tools, why.map(str::to_owned));
        }
    };
    let log = Logger::new(core, &caller);
    // The person allowed one command line on this computer: another one (init.yaml edited, or
    // synced from elsewhere) is asked about again, whatever the grant says of the program.
    let mut setup = json!({ "command": config.command, "args": config.args, "env": config.env });
    if let Some(url) = &config.url {
        setup["url"] = json!(url);
    }
    if !config.secrets.is_empty() {
        let names: Vec<&str> = config
            .secrets
            .iter()
            .map(|(name, _)| name.as_str())
            .collect();
        setup["secrets"] = json!(names);
    }
    let allowed = call(core, &caller, "store.get", json!({ "key": ALLOWED }))
        .is_ok_and(|answer| answer["value"] == setup);
    if !allowed {
        forget(core, &caller, config);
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
                "not started: the person did not allow {}",
                config.describe()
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
    // Its secrets come from the keychain just now, and live only in this thread (ADR 0564).
    let config = &match with_secrets(core, config) {
        Ok(config) => config,
        Err(why) => {
            log.write("error", format!("not started: {why}"));
            return report(McpState::Failed, None, Some(&why));
        }
    };
    let opened = match &config.url {
        Some(url) => web(config, url, &tell, &log),
        None => stdio(core, &caller, config, &cwd, &tell, &log),
    };
    let (server, connection, session, attempt) = match opened {
        Ok(opened) => opened,
        Err((state, why)) => return report(state, None, Some(&why)),
    };
    if gone.load(Ordering::SeqCst) {
        connection.close();
        return server.stop(GRACE);
    }
    let listening = Arc::new(AtomicBool::new(true));
    forward(core, &caller, Arc::clone(&listening), tell);
    let mut routes = refresh(core, &caller, config, &session, &BTreeMap::new(), &log);
    report(McpState::Ready, u64::try_from(routes.len()).ok(), None);
    let reader = crate::reads::Reader {
        server: config.name.clone(),
        session: Arc::clone(&session),
    };
    core.mcp_attach_reader(&config.name, Arc::new(reader));
    let why = loop {
        match heard.recv_timeout(Duration::from_secs(60)) {
            Ok(Heard::Invoked(data)) => invoke(core, &caller, &session, &routes, data),
            Ok(Heard::GrantChanged) if !held(core, &caller, config) => {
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
    core.mcp_detach_reader(&config.name);
    for id in routes.keys() {
        let _ = call(core, &caller, "cmd.unregister", json!({ "id": id }));
    }
    connection.close();
    server.stop(GRACE);
    log.write("info", format!("stopped: {why}"));
    match why {
        "the server exited" if config.url.is_some() => {
            report(
                McpState::Failed,
                None,
                Some("the service stopped answering"),
            );
        }
        "the server exited" => report(McpState::Failed, None, Some(why)),
        _ => report(McpState::Off, None, Some(why)),
    }
}

/// `config` with its secrets' values read from the keychain; the reason when one cannot be.
fn with_secrets(core: &Core, config: &ServerConfig) -> Result<ServerConfig, String> {
    let mut config = config.clone();
    for (name, value) in &mut config.secrets {
        *value = Some(Secret(core.mcp_secret(&config.name, name)?));
    }
    Ok(config)
}

/// What a connected server is: a program the desk started, or a local web service's session.
enum Running {
    Process(Server),
    Web(Arc<Link>),
}

impl Running {
    fn stop(&self, grace: Duration) {
        match self {
            Self::Process(server) => server.stop(grace),
            Self::Web(link) => link.close(),
        }
    }
}

type Opened = (Running, Arc<Connection>, Arc<Session>, u32);
type NotOpened = (McpState, String);

/// Start the program, confined where it can be, and shake hands with it.
fn stdio(
    core: &Arc<Core>,
    caller: &str,
    config: &ServerConfig,
    cwd: &Path,
    tell: &Sender<Heard>,
    log: &Logger,
) -> Result<Opened, NotOpened> {
    let refusals = log.clone();
    let Some((mut mode, refused)) = confined::mode(core, caller, config, move |line| {
        refusals.write("warn", line);
    }) else {
        log.write("warn", format!("not started: {}", confined::NOT_HERE));
        return Err((McpState::Off, confined::NOT_HERE.to_owned()));
    };
    let mut attempt = 0;
    let (server, connection, session) = loop {
        attempt += 1;
        log.write("info", format!("starting: {}", mode.describe()));
        let why = match start(config, cwd, &mode, attempt, tell, log) {
            Ok(started) => break started,
            Err(why) => why,
        };
        log.write(
            "error",
            format!("{} did not start: {why}", config.describe()),
        );
        if !matches!(mode, Mode::Confined(_)) {
            return Err((McpState::Failed, why));
        }
        let reason = confined::unconfined_reason(config, &why, &refused);
        if !confined::ask_unconfined(core, caller, config, &reason) {
            log.write(
                "warn",
                "not started: it cannot work confined and the person did not let it run unconfined"
                    .to_owned(),
            );
            return Err((McpState::Off, "it cannot work confined".to_owned()));
        }
        mode = Mode::Unconfined;
    };
    Ok((Running::Process(server), connection, session, attempt))
}

/// Connect to the local web service and shake hands with it.
fn web(
    config: &ServerConfig,
    url: &str,
    tell: &Sender<Heard>,
    log: &Logger,
) -> Result<Opened, NotOpened> {
    let Some(local) = mcp_loopback(url) else {
        return Err((McpState::Failed, format!("{url} is not on this computer")));
    };
    log.write("info", format!("connecting: {}", config.describe()));
    let closed = tell.clone();
    let sink = Box::new(move |note: Option<Notification>| {
        let _ = closed.send(note.map_or(Heard::Closed(1), |n| Heard::Mcp(1, n)));
    });
    let failed = |why: String| {
        log.write(
            "error",
            format!("{} did not answer: {why}", config.describe()),
        );
        (McpState::Failed, why)
    };
    let headers = config.secrets.iter().filter_map(|(name, value)| {
        value
            .as_ref()
            .map(|Secret(value)| (name.clone(), value.clone()))
    });
    let (link, connection) = Link::connect(&local.connect, headers.collect(), sink)
        .map_err(|e| failed(e.to_string()))?;
    match Session::open(Arc::clone(&connection), START_WAIT) {
        Ok(session) => Ok((Running::Web(link), connection, Arc::new(session), 1)),
        Err(why) => {
            connection.close();
            link.close();
            Err(failed(why.to_string()))
        }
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
