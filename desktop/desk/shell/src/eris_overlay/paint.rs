//! The overlay's GPU (ADR 0635): one device, made on its own thread when the first mark is drawn,
//! and a surface for each display's window, made on the main thread with the window and handed
//! over. A frame is drawn only when the marks change, and while something on them moves
//! (desk-overlay's `Motion`, ADR 0953), the last asked for each window; if the OS holds an image back,
//! this thread waits, never the event loop. A window that gives no image, as one just shown that the
//! OS does not count as on the screen yet, has its drawing tried again (`Tries`): marks that stay
//! where they are are asked for only once. A window whose surface cannot be see-through draws nothing
//! and is told of, so the shell hides it rather than cover the display, and so is one with nothing on
//! it once what it showed has faded.

use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};

use desk_boot::report::Channel;
use desk_compositor::{Compositor, faults};
use desk_overlay::{Look, Motion, Plan, scene};
use wgpu::{CompositeAlphaMode, TextureFormat};

use super::hand::LIT;

/// What the thread is asked.
pub enum Job {
    /// The surface of display `key`'s window, made with it.
    Open {
        key: String,
        surface: wgpu::Surface<'static>,
    },
    /// Draw on a window; boxed, as a plan is far larger than the other jobs.
    Draw(Box<Drawing>),
    /// The window of `key` is gone.
    Drop { key: String },
}

/// `plan` for `key`'s window of `size` pixels, `scale` pixels a point, in `look`; reached by moving
/// where her work `moves`.
pub struct Drawing {
    pub key: String,
    pub plan: Plan,
    pub size: (u32, u32),
    pub scale: f64,
    pub look: Look,
    pub moves: bool,
}

/// What the shell hears of a window, by its key.
pub enum Told {
    /// It cannot be drawn see-through.
    Refused(String),
    /// Nothing is on it any more, and what was has faded.
    Faded(String),
}

/// Starts the thread; `tell` tells the shell of a window.
pub fn start(
    instance: wgpu::Instance,
    tell: impl Fn(Told) + Send + 'static,
) -> Option<Sender<Job>> {
    let (jobs, inbox) = mpsc::channel();
    let spawned = std::thread::Builder::new()
        .name("eris-overlay".to_owned())
        .spawn(move || run(&instance, &inbox, &tell));
    match spawned {
        Ok(_) => Some(jobs),
        Err(why) => {
            Channel::Shell
                .warn(format!("Eris's marks over other apps are off ({why})"))
                .say();
            None
        }
    }
}

struct Gpu {
    adapter: wgpu::Adapter,
    device: wgpu::Device,
    queue: wgpu::Queue,
    compositor: Option<Compositor>,
}

struct Target {
    surface: wgpu::Surface<'static>,
    config: Option<wgpu::SurfaceConfiguration>,
}

/// How long to wait before a drawing that got no image is tried again: twice as long each time.
struct Tries(Duration);

impl Tries {
    const SOONEST: Duration = Duration::from_millis(8);
    const LATEST: Duration = Duration::from_secs(1);

    fn next(&mut self) -> Duration {
        let wait = self.0;
        self.0 = (wait * 2).min(Self::LATEST);
        wait
    }
}

/// What came of a drawing.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Drew {
    /// It is on its window.
    On,
    /// The window gave no image to draw on: try again.
    Later,
    /// It cannot be drawn there.
    Never,
}

/// What a window shows: its marks over time, and when it is to be drawn next, if it is.
struct Shown {
    motion: Motion,
    size: (u32, u32),
    scale: f64,
    look: Look,
    due: Option<Instant>,
    tries: Tries,
}

impl Shown {
    fn new(drawing: &Drawing) -> Shown {
        Shown {
            motion: Motion::default(),
            size: drawing.size,
            scale: drawing.scale,
            look: drawing.look,
            due: None,
            tries: Tries(Tries::SOONEST),
        }
    }

    /// It is to show `drawing` from now on.
    fn takes(&mut self, drawing: Drawing) {
        let now = Instant::now();
        (self.size, self.scale, self.look) = (drawing.size, drawing.scale, drawing.look);
        self.motion.set(drawing.plan, drawing.moves, now);
        (self.due, self.tries) = (Some(now), Tries(Tries::SOONEST));
    }
}

fn run(instance: &wgpu::Instance, inbox: &Receiver<Job>, tell: &dyn Fn(Told)) {
    let mut painter = Painter {
        instance,
        tell,
        gpu: None,
        failed: false,
        targets: HashMap::new(),
    };
    let mut shown: HashMap<String, Shown> = HashMap::new();
    loop {
        let due = shown.values().filter_map(|s| s.due).min();
        let heard = match due {
            None => inbox.recv().map_err(|_| RecvTimeoutError::Disconnected),
            Some(at) => inbox.recv_timeout(at.saturating_duration_since(Instant::now())),
        };
        let first = match heard {
            Ok(job) => Some(job),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => return,
        };
        for job in first.into_iter().chain(inbox.try_iter()) {
            match job {
                Job::Open { key, surface } => {
                    let target = Target {
                        surface,
                        config: None,
                    };
                    painter.targets.insert(key, target);
                }
                Job::Drop { key } => {
                    painter.targets.remove(&key);
                    shown.remove(&key);
                    LIT.drawn(&key, false);
                }
                Job::Draw(drawing) => {
                    let new = Shown::new(&drawing);
                    let one = shown.entry(drawing.key.clone()).or_insert(new);
                    one.takes(*drawing);
                }
            }
        }
        for (key, one) in &mut shown {
            if one.due.is_some_and(|due| due <= Instant::now()) {
                one.due = painter.next(key, one);
            }
        }
    }
}

/// The device, made with the first drawing, and the surfaces it draws on.
struct Painter<'a> {
    instance: &'a wgpu::Instance,
    tell: &'a dyn Fn(Told),
    gpu: Option<Gpu>,
    failed: bool,
    targets: HashMap<String, Target>,
}

impl Painter<'_> {
    /// Draw `one` on the window of `key` as it is now; when it is to be drawn next, if it is.
    fn next(&mut self, key: &str, one: &mut Shown) -> Option<Instant> {
        let now = Instant::now();
        if one.motion.is_over(now) {
            (self.tell)(Told::Faded(key.to_owned()));
            return None;
        }
        let plan = one.motion.at(now);
        let drew = self.paint(key, &plan, one);
        LIT.drawn(key, drew == Drew::On && plan.hand.is_some());
        match drew {
            Drew::On => {
                one.tries = Tries(Tries::SOONEST);
                one.motion.next(now).map(|wait| now + wait)
            }
            Drew::Later => Some(now + one.tries.next()),
            Drew::Never => None,
        }
    }

    fn paint(&mut self, key: &str, plan: &Plan, one: &Shown) -> Drew {
        let Some(target) = self.targets.get_mut(key) else {
            return Drew::Never;
        };
        if self.gpu.is_none() && !self.failed {
            self.gpu = made(self.instance, &target.surface);
            self.failed = self.gpu.is_none();
        }
        let Some(gpu) = self.gpu.as_mut() else {
            return Drew::Never;
        };
        if !target.fits(gpu, one.size) {
            self.targets.remove(key);
            (self.tell)(Told::Refused(key.to_owned()));
            return Drew::Never;
        }
        target.draw(gpu, plan, one)
    }
}

/// A device on an adapter that can present to `surface`, or none, told once.
fn made(instance: &wgpu::Instance, surface: &wgpu::Surface<'static>) -> Option<Gpu> {
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::LowPower,
        compatible_surface: Some(surface),
        ..Default::default()
    }));
    let made = adapter.map_err(|e| e.to_string()).and_then(|adapter| {
        let descriptor = wgpu::DeviceDescriptor {
            label: Some("eris overlay"),
            required_limits: wgpu::Limits::downlevel_defaults().using_resolution(adapter.limits()),
            ..Default::default()
        };
        let (device, queue) =
            pollster::block_on(adapter.request_device(&descriptor)).map_err(|e| e.to_string())?;
        Ok(Gpu {
            adapter,
            device,
            queue,
            compositor: None,
        })
    });
    match made {
        Ok(gpu) => Some(gpu),
        Err(why) => {
            Channel::Shell
                .warn(format!("Eris's marks over other apps have no GPU ({why})"))
                .say();
            None
        }
    }
}

/// A format the compositor draws in: eight bits a channel, not sRGB.
fn format(listed: &[TextureFormat]) -> Option<TextureFormat> {
    [TextureFormat::Bgra8Unorm, TextureFormat::Rgba8Unorm]
        .into_iter()
        .find(|f| listed.contains(f))
}

/// A mode that lets what is under the window show through; none where the surface has only opaque.
fn see_through(listed: &[CompositeAlphaMode]) -> Option<CompositeAlphaMode> {
    [
        CompositeAlphaMode::PreMultiplied,
        CompositeAlphaMode::PostMultiplied,
    ]
    .into_iter()
    .find(|mode| listed.contains(mode))
}

impl Target {
    /// Configure for `size` if it is not yet; false when the surface cannot be drawn see-through.
    fn fits(&mut self, gpu: &mut Gpu, size: (u32, u32)) -> bool {
        let size = (size.0.max(1), size.1.max(1));
        if let Some(config) = &mut self.config {
            if (config.width, config.height) != size {
                (config.width, config.height) = size;
                let ask = || self.surface.configure(&gpu.device, config);
                return faults::scoped(&gpu.device, ask).is_ok();
            }
            return true;
        }
        let caps = self.surface.get_capabilities(&gpu.adapter);
        let (Some(format), Some(alpha_mode)) =
            (format(&caps.formats), see_through(&caps.alpha_modes))
        else {
            Channel::Shell
                .warn("Eris's marks: this display's window cannot be see-through, so it shows none")
                .say();
            return false;
        };
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: size.0,
            height: size.1,
            present_mode: wgpu::PresentMode::AutoVsync,
            desired_maximum_frame_latency: 2,
            alpha_mode,
            view_formats: vec![],
            color_space: wgpu::SurfaceColorSpace::Auto,
        };
        let ask = || self.surface.configure(&gpu.device, &config);
        if faults::scoped(&gpu.device, ask).is_err() {
            return false;
        }
        if gpu.compositor.as_ref().is_none_or(|c| c.format() != format) {
            gpu.compositor = Some(Compositor::new(&gpu.device, &gpu.queue, format));
        }
        self.config = Some(config);
        true
    }

    fn draw(&mut self, gpu: &mut Gpu, plan: &Plan, one: &Shown) -> Drew {
        use wgpu::CurrentSurfaceTexture as Answer;
        let Some(compositor) = gpu.compositor.as_mut() else {
            return Drew::Never;
        };
        let frame = match self.surface.get_current_texture() {
            Answer::Success(frame) | Answer::Suboptimal(frame) => frame,
            Answer::Occluded | Answer::Timeout => return Drew::Later,
            // Of a size or a display it was on before: configured anew for the next try.
            Answer::Outdated | Answer::Lost => {
                self.config = None;
                return Drew::Later;
            }
            Answer::Validation => return Drew::Never,
        };
        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let scene = scene(plan, one.size, one.scale, &one.look);
        compositor.render(&scene, &view, one.size);
        // Each drawing is a scene of its own: what the compositor kept of it goes with it.
        compositor.forget(&scene);
        gpu.queue.present(frame);
        Drew::On
    }
}

/// Metal, DX12 through DirectComposition (the one way it draws see-through) or Vulkan.
pub(super) fn descriptor() -> wgpu::InstanceDescriptor {
    let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
    descriptor.backends = if cfg!(target_os = "macos") {
        wgpu::Backends::METAL
    } else if cfg!(target_os = "windows") {
        wgpu::Backends::DX12
    } else {
        wgpu::Backends::VULKAN | wgpu::Backends::GL
    };
    descriptor.backend_options.dx12.presentation_system = wgpu::Dx12SwapchainKind::DxgiFromVisual;
    descriptor
}
