//! What goes wrong on the GPU, and its device lost and made again (#896, ADR 0415). An error on the
//! device is told once (`tell`) and ends nothing. A device that is lost (a driver that reset or was
//! updated, a GPU taken away) draws nothing more, and the next tick makes another (`recover`): the
//! render thread stops and takes the window's swapchain with it, then the adapter, the device and
//! the swapchain are made again, on the same instance (`gpu.rs`). The compositor goes on on them
//! with its fonts and laid-out text (`Composed::remade`), and every page in sight paints whole
//! again, as a first frame. A page out of sight paints when it shows; a window asleep has no page to
//! paint, so it draws its placeholder until it wakes. The lost device's layer goes with the first
//! frame of the next (`layers.rs`).
//!
//! A device that is lost again within `STEADY` is taken for a GPU this desk cannot draw with. It
//! goes on on the software adapter where the backend has one (not on macOS); without one, or once
//! that is lost too, it starts again as a desk whose page stopped painting does, if nothing is
//! unsaved (`quit::stalled`, ADR 0202). A desk that does not start again draws nothing until
//! `STEADY` later, when it tries for a device once more.

use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_boot::report::Channel;
use desk_compositor::Icons;
use desk_compositor::faults::{self, Fault, FaultKind};
use serde_json::{Value, json};

use super::gpu::{Adapter, Gpu};
use super::render_thread::RenderThread;
use super::{CompositorWindow, frame, layers};
use crate::frame_trace;
use crate::pump::Pump;
use crate::web_host::repaint;

/// This long without a loss, and the next one counts as the first.
pub const STEADY: Duration = Duration::from_secs(60);

/// What the window does about a lost device.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// Make another.
    Remake,
    /// Make one on the software adapter.
    Software,
    /// Start the desk again; one that stays looks for a device `STEADY` later.
    Restart,
}

/// The losses in a row: each less than `STEADY` after the one before.
#[derive(Debug, Default)]
pub struct Losses {
    last: Option<Instant>,
    in_a_row: u32,
    /// When a desk that could not start again tries for a device.
    due: Option<Instant>,
}

impl Losses {
    /// A device was lost, or could not be made, at `now`; `software`: there is a software adapter
    /// to go to.
    pub fn lost(&mut self, now: Instant, software: bool) -> Step {
        let again = (self.last).is_some_and(|last| now.saturating_duration_since(last) < STEADY);
        self.last = Some(now);
        self.in_a_row = if again { self.in_a_row + 1 } else { 1 };
        self.due = None;
        match self.in_a_row {
            1 => Step::Remake,
            2 if software => Step::Software,
            _ => {
                self.due = Some(now + STEADY);
                Step::Restart
            }
        }
    }

    /// Whether nothing is tried yet at `now`.
    pub fn waits(&self, now: Instant) -> bool {
        self.due.is_some_and(|due| now < due)
    }

    /// When the window looks for a device again (`None`: it has one, or is about to make one).
    pub fn due(&self) -> Option<Instant> {
        self.due
    }
}

/// What the window keeps of its devices.
#[derive(Debug)]
pub struct Recovery {
    pub losses: Losses,
    /// The devices made, the first one too.
    made: u64,
    /// The errors on the devices before this one.
    before: u64,
    /// The errors the frame trace has.
    traced: u64,
    /// The window has the layer of the device before this one, until a frame of this one is shown
    /// (`layers.rs`).
    layered: bool,
}

impl Default for Recovery {
    /// The window's first device is made.
    fn default() -> Recovery {
        Recovery {
            losses: Losses::default(),
            made: 1,
            before: 0,
            traced: 0,
            layered: false,
        }
    }
}

/// What hears of the faults on a device, on any thread, the compositor's state locked or not: the
/// log, and the window's event loop once the device is lost.
pub fn tell(pump: &Pump) -> impl Fn(&Fault) + Clone + Send + Sync + 'static {
    let pump = pump.clone();
    move |fault| {
        // Nothing here may panic or wait, and a report does neither.
        Channel::Compositor.error(format!("the GPU: {fault}")).say();
        if fault.kind == FaultKind::Lost {
            pump.run(|_, _| {});
        }
    }
}

impl CompositorWindow {
    /// First in a tick: the errors since the last one go to the frame trace, and a device that was
    /// lost is made again.
    pub(super) fn recover(&mut self, now: Instant) {
        let faults = self.faults();
        if std::mem::replace(&mut self.recovery.traced, faults) != faults {
            frame_trace::line("faults", json!({ "count": faults }));
        }
        if self.recovery.layered && self.render.state().presented > 0 {
            self.recovery.layered = false;
            layers::clear(&self.window);
        }
        if self.recovery.losses.waits(now) || self.gpu.health.lost().is_none() {
            return;
        }
        let software =
            !cfg!(target_os = "macos") && self.gpu.adapter.device_type != wgpu::DeviceType::Cpu;
        loop {
            let adapter = match self.recovery.losses.lost(now, software) {
                Step::Remake => Adapter::Any,
                Step::Software => Adapter::Software,
                Step::Restart => {
                    Channel::Compositor
                        .error("the GPU was lost again; the desk starts again if it can")
                        .say();
                    self.desk.pump.run(crate::quit::stalled);
                    return;
                }
            };
            match self.remake(adapter) {
                Ok(()) => return,
                Err(why) => Channel::Compositor
                    .error(format!("no device to go on with: {why}"))
                    .say(),
            }
        }
    }

    /// Go on on a device made on `adapter`, the one before being lost.
    fn remake(&mut self, adapter: Adapter) -> Result<(), String> {
        let started = Instant::now();
        // The swapchain goes with its thread, before the window's next surface is made.
        self.render = RenderThread::stopped();
        let mut gpu = Gpu::new(
            Some(self.gpu.instance.clone()),
            Arc::clone(&self.window),
            self.gpu.headless,
            adapter,
            tell(&self.desk.pump),
        )?;
        let mut composed = self.shared.lock();
        composed.remade(&gpu.device, &gpu.queue, gpu.format);
        composed.compositor.watch(&gpu.health);
        drop(composed);
        self.mapping.icons = Icons::new();
        self.render = frame::start(&mut gpu, &self.shared, self.rate);
        self.recovery.made += 1;
        self.recovery.before += self.gpu.health.faults();
        self.recovery.layered = !gpu.headless;
        self.gpu = gpu;
        // What is in sight paints whole, into textures of the new device.
        self.host.repaint();
        if let Some(browser) = self.browser.as_ref().filter(|_| !self.occluded) {
            repaint::whole(browser, &self.page);
        }
        self.native.repaint();
        let ms = frame_trace::ms(started);
        Channel::Compositor
            .info(format!("the GPU's device was made again in {ms:.0} ms"))
            .say();
        frame_trace::line("device", json!({ "made": self.recovery.made, "ms": ms }));
        Ok(())
    }

    /// The errors on this window's devices that were no one's answer.
    fn faults(&self) -> u64 {
        self.recovery.before + self.gpu.health.faults()
    }

    /// What the checks read of it: the devices made, the errors on them, and the layers they have in
    /// the window (null where there are none to count).
    pub(super) fn gpu_stats(&self) -> Value {
        let layers = layers::count(&self.window);
        json!({ "made": self.recovery.made, "faults": self.faults(), "layers": layers })
    }

    /// Lose the device on purpose (development builds).
    pub fn lose(&self) {
        self.gpu.device.destroy();
        // Its loss is told once the GPU has nothing of it left to do.
        if let Err(why) = faults::wait(&self.gpu.device) {
            Channel::Compositor
                .warn(format!("the device that is to be lost: {why}"))
                .say();
        }
    }
}

#[cfg(test)]
#[path = "recover_tests.rs"]
mod tests;
