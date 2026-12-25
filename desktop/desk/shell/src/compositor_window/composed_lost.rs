//! The device the surfaces' pictures were on is lost, and the window has another (#896, ADR 0415).
//! Each surface keeps its texture id, with no picture: its next paint, of any size, is its picture,
//! copied whole. What waited aside for a scene of its size (`page.rs`, `pane.rs`, `window.rs`) and
//! what a scene handed before might still draw (`retired.rs`) went with the device. The scene is
//! laid out again at once, each surface drawn as one that has not painted.

use super::Composed;

impl Composed {
    /// Go on on `device` and `queue`, drawing into targets of `format`. No frame may be on its way
    /// to the render thread.
    pub fn remade(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
    ) {
        self.compositor.remake(device, queue, format);
        let gone = (self.page.forget().into_iter())
            .chain(self.panes.forget())
            .chain(self.pages.forget())
            .chain(self.retired.textures.forget());
        for id in gone {
            self.frames.destroy(&mut self.compositor, id);
        }
        self.frames.clear();
        self.repainted.clear();
        self.dirty = true;
    }
}

#[cfg(test)]
#[path = "composed_lost_tests.rs"]
mod tests;
