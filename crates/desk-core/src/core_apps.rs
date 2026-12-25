//! The app side of `Core`: install, list, enable, serve files, and report changes on the bus. An
//! app turned off unloads: its commands, waiting requests, subscriptions, processes, surfaces and
//! file URLs go with it, a connector's instances pause, and a view app's views leave view.list. A
//! library is never turned off: other apps import its files, which the scheme serves.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, MutexGuard};

use desk_bridge::{
    AppChange, AppChangedData, AppChangedEvent, AppHold, AppInfo, AppKind, AppListParams,
    AppListResult, AppManagePermission, AppManifest, AppSetEnabledParams, AppSetEnabledResult,
    AppStatus, BridgeEvent, ErrorCode, EventName, Permission,
};

use crate::apps::AppRegistry;
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;
use crate::watch::{self, AppWatcher};

impl Core {
    /// Remember enabled flags in `store` (a JSON file in the app's data folder).
    pub fn with_app_store(self, store: PathBuf) -> Self {
        self.screen_state(&store, crate::apps::readable);
        *self.registry() = AppRegistry::new(Some(store));
        self
    }

    /// Install the app in `dir`. Built-in apps get the permissions their manifest declares,
    /// but those that only say what may be asked (`grant_installed`); others ask with perm.request
    /// like anyone else. Apps init.yaml disables start disabled.
    pub fn install_app(&self, dir: &Path, built_in: bool) -> AppInfo {
        self.install_telling(dir, built_in, AppChange::Installed)
    }

    /// Install `dir` over the version of the app it replaces, as a market update and app.go_back
    /// do: told as updated, as app.save tells a new version (ADR 0807), so a window that sleeps or
    /// was closed stays as it is (ADR 0914).
    pub(crate) fn install_app_again(&self, dir: &Path) -> AppInfo {
        self.install_telling(dir, false, AppChange::Updated)
    }

    fn install_telling(&self, dir: &Path, built_in: bool, change: AppChange) -> AppInfo {
        let info = self.registry().install(dir, built_in);
        // An official app the installer's took the place of has passed nothing (ADR 0862).
        let official = self.registry().official_folder(&info.id);
        if official.is_none() {
            self.forget_official(&info.id);
        }
        self.installed(info, dir, built_in, change)
    }

    /// Install the app in `dir` as `manifest`, which the official check read from the bytes of
    /// its signed bundle (ADR 0861): the folder's app.json is not read again. It is the desk's own
    /// (ADR 0862) but gets no built-in's grants: `admit` grants the verified list's.
    pub(crate) fn install_app_as(&self, dir: &Path, manifest: AppManifest) -> AppInfo {
        let info = self.registry().install_as(dir, manifest);
        self.installed(info, dir, false, AppChange::Installed)
    }

    /// What follows the registry taking an app in: this run's holds, the installer's grants when
    /// `built_in` (only `install_app` passes it), the apps its pack brings, its views and its
    /// connector.
    fn installed(
        &self,
        mut info: AppInfo,
        dir: &Path,
        built_in: bool,
        change: AppChange,
    ) -> AppInfo {
        if self.init_disables(&info.id) {
            let held = self.registry().hold_off(&info.id, AppHold::Init);
            info = held.unwrap_or(info);
        }
        info = self.hold_for_start(info);
        self.found_lost(&info.id);
        self.found_missing(&info.id);
        if built_in && info.status == AppStatus::Ready {
            let permissions = info
                .manifest
                .as_ref()
                .and_then(|m| m.permissions.clone())
                .unwrap_or_default();
            self.grant_installed(&info.id, permissions);
        }
        // A pack's nested apps install with it (ADR 0108).
        info = self.install_pack(info, dir, built_in);
        self.app_changed(&info.id, change, info.revision);
        self.app_views_changed(&info);
        self.install_connector(&info);
        info
    }

    /// Install every app folder under `parent`.
    pub fn install_apps_in(&self, parent: &Path, built_in: bool) -> Vec<AppInfo> {
        // apps.lock is written once, for the whole folder.
        let _hold = self.hold_lock();
        let mut dirs: Vec<PathBuf> = std::fs::read_dir(parent)
            .map(|read| read.flatten().map(|entry| entry.path()).collect())
            .unwrap_or_default();
        dirs.retain(|dir| dir.join("app.json").is_file());
        dirs.sort();
        dirs.iter()
            .map(|dir| self.install_app(dir, built_in))
            .collect()
    }

    pub fn apps(&self) -> Vec<AppInfo> {
        self.registry().list()
    }

    pub(crate) fn app(&self, id: &str) -> Option<AppInfo> {
        self.registry().get(id)
    }

    /// A file of an installed app, for the app surface URL scheme.
    pub fn app_file(&self, id: &str, path: &str) -> io::Result<Vec<u8>> {
        let file = self.registry().path(id, path)?;
        // An official app's file only as its signed bundle has it (ADR 0861).
        if let Some(read) = self.official_file(id, &file) {
            return read;
        }
        desk_sys::fs::read(&file)
    }

    /// Start hot reload for the apps installed so far.
    pub fn watch_apps(self: &Arc<Self>) -> io::Result<AppWatcher> {
        watch::start(self)
    }

    pub(crate) fn app_folders(&self) -> Vec<(String, PathBuf)> {
        self.registry().folders()
    }

    pub(crate) fn app_files_changed(&self, id: &str) {
        // An official app runs as its signed bundle landed: an edit is not reloaded (ADR 0861).
        if self.passed_official_check(id) {
            return;
        }
        let refreshed = self.registry().refresh(id);
        if let Some(info) = refreshed {
            self.app_changed(&info.id, AppChange::Updated, info.revision);
            self.app_views_changed(&info);
            self.reload_connector(&info.id);
        }
    }

    pub(crate) fn app_list(&self, caller: &str, params: AppListParams) -> Answer {
        self.authorize_manage(caller, params.scope)?;
        // Where each came from, and when and why its version came (ADR 0930).
        let apps = self.apps().into_iter().map(|app| self.with_origin(app));
        json(AppListResult {
            apps: apps.collect(),
            lost: self.lost_apps(),
            missing: self.missing_apps(),
        })
    }

    pub(crate) fn app_set_enabled(&self, caller: &str, params: AppSetEnabledParams) -> Answer {
        self.authorize_manage(caller, params.scope)?;
        let missing = || error(ErrorCode::NotFound, format!("no app {}", params.app));
        let mut registry = self.registry();
        let before = registry.get(&params.app).ok_or_else(missing)?;
        // A version its market withdrew stays off until another version installs (ADR 0836).
        if params.enabled
            && let Some(reason) = self.withdrawn_reason(&params.app)
        {
            let why = format!("{} was withdrawn by its market ({reason})", params.app);
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        let automatic = params.automatic == Some(true);
        if automatic && (caller != "desk" || before.auto_start != Some(true)) {
            return Err(error(
                ErrorCode::PermissionDenied,
                "automatic activation is unavailable".to_owned(),
            ));
        }
        if is_library(&before) {
            // Apps import a library's files at any time: it stays on, and nothing changes.
            if !params.enabled {
                let kind = before.manifest.as_ref().map(|manifest| manifest.kind);
                let why = if kind == Some(AppKind::Theme) {
                    format!(
                        "{} is a theme: it is never turned off; desk.theme.active picks the theme in force",
                        before.id
                    )
                } else if kind == Some(AppKind::DesignSystem) {
                    format!(
                        "{} is a design system: it is never turned off; desk.design.active picks the one in force",
                        before.id
                    )
                } else {
                    format!(
                        "{} is a library other apps import: it is never turned off",
                        before.id
                    )
                };
                return Err(error(ErrorCode::Unsupported, why));
            }
            return json(AppSetEnabledResult { app: before });
        }
        let info = if automatic {
            registry.set_automatic(&params.app, params.enabled)
        } else {
            registry.set_enabled(&params.app, params.enabled)
        }
        .ok_or_else(missing)?;
        drop(registry);
        let change = if params.enabled {
            AppChange::Enabled
        } else {
            self.unloaded(&info.id);
            AppChange::Disabled
        };
        self.app_changed(&info.id, change, info.revision);
        self.app_views_changed(&info);
        // A connector's instances pause while its app is off, and resume when it is on.
        self.connector_toggled(&info.id);
        json(AppSetEnabledResult { app: info })
    }

    /// Whether `caller` can act: callers that are not apps always can, apps while enabled and
    /// ready.
    pub(crate) fn running(&self, caller: &str) -> bool {
        self.registry().running(caller).unwrap_or(true)
    }

    /// An app that stops provides no commands, waits for no answer, hears no subscriptions, runs
    /// no processes, watches no files, captures no audio, holds no sockets or database sessions, shows no surfaces and serves no file URLs; if it was the last perm:manage
    /// holder, the Prompter decides what waits.
    pub(crate) fn unloaded(&self, id: &str) {
        self.drop_provider(id);
        self.withdraw_prompts(id);
        self.drop_subscriber(id);
        self.drop_data(id);
        self.drop_processes(id);
        self.drop_watches(id);
        self.drop_captures(id);
        self.drop_sockets(id);
        self.drop_databases(id);
        self.drop_web(id);
        self.drop_surfaces(id);
        self.drop_file_urls(id);
        self.settle_unheard();
    }

    fn authorize_manage(
        &self,
        caller: &str,
        scope: AppManagePermission,
    ) -> Result<(), desk_bridge::BridgeError> {
        self.check(caller, &Permission::AppManage(scope), &Target::None)
    }

    /// `app.changed` for the app:manage holders and the callers subscribed to it.
    pub(crate) fn app_changed(&self, id: &str, change: AppChange, revision: u64) {
        let managers = self.holders(&Permission::AppManage(AppManagePermission {
            permission: Default::default(),
        }));
        let to = self.recipients(EventName::AppChanged, managers);
        self.events().publish_to(
            to,
            BridgeEvent::AppChanged(AppChangedEvent {
                event: Default::default(),
                data: AppChangedData {
                    app: id.to_owned(),
                    change,
                    revision,
                },
            }),
        );
        // Every install, removal, version change and turn on or off ends in apps.lock.
        self.write_lock();
    }

    pub(crate) fn registry(&self) -> MutexGuard<'_, AppRegistry> {
        self.apps
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// Whether the app is always on: a library (files other apps import), a theme or a design system.
fn is_library(info: &AppInfo) -> bool {
    info.manifest.as_ref().is_some_and(|manifest| {
        manifest.kind == AppKind::Library || crate::apps::is_look(manifest.kind)
    })
}
