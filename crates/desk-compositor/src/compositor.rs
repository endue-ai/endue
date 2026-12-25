//! The compositor: draws a [`Scene`] into a texture view the caller owns (a swapchain image, an
//! off-screen target), only when something changed or animates.

use crate::convert::count;
use crate::draw_list::{self, DrawList, Textures};
use crate::faults::Health;
use crate::gpu_time::{GpuTime, Timer};
use crate::node::NodeKind;
use crate::pipelines::{ITEM_SIZE, Pipelines};
use crate::scene::{Scene, Wallpaper};
use crate::text::{Fonts, TextSystem};
use crate::types::{Rect, TextureId, union};
use std::collections::{BTreeSet, HashMap};
use std::time::Instant;

mod backdrops;
mod copies;
mod encode;
mod stats;
mod targets;

use backdrops::Backdrops;
use copies::Copies;
use encode::item_buffer;
pub use stats::FrameStats;
pub use targets::LayerTargets;
use targets::Targets;

/// A texture ready to be drawn.
pub(crate) struct Registered {
    texture: wgpu::Texture,
    group: wgpu::BindGroup,
}

/// What the compositor last drew of one scene, and the textures that changed since.
struct Seen {
    revision: u64,
    size: (u32, u32),
    dirty: BTreeSet<TextureId>,
}

/// Draws scenes into texture views. One compositor can draw several scenes (one per display,
/// sharing the registered textures); it remembers what it last drew of each.
pub struct Compositor {
    device: wgpu::Device,
    /// What says the device is lost, where there is something.
    health: Option<Health>,
    queue: wgpu::Queue,
    format: wgpu::TextureFormat,
    pipelines: Pipelines,
    /// The bytes from one uniform block to the next.
    stride: u32,
    uniforms: wgpu::Buffer,
    uniforms_group: wgpu::BindGroup,
    capacity: usize,
    textures: HashMap<TextureId, Registered>,
    copies: Copies,
    targets: Targets,
    backdrops: Backdrops,
    seen: HashMap<u64, Seen>,
    list: DrawList,
    staging: Vec<u8>,
    text: TextSystem,
    /// What times a frame on this device, once one was asked about, and the next one's number.
    timer: Option<Timer>,
    asked: Option<u64>,
}

impl Compositor {
    /// A compositor drawing into targets of `format` (prefer a non-sRGB one; see [`crate::Color`]).
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, format: wgpu::TextureFormat) -> Self {
        let pipelines = Pipelines::new(device, format);
        let align = device.limits().min_uniform_buffer_offset_alignment;
        let stride = count(ITEM_SIZE).next_multiple_of(align);
        let capacity = 64;
        let uniforms = item_buffer(device, stride, capacity);
        let uniforms_group = pipelines.items_group(device, &uniforms);
        Compositor {
            device: device.clone(),
            health: None,
            queue: queue.clone(),
            format,
            pipelines,
            stride,
            uniforms,
            uniforms_group,
            capacity,
            textures: HashMap::new(),
            copies: Copies::default(),
            targets: Targets::default(),
            backdrops: Backdrops::default(),
            seen: HashMap::new(),
            list: DrawList::default(),
            staging: Vec::new(),
            text: TextSystem::default(),
            timer: None,
            asked: None,
        }
    }

    pub fn format(&self) -> wgpu::TextureFormat {
        self.format
    }

    pub fn device(&self) -> &wgpu::Device {
        &self.device
    }

    pub fn queue(&self) -> &wgpu::Queue {
        &self.queue
    }

    /// `health` watches this device: the wait for a frame's copy is told when it was lost.
    pub fn watch(&mut self, health: &Health) {
        self.health = Some(health.clone());
    }

    pub(crate) fn health(&self) -> Option<&Health> {
        self.health.as_ref()
    }

    /// Go on drawing on another device, the one before being lost, into targets of `format`. The
    /// fonts and the laid-out text stay; no texture is registered, nothing was drawn yet, and
    /// nothing watches the device.
    pub fn remake(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
    ) {
        let mut text = std::mem::take(&mut self.text);
        text.leave_device();
        *self = Compositor {
            text,
            ..Compositor::new(device, queue, format)
        };
    }

    /// Make `texture` drawable as `id` (replacing an earlier one). It needs `TEXTURE_BINDING` usage
    /// and a filterable float format (BGRA8 or RGBA8, premultiplied alpha).
    pub fn register_texture(&mut self, id: TextureId, texture: &wgpu::Texture) {
        let registered = self.drawable(texture);
        self.register(id, registered);
    }

    /// Say `id` has new pixels: in the same texture (cheap, call it on every paint) or in a new one.
    pub fn update_texture(&mut self, id: TextureId, texture: &wgpu::Texture) {
        if self.draws(id, texture) {
            self.mark_dirty(id);
        } else {
            self.register_texture(id, texture);
        }
    }

    /// Whether `id` is drawn from `texture`.
    pub(crate) fn draws(&self, id: TextureId, texture: &wgpu::Texture) -> bool {
        (self.textures.get(&id)).is_some_and(|known| known.texture == *texture)
    }

    /// `texture` made drawable, for [`register`](Self::register): nothing is replaced yet.
    pub(crate) fn drawable(&self, texture: &wgpu::Texture) -> Registered {
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        Registered {
            texture: texture.clone(),
            group: (self.pipelines).texture_group(&self.device, &view, &self.pipelines.sampler),
        }
    }

    pub(crate) fn register(&mut self, id: TextureId, registered: Registered) {
        self.textures.insert(id, registered);
        self.mark_dirty(id);
    }

    /// Forget `id`; surfaces showing it stop drawing until it is registered again.
    pub fn remove_texture(&mut self, id: TextureId) {
        if self.textures.remove(&id).is_some() {
            self.mark_dirty(id);
            self.copies.remove(id);
        }
    }

    pub(crate) fn mark_dirty(&mut self, id: TextureId) {
        self.repainted(id, None);
    }

    /// `id` has new pixels in `part` of its texture, or anywhere.
    pub(crate) fn repainted(&mut self, id: TextureId, part: Option<Rect>) {
        self.copies.changed(id, part);
        for seen in self.seen.values_mut() {
            seen.dirty.insert(id);
        }
    }

    /// How many textures have a smaller copy: those a scene's last frame showed at half their size
    /// or less (ADR 0424).
    pub fn smaller_copies(&self) -> usize {
        self.copies.len()
    }

    /// How many targets fading groups (ADR 0425) and backdrops (ADR 0426) have to be drawn into.
    pub fn layer_targets(&self) -> LayerTargets {
        self.targets.count()
    }

    pub fn textures_resident(&self) -> usize {
        self.textures.len()
    }

    /// Draw the next frame of every scene whatever changed (a new target, a lost swapchain).
    pub fn invalidate(&mut self) {
        self.seen.clear();
    }

    /// Forget what was last drawn of `scene`, a scene that is going (a thumbnail's pass, a
    /// snapshot's): its next frame, if any, is drawn whole.
    pub fn forget(&mut self, scene: &Scene) {
        self.seen.remove(&scene.id());
        self.copies.leave(scene.id());
        self.copies.trim();
        self.targets.leave(scene.id());
        self.targets.trim();
    }

    /// Set text in `fonts` from now on; without, the machine's fonts load with the first text.
    /// Every scene draws again. The fonts in use until now come back: they can take a moment to go.
    pub fn set_fonts(&mut self, fonts: Fonts) -> Option<Fonts> {
        self.invalidate();
        self.text.set_fonts(fonts)
    }

    /// The fonts text is set in (the machine's, loaded now, when none were set).
    pub fn fonts(&mut self) -> &mut Fonts {
        self.text.fonts()
    }

    /// Glyphs the atlas holds.
    pub fn glyphs_resident(&self) -> usize {
        self.text.atlas_glyphs()
    }

    /// The side of the glyph atlas's larger page in texels: 512 to start, doubling as glyphs need
    /// room, up to the device's limit.
    pub fn atlas_side(&self) -> u32 {
        self.text.atlas_side()
    }

    /// Time what the next [`render`](Self::render) takes the GPU, as `frame`, if it draws. On a
    /// device made without `TIMESTAMP_QUERY` nothing is timed.
    pub fn time_frame(&mut self, frame: u64) {
        if self.timer.is_none() {
            self.timer = Timer::new(&self.device, &self.queue);
        }
        self.asked = Some(frame);
    }

    /// What frames took the GPU, of those asked about, that came since the last call. Call it after
    /// each frame: it waits for none, and each call takes those still to come a step on.
    pub fn gpu_times(&mut self) -> Vec<GpuTime> {
        let timer = self.timer.as_mut();
        timer.map_or_else(Vec::new, |timer| timer.read(&self.device, &self.queue))
    }

    /// Draw `scene` into `target` (`size` pixels, the compositor's format) if anything changed
    /// since the last drawn frame or something animates; otherwise do nothing. Keep the scene's
    /// viewport equal to `size` ([`Scene::resize`]): the camera follows the scene, the scissor the
    /// target. A drawn frame is a full redraw, so a fresh swapchain image is fine.
    pub fn render(
        &mut self,
        scene: &Scene,
        target: &wgpu::TextureView,
        size: (u32, u32),
    ) -> FrameStats {
        self.draw(scene, target, size, true)
    }

    /// [`render`](Self::render), its surfaces read from no smaller copy: for a pass that makes one.
    pub(crate) fn render_pass(
        &mut self,
        scene: &Scene,
        target: &wgpu::TextureView,
        size: (u32, u32),
    ) -> FrameStats {
        self.draw(scene, target, size, false)
    }

    fn draw(
        &mut self,
        scene: &Scene,
        target: &wgpu::TextureView,
        size: (u32, u32),
        smaller: bool,
    ) -> FrameStats {
        let start = Instant::now();
        let asked = self.asked.take();
        let full = scene.camera().full();
        let seen = self.seen.get(&scene.id()).filter(|s| s.size == size);
        let mut damage = match seen {
            Some(seen) => union(
                scene.damage_since(seen.revision),
                texture_damage(scene, &seen.dirty),
            ),
            None => Some(full),
        };
        let animating = scene.is_animating();
        if animating {
            let moving = scene.animating().filter_map(|id| scene.screen_bounds(id));
            damage = moving.fold(damage, |d, r| union(d, Some(r)));
        }
        if damage.is_none() && !animating {
            return FrameStats {
                textures_resident: self.textures.len(),
                compose_time: start.elapsed(),
                ..FrameStats::default()
            };
        }
        let textures = &self.textures;
        let size_of = |id: TextureId| {
            let t = &textures.get(&id)?.texture;
            Some((t.width(), t.height()))
        };
        let (gpu, format, id) = ((&self.device, &self.pipelines), self.format, scene.id());
        let (copies, targets) = (&mut self.copies, &mut self.targets);
        copies.leave(id);
        targets.leave(id);
        let mut textures = Textures {
            size: &size_of,
            copy: &mut |texture, layout, levels| {
                smaller && copies.show(gpu, id, texture, (layout, levels))
            },
            target: &mut |need| targets.take(gpu, format, id, need),
        };
        self.text.begin();
        let counts = draw_list::build(scene, &mut textures, &mut self.text, &mut self.list);
        let take = |targets: &mut Targets, need| targets.take(gpu, format, id, need);
        (self.backdrops).plan(scene, &mut self.list, &mut self.targets, take);
        let damage = self.backdrops.spread(damage);
        self.copies.trim();
        self.text.finish(&self.device, &self.queue);
        let pipelines = &self.pipelines;
        self.text.refresh_group(&self.device, |d, mask, color| {
            pipelines.atlas_group(d, mask, color)
        });
        self.upload();
        let timed = asked.zip(self.timer.as_mut());
        let timed = timed.and_then(|(frame, timer)| timer.begin(frame));
        let (passes, draw_calls) = self.encode(scene, target, size, timed);
        self.targets.trim();
        let seen = Seen {
            revision: scene.revision(),
            size,
            dirty: BTreeSet::new(),
        };
        self.seen.insert(scene.id(), seen);
        FrameStats {
            drawn: true,
            damage: damage.and_then(|d| d.intersect(&full)),
            compose_time: start.elapsed(),
            nodes_drawn: counts.nodes_drawn,
            draw_calls,
            passes,
            layers: self.list.layers.len(),
            backdrops: self.backdrops.all.len(),
            textures_resident: self.textures.len(),
            missing_textures: counts.missing_textures,
            glyphs: self.text.queued(),
            missing_glyphs: self.text.missing,
            animating,
        }
    }
}

/// Where the surfaces (and the wallpaper) showing a texture in `dirty` are.
fn texture_damage(scene: &Scene, dirty: &BTreeSet<TextureId>) -> Option<Rect> {
    if dirty.is_empty() {
        return None;
    }
    if let Wallpaper::Texture(id) = scene.wallpaper()
        && dirty.contains(&id)
    {
        return Some(scene.camera().full());
    }
    scene
        .nodes()
        .filter(|(_, node)| match &node.kind {
            NodeKind::Surface(s) => dirty.contains(&s.texture),
            _ => false,
        })
        .filter_map(|(id, _)| scene.screen_bounds(id))
        .reduce(|a, b| a.union(&b))
}
