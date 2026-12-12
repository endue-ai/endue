//! A display's plan as a desk-compositor scene, in that display's pixels, on a clear background.

use desk_compositor::Scene;

use crate::layout::Plan;
use crate::look::Look;

/// The scene for `plan` on a window of `size` pixels, `scale` pixels a point.
pub fn scene(_plan: &Plan, size: (u32, u32), _scale: f64, _look: &Look) -> Scene {
    Scene::new(size.0, size.1)
}
