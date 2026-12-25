//! The compositor's side of the surface protocol in the desk's process: the frames surfaces attach
//! (`desk_compositor::Frames`, the texture import entry), the other messages they send and their
//! pages' hover titles, behind the `SurfaceSink` the web host talks to, and where each surface's
//! popup widget is (#156: its frames attach as a surface of their own, drawn over it). Shared by
//! the compositor window and the surface probe.

#![cfg_attr(not(test), warn(clippy::cast_possible_truncation))]
#![cfg_attr(not(test), warn(clippy::cast_possible_wrap, clippy::cast_sign_loss))]

use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;
use std::time::Instant;

use desk_compositor::attach::size_of;
use desk_compositor::headless::Target;
use desk_compositor::{
    AttachError, Attached, Compositor, Frames, GpuTime, Scene, Source, Submitted, TextureId,
};
use desk_handoff::{Guard, Ranked};
use desk_surface::generated::{SurfaceAttach, SurfaceMessage, SurfacePixelRect};

use crate::web_host::SurfaceSink;
use crate::web_host::render::popup::{self, Place};
use crate::{frame_trace, locks};

/// The most page paints kept between two looks of the window.
const PAGE_PAINTS: usize = 64;

/// What the compositor knows of the surfaces.
pub struct Composed {
    pub compositor: Compositor,
    pub frames: Frames,
    textures: HashMap<String, TextureId>,
    next: u64,
    /// Something changed since the last drawn frame: the scene is laid out again.
    pub dirty: bool,
    /// The textures whose pictures alone changed since the last drawn frame, each a frame of the
    /// size it had (a caret's blink, a page's own animation): the scene is drawn again as it was
    /// laid out (R1, `compose.rs`).
    pub repainted: BTreeSet<TextureId>,
    /// Messages other than frames, for the owner to act on in order.
    pub messages: Vec<SurfaceMessage>,
    /// Frames attached and refused, by surface.
    pub attached: HashMap<String, (u64, u64)>,
    /// The damage of each frame the desk's page attached since the window last looked, in texture
    /// pixels: what its picture shows of the windows (`hosted.rs`, `PageShown`).
    pub page_damage: Vec<Vec<SurfacePixelRect>>,
    /// Where each surface's open popup widget is, in its view's logical pixels.
    pub popups: HashMap<String, Place>,
    /// The hover title each page said last since the window looked (`""`: none, #156).
    pub tips: HashMap<String, String>,
    /// The page's paint of a size no report of it names yet, held aside (#269).
    page: page::PageAside,
    /// Each app's paints of a size its pane is not drawn at yet, held aside (ADR 0227).
    panes: pane::Panes,
    /// Each window's own page's paints of a size its panes' apps have no picture of yet, held
    /// aside (ADR 0233).
    pages: window::Pages,
    /// The textures retired until the render thread drew past them (#249).
    retired: retired::Retired,
}

impl Composed {
    /// The texture id the compositor draws `surface` with.
    pub fn texture(&mut self, surface: &str) -> TextureId {
        if let Some(id) = self.textures.get(surface) {
            return *id;
        }
        self.next += 1;
        let id = TextureId(self.next);
        self.textures.insert(surface.to_owned(), id);
        id
    }

    /// The scene was laid out, of everything that changed: the next frame brings it (#925). A
    /// window's page's picture still waiting asks for the one after, whose scene counts towards
    /// ending its wait (ADR 0233).
    pub fn drawn(&mut self) {
        self.dirty = self.pages_waiting();
        self.repainted.clear();
        self.retired.textures.laid_out();
    }

    /// Whether a frame is due: the scene or a picture changed, or the scene was laid out since the
    /// last frame, for something else than a frame.
    pub fn changed(&self) -> bool {
        self.dirty || !self.repainted.is_empty() || self.retired.textures.scene_waits()
    }

    /// `attach` came for texture `id`, now `size` pixels, `had` before (`taken`).
    fn took(
        &mut self,
        id: TextureId,
        attach: &SurfaceAttach,
        size: (u32, u32),
        had: Option<(u32, u32)>,
    ) {
        if taken(attach, size, had) {
            self.repainted.insert(id);
        } else {
            self.dirty = true;
        }
    }

    /// The texture id of `surface`, if it has one.
    pub fn texture_of(&self, surface: &str) -> Option<TextureId> {
        self.textures.get(surface).copied()
    }

    /// The surfaces with a texture here.
    pub fn surfaces(&self) -> impl Iterator<Item = &str> + '_ {
        self.textures.keys().map(String::as_str)
    }

    /// `surface` is gone: its frames go too, and its popup's.
    pub fn destroy(&mut self, surface: &str) {
        self.close_popup(surface);
        self.pane_gone(surface);
        self.page_wait_gone(surface);
        self.drop_frames(surface);
    }

    fn drop_frames(&mut self, surface: &str) {
        if let Some(id) = self.textures.remove(surface) {
            // A scene handed before may still draw it (`composed_retired.rs`).
            self.retire(id);
            self.dirty = true;
        }
    }

    /// `surface`'s popup closed (or its page went): its place and its frames go.
    fn close_popup(&mut self, surface: &str) {
        self.dirty |= self.popups.remove(surface).is_some();
        self.drop_frames(&popup::id(surface));
    }

    /// Where `surface`'s popup is and the texture it is drawn with, once it painted.
    pub fn popup_of(&self, surface: &str) -> Option<(Place, TextureId, (u32, u32))> {
        let place = *self.popups.get(surface)?;
        let id = self.texture_of(&popup::id(surface))?;
        Some((place, id, self.frames.size(id)?))
    }

    /// Draw `scene` whole as frame `n`. While a frame trace runs it is timed on the GPU: what it
    /// and the frames before it took comes with later ones, each once (ADR 0417).
    pub fn draw(
        &mut self,
        scene: &Scene,
        target: &wgpu::TextureView,
        size: (u32, u32),
        n: u64,
    ) -> Vec<GpuTime> {
        if frame_trace::on() {
            self.compositor.time_frame(n);
        }
        self.compositor.invalidate();
        self.compositor.render(scene, target, size);
        self.compositor.gpu_times()
    }

    /// Draw `scene` into a fresh off-screen target and read it back (RGBA rows).
    pub fn read(&mut self, scene: &Scene) -> Option<Vec<u8>> {
        let (target, device, queue) = self.drawn_off_screen(scene);
        target.read_rgba(&device, &queue).ok()
    }

    /// `scene` drawn into a fresh off-screen target, to read back once the lock is let go (a
    /// capture's readback holds the render thread up no more, #249), with the device and queue.
    pub fn drawn_off_screen(&mut self, scene: &Scene) -> (Target, wgpu::Device, wgpu::Queue) {
        let size = scene.viewport();
        let device = self.compositor.device().clone();
        let queue = self.compositor.queue().clone();
        let target = Target::new(&device, size, self.compositor.format());
        self.compositor.invalidate();
        self.compositor.render(scene, &target.view, size);
        (target, device, queue)
    }
}

/// Whether a frame `attach`, its texture now `size` pixels and `had` before, changes only its
/// picture: a frame of the size the texture had. The desk's page lays the windows' page parts out
/// from its paints (`PageShown`), so each of its frames lays the scene out again, as a surface's
/// first frame or a new size does.
pub fn taken(attach: &SurfaceAttach, size: (u32, u32), had: Option<(u32, u32)>) -> bool {
    attach.surface != super::PAGE && had == Some(size)
}

/// The compositor's state, shared with the web host's handlers.
#[derive(Clone)]
pub struct Shared(Arc<Ranked<locks::Composed, Composed>>);

impl Shared {
    pub fn new(compositor: Compositor) -> Shared {
        Shared(Arc::new(Ranked::new(Composed {
            compositor,
            frames: Frames::new(),
            textures: HashMap::new(),
            next: 0,
            dirty: true,
            repainted: BTreeSet::new(),
            messages: Vec::new(),
            attached: HashMap::new(),
            page_damage: Vec::new(),
            popups: HashMap::new(),
            tips: HashMap::new(),
            page: page::PageAside::default(),
            panes: pane::Panes::default(),
            pages: window::Pages::default(),
            retired: retired::Retired::default(),
        })))
    }

    /// Lock it; never across a call into CEF, whose paint callbacks lock it too, nor across a wait
    /// for the GPU, which the render thread and every other surface would wait for too.
    pub fn lock(&self) -> Guard<'_, Composed> {
        self.0.lock()
    }

    /// Take a frame, then have `wait` wait for its copy with the lock let go (ADR 0416): frames are
    /// drawn and other surfaces attach meanwhile.
    fn attach_waiting(
        &self,
        attach: &SurfaceAttach,
        source: Source<'_>,
        wait: impl FnOnce(Submitted) -> Result<Attached, AttachError>,
    ) -> Result<Attached, AttachError> {
        let mut composed = self.lock();
        let started = Instant::now();
        let submitted = composed.submit(attach, source);
        drop(composed);
        let locked = started.elapsed();
        let result = submitted.and_then(wait);
        let waited = started.elapsed() - locked;
        let damage = attach.damage.len();
        frame_trace::attached(&attach.surface, locked, waited, damage, result.is_ok());
        result
    }
}

impl Composed {
    /// Take `attach`'s frame into the texture its surface is drawn with, or into one aside.
    fn submit(
        &mut self,
        attach: &SurfaceAttach,
        source: Source<'_>,
    ) -> Result<Submitted, AttachError> {
        let size = size_of(&attach.texture).inspect_err(|_| {
            self.attached.entry(attach.surface.clone()).or_default().1 += 1;
        })?;
        let (id, aside, whole) = if attach.surface == super::PAGE {
            let (id, aside) = self.page_texture(size);
            (id, aside, false)
        } else if crate::web_host::window_pages::is_window_page(&attach.surface) {
            self.page_wait_texture(&attach.surface, size)
        } else {
            // A window's page may wait for this app's picture: the next scene looks.
            self.dirty |= self.pages_waiting();
            self.pane_texture(&attach.surface, size)
        };
        // A paint shown of another size than its picture goes to a texture of its own (#249).
        let picture = id;
        let id = if aside {
            id
        } else {
            self.shown_texture(id, size)
        };
        // A paint to another texture than the one before it carries that one's damage only.
        let all = whole.then(|| SurfaceAttach {
            damage: Vec::new(),
            ..attach.clone()
        });
        let attach = all.as_ref().unwrap_or(attach);
        let had = self.frames.size(id);
        let result = (self.frames).submit(&mut self.compositor, id, attach, source);
        if id != picture {
            self.resized(&attach.surface, picture, id, result.is_ok());
        }
        let counts = self.attached.entry(attach.surface.clone()).or_default();
        match &result {
            Ok(_) => counts.0 += 1,
            Err(_) => counts.1 += 1,
        }
        if aside {
            // A picture aside that did not take the paint goes, never to be shown at 0×0.
            if result.is_err() {
                self.aside_failed(&attach.surface, id);
            }
            return result;
        }
        if result.is_ok() && attach.surface == super::PAGE {
            // A window that looks no more (the probe's) keeps the last ones only.
            if self.page_damage.len() >= PAGE_PAINTS {
                self.page_damage.remove(0);
            }
            self.page_damage.push(attach.damage.clone());
        }
        if result.is_ok() {
            self.took(id, attach, size, had);
        }
        result
    }
}

impl SurfaceSink for Shared {
    fn attach(&self, attach: &SurfaceAttach, source: Source<'_>) -> Result<Attached, AttachError> {
        self.attach_waiting(attach, source, Submitted::wait)
    }

    fn message(&self, message: SurfaceMessage) {
        let mut composed = self.lock();
        if let SurfaceMessage::SurfaceDied(died) = &message
            && let Some(id) = composed.texture_of(&died.surface)
        {
            // The dead process's imports go; its last frame stays until it loads again.
            composed.frames.ended(id);
        }
        if let SurfaceMessage::SurfaceDied(died) = &message {
            composed.close_popup(&died.surface);
        }
        composed.messages.push(message);
    }

    fn popup(&self, surface: &str, place: Option<Place>) {
        let mut composed = self.lock();
        match place {
            Some(place) => {
                composed.popups.insert(surface.to_owned(), place);
                composed.dirty = true;
            }
            None => composed.close_popup(surface),
        }
    }

    fn tooltip(&self, surface: &str, text: &str) {
        let mut composed = self.lock();
        composed.tips.insert(surface.to_owned(), text.to_owned());
    }

    fn device(&self) -> (wgpu::Device, wgpu::Queue) {
        let composed = self.lock();
        (
            composed.compositor.device().clone(),
            composed.compositor.queue().clone(),
        )
    }
}

#[path = "composed_lost.rs"]
mod lost;
#[path = "composed_page.rs"]
mod page;
#[path = "composed_pane.rs"]
mod pane;
#[path = "composed_retired.rs"]
mod retired;
#[path = "composed_window.rs"]
pub mod window;

#[cfg(test)]
#[path = "composed_attach_tests.rs"]
mod attach_tests;
#[cfg(test)]
#[path = "composed_tests.rs"]
mod tests;
