//! A connected server's work for the desk: its tools registered as commands, each invocation run as
//! a tool call, and the core's events for it handed to its thread.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

use desk_bridge::{BridgeEvent, CmdInvokedData, McpTool};
use desk_core::Core;
use serde_json::json;

use crate::calls::{Logger, call};
use crate::host::Heard;
use crate::process::ServerConfig;
use crate::session::Session;
use crate::tools;

/// How long listing its tools may take.
const LIST_WAIT: Duration = Duration::from_secs(30);
/// How long one tool call may take, as long as a command run from a brain's tool call waits.
const CALL_WAIT: Duration = Duration::from_secs(300);

/// Register the server's tools as they are now and unregister the commands of tools it dropped.
/// Answers the tool each command id runs.
pub(crate) fn refresh(
    core: &Core,
    caller: &str,
    config: &ServerConfig,
    session: &Session,
    before: &BTreeMap<String, String>,
    log: &Logger,
) -> BTreeMap<String, String> {
    let listed = match session.tools(LIST_WAIT) {
        Ok(tools) => tools,
        Err(why) => {
            log.write("error", format!("cannot list its tools: {why}"));
            return before.clone();
        }
    };
    // Settings shows every tool listed; only those the person left on become commands (ADR 0563).
    let inventory = listed.iter().map(|tool| McpTool {
        name: tool.name.clone(),
        title: tool.title.clone(),
        description: tool.description.clone(),
        read_only: tool.read_only,
        enabled: true,
    });
    core.mcp_inventory(&config.name, inventory.collect());
    let registered: Vec<_> = tools::commands(&config.name, &listed)
        .into_iter()
        .filter(|command| !config.tools_off.contains(&command.tool))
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
pub(crate) fn invoke(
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
pub(crate) fn forward(core: &Core, caller: &str, listening: Arc<AtomicBool>, tell: Sender<Heard>) {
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
