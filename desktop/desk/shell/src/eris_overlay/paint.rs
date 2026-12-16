//! The overlay's GPU (ADR 0635): one device, made on its own thread when the first mark is drawn,
//! and a surface for each display's window, made on the main thread with the window and handed
//! over. A frame is drawn only when the marks change, the last asked for each window; if the OS
//! holds an image back, this thread waits, never the event loop. A window whose surface cannot be
//! see-through draws nothing and is reported, so the shell hides it rather than cover the display.

use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, Sender};

use desk_boot::report::Channel;
use desk_compositor::{Compositor, faults};
use desk_overlay::{Look, Plan, scene};
use wgpu::{CompositeAlphaMode, TextureFormat};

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

/// `plan` for `key`'s window of `size` pixels, `scale` pixels a point, in `look`.
pub struct Drawing {
    pub key: String,
    pub plan: Plan,
    pub size: (u32, u32),
    pub scale: f64,
    pub look: Look,
}

/// Starts the thread; `refused` hears the key of a window that cannot be drawn see-through.
pub fn start(
    instance: wgpu::Instance,
    refused: impl Fn(String) + Send + 'static,
) -> Option<Sender<Job>> {
    let (jobs, inbox) = mpsc::channel();
    let spawned = std::thread::Builder::new()
        .name("eris-overlay".to_owned())
        .spawn(move || run(&instance, &inbox, &refused));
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

fn run(instance: &wgpu::Instance, inbox: &Receiver<Job>, refused: &dyn Fn(String)) {
    let mut gpu: Option<Gpu> = None;
    let mut targets: HashMap<String, Target> = HashMap::new();
    let mut failed = false;
    while let Ok(first) = inbox.recv() {
        // Only the last drawing asked for each window matters.
        let mut draws: Vec<Drawing> = Vec::new();
        for job in std::iter::once(first).chain(inbox.try_iter()) {
            match job {
                Job::Open { key, surface } => {
                    let target = Target {
                        surface,
                        config: None,
                    };
                    targets.insert(key, target);
                }
                Job::Drop { key } => {
                    targets.remove(&key);
                    draws.retain(|d| d.key != key);
                }
                Job::Draw(drawing) => {
                    draws.retain(|d| d.key != drawing.key);
                    draws.push(*drawing);
                }
            }
        }
        for drawing in draws {
            let Some(target) = targets.get_mut(&drawing.key) else {
                continue;
            };
            if gpu.is_none() && !failed {
                gpu = made(instance, &target.surface);
                failed = gpu.is_none();
            }
            let Some(gpu) = gpu.as_mut() else {
                continue;
            };
            if !target.fits(gpu, drawing.size) {
                targets.remove(&drawing.key);
                refused(drawing.key);
                continue;
            }
            target.draw(gpu, &drawing);
        }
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

    fn draw(&mut self, gpu: &mut Gpu, drawing: &Drawing) {
        use wgpu::CurrentSurfaceTexture as Answer;
        let Some(compositor) = gpu.compositor.as_mut() else {
            return;
        };
        let frame = match self.surface.get_current_texture() {
            Answer::Success(frame) | Answer::Suboptimal(frame) => frame,
            _ => return,
        };
        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let Drawing {
            plan,
            size,
            scale,
            look,
            ..
        } = drawing;
        let scene = scene(plan, *size, *scale, look);
        compositor.render(&scene, &view, *size);
        // Each drawing is a scene of its own: what the compositor kept of it goes with it.
        compositor.forget(&scene);
        gpu.queue.present(frame);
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
