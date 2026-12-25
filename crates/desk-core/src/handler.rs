//! `Core::handle`: one bridge request in, one bridge response out. Every primitive call passes the
//! permission engine first (`Core::check`).
//! The integration layer (`data.*`, `connector.*`, `view.*`, `catalog.get`) holds the item index
//! as `Arc<dyn ItemIndex>`, the OS calendar as a `CalendarSource` and one connector host.

use std::collections::BTreeSet;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, MutexGuard};

use desk_app_host::{Clock, SystemClock};
use desk_bridge::{
    BridgeError, BridgeFailure, BridgeRequest, BridgeResponse, BridgeSuccess, ErrorCode, False,
    Permission, True,
};
use desk_index::ItemIndex;
use desk_sys::calendar::CalendarSource;
use desk_sys::shell::{Opener, SystemOpener};
use serde::Serialize;

use crate::approvals::Approvals;
use crate::apps::AppRegistry;
use crate::conversation::Conversation;
use crate::core_app_views::ProvidedViews;
use crate::core_cmd::Commands;
use crate::core_connectors::Connectors;
use crate::core_data::DataSubscriptions;
use crate::core_db::Databases;
use crate::core_events::Subscriptions;
use crate::core_fs::Watches;
use crate::core_fs_url::FileUrls;
use crate::core_perm::{Prompter, RefuseAll};
use crate::core_proc::Processes;
use crate::core_prompts::Prompts;
use crate::core_recent::Recent;
use crate::core_sockets::Sockets;
use crate::core_ui::Surfaces;
use crate::core_views::ViewsSeen;
use crate::events::EventBus;
use crate::init::InitFile;
use crate::log::Log;
use crate::paths::normalize;
use crate::perm::{Denied, PermissionEngine, Target};
use crate::secrets::Secrets;
use crate::store::Store;
use crate::sync::Syncer;

/// Where root tokens in bridge paths point.
#[derive(Debug, Clone)]
pub struct Roots {
    /// `~` and `${home}`.
    pub home: PathBuf,
}

pub(crate) type Answer = Result<serde_json::Value, BridgeError>;

pub struct Core {
    roots: Roots,
    permissions: Mutex<PermissionEngine>,
    events: EventBus,
    pub(crate) prompter: Box<dyn Prompter>,
    pub(crate) prompts: Mutex<Prompts>,
    pub(crate) approvals: Mutex<Approvals>,
    /// The turns going on, each with its stop (brain.stop, ADR 0409).
    pub(crate) turn_stops: crate::core_turn_stop::TurnStops,
    /// The turns at work in a conversation's folder (ADR 0892).
    pub(crate) work: crate::work::Seat,
    /// Where each turn's last answered call lies in its window, and its gist (ADR 0760).
    pub(crate) answers_shown: crate::answer_shown::AnswersShown,
    pub(crate) cites: crate::eris_sources::Cites,
    /// brain.run turns (ED-16), and the core itself once shared, which their tools run through.
    pub(crate) brain_runs: crate::socket_run::Runs,
    pub(crate) me: std::sync::OnceLock<std::sync::Weak<Core>>,
    pub(crate) system_language: std::sync::OnceLock<crate::language::Language>,
    pub(crate) subscriptions: Mutex<Subscriptions>,
    pub(crate) apps: Mutex<AppRegistry>,
    /// apps.lock: its path, the digests it pins, the text last written (ADR 0079).
    pub(crate) apps_lock: Mutex<crate::core_lock::LockState>,
    /// The market for every kind: where its installs land, the endue index (ADR 0107).
    pub(crate) market: crate::core_marketplace::Market,
    /// Apps a coding agent builds (ADR 0952).
    pub(crate) builds: crate::core_app_build::Builds,
    pub(crate) store: Mutex<Store>,
    pub(crate) settings: Mutex<Store>,
    /// The settings problems logged so far (ADR 0080), so each is logged once.
    pub(crate) settings_reported: Mutex<BTreeSet<String>>,
    /// The values that fell back the person was told of on the desk, so each is told once.
    pub(crate) settings_noticed: Mutex<BTreeSet<String>>,
    pub(crate) log: Mutex<Log>,
    pub(crate) conversation: Option<Arc<Conversation>>,
    /// The brains the runtime's setting chooses from (ADR 0094), when the desk has more than one.
    pub(crate) choice: Option<Arc<crate::brain_choice::BrainChoice>>,
    /// Eris's memory (ADR 0095), when the desk keeps one.
    pub(crate) memory: Option<Arc<desk_memory::Memory>>,
    pub(crate) init: Mutex<InitFile>,
    pub(crate) sync: Option<Syncer>,
    pub(crate) notifications: AtomicU64,
    pub(crate) watches: Mutex<Watches>,
    pub(crate) trash: crate::core_fs::TrashFn,
    pub(crate) history: Mutex<Option<crate::history::History>>,
    pub(crate) undo: Mutex<crate::core_undo::Stacks>,
    pub(crate) file_urls: Mutex<FileUrls>,
    pub(crate) commands: Mutex<Commands>,
    pub(crate) runs: Mutex<crate::agent_runs::Runs>,
    pub(crate) recent: Mutex<Recent>,
    pub(crate) search_results: Mutex<crate::core_search::RecentResults>,
    pub(crate) index: Option<Arc<dyn ItemIndex>>,
    pub(crate) calendar: Option<Arc<dyn CalendarSource>>,
    pub(crate) contacts: Option<Arc<dyn desk_sys::contacts::ContactsSource>>,
    pub(crate) sessions: Option<crate::core_sessions::AgentSessions>,
    pub(crate) clock: Arc<dyn Clock>,
    pub(crate) secrets: Mutex<Secrets>,
    pub(crate) data_subscriptions: Mutex<DataSubscriptions>,
    pub(crate) connectors: Connectors,
    pub(crate) views: Mutex<ViewsSeen>,
    pub(crate) processes: Arc<Mutex<Processes>>,
    /// The conversations with Eris (ADR 0506).
    pub(crate) conversations: Arc<Mutex<crate::conversations::Conversations>>,
    /// The tasks Eris delegated (ADR 0507).
    pub(crate) delegations: Mutex<crate::delegations::Delegations>,
    /// The microphones and the captures callers started (ADR 0245).
    pub(crate) audio: crate::core_audio::Audio,
    pub(crate) sockets: Arc<Mutex<Sockets>>,
    /// The database sessions callers opened (ADR 0281).
    pub(crate) databases: Arc<Mutex<Databases>>,
    /// The passwords callers keep in the OS keychain for db.open (ADR 0311).
    pub(crate) db_passwords: Mutex<crate::db_passwords::DbPasswords>,
    /// The desk's own key for the endue account's connectors (ADR 0407).
    pub(crate) account_connectors: crate::account_connectors::KeyStore,
    /// The SSH host keys callers trust for db.open's tunnels (ADR 0359).
    pub(crate) db_ssh_hosts: Mutex<crate::db_ssh_hosts::DbSshHosts>,
    pub(crate) provided_views: Mutex<ProvidedViews>,
    pub(crate) surfaces: Mutex<Surfaces>,
    pub(crate) opener: Box<dyn Opener>,
    pub(crate) updater: Option<desk_update::Updater>,
    pub(crate) account: Option<Arc<crate::account::Account>>,
    pub(crate) local_agents: Option<Arc<crate::local_agents::LocalAgents>>,
    /// endue AI's platform for studio.* (ADR 0122): the one given, or one over the account's token.
    pub(crate) studio: crate::studio::Studio,
    /// The computer (ADR 0123): the injected driver, its stop flag and the screenshots' folder.
    pub(crate) computer: crate::computer::Seat,
    /// Hands-free use (ADR 0444): one session per language, made on the first heard line.
    pub(crate) voice: crate::core_voice::Voice,
    /// A short line's cheap path before the brain (ADR 0472).
    pub(crate) quick: crate::core_quick::Quick,
    /// How sure the recogniser was of the desk's own ear's last finals (ADR 0876).
    pub(crate) heard_sure: Arc<crate::heard_sure::HeardSure>,
    /// The official apps a turn may offer to install, kept by turn (ADR 0867).
    pub(crate) official_tools: crate::official_tools::OfficialTools,
    /// What Eris did for the person's last requests (ADR 0655).
    pub(crate) acts: crate::core_acts::Acts,
    /// The computer itself for system.* and hands-free use (ADR 0465): `unsupported` until given.
    pub(crate) system: crate::core_system::Seat,
    /// What Eris knows of this build and the computer (ADR 0795).
    pub(crate) about: crate::eris_about::About,
    /// Routines Eris runs by herself (ADR 0500): the book, the runs going on, the person's presence.
    pub(crate) routines: crate::core_routines::Seat,
    /// The clipboard for clipboard.* (ADR 0480): `unsupported` until given.
    pub(crate) clipboard: crate::core_clipboard::Seat,
    /// The person's macOS Shortcuts as commands (ADR 0640): none until given.
    pub(crate) shortcuts: crate::core_shortcuts::Seat,
    pub(crate) scripting: crate::core_scripting::Seat,
    /// The local MCP servers (ADR 0560): the device file and what the supervisor reports.
    pub(crate) mcp: crate::core_mcp::McpSeat,
    /// What serves the phone page (ADR 0645), once the boot attaches it.
    pub(crate) phone: crate::core_phone::Seat,
    /// What reads and writes the person's messenger chat (ADR 0960), once the boot attaches it.
    pub(crate) messenger: crate::core_messenger::Seat,
    /// What reaches the person's friends' Erises (ADR 0963), once the boot attaches it.
    pub(crate) friends: crate::core_friends::Seat,
    /// What makes Eris's telephone calls (ADR 0966), once the boot attaches it.
    pub(crate) calls: crate::core_calls::Seat,
    /// Hand gestures in front of the camera (ADR 0510): the tracker, its tracking and the pointer.
    pub(crate) hands: crate::core_hands::Hands,
    /// Reading the room (ADR 0630): the sensor, the microphone's meter and the state now.
    pub(crate) attention: crate::core_attention::Seat,
    /// What was on screen (ADR 0852): the store and when the window in front is read.
    pub(crate) seen: crate::core_seen::Seat,
    pub(crate) themes: crate::core_themes::Themes,
    /// The look in force for the compositor (theme.tokens, ADR 0146).
    pub(crate) theme_tokens: crate::theme::ThemeTokens,
    /// What takes surfaces' snapshots: the shell's compositor, once it is up (ADR 0161).
    pub(crate) snapshots: crate::core_snapshots::Snapshots,
    /// What opens trial pages of apps not installed: the shell, once it is up (ADR 0958).
    pub(crate) trials: crate::core_app_trial::Trials,
    /// The web views callers opened, and the shell that shows them (ADR 0216).
    pub(crate) web: Mutex<crate::core_web::Web>,
    /// The OS dialogs the shell shows for dialog.* (#308).
    pub(crate) dialogs: crate::core_dialog::DialogHost,
    /// What the shell shows beside a page of the system's settings that opened (ADR 0827).
    pub(crate) settings_guide: crate::core_access::GuideHost,
    pub(crate) start: Mutex<crate::core_state::StartState>,
    /// Whether the desk socket (`cli`) may grant, answer a prompt and approve (`with_socket_answers`).
    pub(crate) socket_answers: std::sync::atomic::AtomicBool,
    /// The desk's own folders, as the disk resolves them (`fs_reach`, `with_private_dirs`).
    pub(crate) private_dirs: Vec<PathBuf>,
}

impl Core {
    pub fn new(roots: Roots) -> Self {
        Self {
            roots,
            permissions: Mutex::new(PermissionEngine::new()),
            events: EventBus::new(),
            prompter: Box::new(RefuseAll),
            prompts: Mutex::new(Prompts::default()),
            approvals: Mutex::default(),
            turn_stops: Default::default(),
            work: Default::default(),
            answers_shown: Default::default(),
            cites: Default::default(),
            brain_runs: Default::default(),
            me: Default::default(),
            system_language: Default::default(),
            subscriptions: Mutex::new(Subscriptions::default()),
            apps: Mutex::new(AppRegistry::new(None)),
            apps_lock: Mutex::default(),
            market: Default::default(),
            builds: Default::default(),
            store: Mutex::new(Store::new(None)),
            settings: Mutex::new(Store::new(None)),
            settings_reported: Mutex::default(),
            settings_noticed: Mutex::default(),
            log: Mutex::new(Log::default()),
            conversation: None,
            choice: None,
            memory: None,
            init: Mutex::new(InitFile::memory()),
            sync: None,
            notifications: AtomicU64::new(0),
            watches: Mutex::new(Watches::default()),
            trash: crate::core_fs::system_trash(),
            history: Mutex::new(None),
            undo: Mutex::default(),
            file_urls: Mutex::new(FileUrls::default()),
            commands: Mutex::new(Commands::default()),
            runs: Mutex::default(),
            recent: Mutex::default(),
            search_results: Mutex::default(),
            index: None,
            calendar: None,
            contacts: None,
            sessions: None,
            clock: Arc::new(SystemClock),
            secrets: Mutex::new(Secrets::new(None)),
            data_subscriptions: Mutex::new(DataSubscriptions::default()),
            connectors: Connectors::default(),
            views: Mutex::new(ViewsSeen::default()),
            processes: Arc::new(Mutex::new(Processes::default())),
            conversations: Arc::default(),
            delegations: Mutex::default(),
            audio: Default::default(),
            sockets: Arc::new(Mutex::new(Sockets::default())),
            databases: Arc::new(Mutex::new(Databases::default())),
            db_passwords: Mutex::default(),
            account_connectors: Default::default(),
            db_ssh_hosts: Mutex::default(),
            provided_views: Mutex::new(ProvidedViews::default()),
            surfaces: Mutex::new(Surfaces::default()),
            opener: Box::new(SystemOpener),
            updater: None,
            account: None,
            local_agents: None,
            studio: Default::default(),
            computer: Default::default(),
            voice: Default::default(),
            quick: Default::default(),
            heard_sure: Default::default(),
            official_tools: Default::default(),
            acts: Default::default(),
            system: Default::default(),
            about: Default::default(),
            routines: Default::default(),
            clipboard: Default::default(),
            shortcuts: Default::default(),
            scripting: Default::default(),
            mcp: Default::default(),
            phone: Default::default(),
            messenger: Default::default(),
            friends: Default::default(),
            calls: Default::default(),
            hands: Default::default(),
            attention: Default::default(),
            seen: Default::default(),
            themes: Default::default(),
            theme_tokens: Default::default(),
            snapshots: Default::default(),
            trials: Default::default(),
            web: Default::default(),
            dialogs: Default::default(),
            settings_guide: Default::default(),
            start: Mutex::default(),
            socket_answers: std::sync::atomic::AtomicBool::new(false),
            private_dirs: Vec::new(),
        }
    }

    pub fn with_prompter(mut self, prompter: impl Prompter + 'static) -> Self {
        self.prompter = Box::new(prompter);
        self
    }

    pub fn events(&self) -> &EventBus {
        &self.events
    }

    pub fn handle(&self, caller: &str, request: BridgeRequest) -> BridgeResponse {
        let (id, answer) = self.dispatch(caller, request);
        self.report_approved(&answer);
        self.count_call(caller, answer.is_ok());
        match answer {
            Ok(result) => BridgeResponse::BridgeSuccess(BridgeSuccess {
                id,
                ok: True,
                result,
            }),
            Err(error) => BridgeResponse::BridgeFailure(BridgeFailure {
                id,
                ok: False,
                error,
            }),
        }
    }

    /// Check the scope against the caller's grants, then map the bridge path onto the file system.
    pub(crate) fn authorize(
        &self,
        caller: &str,
        scope: &Permission,
        path: &str,
    ) -> Result<PathBuf, BridgeError> {
        self.check(caller, scope, &Target::Path(path))?;
        let resolved = self.resolve(path)?;
        self.reach(caller, scope, path, &resolved)?;
        Ok(resolved)
    }

    /// A bridge path on the file system: `~` and `${home}` are the home folder.
    pub(crate) fn resolve(&self, path: &str) -> Result<PathBuf, BridgeError> {
        let normalized = normalize(path).ok_or_else(|| {
            error(
                ErrorCode::InvalidParams,
                format!("not a rooted path: {path}"),
            )
        })?;
        let (root, rest) = normalized
            .split_once('/')
            .unwrap_or((normalized.as_str(), ""));
        let base = match root {
            "~" => self.roots.home.clone(),
            "" => PathBuf::from("/"),
            drive if drive.len() == 2 && drive.ends_with(':') => PathBuf::from(format!("{drive}/")),
            other => {
                return Err(error(
                    ErrorCode::InvalidParams,
                    format!("{other} paths are not available to this caller"),
                ));
            }
        };
        Ok(rest
            .split('/')
            .filter(|s| !s.is_empty())
            .fold(base, |p, s| p.join(s)))
    }

    /// The home folder: `~` and `${home}`, and where a process starts unless its caller says where.
    pub(crate) fn home(&self) -> &Path {
        &self.roots.home
    }

    pub(crate) fn permissions(&self) -> MutexGuard<'_, PermissionEngine> {
        self.permissions
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub(crate) fn json(value: impl Serialize) -> Answer {
    serde_json::to_value(value).map_err(|e| error(ErrorCode::Internal, e.to_string()))
}

pub(crate) fn error(code: ErrorCode, message: String) -> BridgeError {
    BridgeError {
        code,
        message,
        permission: None,
    }
}

pub(crate) fn denied(denied: Denied) -> BridgeError {
    BridgeError {
        code: ErrorCode::PermissionDenied,
        message: denied.reason,
        permission: Some(denied.permission),
    }
}

/// A primitive's error, whose code is already the bridge's.
pub(crate) fn sys_error(err: desk_sys::Error) -> BridgeError {
    error(err.code, err.message)
}

pub(crate) fn io_error(err: io::Error) -> BridgeError {
    let code = match err.kind() {
        io::ErrorKind::NotFound => ErrorCode::NotFound,
        io::ErrorKind::IsADirectory
        | io::ErrorKind::NotADirectory
        | io::ErrorKind::InvalidInput => ErrorCode::InvalidParams,
        _ => ErrorCode::IoError,
    };
    error(code, err.to_string())
}
