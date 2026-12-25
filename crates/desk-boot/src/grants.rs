//! What the web runtime (caller `desk`) may do from the start, whichever shell hosts it.

use std::path::Path;

use desk_bridge::{
    AccountManagePermission, AgentsManagePermission, AppManagePermission, AudioCapturePermission,
    BrainAskPermission, BrainConversePermission, CmdInvokePermission, ComputerSeePermission,
    ConnectorManagePermission, DataReadPermission, FsReadPermission, FsWritePermission, ItemKind,
    MemoryReadPermission, MemoryWritePermission, PermManagePermission, Permission,
    SearchReadPermission, SearchSystemPermission, ShellOpenPermission, ShellScheme,
    StudioManagePermission, SystemReadPermission, ThemeManagePermission, UiSurfacePermission,
    UpdateManagePermission, ViewManagePermission,
};
use desk_core::Core;

/// The caller id of the web runtime itself. Apps call under their own ids.
pub const RUNTIME_CALLER: &str = "desk";
/// The system's settings on macOS, the one app the runtime may read (ADR 0815).
pub const SYSTEM_SETTINGS: &str = "com.apple.systempreferences";

/// Grant the runtime what it needs, `data` being the app's data folder and `home` the person's.
pub fn grant_runtime(core: &Core, data: &Path, home: &Path) {
    // The runtime mounts apps, so it may list and toggle them.
    core.grant(
        RUNTIME_CALLER,
        Permission::AppManage(AppManagePermission {
            permission: Default::default(),
        }),
    );
    // Keys run commands for the person, whoever provides them (ADR 0017).
    core.grant(
        RUNTIME_CALLER,
        Permission::CmdInvoke(CmdInvokePermission {
            permission: Default::default(),
            ids: vec!["*".to_owned()],
        }),
    );
    // desk.describe names who may run a command and describes grants (ADR 0075): it lists them, and
    // shows them only to callers that may list them too.
    core.grant(
        RUNTIME_CALLER,
        Permission::PermManage(PermManagePermission {
            permission: Default::default(),
        }),
    );
    // The shell talks to the brain and reads its agent directory as the runtime.
    core.grant(
        RUNTIME_CALLER,
        Permission::BrainConverse(BrainConversePermission {
            permission: Default::default(),
        }),
    );
    // The theme studio asks the brain for themes, each ask in a session of its own (ADR 0059).
    core.grant(
        RUNTIME_CALLER,
        Permission::BrainAsk(BrainAskPermission {
            permission: Default::default(),
        }),
    );
    // The desk's own screens read and keep Eris's memory for the person (ADR 0095).
    core.grant(
        RUNTIME_CALLER,
        Permission::MemoryRead(MemoryReadPermission {
            permission: Default::default(),
        }),
    );
    core.grant(
        RUNTIME_CALLER,
        Permission::MemoryWrite(MemoryWritePermission {
            permission: Default::default(),
        }),
    );
    core.grant(
        RUNTIME_CALLER,
        Permission::DataRead(DataReadPermission {
            permission: Default::default(),
            kinds: Some(vec![ItemKind::Run]),
            sources: None,
        }),
    );
    // The runtime connects the person's connectors and keeps their views (ADR 0036).
    core.grant(
        RUNTIME_CALLER,
        Permission::ConnectorManage(ConnectorManagePermission {
            permission: Default::default(),
        }),
    );
    core.grant(
        RUNTIME_CALLER,
        Permission::ViewManage(ViewManagePermission {
            permission: Default::default(),
        }),
    );
    // The person's files in the desk folder (ADR 0079): the runtime reads and watches the folder,
    // and writes only the saved profiles, keys.yaml, the snapshots a sweep takes and the drafts of
    // what the person promised in a call.
    core.grant(
        RUNTIME_CALLER,
        Permission::FsRead(FsReadPermission {
            permission: Default::default(),
            paths: vec!["~/.desk/**".to_owned()],
        }),
    );
    core.grant(
        RUNTIME_CALLER,
        Permission::FsWrite(FsWritePermission {
            permission: Default::default(),
            paths: vec![
                "~/.desk/profiles/**".to_owned(),
                "~/.desk/keys.yaml".to_owned(),
                // A sweep's snapshots (ADR 0296).
                "~/.desk/snapshots/**".to_owned(),
                // What Eris prepares during a call, before the person says to send it (ADR 0951).
                "~/.desk/drafts/**".to_owned(),
            ],
        }),
    );
    // The desk's own microphone (ADR 0827): the runtime captures only for the person's own act (a
    // press or a long press of her orb, dictation, learning and checking their voice), the chrome
    // shows the microphone while it is on (ADR 0245), and the system's own prompt asks once; endue
    // asks nothing before it. Her name, heard while nobody pressed anything, still asks
    // (`wakeWord`, ADR 0503).
    core.grant(
        RUNTIME_CALLER,
        Permission::AudioCapture(AudioCapturePermission {
            permission: Default::default(),
            wake_word: None,
        }),
    );
    // Her walk through the permissions finds the desk's row in the system's settings and rings it
    // (ADR 0815): reading that app's interface only, never another's.
    core.grant(
        RUNTIME_CALLER,
        Permission::ComputerSee(ComputerSeePermission {
            permission: Default::default(),
            apps: Some(vec![SYSTEM_SETTINGS.to_owned()]),
        }),
    );
    // The runtime shows the update and restarts into it when the person asks (ADR 0054).
    core.grant(
        RUNTIME_CALLER,
        Permission::UpdateManage(UpdateManagePermission {
            permission: Default::default(),
        }),
    );
    // The runtime signs the desk in to endue ID and out again (ADR 0089).
    core.grant(
        RUNTIME_CALLER,
        Permission::AccountManage(AccountManagePermission {
            permission: Default::default(),
        }),
    );
    // The shell lists the agent programs on this computer, imports their sessions and asks them for
    // work (ADR 0110).
    core.grant(
        RUNTIME_CALLER,
        Permission::AgentsManage(AgentsManagePermission {
            permission: Default::default(),
        }),
    );
    // Signed in, the agent bar lists the person's endue agents and spaces, and their windows read what
    // Studio shows of each (ADR 0129). The token stays in the core. "Open in endue.ai" opens https
    // links; the shell builds them only on endue.ai.
    core.grant(
        RUNTIME_CALLER,
        Permission::StudioManage(StudioManagePermission {
            permission: Default::default(),
        }),
    );
    core.grant(
        RUNTIME_CALLER,
        Permission::ShellOpen(ShellOpenPermission {
            permission: Default::default(),
            schemes: Some(vec![ShellScheme::Https]),
            paths: None,
        }),
    );
    // The person's themes (ADR 0058): the theme studio saves, imports, exports and removes them as
    // the runtime. `desk theme` does the same as the CLI, through desk_ipc::grants().
    core.grant(
        RUNTIME_CALLER,
        Permission::ThemeManage(ThemeManagePermission {
            permission: Default::default(),
        }),
    );
    // The talk line finds what the apps published and what this computer's index holds as the
    // person types, and opens the one they choose (ADR 0732): names and paths, never contents.
    core.grant(
        RUNTIME_CALLER,
        Permission::SearchRead(SearchReadPermission {
            permission: Default::default(),
        }),
    );
    core.grant(
        RUNTIME_CALLER,
        Permission::SearchSystem(SearchSystemPermission {
            permission: Default::default(),
        }),
    );
    // The right rail's tiles and Eris's feed read the computer's sound, power and radios
    // themselves (system.state), so a look never wakes the System app and opens its window (ADR
    // 0782). Reading only: a change still goes through the System app's commands.
    core.grant(
        RUNTIME_CALLER,
        Permission::SystemRead(SystemReadPermission {
            permission: Default::default(),
        }),
    );
    // Eris and the desk's own checks see any window's last frame (ui.surface.snapshot, ADR 0161).
    core.grant(
        RUNTIME_CALLER,
        Permission::UiSurface(UiSurfacePermission {
            permission: Default::default(),
        }),
    );
    // "Show in file manager" on a state file kept broken: the data folder and the views only.
    let views = home.join(".desk").join("views");
    let paths = [data, views.as_path()]
        .map(|dir| format!("{}/**", dir.display().to_string().replace('\\', "/")));
    core.grant(
        RUNTIME_CALLER,
        Permission::ShellOpen(ShellOpenPermission {
            permission: Default::default(),
            schemes: None,
            paths: Some(paths.to_vec()),
        }),
    );
}
