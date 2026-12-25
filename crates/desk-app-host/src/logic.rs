//! The logic app host: one Wasmtime engine, one store and instance per app.

use std::collections::BTreeMap;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{AppKind, AppManifest};
use serde_json::Value;
use wasmtime::component::{Component, HasSelf, Linker};
use wasmtime::{Engine, Store, Trap};

use crate::bindings::{App, Error, ErrorCode};
use crate::host::Host;
use crate::imports::Imports;
use crate::limits::{Limits, Ticker};
use crate::manifest;
use crate::state::{self, State};
use crate::usage::{Meter, Usage};

/// Why an app could not be installed or did not run to the end.
#[derive(Debug, Clone, PartialEq)]
pub enum AppError {
    /// The engine or linker could not be set up.
    Setup(String),
    /// app.json is missing or wrong, the app is not of the kind (or binding) the host runs,
    /// or its entry cannot be read.
    Manifest(String),
    /// The entry is not a Wasm component Wasmtime can compile.
    Compile(String),
    /// The component imports something the host does not provide, or lacks one of the world's
    /// exports (`start`, `on-command`, `on-event`; for a connector `sync`, `query`, `act`, `status`).
    Link(String),
    /// A call ran past the time limit.
    TimeLimit,
    /// The instance asked for more memory than the limit.
    MemoryLimit,
    /// The instance trapped.
    Trap(String),
    /// An export returned an error of its own; the instance is still usable.
    Guest(Error),
    /// The instance trapped or ran out of limits before; reload the app to run it again.
    Crashed(String),
    /// No app with this id is installed.
    NotInstalled(String),
    /// The connector has no instance by this name (`<connector>/<instance>`).
    NoInstance(String),
    /// The instance (`<connector>/<instance>`) is paused; resume it to sync.
    Paused(String),
    /// The host itself refused: settings that do not fit, an item that does not, an action the
    /// manifest does not declare, the index sink, an instance that already exists.
    Host(Error),
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Setup(why) => write!(f, "the app host cannot start: {why}"),
            Self::Manifest(why) => write!(f, "{why}"),
            Self::Compile(why) => write!(f, "the entry is not a usable component: {why}"),
            Self::Link(why) => write!(f, "the component does not fit desk:host: {why}"),
            Self::TimeLimit => write!(f, "the app ran past its time limit"),
            Self::MemoryLimit => write!(f, "the app asked for more memory than its limit"),
            Self::Trap(why) => write!(f, "the app trapped: {why}"),
            Self::Guest(error) => write!(f, "{}: {}", code_name(error.code), error.message),
            Self::Crashed(why) => write!(f, "the app crashed earlier ({why}); reload it"),
            Self::NotInstalled(id) => write!(f, "no app {id} is installed"),
            Self::NoInstance(name) => write!(f, "there is no instance {name}"),
            Self::Paused(name) => write!(f, "{name} is paused"),
            Self::Host(error) => write!(f, "{}: {}", code_name(error.code), error.message),
        }
    }
}

impl std::error::Error for AppError {}

struct Installed {
    dir: PathBuf,
    run: Run,
    /// What the app used since install, across reloads and traps.
    meter: Meter,
}

impl Installed {
    fn usage(&self) -> Usage {
        let store = match &self.run {
            Run::Ready { store, .. } => Some(&**store),
            Run::Crashed(_) => None,
        };
        self.meter.usage(store)
    }
}

enum Run {
    Ready { store: Box<Store<State>>, app: App },
    Crashed(String),
}

/// Runs logic apps as Wasm components. Each app gets its own store, so a trap or a limit in
/// one never reaches another. App state that must outlive an instance lives in the `Host` store.
pub struct LogicHost {
    engine: Engine,
    linker: Linker<State>,
    host: Arc<dyn Host>,
    limits: Limits,
    apps: BTreeMap<String, Installed>,
    _ticker: Ticker,
}

impl LogicHost {
    pub fn new(host: Arc<dyn Host>, limits: Limits) -> Result<Self, AppError> {
        let setup = |e: wasmtime::Error| AppError::Setup(format!("{e:#}"));
        let unticked = |e| AppError::Setup(format!("the epoch thread did not start: {e}"));
        let engine = state::engine().map_err(setup)?;
        let mut linker = Linker::new(&engine);
        wasmtime_wasi::p2::add_to_linker_sync(&mut linker).map_err(setup)?;
        App::add_to_linker::<State, HasSelf<State>>(&mut linker, |state| state).map_err(setup)?;
        Ok(Self {
            _ticker: Ticker::start(engine.clone()).map_err(unticked)?,
            engine,
            linker,
            host,
            limits,
            apps: BTreeMap::new(),
        })
    }

    /// Install the logic app in `dir` and instantiate it, without starting it. Returns its id.
    /// Installing an id again replaces the app.
    pub fn install(&mut self, dir: &Path) -> Result<String, AppError> {
        let (manifest, bytes) = manifest::read(dir, AppKind::Logic)?;
        let run = self.instantiate(&manifest, &bytes)?;
        let id = manifest.id;
        let (dir, meter) = (dir.to_path_buf(), Meter::default());
        let installed = Installed { dir, run, meter };
        self.apps.insert(id.clone(), installed);
        Ok(id)
    }

    /// Call the app's `start` export.
    pub fn start(&mut self, id: &str) -> Result<(), AppError> {
        self.call(id, |app, store| app.call_start(store))
    }

    /// Deliver one invocation of a command the app provides to its `on-command` export, which
    /// answers through `cmd.answer`. `args` reach the guest as JSON text, `{}` when they are null.
    /// Which invocations are the app's own is the caller's to decide.
    pub fn deliver_command(
        &mut self,
        id: &str,
        invocation_id: &str,
        command_id: &str,
        args: &Value,
    ) -> Result<(), AppError> {
        let args = if args.is_null() {
            "{}".to_owned()
        } else {
            args.to_string()
        };
        self.call(id, |app, store| {
            app.call_on_command(store, invocation_id, command_id, &args)
        })
    }

    /// Deliver one event to the app's `on-event` export; `data` reaches the guest as JSON text.
    /// Which events the app hears is the caller's to decide.
    pub fn deliver_event(&mut self, id: &str, name: &str, data: &Value) -> Result<(), AppError> {
        let data = data.to_string();
        self.call(id, |app, store| app.call_on_event(store, name, &data))
    }

    /// Read the app's folder again, build a new instance from the new bytes and start it. The old
    /// instance is dropped; what the app keeps in the store is still there.
    pub fn reload(&mut self, id: &str) -> Result<(), AppError> {
        let dir = self.installed_mut(id)?.dir.clone();
        let fresh = manifest::read(&dir, AppKind::Logic).and_then(|(manifest, bytes)| {
            if manifest.id != id {
                let renamed = format!("app.json now says {}, not {id}", manifest.id);
                return Err(AppError::Manifest(renamed));
            }
            self.instantiate(&manifest, &bytes)
        });
        let installed = self.installed_mut(id)?;
        match fresh {
            Ok(run) => installed.run = run,
            Err(error) => {
                installed.run = Run::Crashed(error.to_string());
                return Err(error);
            }
        }
        self.start(id)
    }

    /// Drop the app and its instance. Returns whether it was installed.
    pub fn remove(&mut self, id: &str) -> bool {
        self.apps.remove(id).is_some()
    }

    /// The installed apps' ids, sorted.
    pub fn installed(&self) -> Vec<String> {
        self.apps.keys().cloned().collect()
    }

    /// What the app uses: the memory its store holds now, and since install its guest's time,
    /// its calls and its imports.
    pub fn usage(&self, id: &str) -> Result<Usage, AppError> {
        let installed = self.apps.get(id);
        let installed = installed.ok_or_else(|| AppError::NotInstalled(id.to_owned()))?;
        Ok(installed.usage())
    }

    /// The usage of every installed app, sorted by id.
    pub fn usages(&self) -> Vec<(String, Usage)> {
        let all = self.apps.iter();
        all.map(|(id, installed)| (id.clone(), installed.usage()))
            .collect()
    }

    /// Call one export under the time limit, counted in the app's usage. An error the guest
    /// returns leaves the instance usable; a trap or a limit marks the app crashed until it is
    /// reloaded.
    fn call(
        &mut self,
        id: &str,
        export: impl FnOnce(&App, &mut Store<State>) -> wasmtime::Result<Result<(), Error>>,
    ) -> Result<(), AppError> {
        let ticks = self.limits.ticks();
        let installed = self.installed_mut(id)?;
        let (store, app) = match &mut installed.run {
            Run::Ready { store, app } => (store, app),
            Run::Crashed(why) => return Err(AppError::Crashed(why.clone())),
        };
        store.set_epoch_deadline(ticks);
        match installed.meter.call(store, |store| export(app, store)) {
            Ok(Ok(())) => Ok(()),
            Ok(Err(error)) => Err(AppError::Guest(error)),
            Err(trap) => {
                let error = stopped(&trap, store, AppError::Trap);
                installed.run = Run::Crashed(error.to_string());
                Err(error)
            }
        }
    }

    fn installed_mut(&mut self, id: &str) -> Result<&mut Installed, AppError> {
        self.apps
            .get_mut(id)
            .ok_or_else(|| AppError::NotInstalled(id.to_owned()))
    }

    fn instantiate(&self, manifest: &AppManifest, bytes: &[u8]) -> Result<Run, AppError> {
        let component = Component::from_binary(&self.engine, bytes)
            .map_err(|e| AppError::Compile(format!("{e:#}")))?;
        let imports = Imports::new(manifest, Arc::clone(&self.host));
        let mut store = state::store(&self.engine, imports, &self.limits);
        match App::instantiate(&mut *store, &component, &self.linker) {
            Ok(app) => Ok(Run::Ready { store, app }),
            Err(error) => Err(stopped(&error, &store, AppError::Link)),
        }
    }
}

/// The WIT name of an error code: `not-found`, `invalid-params`.
pub(crate) fn code_name(code: ErrorCode) -> &'static str {
    match code {
        ErrorCode::PermissionDenied => "permission-denied",
        ErrorCode::InvalidParams => "invalid-params",
        ErrorCode::NotFound => "not-found",
        ErrorCode::AlreadyExists => "already-exists",
        ErrorCode::IoError => "io-error",
        ErrorCode::Timeout => "timeout",
        ErrorCode::Cancelled => "cancelled",
        ErrorCode::Unsupported => "unsupported",
        ErrorCode::Internal => "internal",
    }
}

/// Name what stopped a call: a limit, or else `otherwise` with the error's text.
pub(crate) fn stopped(
    error: &wasmtime::Error,
    store: &Store<State>,
    otherwise: fn(String) -> AppError,
) -> AppError {
    if store.data().limiter.exceeded {
        AppError::MemoryLimit
    } else if error.downcast_ref::<Trap>() == Some(&Trap::Interrupt) {
        AppError::TimeLimit
    } else {
        otherwise(format!("{error:#}"))
    }
}
