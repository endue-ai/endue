//! The desk's start, apart from any shell: the core with its files, the start record, the brains,
//! the runtime's grants, the apps, watchers, connectors and views, the desk socket and the MCP
//! servers. A shell calls [`boot`] once, then forwards [`Booted::events`] to its runtime and answers
//! the runtime's own commands with the rest of [`Booted`].

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_call::Calls;
use desk_core::account::{Account, AccountOptions, NetIdClient};
use desk_core::{
    AppWatcher, Core, Delivery, LocalAgents, LocalAgentsOptions, MockRemote, Roots, SyncError,
    SyncOutcome, ThemeWatcher, ViewWatcher, studio_tokens,
};
use desk_friends::Friends;
use desk_messenger::Messenger;
use desk_phone::Phone;
use desk_trace::Origin;

use crate::crash::{self, Crash};
use crate::market::{install_apps, tell_held, with_markets};
use crate::mcp::McpServers;
use crate::report::{Channel, reports, terminal};
use crate::socket::{self, Serving};
use crate::start::{self, Start};
use crate::trace::Tracing;
use crate::{afar, brains, core_files, grants, secrets};

/// Where init.yaml lives under home unless `DESK_INIT` names another file, like `~/.emacs.d/init.el`.
pub const INIT_FILE: &str = ".desk/init.yaml";

/// How often the connector scheduler looks for due syncs.
const CONNECTOR_TICK: Duration = Duration::from_secs(1);
/// How often the desk reads the room (ADR 0630).
const ATTENTION_TICK: Duration = Duration::from_secs(1);
/// How often the window in front is looked at for what was on screen; read only when due (ADR 0852).
const SEEN_TICK: Duration = Duration::from_secs(2);

/// What a shell attaches to the core once tools are routed (computer use drives its windows).
pub type Attach = Box<dyn FnOnce(&Arc<Core>)>;

/// What a shell hands the boot.
pub struct BootInput {
    /// The app's data folder (`ai.endue.desktop` under the OS's per-user data folder).
    pub data: PathBuf,
    /// The person's home folder.
    pub home: PathBuf,
    /// This build's version, for crash reports and what Eris knows of it (ADR 0795).
    pub version: String,
    /// Process start, for the start-up trace (`DESK_TRACE=1`).
    pub origin: Origin,
    /// The updater this build installs with, when it updates itself (ADR 0054).
    pub updater: Option<desk_update::Updater>,
    /// What the shell attaches once tools are routed and before the account starts (computer use).
    pub attach: Option<Attach>,
    /// Folders whose apps install as built in (`DESK_APP_DIRS`).
    pub app_dirs: Vec<PathBuf>,
    /// App folders to install for development (`DESK_DEV_APPS`).
    pub dev_apps: Vec<PathBuf>,
}

/// The started desk, for the shell to keep and answer from.
pub struct Booted {
    pub core: Arc<Core>,
    pub start: Start,
    pub crash: Crash,
    pub tracing: Tracing,
    pub mcp: McpServers,
    /// Core events with the callers they are for: the shell forwards each to its runtime.
    pub events: std::sync::mpsc::Receiver<Delivery>,
    /// The watchers and the socket, alive while this is.
    pub keep: Keep,
}

/// What must live as long as the desk runs.
pub struct Keep {
    _watchers: Mutex<(
        Option<AppWatcher>,
        Option<ViewWatcher>,
        Option<ThemeWatcher>,
    )>,
    _socket: Serving,
    _phone: Arc<Phone>,
    _messenger: Arc<Messenger>,
    _friends: Arc<Friends>,
    _calls: Arc<Calls>,
}

/// Start the desk.
pub fn boot(input: BootInput) -> Booted {
    let BootInput {
        data,
        home,
        version,
        origin,
        updater,
        attach,
        app_dirs,
        dev_apps,
    } = input;
    // A panic from here on leaves a redacted report in <data>/crashes (#322).
    let crash = crash::install(&version, &data, Some(&home));
    let tracing = Tracing::from_env(origin, &data);
    tracing.phase("shell start", origin.instant());
    let started = Instant::now();
    own_folders(&[&data, &home.join(".desk")]);
    let init = dev_var(desk_env::DESK_INIT)
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(INIT_FILE));
    // endue does not serve sync yet: until it does, a stand-in keeps endue's copy of init.yaml in the
    // data folder.
    let remote = MockRemote::with_file(data.join("sync-mock.json"));
    // apps.lock: the app set, rewritten on every install and turn on or off (ADR 0079).
    let lock = home.join(".desk").join("apps.lock");
    // The desk socket grants, answers prompts and approves for the person only when whoever started
    // the desk asks it to (`e2e/perf` does): every program the person runs can open the socket.
    let socket_answers = desk_env::DESK_SOCKET_ANSWERS.get() == Some("1");
    let core = Core::new(Roots { home: home.clone() })
        .with_init_file(init)
        .with_lock_file(lock)
        .with_sync(Arc::new(remote), Some(data.join("sync.json")))
        .with_socket_answers(socket_answers)
        // Grants, secrets, stores, the market folder and init.yaml are the desk's own: no app or
        // agent reaches them through fs.*, whatever folder it holds (ADR 0437).
        .with_private_dirs(vec![data.to_path_buf(), home.join(".desk")]);
    // Everything that outlives a quit: grants, settings, the log and the rest (#351).
    let core = core_files::open(core, &data);
    // Safe mode, asked for or after two starts that never got ready, holds apps off as they
    // install (ADR 0061).
    let (mut core, last) = start::begin(&data, core, &crash);
    if let Some(problem) = core.init_problem() {
        let said = format!("init.yaml is not in force ({problem}); using the defaults");
        Channel::Boot.warn(said).say();
    }
    // The item index (ADR 0033): without it data.* answers io_error and syncs fail. An index that
    // cannot be opened is kept as index.sqlite.broken and opened fresh.
    core = core.with_index_file(data.join("index.sqlite"));
    if let Some(why) = core.index_problem() {
        let said = format!("no item index ({why}); data.* is unavailable");
        Channel::Boot.error(said).say();
    }
    // The OS calendar makes the built-in connectors desk.calendar and desk.reminders. It is macOS
    // only for now; elsewhere there is none, and nothing asks the OS until connect.
    if let Ok(calendar) = desk_sys::calendar::os() {
        core = core.with_calendar(Arc::from(calendar));
    }
    // The OS contacts make the built-in connector desk.contacts (ADR 0482), the same way.
    if let Ok(contacts) = desk_sys::contacts::os() {
        core = core.with_contacts(Arc::from(contacts));
    }
    // The microphones audio.capture.* reads (ADR 0245): cpal, with AVFoundation's grant on macOS.
    // Nothing opens a device or asks the OS until a capture starts.
    if let Ok(input) = desk_sys::audio::os() {
        core = core.with_audio(Arc::from(input));
    }
    // One app's sound for live subtitles (ADR 0850): a Core Audio tap on macOS 14.2 and later.
    // Nothing is tapped, and macOS asks nothing, until the runtime starts subtitles.
    if let Some(sound) = desk_sys::audio::app::os() {
        core = core.with_app_sound(Arc::from(sound));
    }
    // Her voice through the default output (audio.play, ADR 0610), so an echo capture can take it
    // out of the microphone. The output opens only while a line of hers plays.
    core = core.with_voice_out(Arc::from(desk_sys::audio::output()));
    // What turns a capture into words (ADR 0406): the OS's on-device recognition on macOS, none
    // elsewhere yet. Nothing asks the OS until a capture with `transcribe` starts.
    if let Some(speech) = desk_sys::speech::os() {
        core = core.with_speech(Arc::from(speech));
    }
    // Whose voice a line is (ADR 0613): the speaker model the person said yes to in Settings, read
    // from the data folder at the point of use. Nothing loads until a voice is learned or checked.
    core = core.with_speaker(Arc::new(desk_speaker::Installed::here()));
    // When the person's line has ended (ADR 0880): the line-end model the person said yes to in
    // Settings, checked against its pinned hash and loaded at the first line it hears.
    core = core.with_turn(Arc::new(desk_turn::Installed::here()));
    // What she remembers is found by what it means too (ADR 0994), with the model the desk took on
    // its own unless the person said no. It loads once she remembers more than a turn carries.
    core = core.with_meaning(Arc::new(desk_meaning::Installed::here()));
    // The camera's hands for hand gestures (ADR 0510): Vision on macOS, none elsewhere yet. Nothing
    // opens the camera or asks the OS until the runtime starts tracking.
    if let Some(tracker) = desk_sys::hands::os() {
        core = core.with_hands(Arc::from(tracker));
    }
    // The desk's own scripts for macOS apps (ADR 0765): none elsewhere. Nothing runs, and macOS
    // is not asked, until a call.
    if let Some(scripting) = desk_sys::scripting::os() {
        core = core.with_scripting(Arc::from(scripting));
    }
    // The person's macOS Shortcuts as commands (ADR 0640): none elsewhere, where the list says
    // so. Nothing runs until a call.
    if let Some(shortcuts) = desk_sys::shortcuts::os() {
        core = core.with_shortcuts(Arc::from(shortcuts));
    }
    // The computer itself for system.* and spoken commands (ADR 0465): macOS's own tools, and
    // `unsupported` elsewhere. Nothing runs until a call.
    core = core.with_system(desk_sys::system::os());
    // What Eris knows of this build (ADR 0795): its version and commit.
    core = core.with_build(&version, crash::commit());
    core = core.with_volumes(desk_sys::volumes::os());
    // What the computer tells of the person for reading the room (ADR 0630): flags and timers only.
    core = core.with_attention(desk_sys::attention::os());
    // The clipboard for clipboard.* (ADR 0480): NSPasteboard and user32; none on Linux yet (ED-28).
    if let Ok(clipboard) = desk_sys::clipboard::os() {
        core = core.with_clipboard(clipboard);
    }
    // Before apps install, so a setup pulled from another desk applies from this start.
    sync_init(&core);
    // Themes, the market folder, the app market and a packaged desk's official apps (ADR 0861).
    core = with_markets(core, &data, updater.as_ref());
    // The person's endue ID (ADR 0089, 0111) at auth.endue.ai, through platform.endue.ai unless
    // DESK_ENDUE_PLATFORM_URL / DESK_ENDUE_AUTH_URL say otherwise.
    let mut account = AccountOptions::from_env();
    account.file = Some(data.join("account.json"));
    // Its tokens in the OS keychain (ADR 0239), or in keychain.json for a build macOS would ask the
    // password of after every rebuild (ADR 0730, 0928); without either, the private file as before.
    let keychain = secrets::keychain(&data);
    account.keychain = keychain.clone();
    // The desk's own key for the account's connectors, in the same keychain alone (ADR 0407).
    core = core.with_account_connectors(keychain.clone());
    // Database passwords an app keeps for db.open, in the same keychain (ADR 0311).
    // Local MCP servers' secrets, in the same keychain (ADR 0564).
    core = core.with_mcp_keychain(keychain.clone());
    // The keys of the connections the person adds as Eris's brains, in the same keychain (ADR 0712).
    let brain_keychain = keychain.clone();
    // The tokens of the person's messenger bot (ADR 0960) and of the relay their friends' Erises write
    // over (ADR 0963), in the same keychain.
    let afar_keychain = keychain.clone();
    core = core.with_db_passwords(keychain, Some(data.join("db-passwords.json")));
    // The SSH host keys an app's tunnels trust, by host and port (ADR 0359).
    core = core.with_db_ssh_hosts(Some(data.join("db-ssh-hosts.json")));
    let account = Account::open(account, NetIdClient);
    let session = studio_tokens(&account);
    core = core.with_account(account.clone());
    // The agent programs on this computer (ADR 0110): Claude Code and Codex, their sessions read
    // from their own folders, imported ones kept in <data>/agents.
    let agents = LocalAgentsOptions::new(&home, Some(data.join("agents")));
    core = core.with_local_agents(LocalAgents::new(agents));
    // Their sessions as items of the built-in connector desk.agent-sessions, for the knowledge base
    // (ADR 0403); nothing is read until the person connects it.
    core = core.with_agent_sessions(data.join("agent-sessions.json"));
    // Eris's brain is the one the runtime's setting chooses, endue AI by default, and the local brain
    // stands in while a remote one cannot be reached (ADR 0094).
    core = core.with_brains(brains::brains(&data, &home, account, brain_keychain));
    if let Some(updater) = &updater {
        core = core.with_updater(updater.clone());
    }
    let core = Arc::new(core);
    // A downloaded build carries the official apps the desk holds (ADR 0864).
    tell_held(&core, updater.as_ref());
    // What was said until now waited for its log.
    reports().connect(&core);
    // Tool calls run as the agent that asks (ADR 0072, 0089).
    core.route_tools();
    // A key a turn-off or sign-out could not revoke is revoked now (ADR 0407).
    let settling = Arc::clone(&core);
    std::thread::spawn(move || settling.settle_account_connectors());
    if let Some(attach) = attach {
        attach(&core);
    }
    core.start_account();
    grants::grant_runtime(&core, &data, &home);
    tracing.phase("core init", started);

    let started = Instant::now();
    core.install_at_start(|core| install_apps(core, &app_dirs, &dev_apps));
    // Hot reload leaves user themes to the themes watch, so each change is announced once.
    let apps = core.watch_apps().ok();
    let themes = core
        .watch_themes()
        .map_err(|why| {
            let said = format!("the themes folder is not watched ({why})");
            Channel::Boot.warn(said).say();
        })
        .ok();
    tracing.phase("app registry", started);

    let started = Instant::now();
    core.start_connectors();
    // agents.usage tells who listens when the count moves (#863); it counts nothing yet.
    core.start_local_agents();
    core.start_connector_scheduler(CONNECTOR_TICK);
    // Reading the room every second; the runtime hears each change (ADR 0630).
    core.start_attention(ATTENTION_TICK);
    // What was on screen, while the person keeps it on (ADR 0852); past the week deleted hourly.
    core.start_seen(SEEN_TICK);
    core.keep_broken_views();
    let start = Start::new(&core, &data, last);
    // A report names the apps that are on, now and whenever one turns on or off; the reports the
    // person allowed to go to endue are sent (ADR 0826).
    crash::follow(&core, &crash);
    let views = core.watch_views().ok();
    for problem in core.view_problems() {
        let said = Channel::Boot.warn(format!("a view is left out ({problem})"));
        said.about("problem", &problem).say();
    }
    // Setting values that fail their declarations (ADR 0080): the core logs each one and sends it to
    // the runtime, which tells the person. Its log has them, so only the terminal and the e2e log
    // name them here.
    for problem in core.settings_problems() {
        terminal(format_args!("endue: {problem}"));
    }
    tracing.phase("connectors and views", started);
    // Subscribing also tells the core a router listens: without one it never sends a prompt and the
    // Prompter decides alone.
    let events = core.events().subscribe_addressed();
    // The desk CLI reaches the core over a same-user socket as `cli`, and hears the core events for
    // it, for its own calls and for nobody in particular (ADR 0030, ADR 0262).
    let socket = socket::serve(&core);
    // The page a paired phone opens on the local network; it listens only once switched on
    // (ADR 0645).
    let phone = afar::phone(&core, &data);
    // The person's chat with Eris in their messenger; nothing is read until they connect a bot
    // (ADR 0960).
    let messenger = afar::messenger(&core, afar_keychain.clone(), &data);
    // Their friends' Erises; nothing is read until they turn it on (ADR 0963).
    let friends = afar::friends(&core, session, afar_keychain, &data);
    // The telephone calls she makes for the person, each asked about first (ADR 0966).
    let calls = afar::calls(&core);
    // MCP servers from init.yaml attach once the runtime is ready (ADR 0098).
    let mcp = McpServers::new(&core, home);
    Booted {
        core,
        start,
        crash,
        tracing,
        mcp,
        events,
        keep: Keep {
            _watchers: Mutex::new((apps, views, themes)),
            _socket: socket,
            _phone: phone,
            _messenger: messenger,
            _friends: friends,
            _calls: calls,
        },
    }
}

fn sync_init(core: &Core) {
    match core.sync_init() {
        Ok(SyncOutcome::Conflict { revision }) => {
            let copy = core.init_remote_copy().unwrap_or_default();
            let said = format!(
                "init.yaml changed here and on endue (revision {revision}); endue's copy is in {}",
                copy.display()
            );
            Channel::Boot.warn(said).say();
        }
        Ok(outcome) => {
            let said = Channel::Boot.info(format!("init.yaml sync: {outcome:?}"));
            said.say();
        }
        Err(SyncError::Off) => {}
        Err(why) => {
            let said = Channel::Boot.warn(format!("init.yaml not synced ({why})"));
            said.say();
        }
    }
}

/// Folders from a PATH-style environment variable (`:` on Unix, `;` on Windows).
pub fn env_paths(var: desk_env::Path) -> Vec<PathBuf> {
    dev_var(var)
        .map(|value| std::env::split_paths(&value).collect())
        .unwrap_or_default()
}

/// A development variable (`DESK_INIT`, `DESK_APP_DIRS`, `DESK_DEV_APPS`): read in a
/// development build, never in a release, where whoever starts the desk could otherwise load
/// apps or settings from anywhere.
pub fn dev_var(var: desk_env::Path) -> Option<std::ffi::OsString> {
    if cfg!(debug_assertions) {
        var.os()
    } else {
        None
    }
}

/// The desk's own folders (the data folder, `~/.desk`), made when missing and kept to their owner
/// alone, so another account on the computer reads none of what they hold.
fn own_folders(folders: &[&std::path::Path]) {
    for folder in folders {
        let _ = std::fs::create_dir_all(folder);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o700));
        }
    }
}

/// The person's home folder.
pub fn home_dir() -> PathBuf {
    desk_env::HOME
        .get()
        .or_else(|| desk_env::USERPROFILE.get())
        .unwrap_or_else(std::env::temp_dir)
}
