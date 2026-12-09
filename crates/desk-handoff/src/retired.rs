//! What no new layout draws any more, kept while a frame on its way may draw it. The thread that lays
//! scenes out is ahead of the one that draws them, so a thing let go may still be in a scene that
//! waits: it is kept until a frame handed since is drawn. That frame's own scene may be one laid out
//! before, the last to draw it, so the frame after it must not draw that scene again. The owner lays
//! the scene out again once it let something go, and a scene laid out goes with the next frame handed,
//! whatever it was laid out for (`laid_out`, `handed`).

/// The things let go, each until a frame handed since is drawn.
#[derive(Debug)]
pub struct Retired<T> {
    /// Each with the last frame handed before it was let go.
    kept: Vec<(T, u64)>,
    handed: u64,
    /// A scene was laid out that no frame handed yet.
    laid_out: bool,
}

impl<T> Default for Retired<T> {
    fn default() -> Retired<T> {
        Retired {
            kept: Vec::new(),
            handed: 0,
            laid_out: false,
        }
    }
}

impl<T> Retired<T> {
    /// No layout draws `thing` from now on: the owner lays the scene out again.
    pub fn retire(&mut self, thing: T) {
        self.kept.push((thing, self.handed));
    }

    /// The scene was laid out again, with nothing that was let go: the next frame handed brings it.
    pub fn laid_out(&mut self) {
        self.laid_out = true;
    }

    /// Whether a scene laid out waits for a frame to bring it.
    pub fn scene_waits(&self) -> bool {
        self.laid_out
    }

    /// Frame `n` is about to be handed: whether it must bring the scene.
    pub fn handed(&mut self, n: u64) -> bool {
        self.handed = n;
        std::mem::take(&mut self.laid_out)
    }

    /// Frame `n` was drawn: what was let go before it was handed is free.
    pub fn drawn(&mut self, n: u64) -> Vec<T> {
        let free = self.kept.extract_if(.., |(_, handed)| *handed < n);
        free.map(|(thing, _)| thing).collect()
    }

    /// Everything kept, which nothing draws any more.
    pub fn forget(&mut self) -> Vec<T> {
        self.kept.drain(..).map(|(thing, _)| thing).collect()
    }
}

#[cfg(test)]
#[path = "retired_tests.rs"]
mod tests;
