//! What a page's call answers, by its command: the names the Tauri shell's commands had, each
//! allowed to the windows its capability named (`desk_web::sender::Sender::may`). `bridge_call` goes
//! to the core as the caller the window and the frame are; the rest are the shell's own.

use desk_boot::report::terminal;
use desk_bridge::BridgeRequest;
use desk_web::sender::Sender;
use desk_web::wire::Call;
use serde_json::{Value, json};

use crate::host::Desk;

/// The answer to `call` from `sender`.
pub fn answer(desk: &Desk, sender: &Sender, call: Call) -> Result<Value, String> {
    if call.cmd == "bridge_call" {
        return bridge_call(desk, sender, &call.args);
    }
    if !sender.may(&call.cmd) {
        return Err(format!("this page may not use the command {}", call.cmd));
    }
    let Desk {
        start,
        crash,
        tracing,
        mcp,
        ..
    } = desk;
    let text = |name: &str| {
        call.args
            .get(name)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    match call.cmd.as_str() {
        "desk_ready" => Ok(json!(desk_boot::ready::ready(
            &text("status"),
            tracing,
            start,
            mcp
        ))),
        // Her hearing model where the system has no recogniser (ADR 0546), on her voice's command.
        "eris_voice" if crate::hearing_model::wanted(&call.args) => desk.hearing.answer(&call.args),
        // The voice check's speaker model (ADR 0613), the line-end model (ADR 0880) and memory's
        // (ADR 0994), on the same command.
        "eris_voice" if desk.speaker.wants(&call.args) => desk.speaker.answer(&call.args),
        "eris_voice" if desk.turn.wants(&call.args) => desk.turn.answer(&call.args),
        "eris_voice" if desk.meaning.wants(&call.args) => desk.meaning.answer(&call.args),
        #[cfg(target_os = "macos")]
        "eris_voice" => desk.voice.answer(&call.args),
        "eris_cloud_voice" => crate::eris_cloud_voice::answer(&desk.core, &desk.pages, &call.args),
        "desk_start" => {
            let mut info = start.info();
            let system = crate::language::resolve(None, &crate::language::os_languages());
            info["systemLanguage"] = json!(system.code());
            Ok(info)
        }
        "desk_relaunch" => {
            // A quit of its own: the new start has nothing to say about this run.
            start.quit();
            // This desk's hold goes first, or the new one would hand its arguments here and quit.
            desk_boot::start::relaunch(|| {
                desk.instance
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .take();
            });
            Ok(Value::Null)
        }
        "desk_trace" => {
            let origin = call
                .args
                .get("origin")
                .and_then(Value::as_f64)
                .unwrap_or_default();
            let phases: Vec<desk_trace::RuntimePhase> =
                serde_json::from_value(call.args.get("phases").cloned().unwrap_or(Value::Null))
                    .map_err(|why| format!("not start-up phases: {why}"))?;
            tracing.runtime(origin, &phases);
            Ok(Value::Null)
        }
        // Main-window delivery only: OS-supplied paths, never a file opened or read.
        "take_open_files" => Ok(json!(desk.opened.take())),
        // The name the desk gives a file, so one file is one buffer (#162); nothing is read.
        "real_path" => Ok(json!(crate::real_path::real_path(
            &text("path"),
            &crate::paths::home_dir()
        ))),
        // The page's answer to a quit the person asked for (`quit.rs`, #163).
        "desk_quit" => {
            let answer = crate::quit::Answer::parse(&text("answer"))
                .ok_or_else(|| "desk_quit answers asking, quit or stay".to_owned())?;
            desk.pump
                .run(move |shell, event_loop| crate::quit::answered(shell, event_loop, answer));
            Ok(Value::Null)
        }
        // What `desk.login.start` is, from the page that reads it (`login.rs`, #237).
        "desk_login" => crate::login::answer(&call.args),
        // A notice the page sends to the OS's notifications (`system_notices.rs`, #306).
        "desk_notice_post" => crate::system_notices::answer(desk, &call.args),
        "desk_crash" => Ok(json!(crash.record(&text("message"), &text("stack")))),
        "take_last_crash" => Ok(crash.take_last().unwrap_or(Value::Null)),
        // Whether crash reports go to endue, and the crash card's answer (ADR 0826).
        "crash_upload" => crash.upload(call.args.get("on").and_then(Value::as_bool)),
        // The endue command this package carries, on PATH, when the person asks (ADR 0446).
        "cli_install" => crate::cli_install::answer(),
        "app:dialog|open" => crate::dialog::open(desk, &call.args),
        cmd if cmd.starts_with("palette_") => {
            let cmd = cmd.to_owned();
            desk.pump
                .run(move |shell, _| crate::palette::command(shell, &cmd));
            Ok(Value::Null)
        }
        // The desk's window commands on a window out of the canvas, in its OS window (ADR 0294).
        "app_window" => crate::app_windows::control(desk, &call.args),
        // Eris's HUD over other apps: what it shows, and its page's own commands (ADR 0604).
        "eris_hud" => crate::eris_hud::answer(desk, &call.args),
        cmd if cmd.starts_with("hud_") => crate::eris_hud::command(desk, cmd, &call.args),
        // Her threads that leave the desk, drawn on over other apps (ADR 0790).
        "eris_threads" => crate::eris_overlay::outside::answer(desk, &call.args),
        // The windows out of the canvas, for checks in development builds (#235).
        "compositor_window" if cfg!(debug_assertions) && call.args.get("app").is_some() => {
            crate::app_windows::check(desk, &call.args)
        }
        cmd if cmd.starts_with("compositor_") => {
            crate::compositor_window::commands::answer(desk, cmd, &call.args)
        }
        other => Err(format!("the CEF shell has no command {other}")),
    }
}

/// A bridge call, for the runtime itself or an app it hosts, or the palette. This names
/// the caller whose permissions the core checks.
fn bridge_call(desk: &Desk, sender: &Sender, args: &Value) -> Result<Value, String> {
    let named = args.get("caller").and_then(Value::as_str);
    let caller = sender
        .caller(named)
        .ok_or("this page may not use the bridge")?;
    let raw = args.get("request").cloned().unwrap_or(Value::Null);
    let method = raw
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let request: BridgeRequest =
        serde_json::from_value(raw).map_err(|why| format!("not a bridge request: {why}"))?;
    if cfg!(debug_assertions) && caller != desk_web::sender::RUNTIME {
        // What apps call is not for the log (ADR 0431).
        terminal(format_args!("bridge: {caller} {method}"));
    }
    let response = desk.core.handle(&caller, request);
    serde_json::to_value(response).map_err(|why| why.to_string())
}
