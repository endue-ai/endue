//! The compositor window's GPU: Metal, DX12 or Vulkan as #32 §10 says, a device on the adapter that
//! presents to the window (the one CEF renders with), and the window's swapchain, which the render
//! thread owns (`Swapchain`, `render_thread.rs`, #249). Headless (`DESK_COMPOSITOR_HEADLESS=1`)
//! composes only for the router and the captures. A frame the OS withholds (`Occluded`: a locked
//! screen, out of sight without winit saying so) is not asked for again for `WITHHELD` (#134): the
//! window composed it for nothing at every desk frame.
//!
//! A window that hands out no image in time (a locked screen, a display going off) stops presenting
//! for `PAUSED`, or until it shows again (#155). Its surface stays all the while: a frame taken from
//! it may still be in hand, and wgpu panics on one whose surface is gone ("Cannot get non-existent
//! resource SurfaceId", the desk ending in the middle of a resize).
//!
//! Its device is watched (`desk_compositor::faults`), so an error on it is told and ends nothing,
//! and one that is lost is made again (`recover.rs`, ADR 0415) on the instance of the first: what is
//! made on an instance is a number in that instance's own lists, and means nothing, or another
//! thing, in another's.

use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_boot::report::Channel;
use desk_compositor::faults::{self, Fault, Health};
use wgpu::{CompositeAlphaMode, TextureFormat};
use winit::window::Window;

use super::shown;

pub struct Gpu {
    /// What the next device is made on, once this one is lost.
    pub instance: wgpu::Instance,
    pub device: wgpu::Device,
    /// What went wrong on `device`.
    pub health: Health,
    pub queue: wgpu::Queue,
    pub format: TextureFormat,
    pub adapter: wgpu::AdapterInfo,
    /// The window's swapchain until the render thread takes it; none headless.
    pub swapchain: Option<Swapchain>,
    /// Composing off screen only (`DESK_COMPOSITOR_HEADLESS`).
    pub headless: bool,
}

/// The window's swapchain, on the render thread.
pub struct Swapchain {
    device: wgpu::Device,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    /// The OS withheld the last frame asked for, or handed out none in time: when to ask again.
    withheld: Option<Instant>,
    /// Presenting stopped until `withheld` (`stop_presenting`), or the window shows again.
    paused: bool,
    /// Why it handed out no image, the last it was asked.
    refused: Refused,
    /// Why the surface is not as `config` says, when it was refused that. It is asked for no image
    /// until it is: wgpu would say that one is of the size refused, whatever size it is of.
    stale: Option<Fault>,
}

/// Which adapters a device may be made on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Adapter {
    /// A GPU's, or the backend's software one on a machine without a GPU.
    Any,
    /// The backend's software one (WARP, lavapipe).
    Software,
}

/// Why a window hands out no image: told once for as long as it stays the same.
#[derive(Default)]
struct Refused(Option<&'static str>);

impl Refused {
    /// The window's answer: why there is no image, or `None` when that is nothing to tell (one
    /// came, or the OS withholds it). Whether it is the first such answer.
    fn first(&mut self, why: Option<&'static str>) -> bool {
        std::mem::replace(&mut self.0, why) != why && why.is_some()
    }
}

/// How long the window waits before it asks again for a frame the OS withheld.
pub const WITHHELD: Duration = Duration::from_secs(1);

/// Whether this desk composes off screen (`DESK_COMPOSITOR_HEADLESS`): the gates' and the checks'.
pub fn headless() -> bool {
    std::env::var_os("DESK_COMPOSITOR_HEADLESS").is_some()
}
/// How long a window that handed out no image in time presents nothing before it asks again: an
/// ask that comes late holds the render thread. Metal is told never to give up on one (wgpu-hal
/// 30.0.1), so nothing says for how long, and what waits for that thread to end waits with it: a
/// desk that quits, and one whose device is made again (`recover.rs`).
pub const PAUSED: Duration = Duration::from_secs(10);
/// How often in a row a surface is asked to be as its window is. Each ask waits for the GPU to be
/// done, and is refused if another thread submits meanwhile, as pages that paint do. Beside two
/// such threads three were enough, but not where the GPU never rests (ADR 0415).
const ASKS: u32 = 3;
/// How many frames may wait for the display. A frame that misses its refresh makes the rest of its
/// run wait behind it, as far back as this allows. One on macOS, where a press was seen sooner than
/// with two and no more refreshes were lost (ADR 0417). Two, wgpu's own, where that was not compared
/// (#61).
const LATENCY: u32 = if cfg!(target_os = "macos") { 1 } else { 2 };

fn backends() -> wgpu::Backends {
    if cfg!(target_os = "macos") {
        wgpu::Backends::METAL
    } else if cfg!(target_os = "windows") {
        wgpu::Backends::DX12
    } else {
        wgpu::Backends::VULKAN
    }
}

fn instance() -> wgpu::Instance {
    wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: backends(),
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    })
}

/// The swapchain's format of those a window lists: eight bits a channel as CEF paints them, else
/// any that is not sRGB (the compositor blends what the colours say, as a browser does).
fn format(listed: &[TextureFormat]) -> Option<TextureFormat> {
    [TextureFormat::Bgra8Unorm, TextureFormat::Rgba8Unorm]
        .into_iter()
        .find(|f| listed.contains(f))
        .or_else(|| listed.iter().copied().find(|f| !f.is_srgb()))
        .or_else(|| listed.first().copied())
}

/// How the window's pixels meet what is behind it, of the modes it lists: not at all, the desk's
/// windows being opaque, else as the compositor draws them.
fn alpha(listed: &[CompositeAlphaMode]) -> CompositeAlphaMode {
    [
        CompositeAlphaMode::Opaque,
        CompositeAlphaMode::PreMultiplied,
    ]
    .into_iter()
    .find(|mode| listed.contains(mode))
    .or_else(|| listed.first().copied())
    .unwrap_or(CompositeAlphaMode::Auto)
}

impl Gpu {
    /// A device for `window`, presenting to it unless `headless`, and on `instance`, the last
    /// device's, when there was one. `tell` hears what goes wrong on it (`Health::watch`).
    pub fn new(
        instance: Option<wgpu::Instance>,
        window: Arc<Window>,
        headless: bool,
        adapter: Adapter,
        tell: impl Fn(&Fault) + Clone + Send + Sync + 'static,
    ) -> Result<Gpu, String> {
        let instance = instance.unwrap_or_else(self::instance);
        let surface = if headless {
            None
        } else {
            Some(
                instance
                    .create_surface(Arc::clone(&window))
                    .map_err(|e| e.to_string())?,
            )
        };
        let size = window.inner_size();
        Gpu::on(&instance, surface, (size.width, size.height), adapter, tell)
    }

    /// A device on `instance` that presents to `surface` (none: headless), `size` its pixels.
    fn on(
        instance: &wgpu::Instance,
        surface: Option<wgpu::Surface<'static>>,
        size: (u32, u32),
        adapter: Adapter,
        tell: impl Fn(&Fault) + Clone + Send + Sync + 'static,
    ) -> Result<Gpu, String> {
        let request = |force_fallback_adapter| {
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: surface.as_ref(),
                force_fallback_adapter,
                ..Default::default()
            }))
        };
        // The compositor is the only desk (#83): without a GPU adapter it takes the backend's
        // software one (WARP, lavapipe) rather than open no desk at all.
        let adapter = match adapter {
            Adapter::Software => request(true),
            Adapter::Any => request(false).or_else(|first| {
                Channel::Compositor
                    .warn(format!("no GPU adapter ({first}); trying a software one"))
                    .say();
                request(true)
            }),
        }
        .map_err(|e| e.to_string())?;
        // Windows and Linux import CEF's shared textures through these when the backend is Vulkan;
        // the frame trace times frames on the GPU with the other (ADR 0417).
        let wanted = wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF
            | wgpu::Features::VULKAN_EXTERNAL_MEMORY_WIN32
            | wgpu::Features::TIMESTAMP_QUERY;
        let required_features = adapter.features() & wanted;
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("desk compositor"),
            required_features,
            required_limits: wgpu::Limits::default().using_resolution(adapter.limits()),
            ..Default::default()
        }))
        .map_err(|e| e.to_string())?;
        let health = Health::watch(&device, tell);
        let info = adapter.get_info();
        let on = format!("{} ({:?})", info.name, info.backend);
        let (swapchain, format) = match surface {
            Some(surface) => {
                let caps = surface.get_capabilities(&adapter);
                let format = format(&caps.formats).ok_or(format!("{on} cannot present here"))?;
                let alpha_mode = alpha(&caps.alpha_modes);
                Channel::Compositor
                    .info(format!(
                        "compositor mode on {on}: {format:?}, {alpha_mode:?}"
                    ))
                    .say();
                let config = wgpu::SurfaceConfiguration {
                    usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                    format,
                    width: size.0.max(1),
                    height: size.1.max(1),
                    present_mode: wgpu::PresentMode::AutoVsync,
                    desired_maximum_frame_latency: LATENCY,
                    alpha_mode,
                    view_formats: vec![],
                    color_space: wgpu::SurfaceColorSpace::Auto,
                };
                let mut swapchain = Swapchain {
                    device: device.clone(),
                    surface,
                    config,
                    withheld: None,
                    paused: false,
                    refused: Refused::default(),
                    stale: None,
                };
                if !swapchain.configure() {
                    let why = swapchain.stale.map(|fault| fault.to_string());
                    return Err(why.unwrap_or_default());
                }
                shown::watch(&swapchain.surface);
                (Some(swapchain), format)
            }
            None => {
                Channel::Compositor
                    .info(format!("compositor mode on {on}, off screen"))
                    .say();
                (None, TextureFormat::Bgra8Unorm)
            }
        };
        Ok(Gpu {
            instance: instance.clone(),
            device,
            health,
            queue,
            format,
            adapter: info,
            headless: swapchain.is_none(),
            swapchain,
        })
    }
}

impl Swapchain {
    /// Follow `size`, a scene's viewport, if the surface is of another; whether it is of it. One
    /// that is not hands out no image, and is asked again at the next call.
    pub fn fit(&mut self, size: (u32, u32)) -> bool {
        let size = (size.0.max(1), size.1.max(1));
        if self.stale.is_none() && (self.config.width, self.config.height) == size {
            return true;
        }
        (self.config.width, self.config.height) = size;
        self.configure()
    }

    /// Have the surface be as `config` says; whether it is.
    fn configure(&mut self) -> bool {
        let ask = || self.surface.configure(&self.device, &self.config);
        (0..ASKS).any(|_| {
            self.stale = faults::scoped(&self.device, ask).err();
            self.stale.is_none()
        })
    }

    /// The next swapchain image, when the window can present one. Asked for, it presents again.
    pub fn frame(&mut self) -> Option<wgpu::SurfaceTexture> {
        use wgpu::CurrentSurfaceTexture as Answer;
        self.withheld = None;
        self.paused = false;
        if let Some(fault) = &self.stale {
            if self.refused.first(Some("it is of another size")) {
                let (width, height) = (self.config.width, self.config.height);
                Channel::Compositor
                    .warn(format!(
                        "the window is not drawn to at {width}x{height}: {fault}"
                    ))
                    .say();
            }
            self.withheld = Some(Instant::now() + WITHHELD);
            return None;
        }
        let refused = match self.surface.get_current_texture() {
            Answer::Success(frame) | Answer::Suboptimal(frame) => {
                self.refused.first(None);
                return Some(frame);
            }
            Answer::Occluded => {
                self.refused.first(None);
                self.withheld = Some(Instant::now() + WITHHELD);
                return None;
            }
            // Of a size or a display it was on before: the window's own doing.
            Answer::Outdated => None,
            Answer::Lost => Some("its surface was lost"),
            Answer::Timeout => Some("none came in time"),
            Answer::Validation => Some("the GPU refused, as the log says"),
        };
        if self.refused.first(refused) {
            let why = refused.unwrap_or_default();
            Channel::Compositor
                .warn(format!("the window handed out no image: {why}"))
                .say();
        }
        self.configure();
        None
    }

    /// Whether a composed frame goes to the window: not stopped.
    pub fn presents(&self) -> bool {
        !self.paused
    }

    /// When to ask again for a frame the OS withheld (`None`: it did not).
    pub fn withheld(&self) -> Option<Instant> {
        self.withheld
    }

    /// Present nothing for `PAUSED` from `now` (the window hands out no image in time), and keep the
    /// surface: a frame of it may be in hand, and is presented or dropped as any other.
    pub fn stop_presenting(&mut self, now: Instant) {
        self.paused = true;
        self.withheld = Some(now + PAUSED);
    }

    /// The window shows again: frames go to it from the next one on.
    pub fn resume(&mut self) {
        if std::mem::take(&mut self.paused) {
            self.withheld = None;
        }
    }
}

#[cfg(test)]
#[path = "gpu_tests.rs"]
mod tests;

#[cfg(all(test, target_os = "macos"))]
#[path = "gpu_layer_tests.rs"]
mod layer_tests;
