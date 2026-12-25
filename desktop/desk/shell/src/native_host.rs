//! The native host (#59, ADR 0154): the surface protocol's (`specs/surface/v0`) implementation for
//! native apps, beside the web host. A native window has a process that the core
//! starts (`desk_core::native`), with two connections the desk made for it: the bridge, which the
//! core serves as that app, and the surface connection, spoken here. `create` and `wake` start
//! the process when it has none; `sleep` and `destroy` stop it (its connections close, its grace,
//! then a kill); a process that ends while its surface is live is `died`, which the compositor
//! recovers as it does a web surface's (#44). Its frames reach the compositor as `attach`es through
//! the same `SurfaceSink` (`connection.rs`), its page messages reach the runtime through the relay,
//! so the runtime's pings, kept state and live budget apply to it as to a web app. Tab crosses
//! its place in the runtime's page as it crosses a web app's (#128, ADR 0160): `focus.enter` in,
//! `focus.leave` out (`page.rs`). A surface that exports its accessibility tree (`a11y.enable`) is
//! told so again after each create or wake, since its process may be new and starts with none, as
//! a web surface's new browser exports when its surface does (#146).

mod connection;
mod instances;
mod page;
mod repaint;

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::mpsc::{self, SyncSender, TrySendError};

use desk_boot::report::Channel;
use desk_core::native::{Ended, Exit, NativeProcess};
use desk_handoff::{Guard, Ranked};
use desk_surface::generated::{
    CompositorMessage, SurfaceA11yEnable, SurfaceA11yEnableType, SurfaceDeathReason, SurfaceDied,
    SurfaceDiedType, SurfaceMessage,
};
use desk_surface::native::lines::line;
use serde_json::{Value, json};

use crate::host::Desk;
use crate::locks;
use crate::web_host::SurfaceSink;
use crate::web_host::lifecycle::surface_of;
use crate::web_host::relay::Relay;

/// Lines that may wait for an app before it counts as gone.
const QUEUE: usize = 1000;

struct Surface {
    process_key: String,
    /// Out of the live budget, or dead: no process needed for it.
    idle: bool,
    /// Its last size and scale, for a process started again (hot reload).
    size: Option<(Value, f64)>,
    /// The desk asked it to export its accessibility tree (`a11y.enable`), for a process started
    /// again (#146).
    exports: bool,
}

struct Running {
    process: NativeProcess,
    queue: SyncSender<Vec<u8>>,
    start: u64,
}

#[derive(Default)]
struct Counts {
    starts: u64,
    deaths: u64,
    last: Option<String>,
}

#[derive(Default)]
struct Inner {
    surfaces: HashMap<String, Surface>,
    running: HashMap<String, Running>,
    counts: HashMap<String, Counts>,
    starts: u64,
}

/// The native host. Cheap to clone; every clone is the same host.
#[derive(Clone)]
pub struct NativeHost {
    inner: Arc<Ranked<locks::NativeHost, Inner>>,
    sink: Arc<dyn SurfaceSink>,
    relay: Relay,
    desk: Arc<Desk>,
}

impl NativeHost {
    pub fn new(sink: Arc<dyn SurfaceSink>, relay: Relay, desk: Arc<Desk>) -> NativeHost {
        NativeHost {
            inner: Arc::default(),
            sink,
            relay,
            desk,
        }
    }

    fn inner(&self) -> Guard<'_, Inner> {
        self.inner.lock()
    }

    /// Whether `surface` is a native app's.
    pub fn owns(&self, surface: &str) -> bool {
        self.inner().surfaces.contains_key(surface)
    }

    /// A message from the compositor; `false` when it is not about a native app's surface,
    /// for the web host.
    pub fn send(&self, message: &CompositorMessage) -> bool {
        let Some(surface) = surface_of(message) else {
            return false;
        };
        if let CompositorMessage::SurfaceCreate(create) = message
            && !self.owns(&surface)
        {
            let Some(process_key) = self.process_key(&create.app) else {
                return false;
            };
            let record = Surface {
                process_key,
                idle: false,
                size: None,
                exports: false,
            };
            self.inner().surfaces.insert(surface.clone(), record);
            self.relay_down(&surface);
        }
        let Some(key) = self
            .inner()
            .surfaces
            .get(&surface)
            .map(|s| s.process_key.clone())
        else {
            return false;
        };
        if let Some(size) = size_of(message)
            && let Some(record) = self.inner().surfaces.get_mut(&surface)
        {
            record.size = Some(size);
        }
        match message {
            CompositorMessage::SurfaceCreate(_) | CompositorMessage::SurfaceWake(_) => {
                if let Some(record) = self.inner().surfaces.get_mut(&surface) {
                    record.idle = false;
                }
                self.ensure(&key, &surface);
                self.write(&key, message);
                // Its process may be new (after a death, a sleep or a reload): it has no tree yet.
                let exports = self
                    .inner()
                    .surfaces
                    .get(&surface)
                    .is_some_and(|s| s.exports);
                if exports {
                    self.write(&key, &a11y_enable(&surface));
                }
            }
            CompositorMessage::SurfaceA11yEnable(enable) => {
                if let Some(record) = self.inner().surfaces.get_mut(&surface) {
                    record.exports = enable.enabled;
                }
                self.write(&key, message);
            }
            CompositorMessage::SurfaceSleep(_) => {
                self.write(&key, message);
                if let Some(record) = self.inner().surfaces.get_mut(&surface) {
                    record.idle = true;
                }
                self.stop_unneeded(&key);
            }
            CompositorMessage::SurfaceDestroy(_) => {
                self.write(&key, message);
                self.inner().surfaces.remove(&surface);
                self.relay.native(&surface, None);
                self.stop_unneeded(&key);
            }
            _ => self.write(&key, message),
        }
        true
    }

    /// Surface `surface` has a new document (its app's files changed): a running process starts
    /// again, at the surface's last size, so a rebuilt program runs. `false` when it is not a native
    /// app's surface.
    pub fn load(&self, surface: &str) -> bool {
        let (key, size) = {
            let inner = self.inner();
            let Some(record) = inner.surfaces.get(surface) else {
                return false;
            };
            (record.process_key.clone(), record.size.clone())
        };
        let old = self.inner().running.remove(&key);
        let (Some(old), Some((size, scale))) = (old, size) else {
            return true;
        };
        old.process.stop();
        let wake = json!({ "type": "wake", "surface": surface, "size": size, "scale": scale });
        if let Ok(message) = serde_json::from_value::<CompositorMessage>(wake) {
            self.send(&message);
        }
        true
    }

    /// The runtime's messages for `surface`'s page go to its process as `desk.message`, and Tab into
    /// its place as `focus.enter` (`page.rs`, #128).
    fn relay_down(&self, surface: &str) {
        let host = self.clone();
        let target = surface.to_owned();
        let down = move |text: String| {
            if let Some(message) = page::down(&target, &text) {
                host.send(&message);
            }
        };
        self.relay.native(surface, Some(Arc::new(down)));
    }

    /// Write `message` to `key`'s process, if it runs; a process that stopped reading is stopped.
    fn write(&self, key: &str, message: &CompositorMessage) {
        let Ok(bytes) = line(message) else {
            return;
        };
        let full = {
            let inner = self.inner();
            let Some(running) = inner.running.get(key) else {
                return;
            };
            matches!(running.queue.try_send(bytes), Err(TrySendError::Full(_)))
        };
        if full {
            Channel::Shell
                .warn(format!(
                    "native window {key} stopped reading; it is stopped"
                ))
                .about("window", key)
                .say();
            if let Some(running) = self.inner().running.get(key) {
                running.process.kill();
            }
        }
    }

    /// Start `key`'s process unless it runs.
    fn ensure(&self, key: &str, surface: &str) {
        if self.inner().running.contains_key(key) {
            return;
        }
        if let Err(why) = self.start(key) {
            Channel::Shell
                .error(format!("native window {key} did not start: {why}"))
                .about("window", key)
                .say();
            self.died(surface, SurfaceDeathReason::LaunchFailed, None);
        }
    }

    fn start(&self, key: &str) -> Result<(), String> {
        let launch = self
            .desk
            .core
            .native_launch(desk_wm::app_of(key))
            .map_err(|e| e.message)?;
        let start = {
            let mut inner = self.inner();
            inner.starts += 1;
            inner.counts.entry(key.to_owned()).or_default().starts += 1;
            inner.starts
        };
        let (connection, extra) = connection::Connection::prepare().map_err(|e| e.to_string())?;
        let host = self.clone();
        let who = key.to_owned();
        let mut process = NativeProcess::start(&self.desk.core, &launch, &extra, move |ended| {
            host.ended(&who, start, ended);
        })
        .map_err(|e| e.to_string())?;
        let stream = process.take_surface().ok_or("no surface connection")?;
        let (queue, lines) = mpsc::sync_channel::<Vec<u8>>(QUEUE);
        connection
            .serve(self.clone(), key.to_owned(), process.pid(), stream, lines)
            .map_err(|e| e.to_string())?;
        // A new page for each of its surfaces: it says hello itself.
        let surfaces: Vec<String> = (self.inner().surfaces.iter())
            .filter(|(_, s)| s.process_key == key)
            .map(|(id, _)| id.clone())
            .collect();
        for surface in surfaces {
            self.relay_down(&surface);
        }
        self.inner().running.insert(
            key.to_owned(),
            Running {
                process,
                queue,
                start,
            },
        );
        Ok(())
    }

    /// Stop `key`'s process when none of its surfaces needs it.
    fn stop_unneeded(&self, key: &str) {
        let mut inner = self.inner();
        let needed = (inner.surfaces.values()).any(|s| s.process_key == key && !s.idle);
        if !needed && let Some(running) = inner.running.remove(key) {
            running.process.stop();
        }
    }

    /// `key`'s process `start` ended: unless the desk asked, each live surface of it died.
    fn ended(&self, key: &str, start: u64, ended: Ended) {
        let live: Vec<String> = {
            let mut inner = self.inner();
            if inner.running.get(key).is_some_and(|r| r.start == start) {
                inner.running.remove(key);
            }
            let counts = inner.counts.entry(key.to_owned()).or_default();
            counts.last = Some(format!("{:?}", ended.exit));
            if ended.asked {
                return;
            }
            counts.deaths += 1;
            (inner.surfaces.iter_mut())
                .filter(|(_, s)| s.process_key == key && !s.idle)
                .map(|(id, s)| {
                    s.idle = true;
                    id.clone()
                })
                .collect()
        };
        let (reason, code) = match ended.exit {
            Exit::Signal(9) => (SurfaceDeathReason::Killed, Some(9)),
            Exit::Signal(signal) => (SurfaceDeathReason::Crashed, Some(i64::from(signal))),
            Exit::Code(code) => (SurfaceDeathReason::Exited, Some(i64::from(code))),
        };
        for surface in live {
            self.died(&surface, reason, code);
        }
    }

    fn died(&self, surface: &str, reason: SurfaceDeathReason, exit_code: Option<i64>) {
        self.sink.message(SurfaceMessage::SurfaceDied(SurfaceDied {
            r#type: SurfaceDiedType::Died,
            surface: surface.to_owned(),
            reason,
            exit_code,
        }));
        self.wake();
    }

    /// Wake the desk's event loop: it composes and acts on what the surfaces said.
    fn wake(&self) {
        self.desk.pump.run(|_, _| {});
    }

    /// Kill every process (the desk quits).
    pub fn close_all(&self) {
        let running: Vec<Running> = self.inner().running.drain().map(|(_, r)| r).collect();
        for running in running {
            running.process.kill();
        }
    }

    /// Each native process, by window or shared app ID: its pid while it runs, its starts and deaths.
    pub fn stats(&self) -> Value {
        let inner = self.inner();
        let apps: serde_json::Map<String, Value> = (inner.counts.iter())
            .map(|(app, counts)| {
                let pid = inner.running.get(app).map(|r| r.process.pid());
                let value = json!({ "pid": pid, "starts": counts.starts, "deaths": counts.deaths,
                    "last": counts.last });
                (app.clone(), value)
            })
            .collect();
        Value::Object(apps)
    }
}

/// `a11y.enable` for surface `surface`: export its accessibility tree.
fn a11y_enable(surface: &str) -> CompositorMessage {
    CompositorMessage::SurfaceA11yEnable(SurfaceA11yEnable {
        r#type: SurfaceA11yEnableType::A11yEnable,
        surface: surface.to_owned(),
        enabled: true,
    })
}

/// The size and scale a lifecycle message brings, as the protocol writes them.
fn size_of(message: &CompositorMessage) -> Option<(Value, f64)> {
    let (size, scale) = match message {
        CompositorMessage::SurfaceCreate(m) => (&m.size, m.scale),
        CompositorMessage::SurfaceResize(m) => (&m.size, m.scale),
        CompositorMessage::SurfaceWake(m) => (&m.size, m.scale),
        _ => return None,
    };
    Some((serde_json::to_value(size).ok()?, scale))
}
